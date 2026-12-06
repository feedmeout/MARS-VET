/**
 * The adversarial audits could not run on Windows.
 *
 *     const repo = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
 *     readFileSync(`${repo}/${rel}`)
 *
 * On POSIX that pathname is "/home/user/AR_STORYTELLING" and everything
 * works, which is why it survived. On Windows it is "/D:/AR/AR_CLEAN" —
 * leading slash and all — and Node resolves that against the current drive,
 * so the read became:
 *
 *     ENOENT: no such file or directory, open 'D:\D:\AR\AR_CLEAN\ar-app\js\answer-key.js'
 *
 * Note the doubled drive letter. The audit that checks the grading engine
 * against 432 adversarial inputs could not start on the platform the
 * researcher actually works on, and the failure named a nonsense path rather
 * than the real problem.
 *
 * fileURLToPath() exists precisely for the URL-to-path conversion and handles the drive
 * letter, the leading slash and percent-escapes. join() then keeps the
 * separators native instead of hard-coding "/".
 *
 * The other audits were already correct — audit-live-surfaces and
 * audit-production-rules use fileURLToPath, audit-copy keeps a URL object and
 * resolves against it, audit-deployment-drift uses pathToFileURL — so the suite
 * pins the rule for all of them rather than just the two that were wrong.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const testsDir = resolve(here, '..');

const scripts = readdirSync(testsDir)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => ({ name: f, src: readFileSync(join(testsDir, f), 'utf8') }));

test('the runnable scripts are actually there to check', () => {
    assert.ok(scripts.length >= 4, `expected several top-level scripts, found ${scripts.length}`);
    for (const want of ['adversarial-mirror.mjs', 'adversarial-grade-agreement.mjs']) {
        assert.ok(scripts.some((s) => s.name === want), `${want} should exist`);
    }
});

test('no script turns import.meta.url into a path via .pathname', () => {
    // The exact defect. A file URL's pathname is not a filesystem path on
    // Windows, and every one of the top-level scripts is meant to be runnable by the
    // researcher on their own machine.
    const offenders = scripts
        .filter((s) => /import\.meta\.url\s*\)?\s*\)?\s*\.pathname/.test(s.src)
            || /new URL\([^)]*import\.meta\.url[^)]*\)\.pathname/.test(s.src))
        .map((s) => s.name);
    assert.deepEqual(offenders, [],
        'use fileURLToPath(new URL(...)) — .pathname yields "/D:/..." on Windows');
});

test('the two audits that were broken now use fileURLToPath', () => {
    for (const name of ['adversarial-mirror.mjs', 'adversarial-grade-agreement.mjs']) {
        const s = scripts.find((x) => x.name === name);
        assert.match(s.src, /import \{ fileURLToPath \} from 'node:url'/, `${name} must import it`);
        assert.match(s.src, /fileURLToPath\(new URL\('\.\.', import\.meta\.url\)\)/, `${name} must use it`);
    }
});

test('and they join paths rather than concatenating with a slash', () => {
    // `${repo}/${rel}` happens to work on Windows, but only by accident of
    // Node accepting forward slashes; join() is the thing that is actually
    // correct, and it is what keeps a future edit from reintroducing the concatenation.
    for (const name of ['adversarial-mirror.mjs', 'adversarial-grade-agreement.mjs']) {
        const s = scripts.find((x) => x.name === name);
        assert.match(s.src, /join\(repo, rel\)/, `${name} should join(), not interpolate`);
        assert.ok(!/readFileSync\(`\$\{repo\}\//.test(s.src),
            `${name} should no longer interpolate the repo root into a string path`);
    }
});
