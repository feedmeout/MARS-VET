/**
 * `infoIntegrationScore` was left holding the PREVIOUS
 * location's value on every early return.
 *
 * validateInfoIntegration has eight exits. Only two of them — the two that
 * complete a full validation — wrote `this.infoSharing.infoIntegrationScore`.
 * The other six computed a score, handed it back to the caller, and left the
 * stored field untouched:
 *
 *   1. empty plain-textarea submission                    -> 0
 *   2. structured template with nothing filled or ticked  -> 0
 *   3. the `___` unfilled-blanks heuristic                -> 0
 *   4. fewer than 10 words of user content                -> 0
 *   5. no role requirements registered      -> capped 0.5, unvalidated
 *   6. totalRequired === 0 after the 3-member skip -> capped, unvalidated
 *
 * Four of the six are score-0 guards and two are unvalidated returns. They are
 * the same defect and are fixed together.
 *
 * STALE-HIGH is the damaging direction, and it is not an edge case. Score 0.9
 * on location 1, then location 2 auto-submits empty on timer expiry and
 * returns 0 — the stored score stays 0.9. exportResearchData() calls
 * calculateInterdependenceScore() at export time, so that session exports with
 * +22.5 interdependence points and a 90% summary tile earned by a location the
 * team scored zero on.
 *
 * The tests run the real framework in a VM, not a reimplementation, and drive it
 * through the actual sequence of submissions rather than poking the field.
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
const SRC = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');

function loadCases({ teamSize = 4, lang = 'en' } = {}) {
    const ctx = {
        window: { app: { _getTeamSize: () => teamSize, currentLanguage: lang } },
        document: { addEventListener() {}, dispatchEvent() {} },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o); } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, isFinite,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${SRC}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    C.logResearchEvent = () => {};
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', ['navigator', 'critic', 'analyst', 'recorder']);
    return C;
}

// ~100 words of plausible student prose that HITS the registered terms, so a
// full validation scores high and the carried-forward value is unmistakable.
const GOOD = ('The condenser coil was heavily fouled and the suction pressure sat well below ' +
    'the expected range for this unit. We checked the refrigerant charge and found it low, ' +
    'which matches the poor cooling the customer described on the upper floor. The risk is ' +
    'compressor damage if it keeps running in that state. ').repeat(3);

const REQS = {
    0: {
        navigator: [{ id: 'coil', terms: ['condenser coil'] }],
        critic: [{ id: 'risk', terms: ['risk'] }],
        analyst: [{ id: 'charge', terms: ['refrigerant charge'] }],
        recorder: [{ id: 'pressure', terms: ['suction pressure'] }],
    },
};

/** Score a good submission on location 0, then hit `guard` on location 1. */
function afterGuard(C, guard) {
    C.requiredInfoElements = REQS;
    const first = C.validateInfoIntegration(0, GOOD, null);
    assert.ok(first.score > 0.5, `setup: the first location must score high, got ${first.score}`);
    const high = C.infoSharing.infoIntegrationScore;
    assert.ok(high > 0.5, 'setup: and that score must be the one stored');
    const second = guard(C);
    return { high, second, stored: C.infoSharing.infoIntegrationScore };
}

const GUARDS = {
    'empty submission': (C) => C.validateInfoIntegration(1, '', null),
    'structured template with nothing filled': (C) => C.validateInfoIntegration(1, 'Some serialized prose.',
        { mode: 'structured', totalFields: 8, filledFields: 0, totalChecks: 3, checkedChecks: 0 }),
    'the unfilled-blanks heuristic': (C) => C.validateInfoIntegration(1,
        '___ ___ ___ ___ ___ ___ short', undefined),
    'fewer than ten words': (C) => C.validateInfoIntegration(1, 'Too short to grade.', null),
};

for (const [name, guard] of Object.entries(GUARDS)) {
    test(`${name} no longer leaves the previous location's score standing`, () => {
        const C = loadCases();
        const { high, second, stored } = afterGuard(C, guard);
        assert.equal(second.score, 0, 'the guard must still return 0 — behaviour unchanged');
        assert.equal(stored, 0,
            `stored score stayed at ${stored} (carried over from ${high}) instead of the 0 it returned`);
    });
}

