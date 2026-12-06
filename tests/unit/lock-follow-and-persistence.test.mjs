/**
 * Two holes in the teacher's Lock/End reaching a student, both found
 * by probing the AR surface's session guard.
 *
 * 1. THE REDIRECT LANDED UNDER A "CONTINUE" BANNER. ar-session-guard's
 *    Lock/End redirect sends the student to bare index.html while the live
 *    clock still runs. maybeResumeARScene's kept-pointer branch keeps the
 *    saved scene (correct — the lesson is live) but followed NOTHING, so the
 *    lock the student was ejected FOR never arrived on the page they landed
 *    on: they sat under "Continue where you left off", free to walk back in.
 *    The branch now re-arms the classSessions follow (follow-only, same as
 *    the resume path), whose lock-out branch delivers the ejection.
 *
 * 2. THE GUARD COULD DEFEAT OFFLINE PERSISTENCE. The guard's classSessions
 *    onSnapshot could be the FIRST Firestore call on scene-viewer.html;
 *    enablePersistence (FirebaseService init) then rejected with
 *    failed-precondition and the AR page silently lost its offline cache.
 *    The attach now waits (bounded, fail-open) for FirebaseService init.
 *
 * Fails against the unmodified tree: cases 1, 2b, 3, 4 and 5 (5 of 7).
 * (Case 5's first shape pinned an immediate attach for an undefined
 * FirebaseService; the verify pass showed that IS the dangerous window —
 * the service assigns its global only after enablePersistence — so the
 * pin now demands the wait.)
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
const GUARD = read('ar-app/js/ar-session-guard.js');

function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    return src.slice(start, i + 1);
}

// ── 1. the kept-pointer branch follows the class session ────────────────────

const app = (() => {
    const body = lift(APP, 'maybeResumeARScene() {');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${body} });`)();
})();

function landing({ cacheActive }) {
    const calls = { rearm: 0, cleared: 0, load: 0 };
    const ctx = {
        ...app,
        _pendingView: null,
        pendingScenario: null,
        _readActiveScenario: () => ({ scenarioId: 'week-1', locationIndex: 1 }),
        _isSessionActive: () => false,          // shared clocks never persist here
        _liveCacheStillActive: () => cacheActive,
        _clearActiveScenario: () => { calls.cleared++; },
        _rearmLiveFollowAfterNavigation: () => { calls.rearm++; },
        _mayRunScenario: () => true,
        showScreen: () => {},
        loadScenarioById: () => { calls.load++; },
    };
    ctx.maybeResumeARScene();
    return calls;
}

test('case 1: a kept pointer under a LIVE clock re-arms the class-session follow', () => {
    // The guard's Lock/End redirect lands exactly here. Without the follow,
    // the lock never reaches the device.
    const calls = landing({ cacheActive: true });
    assert.equal(calls.rearm, 1, 'the teacher\'s lock must have a listener to arrive on');
    assert.equal(calls.cleared, 0, 'the pointer is kept — the lesson is live');
    assert.equal(calls.load, 0, 'and nothing auto-drops into the scene from here');
});

test('case 2: a stale pointer is still cleared, not followed', () => {
    const calls = landing({ cacheActive: false });
    assert.equal(calls.cleared, 1);
    assert.equal(calls.rearm, 0, 'no lesson, nothing to follow');
});

test('case 2b: explicit entry RESETS the seeded follow, so Continue still admits', () => {
    // The passive follow marks the device "already in the run" so the
    // snapshot handler takes the lock-out path. But branch 1's re-drop
    // guard reads the same seed — left standing into a real entry, an
    // ACTIVE session's snapshot skipped _dropIntoLiveScenario and
    // "Continue where you left off" became a visible no-op. The entry
    // point must clear the seed and re-subscribe fresh.
    const enterApp = (() => {
        const body = lift(APP, 'enterAfterTeamSetup() {');
        // eslint-disable-next-line no-new-func
        return new Function(`return ({ ${body} });`)();
    })();
    const calls = { teardown: 0, subscribe: 0 };
    const ctx = {
        ...enterApp,
        _inLiveScenario: true,                     // seeded by the landing follow
        _liveSession: { sessionId: 'session_1', state: 'active' },
        _runDeferredRoleRekey: () => {},
        _isGuestSolo: () => false,
        _isDemoMode: () => false,
        _getTeamClassId: () => 'class_1',
        _getDb: () => ({}),
        _isSandboxTeam: () => false,
        _wasClassCachedActive: () => false,
        _renderWaitingRoom: () => {},
        showScreen: () => {},
        _teardownLiveSession: function () { calls.teardown++; },
        _subscribeLiveSession: function () {
            calls.subscribe++;
            assert.equal(this._inLiveScenario, false,
                'the seed must be gone BEFORE the new subscription attaches');
            assert.equal(this._liveSession, null);
        },
    };
    ctx.enterAfterTeamSetup();
    assert.equal(calls.teardown, 1, 'the passive follow is torn down');
    assert.equal(calls.subscribe, 1, 'and a fresh admission subscription replaces it');
});

// ── 2. the guard yields the first Firestore call ────────────────────────────

function runGuardWatch({ serviceState }) {
    const body = lift(GUARD, 'function armSessionDocWatch()');
    const events = [];
    const timeouts = [];
    const store = { 'marsvet-active-class-session': JSON.stringify({ sessionId: 'session_1' }) };
    const sandbox = {
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        window: {
            IS_FIREBASE_CONFIGURED: true,
            FIREBASE_CONFIG: {},
            FirebaseService: serviceState,
        },
        firebase: {
            apps: [{}],
            initializeApp: () => {},
            auth: () => ({ onAuthStateChanged: (cb) => cb({ uid: 'u1' }) }),
            firestore: () => {
                events.push('firestore-call');
                return { collection: () => ({ doc: () => ({ onSnapshot: () => { events.push('attached'); return () => {}; } }) }) };
            },
        },
        setTimeout: (fn, ms) => { timeouts.push(fn); return timeouts.length; },
        Date, JSON, Number, isFinite,
        unsub: null, overlayShown: false,
        liveClockStillRunning: () => false,
    };
    // eslint-disable-next-line no-new-func
    const run = new Function('localStorage', 'window', 'firebase', 'setTimeout',
        'JSON', 'Date', 'Number', 'isFinite',
        `var unsub = null; var overlayShown = false;
         var liveClockStillRunning = function () { return false; };
         ${body}; armSessionDocWatch();`);
    run(sandbox.localStorage, sandbox.window, sandbox.firebase, sandbox.setTimeout,
        JSON, Date, Number, isFinite);
    return { events, timeouts, sandbox };
}

test('case 3: with FirebaseService not yet initialized, the guard WAITS instead of calling Firestore', () => {
    const { events, timeouts } = runGuardWatch({ serviceState: { isInitialized: false } });
    assert.deepEqual(events, [], 'no Firestore call before enablePersistence has had its turn');
    assert.equal(timeouts.length, 1, 'a bounded retry is scheduled');
});

test('case 4: once the service reports initialized, the retry attaches', () => {
    const { events, timeouts, sandbox } = runGuardWatch({ serviceState: { isInitialized: false } });
    sandbox.window.FirebaseService.isInitialized = true;
    timeouts[0]();   // the scheduled retry fires
    assert.deepEqual(events, ['firestore-call', 'attached']);
});

test('case 5: an UNDEFINED FirebaseService also waits — that is the dangerous window', () => {
    // firebase-service.js invokes enablePersistence synchronously in its
    // constructor and assigns window.FirebaseService only afterwards, so
    // "no service yet" means enablePersistence has NOT had its turn. The
    // first shape of the fix treated undefined as safe and attached
    // immediately — re-opening the exact race it was written to close.
    const { events, timeouts } = runGuardWatch({ serviceState: undefined });
    assert.deepEqual(events, [], 'no Firestore call while the service script has not executed');
    assert.equal(timeouts.length, 1, 'a bounded retry is scheduled instead');
});

test('case 6: the bound exhausts into a fail-open attach', () => {
    // scene-viewer.html always loads firebase-service.js, so a service that
    // never appears means the script failed — there is no persistence left
    // to protect, and missing the teacher's lock is the worse failure.
    const { events, timeouts, sandbox } = runGuardWatch({ serviceState: undefined });
    // Drain the retries: the service never materialises.
    let guard = 0;
    while (timeouts.length > 0 && guard++ < 300) {
        const fn = timeouts.shift();
        fn();
    }
    assert.deepEqual(events, ['firestore-call', 'attached'],
        'after ~100 tries (~10s) the follow still arms');
    assert.equal(sandbox.window.FirebaseService, undefined, 'service really never came');
});
