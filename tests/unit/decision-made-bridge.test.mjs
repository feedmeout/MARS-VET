/**
 * The decision consensus telemetry was computed in full, then thrown
 * away. No `decision_made` event was ever recorded, by anyone, ever.
 *
 * selectOption() computes getVotingPattern() + checkConsensus() — consensus
 * reached, unanimity, majority, per-role voting pattern, vote counts,
 * dissenter roles, time to consensus, optimality — and then only dispatches a
 * DOM CustomEvent, whose listener ignores the payload: dialogue-system.js just
 * shows NPC feedback. (story-flow.js listened too, copying four fields into an
 * in-memory log that was never persisted, until the fix deleted it as dead.)
 *
 * la-module's trackDecisionWithConsensus — the SOLE emitter of `decision_made`
 * — had zero callers anywhere in the repo.
 *
 * Meanwhile both consumers were already wired FOR it: the teacher dashboard's
 * activity feed lists 'decision_made' with its own icon and title, and
 * research-data-export filters on it to build consensus_rate,
 * avg_time_to_consensus_sec, optimal_decision_rate, total_decisions and
 * unanimous_decisions. Those columns were null or 0 for 100% of AR
 * participants — the core RQ2 decision-quality outcome, never captured for a
 * single real session.
 *
 * TWO LATENT DEFECTS CAME WITH IT, and they are the reason the fix is not a
 * one-line bridge. Both were harmless while the path was dead and become
 * research variables the moment it is wired:
 *
 *   1. checkConsensus resolved a tie with `if (count > maxVotes)` — first
 *      option seen wins, and object key order is insertion order, so a 2-2
 *      split was decided by whoever voted first. dissenterRoles is computed
 *      against that winner, so half the team was labelled dissenters on a coin
 *      toss.
 *   2. votingStartTime was set on the FIRST vote, and selectOption calls
 *      recordVote for the submitter immediately before reading
 *      checkConsensus() — so in the ordinary case timeToConsensusSeconds came
 *      out 0. The bridge alone would have filled that column with zeros.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DEC = read('ar-app/js/decision-system.js');
const LA_SRC = read('ar-app/analytics/la-module.js');

// Code only — the fix quotes the old tally and the dead call to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a method out of the class, skipping strings and comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** The real checkConsensus, as an object method. */
const consensusOf = (() => {
    // eslint-disable-next-line no-new-func
    const obj = new Function('Date', 'Object', 'Set', 'Math',
        `return ({ ${lift(DEC, 'checkConsensus() {')} });`)(Date, Object, Set, Math);
    return (votes, teamSize, votingStartTime = null) =>
        obj.checkConsensus.call({ currentVotes: votes, teamSize, votingStartTime });
})();

// ── The tie ─────────────────────────────────────────────────────────────────

test('a tie no longer resolves on who voted first', () => {
    // The finding. Same votes, opposite insertion order, one answer.
    const a = consensusOf({ navigator: 'optA', narrator: 'optA',
                            recorder: 'optB', critic: 'optB' }, 4);
    const b = consensusOf({ recorder: 'optB', critic: 'optB',
                            navigator: 'optA', narrator: 'optA' }, 4);
    assert.equal(a.winningOption, b.winningOption,
        'the winner must not depend on vote order');
});

test('the OLD tally really was order-dependent — demonstrated', () => {
    const pick = (voteCounts) => {
        let maxVotes = 0, winner = null;
        Object.entries(voteCounts).forEach(([option, count]) => {
            if (count > maxVotes) { maxVotes = count; winner = option; }
        });
        return winner;
    };
    assert.equal(pick({ optA: 2, optB: 2 }), 'optA');
    assert.equal(pick({ optB: 2, optA: 2 }), 'optB');
});

test('a tie is FLAGGED, so an analysis can exclude it', () => {
    // There is no honest winner in a 2-2 split; hiding that behind a
    // deterministic pick would swap one lie for a quieter one.
    const r = consensusOf({ navigator: 'optA', narrator: 'optA',
                            recorder: 'optB', critic: 'optB' }, 4);
    assert.equal(r.isTie, true);
    assert.deepEqual(r.tiedOptions, ['optA', 'optB']);
});

