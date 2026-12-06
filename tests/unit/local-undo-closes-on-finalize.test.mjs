/**
 * The local-fallback Undo outlived the doc it retracts and deleted a
 * FINAL pendingSubmissions doc.
 *
 * goLocal('timeout') hands a submission to _localSubmitFallback 6 s after a
 * pending write that, on a slow-but-working connection, HAS landed. The local
 * strip it opens runs 30 s — until t0+36 s — while the doc's pendingUntilMs is
 * t0+30 s, so every online teammate's commit timer flips it to status:'final'
 * at ≈t0+30 s and the finalize winner logs the writing_submission. The fix gave
 * that strip's onUndo a plain, queueable delete of the pending doc (the
 * transactional undoSubmission cannot run offline) — but the plain delete has
 * no status check, and _onPendingSubmissionFinalized never touched the local
 * strip. OBSERVED by lifting both methods against fakes: fallback → finalize
 * → Undo still issued `pendingSubmissions/{id}.delete()` and un-submitted the
 * teamDrafts doc — a retracted report whose writing_submission event stands,
 * and a deleted final doc the online Undo refuses as 'already-final'.
 *
 * Fixed in _onPendingSubmissionFinalized: when the finalized doc is for the
 * same scenario and location as the live local strip, dispose the strip and
 * drop _localFallbackUndo — the same match _onPendingSubmissionRemoved already
 * makes for a teammate's Undo. The finalize winner records the submission
 * under the same key, so the local commit is not needed and the marker is
 * left to the finalize path.
 *
 * Deliberately NOT changed: onUndo still uses the plain delete (the offline
 * case it exists for cannot run a transaction); a finalized doc for a
 * DIFFERENT location leaves the strip alone (case 3); and the strip is closed
 * without clearing _writingAnalyticsCommitted (case 5) — the finalize path
 * owns that marker.
 *
 * Fails against the unmodified tree: 3 of 5 (cases 1, 2 and 4 — case 4's
 * second half expects the strip to be forgotten after a finalize).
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

// Quote/template-aware brace matcher (the methods hold template literals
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

const FALLBACK = methodSource('_localSubmitFallback(ctx) {');
const FINALIZE = methodSource('_onPendingSubmissionFinalized(docId, data) {');

const SID = 'hvac-refrigeration-01';
const DOC_ID = 'T1__' + SID + '__loc2';

/**
 * Both real methods over fakes. The fake strip behaves like the real one: a
 * dispose() removes the Undo button, so a tap after it reaches nothing.
 */
function harness() {
    const trace = { deleted: [], retracted: [], events: [], commits: [], strip: null, disposed: 0 };
    const db = {
        collection: (name) => ({
            doc: (id) => ({
                delete: () => { trace.deleted.push(name + '/' + id); return Promise.resolve(); },
            }),
        }),
    };
    let gone = false;
    const tap = () => { if (!gone && trace.strip) trace.strip.onUndo(); };
    const window_ = {
        MarsStates: {
            showUndoWindow(opts) {
                trace.strip = opts;
                return { dispose() { if (gone) return false; gone = true; trace.disposed++; return true; } };
            },
        },
        LA: {
            logEvent(name, data) { trace.events.push({ name, data }); },
            trackWritingSubmission(...args) { trace.commits.push(args); },
            trackLocationConsensus() {},
            isActive: true,
        },
        SessionLock: { db, PENDING_COLLECTION: 'pendingSubmissions' },
        MARSVET_SESSION_OVER: false,
    };
    const store = new Map();
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const app = new Function('window', 'console', 'localStorage', 'document', `return {
        ${FALLBACK},
        ${FINALIZE},
        _markWritingAnalyticsCommitted(key) {
            if (this._writingAnalyticsCommitted.has(key)) return false;
            this._writingAnalyticsCommitted.add(key); return true;
        },
        _persistWritingCommitted() { this._persisted = true; },
        _retractTeamSubmission(data) { this._trace.retracted.push(data); },
        _pendingDocIsForCurrentLocation() { return false; },
        _restoreSubmitButtonAffordance() {},
        _setWritingSurfacesReadOnly() {},
        _refreshLocationNav() {},
        _writingAnalyticsCommitted: new Set(),
        _localFallbackDocIds: new Set(['${DOC_ID}']),
        _localFallbackUndo: null,
        teamId: 'T1',
        studentId: 'S002',
        currentScenario: { id: '${SID}' },
        responses: {},
    };`)(window_, { warn() {}, log() {}, error() {} }, localStorage_, { querySelector: () => null });
    app._trace = trace;
    const ctx = { key: SID + ':2', response: 'text', wordCount: 3, timeSpent: 40,
                  userText: 'text', locationIndex: 2 };
    app._localSubmitFallback(ctx);
    assert.ok(trace.strip && typeof trace.strip.onUndo === 'function', 'the local strip must render');
    assert.ok(app._localFallbackUndo, 'the strip is remembered for a remote retraction');
    return { app, trace, ctx, tap };
}

