/**
 * "Turn-balance `maxDeviation` is 0.75×total, should be 1.5×total."
 *
 * The row is right about two of the three files and WRONG about the third,
 * and applying it uniformly — which a grep-and-replace would do — turns a
 * research metric upside down.
 *
 * All three implementations were byte-identical (the one in
 * realtime-aggregator.js has since been deleted, so two remain):
 *
 *     const expected = total / 4;
 *     const deviation = values.reduce((s, v) => s + Math.abs(v - expected), 0);
 *     const maxDeviation = total * 0.75;
 *
 * What differs is what `values` CONTAINS.
 *
 *   dashboard.js (and the deleted realtime-aggregator.js) seeded all four roles
 *   at zero, so a silent role contributes |0 - T/4| to the sum. The worst case is
 *       |T - T/4| + 3*|0 - T/4| = 1.5T
 *   and dividing by 0.75T halved the scale: everything worse than "two equal,
 *   two silent" clamped to a flat 0, so a pair carrying the team looked
 *   identical to one student doing all of it. Dividing by 1.5T is correct here.
 *
 *   cases-framework.js builds turnCounts FROM THE TURN EVENTS, so only roles
 *   that actually took a turn appear. Its worst case really is 0.75T, and
 *   raising the constant to 1.5 would report a team where one student did
 *   literally everything as 50% balanced. Its bug is a different one: a
 *   hardcoded `/4` against a variable-length array, so a perfectly balanced
 *   3-person team — a supported configuration, the critic is skipped
 *   throughout — scored 67%, and a pair scored 33%.
 *
 * The fix pads the silent roles back in and normalises by the team's own size,
 * which fixes both halves and makes all three files agree at N=4.
 *
 * NOTE ON THE RESEARCH DATA: nothing persisted changes. All three sites
 * compute the balance from raw turn events at read/export time, so historical
 * sessions re-derive under the corrected formula — unlike the discontinuity,
 * there is no mixed-scale dataset to reconcile.
 *
 * ── A LATER DECISION: the size is plumbed through ──────────────────────────
 *
 * The fix corrected the framework's team-size normalisation and left the two
 * aggregators on the constant, because neither had a team size AT ITS CALL
 * SITE: the dashboard builds counts from `group.sessions`, the realtime
 * aggregator from an event stream, and neither carried one. The result was
 * that the student view and the teacher view DISAGREED for every 3-person
 * team — 100% against 67% for the same evenly-balanced trio.
 *
 * That later change plumbs the size through and replaces the constant with the
 * expression it was a special case of (`total * 1.5` is `2T(N-1)/N` at N=4).
 * That makes the suite's scan assertion an intent COMPLETION rather than a
 * reversal, and it is written that way below.
 *
 * The research note above still holds: still nothing persisted, still
 * re-derived at read time. What changes is that 3- and 2-person teams stop
 * being penalised for roles they never had, on every surface at once.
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

// ── The student framework, driven through real turn events ──────────────────

function loadCases({ teamSize = 4 } = {}) {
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
    vm.runInContext(`${read('ar-app/js/answer-match.js')}\n${read('ar-app/js/cases-framework.js')}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    C.logResearchEvent = () => {};
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', { currentRole: 'navigator' });
    return C;
}

/** Push `n` turns for `role`, the way trackTurnTaking records them. */
function turns(C, spread) {
    for (const [role, n] of Object.entries(spread)) {
        for (let i = 0; i < n; i++) C.collaborationMetrics.turnTaking.push({ role, action: 'typing' });
    }
    return C.calculateTurnTakingBalance().balance;
}

test('a perfectly balanced 3-person team now scores 100, not 67', () => {
    // The finding in cases-framework. Three students taking exactly equal
    // turns is the textbook definition of balanced; the metric called it 67%
    // purely because the team had no fourth member.
    const C = loadCases({ teamSize: 3 });
    assert.equal(turns(C, { navigator: 12, narrator: 12, recorder: 12 }), 100);
});

test('the OLD formula really did score that team 67', () => {
    // Establishes the bug arithmetically rather than from memory: expected was
    // total/4 = 9 while each of the three held 12.
    const values = [12, 12, 12];
    const total = 36;
    const expected = total / 4;
    const deviation = values.reduce((s, v) => s + Math.abs(v - expected), 0);
    assert.equal(Math.round((1 - deviation / (total * 0.75)) * 100), 67);
});

test('the 1.5T constant alone would have broken the floor', () => {
    // Why the row could not be applied to cases-framework.js. With only the acting
    // roles in the array, 1.5T reports total domination as HALF balanced.
    const total = 40;
    const deviation = Math.abs(40 - total / 4);          // values = [40]
    assert.equal(Math.round((1 - deviation / (total * 1.5)) * 100), 50,
        'one student doing everything would have read as 50% balanced');
});

