/**
 * Render paths look a classroom id up; they never allocate one.
 *
 * PseudonymisedIds offers two ways to turn a class name into a C## id:
 *
 *   getClassroomPseudoId(name)     returns the mapping, ALLOCATING a new id
 *                                  when there is none.
 *   lookupClassroomPseudoId(name)  returns the mapping or null ("Meant for UI
 *                                  code that just wants to look up an existing
 *                                  mapping").
 *
 * TeamManager.createTeam uses the allocating one on purpose ("createTeam is a
 * deliberate write, not a hot render path"). Two render-reachable paths must not:
 *
 *   TeamManager.setClassCondition (reached from the Teams sub-tab render, it keeps
 *     every team's condition matching the class's pinned research arm). A freshly
 *     minted C## matches no existing team, so the restamp would find nothing, and
 *     the class NAME would be permanently repointed at an id none of its data
 *     carries: the orphaning the rename path goes to lengths to prevent, plus one
 *     of the ninety-nine ids the C## format can hold, spent for nothing.
 *
 *   mcSyncRevisionForClass (its own comment: "safe to call on every class
 *     render"). A class with no spec id would mint one, and the state:'revision'
 *     marker would be written under an id none of the class's teams carry, so
 *     revision mode would never arrive for that class.
 *
 * An unmapped name resolves to nothing and the operation no-ops; ids get assigned
 * on write paths that mean it. The functions are pinned behaviourally, against a
 * PseudonymisedIds stand-in that FAILS the test if allocation is attempted. A grep
 * for the method name would pass the moment someone reintroduced the call through a
 * variable or a helper.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const TM = readSource(resolve(repo, 'ar-app', 'js', 'team-manager.js'), 'utf8');
const HUB = readSource(resolve(repo, 'ar-app', 'hub.html'), 'utf8');
const IDS = readSource(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a function/method body out of `src`, starting at `at`. */
function bodyAt(src, at) {
    const open = src.indexOf('{', at);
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
    assert.equal(depth, 0, 'braces did not balance');
    return src.slice(at, i + 1);
}

// ---------------------------------------------------------------------------
// The premise: the two methods really do differ in the way the header says.
// ---------------------------------------------------------------------------

