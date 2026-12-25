/**
 * A second computer whose clock is hours ahead does not close a running lesson.
 *
 * Every open teacher page locks the lesson at its end, by its own clock. The
 * record's times are those of the computer that started the lesson. A computer
 * whose time was set by hand in the wrong time zone (the classroom's PC with
 * the live page on the wall) is two or ten hours ahead: as its hub or live page
 * opened, the running lesson was locked as over, every phone handed its report
 * in half written, and each Unlock on the teacher's own computer was undone at
 * once. Such a page now asks the site for the time first
 * (AppState.timeLeftByTheSite) and waits for the lesson's own end.
 *
 * The computer that started the lesson keeps its own clock, and where the site
 * does not answer the lock goes up as before.
 *
 * Until then the page shows the lesson as running. It read "TIME IS UP … Press End
 * Session" ten minutes into the lesson, and End hands in every open report.
 *
 * Fails against the tree without timeLeftByTheSite: 5 of the first 5; the sixth and
 * the eighth fail where its answer is not kept for the page. The last fails where the
 * hub reads a paused lesson by its own clock.
 *
 * The computer here is one with Chrome 90 or Safari 15, which have no
 * AbortSignal.timeout: with it the question was never sent there, and the
 * lesson was locked for the class. Five of the first eight fail against that tree.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { fn, hubSource, loadMethod, repoSource } from './source.mjs';

const MIN = 60 * 1000;
const NOW = Date.parse('2027-02-03T08:20:00Z');

/** The real AppState on a computer `ahead` minutes ahead of the site; `site` false: no answer. */
function computer(ahead, site = true) {
    const ctx = {
        Date: class extends Date { static now() { return NOW + ahead * MIN; } },
        AbortController, AbortSignal: {}, console: { warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        fetch: async () => {
            if (!site) throw new Error('offline');
            return { headers: { get: (n) => (n === 'date' ? new Date(NOW).toUTCString() : null) } };
        },
        timers: [],
    };
    ctx.setTimeout = (run, ms) => { const timer = { run, ms }; ctx.timers.push(timer); return timer; };
    ctx.clearTimeout = (timer) => { ctx.timers = ctx.timers.filter((t) => t !== timer); };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(repoSource('ar-app/js/app-state.js'), ctx);
    return ctx;
}
const lesson = (startedAgo) => ({ sessionId: 'one', state: 'active', liveStartTimeMs: NOW - startedAgo * MIN, durationMs: 45 * MIN });

const left = (ahead, startedAgo, site) => computer(ahead, site).AppState.timeLeftByTheSite(lesson(startedAgo));

test('the site says how long the lesson still runs, when this computer is ahead', async () => {
    assert.equal(await left(120, 10), 35 * MIN);
    assert.equal(await left(600, 44), 1 * MIN);
    assert.equal(await left(20, 26), 19 * MIN);
});

test('it is over by both, the clocks agree, or nothing answers: no time is left', async () => {
    assert.equal(await left(120, 46), 0);
    assert.equal(await left(0, 50), 0);
    assert.equal(await left(3, 43), 0, 'a small difference is not a wrong clock');
    assert.equal(await left(-120, 10), 0);
    assert.equal(await left(120, 10, false), 0);
    assert.equal(await left(120, -110), 0, 'started by a computer as far ahead: its own time counts');
});

test('a site that does not answer is waited for four seconds', async () => {
    const pc = computer(120);
    pc.fetch = (_url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))));
    const asked = pc.AppState.timeLeftByTheSite(lesson(10));
    assert.deepEqual(pc.timers.map((t) => t.ms), [4000]);
    pc.timers[0].run();
    assert.equal(await asked, 0);
    assert.equal(pc.timers.length, 0);
});

