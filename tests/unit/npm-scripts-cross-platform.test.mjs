/**
 * The same "runs for me, not for you" class as the audit path bug, in the
 * npm scripts.
 *
 * `test:rules` wrapped its inner command in SINGLE quotes:
 *
 *     firebase emulators:exec ... 'node --test firestore-rules/*.test.mjs'
 *
 * npm runs scripts through cmd.exe on Windows, where the single quote is not
 * a quote character at all — it is an ordinary character. Firebase would
 * receive `'node` as the script to run, plus the rest as stray arguments,
 * and fail on a command nobody wrote. On POSIX and in CI (ubuntu-latest) it
 * worked, so nothing surfaced it.
 *
 * Double quotes are the one form both cmd.exe and POSIX shells agree on.
 * Verified equivalent on POSIX before the change — both forms pass exactly
 * one argument, "node --test firestore-rules/*.test.mjs", with the glob left
 * for the inner shell to expand in both cases.
 *
 * Not changed: `test:unit`'s bare `unit/*.test.mjs` glob. cmd.exe does not
 * expand globs, but Node's own test runner has expanded them since Node 22,
 * so it resolves there rather than in the shell.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(here, '..', 'package.json'), 'utf8'));
const scripts = pkg.scripts || {};

test('no npm script quotes an argument with single quotes', () => {
    // cmd.exe treats ' as a literal character, so any script relying on it
    // is POSIX-only — and the scripts are the commands the researcher runs by hand.
    const offenders = Object.entries(scripts)
        .filter(([, cmd]) => cmd.includes("'"))
        .map(([name, cmd]) => `${name}: ${cmd}`);
    assert.deepEqual(offenders, [],
        'use double quotes — cmd.exe does not treat \' as a quote character');
});

test('test:rules still runs the rules tests through the emulator', () => {
    // Guard the fix against being "simplified" into something that no longer
    // runs under emulators:exec, which is what provides the emulator env.
    const cmd = scripts['test:rules'];
    assert.ok(cmd, 'test:rules must exist');
    assert.match(cmd, /firebase emulators:exec/);
    assert.match(cmd, /--project=demo-test/, 'must stay on the throwaway project');
    assert.match(cmd, /"node --test [^"]*firestore-rules\/\*\.test\.mjs"/,
        'the inner command must be one double-quoted argument');
    // And it must stay SERIAL. Every file in firestore-rules/ talks to
    // the same emulator database and three of them clear it in beforeEach, so
    // in parallel they wipe each other's fixtures mid-test and different
    // assertions fail on every run.
    assert.match(cmd, /--test-concurrency=1/,
        'the rules files share one database — they cannot run in parallel');
});

test('the audit entry points are still wired up', () => {
    // The audit entry points are what a researcher runs before handing
    // anything over; a renamed or dropped script is a silent loss of a check.
    for (const [name, needle] of [
        ['test:adversarial', 'adversarial-mirror.mjs'],
        ['test:prod-rules', 'audit-production-rules.mjs'],
        ['test:drift', 'audit-deployment-drift.mjs'],
        ['test:copy', 'audit-copy.mjs'],
        ['test:live', 'audit-live-surfaces.mjs'],
    ]) {
        assert.ok(scripts[name], `${name} must exist`);
        assert.ok(scripts[name].includes(needle), `${name} must still run ${needle}`);
    }
});

test('test:adversarial runs BOTH halves', () => {
    // The mirror alignment check and the ~50k grade cross-check are separate
    // programs; running only the first would look like a pass.
    assert.match(scripts['test:adversarial'], /adversarial-mirror\.mjs && node adversarial-grade-agreement\.mjs/);
});
