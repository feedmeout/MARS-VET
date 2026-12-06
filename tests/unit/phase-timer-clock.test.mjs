/**
 * Coverage, not a bug fix. Nothing here was broken — every assertion passed
 * on first run against the code as it stood.
 *
 * phase-timer.js had no test, and it is a MEASUREMENT instrument, not just
 * UI: it emits `phase_enter` and `location_phase_summary` to the learning
 * analytics, carrying plannedSec and actualSec per phase. Those are the
 * time-on-task numbers an analysis rests on, so an error here would not crash
 * anything — it would produce plausible, wrong durations, which is the worst
 * failure mode a research instrument has.
 *
 * Three properties matter and none is visible from reading:
 *
 *   PAUSE REALLY STOPS THE CLOCK. The in-progress pause has to be subtracted
 *   too, not only completed ones — otherwise a consent modal or a phone lock
 *   would silently inflate every subsequent phase and could trip a transition
 *   while the student is not even looking.
 *
 *   TIME NEVER RUNS BACKWARDS. Elapsed is computed from wall-clock, so an NTP
 *   correction or a student changing the device clock mid-session can move it
 *   backwards. A negative elapsed would put the timer in phase -1.
 *
 *   TRANSITIONS COME FROM WALL-CLOCK, NOT TICK COUNTING. The tick is every 5s
 *   but boundaries are exact, so a throttled background tab (phones throttle
 *   aggressively) must not drift the phase schedule.
 *
 * The clock is injected by shadowing `Date` in the module's function scope,
 * so the cases run instantly instead of waiting out real minutes.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'phase-timer.js'), 'utf8');

/** Load PhaseTimer with a clock we drive by hand. */
function load() {
    let nowMs = 1_000_000_000_000;
    const FakeDate = { now: () => nowMs };
    const events = [];
    const win = {
        dispatchEvent: (e) => events.push(e),
        CustomEvent: class { constructor(name, init) { this.type = name; this.detail = init && init.detail; } },
    };
    const timers = [];
    const ctx = {
        window: win,
        Date: FakeDate,
        setInterval: (fn) => { timers.push(fn); return timers.length; },
        clearInterval: (h) => { if (h) timers[h - 1] = null; },
        console: { log() {}, warn() {}, error() {} },
    };
    new Function(...Object.keys(ctx), SRC)(...Object.values(ctx));
    return {
        T: win.PhaseTimer,
        events,
        advance: (sec) => { nowMs += sec * 1000; },
        rewind: (sec) => { nowMs -= sec * 1000; },
        tick: () => timers.forEach((fn) => fn && fn()),
        liveTimers: () => timers.filter(Boolean).length,
    };
}

const PHASES = [
    { id: 'observe', durationMinutes: 2 },
    { id: 'decide', durationMinutes: 3 },
];

test('PhaseTimer loads and exposes its API', () => {
    const { T } = load();
    assert.ok(T, 'window.PhaseTimer must exist');
    for (const fn of ['startLocation', 'endLocation', 'pause', 'resume', 'getCurrentPhase']) {
        assert.equal(typeof T[fn], 'function', `${fn} must be callable`);
    }
});

test('a pause really stops the clock, including while still paused', () => {
    // The property most likely to be got wrong, and the one that silently
    // inflates every later phase if it is.
    const { T, advance } = load();
    T.startLocation('hvac', 0, PHASES);
    advance(30);
    T.pause();
    const atPause = T.getCurrentPhase().elapsedSec;
    advance(600);                                  // ten minutes paused
    assert.equal(T.getCurrentPhase().elapsedSec, atPause,
        'elapsed must not advance DURING a pause, not merely be corrected after resume');
    T.resume();
    advance(10);
    assert.equal(T.getCurrentPhase().elapsedSec, atPause + 10,
        'after resume the clock continues from where it stopped');
});

test('a paused timer does not cross a phase boundary', () => {
    // The consequence of the above: a student on a consent modal must not
    // have the app advance the lesson underneath them.
    const { T, advance, tick } = load();
    T.startLocation('hvac', 0, PHASES);
    T.pause();
    advance(10_000);
    tick();
    assert.equal(T.getCurrentPhase().index, 0, 'still in the first phase while paused');
});

test('the clock moving backwards cannot produce a negative elapsed', () => {
    // NTP correction, or a student changing the device clock. Negative
    // elapsed would resolve to a phase index of -1.
    const { T, advance, rewind } = load();
    T.startLocation('hvac', 0, PHASES);
    advance(60);
    rewind(3600);                                   // clock jumps an hour back
    const cur = T.getCurrentPhase();
    assert.ok(cur.elapsedSec >= 0, `elapsed must clamp at 0, got ${cur.elapsedSec}`);
    assert.ok(cur.index >= 0, `phase index must stay valid, got ${cur.index}`);
});

test('phase transitions follow wall-clock, not the number of ticks', () => {
    // Phones throttle timers in background tabs. One tick after a long gap
    // must land in the right phase, not one phase per tick.
    const { T, advance, tick } = load();
    T.startLocation('hvac', 0, PHASES);
    assert.equal(T.getCurrentPhase().phaseId, 'observe');
    advance(150);                                   // 2.5 min — into phase 2
    tick();                                         // a SINGLE tick
    assert.equal(T.getCurrentPhase().phaseId, 'decide',
        'one tick after a long gap must land in the correct phase');
});

test('the phase log closes each entry with a real duration', () => {
    // plannedSec vs actualSec is the research payload; an entry left open
    // exports as null and quietly drops that phase from any analysis.
    const { T, advance } = load();
    T.startLocation('hvac', 0, PHASES);
    advance(200);
    T.endLocation();
    const log = T.getPhaseLog();
    assert.ok(log.length >= 1, 'at least the first phase must be logged');
    for (const e of log) {
        assert.equal(typeof e.plannedSec, 'number', `${e.phaseId} must record what was planned`);
        assert.equal(typeof e.actualSec, 'number', `${e.phaseId} must record what actually happened`);
        assert.ok(e.actualSec >= 0, `${e.phaseId} actualSec must not be negative`);
    }
});

test('ending a location stops its ticker', () => {
    // One live interval per location would otherwise accumulate across a
    // lesson. Harmless per tick, but it is the kind of thing that is only
    // ever noticed as "the app got slow".
    const { T, liveTimers } = load();
    T.startLocation('hvac', 0, PHASES);
    assert.equal(liveTimers(), 1);
    T.endLocation();
    assert.equal(liveTimers(), 0, 'endLocation must clearInterval its ticker');
});

test('starting a second location does not leave the first running', () => {
    const { T, liveTimers } = load();
    T.startLocation('hvac', 0, PHASES);
    T.startLocation('hvac', 1, PHASES);
    assert.equal(liveTimers(), 1, 'startLocation must end any previous location first');
});

test('a location with no usable phases is refused rather than half-started', () => {
    const { T } = load();
    assert.equal(T.startLocation('hvac', 0, []), false);
    assert.equal(T.startLocation('hvac', 0, null), false);
});
