/**
 * The finalize path dropped the team's writing_submission event and
 * permanently marked it as committed anyway.
 *
 * The analytics commit for a team submission runs from
 * _onPendingSubmissionFinalized, ~30s after the submit (the pending/undo
 * window). But the commit timer dies with the page, and the AR round trip to
 * scene-viewer.html is a full navigation students take within that window as
 * a matter of course. The doc is then committed by SessionLock's boot-time
 * rescue sweep — on the landing screen, where LA.isActive is false because
 * trackSessionStart only runs at scenario entry. In that state:
 *
 *     _markWritingAnalyticsCommitted(key)   // marked committed, persisted
 *     window.LA.trackWritingSubmission(...) // logEvent: if (!isActive) return
 *
 * The event was silently dropped and the marker guaranteed no later pass
 * would ever retry — the submission's analytics were unrecoverable. The hub's
 * grading panel still showed the report (teamDrafts commit at submit time),
 * while every surface built on writing_submission events — the analytics
 * dashboard's Writing Submissions, Words Written, completion %, vocabulary,
 * team progress — read zero for work the team really submitted. That is the
 * screenshot set from 2026-08: "No submissions", 0 words, 0%, beside
 * a hub report awaiting a grade.
 *
 * The contract now: arm the lesson session first (an earlier fix's sessionStorage resume
 * makes it the SAME session when the tab survived), and set the dedup marker
 * only when the event was actually recordable — an unrecordable commit stays
 * unmarked so the next finalize pass (onFinal re-fires from every listener
 * init's snapshot) can retry.
 *
 * Fails against the unmodified tree: cases 1, 2, 3, 6 and 8 (5 of 8).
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

/**
 * An LA stub that mirrors la-module's REAL contract, which is the whole
 * finding: track methods record nothing unless a session is active, and
 * they fail silently. trackSessionStart arms it (except in guest mode,
 * where startSession refuses and isActive stays false).
 */
function laStub({ active = false, guest = false } = {}) {
    const la = {
        isActive: active,
        started: [],
        events: [],
        ended: 0,
        trackSessionStart(teamName, role, scenarioId, specialization, condition) {
            this.started.push({ teamName, role, scenarioId, specialization, condition });
            if (!guest) this.isActive = true;
        },
        trackWritingSubmission(locationIndex, response, wordCount, timeSpent, metrics) {
            if (!this.isActive) return; // logEvent's safety net
            this.events.push({ eventType: 'writing_submission', locationIndex, response, wordCount, metrics });
        },
        trackLocationConsensus(locationIndex, agreed) {
            if (!this.isActive) return;
            this.events.push({ eventType: 'location_consensus', locationIndex, agreed });
        },
        endSession() { this.ended++; this.isActive = false; },
    };
    return la;
}

/** The winner's device, as the boot-time rescue leaves it: landing screen. */
function winnerDevice({ la, teamName = 'Test Team' } = {}) {
    return {
        ...app,
        studentId: 'S001',
        teamName,
        currentRole: null,          // landing screen — no scenario entered
        currentSpecialization: null,
        currentScenario: null,
        currentLocationIndex: 0,
        currentLanguage: 'en',
        _activePendingStrip: null,
        _activePendingDocId: null,
        _pendingCommitTimer: null,
        _writingAnalyticsCommitted: new Set(),
        responses: {},
        _isDesignatedWriter: () => false,
        _setWritingSurfacesReadOnly: () => {},
        la,
    };
}

const finalDoc = (over = {}) => ({
    locationIndex: 1, scenarioId: 'hvac-refrigeration-01',
    recorderStudentId: 'S001', finalizedBy: 'S001',
    submittedByRole: 'narrator',
    responseText: 'the team answer', userText: 'the team answer',
    wordCount: 3, timeSpentSec: 120, teamId: 'team_a',
    ...over,
});

