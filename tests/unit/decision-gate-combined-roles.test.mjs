/**
 * The writing gate and the decision gate disagreed on who the Recorder is.
 *
 * app.js's _isDesignatedWriter resolves the question through
 * TeamComposition.getCombinedRoles(). decision-system.js's _canSubmit did not:
 *
 *     return this.currentRole === 'recorder';
 *
 * a bare comparison. In a 2-member SYMMETRIC dyad, getCombinedRoles('critic', 2)
 * returns ['recorder', 'critic'] — so a student who picked the critic seat could
 * write and submit the team's written response, then hit every Decision point
 * behind "Waiting for your Recorder…". Waiting for themselves, with no Recorder
 * ever going to arrive.
 *
 * No adversary, no unusual sequence: the gate is broken for a normal 2-person team,
 * which getAllowedSizes explicitly permits for symmetric teams.
 *
 * THE SECOND HALF MATTERS AS MUCH. _recorderClaimedFromLocalTeam scanned members
 * for a literal role === 'recorder' to decide whether to show the "submit it
 * yourself" fallback. Fixing only _canSubmit would have made that scan report
 * "no Recorder claimed" for the very dyad just un-blocked — so the dyad's
 * recorder could submit AND their teammate would still see an unlock link and
 * submit too. That is precisely the two-writer clash finding the fix describes,
 * newly created by a partial fix. Both are combined-role aware now.
 *
 * BEHAVIOURAL: the two functions are lifted out and run against a stubbed
 * TeamComposition, so the assertions are about who can actually submit.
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
const DS = readFileSync(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const TC_SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'team-composition.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A method body from decision-system.js, brace-matched on its definition. */
function method(sig) {
    const at = DS.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = DS.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DS.length; i++) {
        const c = DS[i], next = DS[i + 1];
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    const out = DS.slice(at, i + 1);
    assert.ok(out.length > 40, sig + ' extracted suspiciously short');
    return out;
}

/**
 * The three gate methods as object-literal members. They are CLASS methods in
 * source, so they must be comma-separated here — joining them with newlines
 * alone is a syntax error, which is how the harness failed first time.
 */
function methodsLiteral() {
    return ['_canSubmit() {', '_holdsRecorderSeat() {', '_teamSizeForRoles() {']
        .map((sig) => method(sig).trim())
        .join(',\n');
}

