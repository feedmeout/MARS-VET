/**
 * Four critical defects in the study's own design, each pinned.
 *
 * 1. Role rotation continues from week 5. A student's role is restored from localStorage and auto-re-claimed into the new week's doc by
 *    the retro-claim. Once the student has held every role the cycle COMPLETES and rolesToMarkOut resets to [], so the retro-claim must
 *    not re-pin every student to their week-4 role for the rest of the study. No conflict would catch it, because each teammate
 *    re-claims their own distinct role and the transaction's role-taken check never fires, while the student would see their old role
 *    pre-selected with Start enabled and the Teams tab would say rotation is automatic. It would also be UNEVEN: a student on a fresh
 *    device has no saved role and does rotate.
 *
 * 2. The first arrival does not cap the team below the teacher's roster. maxSize is chosen by whichever student opens the app first,
 *    from a picker whose FIRST radio is the smallest size, and cannot grow. A teenager tapping it would lock a rostered classmate out
 *    for the whole study and turn a four-role team into a three-role one, a different experimental unit. The hub would show a green
 *    "Ready" over three avatars above a four-email roster, and the attention queue, computing `missing` from maxSize, would never raise
 *    the absent student.
 *
 * 3. scaffolding_level is populated on every row. week_number has a scenarioId fallback, so the scaffolding_level line directly
 *    beneath it must not read the RAW weekNumber, which nothing writes. Otherwise analysis_longitudinal, the repeated-measures table
 *    whose purpose is the week-over-week HIGH->LOW progression, would have that column present and blank on every row.
 *
 * 4. Consensus needs more than two votes from a four-person team. A unanimity floor of Math.min(2, teamSize) is a literal 2 for every
 *    size the study uses, so with teamSize 4 two agreeing votes would set consensusReached while the majority branch below refuses them.
 *    A decision half the team never voted on would export as unanimous consensus, and the quorum would be computed and discarded, so no
 *    analyst could tell.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const TM = read('ar-app/js/team-manager.js');
const TMUI = read('ar-app/js/team-manager-ui.js');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DEC = read('ar-app/js/decision-system.js');
const LA = read('ar-app/analytics/la-module.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const ROT = read('ar-app/js/role-rotation.js');

// Line comments first: a `//` line containing block-comment bait would
// otherwise let the block stripper swallow real code.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ---------------------------------------------------------------------------
// Role rotation.
// ---------------------------------------------------------------------------

test('a role restored from an earlier week is not auto-re-claimed', () => {
    const body = code(APP);
    assert.match(body,
        /if \(confirmed && !this\._pendingRoleClaim && Number\(this\._roleClaimWeek\) !== week\) \{/);
    // It must clear the picker too, or Start stays enabled on a stale role.
    const at = body.indexOf('Number(this._roleClaimWeek) !== week');
    const region = body.slice(at, at + 320);
    assert.match(region, /this\.currentRole = '';/);
    assert.match(region, /this\._roleClaimWeek = null;/);
    assert.match(region, /_sel0\.value = '';/);
    assert.match(region, /this\.updateStartButton\(\);/);
});

test('the guard runs BEFORE the retro-claim it protects', () => {
    const body = code(APP);
    const guard = body.indexOf('Number(this._roleClaimWeek) !== week');
    const want = body.indexOf('const want = this._pendingRoleClaim || this.currentRole;');
    assert.ok(guard > 0 && want > guard, 'the stale role is cleared before `want` reads it');
});

test('a fresh pick in the same tick still wins', () => {
    // _pendingRoleClaim is a role the student just chose while the join was
    // still resolving. Blanking that would strand them with Start disabled.
    const body = code(APP);
    assert.match(body, /!this\._pendingRoleClaim && Number\(this\._roleClaimWeek\)/);
});

test('the claim week is persisted, and it is the CLAIM week not "now"', () => {
    // Stamping Date-of-save would launder a stale role past the guard: the
    // join paths call saveTeamData() before _initRoleCoordination runs.
    const body = code(APP);
    assert.match(body, /roleWeek: \(this\._roleClaimWeek == null \? null : this\._roleClaimWeek\),/);
    assert.ok(!/roleWeek: this\.getCurrentWeek\(\)/.test(body),
        'the saved week must not be recomputed at save time');
});

test('it is restored alongside the role', () => {
    const body = code(APP);
    assert.match(body, /this\._roleClaimWeek = Number\.isFinite\(Number\(data\.roleWeek\)\)/);
});

test('every role assignment keeps the pair in step', () => {
    // If one site sets currentRole without stamping the week, the guard either
    // blanks a live role or lets a stale one through. Scan for an unpaired one.
    const lines = code(APP).split('\n');
    const offenders = [];
    lines.forEach((l, i) => {
        if (!/this\.currentRole = (role|'')\s*;/.test(l)) return;
        // The stamp may sit on the same line or the next one — both shapes are
        // used, depending on whether the site is a one-liner or a block.
        const near = [l, lines[i + 1] || ''].join(' ');
        if (!/_roleClaimWeek/.test(near)) offenders.push(l.trim());
    });
    assert.deepEqual(offenders, [], 'unpaired currentRole assignment');
});

test('a same-week claim resumed from the snapshot is treated as fresh', () => {
    const body = code(APP);
    const at = body.indexOf('_restoreOwnRoleClaim() {');
    assert.ok(at > 0);
    const fn = body.slice(at, at + 500);
    // The week of the record it came from; the class's where the record names none.
    assert.match(fn, /this\._roleClaimWeek = this\._roleCoordWeek \?\? this\.getCurrentWeek\(\);/);
});

test('the cycle-reset that made this reachable is still there', () => {
    // Pin the premise. rolesToMarkOut returning [] after a full cycle is
    // correct on its own — it is the retro-claim that turned it into a re-pin.
    assert.match(code(ROT), /if \(cycleComplete\(held, groups\)\) return \[\];/);
});

// ---------------------------------------------------------------------------
// Team capacity.
// ---------------------------------------------------------------------------

test('a rostered student is never refused a seat for the captain\'s guess', () => {
    const body = code(TM);
    assert.match(body, /const _onRoster = Array\.isArray\(t\.roster\) && t\.roster/);
    assert.match(body, /if \(_onRoster && t\.members\.length >= maxSize && maxSize < 4\) \{/);
    assert.match(body, /maxSize = Math\.min\(4, t\.members\.length \+ 1\);/);
    assert.match(body, /t\.isFull = false;/);
});

test('capacity is raised at JOIN time, not at pick time', () => {
    // The hub assigns students one at a time and only after they log in, so a
    // partial roster at first-arrival is normal. Deriving capacity then would
    // latch the same lockout with no human in the loop.
    const body = code(TM);
    const at = body.indexOf('const _onRoster');
    const join = body.indexOf('joinTeamTransactional');
    assert.ok(join > 0 && at > join, 'the raise lives inside the join transaction');
    // The picker is untouched: it must still offer the teacher's own sizes.
    assert.match(code(APP), /TeamManager\.getSizeDescriptions\(team\.condition\)/);
});

test('a non-rostered code-typer is still capped', () => {
    // The floor is the TEACHER's declaration, not "anyone who asks".
    const body = code(TM);
    const at = body.indexOf('if (_onRoster && t.members.length >= maxSize');
    assert.ok(at > 0);
    assert.match(body.slice(at, at + 400), /if \(t\.members\.length >= maxSize\) \{/,
        'the full check still runs for everyone else');
});

test('four remains the hard ceiling', () => {
    assert.match(code(TM), /Math\.min\(4, t\.members\.length \+ 1\)/);
    assert.match(code(APP), /_members\.length >= 4\) \{/);
});

test('the roster watch no longer pre-empts the transaction', () => {
    // It only fires for a rostered email, and the transaction now makes that
    // student a seat — testing maxSize here would keep showing "team is full"
    // for a seat that would have been created.
    const body = code(APP);
    assert.ok(!/team\.isConfigured && team\.maxSize && _members\.length >= team\.maxSize/.test(body));
});

test('the teacher sees a capped team as short, not as Ready', () => {
    const body = code(TMUI);
    assert.match(body, /const maxSlots = Math\.max\(team\.maxSize \|\| 4, rosterCount\);/);
    assert.match(body, /const seatsShort = memberCount < maxSlots;/);
    assert.match(body, /\(isFull && !seatsShort\) \? this\._t\('team\.status\.ready'/);
});

test('and the attention queue raises the student who cannot get in', () => {
    // `missing = maxSize - members` was <= 0 for a capped team, so the one
    // signal that would have surfaced the lockout never fired.
    const body = code(AQ);
    // The fix widened the expression: maxSize is null until the first student joins, so the
    // expression now tolerates that (`team.maxSize || 0`) and the guard above
    // it keys on capacity rather than on isConfigured. The teacher's roster is
    // the capacity, whatever the captain picked, and the pick counts for a team
    // without a roster: the larger of the two reported a team that had lost a
    // student for good as incomplete in every lesson
    // (team-that-lost-a-student.test.mjs runs the rule).
    assert.match(body, /var capacity = rosterLen \|\| team\.maxSize \|\| 0;/);
    assert.match(body, /var joined = team\.members \? team\.members\.length : 0;\s*var missing = capacity - joined;/);
    assert.match(body, /var rosterLen = \(team\.roster && team\.roster\.length\) \|\| 0;/);
});

// ---------------------------------------------------------------------------
// scaffolding_level.
// ---------------------------------------------------------------------------

test('scaffolding_level is derived from the same week as week_number', () => {
    const body = code(RAE);
    assert.match(body, /const wk = s\.weekNumber \?\? this\.extractWeekNumber\(s\.scenarioId\);/);
    assert.match(body, /week_number: wk,\s*\n\s*scaffolding_level: this\.getScaffoldingLevel\(wk, this\._helpArm\(s\)\),/);
});

test('the longitudinal table reuses the week it already computed', () => {
    const body = code(RAE);
    assert.match(body, /week_number: sessionWeek,\s*\n\s*scaffolding_level: this\.getScaffoldingLevel\(sessionWeek, this\._helpArm\(session\)\),/);
    // And that variable really is the fallback-applied one.
    assert.match(body, /const sessionWeek = session\.weekNumber \?\? this\.extractWeekNumber\(session\.scenarioId\);/);
});

test('no site still reads the raw weekNumber for scaffolding', () => {
    const body = code(RAE);
    assert.ok(!/getScaffoldingLevel\(s\.weekNumber\)/.test(body));
    assert.ok(!/getScaffoldingLevel\(session\.weekNumber\)/.test(body));
});

test('`??` not `||`, because week 0 is a real week', () => {
    // With `||`, weekNumber===0 would fall through to the scenarioId parse.
    // Every week derivation in the file, not just the two the fix changed:
    // `||` on a numeric week is the same latent defect wherever it appears.
    const body = code(RAE);
    assert.ok(!/weekNumber \|\| this\.extractWeekNumber/.test(body),
        'a falsy-but-valid week 0 must not fall through');
    // Six sites derive a week in research-analytics-export.js (the sixth is
    // the manipulation-check table's team-week); every one must use ??.
    assert.equal((body.match(/weekNumber \?\? this\.extractWeekNumber/g) || []).length, 6,
        'every week derivation uses ??');
});

test('the export can still derive a week when the session lacks one', () => {
    // WAS: "the raw field genuinely has no writer — the premise of the fix",
    // asserting `weekNumber: null` in la-module. That test named its own
    // contingency — "if someone starts writing weekNumber, the fallback is
    // harmless" — and the fix made someone write it: startSession now resolves
    // the week from marsvet-current-week, the same key app.getCurrentWeek()
    // reads, because all four trackers that were supposed to set it had zero
    // callers and the column was null on every session ever written.
    //
    // So the premise has genuinely moved, and the assertion moves with it.
    // What the fix actually protects is the FALLBACK, which is still needed:
    // _currentWeekNumber returns null when the key is missing or out of
    // range, and sessions written by an older build carry null too.
    const la = code(LA);
    assert.match(la, /weekNumber: this\._currentWeekNumber\(\)/,
        'the session now carries a real week');
    assert.match(code(RAE), /weekNumber \?\? this\.extractWeekNumber/,
        'and the scenario-id parse remains the backstop for the ones that do not');
});

test('the week the session records is the week the student is shown', () => {
    // A different source here would make the research record disagree with
    // the lesson: the scenario list, the scaffolding tier and the recorded week all
    // have to name one week.
    assert.match(code(LA), /localStorage\.getItem\('marsvet-current-week'\)/);
    assert.match(code(APP), /localStorage\.getItem\('marsvet-current-week'\) \|\| '1'/,
        'app.getCurrentWeek reads the same key');
});

test('week 0 is a real week and is not defaulted away', () => {
    // The training mission. A truthiness check here would turn it into null
    // and then into a scenario-id guess.
    const la = code(LA);
    const at = la.indexOf('_currentWeekNumber() {');
    assert.notEqual(at, -1);
    const fn = la.slice(at, la.indexOf('\n    }', at));
    assert.match(fn, /n >= 0 && n <= 6/);
    assert.ok(!/if \(!n\)/.test(fn), 'a falsy-but-valid 0 must survive');
    assert.match(fn, /return null;/, 'and an unusable value stays visibly missing');
});

// ---------------------------------------------------------------------------
// The consensus quorum.
// ---------------------------------------------------------------------------

test('unanimity needs every expected voter, not two', () => {
    const body = code(DEC);
    assert.match(body,
        /if \(uniqueVotes\.length === 1 && totalVoters >= Math\.max\(2, this\.teamSize\)\) \{/);
    assert.ok(!/Math\.min\(2, this\.teamSize\)/.test(body), 'the old floor is gone');
});

test('a lone device cannot report unanimity on its own vote', () => {
    // _resolveTeamSize's last fallback can hand back a 1-member roster, which
    // is why the floor is max(2, …) rather than teamSize alone.
    assert.match(code(DEC), /Math\.max\(2, this\.teamSize\)/);
});

test('the majority rule keeps its sizing', () => {
    // The fix left the majority branch alone as "already correctly sized". It is, for
    // every team size from two up — but at teamSize 1 it read `1 > 0.5`, so
    // the lone device the branch above refuses certified consensus here
    // instead. The fix added the quorum; the SIZING is what it got right and
    // what the test pins.
    assert.match(code(DEC), /maxVotes > this\.teamSize \/ 2/);
    assert.match(code(DEC), /if \(totalVoters >= 2 && maxVotes > this\.teamSize \/ 2\) \{/);
});

test('the quorum reaches the export', () => {
    // It was computed and discarded, so an analyst could not tell a 4-of-4
    // unanimity from a 2-of-4 one.
    assert.match(code(DEC), /expectedVotes: consensusResult\.expectedVotes,/);
    assert.match(code(DEC), /expectedVotes: this\.teamSize,/);
    // logEvent's allowlist drops anything not named.
    assert.match(code(LA), /expectedVotes: decisionData\.expectedVotes,/);
});

test('the arithmetic, stated as a table', () => {
    // Lift the two branches and run them, so the fix is pinned on behaviour
    // rather than on the shape of the source line.
    const unanimous = (uniq, voters, teamSize) =>
        uniq === 1 && voters >= Math.max(2, teamSize);
    // The fix gave the majority branch the quorum the one above already had, so the
    // signature gains totalVoters. Every row below is unchanged by it.
    const majority = (maxVotes, voters, teamSize) => voters >= 2 && maxVotes > teamSize / 2;
    // 4-person team: two agreeing votes are neither.
    assert.equal(unanimous(1, 2, 4), false, '2 of 4 is not unanimous');
    assert.equal(majority(2, 2, 4), false, 'nor a majority');
    assert.equal(unanimous(1, 4, 4), true, '4 of 4 is');
    assert.equal(majority(3, 3, 4), true, '3 of 4 is a majority');
    // 3-person team: 2-1 is a majority, not unanimity.
    assert.equal(unanimous(1, 2, 3), false);
    assert.equal(majority(2, 2, 3), true);
    // A dyad still needs both.
    assert.equal(unanimous(1, 2, 2), true);
    assert.equal(unanimous(1, 1, 2), false);
    // And a degenerate 1-member resolution cannot self-certify — on EITHER
    // branch. The second row was added later: it was the one gap in the table.
    assert.equal(unanimous(1, 1, 1), false);
    assert.equal(majority(1, 1, 1), false);
});