test('a 4-person team keeps its existing anchors', () => {
    // The fix must not move the two points that were already right.
    const balanced = loadCases({ teamSize: 4 });
    assert.equal(turns(balanced, { navigator: 10, narrator: 10, recorder: 10, critic: 10 }), 100);

    const solo = loadCases({ teamSize: 4 });
    assert.equal(turns(solo, { navigator: 40 }), 0, 'one student doing everything is still 0');
});

test('a silent teammate still counts against the team', () => {
    // The half that must NOT be lost. Normalising by "how many roles actually
    // spoke" would have scored the team 100 — three people talking evenly while a
    // fourth says nothing is not a balanced team.
    const C = loadCases({ teamSize: 4 });
    assert.equal(turns(C, { navigator: 12, narrator: 12, recorder: 12 }), 67);
});

test('the scale is monotonic — more skew never scores higher', () => {
    // A balance metric that is not monotonic in skew is not measuring balance.
    const spreads = [
        { navigator: 10, narrator: 10, recorder: 10, critic: 10 },
        { navigator: 13, narrator: 11, recorder: 9, critic: 7 },
        { navigator: 20, narrator: 10, recorder: 6, critic: 4 },
        { navigator: 30, narrator: 5, recorder: 3, critic: 2 },
        { navigator: 40 },
    ];
    const scores = spreads.map((s) => turns(loadCases({ teamSize: 4 }), s));
    for (let i = 1; i < scores.length; i++) {
        assert.ok(scores[i] <= scores[i - 1],
            `score rose with skew: ${JSON.stringify(scores)}`);
    }
    assert.equal(scores[0], 100);
    assert.equal(scores[scores.length - 1], 0);
});

test('every team size lands on the same 0..100 anchors', () => {
    // The property the hardcoded 4 broke: the metric must mean the same thing
    // regardless of how many students are in the team.
    for (const n of [2, 3, 4]) {
        const roles = ['navigator', 'narrator', 'recorder', 'critic'].slice(0, n);
        const even = {}; roles.forEach((r) => { even[r] = 12; });
        assert.equal(turns(loadCases({ teamSize: n }), even), 100,
            `an evenly-balanced team of ${n} must score 100`);

        const solo = { navigator: 12 * n };
        assert.equal(turns(loadCases({ teamSize: n }), solo), 0,
            `one student of ${n} doing everything must score 0`);
    }
});

test('a stale team size cannot clamp a real team to zero', () => {
    // _getTeamSize reads a stored maxSize and falls back to 4. If it ever
    // under-reports, more roles would be in the array than there are slots,
    // pushing the deviation past its own maximum. The floor of values.length
    // is what stops that being a silent 0.
    const C = loadCases({ teamSize: 2 });     // wrong: four roles actually played
    assert.equal(turns(C, { navigator: 10, narrator: 10, recorder: 10, critic: 10 }), 100);
});

test('no turns at all is 0, not NaN', () => {
    const C = loadCases({ teamSize: 4 });
    assert.equal(C.calculateTurnTakingBalance().balance, 0);
});

// ── The dashboard aggregator, which had the defect the row describes ────────

