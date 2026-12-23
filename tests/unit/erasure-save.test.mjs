// Fails against the unmodified tree: 6 of 7.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, fn, loadUmd, repoSource } from './source.mjs';

const queue = 'marsvet-erasure-queue';
const participant = 'marsvet-participant-id';
const app = appSource();

function device({ offline = false, blocked = queue, lang = 'en' } = {}) {
    const steps = [];
    const written = [];
    const localStorage = {
        [participant]: 'S007',
        marsvet_questionnaire_queue: JSON.stringify([{ studentId: 'S007' }]),
        getItem(k) { return this[k] ?? null; },
        setItem(k, v) {
            if (blocked === k || blocked === '*') throw new Error('Storage full');
            this[k] = v;
        },
        removeItem(k) { delete this[k]; },
    };
    const firestore = () => ({
        collection: () => ({
            add: async (data) => {
                written.push(data.pseudonym);
                if (offline === 'deny') throw new Error('Denied');
                if (data.pseudonym === 'S007') return new Promise(() => {});
                return { id: 'confirmed' };
            },
        }),
    });
    firestore.FieldValue = { serverTimestamp: () => 'now' };
    const buttons = {};
    const ctx = loadUmd(['ar-app/js/login-i18n.js', 'ar-app/js/data-erasure.js'], {
        document: {
            readyState: 'loading', addEventListener() {},
            getElementById: (id) => buttons[id] ||= { style: {} },
        },
        console: { error() {}, warn() {} },
        localStorage, addEventListener() {},
        sessionStorage: { getItem() {}, setItem() {}, clear() { steps.push('session'); } },
        firebase: offline === 'missing' ? null : { auth: () => ({ currentUser: { uid: 'u' } }), firestore },
        setTimeout(cb, ms) { if (ms === 6000) setImmediate(cb); },
        LA: { isActive: true }, FirebaseService: { guestMode: false },
        PseudonymisedIds: { getDeviceStudentIds: () => ['S007-temp', 'S007'] },
        MARSVET_clearFirestoreCache: () => steps.push('cache'),
        location: { reload: () => steps.push('reload') },
        mvConfirm: async () => true,
        mvAlert: (msg) => steps.push(msg),
    });
    ctx.i18nT = (key, fallback) => ctx.LoginI18n.map[key]?.[lang] ?? fallback;
    vm.runInContext(app.slice(app.indexOf('const ConsentManager ='), app.indexOf('function acceptConsent()'))
        + fn(app, 'hasStudentAccount') + '\n'
        + fn(app, 'updateConsentManagementUI') + '\n' + fn(app, 'handleRevokeConsent'), ctx);
    return { ctx, localStorage, steps, written, buttons };
}

for (const offline of ['missing', 'timeout', 'deny']) {
    test(`a failed queue write after ${offline} is reported to the caller`, async () => {
        const { ctx } = device({ offline });
        const result = await ctx.DataErasure.fileRequest({ pseudonym: 'S007' });
        assert.equal(result.queued, false);
        assert.equal(result.ok, false);
    });
}

for (const lang of ['en', 'el']) {
    test(`one unsaved request preserves both stores and offers a retry in ${lang}`, async () => {
        const { ctx, steps, written, localStorage, buttons } = device({ lang });
        await ctx.handleRevokeConsent();
        assert.deepEqual(written, ['S007-temp', 'S007']);
        assert.equal(ctx.LA.isActive, false);
        assert.equal(ctx.FirebaseService.guestMode, true);
        assert.equal(localStorage[participant], 'S007');
        assert.match(localStorage.marsvet_questionnaire_queue, /S007/);
        assert.equal(steps.length, 1);
        assert.match(steps[0], lang === 'en' ? /deletion request.*try again.*connect/i : /αίτημα διαγραφής.*ξανά.*σύνδεση/i);
        assert.equal(buttons['revoke-consent-btn'].style.display, 'inline-block');
    });
}

test('full storage even at the guest flag still gives a warning and keeps the ids', async () => {
    const { ctx, steps, localStorage } = device({ blocked: '*' });
    await ctx.handleRevokeConsent();
    assert.equal(ctx.LA.isActive, false);
    assert.equal(ctx.FirebaseService.guestMode, true);
    assert.equal(localStorage[participant], 'S007');
    assert.equal(steps.length, 1);
    assert.match(steps[0], /deletion request.*try again/i);
});

test('a confirmed request plus a durable retry still allows the wipe', async () => {
    const { ctx, steps, localStorage } = device({ blocked: null });
    await ctx.handleRevokeConsent();
    assert.equal(localStorage[participant], undefined);
    assert.equal(JSON.parse(localStorage[queue])[0].pseudonym, 'S007');
    assert.deepEqual(steps, ['session', 'cache', ctx.LoginI18n.map['app.consentWithdrawn'].en, 'reload']);
});

