/**
 * Docs/DEPLOY.md told the operator to comment out a `push:` trigger
 * that firebase-deploy.yml no longer has.
 *
 * The "Automatic deploys" section said both firebase-deploy.yml and
 * firebase-rules.yml "carry `push: branches: [main]` triggers" and, for an
 * Actions-minutes outage, to "comment those trigger blocks out"; the
 * one-click callout repeated "re-comment the `push:` trigger blocks in the
 * two workflow files". firebase-deploy.yml's `on:` block holds only
 * `workflow_dispatch` and `workflow_run: workflows: [Tests]` — its push
 * trigger was removed on 2026-07-25 and
 * tests/unit/deploy-gate.test.mjs pins its absence — and firebase-rules.yml
 * fires on a path-filtered push AND the same workflow_run. An operator
 * following the doc would look for a block that is not there, and disabling
 * the rules push alone would leave both workflows firing via workflow_run.
 * Observed by parsing both workflows' `on:` blocks with js-yaml.
 *
 * Fixed by describing the real triggers and naming the blocks to comment
 * out (`workflow_run` in both, `push` in firebase-rules.yml). The cases
 * below derive the trigger sets from the YAML, so the doc is checked
 * against the workflows rather than against a remembered state.
 *
 * NOT changed: the workflows themselves.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 2).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const yaml = createRequire(import.meta.url)('js-yaml');

const DOC = read('docs/DEPLOY.md');
const triggers = (rel) => {
    const wf = yaml.load(read(rel));
    return wf.on || wf[true]; // YAML 1.1 parses a bare `on` key as boolean true
};
const deployOn = triggers('.github/workflows/firebase-deploy.yml');
const rulesOn = triggers('.github/workflows/firebase-rules.yml');

const section = () => {
    const at = DOC.indexOf('## Automatic deploys');
    assert.notEqual(at, -1, 'the Automatic deploys section moved');
    return DOC.slice(at, DOC.indexOf('\n## ', at + 5) === -1 ? undefined : DOC.indexOf('\n## ', at + 5));
};

test('case 1: the doc claims a push trigger for firebase-deploy.yml only if the workflow has one', () => {
    const claimsPush = /`firebase-deploy\.yml` and `firebase-rules\.yml` carry `push:/.test(section());
    assert.equal(claimsPush, Boolean(deployOn.push),
        'DEPLOY.md says firebase-deploy.yml fires on push; its on: block has no push trigger');
    assert.ok(deployOn.workflow_run, 'firebase-deploy.yml still fires on workflow_run');
    assert.match(section(), /`firebase-deploy\.yml` fires on `workflow_run`/);
    assert.ok(rulesOn.push && rulesOn.workflow_run, 'firebase-rules.yml still fires on both push and workflow_run');
    assert.match(section(), /`firebase-rules\.yml` fires on a\s+path-filtered `push`/);
});

test('case 2: the outage instructions name the blocks that actually exist', () => {
    // Every trigger key the doc tells the operator to comment out must exist
    // in the named workflow, and the workflow_run block must be among them —
    // leaving it in place keeps both deploys firing.
    assert.match(section(), /comment out the `workflow_run` blocks in both files/);
    assert.match(section(), /the `push` block in `firebase-rules\.yml`/);
    assert.match(DOC, /re-comment the trigger blocks in the two workflow files\n> \(`workflow_run` in both, plus `push` in `firebase-rules\.yml`\)/,
        'the one-click callout must not tell the operator to find a push block in firebase-deploy.yml');
});