test('the returned score and the stored score never disagree', () => {
    // The invariant the wrapper exists to hold. Anything the function tells
    // the caller must be what it recorded — across every guard, in sequence,
    // on one framework instance.
    const C = loadCases();
    C.requiredInfoElements = REQS;
    const sequence = [
        () => C.validateInfoIntegration(0, GOOD, null),
        () => C.validateInfoIntegration(1, '', null),
        () => C.validateInfoIntegration(2, GOOD, null),
        () => C.validateInfoIntegration(3, 'Too short.', null),
        () => C.validateInfoIntegration(4, GOOD, null),
        () => C.validateInfoIntegration(5, 'Some prose.',
            { mode: 'structured', totalFields: 8, filledFields: 0, totalChecks: 0, checkedChecks: 0 }),
    ];
    for (const step of sequence) {
        const r = step();
        assert.equal(C.infoSharing.infoIntegrationScore, r.score,
            'the stored score must equal the score just returned');
    }
});

test('the two UNVALIDATED paths store their capped score too', () => {
    // The two paths return a capped <=0.5 "could not verify" score. Before
    // the fix the feedback panel showed that capped value while the tile and
    // the interdependence term read whatever the last graded location left.
    const noReqs = loadCases();
    noReqs.requiredInfoElements = REQS;
    noReqs.validateInfoIntegration(0, GOOD, null);
    const before = noReqs.infoSharing.infoIntegrationScore;
    assert.ok(before > 0.5);
    const r1 = noReqs.validateInfoIntegration(9, GOOD, null);   // no requirements for location 9
    assert.equal(r1.unvalidated, true, 'setup: this must be the unvalidated branch');
    assert.equal(noReqs.infoSharing.infoIntegrationScore, r1.score);
    assert.ok(r1.score <= 0.5, 'and it is the capped value, not the carried-over one');

    // An earlier fix's branch: a requirements map with keys but nothing to
    // grade. It used to be reached by a 3-member team whose only requirement
    // belonged to the Critic it did not have; every team holds the Critic now
    // (four roles in every team), so the branch is reached by a role whose
    // list is empty.
    const zeroReq = loadCases({ teamSize: 3 });
    zeroReq.requiredInfoElements = { 0: { critic: [] } };
    const r2 = zeroReq.validateInfoIntegration(0, GOOD, null);
    assert.equal(r2.unvalidated, true, 'setup: this must be the unvalidated branch');
    assert.equal(zeroReq.infoSharing.infoIntegrationScore, r2.score);
});

test('the answer-key path still stores its score', () => {
    // It delegates to _validateStructuredWithAnswers and returns that result,
    // so the wrapper is now the only writer. If the wrapper missed the
    // delegated return, the whole grading mode would stop recording.
    const C = loadCases();
    C.requiredInfoElements = REQS;
    const stats = {
        mode: 'structured',
        totalFields: 2, filledFields: 2, totalChecks: 0, checkedChecks: 0,
        answers: ['16-18 bar', 'fouled'],
        fieldValues: ['16-18 bar', 'fouled'],
        userText: '16-18 bar fouled',
    };
    const r = C.validateInfoIntegration(0, 'serialized template text', stats);
    assert.equal(typeof r.score, 'number');
    assert.equal(C.infoSharing.infoIntegrationScore, r.score);
});