test('a withdrawal on a shared device keeps the previous student’s offline session and events', async () => {
    const { ctx, localStorage, steps } = device({ offline: 'missing', blocked: null });
    const key = 'marsvet-fb-offline-queue';
    const config = repoSource('ar-app/firebase-config.js');
    vm.runInContext(config.slice(config.indexOf('window.MARSVET_clearStudentState ='),
        config.indexOf('window.MARSVET_claimDeviceFor =')), ctx);
    Object.defineProperty(localStorage, 'length', { get: () => Object.keys(localStorage).length });
    localStorage.key = (i) => Object.keys(localStorage)[i];
    vm.runInContext(repoSource('ar-app/analytics/firebase-service.js'), ctx);
    const service = ctx.FirebaseService;
    localStorage[participant] = 'S004';
    await service.saveSession({ sessionId: 's4', participantId: 'S004' });
    await service.saveEvent({ eventId: 'e4', sessionId: 's4', participantId: 'S004' });
    const earlier = JSON.parse(localStorage[key]);
    assert.equal(earlier.length, 2);
    ctx.MARSVET_clearStudentState();
    assert.equal(localStorage[participant], undefined);
    assert.deepEqual(JSON.parse(localStorage[key]), earlier);

    localStorage[participant] = 'S007';
    await service.saveSession({ sessionId: 's7', participantId: 'S007' });
    await service.saveEvent({ eventId: 'e7', sessionId: 's7', participantId: 'S007-temp' });
    assert.equal(JSON.parse(localStorage[key]).length, 4);
    await ctx.handleRevokeConsent();
    assert.equal(steps[steps.length - 1], 'reload');
    assert.deepEqual(JSON.parse(localStorage[key] || '[]'), earlier);
    assert.deepEqual(JSON.parse(JSON.stringify(service.offlineQueue)), earlier);
});

test('withdrawal clears a queue containing only this student’s rows or rows with no participant', async () => {
    const { ctx, localStorage } = device({ offline: 'missing', blocked: null });
    const key = 'marsvet-fb-offline-queue';
    vm.runInContext(repoSource('ar-app/analytics/firebase-service.js'), ctx);
    await ctx.FirebaseService.saveEvent({ eventId: 'e7', participantId: 'S007' });
    await ctx.FirebaseService.saveSession({ sessionId: 's7' });
    await ctx.handleRevokeConsent();
    assert.equal(localStorage[key], undefined);
    assert.equal(ctx.FirebaseService.offlineQueue.length, 0);
});

test('a failed filter write never preserves a mixed queue with the withdrawing student’s work', async () => {
    const key = 'marsvet-fb-offline-queue';
    const { ctx, localStorage } = device({ offline: 'missing', blocked: key });
    const earlier = { type: 'session', data: { sessionId: 's4', participantId: 'S004' } };
    const mine = { type: 'event', data: { eventId: 'e7', participantId: 'S007' } };
    localStorage[key] = JSON.stringify([earlier, mine]);
    ctx.FirebaseService.offlineQueue = [earlier, mine];
    await ctx.handleRevokeConsent();
    assert.equal(localStorage[key], undefined);
    assert.deepEqual(ctx.FirebaseService.offlineQueue, [earlier]);
});

test('a late write failure during cache cleanup cannot put the deleted writing back in the queue', async () => {
    const { ctx, localStorage, steps } = device({ blocked: null });
    vm.runInContext(repoSource('ar-app/analytics/firebase-service.js'), ctx);
    const service = ctx.FirebaseService;
    const key = 'marsvet-fb-offline-queue';
    await service.saveEvent({ eventId: 'earlier', participantId: 'S004' });
    let rejectUpload;
    const pending = new Promise((resolve, reject) => { rejectUpload = reject; });
    const started = [];
    service.db = {
        collection: () => ({
            add: (data) => { started.push(data.eventId); return pending; },
            doc: () => ({ set: (data) => { started.push(data.sessionId); return pending; } }),
        }),
    };
    const event = service.saveEvent({ eventId: 'mine', participantId: 'S007', data: { text: 'My report' } });
    const session = service.saveSession({ sessionId: 's7', participantId: 'S007-temp' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(started.sort(), ['mine', 's7']);
    ctx.MARSVET_clearFirestoreCache = async () => {
        steps.push(localStorage[participant] === undefined ? 'swept' : 'unswept');
        rejectUpload(new Error('unavailable'));
        await Promise.all([event, session]);
    };
    await ctx.handleRevokeConsent();
    assert.ok(steps.includes('swept'));
    assert.equal(steps[steps.length - 1], 'reload');
    assert.deepEqual(JSON.parse(localStorage[key]).map((e) => e.data.eventId), ['earlier']);
    assert.equal(service.offlineQueue.length, 1);
    service._enqueueOffline({ type: 'event', data: { eventId: 'other', participantId: 'S003' } });
    assert.deepEqual(JSON.parse(localStorage[key]).map((e) => e.data.eventId), ['earlier', 'other']);
});
