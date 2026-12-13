/**
 * The AR view gated a four-person team at ONE.
 *
 * js/team-size.js states the rule plainly: CAPACITY FOR SCORING, PRESENCE FOR
 * GATING — and presence is deliberately max(joined, assigned-by-the-teacher),
 * because counting only who has joined so far deadlocked the role picker for
 * exactly the students it exists to serve.
 *
 * assigned() reads the roster off TeamManager. Only index.html loads
 * TeamManager. The decision gates — the discuss hold and the consensus
 * majority — run in scene-viewer.html, which does not. So on the one page
 * where the number is actually used, assigned() always returned null and
 * forGating() fell back to whoever had joined.
 *
 * Measured on a real four-seat team with all four students on the teacher's
 * roster and one of them first into the AR view, both readings taken from the
 * same device seconds apart:
 *
 *     index.html    present 1  assigned 4  capacity 4  ->  forGating 4
 *     scene-viewer  present 1  assigned -  capacity 4  ->  forGating 1
 *                                                          teamSize    1
 *
 * A consensus majority of one is not a team decision, and a discuss hold
 * sized for one student releases before the team has discussed. Being first
 * into the AR view is not a rare state — it is what happens every lesson.
 *
 * The blob already mirrors maxSize so capacity() can answer on that page.
 * The fix mirrors the roster size the same way, and assigned() gains the same
 * two-tier lookup capacity() has always had. Re-measured after: the viewer
 * answers 4, and the decision system with it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');
const VIEWER = read('ar-app/scene-viewer.html');

/**
 * Load team-size.js against a stub world. `withTeamManager: false` is the
 * scene viewer — the page that has none.
 */
function loadTeamSize(blob, withTeamManager, teamRecord) {
    const store = { 'marsvet-team': blob === null ? null : JSON.stringify(blob) };
    const ctx = {
        console, Object, Array, String, Number, JSON, Math, parseInt, isFinite,
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        module: undefined,
    };
    if (withTeamManager) {
        ctx.TeamManager = { getTeamById: () => teamRecord || null };
    }
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/team-size.js'), ctx, { filename: 'team-size.js' });
    return ctx.window.TeamSize;
}

// The state the probe reproduced: four on the roster, one joined, seats for 4.
const FOUR_SEAT_ONE_JOINED = {
    teamId: 'T001',
    teamMembers: [{ id: 's1' }],
    teamMaxSize: 4,
    teamRosterSize: 4,
};

test('the scene viewer gates a full-roster team at four, not one', () => {
    const TS = loadTeamSize(FOUR_SEAT_ONE_JOINED, false);   // no TeamManager
    assert.equal(TS.present(), 1, 'one student has actually joined');
    assert.equal(TS.assigned(), 4, 'and four are on the teacher\'s roster');
    assert.equal(TS.forGating(), 4, 'the gate counts the roster');
});

test('the shell and the viewer reach the same number', () => {
    const shell = loadTeamSize(FOUR_SEAT_ONE_JOINED, true,
        { id: 'T001', roster: ['a', 'b', 'c', 'd'], maxSize: 4, members: [{ id: 's1' }] });
    const viewer = loadTeamSize(FOUR_SEAT_ONE_JOINED, false);
    assert.equal(shell.forGating(), viewer.forGating(),
        'the same team must not be two different sizes on two pages');
    assert.equal(shell.assigned(), viewer.assigned());
});

test('the live roster still wins over the mirror when both exist', () => {
    // The mirror is a snapshot; TeamManager is live. If the teacher rosters a
    // fourth student while the shell is open, the live read must be preferred.
    const TS = loadTeamSize({ teamId: 'T001', teamRosterSize: 2 }, true,
        { id: 'T001', roster: ['a', 'b', 'c', 'd'] });
    assert.equal(TS.assigned(), 4);
});

test('a one-student roster is not inflated into a gate of two', () => {
    // No lower clamp, matching the live path: a gate that waits for someone
    // who is not on the roster is the deadlock team-size.js exists to avoid.
    const TS = loadTeamSize({ teamId: 'T9', teamRosterSize: 1, teamMembers: [{ id: 'x' }] }, false);
    assert.equal(TS.assigned(), 1);
    assert.equal(TS.forGating(), 1);
});

test('an over-long roster is still capped at a full team', () => {
    const TS = loadTeamSize({ teamId: 'T9', teamRosterSize: 9 }, false);
    assert.equal(TS.assigned(), 4);
});

test('junk in the mirror is unknowable, not a number', () => {
    for (const v of [null, undefined, 0, -3, 'four', {}, NaN]) {
        const TS = loadTeamSize({ teamId: 'T9', teamRosterSize: v }, false);
        assert.equal(TS.assigned(), null, `teamRosterSize=${JSON.stringify(v)}`);
    }
    // And with nothing knowable at all, the gate still gets capacity — never
    // null, never a bare default.
    const TS = loadTeamSize({ teamId: 'T9', teamMaxSize: 3 }, false);
    assert.equal(TS.forGating(), 3);
});

// ── capacity(), and a fix from an earlier fix that could never have worked ──────────
//
// capacity() read `b.maxSize`. app.js saveTeamData() — the ONLY writer of
// `marsvet-team` in the app — writes `teamMaxSize`. So the stored fallback
// never fired once, and every page without TeamManager scored every team as a
// full four.
//
// The fix added team-size.js to student-progress.html for precisely the symptom below:
// "_giniTurnBalance pads the turn counts out to TeamSize.capacity()" and a
// perfectly even three-person team was scored against a fourth seat nobody
// held. Loading the module cannot help while the module reads a key nobody
// writes. Measured on a real three-seat team: index.html 3, scene-viewer 4,
// student-progress 4.