test('a stale score no longer inflates the interdependence term', () => {
    // The consequence that reaches the research data. Integration is 25 of the
    // 100 interdependence points, computed at EXPORT time from the stored
    // field — so a carried-over 0.9 was worth +22.5 the team had not earned.
    const C = loadCases();
    C.requiredInfoElements = REQS;
    const good = C.validateInfoIntegration(0, GOOD, null);
    const inflated = C.calculateInterdependenceScore();

    C.validateInfoIntegration(1, '', null);           // empty auto-submit
    const honest = C.calculateInterdependenceScore();

    assert.ok(honest < inflated,
        `the empty submission must lower the score (was ${inflated}, now ${honest})`);
    // The whole difference is that ONE term, computed from the score actually
    // achieved rather than an assumed perfect one.
    //
    // Re-anchored by an earlier fix, which rescales interdependence over the components
    // that could be measured — so the term is no longer a flat `score * 25`
    // and asserting that literal would pin the old ceiling. Reconstructing
    // both numbers from the stored integration score is the stronger check
    // anyway: every other input is unchanged between the two calls, so if any
    // other term had moved, the two numbers would not match.
    C.infoSharing.infoIntegrationScore = good.score;
    assert.equal(C.calculateInterdependenceScore(), inflated,
        'the pre-empty score is reproducible from the integration input alone');
    C.infoSharing.infoIntegrationScore = 0;
    assert.equal(C.calculateInterdependenceScore(), honest,
        'and so is the post-empty score — nothing else moved');
});

test('the export summary reflects the last submission, not the best one', () => {
    const C = loadCases();
    C.requiredInfoElements = REQS;
    C.validateInfoIntegration(0, GOOD, null);
    C.validateInfoIntegration(1, 'Too short.', null);
    const data = C.exportResearchData();
    assert.equal(data.summary.integrationScore, 0);
    assert.equal(data.informationAsymmetry.integrationScore, 0);
});

test('a good submission after a bad one is not held down', () => {
    // The other direction. A last-write-wins field must move BOTH ways, or the
    // fix would just swap an over-credit for an under-credit.
    const C = loadCases();
    C.requiredInfoElements = REQS;
    C.validateInfoIntegration(0, '', null);
    assert.equal(C.infoSharing.infoIntegrationScore, 0);
    // Same location, resubmitted properly — only location 0 has requirements
    // registered, so grading anywhere else would take the unvalidated branch
    // and cap at 0.5, testing something other than what the test claims to.
    const r = C.validateInfoIntegration(0, GOOD, null);
    assert.ok(r.score > 0.5, `the good submission must grade high, got ${r.score}`);
    assert.equal(C.infoSharing.infoIntegrationScore, r.score);
});

test('the stored score stays inside 0..1', () => {
    // calculateInterdependenceScore multiplies it by 25 with no clamp of its
    // own, so an out-of-range value would silently blow past the 100-point
    // maximum the metric is documented to have.
    const C = loadCases();
    C.requiredInfoElements = REQS;
    for (const call of [() => C.validateInfoIntegration(0, GOOD, null),
                        () => C.validateInfoIntegration(1, '', null),
                        () => C.validateInfoIntegration(9, GOOD, null)]) {
        call();
        const s = C.infoSharing.infoIntegrationScore;
        assert.ok(s >= 0 && s <= 1, `score out of range: ${s}`);
    }
});

test('there is exactly ONE writer of the stored score', () => {
    // The scan that stops it coming back. Six identical assignments across six
    // branches is how the defect happened; a wrapper is only an improvement
    // while it stays the single writer.
    // Comment-stripped: a character-counted proximity window counts PROSE
    // too, so a later fix that documents itself between the signature and the
    // assignment fails a check about the CODE. Explanatory text near pinned
    // code has broken positional assertions before; stripping comments first
    // removes that failure mode.
    const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const writes = CODE.match(/this\.infoSharing\.infoIntegrationScore\s*=/g) || [];
    assert.equal(writes.length, 1,
        `expected one assignment, found ${writes.length} — a second writer will drift`);
    assert.match(CODE, /validateInfoIntegration\(locationIndex, writtenResponse, responseStats\) \{[\s\S]{0,2000}?this\._validateInfoIntegrationInner\(/,
        'and it must live in the wrapper, not in one of the branches');
});

test('the inner function is not called directly from anywhere else', () => {
    // If a caller reaches the inner function it bypasses the store entirely —
    // which is the bug again, wearing a different name.
    const calls = SRC.match(/_validateInfoIntegrationInner\(/g) || [];
    assert.equal(calls.length, 2, 'the definition and the wrapper call, nothing else');
});
