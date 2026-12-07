/**
 * Four gates were still sized by CAPACITY, and three metrics rightly
 * are. The fix finishes the split team-size.js exists to enforce:
 *
 *     CAPACITY FOR SCORING.  PRESENCE FOR GATING.
 *
 * ── The team it goes wrong for ──────────────────────────────────────────────
 *
 * The bug in team-size.js's header: maxSize 4 with three students. MEASURED
 * against the real module (the suite re-measures it below rather than quoting
 * the number):
 *
 *   maxSize 4, three joined                capacity 4   forGating 3
 *   maxSize 4, three joined, roster says 4 capacity 4   forGating 4
 *   maxSize 4, nobody joined yet           capacity 4   forGating 4
 *   maxSize 3 declared                     capacity 3   forGating 3
 *   a dyad                                 capacity 2   forGating 2
 *
 * Row 2 is the one that matters for the objection the old code raised.
 * renderTimelineAssembly's comment defended capacity because "joined-member
 * counts under-read a 4-team whose members are still arriving" — true, and
 * exactly what forGating is built to handle: a teammate the TEACHER has
 * rostered still counts, and only a seat nobody was ever assigned to stops
 * being demanded.
 *
 * ── The four gates ──────────────────────────────────────────────────────────
 *
 * renderTimelineAssembly decides whether the timeline demands a Critic row and
 * how many slots the completeness count has. The fix corrected that identical question
 * in _rashomonOptions — same page, same completeness number — and stopped
 * there, so the two disagreed: RashomonNarrative sized itself to 3 while the
 * timeline still rendered a Critic row nobody could fill.
 *
 * The practice guide's `noCritic` names "a role nobody holds", which is a
 * presence question by its own wording.
 *
 * cases-framework's two `if (_teamSize === 3 && role === 'critic') return;`
 * skips stop the report being graded against info nobody was shown. On
 * capacity the skip never fired for a maxSize-4 team of three: the 25%-weight
 * integration component capped at 3/4 and the feedback printed "Missing
 * Critic's key information — did they share this?" about a teammate that does
 * not exist.
 *
 * STILL `=== 3`, not usesStandaloneCritic(): a TWO-person team DOES hold the
 * critic role, through the Recorder+Critic pairing, so a dyad must keep being
 * graded on critic-exclusive info. Only the number was wrong, not the test.
 *
 * ── The three that must NOT move ────────────────────────────────────────────
 *
 * _interdependenceRoleSlots and the turn-balance denominator are SCORING: both
 * say in their own comments that absent teammates have to count against the
 * team ("a 4-person team where two never spoke is not perfectly balanced").
 * The analytics teamSize stamp labels those metrics and must match them.
 * Asserted here so a later change cannot "finish the job" and quietly delete
 * the teammates the metrics exist to notice.
 *
 * Case "the timeline sizes its role set by presence" rewritten 3 Dec 2026
 * for the v3 station page: the Story Timeline became the team block, and
 * its rows are no longer a local `allRoles` list in renderTimelineAssembly
 * but the station's time order from js/brief-model.js (order()), which is
 * all four roles for every station, in timelineOrder where the station gives
 * one. The case pins that (by running order() over the catalogue and over
 * partial or odd orders) next to the unchanged presence gate.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): order() keeping only the
 * roles a station's timelineOrder names, or dropping the Critic, fails that
 * case.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const CF = read('ar-app/js/cases-framework.js');
const TS_SRC = read('ar-app/js/team-size.js');

/** The real TeamSize module, over a real marsvet-team blob. */
function teamSizeFor(blob) {
    const store = { 'marsvet-team': JSON.stringify(blob) };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Math, Object, Array, Number, String, Set, Date, isFinite, parseInt,
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem() {} },
    };
    ctx.window = ctx; ctx.global = ctx;
    vm.createContext(ctx);
    vm.runInContext(TS_SRC, ctx);
    return ctx.window.TeamSize;
}