function withDom({ la, sessionOver } = {}, fn) {
    const priorDoc = globalThis.document, priorWin = globalThis.window,
        priorLS = globalThis.localStorage;
    const store = {};
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    globalThis.document = { getElementById: () => null };
    globalThis.window = {
        i18nT: (_key, fallback) => fallback,
        LA: la,
        MARSVET_SESSION_OVER: sessionOver === true ? true : undefined,
    };
    try { return fn(); }
    finally {
        globalThis.document = priorDoc;
        globalThis.window = priorWin;
        globalThis.localStorage = priorLS;
    }
}

test('case 1: a boot-time finalize with LA idle ARMS the session and records the event', () => {
    const la = laStub({ active: false });
    const d = winnerDevice({ la });
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));

    assert.equal(la.started.length, 1, 'the lesson session must be armed first');
    assert.equal(la.started[0].teamName, 'Test Team');
    assert.equal(la.started[0].role, 'narrator', 'falls back to the pending doc\'s role on the landing screen');
    assert.equal(la.started[0].scenarioId, 'hvac-refrigeration-01');
    const types = la.events.map(e => e.eventType);
    assert.deepEqual(types, ['writing_submission', 'location_consensus'],
        'the submission must actually reach the event stream');
    assert.ok(d._writingAnalyticsCommitted.has('hvac-refrigeration-01:1'),
        'and only a RECORDED commit gets the marker');
});

test('case 2: a session armed solely for the commit is closed again', () => {
    // The dashboard's live view must not show a ghost active team parked on
    // the landing screen.
    const la = laStub({ active: false });
    const d = winnerDevice({ la });
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.ended, 1, 'armed here → ended here');
});

test('case 3: when arming fails (guest mode), the marker is NOT set — the commit stays retryable', () => {
    // startSession refuses in guest mode and isActive stays false. The old
    // code marked the key first and then dropped the event: permanent loss.
    const la = laStub({ active: false, guest: true });
    const d = winnerDevice({ la });
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.events.length, 0, 'nothing recordable');
    assert.equal(d._writingAnalyticsCommitted.has('hvac-refrigeration-01:1'), false,
        'an unrecorded commit must never be marked committed');
});

test('case 4: an already-active lesson session is used as-is and left open', () => {
    const la = laStub({ active: true });
    const d = winnerDevice({ la });
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.started.length, 0, 'no restart of a live session');
    assert.equal(la.ended, 0, 'and no teardown of a session this path did not open');
    assert.equal(la.events[0].eventType, 'writing_submission');
});

test('case 5: a marked key still records nothing twice', () => {
    const la = laStub({ active: true });
    const d = winnerDevice({ la });
    d._writingAnalyticsCommitted = new Set(['hvac-refrigeration-01:1']);
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.events.length, 0, 'the offline fallback already owns this key');
});

test('case 6: after the class window closed, nothing is recorded AND nothing is falsely marked', () => {
    // logEvent refuses when MARSVET_SESSION_OVER is set; marking the key
    // while it refuses is the same one-way door as case 3.
    const la = laStub({ active: true });
    const d = winnerDevice({ la });
    withDom({ la, sessionOver: true }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.events.length, 0);
    assert.equal(d._writingAnalyticsCommitted.size, 0);
});

test('case 7: a non-winner device neither arms nor records', () => {
    const la = laStub({ active: false });
    const d = winnerDevice({ la });
    d.studentId = 'S002'; // the txn winner was S001
    withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(la.started.length, 0);
    assert.equal(la.events.length, 0);
});

test('case 8: a throwing trackSessionStart cannot take down the handler', () => {
    const la = laStub({ active: false });
    la.trackSessionStart = () => { throw new Error('boom'); };
    const d = winnerDevice({ la });
    assert.doesNotThrow(() =>
        withDom({ la }, () => d._onPendingSubmissionFinalized('doc_1', finalDoc())));
    assert.equal(d._writingAnalyticsCommitted.size, 0, 'not marked — retryable');
});
