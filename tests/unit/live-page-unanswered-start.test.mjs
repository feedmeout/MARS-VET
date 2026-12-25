/**
 * The live lesson page opens with its lesson although the server's answer to
 * "which lesson is open?" does not come.
 *
 * The page asked that before it drew anything and waited without a limit. On a
 * slow line the header showed no clock and "Start session" in the middle of a
 * lesson. With the hub open in the next tab, and an earlier tab of the same
 * browser killed rather than closed (25 Dec 2026, emulator, 3 of 5 openings),
 * the SDK gave the query no answer until something else changed: the page stood
 * like that for more than thirty seconds, with no teams and no alerts, although
 * this browser had the lesson in its storage.
 *
 * BEHAVIOURAL: the real dashboard.js over a query that never settles.
 *
 * Fails against the unmodified tree: 2 of 3 (the answered case passes).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

const SRC = repoSource('ar-app/teacher-dashboard/dashboard.js');
const LESSON = { sessionId: 'one', teacherId: 'uid-t', className: 'Live 1', classId: 'C01', classCode: 'MARS-ABCD',
    startTime: new Date(Date.now() - 5 * 60000).toISOString(), liveStartTimeMs: Date.now() - 5 * 60000,
    durationMs: 45 * 60000, autoLockAfterMinutes: 45, state: 'active' };

function opening({ stored, answer }) {
    const store = new Map(stored ? [['marsvet-active-session', JSON.stringify(stored)]] : []);
    const timers = [];
    const query = { where: () => query, orderBy: () => query, limit: () => query, onSnapshot: () => () => {},
        get: () => (answer ? Promise.resolve(answer) : new Promise(() => {})) };
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: (f, ms) => { timers.push([ms, f]); return timers.length; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k) },
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        addEventListener() {}, dispatchEvent() {}, location: { pathname: '/teacher-dashboard/index.html', href: '' },
    };
    ctx.window = ctx;
    withMV(ctx);
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const D = ctx.window.Dashboard;
    const header = [];
    D.updateSessionLockUI = () => header.push((D.classSession && D.classSession.sessionId) || (D._classSessionRecoveryFailed ? 'unknown' : 'none'));
    for (const name of ['_refreshTeamsListenerScope', '_armSessionAutoLock', '_showEndSummary', '_refreshClassSessionCutoff',
        '_watchClassSessionDoc']) D[name] = () => {};
    D.teacherScope = { uid: 'uid-t', isAdmin: false };
    D.db = { collection: () => ({ where: () => query, doc: () => ({ onSnapshot: () => () => {}, get: async () => ({ exists: false }) }) }) };
    let ready = false;
    const done = D._initClassSession().then(() => { ready = true; });
    return { D, header, done, ready: () => ready,
        // Every deadline of up to ten seconds passes, as often as the page sets one.
        wait: async () => { for (let i = 0; i < 4; i++) { timers.splice(0).filter(([ms]) => ms <= 10000).forEach(([, f]) => f()); await new Promise((r) => setImmediate(r)); } } };
}

test('no answer: the lesson of this browser is on the page at once, and the page goes on', async () => {
    const p = opening({ stored: LESSON });
    assert.deepEqual(p.header, ['one'], 'shown before the answer');
    await p.wait();
    assert.equal(p.ready(), true, 'the teams and the alerts follow after ten seconds at most');
    assert.equal(p.header.at(-1), 'one');
});

test('no answer and no lesson known here: the page says that it could not check, not that there is none', async () => {
    const p = opening({});
    await p.wait();
    assert.equal(p.ready(), true);
    assert.equal(p.header.at(-1), 'unknown');
});

test('an answer with a newer lesson replaces the one of this browser', async () => {
    const doc = { id: 'two', data: () => ({ ...LESSON, sessionId: 'two', startTime: new Date().toISOString() }) };
    const p = opening({ stored: LESSON, answer: { empty: false, docs: [doc] } });
    await p.done;
    assert.equal(p.D.classSession.sessionId, 'two');
});
