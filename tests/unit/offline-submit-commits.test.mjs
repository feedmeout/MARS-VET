/**
 * Offline, the Recorder was told "✓ Submitted" and nothing was recorded.
 *
 * The manual submit path does
 *
 *     window.SessionLock.writePendingSubmission({...}).catch((err) => {
 *         ...local undo strip, analytics on expire...
 *     });
 *
 * A Firestore write made with no connection **never resolves and never
 * rejects** — it sits in the local queue until the network returns. So that
 * `.catch`, the intended offline fallback, was unreachable.
 *
 * Meanwhile the onSnapshot listener fires on the optimistic LOCAL write, so
 * _onPendingSubmissionAppeared rendered the pending strip and set the button to
 * "✓ Submitted". And the real analytics commit runs ONLY from
 * _onPendingSubmissionFinalized, which needs a db.runTransaction — which cannot
 * run offline either.
 *
 * So during any network drop at submit time: no writing_submission event, not
 * even to localStorage; no durable pendingSubmissions doc; a volatile
 * teamDrafts finalize. If the tab closed before reconnect, the team's work for
 * that location was simply gone — no grading row, and teammates' completion
 * summary reading "Not completed" — with the student having been told it was
 * submitted.
 *
 * Unlike the AUTO-submit branch, which commits analytics directly and was
 * therefore always safe offline. The manual path logged nothing.
 *
 * Racing the write against a timeout is what makes the existing fallback
 * reachable. The online path is unchanged.
 *
 * The "fires at most once" pin below originally fixed the resolve
 * branch as `() => { settled = true; }`, which counted ANY resolution as a
 * success. writePendingSubmission resolves null (never rejects) when it has
 * no Firestore handle, when consent is withdrawn, or when the set() itself
 * fails — and a null resolution marked settled left the tap-time button
 * claim with no echo to release it and no local commit. The pin now demands
 * that a null resolution takes the same goLocal path as a rejection; the
 * at-most-once property it protects is unchanged (goLocal still guards on
 * `settled`). See tests/unit/null-pending-write-falls-local.test.mjs.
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
const APP = read('ar-app/app.js');
const LOCK = read('ar-app/js/session-lock.js');

// Code only — the fix quotes the old unreachable catch in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a CLASS method out of app.js (closes on `\n    }`, no comma). */
function lift(signature) {
    const at = APP.indexOf('\n    ' + signature);
    assert.notEqual(at, -1, `${signature} must still exist`);
    const start = at + 5;
    let i = APP.indexOf('{', start);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return APP.slice(start, i + 1);
}

/** A device with the real fallback + marker methods composed on. */
function recorder({ hasUndoUI = true } = {}) {
    const tracked = [];
    const logged = [];
    let undoWindow = null;
    const self = {
        teamId: 'T007',
        currentScenario: { id: 'hvac-refrigeration-01' },
        currentLocationIndex: 1,
    };
    const window_ = {
        LA: {
            trackWritingSubmission: (...a) => tracked.push({ fn: 'submission', a }),
            trackLocationConsensus: (...a) => tracked.push({ fn: 'consensus', a }),
            logEvent: (name, data) => logged.push({ name, data }),
        },
        MarsStates: hasUndoUI ? {
            showUndoWindow: (opts) => { undoWindow = opts; },
        } : undefined,
    };
    // The marker set now persists (a tab close must not forget an
    // offline commit), so the harness supplies an in-memory localStorage
    // and lifts the persist helper alongside the two methods.
    const store = new Map();
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const obj = new Function('window', 'Set', 'localStorage',
        `return ({
            ${lift('_localSubmitFallback(ctx) {')},
            ${lift('_markWritingAnalyticsCommitted(key) {')},
            ${lift('_persistWritingCommitted() {')}
        });`)(window_, Set, localStorage_);
    for (const k of Object.keys(obj)) self[k] = obj[k];
    return {
        s: self, tracked, logged,
        expire: () => undoWindow && undoWindow.onExpire && undoWindow.onExpire(),
        undo: () => undoWindow && undoWindow.onUndo && undoWindow.onUndo(),
        hasStrip: () => !!undoWindow,
    };
}

