/**
 * The writing countdown runs the Integrated Output phase's five minutes.
 *
 * Manuscript: "Integrated Output (five minutes) has the team compose a written
 * response", and "the writing phase auto-saves and advances when its timer
 * expires". showWritingTask computed the limit as
 *
 *     task.timeLimit ? task.timeLimit * 60 * 1000 : 10 * 60 * 1000
 *
 * and no scenario sets writingTask.timeLimit, so every station wrote for ten
 * minutes: twice the phase the 4/11/5 station design gives it, and a full
 * station of 25 minutes instead of 20.
 *
 * The limit now comes from App._writingTimeLimitMs(scenario, location): the
 * `output` phase of the station's own `phases` when it has them, else the
 * scenario's, else WritingTaskTimer.defaultTimeLimit (already five minutes).
 * An explicit numeric writingTask.timeLimit still wins.
 *
 * The method is executed in node:vm against the real scenario catalogue, so
 * a change to the data (an output phase of another length) moves the timer
 * with it, and the pin below on showWritingTask keeps the call wired.
 *
 * Fails against the unmodified tree: 5 of 5.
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
const APP = read('ar-app/app.js');
const TIMER = read('ar-app/js/writing-task-timer.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A class method of App, signature to matching brace (quote/comment aware). */
function methodSource(name) {
    const sig = '\n    ' + name + '(';
    const start = APP.indexOf(sig);
    assert.notEqual(start, -1, `${name} must exist on App`);
    let i = APP.indexOf('{', start);
    let depth = 0, inStr = null;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = APP.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 1; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

/** The real method on a stub App, in a realm with (or without) the timer module. */
function limitFn({ withTimer = true } = {}) {
    const ctx = { console: { log() {}, warn() {} }, document: { addEventListener() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    if (withTimer) vm.runInContext(TIMER, ctx);
    vm.runInContext('var App = class { ' + methodSource('_writingTimeLimitMs') + ' }; var app = new App();', ctx);
    return (scenario, location) => ctx.app._writingTimeLimitMs(scenario, location);
}

function catalogue() {
    const ctx = { console: { log() {}, warn() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const out = [];
    for (const sector of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of (sector.scenarios || [])) {
            if (s && s.id && Array.isArray(s.locations)) out.push(s);
        }
    }
    return out;
}

const FIVE_MIN = 5 * 60 * 1000;

test('every station of every shipped scenario writes for its output phase, five minutes', () => {
    const limit = limitFn();
    const scenarios = catalogue();
    assert.ok(scenarios.length >= 12, 'the twelve curricular scenarios (plus training) load');
    let stations = 0;
    for (const s of scenarios) {
        const output = Array.isArray(s.phases) ? s.phases.find((p) => p.id === 'output') : null;
        for (const loc of s.locations) {
            if (!loc.writingTask) continue;
            stations++;
            const expected = output ? output.duration * 60 * 1000 : FIVE_MIN;
            assert.equal(limit(s, loc), expected, `${s.id} / ${loc.id || '?'}`);
            assert.equal(limit(s, loc), FIVE_MIN, `${s.id}: the manuscript's Integrated Output is five minutes`);
        }
    }
    assert.ok(stations >= 24, `two writing stations per curricular scenario (got ${stations})`);
});

test('the output phase drives the limit, so the data stays the one source', () => {
    const limit = limitFn();
    const scenario = { phases: [{ id: 'discovery', duration: 4 }, { id: 'sharing', duration: 11 }, { id: 'output', duration: 7 }] };
    assert.equal(limit(scenario, { writingTask: {} }), 7 * 60 * 1000, 'scenario-level output phase');
    const station = { writingTask: {}, phases: [{ id: 'output', duration: 3 }] };
    assert.equal(limit(scenario, station), 3 * 60 * 1000, 'a station-level output phase is more specific');
    assert.equal(limit({ phases: [{ phaseId: 'output', durationMinutes: 6 }] }, { writingTask: {} }), 6 * 60 * 1000,
        'the alternate field names PhaseTimer._normalisePhases accepts');
});

test('an explicit numeric writingTask.timeLimit (minutes) still wins', () => {
    const limit = limitFn();
    const scenario = { phases: [{ id: 'output', duration: 5 }] };
    assert.equal(limit(scenario, { writingTask: { timeLimit: 8 } }), 8 * 60 * 1000);
    // Decision points carry an {en, el} "timeLimit" prose label; one copied
    // onto a writing task must not turn into NaN ms.
    assert.equal(limit(scenario, { writingTask: { timeLimit: { en: 'within 15 minutes' } } }), FIVE_MIN);
});

test('no phase data falls back to five minutes, never ten', () => {
    const withTimer = limitFn();
    assert.equal(withTimer({ id: 'custom' }, { writingTask: {} }), FIVE_MIN, 'WritingTaskTimer.defaultTimeLimit');
    assert.equal(withTimer(null, null), FIVE_MIN);
    assert.equal(withTimer({ phases: [{ id: 'output', duration: 0 }] }, { writingTask: {} }), FIVE_MIN,
        'a zero-length output phase is no phase');
    const bare = limitFn({ withTimer: false });
    assert.equal(bare({}, { writingTask: {} }), FIVE_MIN, 'even with the timer module missing');
});

test('showWritingTask hands the timer the computed limit, not a flat ten minutes', () => {
    const show = code(methodSource('showWritingTask'));
    // Since 3 Dec 2026 (R8) through _reportTimeMs, which keeps the planned
    // limit as its floor (pinned below).
    assert.match(show, /const timeLimit = this\._reportTimeMs\(this\.currentScenario, location, blanks\);/);
    assert.match(show, /window\.WritingTaskTimer\.start\(\{\s*timeLimit: timeLimit,/);
    assert.doesNotMatch(show, /10 \* 60 \* 1000/, 'the ten-minute default is gone');
    assert.match(TIMER, /defaultTimeLimit: 5 \* 60 \* 1000/, 'the timer module default stays five minutes');
});

// ── The report time fits the form (re-test of 3 Dec 2026, R8) ───────────────
// "5 minutes for 13 blanks" (p1, p3, p4), and a report that runs out of time
// is sent as it stands. The planned limit above stays the floor; a form with
// more blanks than it allows 30 seconds each gets 30 seconds a blank, rounded
// up to the minute. An explicit writingTask.timeLimit stays exactly as set.

function reportTimeFn() {
    const ctx = { console: { log() {}, warn() {} }, document: { addEventListener() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(TIMER, ctx);
    vm.runInContext('var App = class { ' + methodSource('_writingTimeLimitMs') + '\n' + methodSource('_reportTimeMs') + ' }; var app = new App();', ctx);
    return (scenario, location, blanks) => ctx.app._reportTimeMs(scenario, location, blanks);
}

test('the report time fits the form: 30 seconds a blank, never under the planned phase', () => {
    const time = reportTimeFn();
    const scenario = { phases: [{ id: 'output', duration: 5 }] };
    const station = { writingTask: {} };
    assert.equal(time(scenario, station, 0), FIVE_MIN, 'a freeform report keeps the phase');
    assert.equal(time(scenario, station, 10), FIVE_MIN, '10 blanks fit five minutes');
    assert.equal(time(scenario, station, 11), 6 * 60 * 1000);
    assert.equal(time(scenario, station, 13), 7 * 60 * 1000, 'p3: 13 blanks get seven minutes');
    assert.equal(time({ phases: [{ id: 'output', duration: 9 }] }, station, 13), 9 * 60 * 1000, 'a longer planned phase stays');
    assert.equal(time(scenario, { writingTask: { timeLimit: 4 } }, 13), 4 * 60 * 1000, 'an explicit limit is the author\'s');
    assert.equal(time(scenario, { writingTask: { timeLimit: { en: 'within 15 minutes' } } }, 13), 7 * 60 * 1000,
        'a prose label is no limit');
    // Every shipped station: at least its planned five minutes, at most 30 s a blank.
    for (const s of catalogue()) {
        for (const loc of s.locations) {
            if (!loc.writingTask) continue;
            const high = loc.writingTask.scaffolding && loc.writingTask.scaffolding.high;
            const blanks = ((high && high.template) || '').match(/___+/g) || [];
            const ms = time(s, loc, blanks.length);
            assert.ok(ms >= FIVE_MIN && ms <= Math.max(FIVE_MIN, Math.ceil(blanks.length / 2) * 60 * 1000), `${s.id}: ${ms / 60000} min for ${blanks.length} blanks`);
        }
    }
});
