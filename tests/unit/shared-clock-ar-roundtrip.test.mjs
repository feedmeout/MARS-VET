/**
 * The shared class clock survives an AR round-trip: the countdown does not reset to 45:00.
 *
 * The AR round-trip is a real page NAVIGATION (index.html -> scene-viewer.html -> index.html). app.js reboots, so
 * `this._liveSession` starts null and is filled by the async classSessions snapshot, while both callers of _startSessionClock
 * (startScenario and loadScenarioById) sit on the scenario-entry path, which runs FIRST. The fallback must not win that race:
 *
 *     if (live && live.liveStartTimeMs && live.durationMs) { ...shared... }
 *     else if (!SessionTimer.isRunning) SessionTimer.start();   // would be a fresh 45:00
 *
 * The shared clock is deliberately never persisted to `marsvet-session-timer` (SessionTimer.startShared calls clearSavedState,
 * because a stale persisted copy gives fresh-40:00 clocks), so after a navigation there is nothing there to rebuild it from. The
 * epoch is kept in `marsvet-live-cache`, which already exists for offline/blip tolerance, survives navigation, and stores `endMs`,
 * the SUM of the two numbers stored beside it.
 *
 * The risk is a persisted clock outliving its session and restarting a lesson that is over, so the cache is honoured only while
 * its window is still OPEN, and half the suite is that boundary.
 *
 * Behavioural: the real _startSessionClock and _cachedSharedClock are lifted and run against a stubbed SessionTimer, so the
 * assertions are about which clock a student gets.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, method, loadMethod, loadUmd } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = appSource();
const TIMER = readFileSync(resolve(repo, 'ar-app', 'js', 'session-timer.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const NOW = Date.parse('2026-05-01T10:20:00Z');
const START = NOW - 10 * 60 * 1000;          // teacher went live 10 min ago
const DURATION = 45 * 60 * 1000;

/**
 * A student device, with the real clock-start logic and a stubbed timer.
 *
 * @param liveSession  what the classSessions snapshot has delivered, if
 *                     anything. null models the moment right after an AR
 *                     round-trip.
 * @param cache        the raw string in marsvet-live-cache
 */
