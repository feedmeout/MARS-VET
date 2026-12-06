/**
 * Every page load of the finalize winner's device opened a ghost LA
 * session from the landing screen and never closed it.
 *
 * The fix taught _onPendingSubmissionFinalized to arm the LA session before the
 * analytics commit (trackSessionStart when LA is idle), record the event only
 * if _markWritingAnalyticsCommitted(finalizeKey) returned true, and close a
 * session it had armed itself — but that endSession sat INSIDE the guarded
 * block. When the key was already marked (the ordinary state after the first
 * pass, or after the offline fallback committed), the guard was false, the
 * block was skipped, and the session just armed stayed open.
 *
 * And the key IS already marked on every later boot: SessionLock's
 * initPendingSubmissionsListener replays every status='final' doc for the
 * team from its initial snapshot on every listener init (session-lock.js
 * deletes a final doc only on Undo), and that listener is armed on every
 * join, resume and reload. So on every page load of the winner's device —
 * the scene-viewer round trip is a full navigation — LA.startSession wrote a
 * fresh sessions/{id} doc with the OLD scenarioId and started its 60 s
 * heartbeat and 30 s sync, from the landing screen, with nothing to end it.
 * Teacher dashboards showed phantom active teams; sessions-per-team and
 * session-length variables absorbed sessions that never held a lesson. The
 * comment beside the endSession call names exactly the ghost session as the thing
 * the code avoids; an earlier fix's own pins exercised the marked key only with LA
 * already active, so the idle-plus-marked path was unpinned.
 *
 * OBSERVED by lifting the handler with the harness, LA idle and the key
 * pre-committed (persisted in localStorage before the set is hydrated, the
 * boot shape): started 1, events 0, ended 0, LA.isActive true afterwards.
 *
 * FIXED by taking the marker FIRST. A key the marker already holds has
 * nothing left to record, so the handler returns before arming anything. A
 * key taken for an event that then proves unrecordable (guest mode refuses a
 * session; the arm threw) is handed back — deleted and re-persisted, the
 * pattern the Undo paths already use — so an earlier fix's retry contract survives: the
 * marker is set if and only if the event was recorded.
 *
 * NOT changed: an unmarked key still arms, records, marks and closes (the finalize-arms-la
 * cases 1 and 2); an active session is used as-is and left open (case 4);
 * a closed class window records and marks nothing (case 6); non-winners do
 * nothing (case 7).
 *
 * Fails against the unmodified tree: 3 of 6.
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

const app = (() => {
    const parts = [
        lift('_restoreSubmitButtonAffordance() {'),
        lift('_pendingDocIsForCurrentLocation(data) {'),
        lift('_markWritingAnalyticsCommitted(key) {'),
        lift('_persistWritingCommitted() {'),
        lift('_onPendingSubmissionFinalized(docId, data) {'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

const KEY = 'hvac-refrigeration-01:1';

/** la-module's real contract: nothing records unless a session is active. */
function laStub({ active = false, guest = false } = {}) {
    return {
        isActive: active, started: [], events: [], ended: 0,
        trackSessionStart(teamName, role, scenarioId) {
            this.started.push({ teamName, role, scenarioId });
            if (!guest) this.isActive = true;
        },
        trackWritingSubmission(locationIndex) { if (this.isActive) this.events.push('writing_submission:' + locationIndex); },
        trackLocationConsensus(locationIndex) { if (this.isActive) this.events.push('location_consensus:' + locationIndex); },
        endSession() { this.ended++; this.isActive = false; },
    };
}

const finalDoc = () => ({
    locationIndex: 1, scenarioId: 'hvac-refrigeration-01',
    recorderStudentId: 'S001', finalizedBy: 'S001', submittedByRole: 'narrator',
    responseText: 'the team answer', userText: 'the team answer',
    wordCount: 3, timeSpentSec: 120, teamId: 'team_a',
});

/**
 * The winner's device on the landing screen, as the boot-time rescue leaves
 * it. `persisted` seeds localStorage's marker list (the boot shape: the set
 * is not hydrated yet); `hydrated` seeds the in-memory set (an in-page pass).
 */
