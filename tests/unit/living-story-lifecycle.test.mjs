/**
 * The Living Story engine's 30-second clock stops when the session ends, and
 * its intervention has a cooldown.
 *
 * The interval is created in startSession; endSession clears it and sets
 * `_active` false. The student app is a single-page shell that survives the
 * completion screen, so without that a team that FINISHED the scenario would keep
 * being nudged, and because timeOnTask decays with idleness their health would
 * slide until it crossed the intervention threshold.
 *
 * The intervention branch has a cooldown like the nudge branch above it.
 * dialogue-system.js force-shows concerned NPC dialogue on that event
 * "regardless of user action", so without one a team below 20 would be
 * interrupted every 30 seconds, indefinitely. Only the AR_ASYMMETRIC arm receives
 * interventions, so that would also be a condition-correlated interruption rate,
 * and `_interventionHistory` would grow by two entries a minute.
 *
 * The two compound: a finished student, idle on the completion summary, health
 * decaying past 20, would be force-shown an NPC dialogue every half minute
 * forever.
 *
 * The cases run the real engine in a VM with a clock the test controls, so "five
 * minutes passed" is a decision instead of a wait.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, loadMethod } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/js/living-story.js');
const APP = appSource();

/**
 * The engine, with a clock and an interval registry the test owns. Real
 * constraint enforced: setInterval hands back a handle that only
 * clearInterval can retire, so "the timer is still running" is observable
 * rather than assumed.
 */
function loadEngine({ renders = true } = {}) {
    let now = 1_700_000_000_000;
    const intervals = new Map();
    let nextId = 1;
    const events = [];

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
        clearInterval: (id) => { intervals.delete(id); },
        setTimeout: () => 0,
        clearTimeout: () => {},
        Date: Object.assign(function () { return new Date(now); }, { now: () => now }),
        Math, JSON, Array, Object, String, Number, Set, Map, Promise, isFinite,
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        document: {
            addEventListener() {},
            // The engine now records a nudge or an intervention only
            // when a renderer acknowledges the dispatch, because each student
            // page loads the renderer for one of the two events and not the
            // other. `renders` stands in for "the page loads the module for
            // the event": true is the surface that shows it, which is what
            // every cooldown/history test below is about. The no-renderer
            // half is pinned in coaching-logged-as-delivered.test.mjs.
            dispatchEvent: (e) => {
                if (renders && e.detail
                    && (e.type === 'living-story-nudge' || e.type === 'living-story-intervention')) {
                    e.detail.delivered = true;
                }
                events.push({ type: e.type, detail: e.detail });
                return true;
            },
        },
        // The fix subscribes on BOTH targets: decision-made and
        // dialogue-option-selected are dispatched on window, the rashomon-*
        // events on document, and neither reaches the other's listeners.
        addEventListener() {},
        dispatchEvent: (e) => { events.push({ type: e.type, detail: e.detail }); return true; },
        module: undefined,
        // startSession() bails unless isEnabled(), which asks ConditionSystem.
        // Without the stub every session silently failed to start and the
        // interval assertions were testing an engine that never ran.
        ConditionSystem: { isAsymmetric: () => true },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);

    return {
        LS: ctx.window.LivingStory,
        events,
        intervals,
        advance: (ms) => { now += ms; },
        /** Run every registered interval callback once — one 30s tick. */
        tick(times = 1) {
            for (let i = 0; i < times; i++) {
                this.advance(30_000);
                [...intervals.values()].forEach((t) => t.fn());
            }
        },
        interventions: () => events.filter((e) => e.type === 'living-story-intervention'),
        nudges: () => events.filter((e) => e.type === 'living-story-nudge'),
    };
}

/**
 * Drive health below the intervention threshold the way a real session does.
 *
 * Poking `_healthBreakdown` does nothing: calculateHealth() recomputes both
 * signals from scratch every call (perspectives shared, and idle time since
 * `_lastActivityTimestamp`). So the only honest way down is to share nothing
 * and go idle — which is also precisely the state the fix describes: a team parked
 * on the completion screen with the clock still running.
 */
