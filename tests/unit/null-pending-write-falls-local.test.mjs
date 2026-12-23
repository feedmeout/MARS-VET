/**
 * A REFUSED pending write takes the local fallback, not the settled-success path.
 *
 * SessionLock.writePendingSubmission resolves null (never rejects) on four paths:
 * no Firestore handle, consent withdrawn, a missing required field, and any throw
 * from set() (caught). The manual submit path in app.js therefore reads the
 * resolved value:
 *
 *     pendingWrite.then((docId) => { if (docId) settled = true; else goLocal('refused'); }, ...)
 *
 * A docId settles; null takes the same goLocal path as a rejection (why:
 * 'refused'). Marking null as settled would leave the Submit button dead: the
 * button is claimed on the tap (disabled + dataset.pending), a claim only the
 * listener's echo of the pending doc releases, and on a refused write no doc
 * exists. goLocal (the local analytics commit _localSubmitFallback plus the button
 * restore _restoreSubmitButtonAffordance) otherwise runs only on rejection, on
 * navigator.onLine === false, or on the 6 s timeout, which is a no-op once settled.
 *
 * The consent-withdrawn path is the reachable one: withdrawal repaints the landing
 * screen and clears none of teamId / studentId / currentScenario, and the submit
 * path has no _collectionWithdrawn() gate of its own, so a withdrawn student who
 * walks back into a scenario gets the local undo strip and can proceed, with no
 * research event produced (goLocal fences the deterministic doc id against any
 * optimistic echo of a failed write, and LA's trackers no-op while analytics is
 * inactive).
 *
 * The docblock says what each null path is and sits above the method it describes.
 * writePendingSubmission still resolves null instead of rejecting: rejecting on
 * the consent path would log a console error for a lawful refusal, and the caller
 * handles both shapes identically.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const LOCK = read('ar-app/js/session-lock.js');

// ---------------------------------------------------------------------------
// The caller's race, lifted from app.js and run against a scripted write.
// ---------------------------------------------------------------------------

/**
 * The region from `let settled = false;` through the onLine/timeout arm —
 * goLocal's definition, the .then, and the timeout — executed with `this`
 * bound to a fake app that counts the two fallback surfaces.
 */