/** The REAL getCombinedRoles, lifted rather than reimplemented. */
function realTeamComposition() {
    const at = TC_SRC.indexOf('getCombinedRoles(primaryRole, teamSize = null) {');
    assert.notEqual(at, -1, 'getCombinedRoles not found');
    const open = TC_SRC.indexOf('{', at);
    let depth = 0, i = open;
    for (; i < TC_SRC.length; i++) {
        if (TC_SRC[i] === '{') depth++;
        else if (TC_SRC[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = TC_SRC.slice(at, i + 1);
    // getCombinedRoles reads the seat table (seatsFor) since four roles
    // operate in every team, so the realm carries it too.
    const sAt = TC_SRC.indexOf('seatsFor(teamSize) {');
    assert.notEqual(sAt, -1, 'seatsFor not found');
    let sDepth = 0, j = TC_SRC.indexOf('{', sAt);
    for (; j < TC_SRC.length; j++) {
        if (TC_SRC[j] === '{') sDepth++;
        else if (TC_SRC[j] === '}') { sDepth--; if (sDepth === 0) break; }
    }
    const seats = TC_SRC.slice(sAt, j + 1);
    const ctx = { Object, Array, teamMembers: {} };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var TC = { teamMembers: {}, ${seats}, ${body} };`, ctx);
    return ctx.TC;
}

/**
 * Build an object carrying the real _canSubmit / _holdsRecorderSeat /
 * _teamSizeForRoles, with the given state.
 */
function gate({ role, teamMembers = null, stored = null, submitUnlocked = false,
                teamId = 'T1', tc = realTeamComposition() } = {}) {
    const src = methodsLiteral();
    const ctx = {
        window: { TeamComposition: tc },
        localStorage: {
            getItem: (k) => (k === 'marsvet-team' && stored ? JSON.stringify(stored) : null),
        },
        String, Array, Object, JSON, Error,
        console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var obj = { currentRole: null, teamId: null, teamMembers: null,
                                 submitUnlocked: false,
                                 ${src} };`, ctx);
    Object.assign(ctx.obj, { currentRole: role, teamId, teamMembers, submitUnlocked });
    return ctx.obj;
}

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('in a 2-member dyad the critic-seat holder CAN submit decisions', () => {
    // The bug. getCombinedRoles('critic', 2) === ['recorder','critic'], so the
    // student writes the response — and used to be blocked on every decision.
    const g = gate({ role: 'critic', teamMembers: [{ role: 'critic' }, { role: 'navigator' }] });
    assert.equal(g._canSubmit(), true);
});

test('their teammate in that dyad still cannot', () => {
    // The gate must still gate. navigator+narrator is not the recorder seat.
    const g = gate({ role: 'navigator', teamMembers: [{ role: 'critic' }, { role: 'navigator' }] });
    assert.equal(g._canSubmit(), false);
});

test('a literal recorder can submit at any team size', () => {
    for (const size of [2, 3, 4]) {
        const members = Array.from({ length: size }, () => ({ role: 'navigator' }));
        members[0] = { role: 'recorder' };
        const g = gate({ role: 'recorder', teamMembers: members });
        assert.equal(g._canSubmit(), true, 'size ' + size);
    }
});

test('in a FULL team the critic is NOT the recorder', () => {
    // getCombinedRoles only merges seats below four. A fix that handed the
    // seat to every critic would break the four-person case the study runs on.
    const members = [{ role: 'recorder' }, { role: 'critic' },
                     { role: 'navigator' }, { role: 'narrator' }];
    const g = gate({ role: 'critic', teamMembers: members });
    assert.equal(g._canSubmit(), false);
});

test('nor in a 3-member team', () => {
    // Dual roles are retired at size 3 — every student holds exactly one.
    const members = [{ role: 'recorder' }, { role: 'critic' }, { role: 'navigator' }];
    const g = gate({ role: 'critic', teamMembers: members });
    assert.equal(g._canSubmit(), false);
});

// ---------------------------------------------------------------------------
// Team size — the input that decides whether seats merge at all.
// ---------------------------------------------------------------------------

test('size falls back to the persisted team blob', () => {
    // The live list is not always populated on the decision surface; the
    // writing gate reads the same blob for the same reason.
    const g = gate({ role: 'critic', teamMembers: null,
                     stored: { teamMembers: [{ role: 'critic' }, { role: 'navigator' }] } });
    assert.equal(g._canSubmit(), true);
});

test('unreadable storage does not hand out the recorder seat', () => {
    const tc = realTeamComposition();
    const src = methodsLiteral();
    const ctx = {
        window: { TeamComposition: tc },
        localStorage: { getItem: () => { throw new Error('unavailable'); } },
        String, Array, Object, JSON, Error, console: { warn() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var obj = { currentRole: 'critic', teamId: 'T1', teamMembers: null,
                                 submitUnlocked: false, ${src} };`, ctx);
    // Size unknown → TeamComposition defaults to a full team → no merge.
    assert.equal(ctx.obj._canSubmit(), false);
});

test('a broken TeamComposition falls back to the literal role', () => {
    // It must not hand the seat to everyone, nor deadlock the team: the
    // pre-fix behaviour is the safe floor.
    const boom = { getCombinedRoles() { throw new Error('nope'); } };
    assert.equal(gate({ role: 'critic', teamMembers: [{}, {}], tc: boom })._canSubmit(), false);
    assert.equal(gate({ role: 'recorder', teamMembers: [{}, {}], tc: boom })._canSubmit(), true);
});

test('an absent TeamComposition falls back the same way', () => {
    const src = methodsLiteral();
    const ctx = { window: {}, localStorage: { getItem: () => null },
                  String, Array, Object, JSON, Error, console: { warn() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var obj = { currentRole: 'critic', teamId: 'T1', teamMembers: null,
                                 submitUnlocked: false, ${src} };`, ctx);
    assert.equal(ctx.obj._canSubmit(), false);
});

// ---------------------------------------------------------------------------
// The escape hatches the gate already had must survive.
// ---------------------------------------------------------------------------

test('the manual unlock still bypasses the gate', () => {
    const g = gate({ role: 'navigator', teamMembers: [{}, {}, {}], submitUnlocked: true });
    assert.equal(g._canSubmit(), true);
});

test('a solo or guest session is never gated', () => {
    // No teamId → no Recorder to wait for and no shared doc to sync through.
    assert.equal(gate({ role: 'navigator', teamId: null })._canSubmit(), true);
});

test('a missing role is never gated', () => {
    // Host pages coerce a missing role to navigator, so a null role is degenerate
    // state, not a real assignment.
    assert.equal(gate({ role: null, teamId: 'T1' })._canSubmit(), true);
});

// ---------------------------------------------------------------------------
// The second half — the earlier fix the _canSubmit change would otherwise have broken.
// ---------------------------------------------------------------------------

test('the recorder-claim scan counts a dyad combined seat', () => {
    // Left literal, it would report "no Recorder claimed" for the dyad just
    // un-blocked — showing the teammate an unlock link while the recorder can
    // also submit. Two submitters: exactly the clash the fix describes.
    const src = code(method('_recorderClaimedFromLocalTeam() {'));
    assert.match(src, /getCombinedRoles\(role, members\.length\)/);
    assert.ok(!/members\.some\(\(m\) => m && typeof m === 'object' &&\s*String\(m\.role \|\| ''\)\.toLowerCase\(\) === 'recorder'\)/.test(src),
        'the literal-only scan must be gone');
});

test('it still fails OPEN when the state is unknown', () => {
    // A genuinely recorder-less team must keep its fallback — that is what
    // makes it a fallback rather than a lock.
    const src = code(method('_recorderClaimedFromLocalTeam() {'));
    assert.match(src, /if \(!Array\.isArray\(members\) \|\| members\.length === 0\) return false;/);
    assert.match(src, /catch \(e\) \{ return false; \}/);
});

// ---------------------------------------------------------------------------
// Parity with the writing gate — the whole point of the row.
// ---------------------------------------------------------------------------

test('both gates now resolve the seat through the same helper', () => {
    assert.match(code(APP), /TeamComposition\.getCombinedRoles\(this\.currentRole, teamSize\)/);
    assert.match(code(DS), /TC\.getCombinedRoles\(role, this\._teamSizeForRoles\(\)\)/);
});

test('the bare comparison is gone from the submit gate', () => {
    const src = code(method('_canSubmit() {'));
    assert.ok(!/return this\.currentRole === 'recorder';/.test(src));
    assert.match(src, /return this\._holdsRecorderSeat\(\);/);
});
