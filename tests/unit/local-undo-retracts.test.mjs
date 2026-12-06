/**
 * The offline (local-fallback) Undo did not take the submission back.
 *
 * When writePendingSubmission has not settled within OFFLINE_SUBMIT_TIMEOUT_MS
 * (or navigator.onLine is false) goLocal() hands the submission to
 * _localSubmitFallback, which shows a 30-second local undo strip. Before the
 * strip opened, the submit path had ALREADY queued two Firestore writes that
 * an offline client never rejects:
 *
 *   pendingSubmissions/{teamId__sid__locN}   (session-lock writePendingSubmission)
 *   teamDrafts/{…}  { submitted: true, … }    (_finalizeTeamDraft)
 *
 * The strip's onUndo cleared the local analytics marker and logged
 * writing_submission_undone — and nothing else. When the network returned the
 * pending doc flushed: every teammate's device rendered the strip, finalized
 * it after 30 s, and the finalize winner logged a writing_submission for work
 * the Recorder had explicitly taken back; the teamDrafts doc kept
 * submitted:true, so the leaderboard and every completion summary counted it;
 * and _submittedLocations still held the key, so the location stayed
 * auto-submit-blocked. The ONLINE Undo path (_onPendingSubmissionRemoved →
 * _retractTeamSubmission) does the whole clean-up; the local path did none of it.
 *
 * Fixed in onUndo: a plain, queueable delete of the pending doc (the
 * transactional undoSubmission cannot run offline), _retractTeamSubmission for
 * the shared teamDrafts roll-back and the local key release, and the doc id
 * leaves _localFallbackDocIds so a later resubmit of the same location renders
 * its listener strip normally. onExpire (the commit) is untouched.
 *
 * Fails against the unmodified tree: 4 of 5 (case 4 pins what Undo already
 * did, and passed before as well).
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

// Quote/template-aware brace matcher (the method holds a template literal
// with ${…} and no regex literals).
function skipQuoted(src, i, q) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) return i + 1;
        i++;
    }
    return i;
}
function skipTemplate(src, i) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '`') return i + 1;
        if (src[i] === '$' && src[i + 1] === '{') {
            i += 2;
            let d = 1;
            while (i < src.length && d > 0) {
                const c = src[i];
                if (c === '"' || c === "'") { i = skipQuoted(src, i, c); continue; }
                if (c === '`') { i = skipTemplate(src, i); continue; }
                if (c === '{') d++;
                else if (c === '}') d--;
                i++;
            }
            continue;
        }
        i++;
    }
    return i;
}
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let i = start + 5 + signature.length - 1;
    assert.equal(APP[i], '{');
    let depth = 0;
    while (i < APP.length) {
        const c = APP[i], n = APP[i + 1];
        if (c === '/' && n === '/') { const e = APP.indexOf('\n', i); i = e === -1 ? APP.length : e; continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 2; continue; }
        if (c === '"' || c === "'") { i = skipQuoted(APP, i, c); continue; }
        if (c === '`') { i = skipTemplate(APP, i); continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
        i++;
    }
    assert.fail(`unbalanced braces extracting ${signature}`);
}

const SRC = methodSource('_localSubmitFallback(ctx) {');

const DOC_ID = 'T1__hvac-refrigeration-01__loc2';

/** The real _localSubmitFallback over fakes; returns the strip's callbacks and the traces. */
function harness({ withDb = true } = {}) {
    const trace = { deleted: [], retracted: [], events: [], commits: [], strip: null };
    const db = {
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
                  userText: 'text', locationIndex: 2 };
    app._localSubmitFallback(ctx);
    assert.ok(trace.strip && typeof trace.strip.onUndo === 'function', 'the local strip must render');
    return { app, trace, ctx };
}

test('case 1: local Undo deletes the queued pendingSubmissions doc', () => {
    const { trace } = harness();
    trace.strip.onUndo();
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
    assert.equal(app._localFallbackUndo, null);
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
