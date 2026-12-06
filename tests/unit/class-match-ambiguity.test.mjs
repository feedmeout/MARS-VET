/**
 * The same key-order hazard as the condition heuristic, one function over,
 * deciding something costlier: which SUBJECT a student studies.
 *
 * _applyClassWeek resolves a team to its class in order:
 *
 *   1.  by the team's stored classId against cls.specId         (a real key)
 *   1b. by the browser's pseudonym mapping for older records    (a real key)
 *   2.  legacy: the class name equals, then is CONTAINED IN, the team name
 *
 * Step 2's substring branch was `classes.find(...)`, which returns the first
 * array match. "Class 1" and "Class 10" both appear in "Class 10 Team A", so
 * the winner was whichever the array happened to list first.
 *
 * What the match decides is not cosmetic:
 *   • _applyClassTrack LOCKS the specialisation picker to the matched class's
 *     track and disables it — a wrong match studies HVAC instead of Tourism,
 *     with no way for the student to correct it;
 *   • matched.week becomes the CONFIRMED week that keys the
 *     role-coordination doc every teammate reads, so a wrong week desynchs
 *     the team, not just the individual.
 *
 * Behaviour now: prefer the LONGEST matching class name, and where the
 * longest is a tie between classes that disagree about track or week, match
 * nothing. An unlocked picker is recoverable and the caller already returns
 * early without a confirmed week; a silently wrong subject is not.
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

/** The real legacy-fallback branch, lifted and run against fakes. */
function matchClass(teamName, classes) {
    const at = APP.indexOf('// 2) Legacy fallbacks for installs where team name encodes the class.');
    assert.notEqual(at, -1, 'legacy fallback block not found — moved?');
    // The no-match return that follows the block (not the `if (!matched)`
    // tests inside it).
    const end = APP.lastIndexOf('if (!matched) {', APP.indexOf('this._applyClassSettings(null);', at));
    assert.ok(end > at, 'end of the block not found');
    const src = APP.slice(at, end);

    const warnings = [];
    const run = new Function('classes', 'teamName', 'console',
        'let matched = null; const _this = { teamName };\n' +
        src.replace(/this\.teamName/g, '_this.teamName') + '\n return matched;');
    const matched = run(classes, teamName, { warn: (m) => warnings.push(String(m)), log() {} });
    return { matched: matched ? matched.name : null, warnings };
}

const TOURISM_W2 = { name: 'Class 10', track: 'tourism', week: 2 };
const HVAC_W1 = { name: 'Class 1', track: 'hvac', week: 1 };

test('the longest matching class name wins — "Class 10" beats "Class 1"', () => {
    // The finding: matchClass returned whichever came first in the array.
    const forwards = matchClass('Class 10 Team A', [HVAC_W1, TOURISM_W2]);
    const backwards = matchClass('Class 10 Team A', [TOURISM_W2, HVAC_W1]);
    assert.equal(forwards.matched, 'Class 10');
    assert.equal(backwards.matched, 'Class 10', 'and it must not depend on array order');
});

test('an exact class-name match still wins outright', () => {
    const r = matchClass('Class 1', [TOURISM_W2, HVAC_W1]);
    assert.equal(r.matched, 'Class 1');
});

test('a single unambiguous substring match is unchanged', () => {
    const r = matchClass('Team 7B rocks', [{ name: '7B', track: 'tourism', week: 3 }]);
    assert.equal(r.matched, '7B');
});

test('equally-specific classes on DIFFERENT tracks match nothing, and say so', () => {
    // Locking a student into the wrong subject is silent and uncorrectable
    // from inside the app; leaving the picker unlocked is neither.
    const r = matchClass('AB squad', [
        { name: 'A', track: 'hvac', week: 1 },
        { name: 'B', track: 'tourism', week: 1 },
    ]);
    assert.equal(r.matched, null, 'must not pick one of two equally good answers');
    assert.equal(r.warnings.length, 1, 'and must not do it quietly');
    assert.match(r.warnings[0], /differ in track or week/);
});

test('equally-specific classes differing only in WEEK also match nothing', () => {
    // The week is not cosmetic either — it keys the shared role-coordination
    // doc, so a wrong one desynchs the whole team.
    const r = matchClass('AB squad', [
        { name: 'A', track: 'hvac', week: 1 },
        { name: 'B', track: 'hvac', week: 4 },
    ]);
    assert.equal(r.matched, null);
    assert.equal(r.warnings.length, 1);
});

test('equally-specific classes that AGREE still match — no false alarm', () => {
    // Ambiguity only matters when it changes the outcome.
    const r = matchClass('AB squad', [
        { name: 'A', track: 'hvac', week: 2 },
        { name: 'B', track: 'hvac', week: 2 },
    ]);
    assert.equal(r.matched, 'A');
    assert.equal(r.warnings.length, 0);
});

test('no match at all stays no match', () => {
    const r = matchClass('Team Zeta', [HVAC_W1, TOURISM_W2]);
    assert.equal(r.matched, null);
    assert.equal(r.warnings.length, 0);
});

test('the stored-key lookups still come first in the source', () => {
    // The heuristic is a LEGACY fallback. If it ever ran before the specId
    // and pseudonym lookups, it would start deciding cases that have a real
    // key available — which is the whole failure under test.
    const specAt = APP.indexOf('c.specId === teamClassId');
    const pseudoAt = APP.indexOf('lookupClassroomPseudoId(c.name)');
    const legacyAt = APP.indexOf('// 2) Legacy fallbacks for installs where team name encodes the class.');
    assert.ok(specAt !== -1 && pseudoAt !== -1 && legacyAt !== -1);
    assert.ok(specAt < legacyAt, 'specId lookup must precede the name heuristic');
    assert.ok(pseudoAt < legacyAt, 'pseudonym lookup must precede the name heuristic');
});
