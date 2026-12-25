/**
 * A wrong device clock cannot force-submit a student or stretch the countdown.
 *
 * startShared stores the TEACHER's epoch (`this.startTime = liveStartTimeMs`, not Date.now()) and every tick measures it
 * against the STUDENT's clock:
 *
 *     const elapsed = Date.now() - this.startTime;
 *     if (elapsed >= this.config.autoSubmitAt && !this.warnings.expiredShown) { this.handleExpiration(); }
 *
 * startShared calls tick() immediately ("expires now if the shared window already elapsed"). On a phone whose clock is ahead
 * by more than the session length (common on cheap and kiosk Android) an unbounded tick would auto-submit the student and show
 * the "Session Complete" lock the moment they arrive. A device BEHIND the epoch would give a NEGATIVE elapsed, so the countdown
 * would show more than the full session length and every warning threshold would move with it.
 *
 * So elapsed is bounded: nobody is locked out of a lesson they just joined, and nobody is handed more than the full duration.
 * The countdown is not lockstep across devices. That needs a trusted clock the app does not have (a server-timestamp
 * round-trip per device, or a Cloud Function), which is a cost decision, and the module header does not claim it.
 *
 * A phone that was hours behind and gets the right time in the middle of the lesson goes on with the class: the correction it
 * no longer needs is measured anew, instead of reading as hours of lesson that send the report and close the lesson.
 * Fails against the tree without _noticeClockSet: 2 of the last 3 behavioural tests (the third is the bound).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TIMER = read('ar-app/js/session-timer.js');

// Code only — the fix quotes the old arithmetic in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const MIN = 60 * 1000;
const DURATION = 45 * MIN;
const TEACHER_EPOCH = 1_700_000_000_000;

/**
 * The real SessionTimer in a realm whose Date.now() is the DEVICE's own clock,
 * settable per case. Expirations are recorded rather than executed.
 */
