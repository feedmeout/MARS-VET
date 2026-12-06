/**
 * The station lifecycle must fire on ARRIVAL, and exactly once.
 *
 * renderCurrentLocation() does two unrelated jobs: it repaints the station's
 * copy, and it closes one station's records while opening the next one's. Two
 * defects came out of conflating them.
 *
 *   1.  showCompletion() flushed the last station's location_duration but
 *          never called PhaseTimer.endLocation(), because endLocation only
 *          ran when the student moved to the NEXT location. Every scenario in
 *          the catalogue has exactly two stations, so the final one — the one
 *          where the writing happens — never emitted its phase_complete or its
 *          location_phase_summary. Half the phase data, always the same half.
 *
 *   2.  Tapping EN/EL called renderCurrentLocation, which re-ran the whole
 *          lifecycle: it flushed a duration, closed the phase, logged a second
 *          location_visit and started a fresh phase clock. One station arrived
 *          in the export as fragments — research-analytics-export takes the
 *          FIRST location_duration, and elsewhere the duration array is used
 *          as the station COUNT, so locations_visited inflated while
 *          avg_dwell_time deflated. Those are 2x2 analysis variables, and the
 *          error lands only on bilingual students who use the toggle, which is
 *          the population the app exists to serve.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const APP = readFileSync(resolve(root, 'ar-app/app.js'), 'utf8');

/** Strip comments — LINE first, then block, or a `// … /*.js …` line eats the file. */
const code = (s) => s.replace(/^\s*\/\/[^\n]*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

function methodBody(name) {
    // `async` methods too — showCompletion is one, and missing it made the
    // helper return -1 rather than fail loudly.
    let at = APP.indexOf('\n    ' + name + '(');
    if (at === -1) at = APP.indexOf('\n    async ' + name + '(');
    assert.notEqual(at, -1, name + ' must exist');
    const open = APP.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < APP.length; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}') { depth--; if (depth === 0) return APP.slice(at, i + 1); }
    }
    throw new Error('unbalanced ' + name);
}

// ---------------------------------------------------------------------------
// The last station's phase is closed
// ---------------------------------------------------------------------------

test('showCompletion closes the phase, not just the duration', () => {
    // The inline block moved into App._endPhaseLog(), because the clock
    // running out and the teacher pressing Lock/End are two more ways a lesson
    // ends and neither went anywhere near the phase log. What the fix established
    // is unchanged: the final station of every scenario must emit its summary,
    // and the duration flush still goes first.
    const body = methodBody('showCompletion');
    const dur = body.indexOf('trackLocationDuration');
    const phase = body.indexOf("_endPhaseLog('scenario complete')");
    assert.notEqual(dur, -1, 'the duration flush must still be here');
    assert.notEqual(phase, -1,
        'without this the final station of every scenario emits no phase summary');
    assert.ok(dur < phase, 'close the duration first, then the phase — same order as an arrival');
});

test('it cannot throw a finishing student out of their completion screen', () => {
    // The guards moved with the code, so they are asserted where they now live.
    const body = methodBody('_endPhaseLog');
    assert.match(body, /typeof window\.PhaseTimer\.isActive !== 'function'/,
        'guard the shape as well as the object');
    assert.match(body, /try \{/, 'analytics must never break the completion arc');
    assert.match(body, /catch \(e\)/);
});

// ---------------------------------------------------------------------------
// A language tap is a repaint, not an arrival
// ---------------------------------------------------------------------------

test('setLanguage marks the re-render as a translation pass', () => {
    const body = methodBody('setLanguage');
    assert.match(body, /this\._retranslating = true;/);
    assert.match(body, /finally \{[\s\S]{0,80}this\._retranslating = false;/,
        'restored in a finally — a throw mid-render must not wedge the flag on');
    const set = body.indexOf('_retranslating = true');
    const render = body.indexOf('this.renderCurrentLocation()');
    assert.ok(set < render, 'set before the render it is describing');
});

test('all four lifecycle side effects are gated on it', () => {
    const body = code(methodBody('renderCurrentLocation'));
    for (const [what, re] of [
        ['the duration flush', /if \(!this\._retranslating\) \{[\s\S]*?trackLocationDuration/],
        ['the phase close', /if \(!this\._retranslating\) \{[\s\S]*?PhaseTimer\.endLocation\(\)/],
        ['the visit log', /if \(window\.LA && !this\._retranslating\)[\s\S]{0,120}trackLocationVisit/],
        ['the phase start', /if \(window\.PhaseTimer && !this\._retranslating &&[\s\S]{0,160}startLocation/],
    ]) {
        assert.match(body, re, `${what} must not fire on a repaint`);
    }
});

test('the clock itself is not re-based by a repaint', () => {
    // The clock is opened INSIDE the gated block. If a toggle re-based it, the
    // next real flush would measure only the time since the tap.
    //
    // The two inline assignments moved into _openStationClock, which
    // persists the arrival so the AR round trip stops truncating the station.
    // Same requirement, one call: it must still sit inside the gate.
    const body = code(methodBody('renderCurrentLocation'));
    const gate = body.indexOf('if (!this._retranslating) {');
    const stamp = body.indexOf('this._openStationClock();');
    assert.ok(gate !== -1 && stamp > gate, 'the clock is opened inside the gate');
    assert.ok(!/this\.locationStartTime = Date\.now\(\);/.test(body),
        'no second, un-persisted re-stamp may creep back into the render');
});

test('the repaint itself is NOT gated — the copy must still change', () => {
    // The whole point of the toggle. If the render were skipped the student
    // would tap EL and see English.
    const body = code(methodBody('renderCurrentLocation'));
    // Everything that PAINTS must sit after the gated block and outside it.
    const gateEnd = body.indexOf('this._openStationClock();');
    const rest = body.slice(gateEnd);
    for (const paint of ['location-badge', '_renderTrainingGuide', '_armTeamShareSync']) {
        assert.ok(rest.includes(paint), `${paint} must run on a repaint too`);
    }
    // And the gate must be exactly ONE block, not sprinkled through the render.
    assert.equal((body.match(/if \(!this\._retranslating\) \{/g) || []).length, 1,
        'one lifecycle block, not a scattering of flag checks');
});

test('the EN/EL tab restore still works — the R-earlier fix survives', () => {
    // Regression pin: guarding the lifecycle must not disturb the briefing tab
    // restore that sits around the same call.
    const body = methodBody('setLanguage');
    assert.match(body, /currentTab\(\)/);
    assert.match(body, /restoreTab\(keepTab\)/);
    const render = body.indexOf('this.renderCurrentLocation()');
    const restore = body.indexOf('restoreTab(keepTab)');
    assert.ok(render < restore, 'restore after the render, as before');
});