/** The hub's silent lock on such a computer; the fields it writes, and the timer it arms. */
async function hubLock(ahead, startedAgo, opts = {}) {
    const ctx = computer(ahead);
    const wrote = [];
    Object.assign(ctx, {
        currentSession: lesson(startedAgo), sessionAutoLockTimer: null, db: {},
        SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' },
        firebase: { firestore: { FieldValue: { increment: (n) => n } } },
        _sessionWrite: async (run) => { await run(); return true; },
        hubT: (k, f) => f, mcUpdateSessionUI() {}, mcShowSessionMessage() {},
    });
    ctx.AppState.changeLesson = async (db, session, fields) => { wrote.push(fields); };
    vm.runInContext([fn(hubSource(), '_lockLater'), fn(hubSource(), 'lockClassSession')].join('\n'), ctx);
    await ctx.lockClassSession({ silent: true, ...opts });
    return { wrote: wrote.map((f) => f.lockedReason), waits: ctx.timers.map((t) => t.ms), state: ctx.currentSession.state };
}

test('the hub waits for the lesson\'s own end, and locks at it', async () => {
    assert.deepEqual(await hubLock(120, 10), { wrote: [], waits: [35 * MIN], state: 'active' });
    assert.deepEqual(await hubLock(120, 46), { wrote: ['time-expired'], waits: [], state: 'locked' });
    assert.deepEqual(await hubLock(0, 45), { wrote: ['time-expired'], waits: [], state: 'locked' });
});

test('the computer that started the lesson locks by its own clock', async () => {
    const at = hubSource().indexOf('// Auto-lock when the shared clock runs out');
    assert.match(hubSource().slice(at, at + 900), /lockClassSession\(\{ silent: true, startedHere: true \}\);/);
    assert.deepEqual(await hubLock(20, 25, { startedHere: true }), { wrote: ['time-expired'], waits: [], state: 'locked' });
});

test('the live page does the same', async () => {
    const run = async (ahead, startedAgo, startedHere) => {
        const ctx = computer(ahead);
        const wrote = [];
        ctx.AppState.changeLesson = async (db, session, fields) => { wrote.push(fields.lockedReason); };
        const page = {
            classSession: lesson(startedAgo), db: {}, _startedHere: startedHere, _sessionAutoLockTimer: null,
            _sessionWrite: async (write) => { await write(); return true; },
            _persistLocalSessionRecord() {}, updateSessionLockUI() {}, addActivityItem() {},
        };
        const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');
        for (const name of ['_clearSessionAutoLock', '_autoLockExpiredSession']) page[name] = loadMethod(DASH, name, ctx);
        await page._autoLockExpiredSession();
        return { wrote, waits: ctx.timers.map((t) => t.ms) };
    };
    assert.deepEqual(await run(120, 10), { wrote: [], waits: [35 * MIN] });
    assert.deepEqual(await run(120, 46), { wrote: ['time-expired'], waits: [] });
    assert.deepEqual(await run(20, 25, 'one'), { wrote: ['time-expired'], waits: [] }, 'started on this page');
});

/** The hub and the live page as they stand on such a computer, over the real functions. */
async function screens(ahead, startedAgo) {
    const ctx = computer(ahead);
    const elements = {};
    const wrote = [];
    ctx.document = { activeElement: null, getElementById: (id) => (elements[id] ||= {
        style: {}, classList: { add() {}, remove() {} }, contains: () => false, focus() {} }) };
    Object.assign(ctx, {
        currentSession: { ...lesson(startedAgo), className: 'A' }, sessionAutoLockTimer: null, db: {},
        SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' },
        firebase: { firestore: { FieldValue: { increment: (n) => n } } },
        _sessionWrite: async (run) => { await run(); return true; },
        hubT: (k, f) => f, mcShowSessionMessage() {}, mcSyncAttnRail() {}, mcRefreshAttnRail() {}, mcAttnRailWanted: () => true,
        mcTabChosen: true, mcV2Escape: String, mcShownClassName: String, mcScenarioDisplayName: () => 'Story', _mcLastAnnouncedState: null,
    });
    ctx.AppState.getSelectedClassName = () => 'A';
    ctx.AppState.changeLesson = async (db, session, fields) => { wrote.push(fields.state); };
    vm.runInContext(['_lockLater', 'lockClassSession', 'mcUpdateSessionUI'].map((n) => fn(hubSource(), n)).join('\n'), ctx);
    await ctx.lockClassSession({ silent: true });
    ctx.mcUpdateSessionUI();   // as every half minute
    const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');
    const page = { classSession: lesson(startedAgo), db: {}, _sessionAutoLockTimer: null, _renderHeaderContext() {},
        _sessionWrite: async (write) => { await write(); return true; }, _persistLocalSessionRecord() {}, addActivityItem() {} };
    for (const name of ['_clearSessionAutoLock', '_autoLockExpiredSession', '_lessonTimeIsUp', 'updateSessionLockUI']) page[name] = loadMethod(DASH, name, ctx);
    await page._autoLockExpiredSession();
    page.updateSessionLockUI();
    return { ctx, wrote, hub: elements['mc-session-status-content'].innerHTML, badge: elements['session-status-badge'].textContent };
}

