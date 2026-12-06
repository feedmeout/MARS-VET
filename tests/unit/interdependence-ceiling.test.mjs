/**
 * Two metrics that could not reach their own top mark.
 *
 * ── Interdependence capped at 75% ─────────────────────────────────────
 *
 * calculateInterdependenceScore sums four 25-point components, but the
 * turn-balance one is SKIPPED when fewer than two roles have taken a turn:
 *
 *     if (turnValues.length > 1) { score += ...; }
 *
 * The score was still reported out of 100, so with the component skipped the
 * maximum reachable value is 75. A team doing everything right could never
 * read above 75%, and interdependence was not comparable between teams that
 * had multi-role turn data and teams that did not.
 *
 * THE FIX IS NOT TO AWARD 0 for a single acting role, and that matters.
 * `turnTaking` is per-device in-memory state — collaboration-ui.js records
 * only the LOCAL student's contributions, and a teammate typing on their own device
 * never reaches the local instance. So one acting role is the NORMAL case, not
 * evidence that one student did all the work; scoring it 0 would punish every
 * team for an architectural limitation. Scoring out of what was measurable
 * keeps the number meaning "percentage of achievable interdependence", which
 * is what every consumer already reads it as.
 *
 * The sharing component had the same shape of bug beside it: a hardcoded `/ 4`
 * capped a 3-person team at 18.75 of its 25 points however completely they
 * shared. Same defect the fix corrected in turn balance, in the component next door.
 *
 * ── The leaderboard Gini ──────────────────────────────────────────────
 *
 * _giniTurnBalance normalised by WHO SPOKE. Its caller builds roleCounts from
 * observed events, so three teammates taking twelve turns each while a fourth
 * said nothing gave Gini over [12,12,12] = 0 — balance 1.0, a PERFECT score
 * for a team with a silent member, while the student's own view read 0.67.
 *
 * INTENT CHANGE, RECORDED AS ONE. An earlier fix's test says leaderboard-system.js "is a DIFFERENT
 * metric and is left alone… so the next reader does not 'unify' four formulas
 * into three". That was a correct SCOPING call: the formula really is a Gini,
 * and that fix's constant would have been wrong here. But the DEFECT is the one
 * the fix corrected — normalising by who spoke instead of by the team — and the Gini finding is the
 * row that says so. The formula stays a Gini; the input is padded.
 *
 * BEHAVIOURAL: both real functions are lifted and run.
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

const CF = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
const LB = read('ar-app/js/leaderboard-system.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The framework in a VM realm, with a controllable team size. */
function cases({ teamSize = 4 } = {}) {
    const ctx = {
        window: { app: { _getTeamSize: () => teamSize, currentLanguage: 'en' } },
        document: { addEventListener() {}, dispatchEvent() {} },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o); } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, isFinite,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${CF}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    C.logResearchEvent = () => {};
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', { currentRole: 'navigator' });
    return C;
}

/** The real _giniTurnBalance, lifted, with a stubbed TeamSize. */
function gini({ capacity = 4 } = {}) {
    const src = code(LB);
    const at = src.indexOf('    _giniTurnBalance(counts) {');
    assert.notEqual(at, -1, '_giniTurnBalance not found — renamed?');
    let depth = 0, i = src.indexOf('{', at);
    const open = i;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = src.slice(at, i + 1);
    return new Function('window', 'Math', 'return ({\n' + body + '\n})._giniTurnBalance;')(
        { TeamSize: { capacity: () => capacity } }, Math);
}

/** Give a role N turns, the way trackCollaborativeContribution records them. */
function turns(C, spread) {
    for (const [role, n] of Object.entries(spread)) {
        for (let k = 0; k < n; k++) {
            C.collaborationMetrics.turnTaking.push({ role, action: 'typing' });
        }
    }
}

// ---------------------------------------------------------------------------
// The ceiling.
// ---------------------------------------------------------------------------

test('a perfect team can now actually reach 100', () => {
    // The finding. With the turn component skipped the score was reported out
    // of 100 while only 75 points existed.
    const C = cases();
    C.infoSharing.infoSharingEvents = ['navigator', 'narrator', 'recorder', 'critic']
        .map((role) => ({ role }));
    C.infoSharing.infoIntegrationScore = 1;
    for (let i = 0; i < 5; i++) C.collaborationMetrics.negotiationEvents.push({});
    // No turn data — the normal case, since turnTaking is per-device.
    assert.equal(C.collaborationMetrics.turnTaking.length, 0);
    assert.equal(C.calculateInterdependenceScore(), 100);
});