function starve(h) {
    h.advance(10 * 60 * 1000);      // idle past the 2-minute threshold
    const health = h.LS.calculateHealth().overall;
    assert.ok(health < 20,
        `setup: health must be below the intervention threshold, got ${health}`);
}

// ── The session that never ended ───────────────────────────────────────

test('endSession stops the clock', () => {
    // endSession is the way to stop the clock.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    assert.equal(h.intervals.size, 1, 'a session arms the 30s tick');

    h.LS.endSession();
    assert.equal(h.intervals.size, 0, 'and ending it must retire the timer');
    assert.equal(h.LS.isActive(), false);
});

test('a finished session stops producing nudges and interventions', () => {
    // What the leak actually cost: the completion screen kept being talked at.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    h.tick(1);
    const during = h.nudges().length + h.interventions().length;
    assert.ok(during > 0, 'setup: a live struggling session must produce something');

    h.LS.endSession();
    h.tick(20);   // ten minutes on the completion screen
    assert.equal(h.nudges().length + h.interventions().length, during,
        'nothing may fire after the scenario is over');
});

test('the OLD behaviour really did keep ticking — the finding', () => {
    // Demonstrated against the real engine rather than asserted: without
    // endSession the only way to stop the clock was to start another session.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    // No endSession call.
    h.tick(20);
    assert.equal(h.intervals.size, 1, 'the timer is still armed ten minutes on');
    assert.ok(h.interventions().length > 0,
        'and it is still interrupting a team that has stopped playing');
});

test('endSession is idempotent', () => {
    // showCompletion can be re-entered (returning to a finished scenario).
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    h.LS.endSession();
    h.LS.endSession();
    h.LS.endSession();
    assert.equal(h.intervals.size, 0);
    assert.equal(h.LS.isActive(), false);
});

test('a new session after an ended one still works', () => {
    // The engine must not be left permanently dead — students do more than
    // one scenario.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    h.LS.endSession();

    h.LS.startSession('tourism-01');
    assert.equal(h.LS.isActive(), true);
    assert.equal(h.intervals.size, 1, 'exactly one timer, not zero and not two');
});

test('starting twice never stacks two timers', () => {
    // Pre-existing behaviour (startSession clears first), pinned because
    // endSession now touches the same handle.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    h.LS.startSession('hvac-refrigeration-02');
    assert.equal(h.intervals.size, 1);
});

test('the app ends the session when the scenario completes', () => {
    // The call site. Without it the method is dead code.
    const at = APP.indexOf('async showCompletion()');
    assert.notEqual(at, -1, 'showCompletion must still exist');
    // A wide window: showCompletion also closes the PhaseTimer, and a narrow
    // fixed byte window would push the endSession call out of range.
    const body = APP.slice(at, at + 3800);
    assert.match(body, /window\.LivingStory\.endSession\(\)/,
        'showCompletion must stop the Living Story clock');
    // Guarded, because nothing may block the completion screen.
    assert.match(body, /typeof window\.LivingStory\.endSession === 'function'/);
});

// The teacher can end or pause an unfinished story without a completion screen.
for (const why of ['session locked', 'session expired', 'new lesson', 'team changed']) {
    test(why + ' stops health ticks even when no phase timer is running', () => {
        const h = loadEngine();
        h.LS.init();
        h.LS.startSession('hvac-refrigeration-01');
        h.tick();
        const scope = { window: { LivingStory: h.LS }, console: { warn() {} } };
        const app = {
            teamId: 'A', _clearLiveSessionEnded() {}, _endHandedIn() {},
            _endPhaseLog: loadMethod(APP, '_endPhaseLog', scope),
            _onTeamMembershipLost: loadMethod(APP, '_onTeamMembershipLost', scope)
        };
        if (why === 'team changed') app._onTeamMembershipLost('removed-from-team');
        else app._endPhaseLog(why);
        const count = h.events.length;
        h.tick(10);
        assert.equal(h.events.length, count);
        assert.equal(h.intervals.size, 0);
        assert.equal(h.LS.isActive(), false, 'the next story can start its own clock');
    });
}

