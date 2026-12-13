/**
 * An open-ended deliberation is not scored as a wrong answer.
 *
 * normalizeScenarioDecisionPoints marks a decision point `reflection: true` when the author gave it
 * neither a `correctAnswer` nor an `isOptimal` option: a discussion prompt, deliberately unscored,
 * whose options all carry `points: null` and `isOptimal: false`. `isOptimal:false` is
 * indistinguishable from "the team picked the wrong one", so every consumer of the flag has to know
 * about `reflection`, or it counts a reflection as a miss:
 *
 *   - research-data-export  optimal_decision_rate would be 0% for a session whose decisions were all
 *                           reflections, exported as a finding about the team when it is a finding
 *                           about the scenario's authoring, and lands squarely on the HVAC weeks that
 *                           use discussion prompts.
 *   - la-module             the same rate again, in the per-session record.
 *   - narrative-branching   -10 reputation PER PROMPT, so a reflection-only run would always close on
 *                           the worst narrative tier, and the completion card would read "Decisions:
 *                           0/6 optimal".
 *
 * So the flag (`reflection`) is carried from the decision through the LA payload and the
 * `decision-made` event, and unscored decisions are out of the numerator AND the denominator everywhere
 * the rate is computed. A rate over nothing is null, not zero: the two mean different things and the
 * codebook says which.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const NB = read('ar-app/js/narrative-branching.js');
const DEC = read('ar-app/js/decision-system.js');
const LA = read('ar-app/analytics/la-module.js');
const APP = appSource();

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Lift one method out of a class body and call it standalone. Both methods
 * under test are pure over their argument, so the lift runs the SHIPPED
 * arithmetic rather than a copy of it.
 */
function liftMethod(source, name) {
    const at = source.indexOf('\n    ' + name + '(');
    assert.ok(at > 0, name + ' not found');
    // Balance braces from the method's opening `{`.
    const open = source.indexOf('{', at);
    let depth = 0, end = -1;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > 0, name + ' braces unbalanced');
    const body = source.slice(open + 1, end);
    const args = source.slice(source.indexOf('(', at) + 1, source.indexOf(')', at));
    return new Function(args, body);
}

// ---------------------------------------------------------------------------
// The flag travels.
// ---------------------------------------------------------------------------

test('decision-system publishes the reflection flag on both channels', () => {
    // The analytics payload and the in-page event. Either one missing leaves
    // half the consumers still scoring deliberations as misses.
    const body = code(DEC);
    const hits = body.match(/reflection: !!this\.currentDecision\.reflection,/g) || [];
    assert.equal(hits.length, 2, 'both trackDecisionWithConsensus and decision-made carry it');
});

test('la-module keeps the flag instead of dropping it at the allowlist', () => {
    // logEvent writes an explicit field list. A flag absent from that list is
    // a flag absent from Firestore, which is where the exports read it.
    assert.match(code(LA), /reflection: decisionData\.reflection,/);
});

// ---------------------------------------------------------------------------
// The rate.
// ---------------------------------------------------------------------------

// RE-POINTED from research-data-export.js#calculateConsensusMetrics to
// la-module.js#getDecisionMetrics. The four cases below always described real
// behaviour, but they were exercising the copy in a module NO PAGE LOADED, so
// they proved the fix on code that could never run. That file was deleted
// as a superseded duplicate; getDecisionMetrics is the surviving
// implementation and the one every live consumer reads. Same semantics, same
// numbers — only `unanimousCount` becomes `unanimousRate`, a percentage.
const decisionMetrics = (rows) => liftMethod(LA, 'getDecisionMetrics')
    .call({ events: rows.map((r) => ({ eventType: 'decision_made', data: r.data || r })) });

test('an all-reflection session exports no optimal rate, not 0%', () => {
    const reflections = [1, 2, 3].map((i) => ({
        data: { decisionId: 'r' + i, reflection: true, optionPoints: null, isOptimal: false },
    }));
    const m = decisionMetrics(reflections);
    assert.equal(m.optimalDecisionRate, null, 'undefined, not zero');
    assert.equal(m.scoredDecisions, 0, 'and the denominator says why');
});

