/**
 * Student-login.html "stored user info for the app" in keys the app
 * never read, and the data-model doc described a handoff that did not exist.
 *
 * goToApp() wrote sessionStorage.studentId / studentName under the comment
 * "Store user info for the app"; two exit paths dutifully removed them again.
 * Grep over every file in ar-app/ (app.js, hub, scene viewer, components,
 * analytics, js/) and tests/: no reader. The app identifies the student from
 * firebase.auth().currentUser and the marsvet-* localStorage state; guest mode
 * is ConsentManager.isGuestMode(). docs/DATA_MODEL.md went further and listed
 * `studentId, studentName, userEmail, isGuest` as the "login → app handoff",
 * saying `userEmail` is read by the paper micro-survey — that read existed
 * (components/paper-micro-survey.js) but nothing in ar-app writes the key,
 * so the survey's fallback always resolved to 'anonymous'; the same change
 * removed the dead read from the survey (see no-useremail-fallback.test.mjs),
 * so the key now has neither writer nor reader.
 * docs/architecture/01-student-flow.md carried the same two rows.
 *
 * Fix: the two dead writes and their four removals are gone with the comment
 * that misdescribed them; the docs now say what is actually handed over
 * (`marsvet-entered`) and that `userEmail` has no writer.
 *
 * Deliberately NOT changed: the `isGuest` write in continueAsGuest(). It is
 * equally unread, but tests/unit/shared-device-identity.test.mjs pins its
 * position relative to the device sweep and two architecture docs describe it;
 * it stays, and the docs now say nothing reads it. Also not changed: making
 * login write `userEmail` for the survey — that would put the student's email
 * in sessionStorage to change what the survey files its answers under, a
 * privacy and data-model decision, not a bug fix.
 *
 * Fails against the unmodified tree: 3 of 4 (tests 1, 3 and 4). Test 2 is a
 * guard against a future reader or writer appearing, not a regression test:
 * the pre-fix tree had no reader of studentId/studentName, no writer of
 * userEmail, and — because no-useremail-fallback landed first — no
 * survey read either, so it passes there.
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

/** Every .js/.html under ar-app/, minus the built catalogue and vendor dirs. */
function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'vendor') continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) walk(full);
            else if (/\.(js|html)$/.test(name) && !/^scenarios-/.test(name)) out.push(full);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('the login page no longer writes the unread studentId/studentName keys', () => {
    const src = read('ar-app/student-login.html');
    assert.ok(!/sessionStorage\.setItem\('student(Id|Name)'/.test(src),
        'goToApp() wrote studentId/studentName that nothing reads');
    assert.ok(!/sessionStorage\.removeItem\('student(Id|Name)'/.test(src),
        'and the matching removals are gone with them');
    assert.ok(!/Store user info for the app/.test(src), 'the comment describing a handoff that never happened is gone');
    // What is really handed over is still handed over.
    const goToApp = src.slice(src.indexOf('function goToApp()'), src.indexOf('async function handleLogout'));
    assert.match(goToApp, /MARSVET_claimDeviceFor\(currentUser\)/);
    assert.match(goToApp, /sessionStorage\.setItem\('marsvet-entered', '1'\)/);
    assert.match(goToApp, /window\.location\.replace\('index\.html'\)/);
});

test('the premise — nothing in ar-app reads those keys, and nothing writes or reads userEmail', () => {
    const readers = [];
    const writers = [];
    for (const file of appSources()) {
        const src = readFileSync(file, 'utf8');
        if (/sessionStorage\s*(\.getItem\(\s*|\[\s*)['"]student(Id|Name)['"]/.test(src) ||
            /sessionStorage\.student(Id|Name)\b/.test(src)) readers.push(file);
        if (/sessionStorage\.setItem\(\s*['"]userEmail['"]/.test(src)) writers.push(file);
    }
    assert.deepEqual(readers, [], 'a reader of sessionStorage.studentId/studentName appeared — restore the write and document it');
    assert.deepEqual(writers, [], 'something now writes sessionStorage.userEmail — update DATA_MODEL.md');
    assert.doesNotMatch(read('ar-app/components/paper-micro-survey.js'), /sessionStorage\.getItem\('userEmail'\)/,
        'the survey no longer reads the key (nothing ever wrote it; the doc row says so)');
});

test('DATA_MODEL.md no longer describes a studentId/studentName/userEmail handoff', () => {
    const doc = read('docs/DATA_MODEL.md');
    const table = doc.slice(doc.indexOf('### sessionStorage (per tab)'), doc.indexOf('### IndexedDB'));
    assert.ok(!/`studentId`, `studentName`/.test(table), 'the handoff row is gone');
    assert.ok(!/login → app handoff/.test(table));
    assert.match(table, /`userEmail`[^\n]*nothing writes it/, 'the userEmail row must say it has no writer');
    // The row must also say the survey's read is GONE — the old wording
    // ("read as a fallback id by …; nothing writes it") satisfied the line
    // above while describing a read the component no longer performs.
    assert.match(table, /`userEmail` \| no reader and no writer/, 'the userEmail row must say it has no reader');
    assert.doesNotMatch(table, /`userEmail` \| read as a fallback/, 'the row must not present the removed read as live');
    assert.match(table, /`isGuest`[^\n]*nothing reads it/, 'the isGuest row must say it has no reader');
});

test('01-student-flow.md matches', () => {
    const doc = read('docs/architecture/01-student-flow.md');
    assert.ok(!/sessionStorage\.studentId/.test(doc));
    assert.ok(!/`studentId`, `studentName` \| `student-login\.html goToApp\(\)`/.test(doc));
    assert.match(doc, /`isGuest` \| `student-login\.html` guest button \| guest entry marker; nothing reads it/);
});
