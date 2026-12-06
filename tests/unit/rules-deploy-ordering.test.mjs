/**
 * A rules tightening deployed BEFORE the client that needs it.
 *
 * Measured, not theorised. The fix scoped `/students`; the rule went live at
 * **14:22:09** and the client that issues the two scoped queries at
 * **14:26:18**. For four minutes the live hub ran the OLD unfiltered
 * `collection('students').get()` against the NEW rule, and every teacher's
 * Students panel answered `permission-denied`.
 *
 * THE CAUSE IS STRUCTURAL. `firebase-rules.yml` fires on `push`, so it starts
 * the moment a merge lands; `firebase-deploy.yml` waits on `workflow_run` of
 * `Tests`. Rules win that race every time, for every rules change.
 *
 * WHY THE TRIGGERS WERE NOT REWIRED — the part the tests exist to protect:
 *
 *   1. Moving the rules workflow onto `workflow_run` would not fix it. Both
 *      would then start together, and the rules job has far fewer steps, so it
 *      would still win — by seconds instead of minutes.
 *
 *   2. Chaining it behind the hosting workflow WOULD order them, and would
 *      also mean a failed hosting deploy leaves the rules undeployed. The repo
 *      has already lived that failure: three consecutive rules-only runs left three security
 *      fixes merged, tested and UNENFORCED because nothing re-triggered the
 *      deploy, with nothing red anywhere a person would look. The self-healing
 *      `workflow_run` trigger exists because of it.
 *
 * So the rules job waits for the live site to serve the triggering commit
 * before it deploys. If the wait times out, the deploy is skipped rather than
 * forced, so tightened rules never meet old pages, and the run that follows the
 * Tests workflow deploys them once the pages are live. The tests below pin
 * both the wait and that follow-up trigger.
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

const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const load = (rel) => yaml.load(read(rel));
const rules = load('.github/workflows/firebase-rules.yml');
const deploy = load('.github/workflows/firebase-deploy.yml');
const RULES_SRC = read('.github/workflows/firebase-rules.yml');

// `on:` parses as boolean true in YAML 1.1 — read whichever key survived.
const triggers = (wf) => wf.on ?? wf[true];
const steps = () => rules.jobs.deploy.steps;
const step = (name) => steps().find((s) => (s.name || '').includes(name));

// ---------------------------------------------------------------------------
// The ordering exists, and it is a real step rather than a comment.
// ---------------------------------------------------------------------------

test('the rules deploy waits for the live client before it deploys', () => {
    const wait = step('Wait for the client');
    assert.ok(wait, 'there must be a step that waits for the client to be live');

    const idx = steps().indexOf(wait);
    const deployStep = steps().findIndex((s) => /firebase deploy/.test(s.run || ''));
    assert.notEqual(deployStep, -1, 'the rules deploy step must still exist');
    assert.ok(idx < deployStep,
        'the wait must come BEFORE the deploy — after it, it orders nothing');
});

test('it waits on what is SERVED, not on a workflow having finished', () => {
    // "The hosting job succeeded" is the same class of evidence as "main is
    // green": it says a command ran. The drift audit asks the CDN.
    const wait = step('Wait for the client');
    assert.match(wait.run, /audit-deployment-drift\.mjs/,
        'the wait must verify the live site, not a workflow conclusion');
    assert.equal(wait['working-directory'], 'tests');
    assert.ok(wait.env && wait.env.REF,
        'it must audit against a specific commit, or it verifies nothing in particular');
    assert.match(wait.env.REF, /workflow_run\.head_sha/,
        'and that commit must be the one being deployed, on both trigger paths');
});

test('it retries rather than checking once', () => {
    // The hosting deploy is minutes behind by construction. A single check
    // would fail every time and the warning would become the normal case.
    const wait = step('Wait for the client');
    assert.match(wait.run, /for attempt in/, 'it must loop');
    assert.match(wait.run, /sleep \d+/, 'with a wait between attempts');
    const attempts = Number((wait.run.match(/seq 1 (\d+)/) || [])[1]);
    const sleep = Number((wait.run.match(/sleep (\d+)/) || [])[1]);
    assert.ok(attempts >= 6, `only ${attempts} attempts — shorter than the measured 4-minute gap`);
    assert.ok(attempts * sleep >= 240,
        `the window is ${attempts * sleep}s; the measured gap was 249s (14:22:09 -> 14:26:18)`);
});

// ---------------------------------------------------------------------------
// It is a WAIT, not a GATE — the half that is easy to "improve" wrongly.
// ---------------------------------------------------------------------------

test('a timed-out wait does NOT deploy the rules ahead of the client; the run after Tests heals it', () => {
    // 2026-11-19: a runner-image change failed Tests, the hosting deploy never
    // ran, and the push-triggered rules run deployed tightened rules after its
    // wait timed out, so the old pages ran against the new rules mid-lesson.
    // The earlier trade (deploy anyway, because nothing re-triggered a blocked
    // deploy) is answered by the run that follows Tests: it starts with the
    // hosting deploy and finds the new client within a minute (36 s on the
    // first merge after the change).
    const wait = step('Wait for the client');
    assert.equal(wait['continue-on-error'], true,
        'a timed-out wait skips the deploy; it does not fail the job');
    assert.ok(wait.id, 'it needs an id so the deploy and the summary can read the outcome');
    assert.match(wait.run, /::warning::/, 'and a timeout must be loud');
    const deploy = steps().find((s) => /firebase deploy/.test(s.run || ''));
    assert.match(String(deploy.if), /steps\.wait_for_client\.outcome == 'success'/,
        'the deploy runs only behind a confirmed client');
    assert.match(String(deploy.if), /workflow_dispatch/, 'a manual dispatch still deploys');
    assert.deepEqual(triggers(rules).workflow_run.workflows, ['Tests'], 'the heal is the run after Tests');
    // A trigger on the hosting deploy's completion was added the same day and
    // never fired: GitHub did not start this workflow when that deploy (itself
    // a workflow_run) finished. A trigger that does not fire must not be what
    // the messages promise.
    assert.doesNotMatch(String(rules.jobs.deploy.if), /Deploy main to staging/);
    assert.doesNotMatch(wait.run, /this workflow runs again then/);
});

test('which way it went is recorded in the run summary', () => {
    // `continue-on-error` makes the step green in the UI whatever happened, so
    // without the summary the warning is buried in the log of a passing job.
    const summary = steps().find((s) => /confirmed/i.test(s.name || ''));
    assert.ok(summary, 'the run must say whether the client was confirmed first');
    assert.match(summary.if, /always\(\)/, 'including when the deploy itself failed');
    assert.match(summary.run, /steps\.\w+\.outcome/,
        'it must report the actual outcome, not a fixed string');
});

test('a manual dispatch is never blocked by it', () => {
    // workflow_dispatch is the documented escape hatch for re-deploying after
    // a rollback. Blocking that on what hosting happens to be serving would
    // disable the recovery path at exactly the moment it is needed.
    const wait = step('Wait for the client');
    assert.match(wait.if, /workflow_dispatch/);
    assert.match(wait.if, /!=/, 'dispatch must SKIP the wait, not require it');
});

// ---------------------------------------------------------------------------
// The two triggers the fix deliberately did not touch.
// ---------------------------------------------------------------------------

test('the self-healing workflow_run trigger is untouched', () => {
    // Added 2026-07-26 after three consecutive rules-only runs died. Rewiring the ordering by moving
    // the rules workflow onto a different trigger would have removed it.
    const run = triggers(rules).workflow_run;
    assert.ok(run, 'the self-heal trigger must survive any ordering change');
    assert.ok(run.workflows.includes('Tests'));
    assert.ok(run.branches.includes('main'));
    assert.match(String(rules.jobs.deploy.if), /workflow_run/,
        'and it must still refuse to deploy from a red main');
    assert.match(String(rules.jobs.deploy.if), /success/);
});

test('the path-filtered push trigger is untouched', () => {
    const push = triggers(rules).push;
    assert.ok(push, 'a rules change must still deploy on merge');
    assert.ok(push.branches.includes('main'));
    assert.ok(push.paths.includes('firestore.rules'),
        'path-filtered so it only spends Actions minutes when rules actually change');
});

test('the checkout is pinned, or the wait audits a commit it does not have', () => {
    // Two failures in one. On a workflow_run event checkout defaults to the
    // default-branch HEAD, so (a) the rules deployed would not be the ones
    // Tests validated, and (b) `git show <REF>:<path>` would not resolve in the
    // depth-1 clone, so the wait would burn its whole timeout on a repository
    // error and warn as though hosting were slow.
    const checkout = steps().find((s) => /actions\/checkout/.test(s.uses || ''));
    assert.ok(checkout.with && checkout.with.ref, 'the checkout must be pinned');
    assert.equal(checkout.with.ref, step('Wait for the client').env.REF,
        'and pinned to the SAME commit the wait audits against');
});

// ---------------------------------------------------------------------------
// The race the wait closes is still real — asserted, not assumed.
// ---------------------------------------------------------------------------

test('hosting is still the slower of the two, which is why this is needed', () => {
    // If hosting ever stopped waiting on Tests, the ordering problem would
    // change shape and the whole step would need rethinking rather than
    // keeping. Pin the asymmetry the fix is built on.
    assert.ok(triggers(deploy).workflow_run,
        'hosting deploys after Tests; that lag is what rules were winning');
    assert.equal(triggers(deploy).push, undefined,
        'if hosting deployed on push too, the two would start together and this changes');
    assert.ok(triggers(rules).push,
        'rules deploy on push; that is the head start being compensated for');
});

test('the reasoning for not rewiring the triggers is written down', () => {
    // Both alternatives look obviously better than a wait loop until you know
    // why they were rejected. A future author WILL reach for them.
    assert.match(RULES_SRC, /would still win/,
        'why moving to workflow_run does not fix it');
    assert.match(RULES_SRC, /failed hosting deploy would then leave the rules undeployed/,
        'why chaining behind hosting is worse than the bug');
    assert.match(RULES_SRC, /the deploy is skipped/,
        'the step waits and skips on timeout; it is not a gate that forces the deploy');
});
