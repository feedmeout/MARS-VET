/**
 * A team with NOTHING to grade scored 100% Info Integration.
 *
 * NOTE ON THE CAUSE: the audit's anchors in app.js are real lines but the
 * described mechanism is not there — app.js has no division at those points
 * and `total` can never be 0. The only defect there is cosmetic ("Decisions:
 * 0/0 optimal" text). The actual 0/0 -> 100% lives in cases-framework.js:
 *
 *     let score = totalRequired > 0 ? matchedCount / totalRequired : 1;
 *
 * The reachability chain, every hop verified:
 *
 *   app.js registers a role key only when that role HAS terms, so a
 *   requirements map of `{ critic: [...] }` alone is legitimate
 *     -> the empty-requirements guard passes (one key present), skipping the
 *        safe 0.5-capped "unvalidated" branch
 *     -> `if (_teamSize === 3 && role === 'critic') return;` skips the ONLY
 *        entry (3-member teams play without a Critic)
 *     -> totalRequired === 0 -> score = 1
 *     -> Math.min(score, structuredFilledRatio) does not save it, because
 *        structuredFilledRatio is 1 for any non-structured response
 *     -> 100% on the tile, tiered "exceptional", and a full +25 to
 *        interdependence.
 *
 * And unlike the sibling branch, the zero-requirements path returned no
 * `unvalidated` flag, so the celebratory feedback header rendered too.
 *
 * The fix routes totalRequired === 0 into the same treatment the sibling
 * branch already uses. NOT `: 0` — that would contradict the 0.5
 * "unverifiable" policy and punish a submission that genuinely had nothing to
 * grade.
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

// Load CASES with a stubbed app whose team size we control.
function loadCases({ teamSize = 3, lang = 'en' } = {}) {
    const ctx = {
        window: { app: { _getTeamSize: () => teamSize, currentLanguage: lang } },
        document: { addEventListener() {}, dispatchEvent() {} },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o); } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/answer-match.js')}\n${read('ar-app/js/cases-framework.js')}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    C.logResearchEvent = () => {};
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', ['navigator', 'critic']);
    return C;
}

// ~100 words of plausible student prose, so length is never the limiting factor
// in tests that are about the requirements, not the word count.
const LONG_RESPONSE = ('The condenser coil was heavily fouled and the technician noted the ' +
    'suction pressure was well below the expected range for this unit. We checked the ' +
    'refrigerant charge and found it low, which matches the symptoms the customer described ' +
    'when they called about poor cooling on the upper floor of the building. ').repeat(3);

// Updated when four roles came to every team. The finding was reached
// through a 3-person team whose only requirement belonged to the Critic it
// did not have: the Critic skip emptied the map. A team of three holds the
// Critic now and the skip is gone, so the same zero-required branch is
// reached by a requirements map whose role carries an empty list — the
// branch and its treatment are unchanged.
const NOTHING_TO_GRADE = () => ({ 0: { critic: [] } });

test('a 3-person team now grades critic-only requirements like a team of four', () => {
    const C = loadCases({ teamSize: 3 });
    C.requiredInfoElements = { 0: { critic: [{ id: 'risk_flagged', terms: ['risk'] }] } };
    const hit = C.validateInfoIntegration(0, LONG_RESPONSE + ' we flagged the risk clearly', null);
    assert.equal(hit.score, 1, 'the Critic is held, so its requirement is real');
    assert.ok(!hit.unvalidated, 'the requirement WAS validated');
});

test('a requirements map with nothing in it does NOT score 100%', () => {
    // The finding, reproduced through the real chain.
    const C = loadCases({ teamSize: 3 });
    C.requiredInfoElements = NOTHING_TO_GRADE();

    const r = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    assert.notEqual(r.score, 1, 'nothing was graded — it cannot be a perfect score');
    assert.ok(r.score <= 0.5, `score must be capped at the unverifiable ceiling, got ${r.score}`);
});

test('the result is flagged unvalidated so no celebratory header renders', () => {
    // The sibling branch sets the flag; the zero-requirement case did not, which is why the
    // "Excellent Collaboration" header appeared for an ungradeable submission.
    const C = loadCases({ teamSize: 3 });
    C.requiredInfoElements = NOTHING_TO_GRADE();

    const r = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    assert.equal(r.unvalidated, true, 'nothing could be validated — say so');
    assert.ok(Array.isArray(r.feedback) && r.feedback.length >= 1);
    assert.equal(r.feedback[0].type, 'partial', 'neutral feedback, not success');
});

test('the score is NOT zero either — nothing to grade is not a failure', () => {
    // Flipping `: 1` to `: 0` was the tempting one-character fix. It would
    // punish a team for a location that had no gradeable requirements, and
    // contradict the 0.5 unverifiable policy the sibling branch sets.
    const C = loadCases({ teamSize: 3 });
    C.requiredInfoElements = NOTHING_TO_GRADE();

    const r = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    assert.ok(r.score > 0, 'a real submission with nothing to grade must not score 0');
});

test('a 4-person team grades those same requirements normally', () => {
    // The critic skip is what empties the map. With a Critic on the team the
    // requirement is real and must still be graded — the fix must not swallow
    // the normal path.
    const C = loadCases({ teamSize: 4 });
    C.requiredInfoElements = { 0: { critic: [{ id: 'risk_flagged', terms: ['risk'] }] } };

    const hit = C.validateInfoIntegration(0, LONG_RESPONSE + ' we flagged the risk clearly', null);
    assert.equal(hit.score, 1, 'a matched requirement still scores fully');
    assert.ok(!hit.unvalidated, 'this WAS validated');
});

test('real ratios are unchanged', () => {
    // The arithmetic below the guard must be untouched: 1 of 2 matched = 0.5.
    const C = loadCases({ teamSize: 4 });
    C.requiredInfoElements = { 0: {
        navigator: [{ id: 'a', terms: ['condenser'] }],
        narrator: [{ id: 'b', terms: ['zzzz-not-present'] }],
    } };

    const r = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    assert.equal(r.score, 0.5, 'one of two matched is still exactly 0.5');
    assert.ok(!r.unvalidated);
});

test('the capped score still scales with length', () => {
    // It routes into the sibling's formula, so a barely-written response
    // scores below a fully-written one — both under the 0.5 ceiling.
    const C = loadCases({ teamSize: 3 });
    C.requiredInfoElements = NOTHING_TO_GRADE();

    const long = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    const short = C.validateInfoIntegration(0,
        'The condenser coil was fouled and the suction pressure looked low to us today.', null);
    assert.ok(short.score < long.score, 'a shorter response must score lower');
    assert.ok(long.score <= 0.5, 'and neither may exceed the unverifiable ceiling');
});

test('an entirely empty requirements map still takes the sibling branch', () => {
    // Unchanged behaviour — the two paths must now agree.
    const C = loadCases({ teamSize: 4 });
    C.requiredInfoElements = { 0: {} };

    const r = C.validateInfoIntegration(0, LONG_RESPONSE, null);
    assert.equal(r.unvalidated, true);
    assert.ok(r.score <= 0.5);
});

test('the two unvalidated paths agree on what "nothing to grade" is worth', () => {
    // The whole point: an empty map and a map whose roles carry nothing are
    // the same situation and must score the same.
    const emptyMap = loadCases({ teamSize: 4 });
    emptyMap.requiredInfoElements = { 0: {} };
    const a = emptyMap.validateInfoIntegration(0, LONG_RESPONSE, null);

    const emptiedBySkip = loadCases({ teamSize: 3 });
    emptiedBySkip.requiredInfoElements = NOTHING_TO_GRADE();
    const b = emptiedBySkip.validateInfoIntegration(0, LONG_RESPONSE, null);

    assert.equal(a.score, b.score, 'same situation, same score');
    assert.equal(a.unvalidated, b.unvalidated);
});
