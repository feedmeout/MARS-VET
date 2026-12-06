/**
 * The integration event fired on two paths out of eight.
 *
 * _validateInfoIntegrationInner has SIX early returns plus the two paths that
 * complete a full validation. Only the two complete paths called
 * logResearchEvent, so the six guarded exits emitted nothing at all.
 *
 * leaderboard-system.js AVERAGES those events. A location submitted empty
 * therefore contributed NOTHING to the mean instead of the 0 it earned, which
 * systematically over-states any team that skipped or auto-submitted a
 * location. hub.html keys the teacher's suggested grade off the same events,
 * so those locations simply had no suggestion.
 *
 * The fix corrected the STORED score with a wrapper for exactly the same reason —
 * "one writer cannot miss a branch" — and left the EVENT behind. The change puts the
 * event in the same wrapper.
 *
 * THE `unvalidated` DISTINCTION ALREADY EXISTED in the returned objects and is
 * carried through rather than invented:
 *   • score 0, no flag — no submission, empty template, unfilled blanks, too
 *     short. CHECKED, and it earned a zero. Counts in the mean.
 *   • unvalidated: true — capped at 0.5, genuinely unverifiable. NOT a 50%
 *     grade. Excluded from the mean.
 *
 * WHAT THE FIX CHANGES ABOUT THE DATA, stated plainly: the four genuine-zero
 * exits now contribute 0 where they previously contributed nothing, so the
 * integration mean DROPS for teams that submitted empty or too-short work.
 * That is a correction, not a regression — but it is a pre/post seam in the
 * research record and is recorded here as one.
 *
 * A COUNTER, not a flag on the result: the two inner emits carry different
 * payloads and build their return objects separately, so there is no single
 * object to mark. Comparing the count across the call needs nothing from
 * either of them.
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
const CF = readFileSync(resolve(repo, 'ar-app', 'js', 'answer-match.js'), 'utf8') + '\n' +
           readFileSync(resolve(repo, 'ar-app', 'js', 'cases-framework.js'), 'utf8');
const LB = readFileSync(resolve(repo, 'ar-app', 'js', 'leaderboard-system.js'), 'utf8');
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = src.indexOf('{', at);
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/**
 * Run the REAL wrapper against a stubbed inner, capturing what it emits.
 * The inner is stubbed because its six exits depend on scenario content; the
 * wrapper is the thing the recorded decision changed.
 */
function runWrapper(innerResult, { innerEmits = 0 } = {}) {
    const wrapper = member(CF, 'validateInfoIntegration(locationIndex, writtenResponse, responseStats)');
    const emitted = [];
    const C = new Function('emitted', 'return class F {\n' +
        '  constructor() { this.infoSharing = {}; this._integrationEmits = 0; this._stubEmits = 0; this._innerResult = null; }\n' +
        '  logResearchEvent(t, d) { emitted.push({ type: t, data: d }); }\n' +
        '  _validateInfoIntegrationInner() {\n' +
        '    for (let i = 0; i < this._stubEmits; i++) {\n' +
        "      this.logResearchEvent('info_integration_validation', { stub: true });\n" +
        '      this._integrationEmits = (this._integrationEmits || 0) + 1;\n' +
        '    }\n' +
        '    return this._innerResult;\n' +
        '  }\n' +
        wrapper + '\n}')(emitted);
    const f = new C();
    f._innerResult = innerResult;
    f._stubEmits = innerEmits;
    const result = f.validateInfoIntegration(2, 'text', {});
    return { emitted, result, self: f };
}

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('a guarded exit now emits an event', () => {
    // The bug. Six exits returned without ever calling logResearchEvent.
    const { emitted } = runWrapper({ score: 0, missingElements: [] }, { innerEmits: 0 });
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].type, 'info_integration_validation');
    assert.equal(emitted[0].data.score, 0);
    assert.equal(emitted[0].data.locationIndex, 2);
});

test('a path that already emitted is NOT double-counted', () => {
    // The mean is over events; a duplicate would weight one location twice.
    const { emitted } = runWrapper({ score: 0.8, missingElements: [] }, { innerEmits: 1 });
    assert.equal(emitted.length, 1, 'the wrapper must not add a second event');
    assert.equal(emitted[0].data.stub, true, 'the inner event is the one kept');
});