test('getClassroomPseudoId allocates and lookupClassroomPseudoId does not', () => {
    // If the premise ever stopped being true, every assertion below would be
    // guarding a distinction that no longer exists.
    const getAt = IDS.indexOf('getClassroomPseudoId(internalClassId) {');
    const lookAt = IDS.indexOf('lookupClassroomPseudoId(internalClassId) {');
    assert.notEqual(getAt, -1, 'getClassroomPseudoId is gone — renamed?');
    assert.notEqual(lookAt, -1, 'lookupClassroomPseudoId is gone — renamed?');
    assert.match(strip(bodyAt(IDS, getAt)), /assignClassroomId\(/,
        'getClassroomPseudoId no longer allocates — this whole file may be moot');
    assert.ok(!/assignClassroomId\(/.test(strip(bodyAt(IDS, lookAt))),
        'lookupClassroomPseudoId now allocates — the safe variant is gone');
});

// ---------------------------------------------------------------------------
// setClassCondition — behavioural.
// ---------------------------------------------------------------------------

/**
 * Run the REAL setClassCondition with a PseudonymisedIds stand-in that records
 * every call and throws if the allocating variant is used.
 */
function runSetClassCondition({ mapped = {}, teams = [], name = 'Β2 Τουρισμού' } = {}) {
    const at = TM.indexOf('setClassCondition(classNameOrId, condition) {');
    assert.notEqual(at, -1, 'setClassCondition is gone — renamed?');
    const src = bodyAt(TM, at);

    const calls = [];
    const stored = { teams: teams.map((t) => ({ ...t })) };
    const synced = [];

    const PseudonymisedIds = {
        isSpecFormat: (s) => /^C\d{2}$/.test(String(s || '')),
        lookupClassroomPseudoId: (n) => { calls.push('lookup:' + n); return mapped[n] || null; },
        getClassroomPseudoId: (n) => {
            calls.push('ALLOCATE:' + n);
            // Deliberately not throwing: throwing would be caught by the
            // function's own try/catch and look like a graceful fallback. A
            // recorded call that the assertions then reject cannot be swallowed.
            mapped[n] = 'C99';
            return 'C99';
        }
    };
    const win = { PseudonymisedIds, AppState: undefined };
    const host = {
        getStoredData: () => stored,
        setStoredData: (d) => { host._saved = d; },
        syncTeacherFieldsToFirebase: (t) => { synced.push(t.id); return Promise.resolve(true); }
    };

    const fn = new Function('window', 'PseudonymisedIds', 'return function (classNameOrId, condition) '
        + src.slice(src.indexOf('{')) + ';')(win, PseudonymisedIds);
    const res = fn.call(host, name, 'AR_ASYMMETRIC');
    return { res, calls, stored, synced, saved: host._saved };
}

test('setClassCondition restamps the mapped class as before', () => {
    // It must not change the working case.
    const { res, stored } = runSetClassCondition({
        mapped: { 'Β2 Τουρισμού': 'C03' },
        teams: [
            { id: 'T001', classId: 'C03', condition: 'PAPER_SYMMETRIC' },
            { id: 'T002', classId: 'C03', condition: 'AR_ASYMMETRIC' },
            { id: 'T003', classId: 'C04', condition: 'PAPER_SYMMETRIC' }
        ]
    });
    assert.equal(res.changed, 1, 'expected only the contradicting team in this class');
    assert.equal(stored.teams[0].condition, 'AR_ASYMMETRIC');
    assert.equal(stored.teams[2].condition, 'PAPER_SYMMETRIC', 'another class was restamped');
});

test('an UNMAPPED class name never triggers an allocation', () => {
    // Without the guard setClassCondition recorded ALLOCATE and minted C99.
    const { calls, res } = runSetClassCondition({
        mapped: {},
        teams: [{ id: 'T001', classId: 'C03', condition: 'PAPER_SYMMETRIC' }]
    });
    const allocated = calls.filter((c) => c.startsWith('ALLOCATE:'));
    assert.deepEqual(allocated, [],
        'setClassCondition allocated a classroom id from a render path: ' + allocated.join(', '));
    assert.equal(res.changed, 0, 'nothing should match an unresolvable class');
});

test('and it does not repoint the class name at a new id', () => {
    // The lasting damage was to the MAPPING, not to the return value.
    const mapped = {};
    runSetClassCondition({ mapped, teams: [{ id: 'T001', classId: 'C03', condition: 'X' }] });
    assert.deepEqual(Object.keys(mapped), [],
        'the classroom mapping was mutated by a read path: ' + JSON.stringify(mapped));
});

test('a name already in spec format is used directly, with no lookup at all', () => {
    const { calls, res, stored } = runSetClassCondition({
        mapped: {},
        name: 'C07',
        teams: [{ id: 'T009', classId: 'C07', condition: 'PAPER_SYMMETRIC' }]
    });
    assert.deepEqual(calls, [], 'a spec-format id should need no resolution: ' + calls.join(', '));
    assert.equal(res.changed, 1);
    assert.equal(stored.teams[0].condition, 'AR_ASYMMETRIC');
});

test('it still syncs only the teams it changed', () => {
    // Field-scoping: worth holding onto while editing setClassCondition.
    const { synced } = runSetClassCondition({
        mapped: { 'Β2 Τουρισμού': 'C03' },
        teams: [
            { id: 'T001', classId: 'C03', condition: 'PAPER_SYMMETRIC' },
            { id: 'T002', classId: 'C03', condition: 'AR_ASYMMETRIC' }
        ]
    });
    assert.deepEqual(synced, ['T001'], 'synced the wrong set of teams');
});

test('no condition and no class name are still refused outright', () => {
    const at = TM.indexOf('setClassCondition(classNameOrId, condition) {');
    assert.match(strip(bodyAt(TM, at)),
        /if \(!classNameOrId \|\| !condition\) return \{ changed: 0/,
        'the guard on empty arguments is gone');
});

// ---------------------------------------------------------------------------
// mcSyncRevisionForClass — the hub side.
// ---------------------------------------------------------------------------

test('the revision sync looks up without allocating', () => {
    const at = HUB.indexOf('async function mcSyncRevisionForClass(cls) {');
    assert.notEqual(at, -1, 'mcSyncRevisionForClass is gone — renamed?');
    // Only the resolution line matters; the rest of the body legitimately
    // writes. Cut at the guard that follows it.
    const body = strip(bodyAt(HUB, at));
    const upto = body.slice(0, body.indexOf('if (!classId) return;'));
    assert.match(upto, /lookupClassroomPseudoId\(/, 'it does not use the lookup variant');
    assert.ok(!/getClassroomPseudoId\(/.test(upto),
        'the revision sync still allocates a classroom id on a render path');
});

test('and it bails when nothing resolves, rather than writing a marker', () => {
    // Writing under an unresolved id is the failure that looks like success:
    // the marker exists, and no student can ever match it.
    const at = HUB.indexOf('async function mcSyncRevisionForClass(cls) {');
    assert.match(strip(bodyAt(HUB, at)), /if \(!classId\) return;/,
        'an unresolved class no longer stops the write');
});

test('the lookup is feature-detected', () => {
    // hub.html loads PseudonymisedIds as a plain script; an older cached copy
    // without the lookup helper would otherwise throw inside a render.
    const at = HUB.indexOf('async function mcSyncRevisionForClass(cls) {');
    const body = strip(bodyAt(HUB, at));
    assert.match(body.slice(0, body.indexOf('if (!classId) return;')),
        /typeof PseudonymisedIds\.lookupClassroomPseudoId === 'function'/,
        'the helper is called without checking it exists');
});

// ---------------------------------------------------------------------------
// The write paths keep allocating — that is the point of the distinction.
// ---------------------------------------------------------------------------

test('createTeam still allocates, deliberately', () => {
    // The rule is read-vs-write, not "never allocate". createTeam is the write,
    // and it is where a class first earns its id in the student app and the
    // sandbox. Turning the allocation into a lookup would leave those teams unmapped.
    // Anchored PAST the signature on purpose: createTeam's parameter has an
    // object default, so brace-matching from the function name grabs that empty
    // literal and returns a two-character "body" that contains nothing.
    const SIG = 'createTeam(options = {})';
    const at = TM.indexOf(SIG);
    assert.notEqual(at, -1, 'createTeam is gone or its signature changed');
    const body = strip(bodyAt(TM, at + SIG.length));
    assert.match(body, /getClassroomPseudoId\(rawClassId\)/,
        'createTeam stopped allocating — teams created outside the hub lose their class id');
});

test('the class-record stamp still allocates too', () => {
    // saveClasses assigning a spec id to a class that has none is the canonical
    // write path for C## ids.
    const at = HUB.indexOf('if (out.specId) return out;');
    assert.notEqual(at, -1, 'the specId stamping block is gone — moved?');
    const seg = strip(HUB.slice(at, at + 700));
    assert.match(seg, /lookupClassroomPseudoId\(c\.name\)/, 'it should try the cheap lookup first');
    assert.match(seg, /getClassroomPseudoId\(c\.name\)/,
        'the stamp must still be able to allocate, or classes never get an id');
});
