/**
 * A finalised pendingSubmissions doc could be deleted, and then rewritten.
 *
 * The week-lock (firestore.rules, the pendingSubmissions block) refuses to
 * overwrite a doc whose stored status is 'final'. Its delete grant was
 * `allow delete: if true`, so the lock could be walked around in two steps:
 * delete the final doc, then create a fresh 'pending' doc at the same
 * deterministic id (`{teamId}__{scenarioId}__loc{N}`), which the create rule
 * accepts because the doc no longer exists. The team's submitted report —
 * research data — is replaced. The rules suite pinned the open delete with a
 * test called "a final doc can still be DELETED — that is how undo works".
 *
 * It is not how undo works. Every client path that deletes from
 * pendingSubmissions was traced:
 *   - session-lock.js undoSubmission: a transaction that returns
 *     'already-final' for anything not 'pending' before tx.delete;
 *   - app.js _localSubmitFallback's offline Undo: a plain, queueable delete
 *     of the deterministic id, which reaches a final doc only when it races a
 *     commit the listener has not delivered, or retracts a resubmit the
 *     week-lock refused over an earlier final report — both deletes of a
 *     report the finalize path has already logged;
 *   - hub.html, the LA dashboard, the attention queue and the analytics
 *     modules: none deletes here (grading reads `events` and writes
 *     `gradingDecisions`; Clear Data clears the device's copy only);
 *   - the erasure cascade, wipe and PX scripts: admin SDK, not bound by rules.
 *
 * Fixed: delete is allowed while the stored status is not 'final', and on a
 * doc that does not exist (`resource == null`), so the offline Undo of a
 * write that never landed stays a no-op and a refusal means only "final".
 * The offline Undo now says so when the server refuses it, instead of the
 * generic "could not retract" warning that read as a retry-worthy failure.
 *
 * NOT changed: what the offline Undo does locally before the delete settles
 * (marker cleared, writing_submission_undone logged, teamDrafts retracted) —
 * offline it cannot wait for the server's answer, and the online Undo path is
 * untouched. Cases 5 and 6 pin those halves.
 *
 * Fails against the unmodified tree: 4 of 6 (cases 1-4; 5 and 6 pin what
 * already held).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const RULES = read('firestore.rules');
const APP = read('ar-app/app.js');
const LOCK = read('ar-app/js/session-lock.js');

/** The /pendingSubmissions match block, up to the next match. */
function pendingBlock() {
    const at = RULES.indexOf('match /pendingSubmissions/{submissionId} {');
    assert.notEqual(at, -1, 'the /pendingSubmissions block is gone');
    const next = RULES.indexOf('\n    match /', at + 1);
    return RULES.slice(at, next === -1 ? RULES.length : next);
}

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

/**
 * The real _localSubmitFallback over fakes, with the pending doc's delete
 * rejecting as `deleteError` would. Returns the strip and the traces.
 */
function harness(deleteError) {
    const trace = { deleted: [], retracted: [], events: [], warnings: [], strip: null };
    const db = {
        collection: (name) => ({
            doc: (id) => ({
                delete: () => {
                    trace.deleted.push(name + '/' + id);
                    return deleteError ? Promise.reject(deleteError) : Promise.resolve();
                },
            }),
        }),
    };
    const window_ = {
        MarsStates: {
            showUndoWindow(opts) { trace.strip = opts; return { dispose() {} }; },
        },
        LA: {
            logEvent(name, data) { trace.events.push({ name, data }); },
            trackWritingSubmission() {},
            trackLocationConsensus() {},
        },
        SessionLock: { db, PENDING_COLLECTION: 'pendingSubmissions' },
    };
    const console_ = {
        warn: (...args) => trace.warnings.push(args.map(String).join(' ')),
        log() {}, error() {},
    };
    const app = new Function('window', 'console', `return {
        ${SRC},
        _markWritingAnalyticsCommitted(key) { this._writingAnalyticsCommitted.add(key); return true; },
        _persistWritingCommitted() {},
        _retractTeamSubmission(data) { this._trace.retracted.push(data); },
        _writingAnalyticsCommitted: new Set(),
        _localFallbackDocIds: new Set(['${DOC_ID}']),
        _localFallbackUndo: null,
        teamId: 'T1',
        currentScenario: { id: 'hvac-refrigeration-01' },
    };`)(window_, console_);
    app._trace = trace;
    app._localSubmitFallback({ key: 'hvac-refrigeration-01:2', response: 'text', wordCount: 3,
        timeSpent: 40, userText: 'text', locationIndex: 2 });
    assert.ok(trace.strip && typeof trace.strip.onUndo === 'function', 'the local strip must render');
    return trace;
}

