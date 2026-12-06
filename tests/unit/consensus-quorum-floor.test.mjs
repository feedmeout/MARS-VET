/**
 * The consensus quorum had a floor on one branch and not the other.
 *
 * The fix rewrote the unanimity test as
 *
 *     totalVoters >= Math.max(2, this.teamSize)
 *
 * and said why the max(2, …) is there: "_resolveTeamSize()'s last fallback can
 * hand back a 1-member roster, and a lone device must not report unanimity on
 * its own single vote." It then left the branch immediately below it alone,
 * recorded as "the majority rule is unchanged — it was already correctly
 * sized".
 *
 * It is correctly sized, for every team size from two up. At teamSize 1 it
 * reads `1 > 0.5`, so the same lone device the line above refuses certifies
 * consensus one line later — isMajority true, consensusReached true,
 * isUnanimous false. Run against the real checkConsensus, that is the ONLY row
 * of the table that comes out wrong; an earlier fix's own arithmetic table checks
 * unanimous(1,1,1) and stops one row short of majority(1,1).
 *
 * teamSize 1 is not hypothetical. TeamSize.forGating has no lower clamp, on
 * purpose — a one-student roster must not become a gate waiting for someone
 * who is not on it — so presence of 1 reaches _resolveTeamSize intact. Two
 * separate fixes have already closed routes to it (an earlier fix's roster mirror, and
 * the refresh-from-the-live-doc in app.js), and BOTH were found because "the
 * consensus majority clears on one vote" was the visible symptom. Nothing in
 * checkConsensus enforced the invariant they were restoring.
 *
 * consensusReached is study data: it feeds the collaboration measures in the
 * export. A floor here costs nothing at any real size — a dyad still needs
 * both votes — and stops the whole class of team-size regression before it
 * reaches the record.
 *
 * BEHAVIOURAL: the real checkConsensus is lifted and run.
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
const DS = read('ar-app/js/decision-system.js');
const TS = read('ar-app/js/team-size.js');

/** A class method, brace-matched from its definition, strings and comments aware. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let depth = 0, i = src.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/** The REAL checkConsensus, over stubbed vote state. */
const ctx = { Object, Set, Date, Math, console: { warn() {}, log() {} } };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext('var obj = { currentVotes: {}, teamSize: 4, currentDecision: null,'
    + ' votingStartTime: null, ' + method(DS, 'checkConsensus() {') + ' };', ctx);

function consensus(votes, teamSize) {
    ctx.obj.currentVotes = votes;
    ctx.obj.teamSize = teamSize;
    return ctx.obj.checkConsensus();
}

// ── the finding ──────────────────────────────────────────────────────────────

test('a lone device cannot certify a MAJORITY on its own vote either', () => {
    const r = consensus({ navigator: 'A' }, 1);
    assert.equal(r.isMajority, false, '1 > 0.5 was true, and this is the whole bug');
    assert.equal(r.consensusReached, false, 'which is what reaches the export');
    assert.equal(r.isUnanimous, false, 'the branch above already refused it');
});

test('the row the earlier table stopped one short of', () => {
    // unanimous(1,1,1) is asserted false there. majority(1,1) was not asserted.
    const majority = (maxVotes, totalVoters, teamSize) =>
        totalVoters >= 2 && maxVotes > teamSize / 2;
    assert.equal(majority(1, 1, 1), false);
});

// ── and nothing else moved ───────────────────────────────────────────────────

test('every real team size behaves exactly as before', () => {
    const row = (votes, size) => {
        const r = consensus(votes, size);
        return [r.isUnanimous, r.isMajority, r.consensusReached];
    };
    // dyad
    assert.deepEqual(row({ a: 'A' }, 2), [false, false, false], 'one of two is nothing');
    assert.deepEqual(row({ a: 'A', b: 'A' }, 2), [true, true, true], 'both, agreeing');
    assert.deepEqual(row({ a: 'A', b: 'B' }, 2), [false, false, false], 'both, split');
    // trio
    assert.deepEqual(row({ a: 'A', b: 'A' }, 3), [false, true, true], '2-of-3 is a majority');
    assert.deepEqual(row({ a: 'A', b: 'A', c: 'A' }, 3), [true, true, true]);
    // four
    assert.deepEqual(row({ a: 'A', b: 'A' }, 4), [false, false, false], '2-of-4 is neither');
    assert.deepEqual(row({ a: 'A', b: 'A', c: 'A' }, 4), [false, true, true]);
    assert.deepEqual(row({ a: 'A', b: 'A', c: 'A', d: 'A' }, 4), [true, true, true]);
});

test('a two-voter split still reaches nothing', () => {
    // The floor is a quorum, not a shortcut: two voters who disagree are not a
    // majority at any size.
    const r = consensus({ a: 'A', b: 'B' }, 4);
    assert.equal(r.isMajority, false);
    assert.equal(r.isTie, true, 'and the tie is still surfaced, not hidden');
});

test('the quorum is on the count of voters, not the winning tally', () => {
    // maxVotes >= 2 would have been the wrong floor: at teamSize 3, one option
    // on 2 votes out of 2 voters is a real majority and must still pass, while
    // a single voter must not — the distinguishing input is totalVoters.
    assert.equal(consensus({ a: 'A', b: 'A' }, 3).isMajority, true);
    assert.match(method(DS, 'checkConsensus() {'),
        /if \(totalVoters >= 2 && maxVotes > this\.teamSize \/ 2\) \{/);
});

// ── the premise: teamSize 1 is reachable ─────────────────────────────────────

test('forGating really can answer 1, and says so', () => {
    // If it ever gains a lower clamp the floor here becomes belt-and-braces
    // rather than load-bearing — worth noticing, not worth breaking on. What
    // must not happen again is the docstring claiming a floor the code does
    // not have: that is how the majority branch got read as safe.
    const fg = method(TS, 'function forGating(liveMembers, teamId) {');
    assert.ok(!/Math\.max\(\s*2\s*,/.test(fg), 'no lower clamp in forGating');
    const doc = TS.slice(TS.lastIndexOf('/**', TS.indexOf('function forGating')),
                         TS.indexOf('function forGating'));
    assert.match(doc, /@returns \{number\} 1\.\.4/,
        'the docstring must not promise a floor the code does not enforce');
});

test('and the branch above still has its own floor', () => {
    // The two must not drift apart again in the other direction.
    assert.match(method(DS, 'checkConsensus() {'),
        /uniqueVotes\.length === 1 && totalVoters >= Math\.max\(2, this\.teamSize\)/);
});