test('mixed sessions score over the scored decisions only', () => {
    const rows = [
        { data: { reflection: false, optionPoints: 10, isOptimal: true } },
        { data: { reflection: false, optionPoints: 0, isOptimal: false } },
        { data: { reflection: true, optionPoints: null, isOptimal: false } },
        { data: { reflection: true, optionPoints: null, isOptimal: false } },
    ];
    const m = decisionMetrics(rows);
    // 1 of 2 scored — not 1 of 4.
    assert.equal(m.optimalDecisionRate, 50);
    assert.equal(m.scoredDecisions, 2);
});

test('rows logged before the flag existed are still counted as scored', () => {
    // Data already in Firestore has no `reflection` key. Treating undefined as
    // "unscored" would empty the denominator for the whole study so far.
    const legacy = [
        { data: { optionPoints: 10, isOptimal: true } },
        { data: { optionPoints: 0, isOptimal: false } },
    ];
    assert.equal(decisionMetrics(legacy).optimalDecisionRate, 50);
    assert.equal(decisionMetrics(legacy).scoredDecisions, 2);
});

test('consensus and unanimity still count every decision', () => {
    // A reflection is a real decision the team reached together — it is only
    // the OPTIMAL rate that has nothing to say about it.
    const rows = [
        { data: { reflection: true, optionPoints: null, consensusReached: true, isUnanimous: true } },
        { data: { reflection: true, optionPoints: null, consensusReached: true, isUnanimous: false } },
    ];
    const m = decisionMetrics(rows);
    assert.equal(m.consensusRate, 100, 'consensus is over all decisions');
    assert.equal(m.unanimousRate, 50, '1 of 2 unanimous');
});

test('the LA per-session record applies the same denominator', () => {
    // Same defect, second implementation. Fixing one and not the other leaves
    // the two exports of one session disagreeing.
    const body = code(LA);
    assert.match(body, /const scoredDecisions = decisionEvents\.filter\(e =>\s*e\.data\.reflection !== true && e\.data\.optionPoints !== null\);/);
    assert.match(body, /const optimalDecisions = scoredDecisions\.filter\(e => e\.data\.isOptimal\);/);
    assert.match(body, /optimalDecisionRate: scoredDecisions\.length > 0/);
});

test('the denominator travels with the rate, so it is interpretable', () => {
    // The old codebook entry lived in research-data-export.js and was never
    // reachable, so no analyst ever read it. What makes the rate interpretable
    // now is that getDecisionMetrics RETURNS its own denominator beside it —
    // a consumer can always see how many decisions were actually scorable.
    const m = decisionMetrics([
        { data: { reflection: false, optionPoints: 10, isOptimal: true } },
        { data: { reflection: true, optionPoints: null, isOptimal: false } },
    ]);
    assert.equal(m.optimalDecisionRate, 100);
    assert.equal(m.scoredDecisions, 1, 'the rate is 1-of-1, not 1-of-2');
    assert.equal(m.totalDecisions, 2, 'and the reflection is still a decision that happened');
});

// ---------------------------------------------------------------------------
// The student-facing half.
// ---------------------------------------------------------------------------

/** The real narrative module in a realm, with a working addEventListener. */
function realm() {
    const listeners = {};
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, Date, Number, Object, Array, JSON, String,
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = (type, fn) => {
        (listeners[type] = listeners[type] || []).push(fn);
    };
    vm.createContext(ctx);
    vm.runInContext(NB, ctx);
    return {
        nb: ctx.window.NarrativeBranch,
        fire: (detail) => (listeners['decision-made'] || []).forEach((fn) => fn({ detail })),
    };
}

const reflection = (id) => ({
    decision: { id, reflection: true },
    option: { id: 'opt-' + id, points: null },
    points: null,
    isOptimal: false,
    reflection: true,
    remote: false,
});

const scored = (id, isOptimal) => ({
    decision: { id, reflection: false },
    option: { id: 'opt-' + id, points: isOptimal ? 10 : 0 },
    points: isOptimal ? 10 : 0,
    isOptimal,
    reflection: false,
    remote: false,
});

test('reflections do not drain the narrative reputation', () => {
    // -10 per prompt from a base of 50: six deliberations bottomed it out and
    // the student read "This was a learning experience" for answering
    // everything asked of them.
    const { nb, fire } = realm();
    ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].forEach((id) => fire(reflection(id)));
    const s = nb.getNarrativeSummary();
    assert.equal(s.narrativeState.reputation, 50, 'untouched');
    assert.equal(s.narrativeState.customerTrust, 50);
    assert.notEqual(s.narrativeOutcome, 'challenging');
});