function loadAggregator(rel, factoryExpr) {
    const ctx = {
        window: {}, document: { addEventListener() {}, dispatchEvent() {}, getElementById: () => null },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise,
        setTimeout, clearTimeout, isFinite,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read(rel)}\nthis.__T = ${factoryExpr};`, ctx);
    return ctx.__T;
}

// Both callers seed all four roles; the fixtures must too, or the test would
// be measuring a shape the code never receives.
const SEEDED = (o) => Object.assign({ navigator: 0, narrator: 0, recorder: 0, critic: 0 }, o);

test('the dashboard no longer flattens skewed teams to a single 0', () => {
    const balance = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard ? window.Dashboard.calculateTurnBalance.bind(window.Dashboard) : null');
    // Asserted, not skipped. A `if (!balance) return` here would pass green
    // forever the day the module stops loading in a VM realm — which is
    // exactly how the fix shipped a vacuous test.
    assert.equal(typeof balance, 'function', 'Dashboard.calculateTurnBalance must be reachable');
    assert.equal(balance(SEEDED({ navigator: 10, narrator: 10, recorder: 10, critic: 10 })), 100);
    assert.equal(balance(SEEDED({ navigator: 40 })), 0, 'the floor must stay at 0');
    // The values the old constant collapsed.
    assert.equal(balance(SEEDED({ navigator: 20, narrator: 20 })), 33,
        'two students carrying the team used to read the same as one student doing it all');
    assert.equal(balance(SEEDED({ navigator: 12, narrator: 12, recorder: 12 })), 67);
});

test('the dashboard and the framework agree at N=4', () => {
    // Copies of one metric that disagreed by design is how the bug survived.
    // The same distribution must produce the same number wherever it is read.
    const spread = { navigator: 12, narrator: 12, recorder: 12 };
    const fromFramework = turns(loadCases({ teamSize: 4 }), spread);

    // The dashboard is loaded and CALLED, not reimplemented here — an
    // inline copy of the arithmetic would assert the test's own algebra rather than the
    // shipped code, and would agree with itself no matter what the files say.
    const dash = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
    assert.equal(typeof dash, 'function');

    assert.equal(fromFramework, dash(SEEDED(spread)), 'student view vs teacher dashboard');
    assert.equal(fromFramework, 67);
});

test('both sites carry the same size-aware denominator', () => {
    // The scan. Copies drift; a new one must not reintroduce either the
    // halved scale or the hardcoded team size (N).
    //
    // INTENT COMPLETED, NOT REVERSED. The assertion used to require the
    // literal `total * 1.5` in the aggregators. That constant is
    // `2T(N-1)/N` evaluated at N=4 — right for a full team, wrong for every
    // other supported size — so it is replaced by the expression it was a
    // special case of, not by something different.
    for (const rel of ['ar-app/teacher-dashboard/dashboard.js',
                       'ar-app/js/cases-framework.js']) {
        const src = read(rel);
        assert.match(src, /maxDeviation = 2 \* total \* \(roleSlots - 1\) \/ roleSlots;/,
            `${rel} must normalise by the team's own size`);
        assert.ok(!/maxDeviation = total \* 0\.75/.test(src), `${rel} still has the N=4 constant`);
        assert.ok(!/maxDeviation = total \* 1\.5/.test(src),
            `${rel} still hardcodes the N=4 case`);
    }
});

// ── The dashboard now knows how big the team is ────────────────
//
// An earlier fix's row named all three files and its comment recorded, correctly, that
// cases-framework.js had a DIFFERENT bug from the other two. What it could not
// fix at the time was that neither aggregator had a team size at its call
// site: the dashboard builds counts from `group.sessions` and the realtime
// aggregator from an event stream, and neither carried one. So the student
// view and the teacher view disagreed for every 3-person team — 100% vs 67%
// for the same evenly-balanced trio.
//
// Plumbed, per file:
//   dashboard.js              `group.teamData.maxSize`, mirroring app.js
//                             `_getTeamSize()` so the two agree by construction
//   cases-framework.js        stamps `teamSize` onto cases_session_start
//
// (realtime-aggregator.js, a third copy that learned the size from the event
// stream, was loaded by no page and has been deleted.)

test('an evenly-balanced trio now reads 100 on the teacher dashboard too', () => {
    // The finding. The dashboard read 67% — the team penalised for the Critic it never
    // had — while the student's own view already said 100%.
    const balance = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
    assert.equal(balance(SEEDED({ navigator: 12, narrator: 12, recorder: 12 }), 3), 100);
    assert.equal(balance(SEEDED({ navigator: 12, narrator: 12 }), 2), 100);
});

test('and a silent teammate STILL counts against a full team', () => {
    // The half that must not be lost. The same distribution, from a team of
    // four, is three people talking evenly while a fourth says nothing.
    const balance = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
    assert.equal(balance(SEEDED({ navigator: 12, narrator: 12, recorder: 12 }), 4), 67);
});

test('every original anchor is unchanged at N=4', () => {
    // The regression that would matter most: the row must move the 3- and
    // 2-person cases and nothing else.
    const balance = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
    assert.equal(balance(SEEDED({ navigator: 10, narrator: 10, recorder: 10, critic: 10 }), 4), 100);
    assert.equal(balance(SEEDED({ navigator: 40 }), 4), 0);
    assert.equal(balance(SEEDED({ navigator: 20, narrator: 20 }), 4), 33);
    assert.equal(balance(SEEDED({ navigator: 12, narrator: 12, recorder: 12 }), 4), 67);
});

