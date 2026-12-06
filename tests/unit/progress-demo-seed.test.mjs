/**
 * The student progress page was empty in the public demo.
 *
 * Growth showed all four competency bars at 0%/"Beginner" with all six
 * achievements locked; Journey showed only "Start a scenario to begin your
 * journey!".
 *
 * UNLIKE ITS SIBLING ROWS, THE DEFECT WAS NOT FLAG PLUMBING. One sibling was a key and
 * medium mismatch and the other a missing ?demo on an iframe — both had a seed that
 * simply never ran. A case-insensitive search of student-progress.html for
 * "demo" returned ZERO matches: the page had no demo path at all, so the
 * data had to be authored.
 *
 * Seeded at the DATA layer, not the render layer. Everything on both tabs is
 * derived from four function-locals, so replacing them lets the real
 * updateCompetencies / renderChapters / updateAchievements run exactly as
 * they do for a real student. The demo therefore exercises the shipping code
 * instead of a parallel set of painted values that could drift from it — and
 * the seed cannot reach localStorage, Firestore or the research export,
 * which matters on a project that already had to purge leaked mock teams
 *.
 *
 * The VALUES are illustrative and are the one thing here an owner may want to
 * tune; the tests below pin their SHAPE and their safety, not the specific
 * numbers, so tuning them does not break the suite.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'student-progress.html'), 'utf8');
const DEMO = readFileSync(resolve(repo, 'ar-app', 'demo.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function fnSource(name) {
    const at = SRC.indexOf('function ' + name + '(');
    assert.notEqual(at, -1, name + ' not found — renamed?');
    const open = SRC.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < SRC.length; i++) {
        const c = SRC[i], next = SRC[i + 1];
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
    assert.equal(depth, 0, name + ' braces did not balance');
    const out = SRC.slice(at, i + 1);
    assert.ok(out.length > 60, name + ' extracted suspiciously short');
    return out;
}

/** Run a lifted function with a controlled context. */
function runFn(name, ctxExtra = {}) {
    const ctx = {
        Date, Set, Math, JSON, Array, Object, String, Number, Boolean, Error,
        console: { log() {}, warn() {} },
        ...ctxExtra,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fnSource(name) + '\nvar __out = ' + name + '();', ctx);
    return ctx.__out;
}

const seed = () => runFn('buildProgressDemoData');

// ---------------------------------------------------------------------------
// The flag.
// ---------------------------------------------------------------------------

test('the demo session is detected', () => {
    const on = runFn('isProgressDemoMode', {
        sessionStorage: { getItem: (k) => (k === 'marsvet-demo-mode' ? '1' : null) },
    });
    assert.equal(on, true);
});

test('a normal session is not', () => {
    // A real student must never see fabricated progress.
    const off = runFn('isProgressDemoMode', { sessionStorage: { getItem: () => null } });
    assert.equal(off, false);
});

test('it uses the same key demo.html actually sets', () => {
    // The sibling row was entirely a key+medium mismatch. Read both ends.
    assert.match(DEMO, /sessionStorage\.setItem\('marsvet-demo-mode','1'\)/);
    assert.match(code(fnSource('isProgressDemoMode')),
        /sessionStorage\.getItem\('marsvet-demo-mode'\) === '1'/);
});

test('unavailable storage is not fatal', () => {
    const off = runFn('isProgressDemoMode', {
        sessionStorage: { getItem: () => { throw new Error('unavailable'); } },
    });
    assert.equal(off, false);
});

// ---------------------------------------------------------------------------
// The seed's shape — what the render path requires.
// ---------------------------------------------------------------------------

test('the seed returns all four locals the page derives from', () => {
    const s = seed();
    for (const k of ['evidence', 'grades', 'completedSet', 'inProgress']) {
        assert.ok(k in s, 'missing ' + k);
    }
});

test('completedSet is a Set, as the real path builds', () => {
    // `new Set(completedSet)` and `.has()` are used downstream; an array
    // would silently produce an empty journey.
    const s = seed();
    assert.ok(s.completedSet instanceof Set);
    assert.ok(s.completedSet.size > 0);
});

test('Journey gets both completed and in-progress chapters', () => {
    // The finding exactly: the tab showed only its empty state. It needs entries,
    // and showing both states is what makes the tab legible.
    const s = seed();
    assert.ok(s.evidence.length > 0, 'completed chapters come from evidence');
    assert.ok(s.inProgress.length > 0, 'and at least one open run');
});

test('evidence carries the fields the derivations read', () => {
    // scenarioId keys the chapter, wordCount feeds the KPI and competencies,
    // timestamp orders the journey. A missing one degrades silently.
    for (const r of seed().evidence) {
        assert.equal(typeof r.scenarioId, 'string');
        assert.ok(r.scenarioId.length > 0);
        assert.equal(typeof r.wordCount, 'number');
        assert.ok(r.wordCount > 0);
        assert.equal(typeof r.timestamp, 'number');
    }
});

