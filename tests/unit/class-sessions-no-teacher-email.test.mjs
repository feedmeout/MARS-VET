/**
 * Every classSessions doc carried the owning teacher's real email, on a
 * collection any signed-in client can list.
 *
 * firestore.rules grants classSessions `allow read: if request.auth != null`
 * and dereferences no `resource` field, so `read` covers an unfiltered `list`:
 * one collection('classSessions').get() from a student device returned every
 * class session in the deployment, each carrying teacherEmail.
 *
 * The project already treats a teacher's email as must-not-be-broadly-readable
 * twice over, and says so in the rules both times:
 *
 *   /teachers                     get narrowed to self-or-admin, because "a
 *                                 one-line collection query harvested all
 *                                 teacher emails (stored on the doc)"
 *   settings/conditionAssignments made teacher-only partly because "the pin doc
 *                                 also carries the assigning teacher's email,
 *                                 which must not be world-readable"
 *
 * classSessions was the third copy and the only one still exposed.
 *
 * The fix is the FIELD, not the rule. A repo-wide grep found two writers and
 * zero readers — nothing consumed it — while teacherId, which the ownership
 * rules already require on the doc, carries the attribution. The field went.
 *
 * The read was narrowed later, and the reason given here for keeping it open
 * was wrong: a LIST rule that names a resource field (`resource.data.classCode
 * is string`) can only be met by a query filtering on that field, so the rules
 * now admit session-join.js's where('classCode','==',code) and refuse the
 * unfiltered list (tests/firestore-rules/class-sessions.test.mjs, "classSessions: a
 * student cannot list every class session"). A get by id stays open to any
 * signed-in caller.
 *
 * Existing docs still hold the field until someone removes it server-side;
 * that is noted at both call sites.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

/** Every source file the app ships, so a third writer cannot slip in. */
function appSources(dir = resolve(repo, 'ar-app'), out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'assets' || name.startsWith('.')) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) appSources(full, out);
        else if (/\.(js|html)$/.test(name)) out.push(full);
    }
    return out;
}

test('nothing in the app writes teacherEmail any more', () => {
    const offenders = [];
    for (const file of appSources()) {
        const src = readFileSync(file, 'utf8');
        // The FIELD being set, not the word in a comment explaining why it is
        // gone — the two call sites both carry that explanation.
        if (/^\s*teacherEmail\s*:/m.test(src)) offenders.push(file.slice(repo.length + 1));
    }
    assert.deepEqual(offenders, [],
        'teacherEmail is back on a doc in a listable collection: ' + JSON.stringify(offenders));
});

test('and nothing ever read it — the field was pure exposure', () => {
    // The premise of removing rather than protecting it. If a consumer ever
    // appears, the test fails and the removal has to be reconsidered.
    const readers = [];
    for (const file of appSources()) {
        const src = readFileSync(file, 'utf8');
        if (/\.teacherEmail\b/.test(src) || /\[['"]teacherEmail['"]\]/.test(src)) {
            readers.push(file.slice(repo.length + 1));
        }
    }
    assert.deepEqual(readers, []);
});

test('teacherId is still written, so sessions keep their owner', () => {
    // The rules require it (create is `request.resource.data.teacherId ==
    // request.auth.uid`), and it is what the ownership checks read. Removing
    // the email must not have taken the attribution with it.
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-dashboard/dashboard.js']) {
        assert.match(read(rel), /^\s*teacherId:/m, rel + ' no longer stamps an owner');
    }
    assert.match(read('firestore.rules'),
        /allow create: if isTeacher\(\) &&\s*\n\s*request\.resource\.data\.teacherId == request\.auth\.uid;/,
        'the ownership rule that makes teacherId load-bearing is gone');
});

test('the reason is written down at both call sites', () => {
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-dashboard/dashboard.js']) {
        assert.match(read(rel), /\/\/ teacherEmail (was here|dropped here)/,
            rel + ': without the note this reads as an accidental deletion');
    }
});

test('join-by-code still works: the list rule admits a query by class code', () => {
    // Pinned so a future narrowing does not break join-by-code. See the header.
    const RULES = read('firestore.rules');
    const at = RULES.indexOf('match /classSessions/{sessionId} {');
    assert.notEqual(at, -1);
    const rule = RULES.slice(at, RULES.indexOf('allow create', at));
    assert.match(rule, /allow get: if request\.auth != null;/);
    assert.match(rule, /resource\.data\.classCode is string/);
    assert.match(read('ar-app/js/session-join.js'), /where\('classCode', '==',/,
        'the query the list clause exists for');
});
