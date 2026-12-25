/**
 * A normally ended lesson shows the ordinary waiting room, not "check your
 * device's date and time".
 *
 * _onLiveSessionSnapshot's branch 2b is for "a doc still marked 'active' but past
 * its clock": a lesson whose teacher tab closed before the auto-lock could fire.
 * It fires only for a doc still 'active'. The candidate filter admits any doc
 * within the two-hour stale grace, so the class's newest doc after an ordinary
 * lesson, LOCKED by the hub's auto-lock at the deadline or ENDED by the teacher,
 * is past its clock and not live. For a device not already in the run that doc
 * falls through to branch 4, where its spent clock makes stoppedMidRun false and
 * the student gets the 'waiting' room with Change role and the Week 0 training
 * mission. Branch 4's own comment names what its clock test avoids: "state alone
 * would turn the ordinary between-periods wait into 'Session ended / Time's up'
 * and hide Change role and the training mission in exactly the window they exist
 * for".
 *
 * Pinned unchanged: an 'active' doc past its clock still renders 'ended-stale'
 * (the teacher-tab-closed and skewed-device cases are indistinguishable without a
 * trusted clock); a locked/ended doc with time LEFT still renders plain 'ended' (a
 * run the teacher stopped from inside); the 60 s tolerance and the two-hour
 * candidate grace stand; a device already in the run still takes the lock-out
 * path.
 *
 * A lesson still 'active' but MORE than two hours past its clock is left out of
 * the candidates. It is either forgotten or running now for a phone that is hours
 * ahead (or a class whose teacher's computer was hours behind at Start), and the
 * student saw only "Waiting for your teacher…" for the whole lesson. The wait now
 * names the clock ('waiting-clock').
 *
 * Fails against the tree without 'waiting-clock': 2 of 2 (the two that name it).
 *
 * Setting the clock right writes nothing to the class's record, so no snapshot
 * followed and the student who did as told waited on through a running lesson.
 * The record is looked at again once a lesson in it is on by the phone's clock.
 * Fails without _lookAgainOnceTheClockIsRight: 1 (the last).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, method } from './source.mjs';

const APP = appSource();

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const handler = (() => {
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${method(APP, '_onLiveSessionSnapshot')} });`)();
})();

const MIN = 60 * 1000;

/**
 * One class doc as the hub leaves it. `startedAgoMs` back, `durationMs` long.
 * The hub's auto-lock writes state 'locked' at the deadline; End writes
 * 'ended'; a teacher tab that closed leaves 'active'.
 */
function doc(state, { startedAgoMs, durationMs = 45 * MIN } = {}) {
    return { state, classId: 'C01', className: 'Class 1',
        liveStartTimeMs: Date.now() - startedAgoMs, durationMs, sessionId: 'S' };
}

/** Drive the real handler with stubs that only record what it decided. */
function run(docs, { inRun = false } = {}) {
    const out = [];
    const priorWin = globalThis.window, priorLS = globalThis.localStorage, priorLog = console.log;
    globalThis.window = {};
    globalThis.localStorage = { getItem: () => null, removeItem() {} };
    console.log = () => {};
    const s = {
        ...handler,
        _inLiveScenario: inRun,
        _liveSession: inRun ? { sessionId: 'S' } : null,
        _liveDiag: null,
        _renderWaitingRoom: (state) => out.push('render:' + state),
        showScreen: (id) => out.push('show:' + id),
        _lockOutLiveSession: () => out.push('lockout'),
        _dropIntoLiveScenario: () => out.push('drop-in'),
        _courseComplete: () => false,
        _enterRevisionMode() {}, _cacheActiveSession() {}, _clearLiveSessionEnded() {}, _renderWaitingDiag() {},
        _readActiveScenario: () => null,
    };
    try {
        s._onLiveSessionSnapshot({ forEach: (fn) => docs.forEach((d, i) => fn({ id: 'd' + i, data: () => d })) });
    } finally {
        globalThis.window = priorWin;
        globalThis.localStorage = priorLS;
        console.log = priorLog;
    }
    return out;
}

test('a LOCKED doc past its clock is the ordinary between-periods wait', () => {
    // The hub's silent auto-lock at the deadline — the normal end of every
    // lesson. 90 minutes on from a 45-minute start, well inside the grace.
    assert.deepEqual(run([doc('locked', { startedAgoMs: 90 * MIN })]),
        ['render:waiting', 'show:waiting-room-screen']);
});

test('an ENDED doc past its clock is the ordinary between-periods wait', () => {
    assert.deepEqual(run([doc('ended', { startedAgoMs: 90 * MIN })]),
        ['render:waiting', 'show:waiting-room-screen']);
});

test('the fall-through carries the state test its own header describes', () => {
    const body = code(APP);
    const at = body.indexOf("if (pastItsClock && newestOnClock.state === 'active') {");
    assert.ok(at > 0, 'branch 2b tests the state');
    assert.match(body.slice(at, at + 300), /_renderWaitingRoom\('ended-stale'\)/);
    assert.equal(body.indexOf('if (pastItsClock) {'), -1, 'no clock-only fall-through remains');
});