function race({ write, onLine = true }) {
    const start = APP.indexOf('let settled = false;');
    assert.notEqual(start, -1, 'the settled flag must still exist');
    const tail = "setTimeout(() => goLocal('timeout'), MARSVETApp.OFFLINE_SUBMIT_TIMEOUT_MS);";
    const end = APP.indexOf(tail, start);
    assert.notEqual(end, -1, 'the timeout arm must still exist');
    const region = APP.slice(start, APP.indexOf('}', end + tail.length) + 1);
    assert.ok(!/\/[^\s/*].*\/[gimsuy]*\.test\(/.test(region), 'region must hold no regex literal to lift');

    const timers = [];
    const calls = { local: 0, restore: 0, why: [] };
    const self = {
        teamId: 'T1', currentScenario: { id: 'hvac-refrigeration-01' },
        _localFallbackDocIds: null, _activePendingDocId: null, _activePendingStrip: null,
        _pendingCommitTimer: null,
        _setWritingSurfacesReadOnly() {}, _isDesignatedWriter() { return true; },
        _pendingDocIsForCurrentLocation() { return true; },
        _restoreSubmitButtonAffordance() { calls.restore++; },
        _localSubmitFallback() { calls.local++; },
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('pendingWrite', 'submitContext', 'navigator', 'MARSVETApp',
        'console', 'setTimeout', 'clearTimeout', 'Set',
        region + '\nreturn (why) => goLocal(why);');
    const goLocal = fn.call(self, write, { key: 'k', teamId: self.teamId, scenarioId: self.currentScenario.id, locationIndex: 0 }, { onLine },
        { OFFLINE_SUBMIT_TIMEOUT_MS: 6000 },
        { warn(...a) { calls.why.push(String(a[0])); }, error() {}, log() {} },
        (cb) => { timers.push(cb); return timers.length; }, () => {}, Set);
    return { calls, self, timers, fireTimeout: () => timers.forEach((cb) => cb()), goLocal };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test('a late refusal cannot submit the previous team’s report for the new team', async () => {
    const r = race({ write: Promise.resolve(null) });
    r.self.teamId = 'T2';
    await settle();
    r.fireTimeout();
    assert.equal(r.calls.local, 0);
    assert.equal(r.calls.restore, 0);
});

test('a late refusal leaves the new writer’s pending version and Undo in place', async () => {
    const r = race({ write: Promise.resolve(null) });
    r.self._pendingSubmissions = new Map([['T1__hvac-refrigeration-01__loc0', { version: 123, clear: assert.fail }]]);
    await settle();
    r.fireTimeout();
    assert.equal(r.calls.local, 0);
    assert.equal(r.calls.restore, 0);
});

test('a null resolution falls local — strip and button restore', async () => {
    const r = race({ write: Promise.resolve(null) });
    await settle();
    assert.equal(r.calls.local, 1, 'the report must be committed locally, not lost');
    assert.equal(r.calls.restore, 1, 'the tap-time claim must be released');
    assert.ok(r.calls.why.some((w) => /\(refused\)/.test(w)), 'and it says why');
});

test('a null resolution fences the doc id like a rejection does', async () => {
    // The deterministic id goes into _localFallbackDocIds so an optimistic
    // echo of a failed write cannot stack a dead listener strip.
    const r = race({ write: Promise.resolve(null) });
    await settle();
    assert.ok(r.self._localFallbackDocIds && r.self._localFallbackDocIds.has('T1__hvac-refrigeration-01__loc0'));
});

test('null then the timeout still commits exactly once', async () => {
    const r = race({ write: Promise.resolve(null) });
    await settle();
    r.fireTimeout();
    assert.equal(r.calls.local, 1);
});

// ── what must NOT change ─────────────────────────────────────────────────────

test('a docId settles the write — the online path never falls local', async () => {
    const r = race({ write: Promise.resolve('T1__hvac-refrigeration-01__loc0') });
    await settle();
    r.fireTimeout();
    assert.equal(r.calls.local, 0);
    assert.equal(r.calls.restore, 0, 'the listener echo owns the button online');
});

test('a rejection still falls local, once', async () => {
    const r = race({ write: Promise.reject(new Error('permission-denied')) });
    await settle();
    r.fireTimeout();
    assert.equal(r.calls.local, 1);
});

// ---------------------------------------------------------------------------
// The contract on the other side, run for real.
// ---------------------------------------------------------------------------

function sessionLock({ withdrawn, db }) {
    const ctx = {
        window: { ConsentManager: { isGuestMode: () => withdrawn } },
        document: { addEventListener() {} },
        localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
        JSON, Date, Object, String, Promise,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(LOCK, ctx);
    const SL = ctx.window.SessionLock;
    SL.db = db;
    return SL;
}

test('writePendingSubmission RESOLVES null on refusal — it does not reject', async () => {
    // The premise: resolving null is why the caller had to read the value.
    // No db, and consent withdrawn with a db present.
    const data = { teamId: 'T1', scenarioId: 's', locationIndex: 0 };
    assert.equal(await sessionLock({ withdrawn: false, db: null }).writePendingSubmission(data), null);
    let wrote = 0;
    const db = { collection: () => ({ doc: () => ({ set: async () => { wrote++; } }) }) };
    assert.equal(await sessionLock({ withdrawn: true, db }).writePendingSubmission(data), null);
    assert.equal(wrote, 0, 'a withdrawn student writes nothing');
});

test('the docblock sits on the method and tells the truth about null', () => {
    // It had drifted: the old text sat above _consentWithdrawn and promised a
    // fallback the caller did not perform.
    const at = LOCK.indexOf('    async writePendingSubmission(data) {');
    assert.notEqual(at, -1);
    const above = LOCK.slice(LOCK.lastIndexOf('/**', at), at);
    assert.match(above, /Resolves NULL/);
    assert.match(above, /withdrawn consent/);
    assert.match(above, /set\(\) itself fails/);
    assert.match(above, /null[\s*]+resolution exactly like a rejection/);
    assert.ok(!/Firebase is unavailable\s*\n?\s*\*?\s*\(the caller falls back/.test(LOCK),
        'the old one-cause promise must be gone');
});
