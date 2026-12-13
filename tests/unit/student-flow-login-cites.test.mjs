/**
 * 01-student-flow.md cites student-login.html functions by name, and any line number it
 * keeps is exact.
 *
 * Line numbers drift whenever lines are added or removed above a cited function, so the doc cites handleLogin, handleGoogleLogin,
 * continueAsGuest, handleRegister, handlePasswordReset, showTeacherNotice and goToApp() by name. The three cites above the shifting
 * region (withWriteDeadline, onAuthStateChanged, the anonymous early return) stay numbered and are exact.
 *
 * Each case finds the doc's mention of one symbol beside its file name; if a `:line` follows, that line of the source must define the
 * symbol. A mention with no number passes by construction.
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
// Whitespace collapsed so a cite wrapped onto the next line still follows its symbol.
const DOC = readSource(resolve(repo, 'docs/architecture/01-student-flow.md'), 'utf8').replace(/\s+/g, ' ');
const SRC = readSource(resolve(repo, 'ar-app/student-login.html'), 'utf8').split('\n');

const CITES = [
    { doc: '`handleLogin()` (student-login.html',            src: 'async function handleLogin(' },
    { doc: '`handleGoogleLogin()` (student-login.html',      src: 'async function handleGoogleLogin(' },
    { doc: '`continueAsGuest()` (student-login.html',        src: 'async function continueAsGuest(' },
    { doc: '`handleRegister`, student-login.html',           src: 'async function handleRegister(' },
    { doc: '`handlePasswordReset`, student-login.html',      src: 'async function handlePasswordReset(' },
    { doc: '`onAuthStateChanged` (student-login.html',       src: 'auth.onAuthStateChanged(' },
    { doc: 'return early (student-login.html',               src: 'if (user.isAnonymous) return;' },
    { doc: '`showTeacherNotice()` (student-login.html',      src: 'function showTeacherNotice(' },
    { doc: '`withWriteDeadline`, student-login.html',        src: 'function withWriteDeadline(' },
    { doc: '`goToApp()` (student-login.html',                src: 'function goToApp(' },
];

for (const { doc, src } of CITES) {
    test(`${src.trim()} is cited beside its file, and any line number is exact`, () => {
        const at = DOC.indexOf(doc);
        assert.notEqual(at, -1, `the doc no longer mentions ${JSON.stringify(doc)} — it must still name the function`);
        const m = /^:(\d+)/.exec(DOC.slice(at + doc.length));
        if (!m) return; // cited by name only
        const line = SRC[Number(m[1]) - 1] || '';
        assert.ok(line.includes(src),
            `student-login.html:${m[1]} is ${JSON.stringify(line.trim())}, not ${src} — drop or refresh the cite`);
    });
}