test('a pause keeps the score, and is not idle time', () => {
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    h.LS.noteActivity();
    h.tick(1);
    const before = h.LS.exportData();
    const pause = loadMethod(APP, '_endPhaseLog', { window: { LivingStory: h.LS }, console: { warn() {} } });
    pause('session locked', true);
    assert.equal(h.LS.isActive(), false);
    h.tick(20);   // ten minutes locked
    assert.equal(h.LS.exportData().healthHistory.length, before.healthHistory.length);

    h.LS.startSession('hvac-refrigeration-01');
    assert.equal(h.intervals.size, 1);
    const after = h.LS.exportData();
    assert.equal(after.currentHealth, before.currentHealth);
    assert.equal(after.sessionStartTime, before.sessionStartTime);
    assert.equal(after.healthHistory.length, before.healthHistory.length);
    assert.equal(h.LS.calculateHealth().breakdown.timeOnTask, before.healthBreakdown.timeOnTask);
});

test('a lesson that ends while paused does not hand its score to the next one', () => {
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    h.tick(1);
    h.LS.pauseSession();
    h.LS.endSession();
    h.LS.startSession('hvac-refrigeration-01');
    assert.equal(h.LS.exportData().healthHistory.length, 0);
    h.LS.pauseSession();
    h.LS.startSession('tourism-01');
    assert.equal(h.LS.exportData().scenarioId, 'tourism-01');
    assert.equal(h.LS.exportData().currentHealth, 50);
});

// ── The interruption with no cooldown ──────────────────────────────────

test('a struggling team is no longer interrupted every 30 seconds', () => {
    // dialogue-system.js force-shows NPC dialogue on the
    // intervention event "regardless of user action".
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    h.tick(10);   // five minutes of ticks
    assert.equal(h.interventions().length, 1,
        `ten ticks below the threshold produced ${h.interventions().length} interruptions`);
});

test('after the cooldown a still-struggling team is reached again', () => {
    // The guard must suppress repeats, not silence the feature — a team that
    // is still in trouble ten minutes later does need reaching.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    h.tick(1);
    assert.equal(h.interventions().length, 1);
    h.tick(11);   // past the five-minute cooldown
    assert.equal(h.interventions().length, 2, 'exactly one more, not eleven');
});

test('the history stops growing twice a minute', () => {
    // _interventionHistory is exported in the research data. Uncapped it grew
    // by 120 entries an hour, each carrying a breakdown object.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    h.tick(10);
    assert.equal(h.LS.exportData().interventionHistory.length, 1,
        'history records interventions DELIVERED, not threshold crossings');
});

test('health below 20 is still recorded every tick', () => {
    // What the suppression must NOT cost. Suppressing the intervention is
    // fine precisely because the underlying signal is captured regardless.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);

    h.tick(10);
    const history = h.LS.exportData().healthHistory;
    assert.equal(history.length, 10, 'every tick still records health');
    assert.ok(history.every((e) => e.overall < 20), 'and the low readings are all there');
});

test('a new session clears the cooldown', () => {
    // Otherwise the first genuinely-struggling moment of scenario two would be
    // swallowed by scenario one's timestamp.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);
    h.tick(1);
    assert.equal(h.interventions().length, 1);

    h.LS.startSession('tourism-01');
    starve(h);
    h.tick(1);
    assert.equal(h.interventions().length, 2, 'the new session must be able to intervene at once');
});

test('the nudge cooldown is untouched', () => {
    // The sibling that already had the cooldown right, and the pattern the fix
    // follows. It must keep working.
    assert.match(SRC, /const NUDGE_COOLDOWN_MS = 3 \* 60 \* 1000;/);
    assert.match(SRC, /const isRepeat = last && last\.text === nudge\.text/,
        'nudges dedupe on repeated TEXT — interventions have no text, so they key on time');
});

test('the intervention cooldown is longer than the nudge cooldown', () => {
    // An intervention interrupts; a nudge suggests. The more disruptive of the
    // two must not fire more often.
    const nudge = SRC.match(/const NUDGE_COOLDOWN_MS = (\d+) \* 60 \* 1000;/);
    const intervention = SRC.match(/const INTERVENTION_COOLDOWN_MS = (\d+) \* 60 \* 1000;/);
    assert.ok(nudge && intervention, 'both cooldowns must be declared');
    assert.ok(Number(intervention[1]) >= Number(nudge[1]),
        `intervention cooldown (${intervention[1]}m) must be >= nudge cooldown (${nudge[1]}m)`);
});