function device({ skewMs = 0 } = {}) {
    let now = TEACHER_EPOCH + skewMs;
    const expirations = [];
    const displayed = [];

    const el = () => ({
        style: {}, classList: { add() {}, remove() {}, contains: () => false },
        set textContent(v) { displayed.push(v); },
        get textContent() { return displayed[displayed.length - 1] || ''; },
        appendChild() {}, remove() {}, setAttribute() {}, innerHTML: '',
        querySelector: () => null, querySelectorAll: () => [],
    });
    const store = new Map();
    const ctx = {
        Date: class extends Date { static now() { return now; } },
        Math, JSON, Number, String, Object, Array, isFinite,
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: {
            addEventListener() {}, getElementById: () => el(),
            querySelector: () => null, querySelectorAll: () => [],
            createElement: () => el(), body: el(),
        },
        setInterval: () => 0,
        clearInterval() {},
        setTimeout: () => 0,
        clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(TIMER, ctx);
    const T = ctx.SessionTimer || ctx.window.SessionTimer;
    assert.ok(T, 'SessionTimer must be exposed');
    T.handleExpiration = function () { expirations.push(now); this.warnings.expiredShown = true; };
    T.updateDisplay = function () {};
    T.checkWarnings = function () {};
    T.createTimerUI = function () {};
    T.timerElement = null;
    return {
        T,
        expirations,
        /** Advance the DEVICE's clock (the session's real elapsed time). */
        advance: (ms) => { now += ms; },
    };
}

// ---------------------------------------------------------------------------
// The bound.
// ---------------------------------------------------------------------------

test('the a-whole-session-fast phone is stopped ABOVE the timer now', () => {
    // the earlier fix was to read "elapsed >= the whole duration" as skew and re-base
    // to a fresh countdown. The other side of that coin: on a HEALTHY
    // device a session that genuinely ended looks exactly the same, so the
    // re-base handed anyone opening the app after the bell a fresh 45:00 whose
    // taps were logged against the finished lesson.
    //
    // The two cases are indistinguishable here, so the decision moved up to the
    // admission gate (app.js: a doc more than ON_CLOCK_TOLERANCE_MS past its
    // clock is not live, whatever its state says). Both callers of startShared
    // are now behind that gate, so a device a whole session fast never reaches the
    // timer for a live lesson — it gets the bilingual 'ended-stale' screen,
    // which names the device clock as the thing to check.
    const d = device({ skewMs: 60 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.clockSkewMs, 0, 'no re-base: the ambiguous branch corrects nothing');
    assert.equal(d.expirations.length, 1, 'it expires honestly instead');
});

test('the OLD arithmetic expired them immediately — demonstrated', () => {
    // tick(), in full, on a device 60 minutes ahead.
    const deviceNow = TEACHER_EPOCH + 60 * MIN;
    const elapsed = deviceNow - TEACHER_EPOCH;
    const autoSubmitAt = DURATION;
    assert.equal(elapsed >= autoSubmitAt, true, 'handleExpiration, on the immediate tick');
});

test('a session already over does not get a fresh full-length clock', () => {
    // Stated as arithmetic: 60 minutes past the start of a
    // 45-minute lesson must read as over — not as 45:00 remaining, which is
    // what re-basing produced and what made post-lesson activity look like
    // in-session research data.
    const d = device({ skewMs: 60 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.getRemaining(), 0, 'no time is handed out');
    assert.equal(d.expirations.length, 1);
});

test('a phone BEHIND the epoch no longer shows more than the session', () => {
    // The quieter half: elapsed went negative, so remaining exceeded the whole
    // duration and every warning threshold slid with it.
    const d = device({ skewMs: -30 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.getElapsed() >= 0, true, 'elapsed can never be negative');
    assert.ok(d.T.getRemaining() <= DURATION, 'nor remaining exceed the duration');
});

test('a negative elapsed really was possible — demonstrated', () => {
    const deviceNow = TEACHER_EPOCH - 30 * MIN;
    const elapsed = deviceNow - TEACHER_EPOCH;
    assert.equal(elapsed, -30 * MIN);
    assert.equal(DURATION - elapsed, 75 * MIN, 'a 75-minute countdown on a 45-minute session');
});

// ---------------------------------------------------------------------------
// What must NOT change.
// ---------------------------------------------------------------------------

test('a healthy device is untouched', () => {
    const d = device({ skewMs: 0 });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.clockSkewMs, 0);
    assert.equal(d.T.getElapsed(), 0);

    d.advance(20 * MIN);
    assert.equal(d.T.getElapsed(), 20 * MIN, 'the shared clock still drives it');
});

test('a student joining LATE still loses the time they missed', () => {
    // The behaviour the shared clock exists for. A modest offset is
    // indistinguishable from a late join, and a late joiner getting a fresh
    // 45 minutes would break the whole class ending together.
    const d = device({ skewMs: 20 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.clockSkewMs, 0, 'not treated as skew');
    assert.equal(Math.round(d.T.getRemaining() / MIN), 25);
});

test('a session that genuinely ran out still expires on the first tick', () => {
    // The old comment here claimed "the join gate refuses a session
    // that far past its end". It did not: that gate's grace was the same two
    // hours the live gate allowed, so the skew branch's trigger window and the
    // gate's admit window were the same window. That is why the ahead branch no
    // longer re-bases at all, and why the gate now checks the clock itself.
    const d = device({ skewMs: 44 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.deepEqual(d.expirations, [], 'a minute left is a minute left');
    d.advance(2 * MIN);
    d.T.tick();
    assert.equal(d.expirations.length, 1);
});

test('the correction is measured ONCE, so the countdown stays monotonic', () => {
    // Re-measuring every tick would let a device that drifts mid-session jump
    // backwards, which is worse than the drift. Behind-the-epoch device: the
    // branch that still corrects after the fix.
    const d = device({ skewMs: -30 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    const first = d.T.getElapsed();
    d.advance(5 * MIN);
    const second = d.T.getElapsed();
    d.advance(5 * MIN);
    const third = d.T.getElapsed();
    assert.ok(first < second && second < third, `${first} < ${second} < ${third}`);
    assert.equal(second - first, 5 * MIN);
});

test('a LOCAL timer carries no correction', () => {
    // start() anchors to the device's own clock, so there is nothing to
    // correct — and a shared session earlier in the same page life must not
    // leave a skew behind. Armed with a BEHIND-the-epoch device, which is the
    // branch that still corrects (elapsed < 0 is impossible for a started
    // session, so it really is skew; see the ahead branch above).
    const d = device({ skewMs: -30 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.notEqual(d.T.clockSkewMs, 0);
    d.T.stop();
    d.T.isRunning = false;
    d.T.start();
    assert.equal(d.T.clockSkewMs, 0);
    assert.equal(d.T.getElapsed(), 0);
});

test('re-arming the same shared clock is still a no-op', () => {
    // Pre-existing and load-bearing: a re-render or duplicate snapshot must
    // not restart the interval underneath a running clock — and must not
    // re-measure the skew either. Behind-the-epoch device, so a correction is
    // actually present to be preserved.
    const d = device({ skewMs: -30 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    const skew = d.T.clockSkewMs;
    d.advance(10 * MIN);
    d.T.startShared(TEACHER_EPOCH, DURATION);
    assert.equal(d.T.clockSkewMs, skew, 're-measuring here would rewind the clock');
    assert.equal(d.T.getElapsed(), 10 * MIN);
});

test('a restored local timer clears any correction', () => {
    const body = code(TIMER);
    const at = body.indexOf('loadSavedState() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /this\.clockSkewMs = 0;/);
});

// ---------------------------------------------------------------------------
// The clock is put right in the middle of the lesson.
// ---------------------------------------------------------------------------

/** `minutes` of lesson, one tick a second. */
const live = (d, minutes) => {
    for (let s = 0; s < minutes * 60; s++) { d.advance(1000); d.T.tick(); }
};

test('a phone hours behind that gets the right time goes on with the class', () => {
    for (const joinedAt of [0, 10]) {
        const d = device({ skewMs: (joinedAt - 180) * MIN });
        d.T.startShared(TEACHER_EPOCH, DURATION);
        live(d, 5);
        assert.equal(d.T.getElapsed(), 5 * MIN);
        d.advance(180 * MIN);      // the network, or the student in Settings
        live(d, 10);
        assert.equal(d.expirations.length, 0, 'the lesson is not over and the report is not sent');
        assert.equal(d.T.getElapsed(), (joinedAt + 15) * MIN, 'and it counts with the class from here on');
        live(d, 30 - joinedAt);
        assert.equal(d.expirations.length, 1, 'to the class\'s own end');
    }
});

test('a clock set by hand, half a minute short, counts as right', () => {
    const d = device({ skewMs: -180 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    live(d, 5);
    d.advance(180 * MIN - 30000);
    live(d, 1);
    assert.equal(d.expirations.length, 0);
    assert.equal(d.T.getElapsed(), 5.5 * MIN);
});

test('a phone behind that sleeps through the end is still at the end', () => {
    // Asleep for less than its error: nothing to measure anew.
    const d = device({ skewMs: -180 * MIN });
    d.T.startShared(TEACHER_EPOCH, DURATION);
    live(d, 5);
    d.advance(50 * MIN);
    d.T.tick();
    assert.equal(d.expirations.length, 1);
    // And one whose clock was put right while it slept through the end.
    const e = device({ skewMs: -180 * MIN });
    e.T.startShared(TEACHER_EPOCH, DURATION);
    live(e, 5);
    e.advance(230 * MIN);
    e.T.tick();
    assert.equal(e.expirations.length, 1);
});

// ---------------------------------------------------------------------------
// Source-level pins.
// ---------------------------------------------------------------------------

test('every elapsed reading goes through the corrected accessor', () => {
    // A second `Date.now() - this.startTime` would silently reopen the bug.
    const body = code(TIMER);
    const raw = (body.match(/Date\.now\(\) - this\.startTime/g) || []).length;
    assert.equal(raw, 1, 'only getElapsed may compute it: found ' + raw);
    assert.match(body, /getElapsed\(\) \{\s*\n\s*if \(!this\.startTime\) return 0;\s*\n\s*return Math\.max\(0, Date\.now\(\) - this\.startTime - \(this\.clockSkewMs \|\| 0\)\);/);
});

test('the detector is anchored on the session length, not a literal', () => {
    const body = code(TIMER);
    const at = body.indexOf('_detectClockSkew(liveStartTimeMs) {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /if \(raw < 0\)/);
    assert.match(fn, /if \(raw >= this\.config\.autoSubmitAt\)/);
    assert.match(fn, /if \(!isFinite\(raw\)\) return 0;/);
});

test('the header no longer promises lockstep it cannot deliver', () => {
    // The comment claimed "all devices count down in lockstep… no per-device
    // drift" with nothing enforcing it. A promise in a comment is how the
    // next person decides not to check.
    assert.ok(!/count down in lockstep/.test(TIMER));
    // Wrapped across a comment line, so the newline + ' * ' has to be allowed
    // for — a flat literal here fails on formatting rather than on substance.
    assert.match(TIMER, /It does NOT make the\s*\n?\s*\*?\s*countdown lockstep/);
    assert.match(TIMER, /needs a trusted clock the app does not have/);
});

test('the epoch really is the teacher\'s wall clock — the premise', () => {
    // If a server timestamp is ever introduced, the row is worth re-reading.
    const dash = read('ar-app/teacher-dashboard/dashboard.js');
    assert.match(dash, /const startMs = Date\.now\(\);/);
    assert.match(dash, /liveStartTimeMs: startMs,/);
    assert.ok(!/liveStartTimeMs: .*serverTimestamp/.test(dash));
});
