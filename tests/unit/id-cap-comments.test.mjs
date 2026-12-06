/**
 * The id module's header and JSDoc still quoted the original 80-student
 * cohort caps (S001–S080, T001–T020, C01–C04) that the constants stopped
 * matching when they were raised for real deployment (MAX_STUDENTS 500,
 * MAX_TEAMS 150, MAX_CLASSROOMS 30; the regexes allow S999 / T999 / C99).
 *
 * The block explaining the raise sits right beside the constants, but the
 * file header, the regex comment and the @returns lines of assignStudentId,
 * assignTeamId and assignClassroomId carried the old numbers — a comment
 * describing capacities the code does not have. They now state the current
 * caps and name the MAX_* constant each comes from.
 *
 * The assertions derive the expected ranges FROM the MAX_* constants in the
 * source, so the next raise cannot leave the header stale without failing
 * here. Nothing executable changed.
 *
 * Fails against the unmodified tree: 3 of 3.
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
const PSEUDO = readFileSync(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

const constant = (name) => {
    const m = PSEUDO.match(new RegExp('^\\s*' + name + ':\\s*(\\d+),', 'm'));
    assert.ok(m, name + ' must still be a literal constant');
    return parseInt(m[1], 10);
};
const MAX_STUDENTS = constant('MAX_STUDENTS');
const MAX_TEAMS = constant('MAX_TEAMS');
const MAX_CLASSROOMS = constant('MAX_CLASSROOMS');
const pad3 = (n) => String(n).padStart(3, '0');
const pad2 = (n) => String(n).padStart(2, '0');

/** The file header: everything before the object literal opens. */
const header = PSEUDO.slice(0, PSEUDO.indexOf('const PseudonymisedIds = {'));

test('the file header states the caps the constants actually hold', () => {
    assert.ok(header.includes(`S001–S${pad3(MAX_STUDENTS)} (${MAX_STUDENTS} students max`),
        'students line must match MAX_STUDENTS');
    assert.ok(header.includes(`T001–T${pad3(MAX_TEAMS)} (${MAX_TEAMS} teams max`),
        'teams line must match MAX_TEAMS');
    assert.ok(header.includes(`C01–C${pad2(MAX_CLASSROOMS)} (${MAX_CLASSROOMS} classrooms`),
        'classrooms line must match MAX_CLASSROOMS');
    for (const stale of ['S080', 'T020', 'C04', '80 students', '20 teams', '4 classrooms']) {
        assert.ok(!header.includes(stale), 'stale cohort cap still in the header: ' + stale);
    }
});

test('the @returns ranges on the three assign* methods quote the current caps', () => {
    const jsdocBefore = (sig) => {
        const at = PSEUDO.indexOf(sig);
        assert.notEqual(at, -1, 'missing: ' + sig);
        return PSEUDO.slice(PSEUDO.lastIndexOf('/**', at), at);
    };
    assert.match(jsdocBefore('    assignStudentId(internalId, classroomId, options) {'),
        new RegExp('@returns \\{string\\} Pseudonymised ID in format "S001"–"S' + pad3(MAX_STUDENTS) + '"'));
    assert.match(jsdocBefore('    assignTeamId(internalTeamId, classroomId) {'),
        new RegExp('@returns \\{string\\} Pseudonymised ID in format "T001"–"T' + pad3(MAX_TEAMS) + '"'));
    assert.match(jsdocBefore('    assignClassroomId(internalClassId) {'),
        new RegExp('@returns \\{string\\} Pseudonymised ID in format "C01"–"C' + pad2(MAX_CLASSROOMS) + '"'));
    assert.ok(!/"S001"–"S080"|"T001"–"T020"|"C01"–"C04"/.test(PSEUDO),
        'an old-cohort @returns range survives somewhere in the file');
});

test('the regex comment no longer presents the old cohort as the spec', () => {
    const at = PSEUDO.indexOf('    STUDENT_ID_REGEX: /^S\\d{3}$/,');
    assert.notEqual(at, -1);
    const comment = PSEUDO.slice(PSEUDO.lastIndexOf('\n\n', at), at);
    assert.ok(!comment.includes('S001–S080'), 'the regex comment still cites S001–S080');
    assert.match(comment, /S001–S999 \/ T001–T999 \/ C01–C99/,
        'it should state what the regexes actually bound');
});
