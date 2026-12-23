/**
 * The writing gate and the decision gate agree on who the Recorder is.
 *
 * app.js's _isDesignatedWriter resolves the question through
 * TeamComposition.getCombinedRoles(). decision-system.js's _canSubmit does the
 * same, not a bare `return this.currentRole === 'recorder'`. In a 2-member
 * SYMMETRIC dyad, getCombinedRoles('critic', 2) returns ['recorder', 'critic'], so
 * the student who picked the critic seat can write and submit the team's written
 * response and must not then be held at every Decision point behind "Waiting for
 * your Recorder…", waiting for themselves. This is the normal 2-person team, which
 * getAllowedSizes explicitly permits for symmetric teams.
 *
 * The second half matters as much. _recorderClaimedFromLocalTeam must not scan
 * members for a literal role === 'recorder' to decide whether to show the "submit
 * it yourself" fallback: it would report "no Recorder claimed" for the very dyad
 * just un-blocked, so the dyad's recorder could submit AND their teammate would
 * still see an unlock link and submit too (a two-writer clash). Both are
 * combined-role aware.
 *
 * With the Recorder's seat (js/recorder-seat.js) the gate asks who sends once the
 * seat has passed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DS = readFileSync(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
const APP = appSource();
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
    return ['_canSubmit() {', '_holdsRecorderSeat() {', '_teamSizeForRoles() {', '_seatHolder() {', '_heldRoles() {', '_researchWithdrawn() {']
        .map((sig) => method(sig).trim())
        .join(',\n');
}

/** The REAL getCombinedRoles, lifted instead of reimplemented. */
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
function gate({ role, teamMembers = null, stored = null, seat = null,
                teamId = 'T1', tc = realTeamComposition() } = {}) {
    const src = methodsLiteral();
    const ctx = {
        window: { TeamComposition: tc,
                  MARSVET_RecorderSeat: seat ? { state: () => ({ holder: seat, reason: seat === 'recorder' ? 'present' : 'seated' }) } : undefined },
        localStorage: {
            getItem: (k) => (k === 'marsvet-team' && stored ? JSON.stringify(stored) : null),
        },
        String, Array, Object, JSON, Error,
        console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    if (stored?.teamMaxSize) {
        ctx.window.localStorage = ctx.localStorage;
        vm.runInContext(readFileSync(resolve(repo, 'ar-app/js/team-size.js'), 'utf8'), ctx);
    }
    vm.runInContext(`var obj = { currentRole: null, teamId: null, teamMembers: null,
                                 ${src} };`, ctx);
    Object.assign(ctx.obj, { currentRole: role, teamId, teamMembers });
    return ctx.obj;
}

// ---------------------------------------------------------------------------
// The defect case.
// ---------------------------------------------------------------------------

test('in a 2-member dyad the critic-seat holder CAN submit decisions', () => {
    // The bug. getCombinedRoles('critic', 2) === ['recorder','critic'], so the
    // student writes the response — and is not blocked on every decision.
    const g = gate({ role: 'critic', teamMembers: [{ role: 'critic' }, { role: 'navigator' }] });
    assert.equal(g._canSubmit(), true);
});

test('the first two arrivals in a four-seat team are not paired', () => {
    const stored = { teamMaxSize: 4, teamRosterSize: 4, teamMembers: [{ role: 'recorder' }, { role: 'critic' }] };
    const critic = gate({ role: 'critic', stored, seat: 'recorder' });
    assert.equal(critic._canSubmit(), false);
    assert.deepEqual([...critic._heldRoles()], ['critic']);
    assert.equal(gate({ role: 'recorder', stored, seat: 'recorder' })._canSubmit(), true);
    assert.equal(gate({ role: 'critic', stored, seat: 'critic' })._canSubmit(), true);
    assert.equal(gate({ role: 'recorder', stored, seat: 'critic' })._canSubmit(), false);
});

test('a late partner does not change who holds the paired roles', () => {
    const stored = { teamMaxSize: 3, teamRosterSize: 3, teamMembers: [{ role: 'navigator' }] };
    assert.equal(gate({ role: 'navigator', stored, seat: 'narrator' })._canSubmit(), true);
    assert.equal(gate({ role: 'critic', stored: { ...stored, teamMaxSize: 2, teamRosterSize: 2 } })._canSubmit(), true);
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
    vm.runInContext(`var obj = { currentRole: 'critic', teamId: 'T1', teamMembers: null, ${src} };`, ctx);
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
    vm.runInContext(`var obj = { currentRole: 'critic', teamId: 'T1', teamMembers: null, ${src} };`, ctx);
    assert.equal(ctx.obj._canSubmit(), false);
});

// ---------------------------------------------------------------------------
// The Recorder's seat: who sends once the seat has passed.
// ---------------------------------------------------------------------------

test('once the seat has passed to the Critic, the Critic sends and nobody else does', () => {
    const four = [{ role: 'recorder' }, { role: 'critic' }, { role: 'navigator' }, { role: 'narrator' }];
    assert.equal(gate({ role: 'critic', teamMembers: four, seat: 'critic' })._canSubmit(), true);
    assert.equal(gate({ role: 'navigator', teamMembers: four, seat: 'critic' })._canSubmit(), false);
    // A Recorder whose phone comes back suggests like everyone else.
    assert.equal(gate({ role: 'recorder', teamMembers: four, seat: 'critic' })._canSubmit(), false);
    // With the Recorder there, the seat is theirs as before.
    assert.equal(gate({ role: 'recorder', teamMembers: four, seat: 'recorder' })._canSubmit(), true);
    assert.equal(gate({ role: 'critic', teamMembers: four, seat: 'recorder' })._canSubmit(), false);
});

test('the seat passes to a combined seat as a whole', () => {
    // Team of three: one student holds Navigator+Narrator; the seat passed to
    // the Narrator reaches them.
    const three = [{ role: 'recorder' }, { role: 'critic' }, { role: 'navigator' }];
    assert.equal(gate({ role: 'navigator', teamMembers: three, seat: 'narrator' })._canSubmit(), true);
    assert.equal(gate({ role: 'critic', teamMembers: three, seat: 'narrator' })._canSubmit(), false);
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
// The second half — the roles the gate compares with the seat's holder.
// ---------------------------------------------------------------------------

test('the roles held count a dyad combined seat', () => {
    // Left literal, a dyad's critic-seat holder would read as the Critic
    // alone: an heir the seat could pass to while they ARE the Recorder.
    const g = gate({ role: 'critic', teamMembers: [{ role: 'critic' }, { role: 'navigator' }] });
    assert.deepEqual([...g._heldRoles()].sort(), ['critic', 'recorder']);
    const src = code(method('_heldRoles() {'));
    assert.match(src, /TC\.getCombinedRoles\(role, this\._teamSizeForRoles\(\)\)/);
});

test('and fall back to the picked role when the composition cannot answer', () => {
    const boom = { getCombinedRoles() { throw new Error('nope'); } };
    assert.deepEqual([...gate({ role: 'critic', teamMembers: [{}, {}], tc: boom })._heldRoles()], ['critic']);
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