test('while the lesson goes on, both pages show it as running, and the hub names the clock', async () => {
    const { wrote, hub, badge } = await screens(120, 10);
    assert.deepEqual(wrote, []);
    assert.match(hub, /ACTIVE/);
    assert.match(hub, /Check your computer's clock/);
    assert.doesNotMatch(hub, /TIME IS UP|Press End Session/);
    assert.equal(badge, 'Active');
});

test('at the lesson\'s own end both say that the time is up', async () => {
    const { wrote, hub, badge } = await screens(120, 46);
    assert.deepEqual(wrote, ['locked', 'locked']);
    assert.match(hub, /TIME IS UP/);
    assert.equal(badge, 'Time is up');
});

test('a pause ended on such a page is written, and one request with no answer locks nothing', async () => {
    const { ctx } = await screens(120, 10);
    const { AppState } = ctx;
    assert.equal(AppState.lessonTimeIsUp(lesson(10)), false, 'Unlock asks this of the record (changeLesson)');
    assert.equal(AppState.lessonTimeIsUp({ ...lesson(10), sessionId: 'another' }), true, 'the answer is about one lesson');
    ctx.fetch = async () => { throw new Error('offline'); };
    assert.equal(await AppState.timeLeftByTheSite(lesson(10)), 35 * MIN);
});

test('a pause made on the teacher\'s own computer is a pause here too: Unlock is offered, and Start asks first', async () => {
    const { ctx } = await screens(120, 10);
    const seen = {};
    ctx.document.getElementById = (id) => (seen[id] ||= { style: {}, classList: { add() {}, remove() {} }, contains: () => false, focus() {} });
    vm.runInContext([fn(hubSource(), 'mcAttnRailWanted'), fn(hubSource(), 'lessonRuns'), fn(hubSource(), 'mcOneLiveNoteHtml'), 'function mcForgetAnnouncedState() {}'].join('\n'), ctx);
    ctx.currentSession = { ...lesson(10), className: 'A', state: 'locked', lockedAt: new Date(NOW).toISOString() };
    ctx.mcUpdateSessionUI();
    assert.match(seen['mc-session-status-content'].innerHTML, /LOCKED/);   // read "The last session ended locked"
    assert.equal(seen['mc-unlock-session-btn'].style.display, 'inline-block');
    assert.equal(seen['mc-start-session-controls'].style.display, 'none');
    // Start in another class goes by the same (startClassSession): it ended the paused lesson unasked.
    assert.equal(ctx.lessonRuns(ctx.currentSession), true);
    assert.match(ctx.mcOneLiveNoteHtml('B'), /One live lesson at a time/);
    // Its own end is the end, half an hour later the tab is free for the next one.
    const late = await screens(120, 80);
    vm.runInContext([fn(hubSource(), 'mcAttnRailWanted'), fn(hubSource(), 'lessonRuns')].join('\n'), late.ctx);
    late.ctx.currentSession = { ...lesson(80), state: 'locked', lockedAt: new Date(NOW - 35 * MIN).toISOString() };
    assert.deepEqual([late.ctx.mcAttnRailWanted(), late.ctx.lessonRuns(late.ctx.currentSession)], [false, false]);
});