test('the OLD arithmetic really did cap that team at 75', () => {
    // Establishes the bug from the numbers rather than from memory.
    const sharing = Math.min(25, (4 / 4) * 25);
    const integration = 1 * 25;
    const negotiation = Math.min(25, 5 * 5);
    assert.equal(Math.round(sharing + integration + negotiation), 75);
});

test('with turn data present the score is UNCHANGED', () => {
    // The property that keeps the fix from being a silent rescore: all four
    // components applicable means the rescale is the identity.
    const C = cases();
    C.infoSharing.infoSharingEvents = ['navigator', 'narrator', 'recorder', 'critic']
        .map((role) => ({ role }));
    C.infoSharing.infoIntegrationScore = 1;
    for (let i = 0; i < 5; i++) C.collaborationMetrics.negotiationEvents.push({});
    turns(C, { navigator: 10, narrator: 10, recorder: 10, critic: 10 });
    assert.equal(C.calculateInterdependenceScore(), 100);
});

test('a team that shared nothing still scores 0', () => {
    // The floor must not move either.
    const C = cases();
    assert.equal(C.calculateInterdependenceScore(), 0);
});

test('the scale stays monotonic in each component', () => {
    const build = (integration) => {
        const C = cases();
        C.infoSharing.infoSharingEvents = [{ role: 'navigator' }];
        C.infoSharing.infoIntegrationScore = integration;
        return C.calculateInterdependenceScore();
    };
    const scores = [0, 0.25, 0.5, 0.75, 1].map(build);
    for (let i = 1; i < scores.length; i++) {
        assert.ok(scores[i] > scores[i - 1], `score fell: ${JSON.stringify(scores)}`);
    }
});

test('an unbalanced team still scores below a balanced one', () => {
    // Rescaling must not flatten the component it is scaling.
    const build = (spread) => {
        const C = cases();
        C.infoSharing.infoSharingEvents = ['navigator', 'narrator'].map((role) => ({ role }));
        turns(C, spread);
        return C.calculateInterdependenceScore();
    };
    const balanced = build({ navigator: 10, narrator: 10 });
    const skewed = build({ navigator: 19, narrator: 1 });
    assert.ok(skewed < balanced, `${skewed} should be below ${balanced}`);
});

test('a 3-person team is no longer capped on the SHARING component', () => {
    // The hardcoded `/ 4` gave every role in a trio only 18.75 of 25 points,
    // however completely they shared — the same defect the fix corrected next door.
    const C = cases({ teamSize: 3 });
    C.infoSharing.infoSharingEvents = ['navigator', 'narrator', 'recorder']
        .map((role) => ({ role }));
    C.infoSharing.infoIntegrationScore = 1;
    for (let i = 0; i < 5; i++) C.collaborationMetrics.negotiationEvents.push({});
    assert.equal(C.calculateInterdependenceScore(), 100);
});

test('a silent teammate in a FULL team still costs sharing points', () => {
    // The half that must not be lost. Three of four sharing is not everything.
    const C = cases({ teamSize: 4 });
    C.infoSharing.infoSharingEvents = ['navigator', 'narrator', 'recorder']
        .map((role) => ({ role }));
    C.infoSharing.infoIntegrationScore = 1;
    for (let i = 0; i < 5; i++) C.collaborationMetrics.negotiationEvents.push({});
    const score = C.calculateInterdependenceScore();
    assert.ok(score < 100, `expected below 100, got ${score}`);
    assert.ok(score > 80, 'but not punitively — only the sharing term is short');
});

test('a mis-read team size cannot push sharing above its own maximum', () => {
    // The floor of "roles that actually shared". A stale size of 2 with four
    // sharers must not produce 4/2 of the available points.
    const C = cases({ teamSize: 2 });
    C.infoSharing.infoSharingEvents = ['navigator', 'narrator', 'recorder', 'critic']
        .map((role) => ({ role }));
    C.infoSharing.infoIntegrationScore = 1;
    for (let i = 0; i < 5; i++) C.collaborationMetrics.negotiationEvents.push({});
    assert.equal(C.calculateInterdependenceScore(), 100, 'clamped, not overflowing');
});

// ---------------------------------------------------------------------------
// The leaderboard Gini.
// ---------------------------------------------------------------------------

