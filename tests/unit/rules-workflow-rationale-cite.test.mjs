/**
 * The rules workflow's audit rationale cites the file that tells the
 * six-hour story, and that file is the script the step runs.
 *
 * The comment above "Verify production enforces these rules" in
 * .github/workflows/firebase-rules.yml explains why an emulator-green rules
 * file is not a deployed one: a six-hour window in which `help-requests`
 * stayed world-readable while every test was green. That account lives in
 * tests/audit-production-rules.mjs, the script the step runs, and not in the
 * workflow's own header, which covers triggers, an IAM failure, the
 * Actions-minutes pause and the workflow_run gate. Case 1 pins that the
 * rationale points at the file and not at "this workflow's own header". Case
 * 2 resolves the citation against the tree — the file exists, the step's
 * command runs it, and it probes the live Firestore endpoint rather than the
 * emulator.
 *
 * NOT changed: the comment's position above its step, the steps, or their
 * order.
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const WF = readFileSync(resolve(repo, '.github/workflows/firebase-rules.yml'), 'utf8');
const AUDIT = readFileSync(resolve(repo, 'tests/audit-production-rules.mjs'), 'utf8');
const STEP = '- name: Verify production enforces these rules';

/** The rationale comment, from its first line to the step it introduces. */
function rationale() {
    const at = WF.indexOf('# The emulator suite proves the rules are RIGHT.');
    const end = WF.indexOf(STEP, at);
    assert.ok(at !== -1 && end > at, 'the rationale or its step moved — re-anchor');
    return WF.slice(at, end);
}

/** The verification step's definition, up to the next step. */
function verifyStep() {
    const at = WF.indexOf(STEP);
    assert.notEqual(at, -1, 'the verification step was renamed');
    const end = WF.indexOf('\n      - name:', at + 1);
    return WF.slice(at, end === -1 ? undefined : end);
}

test('case 1: the rationale cites the file that tells the six-hour story', () => {
    const r = rationale();
    assert.doesNotMatch(r, /this workflow's own header/,
        'the workflow header describes no six-hour window');
    assert.match(r, /six-hour window tests\/audit-production-rules\.mjs describes/);
});

test('case 2: the cited file exists, is what the step runs, and asks the live database', () => {
    const cited = /six-hour window (tests\/[\w./-]+\.mjs) describes/.exec(rationale());
    assert.ok(cited, 'the rationale must name the file that holds the story');
    assert.ok(existsSync(resolve(repo, cited[1])), `${cited[1]} does not exist`);
    assert.match(verifyStep(), /node audit-production-rules\.mjs/, 'the step must run the file the rationale cites');
    assert.match(AUDIT, /const HOST = 'https:\/\/firestore\.googleapis\.com\/v1';/,
        'and that file probes the live database rather than the emulator');
});