function student({ liveSession = null, cache = undefined, revision = false,
                   timerRunning = false, now = NOW, endedAgo = undefined } = {}) {
    const calls = [];
    const store = new Map();
    if (cache !== undefined) store.set('marsvet-live-cache', cache);
    // How long ago the teacher ended the lesson on the device, if they
    // did. The lockout writes the ended marker as it deletes the cache above, so
    // the two are normally never present together.
    if (endedAgo !== undefined) {
        store.set(/const MV_LIVE_ENDED_KEY = '([^']+)'/.exec(APP)[1],
            JSON.stringify({ sessionId: 's1', classId: 'c1', endedAt: now - endedAgo }));
    }

    const SessionTimer = {
        isRunning: timerRunning,
        startShared(startMs, durMs) { calls.push(['startShared', startMs, durMs]); this.isRunning = true; },
        start() { calls.push(['start']); this.isRunning = true; },
    };
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    // CLASS body — members are NOT comma-separated.
    // The REAL methods, not stubs. _localSessionEnded and
    // _clearLocalSessionWindow arrived with the fix that stopped a reload
    // cancelling the 'Session Complete' lock and granting a fresh 45 minutes.
    // Both only touch localStorage and Date.now, which the harness already
    // fakes, so lifting them keeps the clock logic genuinely under test
    // instead of stubbing away the thing that decides whether the lock holds.
    // The fix added _liveWindowSpent — the shared-clock counterpart of
    // _localSessionEnded. Lifted for the same reason as its sibling: it only
    // reads localStorage and Date.now, both faked here, so lifting keeps the
    // decision that grants or refuses a fresh clock genuinely under test.
    // The fix added _liveSessionEnded — the third member of the family, covering
    // the case neither sibling can see: a lesson the TEACHER finished, which
    // leaves no clock behind at all because the lockout deletes the cache.
    // Lifted on the same terms as the others (localStorage + Date.now only),
    // along with the _liveCacheStillActive it defers to.
    const src = [method(APP, '_startSessionClock'), method(APP, '_cachedSharedClock'),
                 method(APP, '_localSessionEnded'), method(APP, '_liveWindowSpent'),
                 method(APP, '_liveSessionEnded'), method(APP, '_liveCacheStillActive'),
                 method(APP, '_clearLocalSessionWindow'),
                 method(APP, '_recordLocalSessionWindow')].join('\n');
    // The class body is built with `new Function`, which cannot see app.js's
    // module scope, so the two consts _liveSessionEnded reads are passed in —
    // parsed out of the source, never retyped.
    const ENDED_KEY = /const MV_LIVE_ENDED_KEY = '([^']+)'/.exec(APP)[1];
    const ENDED_MAX_AGE = Function('return ' +
        /const MV_LIVE_ENDED_MAX_AGE_MS = ([^;]+);/.exec(APP)[1])();
    const C = new Function('window', 'localStorage', 'Date_',
        'MV_LIVE_ENDED_KEY', 'MV_LIVE_ENDED_MAX_AGE_MS', 'return class S {\n'
        + '  constructor() { this._revisionMode = false; this._liveSession = null;\n'
        + '                  this._clearedLocalWindow = 0; }\n'
        + '  _isDemoMode() { return false; }\n'
        + '  _isSessionActive() { return false; }\n'
        + '  _showSessionEndedLock() { this._lockShown = (this._lockShown || 0) + 1; }\n'
        + src + '\n}')({ SessionTimer }, localStorage, { now: () => now },
            ENDED_KEY, ENDED_MAX_AGE);
    // The lifted body calls Date.now(); pin it so "still open" is decidable.
    const realNow = Date.now;
    Date.now = () => now;
    const s = new C();
    s._revisionMode = revision;
    s._liveSession = liveSession;
    return { s, calls, SessionTimer, store, restore: () => { Date.now = realNow; } };
}

function run(opts) {
    const h = student(opts);
    try { h.s._startSessionClock(); } finally { h.restore(); }
    return h;
}

// ---------------------------------------------------------------------------
// The bug, as a student hits it.
// ---------------------------------------------------------------------------

test('coming back from the AR scene keeps the SHARED clock', () => {
    // _liveSession is null because the snapshot has not landed
    // yet; the clock path must not fall through to a brand-new 45:00.
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ classId: 'c1', liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
    });
    assert.deepEqual(calls, [['startShared', START, DURATION]]);
});

test('and it does NOT start a fresh per-device clock', () => {
    // Stated separately because "startShared was called" would still pass if
    // start() were also called afterwards — two clocks, one visible.
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
    });
    assert.ok(!calls.some((c) => c[0] === 'start'),
        'a per-device clock would reset the countdown to the full duration');
});

test('the restored epoch is the TEACHER\'s, not this page load', () => {
    // The property that makes the clock shared at all. Restoring `Date.now()`
    // would look identical in a "did it start?" test and be the same bug.
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
    });
    assert.equal(calls[0][1], START);
    assert.notEqual(calls[0][1], NOW);
    assert.equal(NOW - calls[0][1], 10 * 60 * 1000, '10 minutes already spent, still spent');
});

// ---------------------------------------------------------------------------
// The live snapshot still wins. The cache is a bridge, not a source of truth.
// ---------------------------------------------------------------------------

test('a live session in hand beats the cache', () => {
    const other = START - 30 * 60 * 1000;
    const { calls } = run({
        liveSession: { liveStartTimeMs: START, durationMs: DURATION },
        cache: JSON.stringify({ liveStartTimeMs: other, durationMs: DURATION,
            endMs: other + DURATION }),
    });
    assert.deepEqual(calls, [['startShared', START, DURATION]],
        'the session doc is authoritative when it is available');
});

