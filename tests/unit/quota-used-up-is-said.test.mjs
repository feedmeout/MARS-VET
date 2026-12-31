/**
 * The database's free quota for the day is used up in the middle of a lesson
 * (resource-exhausted). What a student writes stays on the phone and Firestore
 * sends it by itself once the quota is back, at 10:00 in Greece, but only from
 * an open page, and the page said nothing at all: the report looked as sent as
 * ever, and nobody knew to open the app again. A team's answer waited under
 * "No connection". The whole story runs on the emulators in
 * tests/e2e/emulator-flows.spec.mjs ("the day's free quota …").
 *
 *   1. While something waits, one line says that the limit is reached, that
 *      the work is safe on this device, and when to open the app again; on the
 *      report's page also under the Submit bar.
 *   2. With nothing waiting it says nothing, and it goes once all is sent.
 *   3. A queued write hears nothing, so one of the report's that has no answer
 *      after 20 seconds asks why, with one read.
 *   4. The phone's check-in for the Recorder's seat and the commit of a report
 *      say so too.
 *   5. The answer's own line names the limit, also where the connection was
 *      lost first.
 *
 * Fails against the unmodified tree: 6 of 6.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, repoSource, method, loadMethod, loadFn, loadUmd } from './source.mjs';

const OM = repoSource('ar-app/js/offline-manager.js');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function page({ hour = 12, waits = new Promise(() => {}) } = {}) {
    const shows = [], timers = [];
    const parts = { icon: { className: '' }, label: { textContent: '' } };
    const on = new Set();
    const indicator = {
        classList: { add: (c) => on.add(c), remove: (c) => on.delete(c), toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) },
        querySelector: (sel) => (sel === '.micon' ? parts.icon : parts.label),
    };
    const scope = {
        window: { firebase: { firestore: () => ({ waitForPendingWrites: () => { shows.push('asked'); return waits; } }) } },
        document: { getElementById: (id) => (id === 'offline-indicator' ? indicator : null) },
        setTimeout: (fn) => timers.push(fn), clearTimeout: (id) => { timers[id - 1] = null; },
        Date: class extends Date { getHours() { return hour; } },
    };
    const manager = { isOnline: true, limit: false, _statesT: (key, text) => text, updateWritingTaskOfflineState() {}, _confirmOffline() {} };
    for (const name of ['limitReached', '_limitText', 'updateOfflineIndicator']) manager[name] = loadMethod(OM, name, scope);
    return { manager, asked: () => shows.length, later: () => timers.forEach((fn) => fn && fn()), said: () => (on.has('visible') ? parts.label.textContent : null), parts };
}

test('while something waits the line says that it is safe and when to open the app again', async () => {
    const p = page();
    p.manager.limitReached();
    p.manager.limitReached();
    assert.equal(p.asked(), 1, 'asked once, however often a page hears of the limit');
    p.later();
    assert.equal(p.said(), 'The app has reached its limit for today. Your work is safe on the device. To send it, open the app on the same device tomorrow after 10:00.');
    assert.match(p.parts.icon.className, /micon-clock/);
    // The same morning, before ten.
    const early = page({ hour: 8 });
    early.manager.limitReached();
    early.later();
    assert.match(early.said(), /open the app on the same device after 10:00\.$/);
    // A lost connection is still said as such.
    p.manager.isOnline = false;
    p.manager.updateOfflineIndicator();
    assert.match(p.said(), /offline/);
});

test('the report\'s page says it under the Submit bar too, where the student looks after Submit', () => {
    const page = {};
    const bar = { insertAdjacentElement: (where, el) => { assert.equal(where, 'afterend'); page[el.id] = el; } };
    const draw = loadMethod(OM, '_limitBySubmit', { document: {
        getElementById: (id) => (id === 'writing-actions' ? bar : page[id] || null),
        createElement: () => ({ style: {}, remove() { delete page[this.id]; } }),
    } });
    const manager = { isOnline: true, limit: true, _limitText: () => 'The app has reached its limit' };
    draw.call(manager);
    draw.call(manager);
    assert.equal(page['writing-limit-note'].textContent, 'The app has reached its limit');
    manager.limit = false;
    draw.call(manager);
    assert.equal(page['writing-limit-note'], undefined);
    assert.match(method(OM, 'updateWritingTaskOfflineState'), /this\._limitBySubmit\(\);/);
});

test('with nothing waiting nothing is said, and the line goes once all is sent', async () => {
    const idle = page({ waits: Promise.resolve() });
    idle.manager.limitReached();
    await tick();
    idle.later();
    assert.equal(idle.said(), null);

    let sent;
    const p = page({ waits: new Promise((resolve) => { sent = resolve; }) });
    p.manager.limitReached();
    p.later();
    assert.ok(p.said());
    sent();
    await tick();
    assert.equal(p.said(), null);
    p.manager.limitReached();
    assert.equal(p.asked(), 2, 'and another day it is said again');
});

test('a write of the report that has no answer after 20 seconds asks why, once, and only with a network', async () => {
    const asked = [], timers = [], heard = [];
    const watch = loadMethod(OM, 'watchWrite', { setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: (id) => { timers[id - 1].fn = null; } });
    let code = 'resource-exhausted';
    const ref = { firestore: { runTransaction: async (work) => { asked.push(1); await work({ get: async () => null }); if (code) throw Object.assign(new Error(code), { code }); } } };
    const page = { isOnline: true, limitReached: () => heard.push(1) };
    const waiting = () => new Promise(() => {});
    watch.call(page, waiting(), ref);
    watch.call(page, waiting(), ref);
    assert.deepEqual(timers.map((t) => t.ms), [20000], 'one at a time');
    timers[0].fn();
    await tick();
    assert.equal(asked.length, 1);
    assert.equal(heard.length, 1);
    // A slow line is not the limit.
    code = 'unavailable';
    watch.call(page, waiting(), ref);
    timers[1].fn();
    await tick();
    assert.equal(heard.length, 1);
    // Offline, and with the write answered, nothing is asked.
    page.isOnline = false;
    watch.call(page, waiting(), ref);
    timers[2].fn();
    page.isOnline = true;
    watch.call(page, Promise.resolve(), ref);
    await tick();
    assert.equal(timers[3].fn, null);
    assert.equal(asked.length, 2);
    const app = appSource();
    for (const name of ['_sendDraftNow', '_finalizeTeamDraft']) assert.match(method(app, name), /OfflineManager\?\.watchWrite\?\.\(/, name);
});

test('the check-in for the seat and the sending of a report tell the page', async () => {
    const heard = [];
    const OfflineManager = { limitReached: () => heard.push('limit') };
    const tell = loadFn(repoSource('ar-app/js/recorder-seat.js'), 'tellLimit', { global: { OfflineManager } });
    tell({ code: 'unavailable' });
    tell(undefined);
    assert.equal(heard.length, 0);
    tell({ code: 'resource-exhausted' });
    assert.equal(heard.length, 1);
    assert.match(repoSource('ar-app/js/recorder-seat.js'), /c\.checking = false;\s*tellLimit\(err\);/);

    for (const code of ['unavailable', 'resource-exhausted']) {
        const { SessionLock: lock } = loadUmd('ar-app/js/session-lock.js', {
            navigator: { onLine: true }, document: { addEventListener() {} }, console: { warn() {}, error() {} }, OfflineManager,
            firebase: { firestore: { FieldValue: { serverTimestamp: () => 0 } } }, setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, removeEventListener() {},
        });
        lock.db = { collection: () => ({ doc: (k) => k }), runTransaction: async () => { throw Object.assign(new Error(code), { code }); } };
        await lock.commitSubmission('T001__story__loc0', 1);
    }
    assert.equal(heard.length, 2);
});

test('the line of a team answer that waits names the limit, also after a lost connection', async () => {
    const told = [];
    const codes = ['unavailable', 'unavailable', 'resource-exhausted', 'resource-exhausted'];
    const ref = { get: async () => ({ exists: false, data: () => null }) };
    const phone = {
        teamId: 'T001', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, currentRole: 'recorder',
        _getDb: () => ({
            collection: () => ({ doc: () => ref }),
            async runTransaction(work) {
                const code = codes.shift();
                if (code) throw Object.assign(new Error(code), { code });
                return work({ get: ref.get, set() {} });
            },
        }),
        _teamDecisionDocId: (id) => 'T001__' + id,
    };
    const claim = loadMethod(repoSource('ar-app/js/decision-system.js'), '_claimOfficialAnswer', {
        window: {}, DecisionSystem: { _liveLessonRef: () => null, _roleClaimRef: () => null }, setTimeout: (go) => { setImmediate(go); },
    });
    await claim.call(phone, { id: 'opt1' }, { decision: { id: 'dp1' }, onWait: (atLimit) => told.push(!!atLimit) });
    assert.deepEqual(told, [false, true]);
});