test('a silent teammate is no longer a perfect score', () => {
    // The finding. Three of four contributing used to read 1.0.
    const g = gini({ capacity: 4 });
    const balance = g([12, 12, 12]);
    assert.ok(balance < 1, `three of four must not read perfect, got ${balance}`);
    assert.ok(balance > 0.5, 'and must not read as domination either');
});

test('a genuinely balanced FULL team still reads 1', () => {
    assert.equal(gini({ capacity: 4 })([10, 10, 10, 10]), 1);
});

test('a balanced TRIO in a 3-person team also reads 1', () => {
    // The other half: a trio that has no fourth member must not be penalised
    // for the teammate they never had.
    assert.equal(gini({ capacity: 3 })([12, 12, 12]), 1);
});

test('the leaderboard and the student view now tell the same STORY', () => {
    // The disagreement the fix names — and the honest limit of fixing it.
    //
    // They cannot be made numerically equal, and must not be: an earlier fix's note says
    // the four formulas must NOT be unified, and the leaderboard's really is a Gini
    // while the student view is a mean-deviation. Two different measures of
    // the same idea will differ by a few points and that is fine.
    //
    // What was NOT fine is that they disagreed about the QUESTION: the
    // leaderboard called a team with a silent member perfect (100) while the
    // student view called it 67. Now both penalise the silent role, and the
    // gap is a formula difference rather than a contradiction.
    const C = cases({ teamSize: 4 });
    turns(C, { navigator: 12, narrator: 12, recorder: 12 });
    const fromApp = C.calculateTurnTakingBalance().balance;          // 0-100
    const fromLeaderboard = Math.round(gini({ capacity: 4 })([12, 12, 12]) * 100);

    assert.ok(fromLeaderboard < 100,
        'the leaderboard must no longer call a team with a silent member perfect');
    assert.ok(fromApp < 100, 'and the student view never did');
    assert.ok(Math.abs(fromApp - fromLeaderboard) <= 15,
        `${fromApp} vs ${fromLeaderboard} — a formula difference, not a contradiction`);

    // And the gap really did close: before, the pair was 67 against 100.
    const unpadded = (() => {
        const counts = [12, 12, 12];
        const sorted = [...counts].sort((a, b) => a - b);
        const n = sorted.length, sum = 36;
        let d = 0;
        for (let i = 0; i < n; i++) d += (2 * (i + 1) - n - 1) * sorted[i];
        return Math.round((1 - d / (n * sum)) * 100);
    })();
    assert.equal(unpadded, 100, 'the old, unpadded Gini really did report perfect');
    assert.ok(Math.abs(fromApp - fromLeaderboard) < Math.abs(fromApp - unpadded),
        'and the surfaces are closer than they were');
});

test('one role doing everything is still near zero', () => {
    const g = gini({ capacity: 4 });
    assert.ok(g([40, 1]) < 0.4, 'domination must stay low');
});

test('a single contributing role is still 0', () => {
    // Unchanged guard — one role is not a balance measurement at all.
    assert.equal(gini({ capacity: 4 })([40]), 0);
    assert.equal(gini({ capacity: 4 })([]), 0);
});

test('a mis-read capacity cannot drive it out of range', () => {
    const g = gini({ capacity: 2 });
    const v = g([10, 10, 10, 10]);
    assert.ok(v >= 0 && v <= 1, `out of range: ${v}`);
    assert.equal(v, 1, 'four contributors with a stale size of 2 are still balanced');
});

test('it is still a Gini, not the mean-deviation formula', () => {
    // An earlier fix's warning stands: the four formulas must not be "unified". The row
    // changes the INPUT, not the maths.
    const src = code(LB);
    assert.match(src, /cumulativeDiff \+= \(2 \* \(i \+ 1\) - n - 1\) \* sorted\[i\];/);
    assert.match(src, /const gini = cumulativeDiff \/ \(n \* sum\);/);
    assert.ok(!/maxDeviation/.test(src), 'it must not have adopted the other formula');
});

test('padding is to CAPACITY, matching the scoring rule', () => {
    // The fix settled the question: capacity for scoring, presence for gating.
    // Turn balance is scoring.
    const src = code(LB);
    assert.match(src, /window\.TeamSize\.capacity\(\)/);
    assert.match(src, /Math\.max\(2, nonZero\.length,/,
        'never fewer slots than roles that actually contributed');
});
