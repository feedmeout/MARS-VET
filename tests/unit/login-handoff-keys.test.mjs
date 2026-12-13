/**
 * student-login.html hands the app one session flag and writes no identity keys.
 *
 * goToApp() sets sessionStorage 'marsvet-entered'. The app identifies the student
 * from firebase.auth().currentUser and the marsvet-* localStorage state; guest mode
 * is ConsentManager.isGuestMode(). Grep over every file in ar-app/ and tests/
 * finds no reader of sessionStorage.studentId / studentName, so login writes
 * neither. `userEmail` has neither writer nor reader (the paper micro-survey no
 * longer reads it; see no-useremail-fallback.test.mjs). docs/DATA_MODEL.md and
 * docs/architecture/01-student-flow.md say what is actually handed over and that
 * `userEmail` has no writer.
 *
 * The `isGuest` write in continueAsGuest() is equally unread but stays:
 * tests/unit/shared-device-identity.test.mjs pins its position relative to the
 * device sweep and two architecture docs describe it (they say nothing reads
 * it). Making login write `userEmail` for the survey would put the student's
 * email in sessionStorage, a privacy and data-model decision.
 *
 * Test 2 guards against a future reader or writer appearing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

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
        const src = readSource(file, 'utf8');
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
    // The row must also say the survey's read is gone, not describe a read the
    // component no longer performs.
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
