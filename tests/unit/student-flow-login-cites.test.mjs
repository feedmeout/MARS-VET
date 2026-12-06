/**
 * 01-student-flow.md cited student-login.html line numbers two lines
 * off, including on the one sentence r43 rewrote.
 *
 * r43 removed two lines from ar-app/student-login.html (the dead
 * sessionStorage.removeItem('studentId'/'studentName') pair in goToApp()'s
 * tombstone path), moving every function defined after them up by two. The
 * same change rewrote the goToApp() sentence in
 * docs/architecture/01-student-flow.md and kept `student-login.html:1162`
 * in it — goToApp() now starts at 1160 — and left the six other post-shift
 * cites (handleLogin, handleGoogleLogin, continueAsGuest, handleRegister,
 * handlePasswordReset, showTeacherNotice) equally stale. Observed by
 * grepping each cited symbol in the source and comparing with the doc.
 *
 * Fixed the way the r44 doc-cite convention prefers: the seven drifted
 * numbers are dropped and the functions are cited by name, which the doc
 * already did. NOT changed: the three cites above the removed lines
 * (withWriteDeadline, onAuthStateChanged, the anonymous early return),
 * which are still exact and stay numbered.
 *
 * Each case below finds the doc's mention of one symbol beside its file
 * name; if a `:line` follows, that line of the source must define the
 * symbol. A mention with no number passes by construction.
 *
 * Fails against the unmodified tree: 7 of 10 (the seven shifted cites).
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
// Whitespace collapsed so a cite wrapped onto the next line still follows its symbol.
const DOC = readFileSync(resolve(repo, 'docs/architecture/01-student-flow.md'), 'utf8').replace(/\s+/g, ' ');
const SRC = readFileSync(resolve(repo, 'ar-app/student-login.html'), 'utf8').split('\n');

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
