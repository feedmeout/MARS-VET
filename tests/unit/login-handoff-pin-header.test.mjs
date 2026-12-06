/**
 * The student login hands the app exactly one session flag, and the keys
 * once written for a handoff that never happened have no reader, no writer
 * and honest documentation.
 *
 * student-login.html's goToApp() sets sessionStorage 'marsvet-entered' and
 * replaces the location with index.html, whose entry gate reads that flag;
 * the app identifies the student from firebase.auth().currentUser and the
 * marsvet-* localStorage state. sessionStorage.studentId / studentName were
 * written under "Store user info for the app" and read by nothing;
 * sessionStorage.userEmail was read by the paper micro-survey as a fallback
 * id but written by nothing, so the fallback always resolved to 'anonymous'
 * and the read was removed. Case 1 scans every page and script under ar-app
 * for a sessionStorage read of userEmail. Case 2 pins the handoff that does
 * exist, on both sides, and that login writes no identity key beside it.
 * Case 3 checks docs/DATA_MODEL.md's sessionStorage table describes that flag
 * and not the keys nothing reads. Case 4 pins the userEmail row and the
 * survey.
 *
 * Fails against the unmodified tree: 2 of 4 — case 1 with the survey's
 * userEmail read restored, case 4 with the DATA_MODEL.md row reverted to
 * "read as a fallback"; cases 2 and 3 pin the handoff and pass either way.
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

test('case 1: nothing under ar-app reads sessionStorage.userEmail', () => {
    const files = appSources();
    assert.ok(files.length > 20, 'the scan must cover the app');
    const readers = [];
    for (const file of files) {
        const src = readFileSync(file, 'utf8');
        if (/sessionStorage\s*(?:(?:\.getItem\(\s*|\[\s*)['"]userEmail['"]|\.userEmail\b)/.test(src)) {
            readers.push(file.replace(repo + '/', ''));
        }
    }
    assert.deepEqual(readers, [], 'a reader of sessionStorage.userEmail appeared — nothing writes that key');
});

test('case 2: the handoff that exists is the marsvet-entered flag, set by login and read by the gate', () => {
    const login = read('ar-app/student-login.html');
    const goToApp = login.slice(login.indexOf('function goToApp()'), login.indexOf('async function handleLogout'));
    assert.ok(goToApp.length > 100, 'goToApp moved');
    assert.match(goToApp, /sessionStorage\.setItem\('marsvet-entered', '1'\)/, 'login sets the flag');
    assert.match(goToApp, /window\.location\.replace\('index\.html'\)/, 'and hands over to the app');
    assert.match(read('ar-app/index.html'), /sessionStorage\.getItem\('marsvet-entered'\) === '1'/,
        'the student gate reads the flag');
    assert.ok(!/sessionStorage\.setItem\('(studentId|studentName|userEmail)'/.test(login),
        'login writes no identity key the app never reads');
});

test('case 3: DATA_MODEL.md\'s sessionStorage table describes the flag that is handed over', () => {
    const doc = read('docs/DATA_MODEL.md');
    const table = doc.slice(doc.indexOf('### sessionStorage (per tab)'), doc.indexOf('### IndexedDB'));
    assert.match(table, /`marsvet-entered`[^\n]*entry-gate flag/, 'the row for the real handoff');
    assert.doesNotMatch(table, /`studentId`|`studentName`/, 'the keys nothing reads are not documented as a handoff');
});

test('case 4: the DATA_MODEL.md row itself', () => {
    const doc = read('docs/DATA_MODEL.md');
    const table = doc.slice(doc.indexOf('### sessionStorage (per tab)'), doc.indexOf('### IndexedDB'));
    assert.match(table, /`userEmail` \| no reader and no writer/);
    assert.doesNotMatch(table, /`userEmail` \| read as a fallback/);
    assert.doesNotMatch(read('ar-app/components/paper-micro-survey.js'), /userEmail/);
});