const CTX = {
    key: 'hvac-refrigeration-01:1',
    response: 'Ο συμπιεστής σταμάτησε στις 14:10.',
    wordCount: 6,
    timeSpent: 240,
    userText: 'Ο συμπιεστής σταμάτησε στις 14:10.',
    locationIndex: 1,
};

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('an unconfirmed submit still commits the analytics', () => {
    // The finding: offline, nothing at all was recorded.
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    assert.equal(r.hasStrip(), true, 'the student still gets their 30s undo');
    r.expire();
    assert.equal(r.tracked.filter(t => t.fn === 'submission').length, 1);
    assert.equal(r.tracked.filter(t => t.fn === 'consensus').length, 1);
});

test('the commit carries the team\'s actual text', () => {
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    r.expire();
    const sub = r.tracked.find(t => t.fn === 'submission');
    assert.equal(sub.a[0], 1, 'location index');
    assert.equal(sub.a[1], CTX.response);
    assert.equal(sub.a[2], 6);
    assert.equal(sub.a[4].userText, CTX.userText);
    assert.equal(sub.a[4].teamId, 'T007');
    assert.equal(sub.a[4].finalizedVia, 'local-offline', 'and says how it got there');
});

test('the OLD catch could never run offline — demonstrated', () => {
    // An offline write neither resolves nor rejects. A .catch on it is dead
    // code for exactly as long as the network is down.
    const neverSettles = new Promise(() => {});
    let ran = false;
    neverSettles.catch(() => { ran = true; });
    assert.equal(ran, false, 'and there is nothing to await, either');
});

test('Undo un-marks it, so a re-submit still records', () => {
    // The student may write more and submit again. A marker left behind
    // would silently swallow the second submission.
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    r.undo();
    assert.equal(r.logged.filter(e => e.name === 'writing_submission_undone').length, 1);
    r.s._localSubmitFallback(CTX);
    r.expire();
    assert.equal(r.tracked.filter(t => t.fn === 'submission').length, 1,
        'the second submission is recorded');
});

test('with no undo UI it commits immediately rather than losing it', () => {
    const r = recorder({ hasUndoUI: false });
    r.s._localSubmitFallback(CTX);
    assert.equal(r.tracked.filter(t => t.fn === 'submission').length, 1);
});

// ---------------------------------------------------------------------------
// No double-counting.
// ---------------------------------------------------------------------------

test('a write that lands LATER does not commit a second time', () => {
    // The fallback fires on timeout; the queued write can still succeed
    // minutes later and reach _onPendingSubmissionFinalized. One marker,
    // checked by both.
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    r.expire();
    assert.equal(r.s._markWritingAnalyticsCommitted('hvac-refrigeration-01:1'), false,
        'the finalize handler is refused');
});

test('a DIFFERENT location is unaffected', () => {
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    r.expire();
    assert.equal(r.s._markWritingAnalyticsCommitted('hvac-refrigeration-01:2'), true);
    assert.equal(r.s._markWritingAnalyticsCommitted('hvac-refrigeration-02:1'), true);
});

test('the finalize handler checks the same marker', () => {
    // The fix moved the mark INSIDE an LA.isActive guard: the boot-time rescue
    // finalize used to mark the key and then hand the event to an idle LA,
    // which dropped it — a permanent loss the marker itself guaranteed. The
    // key's SHAPE must stay identical to the offline fallback's (that is
    // what the pin is for), and the finalize path must still consult the
    // one marker.
    //
    // The marker is now taken FIRST, because a key it already holds
    // must not even arm LA (the rescue replays every final doc on every page
    // load, and arming for a held key wrote a ghost session — see
    // tests/unit/held-key-arms-nothing.test.mjs). A key taken for an
    // event that then proves unrecordable is handed back, so the marker still
    // ends up set if and only if the event was recorded — an earlier fix's outcome.
    const body = code(APP);
    assert.match(body, /const finalizeKey = \(data && data\.scenarioId\)\s*\n\s*\? data\.scenarioId \+ ':' \+ \(data\.locationIndex \?\? 0\) : null;/);
    assert.match(body, /if \(!this\._markWritingAnalyticsCommitted\(finalizeKey\)\) return;/);
    assert.match(body, /this\._writingAnalyticsCommitted\.delete\(finalizeKey\);\s*\n\s*this\._persistWritingCommitted\(\);/,
        'an unrecordable event hands the key back');
});

