/**
 * The workflows that get Google credentials (keyless since 2026-11-19: they
 * held the service-account key until then).
 *
 * Pinned here:
 *   - a workflow_run deploy acts only on a Tests run of a PUSH (or a manual
 *     run) in THIS repository on main. `branches: [main]` matches the head
 *     branch NAME only, so a fork's pull request from a branch called `main`
 *     passed it, went green (rules and e2e skip on pull requests), and was
 *     checked out and deployed to live — hosting and firestore.rules alike;
 *   - every such job also checks the commit is on origin/main before any
 *     credential is written;
 *   - dispatches run from main only;
 *   - every workflow declares least-privilege `permissions:`;
 *   - firebase-tools and firebase-admin are exact versions, and no
 *     third-party action receives the key;
 *   - no `${{ github.event.inputs.* }}` or `${{ github.ref_name }}` is spliced
 *     into a shell script (it reaches the script through env instead);
 *   - credentials come from Workload Identity Federation only: no workflow
 *     passes a key secret, and the sign-in script has no key fallback, so a
 *     key added back later cannot quietly become the way in again;
 *   - the credential file is written owner-only into RUNNER_TEMP, which the
 *     runner empties at the end of the job.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const dir = resolve(repo, '.github/workflows');
const FILES = readdirSync(dir).filter((f) => f.endsWith('.yml'));
const raw = (f) => readFileSync(resolve(dir, f), 'utf8');
const wf = (f) => yaml.load(raw(f));
const runs = (f) => Object.values(wf(f).jobs).flatMap((j) => (j.steps || []).map((s) => String(s.run || '')));
const KEYED = ['firebase-deploy.yml', 'firebase-rules.yml', 'firebase-promote.yml', 'firebase-preview.yml', 'erasure-processor.yml', 'admin-claim.yml'];

test('a workflow_run deploy acts only on a push or manual Tests run of this repository on main', () => {
    for (const f of ['firebase-deploy.yml', 'firebase-rules.yml']) {
        const cond = String(wf(f).jobs.deploy.if).replace(/\s+/g, ' ');
        assert.match(cond, /github\.event\.workflow_run\.conclusion == 'success'/, f);
        assert.match(cond, /contains\(fromJSON\('\["push", "workflow_dispatch"\]'\), github\.event\.workflow_run\.event\)/, f);
        assert.match(cond, /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/, f);
        assert.match(cond, /github\.event\.workflow_run\.head_branch == 'main'/, f);
        assert.match(cond, /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/, f);
        // Every workflow_run clause carries the guard: none may stand alone.
        assert.doesNotMatch(cond, /\|\| github\.event\.workflow_run\.conclusion == 'success'\s*$/, f);
    }
});

test('a deploy checks the commit is on main before any credential is written', () => {
    for (const f of ['firebase-deploy.yml', 'firebase-rules.yml']) {
        const steps = wf(f).jobs.deploy.steps;
        const guard = steps.findIndex((s) => s.name === 'Require the commit to be on main');
        const auth = steps.findIndex((s) => s.name === 'Authenticate to Google Cloud');
        assert.ok(guard > 0, `${f}: no on-main guard`);
        assert.ok(auth > guard, `${f}: credentials are written before the guard`);
        assert.match(steps[guard].run, /git merge-base --is-ancestor "\$SHA" FETCH_HEAD/);
    }
});

test('a dispatch that gets Google credentials runs from main only', () => {
    // The federation's provider refuses any other ref anyway; the job
    // condition says so before a runner is spent finding out.
    assert.equal(wf('firebase-promote.yml').jobs.promote.if, "github.ref == 'refs/heads/main'");
    assert.equal(wf('erasure-processor.yml').jobs.process.if, "github.ref == 'refs/heads/main'");
    assert.equal(wf('firebase-preview.yml').jobs.build_and_preview.if, "github.ref == 'refs/heads/main'");
    assert.equal(wf('admin-claim.yml').jobs.claim.if, "github.ref == 'refs/heads/main'");
});

test('every workflow declares least-privilege permissions', () => {
    for (const f of FILES) {
        const w = wf(f);
        const perms = [w.permissions, ...Object.values(w.jobs).map((j) => j.permissions)].filter(Boolean);
        assert.ok(w.permissions || Object.values(w.jobs).every((j) => j.permissions), `${f}: no permissions block`);
        for (const p of perms) {
            for (const [scope, level] of Object.entries(p)) {
                // The one write: an OIDC token for keyless Google sign-in,
                // in the workflows that need Google credentials at all.
                if (scope === 'id-token' && KEYED.includes(f)) {
                    assert.equal(level, 'write', `${f}: ${scope}: ${level}`);
                    continue;
                }
                assert.equal(level, 'read', `${f}: ${scope}: ${level}`);
            }
        }
    }
});

test('the tools that run with the key are exact versions, and no third-party action gets it', () => {
    for (const f of KEYED) {
        for (const r of runs(f)) {
            for (const m of r.matchAll(/firebase-(tools|admin)(@[^\s]*)?/g)) {
                if (/^npm install|npx/.test(r.trim()) || /npm install|npx --yes/.test(r)) {
                    assert.match(m[0], /@\d+\.\d+\.\d+$/, `${f}: ${m[0]} is not an exact version`);
                }
            }
        }
        for (const job of Object.values(wf(f).jobs)) {
            for (const s of job.steps || []) {
                if (!s.uses) continue;
                assert.match(s.uses, /^actions\//, `${f}: third-party action ${s.uses}`);
                assert.doesNotMatch(JSON.stringify(s.with || {}), /FIREBASE_SERVICE_ACCOUNT/, `${f}: ${s.uses} gets the key`);
            }
        }
    }
});

test('no input or ref name is spliced into a shell script', () => {
    for (const f of FILES) {
        for (const r of runs(f)) {
            assert.doesNotMatch(r, /\$\{\{\s*(github\.event\.inputs\.|inputs\.(confirm|release_note)|github\.ref_name|github\.head_ref|github\.event\.(pull_request|issue|comment|workflow_run\.head_branch))/,
                `${f}: pass it through env instead:\n${r}`);
        }
    }
});

test('no workflow that gets Google credentials reads any secret', () => {
    // The FIREBASE_SERVICE_ACCOUNT key secret and its key were deleted on
    // 2026-11-19, once keyless sign-in was proved. A reference left behind
    // would quietly use a key someone added back.
    for (const f of KEYED) {
        assert.doesNotMatch(raw(f), /secrets\./, `${f} reads a secret`);
    }
});

test('Google credentials: keyless only, proved before use, owner-only, and no key fallback', () => {
    // scripts/ci-google-auth.sh. The federation's provider accepts only this
    // repository's main branch, so the token a branch could mint is useless.
    const sh = readFileSync(resolve(repo, 'scripts', 'ci-google-auth.sh'), 'utf8');
    assert.match(sh, /^set -euo pipefail$/m);
    assert.match(sh, /^umask 077$/m);
    assert.match(sh, /CRED="\$RUNNER_TEMP\/gcp-credentials\.json"/);
    // The exchange is proved end to end before the federation is relied on.
    assert.match(sh, /sts\.googleapis\.com\/v1\/token/);
    assert.match(sh, /generateAccessToken/);
    assert.match(sh, /\[ -n "\$SAT" \] && wif_ok=true/);
    // No key path at all, and no federation means a failed job, not a key.
    assert.doesNotMatch(sh, /\$\{?FIREBASE_SERVICE_ACCOUNT/, 'the script still reads a key');
    assert.doesNotMatch(sh, /private_key/);
    assert.match(sh, /if \[ -z "\$\{WIF_PROVIDER:-\}" \] \|\| \[ -z "\$\{WIF_SERVICE_ACCOUNT:-\}" \]; then[\s\S]{0,300}?exit 1/);
    assert.match(sh, /if ! \$wif_ok; then[\s\S]{0,500}?exit 1/);
    assert.doesNotMatch(sh, /set -x/);
    for (const f of KEYED) {
        const steps = Object.values(wf(f).jobs).flatMap((j) => j.steps || []);
        const auth = steps.filter((st) => st.name === 'Authenticate to Google Cloud');
        assert.equal(auth.length, 1, `${f}: one auth step`);
        assert.equal(auth[0].run, 'bash scripts/ci-google-auth.sh', f);
        assert.equal(auth[0].env.WIF_PROVIDER, '${{ vars.GCP_WIF_PROVIDER }}', f);
        assert.equal(auth[0].env.WIF_SERVICE_ACCOUNT, '${{ vars.GCP_WIF_SERVICE_ACCOUNT }}', f);
        assert.deepEqual(Object.keys(auth[0].env).sort(), ['WIF_PROVIDER', 'WIF_SERVICE_ACCOUNT'], `${f}: extra env on the auth step`);
        const perms = [wf(f).permissions, ...Object.values(wf(f).jobs).map((j) => j.permissions)].filter(Boolean);
        assert.ok(perms.some((p) => p['id-token'] === 'write'), `${f}: no id-token: write`);
    }
});

test('every action is pinned to a full commit SHA, with its tag as a comment', () => {
    for (const f of FILES) {
        for (const line of raw(f).split('\n')) {
            if (!/^\s*(-\s+)?uses:/.test(line)) continue;
            assert.match(line, /uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+/, `${f}: ${line.trim()}`);
        }
    }
});

test('hosting releases queue behind one another and are never cancelled', () => {
    for (const f of ['firebase-deploy.yml', 'firebase-promote.yml']) {
        const c = wf(f).concurrency;
        assert.equal(c.group, 'firebase-hosting-release', `${f}: shared group`);
        assert.equal(c['cancel-in-progress'], false, `${f}: a running release must not be cancelled`);
    }
});

test('the promotion refuses unless staging holds the current main commit', () => {
    const steps = wf('firebase-promote.yml').jobs.promote.steps;
    const check = steps.findIndex((s) => s.name === 'Require staging to be the current main commit');
    const clone = steps.findIndex((s) => /hosting:clone/.test(String(s.run || '')));
    assert.ok(check > 0 && check < clone, 'the check must come before the clone');
    assert.match(steps[check].run, /git fetch --no-tags --depth=1 origin main/);
    assert.match(steps[check].run, /version\.json/);
    assert.match(steps[check].run, /exit 1/);
});

test('the Node major is recorded once and the workflows use it', () => {
    const major = readFileSync(resolve(repo, '.nvmrc'), 'utf8').trim();
    assert.match(major, /^\d+$/);
    for (const f of FILES) {
        for (const m of raw(f).matchAll(/node-version: '(\d+)'/g)) assert.equal(m[1], major, f);
    }
});

test('the operator scripts install firebase-admin from their own pinned lock file', () => {
    const pkg = JSON.parse(readFileSync(resolve(repo, 'scripts/package.json'), 'utf8'));
    assert.match(pkg.dependencies['firebase-admin'], /^\d+\.\d+\.\d+$/);
    const lock = JSON.parse(readFileSync(resolve(repo, 'scripts/package-lock.json'), 'utf8'));
    assert.equal(lock.packages['node_modules/firebase-admin'].version, pkg.dependencies['firebase-admin']);
    const tests = JSON.parse(readFileSync(resolve(repo, 'tests/package.json'), 'utf8'));
    assert.equal(tests.devDependencies['firebase-tools'], '15.35.0', 'the rules are tested with the deploying CLI');
    for (const f of FILES) {
        assert.doesNotMatch(raw(f), /npm install[^\n]*firebase-admin/, `${f}: use npm ci in scripts/`);
    }
});