/** A finalized pending doc, as the listener hands it to onFinal. */
const finalDoc = (over = {}) => ({
    scenarioId: SID, locationIndex: 2, status: 'final', finalizedBy: 'S001',
    responseText: 'text', teamId: 'T1', ...over,
});

test('case 1: a finalized doc for the same location closes the local strip', () => {
    const { app, trace } = harness();
    app._onPendingSubmissionFinalized(DOC_ID, finalDoc());
    assert.equal(trace.disposed, 1, 'the local strip is torn down with the doc');
    assert.equal(app._localFallbackUndo, null, 'and forgotten, as after a teammate Undo');
});

test('case 2: no Undo can delete the finalized doc', () => {
    const { trace, tap } = harness();
    tap();   // sanity: before finalize the strip's Undo retracts as the earlier fix made it
    assert.deepEqual(trace.deleted, ['pendingSubmissions/' + DOC_ID]);

    const late = harness();
    late.app._onPendingSubmissionFinalized(DOC_ID, finalDoc());
    late.tap();
    assert.deepEqual(late.trace.deleted, [], 'a final doc is never plain-deleted');
    assert.deepEqual(late.trace.retracted, [], 'and the team truth stays submitted');
});

test('case 3: a finalized doc for another location leaves the strip alone', () => {
    const { app, trace, tap } = harness();
    app._onPendingSubmissionFinalized('T1__' + SID + '__loc1', finalDoc({ locationIndex: 1 }));
    assert.equal(trace.disposed, 0);
    assert.ok(app._localFallbackUndo, 'the strip for location 2 is still live');
    tap();
    assert.deepEqual(trace.deleted, ['pendingSubmissions/' + DOC_ID], 'and its Undo still works');
});

test('case 4: the finalize handler never throws without a local strip', () => {
    const { app } = harness();
    app._localFallbackUndo = null;
    assert.doesNotThrow(() => app._onPendingSubmissionFinalized(DOC_ID, finalDoc()));
    app._localFallbackUndo = { strip: null, key: SID + ':2', scenarioId: SID, locationIndex: 2 };
    assert.doesNotThrow(() => app._onPendingSubmissionFinalized(DOC_ID, finalDoc()),
        'a strip without a dispose hook is skipped, not a crash');
    assert.equal(app._localFallbackUndo, null);
});

test('case 5: closing the strip records nothing itself and leaves the marker to the finalize path', () => {
    const { app, trace } = harness();
    app._onPendingSubmissionFinalized(DOC_ID, finalDoc());
    assert.equal(trace.commits.length, 0, 'a non-winner device logs no local-offline commit');
    assert.equal(app._writingAnalyticsCommitted.has(SID + ':2'), false,
        'the marker is not taken by the close — the winner takes it when it records');
    assert.ok(!trace.events.some((e) => e.name === 'writing_submission_undone'),
        'and no undo is logged for a close the student did not tap');
});