// ── Where the two meet ─────────────────────────────────────────────

test('a finished, idle team is not talked at forever', () => {
    // The compound failure, which neither fix alone resolves: the clock that
    // never stopped, driving the interruption that never rested.
    const h = loadEngine();
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    starve(h);
    h.tick(2);
    const atCompletion = h.interventions().length;

    h.LS.endSession();
    h.tick(120);   // an hour parked on the completion screen
    assert.equal(h.interventions().length, atCompletion,
        'the completion summary must not be interrupted at all');
});

// ── The team bar at a new station ──────────────────────────────────────

/** The engine and the page's bar on one document: what the bar says after each step. */
function barAt() {
    let now = 1_700_000_000_000, shares = 0, bar = null;
    const heard = {}, ticks = [];
    const document = {
        addEventListener: (type, fn) => (heard[type] = heard[type] || []).push(fn),
        dispatchEvent: (e) => { (heard[e.type] || []).forEach((fn) => fn(e)); return true; },
        createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, appendChild() {}, replaceWith(next) { bar = next; }, remove() { bar = null; } }),
        getElementById: (id) => (id === 'living-story-health-indicator' ? bar : id === 'role-actions' ? { insertAdjacentElement: (_where, node) => { bar = node; } } : null),
        querySelector: () => null, querySelectorAll: () => [], head: { appendChild() {} }, body: { appendChild() {} },
    };
    const ctx = vm.createContext({
        console: { log() {}, warn() {}, error() {}, debug() {} }, document, setTimeout: () => 0, clearTimeout() {}, clearInterval() {},
        setInterval: (fn) => ticks.push(fn), Date: Object.assign(function () { return new Date(now); }, { now: () => now }),
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        addEventListener() {}, app: { currentLanguage: 'en' }, ConditionSystem: { isAsymmetric: () => true, shouldShowTimelineAssembly: () => false },
        RashomonNarrative: { getStoryCompleteness: () => ({ percentage: shares * 25, isComplete: shares === 4 }) },
    });
    ctx.window = ctx;
    [SRC, read('ar-app/js/collaboration-ui.js')].forEach((source) => vm.runInContext(source, ctx));
    ctx.window.CollabUI.showNudge = () => false;    // the bar alone
    ctx.window.CollabUI._bindRashomonEventListeners();
    ctx.window.LivingStory.init();
    ctx.window.LivingStory.startSession('hvac-refrigeration-01');
    const send = (type) => document.dispatchEvent({ type, detail: {} });
    return {
        says: () => (bar ? bar.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().replace(/%.*$/, '%') : 'no bar'),
        share() { shares++; send('perspective-shared'); },
        wait(seconds) { for (let i = 0; i < seconds; i += 30) { now += 30_000; ticks.forEach((fn) => fn()); } },
        station() { shares = 0; send('rashomon-location-changed'); },
    };
}

// Found 25 Dec 2026, at the second station of a story: the bar still said "Excellent
// Collaboration ↑ 100%" beside "0 of 4 told", and "Needs Improvement ↓ 25%" as soon as the
// first student had shared. Both tests fail without the change.
test('a new station starts the team bar again', () => {
    const team = barAt();
    [1, 2, 3, 4].forEach(() => team.share());
    assert.equal(team.says(), '● Excellent Collaboration ↑ 100%');
    team.station();
    assert.equal(team.says(), 'no bar', 'the last station\'s figure does not stand at the new one');
    team.share();
    team.share();
    assert.equal(team.says(), '● Good Collaboration ↑ 65%', 'and the sharing there raises it');
});

test('a share after a long read raises the team bar', () => {
    const team = barAt();
    team.wait(180);
    assert.equal(team.says(), '● Needs Improvement ↓ 25%');
    team.share();
    assert.equal(team.says(), '● Needs Improvement ↑ 48%', 'the share ends the idle time at once');
});
