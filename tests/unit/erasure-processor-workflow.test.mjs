/**
 * Filing an erasure request had zero server-side effect.
 *
 * The project is on the Spark plan, which runs no Cloud Functions, and
 * nothing invoked scripts/process-deletion-requests.mjs: no workflow, no npm
 * script. A learner who withdrew consent got a `deletionRequests` doc stuck
 * at status:'pending' forever.
 *
 * Processing is the last link in the erasure chain. One fix put pendingSubmissions in
 * the cascade, another stopped anyone tampering with the queue, a third made sure the
 * request actually reaches Firestore — and then nothing processed it.
 *
 * The fix is a scheduled workflow, so the tests pin the wiring and the two
 * ways it could be silently wrong: purging without marking first (destroys
 * data with no grace window), or running with no credentials (fails quietly
 * and looks like "no requests to process").
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');

const WORKFLOW = '.github/workflows/erasure-processor.yml';
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const wf = yaml.load(read(WORKFLOW));
// `on:` parses as boolean true in YAML 1.1 unless quoted.
const triggers = wf.on || wf[true];
const steps = wf.jobs.process.steps;
const stepNamed = (needle) => steps.find((s) => (s.name || '').toLowerCase().includes(needle));

test('something now runs the erasure processor on a schedule', () => {
    assert.ok(existsSync(resolve(repo, WORKFLOW)), 'the workflow must exist');
    assert.ok(triggers.schedule && triggers.schedule.length >= 1,
        'a filed request must be processed without anyone remembering to do it');
    assert.match(triggers.schedule[0].cron, /^\S+ \S+ \S+ \S+ \S+$/,
        'the schedule must be a valid 5-field cron');
    assert.ok('workflow_dispatch' in triggers,
        'manual runs are needed to catch up or verify credentials');
});

test('both passes run — mark, then purge', () => {
    // MARK alone never deletes anything; PURGE alone would have nothing to
    // delete. The pair is what actually completes an erasure.
    const mark = stepNamed('mark');
    const purge = stepNamed('purge');
    assert.ok(mark, 'the MARK pass must run');
    assert.ok(purge, 'the PURGE pass must run');
    assert.match(mark.run, /process-deletion-requests\.mjs/);
    assert.match(purge.run, /process-deletion-requests\.mjs --purge/);
    assert.ok(steps.indexOf(mark) < steps.indexOf(purge),
        'MARK must run before PURGE');
});

test('the irreversible pass cannot run on its own by accident', () => {
    // PURGE hard-deletes. It must be skippable, and it must not run if MARK
    // failed — a green PURGE after a broken MARK would look like success.
    const purge = stepNamed('purge');
    assert.ok(purge.if, 'the purge step must be conditional');
    assert.match(String(purge.if), /skip_purge/,
        'there must be a way to run MARK without purging');
    assert.ok(!/always\(\)/.test(String(purge.if)),
        'purge must not run when an earlier step failed');
});

test('missing credentials fail loudly instead of silently doing nothing', () => {
    // The state the workflow fixes was silence. A run that quietly processes zero
    // requests because the secret is absent is indistinguishable from a run
    // with nothing to do — and that is exactly how the gap went unnoticed.
    // The step runs scripts/ci-google-auth.sh, which signs in keylessly
    // (Workload Identity Federation) and has no key fallback: without the
    // federation variables, or with a failed exchange, it fails the run.
    const auth = stepNamed('authenticate');
    assert.ok(auth, 'the workflow must authenticate');
    assert.equal(auth.run, 'bash scripts/ci-google-auth.sh');
    const sh = readFileSync(resolve(repo, 'scripts', 'ci-google-auth.sh'), 'utf8');
    assert.match(sh, /if \[ -z "\$\{WIF_PROVIDER:-\}" \] \|\| \[ -z "\$\{WIF_SERVICE_ACCOUNT:-\}" \]; then[\s\S]{0,300}?exit 1/,
        'missing credentials must be detected explicitly and fail the run');
    assert.match(sh, /if ! \$wif_ok; then[\s\S]{0,500}?exit 1/, 'and so must a failed exchange');
    assert.match(sh, /GOOGLE_APPLICATION_CREDENTIALS=/,
        'the script authenticates via GOOGLE_APPLICATION_CREDENTIALS');
});

test('it signs in keylessly, as the deploy does, and reads no secret', () => {
    // It reused the FIREBASE_SERVICE_ACCOUNT key secret until 2026-11-19, when
    // keyless sign-in was proved and the secret and its key were deleted.
    const src = read(WORKFLOW);
    assert.doesNotMatch(src, /secrets\./);
    assert.match(src, /vars\.GCP_WIF_PROVIDER/);
    const deploy = read('.github/workflows/firebase-deploy.yml');
    assert.match(deploy, /vars\.GCP_WIF_PROVIDER/, 'the same federation the deploy workflow uses');
});

test('concurrent runs cannot interleave', () => {
    // MARK and PURGE mutate the same request docs; two overlapping runs could
    // purge a request the other had just marked.
    assert.ok(wf.concurrency, 'the workflow must declare a concurrency group');
    assert.equal(wf.concurrency['cancel-in-progress'], false,
        'a half-finished erasure run must never be cancelled mid-flight');
});

test('firebase-admin is installed — the script imports it directly', () => {
    // Without the install step the run dies on an unresolved import. The
    // install is `npm ci` in scripts/, where the version is pinned.
    const install = stepNamed('firebase-admin');
    assert.ok(install, 'firebase-admin must be installed');
    assert.equal(install['working-directory'], 'scripts');
    assert.match(install.run, /^npm ci\s*$/);
    // An EXACT version: an unpinned install runs whatever was published that
    // morning, with the run's Google credentials in reach.
    const scriptsPkg = JSON.parse(read('scripts/package.json'));
    assert.match(scriptsPkg.dependencies['firebase-admin'], /^\d+\.\d+\.\d+$/,
        'scripts/package.json must pin an exact firebase-admin x.y.z');
});

test('the processor script still supports what the workflow calls', () => {
    // If the script's flags are renamed, the workflow silently runs the wrong
    // mode — `--purge` typo'd would just re-run MARK twice.
    const script = read('scripts/process-deletion-requests.mjs');
    assert.match(script, /process\.argv\.includes\('--purge'\)/);
    assert.match(script, /process\.argv\.includes\('--dry-run'\)/);
    assert.match(script, /process\.argv\.indexOf\('--cancel'\)/,
        'the cancel escape hatch must survive — it is the grace window\'s undo');
    assert.match(script, /process\.exit\(1\)/,
        'a failed run must exit non-zero so the workflow goes red');
});

test('a run that completed an erasure asks for the backups to be brought into line', () => {
    // The backups are kept on the owner's computer and hold erased data until
    // the backup script re-applies the erasures; no workflow runs it.
    const purge = stepNamed('purge');
    assert.equal(purge.id, 'purge', 'the purge step reports how many erasures it completed');
    const summary = stepNamed('summary');
    assert.match(String(summary.env && summary.env.PURGED), /steps\.purge\.outputs\.purged/);
    assert.match(summary.run, /if \[ "\$\{PURGED:-0\}" -gt 0 \][\s\S]*?--apply-erasures[\s\S]*?Monthly backup[\s\S]*?\bfi\b/);
    const script = read('scripts/process-deletion-requests.mjs');
    assert.match(script, /appendFileSync\(out, `purged=\$\{n\}\\n`\)/);
});
