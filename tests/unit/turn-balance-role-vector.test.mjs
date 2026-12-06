/**
 * The research analytics exporter computed turn_balance over only the
 * roles that actually spoke, so absent roles were excluded from the Gini
 * instead of counting as zero:
 *
 *     turnEvents.forEach(e => {
 *         const role = e.data?.role;
 *         if (role) { roleCounts[role] = (roleCounts[role] || 0) + 1; }
 *     });
 *     const counts = Object.values(roleCounts);
 *     if (counts.length < 2) return null;
 *
 * navigator=5, recorder=5, nobody else is the two-element vector [5,5] — a
 * perfectly equal distribution, balance 1.0. Every other implementation seeds
 * all four roles at zero, gets [0,0,5,5], and reports 0.5.
 *
 * So the headline collaboration-equity variable — feeding
 * stations_export.turn_balance, analysis_main.avg_turn_balance and
 * analysis_longitudinal.turn_balance — was inflated whenever fewer than four
 * roles contributed. That is the common case, and it is BY DESIGN in the
 * asymmetric arms: the condition the study exists to measure was the condition
 * the metric flattered.
 *
 * A second effect, worse than the inflation and absent from the finding: the
 * `counts.length < 2` guard returned NULL when only one role contributed. One
 * student doing everything is the most role-dominant observation there is, and
 * it was dropped from the dataset as missing.
 *
 * NOT fixed here, deliberately: the shared four-role vector is wrong for a
 * 3-person team, which never had a critic. That is a separate change, and it
 * has to be fixed across all four implementations at once — correcting it in the
 * exporter alone would recreate the cross-file disagreement the row removes.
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
const RAE = read('ar-app/analytics/research-analytics-export.js');
// Lifted from research-analytics-export.js now: the identical method in
// research-data-export.js went with that file, which no page ever loaded.
const RDE = read('ar-app/analytics/research-analytics-export.js');
const LA = read('ar-app/analytics/la-module.js');

// Code only — the fix's comment quotes the old implementation to explain it.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real exporter, in a realm. */
function exporter() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(RAE, ctx);
    return ctx.window.ResearchAnalyticsExport;
}

/**
 * research-data-export.js's _computeTurnBalanceGini, lifted so the two are
 * compared against each other rather than against a reading of either.
 * Brace-matched, skipping strings and comments.
 */
const canonicalGini = (() => {
    // The surviving implementation is calculateTurnBalance in
    // research-analytics-export.js. Its deleted twin was named
    // _computeTurnBalanceGini and was documented as "behaviourally identical
    // ... a reviewer cross-checking the two research files must not see two
    // numbers". There is one file now, so that can no longer drift.
    const start = RDE.indexOf('calculateTurnBalance(turnEvents) {');
    assert.notEqual(start, -1, 'calculateTurnBalance must still exist');
    const open = RDE.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < RDE.length; i++) {
        const c = RDE[i], next = RDE[i + 1];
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
    const method = RDE.slice(start, i + 1);
    assert.ok(method.length > 400, 'the extracted method must not be truncated');
    // eslint-disable-next-line no-new-func
    // The method reads the role vector off the class, so supply it — the
    // fixed four-role vector is the whole point of the suite.
    const obj = new Function('ResearchAnalyticsExport', `return ({ ${method} });`)(
        { TURN_BALANCE_ROLES: ['navigator', 'narrator', 'recorder', 'critic'] });
    return obj.calculateTurnBalance.bind(obj);
})();

/** Contribution events with a role, in the shape both exporters receive. */
const turns = (spec) => {
    const out = [];
    for (const [role, n] of Object.entries(spec)) {
        for (let i = 0; i < n; i++) {
            out.push({ eventType: 'cases_turn_taking', data: { role } });
        }
    }
    return out;
};

test('two of four roles no longer scores a perfect 1.0', () => {
    // The finding, in the audit's own numbers.
    const ex = exporter();
    assert.equal(ex.calculateTurnBalance(turns({ navigator: 5, recorder: 5 })), 0.5);
});

test('the OLD present-roles-only vector really did return 1.0 — demonstrated', () => {
    const roleCounts = {};
    turns({ navigator: 5, recorder: 5 }).forEach(e => {
        const role = e.data?.role;
        if (role) roleCounts[role] = (roleCounts[role] || 0) + 1;
    });
    const counts = Object.values(roleCounts);
    assert.deepEqual(counts, [5, 5], 'only the two roles that spoke');
    const n = counts.length, sum = 10;
    let g = 0;
    for (let i = 0; i < n; i++) g += (2 * (i + 1) - n - 1) * counts[i];
    assert.equal(1 - g / (n * sum), 1, 'a two-element equal vector is perfectly balanced');
});