test('capacity reads the key the blob is actually written with', () => {
    const TS = loadTeamSize({ teamId: 'T1', teamMaxSize: 3 }, false);
    assert.equal(TS.capacity(), 3, 'teamMaxSize is what saveTeamData persists');
});

test('a team-shaped record using maxSize still resolves', () => {
    assert.equal(loadTeamSize({ teamId: 'T1', maxSize: 2 }, false).capacity(), 2);
    // teamMaxSize wins when both are present — it is the canonical key.
    assert.equal(loadTeamSize({ teamId: 'T1', teamMaxSize: 3, maxSize: 2 }, false).capacity(), 3);
});

test('the live record still outranks the blob, and unknown is still four', () => {
    assert.equal(loadTeamSize({ teamId: 'T1', teamMaxSize: 2 }, true,
        { id: 'T1', maxSize: 4 }).capacity(), 4, 'TeamManager is the live truth');
    assert.equal(loadTeamSize({ teamId: 'T1' }, false).capacity(), 4,
        'unknown teams score as full — never smaller, never a flattering guess');
    assert.equal(loadTeamSize(null, false).capacity(), 4);
    for (const bad of [1, 5, 0, 'three', null]) {
        assert.equal(loadTeamSize({ teamId: 'T1', teamMaxSize: bad }, false).capacity(), 4,
            `teamMaxSize=${JSON.stringify(bad)} is out of range`);
    }
});

test('what the wrong key cost the turn-balance metric', () => {
    // The real _giniTurnBalance, run at both capacities. Turn balance is study
    // data and the distortion ran one way: every team smaller than four looked
    // less balanced than it was, and the 2-person symmetric dyad — an authored
    // cell of the design — read zero however evenly it worked.
    const LB = readSource(resolve(repo, 'ar-app/js/leaderboard-system.js'), 'utf8');
    const at = LB.indexOf('_giniTurnBalance(counts) {');
    assert.notEqual(at, -1, '_giniTurnBalance must still exist');
    const body = LB.slice(at, LB.indexOf('\n    },', at) + 6);
    const make = (cap) => new Function('window', `const o = { ${body} }; return o._giniTurnBalance;`)(
        { TeamSize: { capacity: () => cap } });

    const evenThree = [5, 5, 5];
    assert.equal(Math.round(make(4)(evenThree) * 1000) / 1000, 0.75, 'scored against a phantom 4th');
    assert.equal(make(3)(evenThree), 1, 'and perfectly balanced once the seats are right');

    const evenDyad = [6, 6];
    assert.equal(make(4)(evenDyad), 0.5, 'a dyad against four seats');
    assert.equal(make(2)(evenDyad), 1);

    // After the leaderboard's own normalize(0.5, 1.0), 0.5 raw is a flat zero.
    const shown = (raw) => Math.round(Math.max(0, Math.min(1, (raw - 0.5) / 0.5)) * 100);
    assert.equal(shown(make(4)(evenDyad)), 0, 'the dyad read 0% however evenly it worked');
    assert.equal(shown(make(2)(evenDyad)), 100);
});

test('the two pages fixed earlier for this really do lack TeamManager', () => {
    // If either ever gains one, the blob read stops being the only path and
    // the notes above should be revisited rather than left stale.
    for (const page of ['ar-app/scene-viewer.html', 'ar-app/student-progress.html']) {
        const src = read(page);
        assert.match(src, /src="js\/team-size\.js"/, `${page} loads the resolver`);
        assert.ok(!/src="js\/team-manager\.js"/.test(src), `${page} has no TeamManager`);
    }
});

test('a device with no team blob at all still answers', () => {
    const TS = loadTeamSize(null, false);
    assert.equal(TS.assigned(), null);
    assert.equal(TS.forGating(), 4, 'unknown teams score as full — never smaller');
});

test('the shell writes the mirror alongside the capacity it already wrote', () => {
    const at = APP.indexOf('saveTeamData() {');
    assert.notEqual(at, -1);
    const body = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(body, /if \(Array\.isArray\(team\.roster\) && team\.roster\.length\) \{\s*\n\s*teamRosterSize = team\.roster\.length;/);
    assert.match(body, /teamRosterSize: teamRosterSize,/, 'and persists it in the blob');
    assert.match(body, /teamMaxSize: teamMaxSize,/, 'next to the capacity mirror it copies');
});

test('the premise — the scene viewer really has no TeamManager', () => {
    // If it ever gains one, the mirror becomes belt-and-braces rather than the
    // only source, and the note should be revisited rather than left stale.
    assert.ok(!/src="js\/team-manager\.js"/.test(VIEWER),
        'scene-viewer.html does not load TeamManager');
    assert.match(VIEWER, /src="js\/team-size\.js"/, 'but it does load the resolver');
});

test('the viewer asks the resolver rather than passing its own reading', () => {
    // setTeamSize() with no argument is what routes through _resolveTeamSize
    // and therefore through forGating. An explicit number would bypass it.
    assert.match(VIEWER, /window\.decisionSystem\.setTeamSize\(\);/);
});
