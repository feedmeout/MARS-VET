/**
 * The team-size cluster.
 *
 * The four team-size findings share one prerequisite: ONE SOURCE of the team size,
 * decided before any of them lands. The suite is that decision, and the
 * reason it is not the obvious one.
 *
 * ── The decision is not "one number" ───────────────────────────────────────
 *
 * Chasing one number is what created the cluster. The four findings pull in
 * opposite directions and each is right about its own consumer:
 *
 *   capacity()  what the team was DESIGNED as — the captain's `maxSize`.
 *   present()   how many are ACTUALLY on the roster right now.
 *
 *     CAPACITY FOR SCORING.  PRESENCE FOR GATING.
 *
 * Scoring takes capacity because an absent teammate must count AGAINST the
 * team — re-normalising to whoever showed up would flatter exactly the teams
 * that collaborated least. (The turn-balance fix says so in its own words; a recorded decision
 * re-established it across three files.)
 *
 * Gating takes presence because a gate that waits for a person who does not
 * exist is a deadlock, not a rule.
 *
 * ── What each finding was ──────────────────────────────────────────────────
 *
 *   1.   The role picker sized itself from CAPACITY. A team declared maxSize 4
 *        with three students was offered a standalone Critic; the three took
 *        Navigator/Narrator/Critic and NOBODY held Recorder — so the recorder
 *        gate blocked the team's submission for the whole week. The same line
 *        (`_getTeamSize() === 3`) also offered a Critic to a TWO-person team,
 *        which looks adjacent-but-separate. It is one line.
 *
 *   2.   Combined-role attribution fell back to the LIVE member count. That
 *        path is analytics — scoring — so one absent teammate silently
 *        re-attributed everyone else's contributions.
 *
 *   3.   The discuss hold was sized once at init, before the async team join
 *        could land, so a stale roster lifted the hold early.
 *
 *   4.   `decisionSystem.teamSize` defaulted to 3 and was only ever set from
 *        scene-viewer.html's own read. A device with no blob ran CONSENSUS
 *        against 3: a four-person team reached "majority" on two votes.
 *
 * ── Why a new file rather than a constant ──────────────────────────────────
 *
 * scene-viewer.html loaded neither team-composition.js nor role-rotation.js
 * (it carries team-composition.js since the fix, for the combined-role seat check;
 * role-rotation.js is still index-only), which is why the decision system grew
 * its own roster reader and the scene viewer parses `marsvet-team` inline.
 * Neither of those modules answers "how big is the team", so a resolver both
 * pages could load was still the fix. Both pages load js/team-size.js, so the
 * answer stops depending on which page is asking. No new storage — the source
 * is the same blob, read in one place.
 *
 * BEHAVIOURAL where it can be: the resolver is loaded and RUN against stubbed
 * storage, so the assertions are about the number a consumer actually gets.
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

const TS = read('ar-app/js/team-size.js');
const APP = read('ar-app/app.js');
const DS = read('ar-app/js/decision-system.js');
const TC = read('ar-app/js/team-composition.js');
const INDEX = read('ar-app/index.html');
const SV = read('ar-app/scene-viewer.html');
const ROT = read('ar-app/js/role-rotation.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real resolver, over a stubbed localStorage and optional TeamManager. */
function resolver({ blob = undefined, teamManager = null } = {}) {
    const store = new Map();
    if (blob !== undefined) store.set('marsvet-team', blob);
    const ctx = {
        window: {
            localStorage: {
                getItem: (k) => (store.has(k) ? store.get(k) : null),
                setItem: (k, v) => store.set(k, String(v)),
            },
            TeamManager: teamManager,
        },
        console: { log() {}, warn() {}, error() {} },
        JSON, Math, Array, Object, String, Number, parseInt, isFinite,
    };
    ctx.window.window = ctx.window;
    ctx.globalThis = ctx.window;
    vm.runInNewContext(TS, ctx);
    return ctx.window.TeamSize;
}

