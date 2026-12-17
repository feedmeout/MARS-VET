/**
 * The offline (local-fallback) Undo takes the submission back.
 *
 * When writePendingSubmission has not settled within OFFLINE_SUBMIT_TIMEOUT_MS
 * (or navigator.onLine is false) goLocal() hands the submission to
 * _localSubmitFallback, which shows a 30-second local undo strip. Before the strip
 * opens, the submit path has ALREADY queued two Firestore writes that an offline
 * client never rejects:
 *
 *   pendingSubmissions/{teamId__sid__locN}   (session-lock writePendingSubmission)
 *   teamDrafts/{...}  { submitted: true, ... }    (_finalizeTeamDraft)
 *
 * So the strip's onUndo must do the whole clean-up the ONLINE Undo path
 * (_onPendingSubmissionRemoved -> _retractTeamSubmission) does: a version-checked
 * delete after the write lands, _retractTeamSubmission for the shared teamDrafts roll-back and the
 * local key release, and the doc id leaves _localFallbackDocIds so a later
 * resubmit of the same location renders its listener strip normally. Otherwise,
 * when the network returns, the pending doc flushes, every teammate finalizes it
 * and logs a writing_submission for work the Recorder took back, the teamDrafts
 * doc keeps submitted:true, and the location stays auto-submit-blocked.
 * onExpire (the commit) is untouched; case 4 pins what Undo always did.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, method } from './source.mjs';

const APP = appSource();

const SRC = method(APP, '_localSubmitFallback');

const DOC_ID = 'T1__hvac-refrigeration-01__loc2';

/** The real _localSubmitFallback over fakes; returns the strip's callbacks and the traces. */
function harness({ withDb = true, pendingWrite = Promise.resolve(DOC_ID), version = 1 } = {}) {
    const trace = { deleted: [], retracted: [], events: [], commits: [], strip: null };
    const db = {
        runTransaction: fn => fn({
            get: async () => ({ exists: true, data: () => ({ status: 'pending', version }) }),
            delete: ref => ref.delete(),
        }),
        collection: (name) => ({
            doc: (id) => ({
                delete: () => { trace.deleted.push(name + '/' + id); return Promise.resolve(); },
            }),
        }),
    };
    const window_ = {
        MarsStates: {
            showUndoWindow(opts) { trace.strip = opts; return { dispose() {} }; },
        },
        LA: {
            logEvent(name, data) { trace.events.push({ name, data }); },
            trackWritingSubmission(...args) { trace.commits.push(args); },
            trackLocationConsensus() {},
        },
        SessionLock: withDb ? { db, PENDING_COLLECTION: 'pendingSubmissions' } : { db: null },
    };
    const app = new Function('window', 'console', `return {
        ${SRC},
        _markWritingAnalyticsCommitted(key) { this._writingAnalyticsCommitted.add(key); return true; },
        _persistWritingCommitted() { this._persisted = true; },
        _retractTeamSubmission(data) { this._trace.retracted.push(data); },
        _writingAnalyticsCommitted: new Set(),
        _localFallbackDocIds: new Set(['${DOC_ID}']),
        _localFallbackUndo: null,
        teamId: 'T1',
        currentScenario: { id: 'hvac-refrigeration-01' },
    };`)(window_, { warn() {}, log() {}, error() {} });
    app._trace = trace;
    const ctx = { key: 'hvac-refrigeration-01:2', response: 'text', wordCount: 3, timeSpent: 40,
                  userText: 'text', locationIndex: 2, version: 1, pendingWrite };
    app._localSubmitFallback(ctx);
    assert.ok(trace.strip && typeof trace.strip.onUndo === 'function', 'the local strip must render');
    return { app, trace, ctx };
}

test('MV-C-25: offline Undo waits for reconnection and spares a replacement version', async () => {
    let reconnect;
    const pendingWrite = new Promise(resolve => { reconnect = resolve; });
    const matching = harness({ pendingWrite }), replaced = harness({ pendingWrite, version: 2 });
    matching.trace.strip.onUndo();
    replaced.trace.strip.onUndo();
    assert.deepEqual(matching.trace.deleted, []);
    reconnect(DOC_ID);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(matching.trace.deleted, ['pendingSubmissions/' + DOC_ID]);
    assert.deepEqual(replaced.trace.deleted, []);
    assert.deepEqual(matching.trace.events.map(e => e.name), ['writing_submission_undone']);
});

test('case 1: local Undo deletes the queued pendingSubmissions doc', async () => {
    const { trace } = harness();
    trace.strip.onUndo();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(trace.deleted, ['pendingSubmissions/' + DOC_ID],
        'the doc Firestore is still holding for this submission must be retracted');
});

test('case 2: local Undo rolls back the shared team truth and the local key', () => {
    const { trace } = harness();
    trace.strip.onUndo();
    assert.deepEqual(trace.retracted, [{ scenarioId: 'hvac-refrigeration-01', locationIndex: 2 }],
        '_retractTeamSubmission is what un-submits teamDrafts and frees _submittedLocations');
});

test('case 3: the id leaves _localFallbackDocIds so a resubmit gets its strip', () => {
    const { app, trace } = harness();
    trace.strip.onUndo();
    assert.equal(app._localFallbackDocIds.has(DOC_ID), false);
});

test('case 4: what Undo already did is unchanged — marker cleared, event logged', () => {
    const { app, trace, ctx } = harness();
    app._writingAnalyticsCommitted.add(ctx.key);
    trace.strip.onUndo();
    assert.equal(app._writingAnalyticsCommitted.has(ctx.key), false);
    assert.equal(app._persisted, true);
    assert.equal(app._localFallbackUndo.has(DOC_ID), false);
    assert.ok(trace.events.some((e) => e.name === 'writing_submission_undone'));
});

test('case 5: no db → still retracts locally, never throws; expiry still commits', () => {
    const { trace } = harness({ withDb: false });
    assert.doesNotThrow(() => trace.strip.onUndo());
    assert.deepEqual(trace.deleted, []);
    assert.equal(trace.retracted.length, 1);
    // The commit path is not part of the fix.
    const fresh = harness();
    fresh.trace.strip.onExpire();
    assert.equal(fresh.trace.commits.length, 1, 'onExpire still records the submission');
    assert.equal(fresh.trace.retracted.length, 0, 'and retracts nothing');
});
