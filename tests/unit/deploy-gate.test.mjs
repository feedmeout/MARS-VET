/**
 * Every push to main auto-deployed and cloned to LIVE with
 * no automated test gate.
 *
 * firebase-deploy.yml triggered directly on `push: branches: [main]`, and
 * tests.yml triggered on the SAME push with no dependency between them. The
 * two raced: a merge that broke a Firestore rule or an e2e smoke test was
 * cloned to ar-vet.web.app while its tests were still running, or already red.
 * The only pre-deploy check was `build-scenarios --check`.
 *
 * `needs:` cannot span workflows, so the dependency is expressed as
 * `workflow_run`. The tests pin that wiring, including the two ways it can
 * be silently wrong: a missing conclusion check (deploys on red) and an
 * unpinned checkout (deploys the wrong commit).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');

const load = (rel) => yaml.load(readFileSync(resolve(repo, rel), 'utf8'));
const deploy = load('.github/workflows/firebase-deploy.yml');
const tests = load('.github/workflows/tests.yml');

// `on:` parses as boolean true in YAML 1.1 — read whichever key survived.
const triggers = (wf) => wf.on ?? wf[true];

test('the deploy workflow no longer fires directly on a push to main', () => {
    const on = triggers(deploy);
    assert.ok(on, 'the deploy workflow must declare triggers');
    assert.equal(on.push, undefined,
        'push-to-main must NOT trigger a deploy directly — that is the race that reached live untested');
});

test('the deploy workflow runs only after the Tests workflow completes', () => {
    const run = triggers(deploy).workflow_run;
    assert.ok(run, 'the deploy must be triggered by workflow_run');
    assert.ok(run.workflows.includes('Tests'),
        'it must depend on the Tests workflow by name');
    assert.ok(run.branches.includes('main'), 'scoped to main');
    assert.ok(run.types.includes('completed'), 'fires when the Tests run completes');

    // The workflow name it depends on must actually be the Tests workflow's
    // name — a rename there would silently disable the gate.
    assert.equal(tests.name, 'Tests',
        'tests.yml name must stay "Tests" or the deploy gate stops firing');
});

test('the deploy job refuses to run unless the Tests run PASSED', () => {
    // workflow_run fires on completion regardless of outcome, so without the
    // condition the gate is decorative: a red Tests run would still deploy.
    const cond = String(deploy.jobs.deploy.if || '');
    assert.ok(cond, 'the deploy job must carry an if condition');
    assert.match(cond, /github\.event\.workflow_run\.conclusion\s*==\s*'success'/,
        'the job must require conclusion == success');
    // A manual dispatch still starts the job; its first check below holds it
    // to the same gate.
    assert.match(cond, /github\.event_name\s*==\s*'workflow_dispatch'/,
        'workflow_dispatch must still start the job');
    assert.ok(triggers(deploy).workflow_dispatch !== undefined,
        'the manual dispatch trigger must remain');
});

test('a manual dispatch deploys only a commit with a passing full Tests run', () => {
    // Owner decision, 30 October 2026: starting a deploy by hand no longer
    // skips the tests. Fails against the unmodified tree: the dispatch went
    // straight to the deploy steps.
    const steps = deploy.jobs.deploy.steps;
    const gate = steps.findIndex((s) => /Require a passing Tests run/.test(String(s.name || '')));
    assert.ok(gate > 0, 'the dispatch gate step exists');
    const step = steps[gate];
    assert.equal(String(step.if).trim(), "github.event_name == 'workflow_dispatch'");
    const run = String(step.run);
    assert.match(run, /sha="\$\(git rev-parse HEAD\)"/, 'it checks the commit being deployed');
    assert.match(run, /actions\/workflows\/tests\.yml\/runs\?head_sha=\$\{sha\}&status=success/,
        'it asks for a successful Tests run of that commit');
    assert.match(run, /select\(\.event == "push" or \.event == "workflow_dispatch"\)/,
        'only a full run counts: a pull-request run skips rules and e2e');
    assert.match(run, /exit 1/, 'no passing run stops the deploy');
    assert.equal(String(step.env && step.env.GH_TOKEN), '${{ github.token }}');
    // It runs after the checkout and before anything reaches staging or live.
    const checkout = steps.findIndex((s) => String(s.uses || '').startsWith('actions/checkout'));
    const firstDeploy = steps.findIndex((s) => /FirebaseExtended\/action-hosting-deploy|hosting:clone/.test(String(s.uses || '') + String(s.run || '')));
    assert.ok(checkout < gate && gate < firstDeploy, 'checkout, then the gate, then any deploy');
    // tests.yml runs every job on a manual run too, so a manual Tests run is a full run.
    assert.ok(triggers(tests).workflow_dispatch !== undefined, 'Tests can be run by hand');
});

test('checkout is pinned to the commit Tests validated, not the branch head', () => {
    // On workflow_run, actions/checkout defaults to the DEFAULT BRANCH HEAD.
    // Left unpinned, a later merge rides to live on an earlier commit's green
    // run — the gate would pass while shipping untested code.
    const step = deploy.jobs.deploy.steps.find((s) => String(s.uses || '').startsWith('actions/checkout'));
    assert.ok(step, 'the deploy job must check out the repo');
    assert.ok(step.with && step.with.ref, 'checkout must pin an explicit ref');
    assert.match(String(step.with.ref), /workflow_run\.head_sha/,
        'checkout must pin the tested commit sha');
});

test('the promote-to-live step still exists and is reached through the gate', () => {
    const steps = deploy.jobs.deploy.steps;
    const promote = steps.find((s) => String(s.run || '').includes('hosting:clone'));
    assert.ok(promote, 'the live promotion step must still exist');
    assert.match(String(promote.run), /ar-vet:staging ar-vet:live/,
        'it must still clone staging to live');
    // Nothing may re-introduce a live deploy outside the gated job.
    assert.deepEqual(Object.keys(deploy.jobs), ['deploy'],
        'a second job must not bypass the gate');
});

test('a push to main still runs unit, rules and e2e in the Tests workflow', () => {
    // The gate is only as strong as what Tests actually runs on a main push.
    assert.ok(triggers(tests).push.branches.includes('main'), 'Tests must run on main pushes');
    for (const job of ['unit', 'firestore-rules', 'e2e-smoke']) {
        assert.ok(tests.jobs[job], `Tests must still define the ${job} job`);
    }
    for (const job of ['firestore-rules', 'e2e-smoke']) {
        assert.match(String(tests.jobs[job].if || ''), /github\.event_name == 'push'/,
            `${job} must run on a push to main, not just behind the full-ci label`);
    }
});

test('the gate on main includes the accessibility audit of the entry points', () => {
    // The manuscript: "an automated audit gate that blocks the production
    // deployment on critical and serious violations". playwright.config's
    // testMatch takes tests/a11y with tests/e2e, and the e2e-smoke job runs
    // the whole chromium project with no path, --grep or --grep-invert to
    // narrow it, so a critical or serious axe violation on an entry point
    // fails Tests on main and the deploy job does not run. A manual
    // workflow_dispatch needs a passing full Tests run of the commit too.
    const cfg = readFileSync(resolve(repo, 'tests/playwright.config.mjs'), 'utf8');
    assert.match(cfg, /testMatch: \[[^\]]*'a11y\/\*\*\/\*\.spec\.mjs'/);
    const runs = tests.jobs['e2e-smoke'].steps.filter((s) => /playwright test/.test(String(s.run || '')));
    assert.equal(runs.length, 1, 'one playwright run');
    // --trace off keeps the App Check debug token out of the uploaded report;
    // it narrows nothing.
    assert.equal(String(runs[0].run).trim(), 'npx playwright test --project=chromium --trace off');
    const spec = readFileSync(resolve(repo, 'tests/a11y/a11y.spec.mjs'), 'utf8');
    assert.match(spec, /v\.impact === 'critical' \|\| v\.impact === 'serious'/);
    assert.match(spec, /expect\(blocking, `blocking a11y violations on \$\{path\}`\)\.toEqual\(\[\]\);/);
    assert.doesNotMatch(spec, /test\.(skip|fixme)\(/, 'no audited page is skipped');
});