const team = (o) => JSON.stringify(Object.assign({ teamId: 't1' }, o));

// ---------------------------------------------------------------------------
// capacity — what the team was designed as.
// ---------------------------------------------------------------------------

test('cluster: capacity is the declared maxSize', () => {
    for (const n of [2, 3, 4]) {
        assert.equal(resolver({ blob: team({ maxSize: n }) }).capacity(), n);
    }
});

test('cluster: capacity prefers the live TeamManager record', () => {
    // The freshest source where it exists; the blob is the same value mirrored
    // for pages that do not load TeamManager.
    const ts = resolver({
        blob: team({ maxSize: 4 }),
        teamManager: { getTeamById: () => ({ maxSize: 3 }) },
    });
    assert.equal(ts.capacity('t1'), 3);
});

test('cluster: an unknown capacity is a FULL team, never smaller', () => {
    // The direction matters. Scoring an unreadable team as smaller would
    // flatter it — "we could not read the roster" must never become a better
    // grade.
    for (const bad of [undefined, '', 'not json', 'null', '{}', team({}),
                       team({ maxSize: 0 }), team({ maxSize: 1 }), team({ maxSize: 9 }),
                       team({ maxSize: 'x' })]) {
        assert.equal(resolver({ blob: bad }).capacity(), 4, String(bad));
    }
});

test('cluster: a throwing TeamManager falls through, it does not break', () => {
    const ts = resolver({
        blob: team({ maxSize: 3 }),
        teamManager: { getTeamById: () => { throw new Error('boom'); } },
    });
    assert.equal(ts.capacity('t1'), 3);
});

// ---------------------------------------------------------------------------
// present — who is actually here. Null rather than a guess.
// ---------------------------------------------------------------------------

test('cluster: present counts the roster', () => {
    assert.equal(resolver({ blob: team({ teamMembers: ['a', 'b', 'c'] }) }).present(), 3);
});

test('cluster: present prefers a roster the caller already holds', () => {
    const ts = resolver({ blob: team({ teamMembers: ['a', 'b', 'c'] }) });
    assert.equal(ts.present(['a', 'b']), 2);
});

test('cluster: present is NULL when it cannot be read, never a default', () => {
    // The defect in one assertion. A gate handed a made-up number either
    // deadlocks the team or releases early; a gate handed null can fall back
    // to capacity and say so.
    for (const bad of [undefined, '', 'not json', 'null', '{}', team({}),
                       team({ teamMembers: [] }), team({ teamMembers: 'x' })]) {
        assert.equal(resolver({ blob: bad }).present(), null, String(bad));
    }
});

test('cluster: a roster longer than a full team is clamped', () => {
    // A stale blob with duplicates must not make consensus need five votes.
    assert.equal(resolver({ blob: team({ teamMembers: [1, 2, 3, 4, 5, 6] }) }).present(), 4);
});

// ---------------------------------------------------------------------------
// forGating — presence when knowable, capacity otherwise.
// ---------------------------------------------------------------------------

test('cluster: gating uses presence over capacity', () => {
    // The first case exactly: declared 4, three actually here.
    const ts = resolver({ blob: team({ maxSize: 4, teamMembers: ['a', 'b', 'c'] }) });
    assert.equal(ts.capacity(), 4, 'scoring still sees four');
    assert.equal(ts.forGating(), 3, 'gating sees the three who are here');
});

test('cluster: gating falls back to capacity, not to a default', () => {
    const ts = resolver({ blob: team({ maxSize: 3 }) });
    assert.equal(ts.present(), null);
    assert.equal(ts.forGating(), 3);
});

test('cluster: with nothing readable at all, gating is a full team', () => {
    assert.equal(resolver({}).forGating(), 4);
});

// ---------------------------------------------------------------------------
// The standalone Critic, and the Recorder nobody held.
// ---------------------------------------------------------------------------

