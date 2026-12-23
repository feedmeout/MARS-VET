/**
 * The finalize path records the team's writing_submission event, and marks it
 * committed only when it was recorded.
 *
 * The analytics commit for a team submission runs from
 * _onPendingSubmissionFinalized, ~30s after the submit (the pending/undo window).
 * The commit timer dies with the page, and the AR round trip to scene-viewer.html
 * is a full navigation students take within that window as a matter of course.
 * The doc is then committed by SessionLock's boot-time rescue sweep, on the
 * landing screen, where LA.isActive is false because trackSessionStart only runs
 * at scenario entry. There
 *     _markWritingAnalyticsCommitted(key)   // marked committed, persisted
 *     window.LA.trackWritingSubmission(...) // logEvent: if (!isActive) return
 * would drop the event silently and guarantee no later pass retries it, while the
 * hub's grading panel still showed the report (teamDrafts commit at submit time)
 * and every surface built on writing_submission events (Writing Submissions,
 * Words Written, completion %, vocabulary, team progress) read zero.
 *
 * The contract: arm the lesson session first (the sessionStorage resume makes it
 * the SAME session when the tab survived), and set the dedup marker only when the
 * event was actually recordable. An unrecordable commit stays unmarked so the next
 * finalize pass (onFinal re-fires from every listener init's snapshot) can retry.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, method } from './source.mjs';

const APP = appSource();

const app = (() => {
    const parts = [
        method(APP, '_restoreSubmitButtonAffordance'),
        method(APP, '_pendingDocIsForCurrentLocation'),
        method(APP, '_markWritingAnalyticsCommitted'),
        method(APP, '_persistWritingCommitted'),
        method(APP, '_onPendingSubmissionFinalized'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

/**
 * An LA stub that mirrors la-module's REAL contract: track methods record nothing unless a session is active, and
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

function withDom({ la, sessionOver, lock } = {}, fn) {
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
        SessionLock: lock,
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

test('a teammate finalizing the report passes on the time the Recorder tapped Send', () => {
    const la = laStub({ active: true });
    const phone = winnerDevice({ la });
    const version = Date.parse('2027-03-02T09:05:30Z');
    const report = finalDoc({ recorderStudentId: 'S002', version });
    withDom({ la }, () => phone._onPendingSubmissionFinalized('doc_1', report));
    assert.equal(la.events[0].metrics.recorderSubmittedAtMs, version);
});

test('the Recorder finalizing on the same phone needs no second clock', () => {
    const la = laStub({ active: true });
    const phone = winnerDevice({ la });
    withDom({ la }, () => phone._onPendingSubmissionFinalized('doc_1', finalDoc({ version: Date.now() })));
    assert.equal('recorderSubmittedAtMs' in la.events[0].metrics, false);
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

test('only the device that made the report final records it, not the same student\'s next tablet', () => {
    // The document names the student who won, and the listener hands every
    // final report of the team to each device that opens the app: a student on
    // another tablet in a later lesson recorded their earlier reports again.
    const recorded = (here) => {
        const asked = [];
        const la = laStub({ active: true });
        const d = winnerDevice({ la });
        withDom({ la, lock: { finalizedHere: (...a) => { asked.push(a); return here; } } },
            () => d._onPendingSubmissionFinalized('doc_1', finalDoc({ version: 7 })));
        assert.deepEqual(asked, [['doc_1', 7]]);
        assert.equal(d.responses['hvac-refrigeration-01']['hvac-refrigeration-01-loc1'], 'the team answer', 'the team goes on from it either way');
        return la.events.map((e) => e.eventType);
    };
    assert.deepEqual(recorded(true), ['writing_submission', 'location_consensus']);
    assert.deepEqual(recorded(false), []);
});
