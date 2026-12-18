// Fails against the unmodified tree: 6 of 7.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, fn, loadUmd } from './source.mjs';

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