test('three students declared as four are seated as a team of three', () => {
    // The finding was that with a fourth seat on offer, three students took
    // Navigator/Narrator/Critic and the Recorder went unheld — and the
    // recorder gate then blocked the team's submission for the week. Presence
    // still sizes the picker to three seats. (Updated when four roles came to
    // every team: a team of three now keeps a standalone Critic seat and
    // pairs Navigator+Narrator instead, and the picker's pair rule —
    // RoleRotation.slotClaims — stops two students splitting the pair, so
    // the Recorder seat cannot be left empty that way.)
    const ts = resolver({ blob: team({ maxSize: 4, teamMembers: ['a', 'b', 'c'] }) });
    assert.equal(ts.forGating(), 3);
    assert.equal(ts.usesStandaloneCritic(), true);
});

test('a real four-person team still gets one', () => {
    const ts = resolver({ blob: team({ maxSize: 4, teamMembers: ['a', 'b', 'c', 'd'] }) });
    assert.equal(ts.usesStandaloneCritic(), true);
});

test('a TWO-person team does not either', () => {
    // The `=== 3` half. The check looks adjacent-but-separate; it is the
    // same line, so it is fixed by the same change rather than left to rot.
    const ts = resolver({ blob: team({ maxSize: 2, teamMembers: ['a', 'b'] }) });
    assert.equal(ts.usesStandaloneCritic(), false);
});