test('a clear winner is not flagged as a tie', () => {
    const r = consensusOf({ navigator: 'optA', narrator: 'optA',
                            recorder: 'optA', critic: 'optB' }, 4);
    assert.equal(r.winningOption, 'optA');
    assert.equal(r.isTie, false);
    assert.deepEqual(r.tiedOptions, []);
    assert.equal(r.isMajority, true, '3 of 4 is still a majority');
});

test('no votes at all is not a tie either', () => {
    const r = consensusOf({}, 4);
    assert.equal(r.winningOption, null);
    assert.equal(r.isTie, false);
    assert.equal(r.consensusReached, false);
});

test('unanimity still reads as unanimous', () => {
    const r = consensusOf({ navigator: 'optA', narrator: 'optA',
                            recorder: 'optA', critic: 'optA' }, 4);
    assert.equal(r.isUnanimous, true);
    assert.equal(r.consensusReached, true);
    assert.equal(r.isTie, false, 'one option at the max is not a tie');
});

// ── The clock ───────────────────────────────────────────────────────────────

test('the voting clock starts when the decision is SHOWN', () => {
    // Not on the first vote. selectOption records the submitter's own vote an
    // instant before reading checkConsensus, so the old placement produced 0.
    const body = code(DEC);
    const at = body.indexOf('this.discussionStartTime = Date.now();');
    assert.notEqual(at, -1);
    const after = body.slice(at, at + 400);
    assert.match(after, /this\.clearVotes\(\);/);
    assert.match(after, /this\.votingStartTime = Date\.now\(\);/);
    // Order matters: clearVotes() nulls it.
    assert.ok(after.indexOf('this.clearVotes();') < after.indexOf('this.votingStartTime = Date.now();'),
        'the clock must be started AFTER clearVotes, or it is wiped');
});

test('a real elapsed time now reaches the column', () => {
    const started = Date.now() - 42_000;
    const r = consensusOf({ navigator: 'optA', narrator: 'optA',
                            recorder: 'optA', critic: 'optA' }, 4, started);
    assert.ok(r.timeToConsensusSeconds >= 41 && r.timeToConsensusSeconds <= 43,
        `expected ~42s, got ${r.timeToConsensusSeconds}`);
});

test('the OLD placement really produced ~0 — demonstrated', () => {
    // votingStartTime set on the submitter's own vote, then read immediately.
    //
    // A dyad both of whom have voted, rather than the single vote the test used to
    // use: the clock is only computed once consensus is reached, and the fix gave
    // the majority branch the same two-voter quorum unanimity already had, so
    // one vote now reaches nothing to time. Same demonstration — the elapsed
    // time is the thing under test, not the size of the team.
    const votingStartTime = Date.now();
    const r = consensusOf({ recorder: 'optA', critic: 'optA' }, 2, votingStartTime);
    assert.equal(r.consensusReached, true, 'precondition: there is a clock to read');
    assert.equal(r.timeToConsensusSeconds, 0);
});

// ── The bridge ──────────────────────────────────────────────────────────────

