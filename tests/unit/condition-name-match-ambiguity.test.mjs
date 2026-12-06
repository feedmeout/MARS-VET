/**
 * Which arm of the 2x2 a student ends up in was decided, in one fallback
 * path, by object key order.
 *
 * loadConditionFromClassAssignment resolves the study condition in order:
 *
 *   1. the team record's own `condition`               (authoritative)
 *   2. conditionAssignments[teamName]                  (exact)
 *   3. "the team name CONTAINS a class name"           (heuristic)
 *
 * Step 3 used to be a for/break over Object.entries: the FIRST class whose
 * name appeared anywhere in the team name won. With classes "Class 1" and
 * "Class 10", the team "Class 10 Team A" matches both, and which one it got
 * depended on the order the assignments object happened to be built in.
 *
 * That is a silent mis-assignment: the student runs the wrong arm, their
 * events are logged under it, and nothing in the app or the export says so.
 * For a factorial design the wrong condition is worse than no condition,
 * because no condition is visible and recoverable.
 *
 * WHEN THE HEURISTIC PATH RUNS. Only when the team carries no condition of its own —
 * which is exactly the state the class-pin defect could produce, where teams
 * were minted from an unlocked picker instead of inheriting the class's arm.
 * The two compound. It also reads a teacher-side localStorage key, so in
 * practice it bites on a shared or kiosk device, where teacher and student
 * share a browser profile.
 *
 * Behaviour now: prefer the LONGEST matching class name (most specific), and
 * where the longest match is a tie between classes in DIFFERENT arms, assign
 * nothing and warn.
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

/** Lift the method and run it against fakes, so the tests exercise behaviour. */
function resolveCondition(teamName, assignments, teamCondition = null) {
    const at = APP.indexOf('\n    loadConditionFromClassAssignment() {');
    assert.notEqual(at, -1, 'loadConditionFromClassAssignment not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    const src = APP.slice(at, i + 1).trim();

    const applied = [];
    const warnings = [];
    const store = { 'marsvet-condition-assignments': JSON.stringify(assignments) };
    const win = {
        TeamManager: { getTeamById: () => (teamCondition ? { condition: teamCondition } : null) },
        ConditionSystem: { setCondition: (c) => applied.push(c) },
    };
    // The method reads `window.TeamManager` but then calls the bare global —
    // identical in a browser, so both names are supplied here.
    const C = new Function('window', 'TeamManager', 'localStorage', 'console', 'return class S {\n' +
        '  constructor() { this.teamName = ""; this.teamId = "T001"; this.currentSpecialization = "tourism"; }\n' +
        '  maybeShowPaperNotice() {}\n' +
        src.replace(/^\s*/, '') + '\n}')(
        win,
        win.TeamManager,
        { getItem: (k) => (k in store ? store[k] : null) },
        { log() {}, warn: (m) => warnings.push(String(m)) }
    );
    const s = new C();
    s.teamName = teamName;
    s.loadConditionFromClassAssignment();
    return { applied: applied[0] || null, warnings };
}

const AR_A = { condition: 'AR_ASYMMETRIC' };
const AR_S = { condition: 'AR_SYMMETRIC' };

test('the team record’s own condition still wins outright', () => {
    // The authoritative source. The heuristic must never get a look in.
    const r = resolveCondition('Class 10 Team A', { 'Class 1': AR_S }, 'AR_ASYMMETRIC');
    assert.equal(r.applied, 'AR_ASYMMETRIC');
});

test('an exact team-name key still wins over any substring match', () => {
    const r = resolveCondition('Class 1', { 'Class 1': AR_A, 'Clas': AR_S });
    assert.equal(r.applied, 'AR_ASYMMETRIC');
});

test('the longest matching class name wins — "Class 10" beats "Class 1"', () => {
    // The finding. Both match; the answer used to depend on key order.
    const forwards = resolveCondition('Class 10 Team A', { 'Class 1': AR_S, 'Class 10': AR_A });
    const backwards = resolveCondition('Class 10 Team A', { 'Class 10': AR_A, 'Class 1': AR_S });
    assert.equal(forwards.applied, 'AR_ASYMMETRIC');
    assert.equal(backwards.applied, 'AR_ASYMMETRIC', 'and the answer must not depend on key order');
});

test('an unambiguous single match is unchanged', () => {
    const r = resolveCondition('Team 7A', { '7A': AR_S });
    assert.equal(r.applied, 'AR_SYMMETRIC');
});

test('equally-specific classes in DIFFERENT arms assign nothing, and say so', () => {
    // Guessing here silently contaminates the design. Declining does not.
    const r = resolveCondition('AB team', { 'A': AR_A, 'B': AR_S });
    assert.equal(r.applied, null, 'must not pick one of two equally good answers');
    assert.equal(r.warnings.length, 1, 'and must not do it quietly');
    assert.match(r.warnings[0], /different arms/);
});

test('equally-specific classes that AGREE still assign — no false alarm', () => {
    // Ambiguity only matters when it changes the outcome.
    const r = resolveCondition('AB team', { 'A': AR_A, 'B': { condition: 'AR_ASYMMETRIC' } });
    assert.equal(r.applied, 'AR_ASYMMETRIC');
    assert.equal(r.warnings.length, 0);
});

test('no match at all assigns nothing', () => {
    const r = resolveCondition('Team Zeta', { 'Class 1': AR_A });
    assert.equal(r.applied, null);
});

test('a corrupt assignments blob is still survivable', () => {
    // The method runs during startup; a throw here took the screen.
    const at = APP.indexOf('loadConditionFromClassAssignment() {');
    const body = APP.slice(at, at + 2600);
    assert.match(body, /try \{/, 'the parse stays guarded');
    assert.match(body, /!Array\.isArray\(_parsed\)/, 'and the shape stays checked');
});
