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
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a method out of the class, skipping strings and comments. */
function lift(signature) {
    const start = APP.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = APP.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return APP.slice(start, i + 1);
}

const handler = (() => {
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${lift('_onLiveSessionSnapshot(snap) {')} });`)();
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