test('a session doc missing its clock fields does not fake one', () => {
    // A half-written session doc must fall through to the same paths as no
    // doc at all, not call startShared(undefined).
    const { calls } = run({
        liveSession: { sessionId: 'x' },
        cache: JSON.stringify({ liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
    });
    assert.deepEqual(calls, [['startShared', START, DURATION]]);
});

// ---------------------------------------------------------------------------
// The boundary. A persisted clock that outlives its session would restart a
// lesson that is over — worse than the bug the cache fixes.
// ---------------------------------------------------------------------------

test('an EXPIRED cached window is refused', () => {
    // The whole risk of persisting a shared clock, and the reason the clock
    // is not persisted without a window check.
    //
    // Falling through to start() would be a restart, with a brand-new
    // full-length clock: a student could reload the resume=ar URL after the class clock ran out and get
    // the report form back with 45:00 on it. _liveWindowSpent catches the
    // spent window and shows the lock, so nothing starts at all.
    const start = NOW - 60 * 60 * 1000;        // an hour ago
    const { s, calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: start, durationMs: DURATION,
            endMs: start + DURATION }),
    });
    assert.ok(!calls.some((c) => c[0] === 'startShared'),
        'a finished session must lock, never restart');
    assert.deepEqual(calls, [], 'and must not fall through to a fresh local clock either');
    assert.equal(s._lockShown, 1, 'the Session Complete lock goes up instead');
});

test('a window ending exactly now is already over', () => {
    // Off-by-one on the boundary decides whether a student gets one more tick
    // of a dead session.
    const start = NOW - DURATION;
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: start, durationMs: DURATION,
            endMs: start + DURATION }),
    });
    assert.ok(!calls.some((c) => c[0] === 'startShared'));
});

test('a window with a second left is still honoured', () => {
    const start = NOW - DURATION + 1000;
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: start, durationMs: DURATION,
            endMs: start + DURATION }),
    });
    assert.deepEqual(calls, [['startShared', start, DURATION]]);
});

// ---------------------------------------------------------------------------
// Everything that is not a usable cache falls through to the old behaviour.
// ---------------------------------------------------------------------------

test('a cache written before this change falls through, not throws', () => {
    // Backward compatibility with a device mid-lesson across the deploy: the
    // old cache has classId/sessionId/endMs and neither new field.
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ classId: 'c1', sessionId: 's1', endMs: NOW + 60000 }),
    });
    assert.deepEqual(calls, [['start']]);
});

test('junk in the cache cannot break the clock', () => {
    for (const bad of ['', 'not json', 'null', '42', '[]', '{}',
                       JSON.stringify({ liveStartTimeMs: 'x', durationMs: DURATION }),
                       JSON.stringify({ liveStartTimeMs: START, durationMs: 0 }),
                       JSON.stringify({ liveStartTimeMs: -1, durationMs: DURATION }),
                       JSON.stringify({ liveStartTimeMs: START, durationMs: -5 }),
                       JSON.stringify({ liveStartTimeMs: null, durationMs: null })]) {
        const { calls } = run({ liveSession: null, cache: bad });
        assert.deepEqual(calls, [['start']], 'bad cache: ' + bad);
    }
});

test('no cache at all is the solo/offline path, unchanged', () => {
    const { calls } = run({ liveSession: null });
    assert.deepEqual(calls, [['start']]);
});

// ---------------------------------------------------------------------------
// "no cache at all" is ALSO what a lesson the teacher just ended looks
// like, and those two must not get the same answer. The lockout deletes the
// cache on purpose, so every test above here described the locked device
// too: it fell through to ['start'] and got a brand-new 45:00 on a finished
// lesson. That is the failure the guards two lines up exist to prevent, on the
// only clock a real classroom uses.
// ---------------------------------------------------------------------------

test('a lesson the teacher ended does not hand out a fresh clock', () => {
    const { calls, s } = run({ liveSession: null, endedAgo: 5000 });
    assert.deepEqual(calls, [], 'no clock of any kind');
    assert.equal(s._lockShown, 1, 'the student is told the session is over');
});

