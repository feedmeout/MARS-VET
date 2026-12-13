/**
 * An earlier fix's bug, still alive on the student shell.
 *
 * The fix corrected the AR page: RashomonNarrative sized its role set from
 * window.app._getTeamSize(), scene-viewer.html loads no app.js, and a
 * three-member team was graded against a Critic it never had — completeness
 * capped at 75%, isComplete false forever, and the writing prompt telling the
 * team to collect the missing viewpoint from a teammate who does not exist.
 * scene-viewer now passes TeamSize.forGating(), under a comment saying
 * completeness "asks 'can the perspective ever arrive?', which is a GATE, so
 * it takes presence".
 *
 * index.html kept the other resolution. _rashomonOptions() omitted teamSize,
 * so the engine fell back to window.app._getTeamSize() — which since
 * earlier fixes is CAPACITY, the maxSize whichever student opened the app
 * first happened to declare.
 *
 * The two answers differ for a shape the repo documents by name: a team
 * declared maxSize 4 with three students on it and no teacher roster.
 * MEASURED against the real TeamSize module for exactly that team:
 *
 *   capacity('T1')          4     <- what the shell fed RashomonNarrative
 *   forGating(null, 'T1')   3     <- what the AR page and the role picker use
 *   usesStandaloneCritic    false <- the picker refuses to seat a Critic
 *
 * So the same page refused the seat and then graded against it. On the shell —
 * the only surface with a share button — completeness stuck at 75%, and
 * story_completeness in the rashomon_sharing export, which is written only
 * from the shell, topped out at 0.75 for a team that had shared everything it
 * had. The same team read 100% on scene-viewer at the same moment.
 *
 * forGating is not "re-normalise to whoever showed up": it takes the teacher's
 * roster when there is one and falls back to capacity when presence is
 * unknowable, so an absent teammate on a rostered team still counts against
 * the team. Only a seat nobody was ever assigned to stops being demanded.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const SV = read('ar-app/scene-viewer.html');
const TEAM_SIZE_SRC = read('ar-app/js/team-size.js');
const RASH_SRC = read('ar-app/js/rashomon-narrative.js');

// ── the divergence, measured against the real resolver ──────────────────────

/**
 * The real TeamSize module over one team shape.
 * @param {object} team what TeamManager.getTeamById returns
 * @param {object} blob the stored team blob
 */
function teamSize(team, blob) {
    const KEY = (TEAM_SIZE_SRC.match(/STORAGE_KEY = '([^']+)'/) || [])[1];
    assert.ok(KEY, 'team-size.js no longer names its storage key');
    const store = { [KEY]: JSON.stringify(blob) };
    const ctx = {
        console: { warn() {}, log() {} }, JSON, Math, Number, Array, Object, isFinite, parseInt,
        localStorage: { getItem: (k) => store[k] || null, setItem: () => {} },
        TeamManager: { getTeamById: () => team },
        module: undefined,
    };
    ctx.window = ctx; ctx.global = ctx;
    vm.createContext(ctx);
    vm.runInContext(TEAM_SIZE_SRC, ctx);
    return ctx.window.TeamSize;
}

/** Three students, a seat declared for a fourth, no teacher roster. */
const THREE_OF_FOUR = () => teamSize(
    { id: 'T1', maxSize: 4, roster: [] },
    { teamId: 'T1', teamMaxSize: 4, teamMembers: ['a', 'b', 'c'] });

// Updated when four roles came to every team. The cases below pinned the
// rule that ran a team of three without a Critic; a team of three now seats
// one student on Navigator+Narrator and keeps the Critic seat, so the picker
// seats a Critic and the three students' story completes with four roles.

test('capacity and presence really do disagree for a 3-of-4 team', () => {
    const TS = THREE_OF_FOUR();
    assert.equal(TS.capacity('T1'), 4);
    assert.equal(TS.forGating(null, 'T1'), 3);
    assert.equal(TS.usesStandaloneCritic(null, 'T1'), true,
        'a team of three seats the Critic on its own (the pair is Navigator+Narrator)');
});

test('and agree wherever the seat is real', () => {
    // A team the teacher rostered for four, three joined so far: the fourth
    // student exists, so the Critic is still owed and both answers say 4.
    const rostered = teamSize(
        { id: 'T1', maxSize: 4, roster: ['a@x', 'b@x', 'c@x', 'd@x'] },
        { teamId: 'T1', teamMaxSize: 4, teamMembers: ['a', 'b', 'c'], teamRosterSize: 4 });
    assert.equal(rostered.forGating(null, 'T1'), 4, 'an absent rostered teammate still counts');
    assert.equal(rostered.usesStandaloneCritic(null, 'T1'), true);

    // And a team honestly declared as three.
    const three = teamSize(
        { id: 'T1', maxSize: 3, roster: [] },
        { teamId: 'T1', teamMaxSize: 3, teamMembers: ['a', 'b', 'c'] });
    assert.equal(three.capacity('T1'), 3);
    assert.equal(three.forGating(null, 'T1'), 3);
});