test('reflections are recorded, just not scored', () => {
    // They are part of what the team did — dropping them would lose the
    // history the completion card and the export both read.
    const { nb, fire } = realm();
    fire(reflection('r1'));
    fire(scored('d1', true));
    const s = nb.getNarrativeSummary();
    assert.equal(s.totalDecisions, 2, 'both happened');
    assert.equal(s.scoredDecisions, 1, 'one could be scored');
    assert.equal(s.optimalDecisions, 1);
    assert.equal(s.optimalPercentage, 100, 'not 50');
    assert.equal(s.consequenceHistory.length, 2);
    assert.equal(s.consequenceHistory[0].reflection, true);
});

test('a scored decision still moves the narrative', () => {
    // The guard must not have turned the whole mechanism off.
    const { nb, fire } = realm();
    fire(scored('d1', true));
    assert.equal(nb.getNarrativeSummary().narrativeState.reputation, 60);
    fire(scored('d2', false));
    assert.equal(nb.getNarrativeSummary().narrativeState.reputation, 50);
});

test('a null-points decision is treated as unscored even without the flag', () => {
    // Belt and braces for a payload minted before the flag existed: points is
    // null only for a decision normalize marked as a reflection.
    const { nb, fire } = realm();
    fire({
        decision: { id: 'legacy' },
        option: { id: 'o' }, points: null, isOptimal: false, remote: false,
    });
    assert.equal(nb.getNarrativeSummary().narrativeState.reputation, 50);
    assert.equal(nb.getNarrativeSummary().scoredDecisions, 0);
});

test('the completion card counts the scored decisions, not all of them', () => {
    // The team tally reads Firestore, so it resolves scoring against the
    // authored scenario rather than the event payload.
    const body = code(APP);
    assert.match(body, /if \(!this\._isScoredTeamDecision\(d\.decisionId\)\) return;/);
    assert.match(body, /decisions = \{ total: latest\.size, scored, optimal \};/);
    assert.match(body, /_isScoredTeamDecision\(decisionId\) \{/);
});

test('an unscorable scenario says so instead of printing 0/N', () => {
    const body = code(APP);
    assert.match(body, /comp\.decisionsMadeFmt/, 'a separate line exists for it');
    assert.match(body, /const decisionsLine = decScored > 0/);
    // And nothing at all when there were no decisions to report.
    assert.match(body, /: decAnswered > 0/);
});

test('the new completion string is bilingual', () => {
    // Greek is the classroom language — an English-only string is a bug in
    // the project, not a nicety.
    const i18n = read('ar-app/js/login-i18n.js');
    const line = i18n.split('\n').find((l) => l.includes("'comp.decisionsMadeFmt'"));
    assert.ok(line, 'key registered');
    assert.match(line, /en: '[^']+'/);
    assert.match(line, /el: '[^']*[Ͱ-Ͽ][^']*'/, 'a real Greek translation');
});

test('_isScoredTeamDecision defaults to scored for unknown ids', () => {
    // Every decision in the study so far is scored. An id the scenario cannot
    // resolve must not silently vanish from the denominator.
    const fn = liftMethod(APP, '_isScoredTeamDecision');
    // A `this` with no scenario, and no global decision system to fall back to.
    const bound = fn.bind({ currentScenario: null });
    const saved = globalThis.window;
    globalThis.window = {};
    try {
        assert.equal(bound('anything'), true);
    } finally {
        if (saved === undefined) delete globalThis.window; else globalThis.window = saved;
    }
});

test('an authored reflection point is NOT scored by the team tally', () => {
    const fn = liftMethod(APP, '_isScoredTeamDecision');
    const saved = globalThis.window;
    globalThis.window = {};
    try {
        const withCorrect = fn.bind({
            currentScenario: { decisionPoints: [{ id: 'd1', correctAnswer: 'a' }] },
        });
        assert.equal(withCorrect('d1'), true);

        const withFlag = fn.bind({
            currentScenario: { decisionPoints: [{ id: 'd2', options: [{ id: 'a', isOptimal: true }] }] },
        });
        assert.equal(withFlag('d2'), true);

        const openEnded = fn.bind({
            currentScenario: { decisionPoints: [{ id: 'd3', options: [{ id: 'a' }, { id: 'b' }] }] },
        });
        assert.equal(openEnded('d3'), false, 'no correctAnswer and no isOptimal — a deliberation');
    } finally {
        if (saved === undefined) delete globalThis.window; else globalThis.window = saved;
    }
});