test('grades carry a storyImpact the quote bank knows', () => {
    // renderChapters looks the bucket up; an unknown one renders no quote.
    const known = new Set(['excellent', 'good', 'adequate', 'needs_work']);
    const g = seed().grades;
    assert.ok(g.length > 0);
    for (const x of g) assert.ok(known.has(x.storyImpact), 'unknown bucket: ' + x.storyImpact);
});

test('every graded scenario is one the journey actually contains', () => {
    // A grade for a scenario with no chapter would compute into the stats
    // while being invisible on the page.
    const s = seed();
    // Grades key by `scenario` — the field renderChapters/renderFeedback
    // actually look up. (The seed once wrote `scenarioId` here, which the
    // grade readers never matched, so the demo's story-impact quotes and
    // grade-derived bars silently never rendered.)
    const known = new Set([...s.completedSet, ...s.evidence.map(r => r.scenarioId)]);
    for (const g of s.grades) assert.ok(known.has(g.scenario), 'orphan grade: ' + g.scenario);
});

test('the in-progress run is NOT also marked completed', () => {
    // renderChapters would show it twice, in contradictory states.
    const s = seed();
    for (const c of s.inProgress) {
        assert.ok(!s.completedSet.has(c.scenario), c.scenario + ' is both open and done');
        assert.ok(!s.evidence.some(r => r.scenarioId === c.scenario));
    }
});

test('the values are mid-range, not a perfect score', () => {
    // Deliberate: top marks everywhere oversell what the rubric asks for.
    // Asserted as a range so the numbers stay tunable.
    const g = seed().grades;
    const ii = g.map(x => x.infoIntegration).filter(n => typeof n === 'number');
    assert.ok(ii.length > 0, 'grades should carry infoIntegration');
    assert.ok(Math.max(...ii) < 100, 'a demo should not show a perfect score');
    assert.ok(Math.min(...ii) > 40, 'nor look like the empty state it replaces');
});

test('the journey is stable across loads', () => {
    // Timestamps are fixed offsets from now, so ordering does not shuffle
    // between renders.
    const a = seed(), b = seed();
    assert.equal(a.evidence.map(r => r.scenarioId).join(','),
                 b.evidence.map(r => r.scenarioId).join(','));
    const spread = a.evidence.map(r => r.timestamp);
    assert.ok(new Set(spread).size === spread.length, 'entries need distinct dates');
});

// ---------------------------------------------------------------------------
// Safety — the reason the function-local seed was chosen.
// ---------------------------------------------------------------------------

test('the seed writes nothing anywhere', () => {
    // The whole point of seeding function-locals. The fix had to purge mock
    // teams that leaked into real data; the seed must not be able to.
    const src = code(fnSource('buildProgressDemoData'));
    for (const forbidden of ['localStorage', 'sessionStorage', 'setItem',
                             'firebase', 'firestore', 'fetch']) {
        assert.ok(!new RegExp(forbidden, 'i').test(src),
            'the seed must not touch ' + forbidden);
    }
});

test('it is applied behind the flag, before the derivations', () => {
    const src = code(SRC);
    assert.match(src, /if \(isProgressDemoMode\(\)\) \{/);
    const iSeed = src.indexOf('if (isProgressDemoMode())');
    // Anchored on the declaration, not on its argument. The Week-0
    // practice split changed `new Set(completedSet)` to a filtered build;
    // the test is about ORDERING, so it should not care how the set is
    // populated, only that it is populated after the seed lands.
    const iDerive = src.indexOf('const completedScenarios = new Set(');
    assert.ok(iSeed !== -1 && iDerive !== -1 && iSeed < iDerive,
        'the seed must land before anything is derived from it');
});

test('the locals it replaces are actually reassignable', () => {
    // `const evidence` would throw at runtime and take the whole page down —
    // strictly worse than the empty tabs being fixed.
    const src = code(SRC);
    assert.match(src, /let evidence = \(LB &&/);
    assert.match(src, /let inProgress = \[\];/);
    assert.match(src, /let grades = \[\];/);
    assert.match(src, /let completedSet = new Set\(\);/);
});

test('the real render path is untouched', () => {
    // The seed exists so the render calls run normally; if the row had painted
    // values instead, the calls would have been bypassed.
    const src = code(SRC);
    assert.match(src, /updateCompetencies\(grades, totalWords, evidence\)/);
    assert.match(src, /renderChapters\(chapters, grades\)/);
    // A later fix dropped the third argument. `updateAchievements` took
    // `grades` to decide three tiles (Team Player, On Target, Vocabulary
    // Master); all three tested a store with no writer, so none could ever
    // unlock for a real student, and all three were removed. The demo seeded
    // `grades` and therefore showed them unlocking — which is why nobody
    // noticed. What the test is FOR is unchanged: the seed must drive the
    // real render path rather than paint values over it.
    assert.match(src, /updateAchievements\(totalScenarios, totalWords\)/);
    assert.ok(!/updateAchievements\([^)]*grades/.test(src),
        'a grades-driven achievement is one that can never unlock — see Y');
});

test('the empty state still exists for real students', () => {
    // A student with no scenarios must still get the prompt and its CTA.
    const src = code(SRC);
    assert.match(src, /if \(chapters\.length === 0\)/);
    assert.match(src, /progress\.empty\.journey/);
});
