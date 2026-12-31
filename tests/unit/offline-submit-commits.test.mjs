/**
 * Offline, a manual submit still commits the analytics.
 *
 * The manual submit path does
 *
 *     window.SessionLock.writePendingSubmission({...}).catch((err) => {
 *         ...local undo strip, analytics on expire...
 *     });
 *
 * A Firestore write made with no connection **never resolves and never rejects**:
 * it sits in the local queue until the network returns. So that `.catch` alone is
 * unreachable offline, while the onSnapshot listener fires on the optimistic LOCAL
 * write, so _onPendingSubmissionAppeared renders the pending strip and sets the
 * button to "✓ Submitted". The real analytics commit runs ONLY from
 * _onPendingSubmissionFinalized, which needs a db.runTransaction, which cannot run
 * offline either. Without a fallback, during any network drop at submit time there
 * would be no writing_submission event (not even to localStorage), no durable
 * pendingSubmissions doc and a volatile teamDrafts finalize; if the tab closed
 * before reconnect the team's work for that location would be gone (no grading row,
 * teammates' completion summary reading "Not completed") after the student was told
 * it was submitted. The AUTO-submit branch commits analytics directly and is safe
 * offline.
 *
 * Racing the write against a timeout makes the existing fallback reachable. The
 * online path is unchanged.
 *
 * The "fires at most once" pin demands that a null resolution
 * (writePendingSubmission resolves null, never rejects, when it has no Firestore
 * handle, when consent is withdrawn, or when the set() itself fails) takes the same
 * goLocal path as a rejection, instead of counting ANY resolution as a success;
 * goLocal still guards on `settled`. See
 * tests/unit/null-pending-write-falls-local.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const LOCK = read('ar-app/js/session-lock.js');

// Code only — the fix quotes the old unreachable catch in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A device with the real fallback + marker methods composed on. */
function recorder({ hasUndoUI = true, unsure = false } = {}) {
    const tracked = [];
    const logged = [];
    const commits = [];
    let undoWindow = null;
    const self = {
        teamId: 'T007',
        currentScenario: { id: 'hvac-refrigeration-01' },
        currentLocationIndex: 1,
    };
    const window_ = {
        MARSVET_RecorderSeat: { unsure: station => unsure && station === 1 },
        SessionLock: { commitSubmission: async (id, version) => commits.push([id, version]) },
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
            ${method(APP, '_localSubmitFallback')},
            ${method(APP, '_seatMayHavePassed')},
            ${method(APP, '_markWritingAnalyticsCommitted')},
            ${method(APP, '_persistWritingCommitted')}
        });`)(window_, Set, localStorage_);
    for (const k of Object.keys(obj)) self[k] = obj[k];
    return {
        s: self, tracked, logged, commits,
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
// An unconfirmed submit commits.
// ---------------------------------------------------------------------------

test('an unconfirmed submit still commits the analytics', () => {
    // Offline, the submit must still be recorded.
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

// The optimistic strip has no timer after the local window takes over.
// The writer may be the only phone still connected when the write lands.
for (const late of [false, true]) {
    test('a write confirmed ' + (late ? 'after' : 'before') + ' local expiry reaches the final transaction', async () => {
        const r = recorder();
        const id = 'T007__hvac-refrigeration-01__loc1';
        let confirm;
        const pendingWrite = new Promise(resolve => { confirm = resolve; });
        r.s._localSubmitFallback({ ...CTX, pendingWrite, version: 123 });
        if (late) r.expire();
        confirm(id);
        await pendingWrite;
        if (!late) {
            assert.deepEqual(r.commits, [], 'Undo is still open');
            r.expire();
        }
        assert.deepEqual(r.commits, [[id, 123]]);
        assert.equal(r.tracked.length, late ? 2 : 0, 'only a still-offline phone records locally');
        assert.equal(r.s._markWritingAnalyticsCommitted(CTX.key), !late, 'a confirmed write leaves credit to the winner');
    });
}

test('after a long silence the shared record decides whose report counts', async () => {
    for (const accepted of [true, false]) {
        const r = recorder({ unsure: true });
        const id = 'T007__hvac-refrigeration-01__loc1';
        let confirm;
        const pendingWrite = new Promise(resolve => { confirm = resolve; });
        r.s._localSubmitFallback({ ...CTX, pendingWrite, version: 123 });
        r.expire();
        assert.deepEqual(r.tracked, [], 'the Critic may have taken over');
        confirm(accepted ? id : null);
        await pendingWrite;
        assert.deepEqual(r.commits, accepted ? [[id, 123]] : []);
        assert.equal(r.s._markWritingAnalyticsCommitted(CTX.key), true, 'the winning report can still be counted');
    }
});

test('a local Undo never starts a final transaction on reconnect', async () => {
    const r = recorder();
    const pendingWrite = Promise.resolve('T007__hvac-refrigeration-01__loc1');
    r.s._localSubmitFallback({ ...CTX, pendingWrite, version: 123 });
    r.undo();
    await pendingWrite;
    assert.deepEqual(r.commits, []);
});

test('a DIFFERENT location is unaffected', () => {
    const r = recorder();
    r.s._localSubmitFallback(CTX);
    r.expire();
    assert.equal(r.s._markWritingAnalyticsCommitted('hvac-refrigeration-01:2'), true);
    assert.equal(r.s._markWritingAnalyticsCommitted('hvac-refrigeration-02:1'), true);
});

test('the finalize handler checks the same marker', () => {
    // The mark sits INSIDE an LA.isActive guard: a boot-time rescue finalize that
    // marked the key and then handed the event to an idle LA would lose it
    // permanently, guaranteed by the marker itself. The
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
