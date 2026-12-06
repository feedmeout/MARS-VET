/**
 * The student progress page reads real team grades into renderFeedback, and
 * the rule that lets it is scoped to the student's own team.
 *
 * student-progress.html queries gradingDecisions for the student's team and
 * hands the marks and feedback it finds to renderFeedback — the block that
 * had been empty forever while `grades` had no writer. firestore.rules makes
 * that read possible: gradingDecisions is readable by the teacher who graded
 * it (and an admin), or by a signed-in caller whose verified token email is on
 * the roster of the team the decision names, resolved through the same /teams
 * anchor the team rule trusts; writes stay teacher-only. Case 1 pins the page's wiring — the query
 * scoped to the team, the wait for the restored auth session, only committed
 * decisions shown, the hand-off to renderFeedback. Case 2 pins the rule's
 * shape, so a widening to any signed-in user or a narrowing back to
 * teacher-only fails here.
 *
 * Fails against the unmodified tree: 2 of 2 — case 1 with the
 * gradingDecisions query removed from the page, case 2 with the roster clause
 * removed from the rule.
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

const PROGRESS = read('ar-app/student-progress.html');
const RULES = read('firestore.rules');

/** The gradingDecisions match block, brace-matched, comments dropped. */
function gradingRule() {
    const at = RULES.indexOf('match /gradingDecisions/{eventId} {');
    assert.notEqual(at, -1, 'the gradingDecisions rule moved');
    // The block's own brace is the one after the `{eventId}` path segment.
    let depth = 0;
    for (let i = RULES.indexOf('} {', at) + 2; i < RULES.length; i++) {
        if (RULES[i] === '{') depth++;
        else if (RULES[i] === '}' && --depth === 0) {
            return RULES.slice(at, i + 1).replace(/^\s*\/\/.*$/gm, '');
        }
    }
    throw new Error('unbalanced rule');
}

test('case 1: the page reads the team\'s grading decisions and hands them to renderFeedback', () => {
    assert.match(PROGRESS, /\.collection\('gradingDecisions'\)\s*\.where\('teamId', '==', gradeTeamId\)/,
        'the query must be scoped to the student\'s team');
    assert.match(PROGRESS, /firebase\.auth\(\)\.onAuthStateChanged/,
        'the read must wait for the restored session, or it is an anonymous read the rule denies');
    assert.match(PROGRESS, /if \(g\.graded !== true\) return;/, 'only committed decisions are shown');
    assert.match(PROGRESS, /renderFeedback\(grades\)/, 'and the result must reach renderFeedback');
    assert.match(PROGRESS, /function renderFeedback\(grades\)/, 'which still exists to receive it');
});

test('case 2: the rule opens gradingDecisions to the owning team by roster membership, and to nobody else', () => {
    const rule = gradingRule();
    assert.match(rule, /allow read: if \(isTeacher\(\) && resource\.data\.teacherUid == request\.auth\.uid\)\s*\|\| isExistingAdmin\(\)\s*\|\| \(request\.auth != null/,
        'a teacher reads their own, an admin everything; a signed-in caller only under the clauses that follow');
    assert.match(rule, /request\.auth\.token\.email in\s+get\(\/databases\/\$\(database\)\/documents\/teams\/\$\(resource\.data\.teamId\)\)\s+\.data\.get\('roster', \[\]\)/,
        'the caller must be on the roster of the team the decision names');
    // Writes are teacher-only and owner-scoped — the ownership matrix is in
    // tests/firestore-rules/grading-teacher-scope.test.mjs.
    assert.match(rule, /allow create: if isTeacher\(\) &&/, 'writes stay teacher-only');
    assert.match(rule, /allow update, delete: if isTeacher\(\) &&/, 'writes stay teacher-only');
    assert.ok(!/allow (write|create|update|delete)[^;]*request\.auth\.token\.email/.test(rule),
        'no write may be opened through the roster');
});