test('not even with the pointer and the URL still saying otherwise', () => {
    // The state a real reload lands in: no cache (deleted), no per-device
    // window (a shared clock is never mirrored to one), everything else intact.
    const { calls } = run({ liveSession: null, endedAgo: 40 * 60 * 1000 });
    assert.ok(!calls.some((c) => c[0] === 'start'));
});

test('but a live snapshot still wins — the teacher restarted', () => {
    // The researcher-controlled way back in. The live branch returns long
    // before the guard, so a Start is never refused by a past ending.
    const { calls } = run({
        liveSession: { liveStartTimeMs: START, durationMs: DURATION },
        endedAgo: 5000,
    });
    assert.deepEqual(calls, [['startShared', START, DURATION]]);
});

test('and an OPEN cache outranks the marker, for the same reason', () => {
    // _cacheActiveSession clears the marker as it re-stamps the cache, so the
    // pairing should not occur — but if it ever does, the running lesson is
    // the truth and the past ending is not.
    const { calls } = run({
        liveSession: null,
        cache: JSON.stringify({ liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
        endedAgo: 5000,
    });
    assert.deepEqual(calls, [['startShared', START, DURATION]]);
});

test('a stale marker stops speaking, so next week still works', () => {
    // The property that makes a separate key safe at all. MARS-VET runs
    // weekly; a marker still refusing seven days later would lock a student
    // out of a lesson it knows nothing about.
    const { calls } = run({ liveSession: null, endedAgo: 7 * 24 * 60 * 60 * 1000 });
    assert.deepEqual(calls, [['start']], 'a week later this is just a solo run');
});

test('junk in the marker cannot lock anyone out', () => {
    for (const bad of ['', 'not json', 'null', '42', '[]', '{}',
                       JSON.stringify({ endedAt: 'x' }),
                       JSON.stringify({ endedAt: 0 }),
                       JSON.stringify({ endedAt: null })]) {
        const h = student({ liveSession: null });
        h.store.set(/const MV_LIVE_ENDED_KEY = '([^']+)'/.exec(APP)[1], bad);
        try { h.s._startSessionClock(); } finally { h.restore(); }
        assert.deepEqual(h.calls, [['start']], 'bad marker: ' + bad);
    }
});

test('an already-running timer is still left alone', () => {
    // The pre-existing guard. Restarting a running per-device clock mid-scene
    // would be the same reset by another route.
    const { calls } = run({ liveSession: null, timerRunning: true });
    assert.deepEqual(calls, []);
});

test('revision mode is still untimed', () => {
    const { calls } = run({
        liveSession: { liveStartTimeMs: START, durationMs: DURATION },
        cache: JSON.stringify({ liveStartTimeMs: START, durationMs: DURATION,
            endMs: START + DURATION }),
        revision: true,
    });
    assert.deepEqual(calls, [], 'revision must get no clock at all');
});

// ---------------------------------------------------------------------------
// Wiring — the cache has to actually carry the epoch.
// ---------------------------------------------------------------------------

test('the live cache stores the two numbers the clock is built from', () => {
    const c = code(method(APP, '_cacheActiveSession'));
    assert.match(c, /liveStartTimeMs: live\.liveStartTimeMs,/);
    assert.match(c, /durationMs: live\.durationMs,/);
    // endMs is their sum; keeping it means every existing reader is untouched.
    assert.match(c, /endMs: live\.liveStartTimeMs \+ live\.durationMs/);
});

test('it still refuses to cache a session with no clock', () => {
    // The pre-existing guard, now load-bearing for the restore too: caching a
    // clockless session would write liveStartTimeMs: undefined.
    const c = code(method(APP, '_cacheActiveSession'));
    assert.match(c, /if \(!live \|\| !live\.liveStartTimeMs \|\| !live\.durationMs\) return;/);
});

test('re-arming the shared clock with the same epoch is a no-op', () => {
    // What makes the bridge safe: when the snapshot lands moments later it
    // either agrees (nothing happens) or corrects. SessionTimer owns the no-op
    // guarantee, so it is asserted there rather than assumed here.
    assert.match(code(TIMER),
        /if \(this\.isRunning && this\.shared && this\.startTime === liveStartTimeMs\) return;/);
});

test('the shared clock is still never persisted to the timer key', () => {
    // The rule the fix had to work around rather than break. If startShared
    // started persisting again, the old stale-clock bug returns and the cache
    // path becomes a second source of the same failure.
    const shared = code(TIMER).slice(code(TIMER).indexOf('startShared(liveStartTimeMs, durationMs)'));
    assert.match(shared.slice(0, 1200), /this\.clearSavedState\(\);/);
});

test('the fallback order is snapshot, then cache, then per-device', () => {
    // Order matters: a cache consulted first would let a stale window override
    // the session doc the teacher just changed.
    const c = code(method(APP, '_startSessionClock'));
    const iLive = c.indexOf('this._liveSession');
    const iCache = c.indexOf('_cachedSharedClock()');
    const iLocal = c.indexOf('SessionTimer.start()');
    assert.ok(iLive !== -1 && iCache !== -1 && iLocal !== -1);
    assert.ok(iLive < iCache, 'the session doc must be checked first');
    assert.ok(iCache < iLocal, 'the cache must be checked before a fresh clock');
});

// ---------------------------------------------------------------------------
// No lesson open (the demo): the phone's own clock.
// ---------------------------------------------------------------------------

/**
 * The page a phone comes back to from the AR view: the real SessionTimer over
 * the saved clock, and the app's clock start, which runs before the timer's
 * own DOMContentLoaded.
 */
function ownClock(savedMinutesAgo) {
    const store = {}, running = new Set(), ready = [];
    if (savedMinutesAgo !== null) {
        store['marsvet-session-timer'] = JSON.stringify({ startTime: Date.now() - savedMinutesAgo * 60000, warnings: {} });
    }
    const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
    let id = 0;
    const page = loadUmd('ar-app/js/session-timer.js', { localStorage,
        document: { addEventListener: (type, cb) => { if (type === 'DOMContentLoaded') ready.push(cb); }, getElementById: () => ({ style: {}, classList: { add() {}, remove() {} } }), querySelector: () => null },
        setInterval: () => { id += 1; running.add(id); return id; }, clearInterval: (n) => running.delete(n) });
    page.SessionTimer.handleStaleSessionOnLoad = () => { page.asked = true; };
    const app = { _isDemoMode: () => true, _cachedSharedClock: () => null, _liveWindowSpent: () => false, _liveSessionEnded: () => false,
        _localSessionEnded: () => false, _recordLocalSessionWindow() {} };
    app._isSessionActive = loadMethod(APP, '_isSessionActive', { window: page, localStorage });
    loadMethod(APP, '_startSessionClock', { window: page, localStorage }).call(app);
    ready.forEach((cb) => cb());
    return { minutes: Math.round(page.SessionTimer.getElapsed() / 60000), running, page };
}

test('with no lesson open, a phone back from the AR view goes on with its own clock', () => {
    // Found 25 Dec 2026: in the demo the clock went from 44:30 back to 45:00 at every
    // return, and a second interval was left running. Fails without the change (0 minutes).
    const back = ownClock(10);
    assert.equal(back.minutes, 10);
    assert.equal(back.running.size, 1, 'one interval');
    back.page.SessionTimer.stop();
    assert.equal(back.running.size, 0, 'and stop() clears it');
});

test('a first start and a clock that has run out are as before', () => {
    const first = ownClock(null);
    assert.equal(first.minutes, 0);
    assert.equal(first.running.size, 1);
    const spent = ownClock(60);
    assert.equal(spent.minutes, 0, 'a new lesson, which the demo may always start');
    assert.equal(spent.page.asked, undefined);
});
