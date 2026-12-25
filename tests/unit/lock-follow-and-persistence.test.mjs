/**
 * Two guarantees for a teacher's Lock/End reaching a student on the AR surface.
 *
 * 1. THE REDIRECT LANDS WITH THE LOCK FOLLOWED. ar-session-guard's Lock/End
 *    redirect sends the student to bare index.html while the live clock still
 *    runs. maybeResumeARScene's kept-pointer branch keeps the saved scene (the
 *    lesson is live) and re-arms the classSessions follow (follow-only, as the
 *    resume path does), whose lock-out branch delivers the ejection. Without
 *    that the student would sit under "Continue where you left off", free to
 *    walk back in.
 *
 * 2. THE GUARD MUST NOT DEFEAT OFFLINE PERSISTENCE. The guard's classSessions
 *    onSnapshot could be the FIRST Firestore call on scene-viewer.html, and
 *    enablePersistence (FirebaseService init) would then reject with
 *    failed-precondition and the AR page would lose its offline cache. The attach
 *    waits (bounded, fail-open) for FirebaseService init. An immediate attach for
 *    an undefined FirebaseService is the dangerous window: the service assigns
 *    its global only after enablePersistence, so case 5 demands the wait.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, method, fn as fnOf, loadUmd, MV_CORE, FB_INIT } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const GUARD = read('ar-app/js/ar-session-guard.js');

// ── 1. the kept-pointer branch follows the class session ────────────────────

const app = (() => {
    const body = method(APP, 'maybeResumeARScene');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${body} });`)();
})();

function landing({ cacheActive, paused = false, missed = null, address = null, view = null }) {
    const calls = { rearm: 0, cleared: 0, load: 0, shown: [] };
    const ctx = {
        ...app,
        _pendingView: view,
        pendingScenario: address,
        _liveSessionEnded: () => false,
        _whenScenarioHere: (id, go) => go(),
        _readActiveScenario: () => ({ scenarioId: 'week-1', locationIndex: 1 }),
        _isSessionActive: () => false,          // shared clocks never persist here
        _liveCacheStillActive: () => cacheActive,
        _restoredLockIsPause: () => paused,
        _lessonEndMissed: () => missed,
        _liveWindowSpent: () => false,           // list-follows-after-the-lesson.test.mjs
        _clearActiveScenario: () => { calls.cleared++; },
        _rearmLiveFollowAfterNavigation: () => { calls.rearm++; },
        _mayRunScenario: () => true,
        showScreen: (id) => { calls.shown.push(id); },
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

test('case 2a: a page loaded again in the teacher\'s pause keeps its station', () => {
    // Unlock took the student to Station 1, and an End from the pause handed
    // no report in: the phone no longer knew where it had been.
    const calls = landing({ cacheActive: false, paused: true });
    assert.equal(calls.cleared, 0);
    assert.equal(calls.load, 0);
});

test('case 2a: and so does a page opened after a lesson whose end the device missed', () => {
    assert.equal(landing({ cacheActive: false, missed: { sessionId: 'session_1' } }).cleared, 0);
});

// The completion page sends the student to the leaderboard, and Back from there
// opens the list, where nothing followed the class. The teacher's next Start
// never came (Week 0, then Week 1 in one sitting), and a story tapped in the
// list was filed under the lesson that had ended, on its clock and in last
// week's role. Fails against the unmodified tree: 2 of 2.
test('case 2c: Back from the leaderboard after the last station follows the class', () => {
    const had = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => (k === 'marsvet-completed-scenarios' ? '["week-0"]' : null) };
    try {
        const calls = landing({ cacheActive: true, address: { resume: 'ar', scenarioId: 'week-0', locationIndex: 1 } });
        assert.deepEqual(calls.shown, ['scenario-screen'], 'a finished story opens the list');
        assert.equal(calls.load, 0);
        assert.equal(calls.rearm, 1, 'and the teacher\'s next Start has a listener to arrive on');
    } finally { globalThis.localStorage = had; }
});

test('case 2c: and so does "Pick a scenario" on the progress page', () => {
    const calls = landing({ cacheActive: true, view: 'scenarios' });
    assert.deepEqual(calls.shown, ['scenario-screen']);
    assert.equal(calls.rearm, 1);
});

test('case 2b: explicit entry RESETS the seeded follow, so Continue still admits', () => {
    // The passive follow marks the device "already in the run" so the
    // snapshot handler takes the lock-out path. But branch 1's re-drop
    // guard reads the same seed — left standing into a real entry, an
    // ACTIVE session's snapshot skipped _dropIntoLiveScenario and
    // "Continue where you left off" became a visible no-op. The entry
    // point must clear the seed and re-subscribe fresh.
    const enterApp = (() => {
        const body = method(APP, 'enterAfterTeamSetup');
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
    const body = fnOf(GUARD, 'armSessionDocWatch');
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
    // The page's MV.fb (mv-core.js and fb-init.js), over the same SDK: the
    // guard starts Firebase through MV.fb.ensure.
    sandbox.window.MV = loadUmd([MV_CORE, FB_INIT], {
        firebase: sandbox.firebase, IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: {},
    }).MV;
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