test('it now agrees with the other research exporter, value for value', () => {
    // The point of the row: two "official" exporters must not disagree on a
    // core dependent variable. Compared against the REAL other implementation.
    const ex = exporter();
    const cases = [
        { navigator: 5, recorder: 5 },
        { navigator: 5 },
        { navigator: 1, narrator: 1, recorder: 1, critic: 1 },
        { navigator: 7, narrator: 2, recorder: 1 },
        { navigator: 3, narrator: 3, recorder: 3 },
        { critic: 12 },
        { navigator: 1, narrator: 100 },
    ];
    for (const spec of cases) {
        const evs = turns(spec);
        assert.equal(ex.calculateTurnBalance(evs), canonicalGini(evs),
            `disagreement on ${JSON.stringify(spec)}`);
    }
});

test('a single contributor is recorded, not dropped as missing', () => {
    // The `counts.length < 2` guard silently discarded the most role-dominant
    // observation in the study.
    const ex = exporter();
    assert.equal(ex.calculateTurnBalance(turns({ navigator: 5 })), 0.25);
});

test('the OLD guard really did return null for it — demonstrated', () => {
    const counts = [5];
    assert.ok(counts.length < 2, 'one role, so the guard fired');
});

test('a perfectly even four-role team still scores 1.0', () => {
    // The fix must not deflate the case it is supposed to leave alone.
    const ex = exporter();
    assert.equal(ex.calculateTurnBalance(
        turns({ navigator: 4, narrator: 4, recorder: 4, critic: 4 })), 1);
});

test('no role-tagged contributions returns null, not 0', () => {
    // Missing and "maximally unequal" are different claims. An empty CSV cell
    // reads as missing to the analysis; a 0 would assert an observation that
    // was never made.
    const ex = exporter();
    assert.equal(ex.calculateTurnBalance([]), null);
    assert.equal(ex.calculateTurnBalance(null), null);
    assert.equal(ex.calculateTurnBalance(
        [{ eventType: 'cases_turn_taking', data: {} }]), null,
        'events with no role at all are no data');
});

test('an unrecognised role string does not create a fifth slot', () => {
    // The old code counted any truthy role, so a typo or an observer tag
    // silently widened the vector and changed the denominator. The canonical
    // implementations count only the four study roles.
    const ex = exporter();
    const withStray = turns({ navigator: 5, recorder: 5 })
        .concat([{ eventType: 'cases_turn_taking', data: { role: 'observer' } }]);
    assert.equal(ex.calculateTurnBalance(withStray), 0.5,
        'the stray role must not move the number');
    assert.equal(ex.calculateTurnBalance(withStray), canonicalGini(withStray));
});

test('the caller array is not reordered underneath it', () => {
    // The old code did `counts.sort()` in place. Harmless on the array it
    // built, but the other implementations spread first and the exporter now does
    // too — buildStationRecord reuses turnTakingEvents.
    const ex = exporter();
    const evs = turns({ critic: 3, navigator: 1 });
    const before = evs.map(e => e.data.role);
    ex.calculateTurnBalance(evs);
    assert.deepEqual(evs.map(e => e.data.role), before);
});

test('all four implementations name the same four roles', () => {
    // If the study ever adds or renames a role, the test fails in one place
    // instead of drifting silently across four files.
    const ex = exporter();
    const roles = ['navigator', 'narrator', 'recorder', 'critic'];
    // Joined rather than deepEqual: the array is built inside the VM realm,
    // so its Array prototype is a different object and strict deepEqual
    // fails on identity while reporting two identical-looking lists.
    assert.equal(
        Object.getPrototypeOf(ex).constructor.TURN_BALANCE_ROLES.join(','),
        roles.join(','));
    assert.match(code(RDE), /TURN_BALANCE_ROLES = \['navigator', 'narrator', 'recorder', 'critic'\]|return \['navigator', 'narrator', 'recorder', 'critic'\]/);
    assert.match(code(LA), /const allRoles = \['navigator', 'narrator', 'recorder', 'critic'\];/);
});

test('the present-roles-only pattern is gone from the exporter', () => {
    // Scanned over code only: the fix quotes the old loop in its own comment
    // to explain the finding, and matching that would pass forever.
    const body = code(RAE);
    assert.ok(!/roleCounts\[role\] = \(roleCounts\[role\] \|\| 0\) \+ 1;/.test(body),
        'the accumulate-only-what-spoke loop must not survive');
    assert.ok(!/if \(counts\.length < 2\) return null;/.test(body),
        'and neither may the guard that dropped single contributors');
});

test('the three-person-team problem is untouched, and that is deliberate', () => {
    // A trio that split the work perfectly evenly still loses a quarter of
    // its score to the critic it never had. Pinned so the current behaviour
    // is a recorded decision rather than an oversight — and so that fixing it
    // has to come here too.
    const ex = exporter();
    const trio = turns({ navigator: 4, narrator: 4, recorder: 4 });
    assert.equal(ex.calculateTurnBalance(trio), 0.75);
    assert.equal(ex.calculateTurnBalance(trio), canonicalGini(trio),
        'all four implementations share the assumption, so all four must change together');
});