test('selectOption now logs decision_made', () => {
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    assert.match(fn, /window\.LA\.trackDecisionWithConsensus\(\{/);
});

test('it was dead code before — the emitter had no callers', () => {
    // The premise, stated against the module: trackDecisionWithConsensus is
    // still the only thing that emits the event.
    assert.match(LA_SRC, /trackDecisionWithConsensus\(decisionData\) \{/);
    assert.match(LA_SRC, /this\.logEvent\('decision_made'/);
    const emitters = (code(LA_SRC).match(/logEvent\('decision_made'/g) || []).length;
    assert.equal(emitters, 1, 'exactly one emitter, so this call site is the whole path');
});

test('the full consensus payload is carried, not a subset', () => {
    // The columns research-data-export builds from the decision_made event.
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    for (const field of ['consensusReached', 'isUnanimous', 'isMajority',
                         'timeToConsensusSeconds', 'votingPattern', 'voteCounts',
                         'totalVotes', 'dissenterRoles', 'isOptimal',
                         'discussionDurationSeconds', 'isTie', 'tiedOptions',
                         // The window the decision ran under, so the timing
                         // fields can be read against a class's setting.
                         'discussionWindowSeconds']) {
        assert.match(fn, new RegExp(`${field}:`), `${field} must reach the event`);
    }
});

test('the RECEIVER carries the payload too, not just the sender', () => {
    // The test above lifts selectOption — the sender. Nothing checked the
    // other end, and la-module's allowlist was silently dropping isTie and
    // tiedOptions: on a tie checkConsensus picks the "winner" by sorting the
    // tied option ids, so without those flags an arbitrary pick is
    // indistinguishable from a real majority in the exported record.
    const fn = code(lift(LA_SRC, 'trackDecisionWithConsensus(decisionData) {'));
    for (const field of ['selectedOption', 'dissenterRoles', 'voteCounts',
                         'votingPattern', 'isTie', 'tiedOptions',
                         'discussionWindowSeconds']) {
        assert.match(fn, new RegExp(`${field}: decisionData\\.${field}`),
            `${field} must survive into the logged event`);
    }
});

test('dissent is measured against the SUBMITTED answer, not the plurality', () => {
    // On the Recorder-gate path the two differ: the Recorder weighs the
    // suggestions and decides, and their own pick joins currentVotes an
    // instant before getVotingPattern runs. Comparing against the plurality
    // logged the Recorder as the sole dissenter from the team's own answer, and
    // on a tie inverted the whole team.
    assert.match(DEC, /getVotingPattern\(decidedOption = null\)/,
        'the caller has to be able to say what was actually submitted');
    assert.match(DEC, /this\.getVotingPattern\(option\.id\)/,
        'and selectOption has to pass it');
    const fn = code(lift(DEC, 'getVotingPattern(decidedOption = null) {'));
    assert.match(fn, /const reference = decidedOption \|\| pattern\.consensusResult\.winningOption;/,
        'falling back to the plurality only when the caller does not know');
    assert.ok(!/vote !== pattern\.consensusResult\.winningOption/.test(fn),
        'the plurality comparison must not come back');
});

test('locationIndex uses the field this object actually has', () => {
    // `currentLocationIndex` is app.js's name; on DecisionSystem the field is
    // `locationIndex`, set by the viewer. The wrong one would have written
    // null into every row while looking completely correct.
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    assert.match(fn, /locationIndex: this\.locationIndex \?\? null,/);
    assert.ok(!/this\.currentLocationIndex/.test(code(DEC)),
        'that field does not exist on this class');
    assert.match(DEC, /this\.locationIndex = null;/, 'and this one does');
});

test('it logs on the submitting device only', () => {
    // The mirrored copies on teammates' devices carry remote=true; logging
    // there too would multiply every team's decision count by its size.
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    const at = fn.indexOf('window.LA.trackDecisionWithConsensus({');
    const before = fn.slice(0, at);
    assert.match(before, /remote = false|remote: false/,
        'this path is the submitter by construction');
    // And the remote handler must not carry a copy of the call.
    const remoteHandler = code(DEC).indexOf('remote: true');
    if (remoteHandler !== -1) {
        const around = code(DEC).slice(remoteHandler - 600, remoteHandler + 600);
        assert.ok(!/trackDecisionWithConsensus/.test(around),
            'the mirrored path must not log a second decision_made');
    }
});

test('the call is guarded, so a missing LA cannot break a decision', () => {
    // decision-system.js also runs on surfaces without the analytics module.
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    assert.match(fn,
        /if \(window\.LA && typeof window\.LA\.trackDecisionWithConsensus === 'function'\)/);
});

test('the DOM event is still dispatched — nothing downstream is dropped', () => {
    // dialogue-system.js listens for it.
    const fn = code(lift(DEC, 'async selectOption(option, buttonElement) {'));
    assert.match(fn, /window\.dispatchEvent\(new CustomEvent\('decision-made'/);
    const at = fn.indexOf('window.LA.trackDecisionWithConsensus({');
    assert.ok(at < fn.indexOf("new CustomEvent('decision-made'"),
        'telemetry first, then the UI event');
});

test('trackDecisionWithConsensus still refuses when no session is active', () => {
    // Which is why the fix had to land first: on scene-viewer the call would
    // have been one more silent no-op.
    const fn = lift(LA_SRC, 'trackDecisionWithConsensus(decisionData) {');
    assert.match(fn, /if \(!this\.isActive\) return;/);
});

test('the consumers were already waiting for this event', () => {
    // Both ends were built; only the middle was missing.
    const TD = read('ar-app/analytics/teacher-dashboard.html');
    // The reachable export, not the deleted duplicate.
    const RDE = read('ar-app/analytics/research-analytics-export.js');
    assert.match(TD, /'decision_made'/, 'the activity feed lists it');
    assert.match(RDE, /e\.eventType === 'decision_made'/, 'the export filters on it');
});