test('the unvalidated flag is carried, not invented', () => {
    const a = runWrapper({ score: 0.5, unvalidated: true, missingElements: [] });
    assert.equal(a.emitted[0].data.unvalidated, true);
    const b = runWrapper({ score: 0, missingElements: [] });
    assert.equal(b.emitted[0].data.unvalidated, false,
        'a genuine zero must not be marked unverifiable');
});

test('a non-finite score emits 0 rather than NaN', () => {
    // A NaN in the payload would poison the mean for the whole team.
    for (const bad of [NaN, Infinity, undefined, null, 'x']) {
        const { emitted } = runWrapper({ score: bad, missingElements: [] });
        assert.equal(emitted[0].data.score, 0, String(bad));
    }
});

test('a null result emits nothing and does not throw', () => {
    const { emitted } = runWrapper(null);
    assert.equal(emitted.length, 0);
});

test('the stored score still lands on every path', () => {
    // An earlier fix's guarantee — the row must not disturb it.
    const { self } = runWrapper({ score: 0.42, missingElements: [] });
    assert.equal(self.infoSharing.infoIntegrationScore, 0.42);
});

test('the stored score is still clamped', () => {
    assert.equal(runWrapper({ score: 5 }).self.infoSharing.infoIntegrationScore, 1);
    assert.equal(runWrapper({ score: -3 }).self.infoSharing.infoIntegrationScore, 0);
});

test('the result is passed through untouched', () => {
    const r = { score: 0.3, feedback: ['f'], missingElements: ['m'], graded: 'answers' };
    const { result } = runWrapper(r);
    assert.equal(result, r, 'callers still get the same object');
    assert.deepEqual(result.feedback, ['f']);
});

// ---------------------------------------------------------------------------
// The consumer that averages them.
// ---------------------------------------------------------------------------

test('the mean excludes unvalidated events', () => {
    // 0.5 there means "could not check", not "earned 50%".
    const src = code(LB);
    assert.match(src, /!\(e\.data && e\.data\.unvalidated === true\)/);
});

test('it still accepts BOTH event names', () => {
    // A legacy alias exists; narrowing the filter would silently drop history.
    const src = code(LB);
    assert.match(src, /cases_info_integration_validation/);
    assert.match(src, /cases_integration_validation/);
});

test('genuine zeros are NOT excluded', () => {
    // Counting them is the entire point of the fix — excluding everything new
    // would leave the over-statement exactly as it was.
    const src = code(LB);
    assert.ok(!/e\.data\.score === 0/.test(src), 'zeros must not be filtered out');
});

// ---------------------------------------------------------------------------
// The teacher's suggested grade.
// ---------------------------------------------------------------------------

test('the hub carries the flag through to the grading row', () => {
    assert.match(code(HUB), /unvalidated: d\.unvalidated === true/);
});

// ---------------------------------------------------------------------------
// The emit is in ONE place.
// ---------------------------------------------------------------------------

test('the wrapper counts inner emits rather than marking the result', () => {
    // The two inner emits carry different payloads and build their returns
    // separately — there is no single object to mark.
    const w = code(member(CF, 'validateInfoIntegration(locationIndex, writtenResponse, responseStats)'));
    assert.match(w, /const emitsBefore = this\._integrationEmits \|\| 0;/);
    assert.match(w, /\(this\._integrationEmits \|\| 0\) === emitsBefore/);
});

test('both pre-existing emit sites bump the counter', () => {
    // If one forgets, the wrapper emits a duplicate for that path.
    const emits = (code(CF).match(/logResearchEvent\('info_integration_validation'/g) || []).length;
    const bumps = (code(CF).match(/this\._integrationEmits = \(this\._integrationEmits \|\| 0\) \+ 1;/g) || []).length;
    assert.equal(emits, 3, 'two inner emits plus the wrapper');
    assert.equal(bumps, 3, 'every emit site must bump the counter');
});

test('the six guarded exits still return what they returned', () => {
    // The fix adds an emit; it must not have altered any score or cap.
    const inner = code(member(CF, '_validateInfoIntegrationInner(locationIndex, writtenResponse, responseStats)'));
    assert.equal((inner.match(/unvalidated: true/g) || []).length, 2,
        'exactly two exits are genuinely unverifiable');
    assert.match(inner, /Math\.min\(0\.5,/, 'the 0.5 cap must survive');
});