test('still holds: an ACTIVE doc past its clock says so, with the clock hint', () => {
    // The teacher-tab-closed case and the fast-device case are the same
    // signal; 'ended-stale' is the one screen that is true for both.
    assert.deepEqual(run([doc('active', { startedAgoMs: 90 * MIN })]),
        ['render:ended-stale', 'show:waiting-room-screen']);
});

test('still holds: a run stopped with time LEFT is the plain ended screen', () => {
    // Locked ten minutes into a lesson: the teacher stopped a run the class
    // was inside. Branch 4's stoppedMidRun — no clock hint, spinner hidden.
    assert.deepEqual(run([doc('locked', { startedAgoMs: 10 * MIN })]),
        ['render:ended', 'show:waiting-room-screen']);
    assert.deepEqual(run([doc('ended', { startedAgoMs: 10 * MIN })]),
        ['render:ended', 'show:waiting-room-screen']);
});

test('still holds: a device already in the run takes the lock-out path', () => {
    // The deadline capture lives there; the waiting room would skip the
    // end-of-session auto-submit.
    assert.deepEqual(run([doc('locked', { startedAgoMs: 90 * MIN })], { inRun: true }), ['lockout']);
    assert.deepEqual(run([doc('active', { startedAgoMs: 90 * MIN })], { inRun: true }), ['lockout']);
});

test('an ACTIVE doc hours past its clock is a wait that names the clock', () => {
    const wait = ['render:waiting-clock', 'show:waiting-room-screen'];
    assert.deepEqual(run([doc('active', { startedAgoMs: 180 * MIN })]), wait, 'a phone 3 hours ahead');
    assert.deepEqual(run([doc('active', { startedAgoMs: 2 * 24 * 60 * MIN })]), wait, 'two days');
    assert.deepEqual(run([doc('ended', { startedAgoMs: 60 * MIN }), doc('active', { startedAgoMs: 180 * MIN })]), wait,
        'the last lesson ended, and a new one runs from a computer hours behind');
    assert.deepEqual(run([doc('ended', { startedAgoMs: 180 * MIN })]), ['render:waiting', 'show:waiting-room-screen'], 'a lesson that ended says nothing');
});

test('the wait that names the clock is the ordinary waiting room with one more line', () => {
    const line = (state, currentLanguage) => {
        const els = {};
        const ctx = { document: { getElementById: (id) => (els[id] = els[id] || { style: {} }) } };
        loadMethod(APP, '_renderWaitingRoom', ctx).call({ currentLanguage, teamName: 'Atlas', _resolvePracticeScenarioId: () => 'week0' }, state);
        return [els['waiting-room-title'].textContent, els['waiting-room-sub'].textContent, els['waiting-room-changerole'].style.display, els['waiting-room-training'].style.display];
    };
    for (const [lang, more] of [['en', " If your class has already started, check your device's date and time."],
        ['el', ' Αν το μάθημα της τάξης σου έχει ήδη ξεκινήσει, έλεγξε την ημερομηνία και την ώρα της συσκευής σου.']]) {
        const plain = line('waiting', lang), clock = line('waiting-clock', lang);
        assert.deepEqual(clock, [plain[0], plain[1] + more, plain[2], plain[3]]);
    }
});

test('a phone whose clock is set right while it waits gets into the lesson', () => {
    for (const [ahead, wait] of [[180, 'waiting-clock'], [60, 'ended-stale']]) {
        const real = Date.now();
        let off = ahead * MIN;
        const out = [], timers = new Map();
        const ctx = {
            Date: class extends Date { static now() { return real + off; } },
            setInterval: (fn) => { timers.set(timers.size + 1, fn); return timers.size; },
            clearInterval: (id) => { timers.delete(id); },
            window: {}, localStorage: { getItem: () => null, removeItem() {} }, console: { log() {}, warn() {} },
            document: { getElementById: () => null },
        };
        const s = {
            _liveDiag: null, _inLiveScenario: false, _liveSessionUnsub: () => {},
            _renderWaitingRoom: (state) => out.push(state),
            showScreen() {}, _courseComplete: () => false, _cacheActiveSession() {}, _renderWaitingDiag() {},
            _readActiveScenario: () => null,
            _lookAgainOnceTheClockIsRight: loadMethod(APP, '_lookAgainOnceTheClockIsRight', ctx),
            _onLiveSessionSnapshot: loadMethod(APP, '_onLiveSessionSnapshot', ctx),
            _dropIntoLiveScenario: () => out.push('drop-in'),
        };
        const lesson = { state: 'active', sessionId: 'S', liveStartTimeMs: real - 5 * MIN, durationMs: 45 * MIN };
        const tick = () => [...timers.values()].forEach(fn => fn());
        s._onLiveSessionSnapshot({ forEach: (fn) => fn({ id: 'S', data: () => lesson }) });
        tick();
        assert.deepEqual(out, [wait], 'the clock is still wrong');
        off = 0;
        tick();
        assert.deepEqual(out, [wait, 'drop-in'], `${ahead} minutes ahead, then right`);
        assert.equal(timers.size, 0, 'and it stops looking');
    }
});
