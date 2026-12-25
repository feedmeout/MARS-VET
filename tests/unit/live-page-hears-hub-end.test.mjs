/**
 * End pressed on the hub ends the live lesson page open in the next tab.
 *
 * The hub drops the shared 'marsvet-active-session' record on the local echo of
 * its End, before the server has the write (hub controller, endClassSession).
 * The live page then read the lesson's document once, was told "active", and
 * kept its teams, "Active Teams 2" and all, under a lesson that was over: no
 * summary, no Open grading, until the page was reloaded. It now follows the
 * document until it says the lesson ended.
 *
 * BEHAVIOURAL: the real dashboard.js; the document answers as the emulator did
 * with both pages open (first "active", then the End).
 *
 * Fails against the unmodified tree: 1 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

const SRC = repoSource('ar-app/teacher-dashboard/dashboard.js');
const KEY = 'marsvet-active-session';
const LESSON = { sessionId: 'one', teacherId: 'uid-t', className: 'Live 1', classId: 'C01', state: 'active',
    startTime: '2026-12-02T09:05:00.000Z', durationMs: 45 * 60000 };

function page() {
    const store = new Map([[KEY, JSON.stringify(LESSON)]]);
    let doc = { ...LESSON }, meta = {};
    const watching = new Set();
    const snap = () => ({ exists: !!doc, id: 'one', metadata: { ...meta }, data: () => ({ ...doc }) });
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {},
        setInterval: () => 0, clearInterval() {},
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
    for (const name of ['updateSessionLockUI', 'renderSpatialMarkers', 'renderGroups', 'updateKPIs', 'updateSpatialVisualization',
        '_clearSelection', '_refreshTeamsListenerScope', '_armSessionAutoLock', 'setupRealtimeListeners']) D[name] = () => {};
    const shown = [];
    D._showEndSummary = (s) => { if (s) shown.push(s); };
    D.teacherScope = { uid: 'uid-t', isAdmin: false };
    D.db = { collection: () => ({ doc: (id) => ({
        get: async () => snap(),
        onSnapshot(...args) {
            const f = args.find((a) => typeof a === 'function');
            if (id === 'one') { watching.add(f); f(snap()); }
            return () => watching.delete(f);
        },
    }) }) };
    D.classSession = { ...LESSON };
    D.groups = { 'Team Apex': {}, 'Team Quest': {} };
    return {
        D, shown,
        settle: () => new Promise((r) => setImmediate(r)),
        record: (value) => { if (value) store.set(KEY, JSON.stringify(value)); else store.delete(KEY); D._adoptLocalSessionRecord(); },
        server: (over, m = {}) => { doc = over && { ...doc, ...over }; meta = m; [...watching].forEach((f) => f(snap())); },
        watching: () => watching.size,
    };
}
const END = { state: 'ended', endTime: '2026-12-02T09:50:00.000Z' };

test('the record goes before the server has the End: the page ends when it arrives', async () => {
    const p = page();
    p.record(null);
    await p.settle();
    assert.deepEqual(p.shown, [], 'nothing says yet that the lesson is over');
    p.server(END, { hasPendingWrites: true });
    assert.deepEqual(p.shown, [], 'an End the server may still refuse');
    p.server(END);
    await p.settle();
    assert.equal(p.shown.length, 1);
    assert.equal(p.shown[0].teams, 2, 'the teams are counted before they go');
    assert.deepEqual(Object.keys(p.D.groups), []);
    assert.equal(p.watching(), 0, 'and the page stops following the lesson');
});

test('an End the server already has ends the page at once', async () => {
    const p = page();
    p.server(END);
    p.record(null);
    await p.settle();
    assert.equal(p.shown.length, 1);
    assert.deepEqual(Object.keys(p.D.groups), []);
});

test('a record that vanished for another reason leaves the lesson on the page', async () => {
    const p = page();
    p.record(null);
    p.server({ state: 'locked' });
    await p.settle();
    assert.deepEqual(p.shown, []);
    assert.deepEqual(Object.keys(p.D.groups), ['Team Apex', 'Team Quest']);
});

test('the next lesson, adopted first, is not ended by the one before it', async () => {
    const p = page();
    p.record(null);
    p.record({ ...LESSON, sessionId: 'two' });
    p.server(END);
    await p.settle();
    assert.deepEqual(p.shown, []);
    assert.equal(p.D.classSession.sessionId, 'two');
    assert.equal(p.watching(), 0);
});