test('a null key never marks anything', () => {
    // No scenario means no identity; marking on null would make the FIRST
    // keyless submission block every later one.
    const r = recorder();
    assert.equal(r.s._markWritingAnalyticsCommitted(null), false);
    assert.equal(r.s._markWritingAnalyticsCommitted(undefined), false);
    assert.equal(r.s._markWritingAnalyticsCommitted(''), false);
});

// ---------------------------------------------------------------------------
// The race.
// ---------------------------------------------------------------------------

test('the write is raced against a timeout', () => {
    const body = code(APP);
    assert.match(body, /const pendingWrite = window\.SessionLock\.writePendingSubmission\(\{/);
    assert.match(body, /setTimeout\(\(\) => goLocal\('timeout'\), MARSVETApp\.OFFLINE_SUBMIT_TIMEOUT_MS\);/);
    assert.match(body, /static get OFFLINE_SUBMIT_TIMEOUT_MS\(\) \{ return 6000; \}/);
});

test('it fires at most once', () => {
    // Reject-then-timeout, or timeout-then-reject, must not commit twice —
    // and the marker is a second line of defence, not the only one.
    const body = code(APP);
    assert.match(body, /const goLocal = \(why\) => \{\s*\n\s*if \(settled\) return;\s*\n\s*settled = true;/);
    // Only a docId settles; a null resolution is a refusal and falls
    // local through the same once-guarded goLocal.
    assert.match(body, /pendingWrite\.then\(\(docId\) => \{\s*\n\s*if \(docId\) \{ settled = true; \} else \{ goLocal\('refused'\); \}\s*\n\s*\}, \(err\) => \{/);
});

test('navigator.onLine only SKIPS the wait, never causes a refusal', () => {
    // It is unreliable on its own — a captive portal reports true — so it
    // shortcuts the timeout when it is definitely false and is otherwise
    // ignored. The timeout is what decides.
    const body = code(APP);
    assert.match(body, /if \(typeof navigator !== 'undefined' && navigator\.onLine === false\) \{\s*\n\s*goLocal\('offline'\);\s*\n\s*\} else \{/);
});

test('the online path is unchanged', () => {
    // A settled write marks `settled` and the timeout then does nothing, so
    // a working connection never sees the fallback.
    const body = code(APP);
    assert.match(body, /_onPendingSubmissionFinalized\(docId, data\) \{/);
    assert.match(body, /finalizedVia: 'pending-window',/, 'the online attribution stays');
    // And the pending doc is still written first, so teammates still see the
    // strip appear.
    const at = body.indexOf('const pendingWrite = window.SessionLock.writePendingSubmission({');
    const region = body.slice(at, at + 1200);
    assert.match(region, /teamId: this\.teamId,/);
    assert.match(region, /recorderStudentId: this\.studentId,/);
});

test('the AUTO-submit branch was always safe — the premise', () => {
    // It commits analytics directly, which is why only the manual path lost
    // work offline. If that ever changes, the row is worth re-reading.
    const body = code(APP);
    const at = body.indexOf('if (isAutoSubmit) {');
    const branch = body.slice(at, at + 400);
    assert.match(branch, /window\.LA\.trackWritingSubmission\(/);
});

test('writePendingSubmission still returns a promise to race', () => {
    assert.match(LOCK, /async writePendingSubmission\(data\) \{/);
});