test('the role picker sizes its cycle from PRESENCE', () => {
    const c = code(APP);
    assert.match(c, /rolesToMarkOut\(\s*this\._myPastRoles \|\| \[\], this\._teamSizeForGating\(\), allRoles\)/);
    assert.ok(!/rolesToMarkOut\(\s*this\._myPastRoles \|\| \[\], this\._getTeamSize\(\)/.test(c),
        'capacity here is what created a slot nobody could fill');
});

test('the Critic option is gated on the resolver, not on `=== 3`', () => {
    const c = code(APP);
    assert.match(c, /usesStandaloneCritic\(this\._rosterMembers\(\), this\.teamId\)/);
});

test('rotation pairs Navigator+Narrator at size 3 and keeps the Critic', () => {
    // The behaviour the picker lines up with. If RoleRotation stopped
    // agreeing, the picker would offer a slot the cycle does not have.
    // (Updated from "drops the Critic at size 3": four roles operate in
    // every team now.)
    const ctx = { window: {}, module: undefined };
    ctx.globalThis = ctx;
    vm.runInNewContext(ROT, ctx);
    // Joined to a string, not deepEqual: the group arrays are built in the VM
    // realm, so deepEqual fails on prototype identity rather than on content.
    assert.equal(ctx.window.RoleRotation.cycleGroups(3).map((g) => g.join('+')).join(','),
        'navigator+narrator,recorder,critic');
    assert.equal(ctx.window.RoleRotation.cycleGroups(2).map((g) => g.join('+')).join(','),
        'navigator+narrator,recorder+critic');
});

// ---------------------------------------------------------------------------
// Combined-role attribution is SCORING.
// ---------------------------------------------------------------------------

test('an unparameterised getCombinedRoles takes CAPACITY', () => {
    const c = code(TC);
    assert.match(c, /window\.TeamSize && window\.TeamSize\.capacity\(\)/);
    // The live member count survives only as the last fallback, after capacity.
    const at = c.indexOf('const size = teamSize');
    const expr = c.slice(at, c.indexOf(';', at));
    assert.ok(expr.indexOf('capacity()') < expr.indexOf('this.teamMembers'),
        'capacity must be consulted before the live member count');
});

test('an explicit size still wins — the gating callers pass one', () => {
    const c = code(TC);
    const at = c.indexOf('const size = teamSize');
    const expr = c.slice(at, c.indexOf(';', at));
    assert.ok(expr.trimStart().startsWith('const size = teamSize'),
        'a caller that knows the size must not be overridden');
});

// ---------------------------------------------------------------------------
// The discuss hold and consensus.
// ---------------------------------------------------------------------------

test('the decision system no longer trusts a device-local default', () => {
    const c = code(DS);
    assert.match(c, /_resolveTeamSize\(\)/);
    assert.match(c, /window\.TeamSize\.forGating\(/);
});

test('the size is re-resolved when the decision OPENS', () => {
    // The team join is async, so a size captured at init can predate the
    // roster landing — and a hold sized from a stale roster lifts before the
    // team has discussed.
    const c = code(DS);
    const at = c.indexOf('this.teamSize = this._resolveTeamSize();');
    const hold = c.indexOf('this._discussHold = !!(this.teamId && this.teamSize > 1);');
    assert.ok(at !== -1 && hold !== -1, 'both lines must exist');
    assert.ok(at < hold, 'the size must be resolved BEFORE the hold is sized from it');
    assert.ok(hold - at < 500, 'and immediately before it');
});

test('consensus still uses teamSize — which is now a real one', () => {
    // The case used to say "the maths is unchanged; the input was the bug",
    // and pin `Math.min(2, this.teamSize)`. The maths was ALSO the bug, one
    // branch above: min(2, size) is a literal 2 for every size the study uses,
    // so with teamSize correctly 4 two agreeing votes still set
    // consensusReached — while the majority line below correctly refused them.
    // The teamSize fix corrected the denominator and left the floor that made the
    // denominator irrelevant. Both are pinned now.
    //
    // The fix added a two-voter quorum ahead of the majority test, so the
    // denominator is no longer the whole line. It is still the part the finding was
    // about, and still what the case pins.
    const c = code(DS);
    assert.match(c, /maxVotes > this\.teamSize \/ 2/);
    assert.match(c, /totalVoters >= Math\.max\(2, this\.teamSize\)/);
    assert.ok(!/Math\.min\(2, this\.teamSize\)/.test(c),
        'the floor that defeated this fix must not come back');
});

test('the scene viewer stops handing over its own reading', () => {
    const c = code(SV);
    assert.match(c, /window\.decisionSystem\.setTeamSize\(\);/);
    assert.ok(!/setTeamSize\(gateTeamSize\)/.test(c));
});

test('setTeamSize still honours a caller that genuinely knows', () => {
    // It stays a setter. Removing the parameter would break any future caller
    // with a better number than storage has.
    const c = code(DS);
    const at = c.indexOf('setTeamSize(size) {');
    const body = c.slice(at, c.indexOf('\n    }', at));
    assert.match(body, /const explicit = parseInt\(size, 10\);/);
    assert.match(body, /if \(isFinite\(explicit\) && explicit > 0\) \{ this\.teamSize = explicit; return; \}/);
});

// ---------------------------------------------------------------------------
// One source, on both pages.
// ---------------------------------------------------------------------------

test('cluster: both pages load the resolver', () => {
    // The reason the duplicate readers existed: scene-viewer.html carried
    // neither of the modules that knew about roles.
    for (const [name, page] of [['index.html', INDEX], ['scene-viewer.html', SV]]) {
        assert.match(page, /<script src="js\/team-size\.js"><\/script>/, name);
    }
});

test('cluster: it loads BEFORE the modules that ask', () => {
    // A resolver that arrives late is a resolver that silently falls back.
    //
    // Anchored on the TAG, not the bare filename: index.html has a comment
    // mentioning js/role-rotation.js a thousand lines above the script tag, so
    // a filename search reported the load order backwards against correct
    // markup.
    const tag = (f) => new RegExp('<script src="' + f.replace(/[./]/g, '\\$&') + '"');
    const before = (page, a, b, label) => {
        const ia = page.search(tag(a)), ib = page.search(tag(b));
        assert.notEqual(ia, -1, label + ': ' + a);
        assert.notEqual(ib, -1, label + ': ' + b);
        assert.ok(ia < ib, `${label}: ${a} must load before ${b}`);
    };
    before(INDEX, 'js/team-size.js', 'js/role-rotation.js', 'index.html');
    before(SV, 'js/team-size.js', 'js/decision-system.js', 'scene-viewer.html');
});

test('cluster: every consumer degrades if the module is absent', () => {
    // Script order is a promise, not a guarantee — a blocked or 404'd file
    // must not take the app down. Each site keeps its previous behaviour.
    assert.match(code(APP), /if \(window\.TeamSize\) return window\.TeamSize\.capacity\(this\.teamId\);/);
    // (The no-module fallback of the Critic-claim guard reads `< 3` now: only
    // a team of two has no standalone Critic seat.)
    assert.match(code(APP), /!window\.TeamSize\s*\?\s*this\._getTeamSize\(\) < 3/);
    assert.match(code(DS), /if \(window\.TeamSize\) \{/);
    assert.match(code(TC), /window\.TeamSize && window\.TeamSize\.capacity\(\)/);
    assert.match(code(SV), /window\.TeamSize\s*\?\s*window\.TeamSize\.forGating\(null, gateTeamId\)/);
});

test('cluster: the resolver adds no new storage', () => {
    // It reads the blob the student shell already writes. A second copy of
    // team size would be a second thing to go stale — which is the bug.
    const c = code(TS);
    assert.equal((c.match(/getItem\(/g) || []).length, 1);
    assert.ok(!/setItem\(/.test(c), 'the resolver must never write');
    assert.match(c, /STORAGE_KEY = 'marsvet-team'/);
});

test('cluster: scoring consumers still read capacity, unchanged', () => {
    // The half that must NOT move. cases-framework normalises turn balance and
    // integration requirements by team size, and the recorded decision pinned three files
    // to agree at every size — all of it through _getTeamSize.
    const cf = code(read('ar-app/js/cases-framework.js'));
    assert.match(cf, /window\.app\._getTeamSize\(\)/);
    assert.match(code(APP), /_getTeamSize\(\) \{/);
});

// ---------------------------------------------------------------------------
// The third-teammate lockout — found by the classroom rehearsal.
// ---------------------------------------------------------------------------

test('rehearsal: an assigned-but-unjoined teammate counts as presence', () => {
    // Team Titan, seat 4: two students joined and claimed roles; the teacher
    // has assigned a third. Presence by joined members alone said 2, the
    // 2-person pairing covered all four roles, and the third student's picker
    // rendered every option "taken by a teammate" — forever, because they are
    // not counted until they join and cannot join until they are counted.
    const ts = resolver({
        teamManager: {
            getTeamById: () => ({
                maxSize: 4,
                members: [{ email: 'a@x.gr', role: 'navigator' }, { email: 'b@x.gr', role: 'narrator' }],
                roster: ['a@x.gr', 'b@x.gr', 'c@x.gr'],
            }),
        },
    });
    const joined = [{ email: 'a@x.gr' }, { email: 'b@x.gr' }];
    assert.equal(ts.forGating(joined, 't1'), 3,
        'the gate must count the assigned third student, not just the two joined');
});

test('rehearsal: joined members above the roster still win', () => {
    // A student joining by code on top of a rostered team must not SHRINK the
    // gate below the people actually present.
    const ts = resolver({
        teamManager: { getTeamById: () => ({ roster: ['a@x.gr', 'b@x.gr'] }) },
    });
    const joined = [{}, {}, {}];
    assert.equal(ts.forGating(joined, 't1'), 3);
});

test('rehearsal: no roster, no members — capacity still answers', () => {
    const ts = resolver({ blob: team({ maxSize: 3 }) });
    assert.equal(ts.forGating(null, 't1'), 3);
});

test('rehearsal: the roster count is clamped to a full team', () => {
    const ts = resolver({
        teamManager: { getTeamById: () => ({ roster: ['a', 'b', 'c', 'd', 'e', 'f'] }) },
    });
    assert.equal(ts.forGating(null, 't1'), 4);
});