test('an unknown team size behaves exactly as before', () => {
    // The safety property for every caller not yet passing a size.
    // Same numbers as N=4.
    for (const rel of ['ar-app/teacher-dashboard/dashboard.js']) {
        const b = loadAggregator(rel,
            'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
        for (const [spread, expected] of [
            [{ navigator: 10, narrator: 10, recorder: 10, critic: 10 }, 100],
            [{ navigator: 12, narrator: 12, recorder: 12 }, 67],
            [{ navigator: 20, narrator: 20 }, 33],
            [{ navigator: 40 }, 0],
        ]) {
            assert.equal(b(SEEDED(spread), undefined), expected, `${rel} ${JSON.stringify(spread)}`);
            assert.equal(b(SEEDED(spread), null), expected, `${rel} null size`);
            assert.equal(b(SEEDED(spread), 0), expected, `${rel} zero size`);
        }
    }
});

test('a mis-read team size cannot clamp a real team to zero', () => {
    // Same floor cases-framework.js carries. Four roles really took turns; a
    // stale maxSize of 2 must not push the deviation past its own maximum.
    for (const rel of ['ar-app/teacher-dashboard/dashboard.js']) {
        const b = loadAggregator(rel,
            'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
        assert.equal(b(SEEDED({ navigator: 10, narrator: 10, recorder: 10, critic: 10 }), 2), 100, rel);
    }
});

test('the dashboard and the framework agree at EVERY supported team size', () => {
    // The real guard against the copies drifting. The fix could only pin N=4;
    // the disagreement lived at N=3, which is where students actually are.
    for (const n of [2, 3, 4]) {
        const roles = ['navigator', 'narrator', 'recorder', 'critic'].slice(0, n);
        for (const spread of [
            Object.fromEntries(roles.map(r => [r, 12])),          // even
            { [roles[0]]: 12 * n },                               // one student does it all
            Object.fromEntries(roles.map((r, i) => [r, 12 - i * 4])), // skewed
        ]) {
            const fromFramework = turns(loadCases({ teamSize: n }), spread);
            const dash = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
                'window.Dashboard.calculateTurnBalance.bind(window.Dashboard)');
            const label = `n=${n} ${JSON.stringify(spread)}`;
            assert.equal(dash(SEEDED(spread), n), fromFramework, `dashboard vs framework, ${label}`);
        }
    }
});

// ── The plumbing that gets a size to each call site ─────────────────────────

test('the dashboard reads maxSize, and only a sane one', () => {
    const size = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard._teamSizeForGroup.bind(window.Dashboard)');
    assert.equal(typeof size, 'function', 'Dashboard._teamSizeForGroup must be reachable');
    assert.equal(size({ teamData: { maxSize: 3 } }), 3);
    assert.equal(size({ teamData: { maxSize: '2' } }), 2, 'string maxSize is what Firestore may hold');
    assert.equal(size({ teamData: { maxSize: 4 } }), 4);
    // Every way it can be absent or nonsense falls back to a full team.
    for (const bad of [null, undefined, 0, 1, 5, 99, -1, 'x', {}, NaN]) {
        assert.equal(size({ teamData: { maxSize: bad } }), 4, String(bad));
    }
    assert.equal(size({}), 4, 'no team doc attached yet');
    assert.equal(size(null), 4, 'no group at all');
});

test('the dashboard does NOT size a team by who is connected', () => {
    // The tempting fallback, and the wrong one: fewer slots means fewer zeros
    // in the sum, which RAISES balance — so a team whose fourth member has not
    // opened the app would be flattered for that absence.
    const size = loadAggregator('ar-app/teacher-dashboard/dashboard.js',
        'window.Dashboard._teamSizeForGroup.bind(window.Dashboard)');
    assert.equal(size({ sessions: [{ id: 'a' }, { id: 'b' }] }), 4,
        'two connected members must not become a team of two');
});

test('the dashboard call site passes the size through', () => {
    // A correct helper wired to nothing is the whole bug, restated.
    const src = read('ar-app/teacher-dashboard/dashboard.js')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(src, /this\.calculateTurnBalance\(turnCounts, this\._teamSizeForGroup\(group\)\)/);
});

test('the framework stamps teamSize onto cases_session_start', () => {
    // Session docs carry no size, so the event stream is the channel that
    // reaches the research data.
    const src = read('ar-app/js/cases-framework.js')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const at = src.indexOf("logResearchEvent('cases_session_start'");
    assert.notEqual(at, -1, 'the session-start event is gone');
    const payload = src.slice(at, at + 400);
    assert.match(payload, /teamSize:/);
    assert.match(payload, /window\.app\._getTeamSize\(\)/,
        'it must read the same source the framework metric reads');
    assert.match(payload, /:\s*4/, 'and fall back to a full team when app is absent');
});

test('leaderboard-system.js is a DIFFERENT metric and is left alone', () => {
    // _giniTurnBalance is a genuine Gini coefficient over the non-zero counts,
    // self-consistent and not what the row is about. Recorded so the next
    // reader does not "unify" four formulas into three.
    const src = read('ar-app/js/leaderboard-system.js');
    assert.match(src, /_giniTurnBalance\(counts\)/);
    assert.ok(!/maxDeviation/.test(src), 'it never used the deviation formula at all');
});