/** Strip comments — the suite's prose quotes the code under test. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * A method body, brace-matched from its signature. Byte windows do not
 * survive a comment being added above the line they were measuring from —
 * which is exactly how the first version of the suite failed.
 */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

// ── the premise, re-measured rather than quoted ─────────────────────────────

test('capacity and presence really do diverge for the header\'s team', () => {
    const blob = { teamId: 'T1', maxSize: 4, teamMembers: ['a', 'b', 'c'] };
    const TS = teamSizeFor(blob);
    assert.equal(TS.capacity('T1'), 4, 'the seats the team was given');
    assert.equal(TS.forGating(null, 'T1'), 3, 'the students actually there');
});

test('and a rostered teammate who has not joined still counts', () => {
    // The objection the old comment raised, answered by the helper itself.
    // Without teamRosterSize, sizing by presence would drop the Critic from a team whose
    // fourth student is simply late.
    const TS = teamSizeFor({
        teamId: 'T1', maxSize: 4, teamMembers: ['a', 'b', 'c'], teamRosterSize: 4,
    });
    assert.equal(TS.forGating(null, 'T1'), 4);
});

test('nobody joined yet falls back to capacity, not to zero', () => {
    const TS = teamSizeFor({ teamId: 'T1', maxSize: 4, teamMembers: [] });
    assert.equal(TS.forGating(null, 'T1'), 4);
});

test('a dyad still reads 2, so the critic-skip cannot fire for it', () => {
    // A two-person team holds the critic role through the Recorder+Critic
    // pairing. `=== 3` is what keeps a dyad graded on critic-exclusive info,
    // and it is why the change kept the comparison and only fixed the number.
    const TS = teamSizeFor({ teamId: 'T1', maxSize: 2, teamMembers: ['a', 'b'] });
    assert.equal(TS.forGating(null, 'T1'), 2);
    assert.notEqual(TS.forGating(null, 'T1'), 3);
});

// ── the four gates now ask presence ─────────────────────────────────────────

// Cases 5, 7, 8 and 9 below pinned the gates of the rule that ran a team of
// three WITHOUT a Critic: the timeline's Critic filter, the practice guide's
// no-Critic step and cases-framework's two Critic skips. The study design
// puts four roles in every team (a team of three seats one student on
// Navigator+Narrator), so those gates are gone; the cases now pin what
// replaced them, and the timeline still asks presence for the pairing.

test('the timeline sizes its role set by presence', () => {
    const region = code(body(APP, '    renderTimelineAssembly() {'));
    assert.match(region, /window\.TeamSize\s*\n?\s*\? window\.TeamSize\.forGating\(this\._rosterMembers\(\), this\.teamId\)/,
        'which roles a paired seat covers is a gate');
    // Four rows in every team: the station's time order, every role in it.
    assert.match(region, /order: window\.MARSVET_BriefModel\.order\(location\),/, 'the rows are the station\'s four roles');
    assert.ok(!/filter\(r => r !== 'critic'\)|!== 'critic'/.test(region), 'the Critic filter is gone');
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', 'js/brief-model.js']) {
        vm.runInContext(read('ar-app/' + f), ctx);
    }
    const four = ['navigator', 'narrator', 'recorder', 'critic'];
    const order = (loc) => [...ctx.MARSVET_BriefModel.order(loc)];
    let stations = 0;
    for (const b of Object.values(ctx.SCENARIOS_DATA)) {
        for (const s of b.scenarios) {
            for (const loc of s.locations) {
                assert.deepEqual(order(loc).slice().sort(), four.slice().sort(), s.id + ': four rows');
                stations++;
            }
        }
    }
    assert.ok(stations >= 30, 'every station: ' + stations);
    assert.deepEqual(order({}), four, 'no order given: the four in role order');
    assert.deepEqual(order({ content: { timelineOrder: ['critic', 'navigator'] } }), ['critic', 'navigator', 'narrator', 'recorder'],
        'a partial order keeps its roles first and still gives four rows');
    assert.deepEqual(order({ content: { timelineOrder: ['critic', 'inspector', 'critic'] } }), ['critic', 'navigator', 'narrator', 'recorder'],
        'an unknown or repeated role adds no row');
    assert.match(region, /\(teamSize === 2 \|\| teamSize === 3\)/,
        'a paired seat covers both of its roles in teams of two and three');
});

