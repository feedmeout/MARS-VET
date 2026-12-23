/** Lock pauses work. The original lesson clock still runs on each phone. */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, loadUmd, loadMethod, repoSource } from './source.mjs';

const hub = hubSource();
const { AppState } = loadUmd('ar-app/js/app-state.js');
const noop = () => {};
const minute = 60000;

function panel() {
    const now = Date.now();
    const session = { className: 'A', sessionId: 'one', state: 'locked', lockedAt: new Date(now - 31 * minute).toISOString(),
        startTime: new Date(now - 35 * minute).toISOString(), liveStartTimeMs: now - 35 * minute,
        autoLockAfterMinutes: 45, durationMs: 90 * minute };
    const elements = {};
    const byId = id => {
        if (!elements[id]) elements[id] = { style: {}, classList: { add: noop, remove: noop }, contains: () => false };
        return elements[id];
    };
    let emit;
    const timers = new Set();
    const ctx = {
        AppState: { ...AppState, getSelectedClassName: () => 'A' },
        db: { collection: () => ({ doc: () => ({ onSnapshot(...args) { emit = args.find(f => typeof f === 'function'); } }) }) },
        sessionDocUnsub: null, currentSession: session, sessionAutoLockTimer: null,
        localStorage: { setItem: noop }, document: { getElementById: byId },
        SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' },
        mcSyncAttnRail: noop, mcRefreshAttnRail: noop, mcForgetAnnouncedState: noop, mcTabChosen: true,
        mcV2Escape: s => s, mcScenarioDisplayName: () => 'Story', mcShownClassName: s => s, hubT: (_k, f) => f,
        _mcLastAnnouncedState: null, startSessionUpdateInterval: noop,
        setTimeout: (_cb, ms) => { timers.add(ms); return ms; }, clearTimeout: id => timers.delete(id)
    };
    ctx.window = ctx;
    vm.runInNewContext(['mcAttnRailWanted', 'mcUpdateSessionUI', '_armAdoptedSessionClock', 'watchClassSessionDoc']
        .map(n => fn(hub, n)).join('\n'), ctx);
    ctx.watchClassSessionDoc();
    return { ctx, byId, timers, emit: data => emit({ id: 'one', exists: true, data: () => data }) };
}

test('31 minutes into a pause in a double period, the teacher still has End and Open live lesson', () => {
    const { ctx, byId } = panel();
    ctx.mcUpdateSessionUI();
    assert.equal(byId('mc-active-session-controls').style.display, 'flex');
    assert.equal(ctx.mcAttnRailWanted(), true);
    assert.match(byId('mc-session-status-content').innerHTML, /LOCKED/);
});

test('Unlock elsewhere and a change of duration both rearm the one remaining clock', () => {
    const { ctx, timers, emit } = panel();
    emit({ ...ctx.currentSession, state: 'active', lockedAt: null });
    assert.equal(timers.size, 1);
    assert.ok([...timers][0] > 54 * minute, 'uses durationMs like the phones');
    emit({ ...ctx.currentSession, durationMs: 60 * minute });
    assert.equal(timers.size, 1);
    assert.ok([...timers][0] > 24 * minute && [...timers][0] <= 25 * minute);
});

test('both teacher pages show time up when a lock write has not landed', () => {
    const { ctx, byId } = panel();
    const s = ctx.currentSession;
    s.state = 'active';
    s.durationMs = 30 * minute;
    ctx.mcUpdateSessionUI();
    assert.match(byId('mc-session-status-content').innerHTML, /TIME IS UP/);
    const update = loadMethod(repoSource('ar-app/teacher-dashboard/dashboard.js'), 'updateSessionLockUI', ctx);
    update.call({ classSession: s, _renderHeaderContext: noop, _shownClassName: String, _lessonTimeIsUp: AppState.lessonTimeIsUp });
    assert.equal(byId('session-status-badge').textContent, 'Time is up');
    assert.equal(byId('unlock-session-btn').style.display, 'none');
});

test('the hub offers Lock, Unlock or neither, and keeps the keyboard on the page', () => {
    const { ctx, byId } = panel();
    const s = ctx.currentSession, lock = byId('mc-lock-session-btn'), unlock = byId('mc-unlock-session-btn'), box = byId('mc-session-status-box');
    let focused = '';
    for (const [name, el] of Object.entries({ lock, unlock, box })) el.focus = () => { focused = name; ctx.document.activeElement = el; };
    const shown = () => [lock, unlock].map(el => el.style.display !== 'none');
    s.state = 'active';
    ctx.mcUpdateSessionUI();
    assert.deepEqual(shown(), [true, false]);
    lock.focus();
    s.state = 'locked';
    ctx.mcUpdateSessionUI();
    assert.deepEqual(shown(), [false, true]);
    assert.equal(focused, 'unlock');
    s.durationMs = 30 * minute;
    ctx.mcUpdateSessionUI();
    assert.deepEqual(shown(), [false, false], 'the time is up: there is nothing to unlock');
    assert.equal(focused, 'box');
});

test('the attention rail stops reporting missing students at the phone deadline, even before lock lands', () => {
    const rail = repoSource('ar-app/teacher-dashboard/attention-queue.js');
    const ctx = { window: { AppState }, SESSION_START_GRACE_MIN: 5 };
    vm.runInNewContext(['sessionIsLive', 'timeRanOut', 'sessionIsOpen', 'evalNotJoined']
        .map(n => fn(rail, n)).join('\n'), ctx);
    const start = Date.now();
    const session = { state: 'active', startTime: new Date(start).toISOString(),
        liveStartTimeMs: start, durationMs: 45 * minute };
    const teams = [{ id: 'one', name: 'One', roster: ['A', 'B'], members: [] }];
    assert.equal(ctx.evalNotJoined(session, teams, start + 44 * minute).length, 1);
    assert.equal(ctx.evalNotJoined(session, teams, start + 45 * minute).length, 0);
});