// ── the engine, given each answer ───────────────────────────────────────────

/**
 * Objects that came out of the vm realm are not reference-equal to the outer
 * realm's Array/Object prototypes, and assert.deepEqual checks that. A JSON
 * round-trip compares the values, which is what the assertions below are about.
 */
const plain = (v) => JSON.parse(JSON.stringify(v));

/** RashomonNarrative running, initialised the way a page initialises it. */
function story(options) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, JSON, Array, Object, String, Number, Set, Map, Date, isFinite,
        setTimeout: () => 0, clearTimeout: () => {},
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        document: { addEventListener() {}, dispatchEvent: () => true, getElementById: () => null },
        addEventListener() {}, dispatchEvent: () => true,
        localStorage: { getItem: () => null, setItem: () => {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(RASH_SRC, ctx);
    const R = ctx.window.RashomonNarrative;
    R.init({ id: 'hvac-refrigeration-01', locations: [{}] }, 'navigator', 0, options);
    return R;
}

test('three students who share everything reach a complete story', () => {
    // The pair-holder shares both of its roles (app.js markInfoShared marks
    // every held role), the other two share the Recorder and the Critic.
    const R = story({ teamId: 'T1', sessionNumber: 1, teamSize: 3 });
    ['navigator', 'narrator', 'recorder', 'critic'].forEach((r) => R.markPerspectiveShared(r, 'described_it'));
    const c = R.getStoryCompleteness();
    assert.equal(c.percentage, 100);
    assert.deepEqual(plain(c.missingRoles), []);
    assert.equal(c.isComplete, true);
});

test('sized by capacity, the same team could never finish — the finding', () => {
    // Demonstrated against the real engine rather than asserted: sizing by capacity is
    // exactly what index.html did before the fix.
    const R = story({ teamId: 'T1', sessionNumber: 1, teamSize: 4 });
    ['navigator', 'narrator', 'recorder'].forEach((r) => R.markPerspectiveShared(r, 'described_it'));
    const c = R.getStoryCompleteness();
    assert.equal(c.percentage, 75);
    assert.deepEqual(plain(c.missingRoles), ['critic']);
    assert.equal(c.isComplete, false);
    // And the student-facing consequence: the partial prompt, naming a seat
    // the app itself refuses to let anyone claim.
    const prompt = R.getWritingPrompt('en');
    assert.match(prompt, /critic/i, 'setup: the partial prompt names the missing role');
});

// ── the shell now asks the same question the AR page asks ───────────────────

test('_rashomonOptions passes a gating size', () => {
    const at = APP.indexOf('_rashomonOptions() {');
    assert.notEqual(at, -1, '_rashomonOptions is gone — re-point this test');
    const body = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(body, /teamSize:/, 'teamSize must be passed, not left to the callee');
    assert.match(body, /TeamSize\.forGating\(null, this\.teamId\)/,
        'and it must be the GATING size, the one scene-viewer and the picker use');
    assert.match(body, /_getTeamSize\(\)/,
        'with the old resolution as the fallback for a page without TeamSize');
});

test('the two surfaces now resolve it the same way', () => {
    // The divergence was the bug. Pin that both sides still name forGating,
    // so a future change to one has to notice the other.
    assert.match(SV, /window\.TeamSize\s*\n?\s*\? window\.TeamSize\.forGating\(null, gateTeamId\)/,
        'scene-viewer must still size the story by presence');
    const at = APP.indexOf('_rashomonOptions() {');
    assert.match(APP.slice(at, APP.indexOf('\n    }', at)), /forGating/);
});

test('the capacity docstring no longer claims completeness', () => {
    // It listed "RashomonNarrative completeness" among the scoring consumers,
    // which is what made the shell's resolution look deliberate.
    const at = APP.indexOf('_getTeamSize() {');
    const doc = APP.slice(Math.max(0, at - 1400), at);
    assert.ok(!/RashomonNarrative completeness\) reads it/.test(doc),
        'the stale claim is back — completeness is a gate now');
    assert.match(doc, /moved to presence with the rest of the gates/,
        'and the move has to stay written down where the old claim was');
});

test('scoring consumers still take capacity', () => {
    // The fix must not have turned _getTeamSize into presence. cases-framework
    // integration requirements and turn balance must still count an absent
    // teammate against the team.
    const at = APP.indexOf('_getTeamSize() {');
    const body = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(body, /TeamSize\.capacity\(this\.teamId\)/);
});