const settle = () => new Promise((r) => setImmediate(r));

test('case 1: the rules refuse to delete a final doc', () => {
    const block = pendingBlock();
    assert.ok(!/allow delete:\s*if true;/.test(block),
        'an open delete lets delete-then-recreate rewrite a finalised report');
    // Keyed on the STORED status, a never-written doc still deletes as a
    // no-op, and the caller must be on the team's roster (the id is predictable).
    assert.match(block,
        /allow delete: if resource == null \|\| \(resource\.data\.get\('status', ''\) != 'final'\s*&& onTeamRoster\(resource\.data\.get\('teamId', ''\)\)\);/,
        'delete is keyed on the STORED status, and a doc that was never written still deletes as a no-op');
});

test('case 2: the rules comments no longer describe the delete as fully open', () => {
    assert.ok(!/delete stays fully open/.test(RULES),
        'the collection header still calls the delete fully open');
    assert.ok(!/it must still be undoable or a mis-submission is/.test(RULES),
        'a final doc was never undoable — undoSubmission refuses it as already-final');
});

test('case 3: the emulator suites carry the final-delete cases', () => {
    const rules = read('tests/firestore-rules/pending-submissions.test.mjs');
    const adversarial = read('tests/firestore-rules/adversarial.test.mjs');
    assert.match(rules, /week-lock: a FINALISED submission cannot be deleted either/);
    assert.match(rules, /week-lock: a PENDING submission can still be deleted/);
    assert.match(rules, /week-lock: deleting a submission that was never written is still a no-op/);
    assert.match(rules, /pendingSubmissions: nobody can delete a final doc/);
    assert.ok(!/a final doc can still be DELETED/.test(rules),
        'the test that pinned the hole open is still there');
    assert.match(adversarial, /ATTACK: delete a FINALISED report, then file a new one in its place/);
});

test('case 4: a refused offline Undo says the report was final, not "could not retract"', async () => {
    const trace = harness({ code: 'permission-denied', message: 'Missing or insufficient permissions.' });
    trace.strip.onUndo();
    await settle();
    assert.deepEqual(trace.deleted, ['pendingSubmissions/' + DOC_ID]);
    assert.equal(trace.warnings.length, 1, 'one log line for one refused delete');
    assert.match(trace.warnings[0], /refused/i);
    assert.match(trace.warnings[0], /already final/);
    assert.ok(trace.warnings[0].includes(DOC_ID), 'the line names the doc it was about');
    assert.ok(!/could not retract/.test(trace.warnings[0]),
        'the generic warning reads as a failure worth retrying; this is the rule working');
});

test('case 5: any other failure still gets the generic warning', async () => {
    const trace = harness({ code: 'unavailable', message: 'offline' });
    trace.strip.onUndo();
    await settle();
    assert.equal(trace.warnings.length, 1);
    assert.match(trace.warnings[0], /Local undo could not retract the queued submission/);
});

test('case 6: undoSubmission still refuses a final doc first; the offline Undo\'s local half is unchanged', async () => {
    // undoSubmission refuses a final doc before its transaction deletes —
    // which is why closing the rule takes nothing from the online Undo.
    const at = LOCK.indexOf('async undoSubmission(docId, undoneByRole) {');
    assert.notEqual(at, -1, 'undoSubmission is gone — re-trace the deleters');
    const body = LOCK.slice(at, LOCK.indexOf('async commitSubmission', at));
    const refuse = body.indexOf("if (data.status !== 'pending') return { undone: false, reason: 'already-final' };");
    assert.notEqual(refuse, -1, 'undoSubmission no longer refuses a non-pending doc');
    assert.ok(refuse < body.indexOf('tx.delete(ref);'), 'and the refusal must come before the delete');
    // The offline Undo's local half runs before the server answers, refused
    // or not: offline, it cannot wait.
    const trace = harness({ code: 'permission-denied' });
    trace.strip.onUndo();
    await settle();
    assert.deepEqual(trace.retracted, [{ scenarioId: 'hvac-refrigeration-01', locationIndex: 2 }]);
    assert.ok(trace.events.some((e) => e.name === 'writing_submission_undone'));
});