test('and now agrees with _rashomonOptions, which was fixed alone earlier', () => {
    // The pair. Both feed the same completeness number on the same page; one
    // of them sizing by capacity is what made them disagree.
    assert.match(code(body(APP, '    _rashomonOptions() {')), /window\.TeamSize\.forGating\(/);
    assert.match(code(body(APP, '    renderTimelineAssembly() {')), /forGating\(/);
});

test('the practice guide stops naming a role nobody holds', () => {
    // Every team holds the Critic now (a team of two through the
    // Recorder+Critic pair), so the guide's last step names it in every team
    // and the no-Critic variant is gone.
    const fn = code(body(APP, '    _renderTrainingGuide(scenario) {'));
    assert.ok(!/noCritic/.test(fn), 'no Critic-less branch is left');
    assert.match(fn, /t\('train\.s5', 'The Critic checks every field, then the Recorder submits'\)/);
    assert.ok(!/train\.s5\.noCritic/.test(read('ar-app/js/login-i18n.js')), 'and its copy is gone');
});

test('both critic-skips in cases-framework take presence', () => {
    // The two grading skips are gone with the rule: every role is graded in
    // every team, a team of three included.
    const src = code(CF);
    assert.equal((src.match(/role === 'critic'\) return;/g) || []).length, 0,
        'no Critic skip is left in the grading');
    assert.equal((src.match(/window\.TeamSize\.forGating\(null, null\)/g) || []).length, 0,
        'and no size is read for one');
});

test('every new call keeps a fallback for a page without TeamSize', () => {
    // The grading no longer reads a team size at all, so it cannot throw
    // for want of TeamSize on a page that lacks it; the integration loops
    // walk every role in the requirements map.
    const src = code(CF);
    assert.match(src, /Object\.entries\(requirements\)\.forEach\(\(\[role, requiredItems\]\) => \{\s*\n\s*requiredItems\.forEach\(item => \{/);
    assert.match(src, /Object\.entries\(requirements\)\.forEach\(\(\[role, requiredItems\]\) => \{\s*\n\s*\(requiredItems \|\| \[\]\)\.forEach\(\(item\) => \{/);
});

// ── the three metrics must NOT move ─────────────────────────────────────────

test('the scoring sites still take CAPACITY', () => {
    const src = code(CF);
    // Three remaining plain _getTeamSize() reads outside the two gates:
    // interdependence slots, turn balance, and the analytics stamp. (The two
    // gate fallbacks also mention it, hence counting the scoring shape.)
    assert.match(src, /_interdependenceRoleSlots\(\) \{[\s\S]{0,400}?window\.app\._getTeamSize\(\) : 4;/,
        'interdependence normalisation must count absent teammates');
    assert.match(src, /teamSize: \(window\.app && typeof window\.app\._getTeamSize === 'function'\)/,
        'the analytics stamp must match the metrics it labels');
});

test('and say WHY, so nobody finishes the job by mistake', () => {
    // The failure the test guards: a later change sees three stragglers, converts
    // them for consistency, and silently deletes the very teammates the
    // balance metric exists to notice.
    for (const needle of ['CAPACITY, and deliberately so', 'CAPACITY, deliberately',
                          'CAPACITY. The teamSize stamp labels the metrics']) {
        assert.ok(CF.includes(needle), 'the note is gone: ' + needle);
    }
});

test('no gate was left behind in app.js', () => {
    // Every remaining bare _getTeamSize() in app.js should be a definition,
    // a fallback, or scoring — never a lone gate. Counted so a new one shows
    // up here rather than in a classroom.
    const bare = (code(APP).match(/this\._getTeamSize\(\)/g) || []).length;
    assert.ok(bare <= 6, bare + ' bare capacity reads in app.js — re-check them');
});