function run({ la, persisted = [], hydrated = null }) {
    const store = { 'marsvet-writing-committed': JSON.stringify(persisted) };
    const priorDoc = globalThis.document, priorWin = globalThis.window, priorLS = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    globalThis.document = { getElementById: () => null };
    globalThis.window = { i18nT: (_k, fallback) => fallback, LA: la };
    const d = {
        ...app,
        studentId: 'S001', teamName: 'Test Team',
        currentRole: null, currentSpecialization: null, currentScenario: null, currentLocationIndex: 0,
        currentLanguage: 'en',
        _activePendingStrip: null, _activePendingDocId: null, _pendingCommitTimer: null,
        _writingAnalyticsCommitted: hydrated ? new Set(hydrated) : null,
        responses: {},
        _isDesignatedWriter: () => false, _setWritingSurfacesReadOnly: () => {},
    };
    try { d._onPendingSubmissionFinalized('doc_1', finalDoc()); }
    finally { globalThis.document = priorDoc; globalThis.window = priorWin; globalThis.localStorage = priorLS; }
    // The set is hydrated lazily by the marker; a run that never consulted it
    // leaves it null, which reads as "not marked".
    const marked = !!(d._writingAnalyticsCommitted && d._writingAnalyticsCommitted.has(KEY));
    return { d, marked, persisted: JSON.parse(store['marsvet-writing-committed']) };
}

test('a key already persisted (boot, set not yet hydrated) arms nothing and leaves nothing open', () => {
    const la = laStub({ active: false });
    const r = run({ la, persisted: [KEY] });
    assert.equal(la.started.length, 0, 'no session for a commit that is already recorded');
    assert.equal(la.ended, 0);
    assert.equal(la.isActive, false, 'nothing left active on the landing screen');
    assert.equal(la.events.length, 0);
    assert.equal(r.marked, true, 'the marker is kept');
});

test('a key already in the hydrated set (an in-page pass) arms nothing either', () => {
    const la = laStub({ active: false });
    const r = run({ la, persisted: [KEY], hydrated: [KEY] });
    assert.equal(la.started.length, 0);
    assert.equal(la.isActive, false);
    assert.deepEqual(r.persisted, [KEY], 'and the persisted marker is untouched');
});

test('the marker is consulted before the arm', () => {
    const body = code(lift('_onPendingSubmissionFinalized(docId, data) {'));
    const mark = body.indexOf('if (!this._markWritingAnalyticsCommitted(finalizeKey)) return;');
    const arm = body.indexOf('window.LA.trackSessionStart(');
    assert.ok(mark > 0 && arm > mark, 'a held key returns before trackSessionStart can run');
});

test('still holds: an unmarked key arms, records, marks and closes', () => {
    const la = laStub({ active: false });
    const r = run({ la });
    assert.equal(la.started.length, 1);
    assert.deepEqual(la.events, ['writing_submission:1', 'location_consensus:1']);
    assert.equal(la.ended, 1, 'armed here → ended here');
    assert.equal(r.marked, true);
    assert.deepEqual(r.persisted, [KEY]);
});

test('still holds: an unrecordable commit is not marked — in memory or on disk', () => {
    // Guest mode: startSession refuses, isActive stays false. The key taken
    // for it must be handed back so a later pass can retry.
    const la = laStub({ active: false, guest: true });
    const r = run({ la });
    assert.equal(la.events.length, 0);
    assert.equal(r.marked, false);
    assert.deepEqual(r.persisted, [], 'the hand-back is persisted too');
    // Same when the arm throws.
    const la2 = laStub({ active: false });
    la2.trackSessionStart = () => { throw new Error('boom'); };
    const r2 = run({ la: la2 });
    assert.equal(r2.marked, false);
    assert.deepEqual(r2.persisted, []);
});

test('still holds: an active lesson session is used as-is and left open', () => {
    const la = laStub({ active: true });
    const r = run({ la });
    assert.equal(la.started.length, 0);
    assert.equal(la.ended, 0);
    assert.equal(la.events[0], 'writing_submission:1');
    assert.equal(r.marked, true);
});
