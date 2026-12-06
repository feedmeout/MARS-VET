/**
 * Firebase-rules.yml no longer ends with an orphaned rationale.
 *
 * The eight-line comment explaining why the workflow audits the live
 * database ("The emulator suite proves the rules are RIGHT. Only the live
 * database can prove they are DEPLOYED …") sat after the job's last step,
 * trailing into end-of-file, while the step it introduces — "Verify
 * production enforces these rules" — had been moved three steps up, right
 * after the deploy. A reader saw a rationale for a step that appeared to be
 * missing. Observed by reading the file's tail.
 *
 * Fixed by moving the comment to directly above the step it describes.
 * NOT changed: any step, their order, or the step names the deploy-ordering
 * pins anchor on.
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

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const WF = readFileSync(resolve(repo, '.github/workflows/firebase-rules.yml'), 'utf8');

const RATIONALE = '# The emulator suite proves the rules are RIGHT.';
const STEP = '- name: Verify production enforces these rules';
const DEPLOY = '- name: Deploy Firestore rules and indexes';

test('case 1: the rationale sits directly above the step it explains', () => {
    const rationale = WF.indexOf(RATIONALE);
    const step = WF.indexOf(STEP);
    const deploy = WF.indexOf(DEPLOY);
    assert.ok(rationale !== -1 && step !== -1 && deploy !== -1, 'an anchor is gone — re-check');
    assert.ok(rationale > deploy && rationale < step,
        'the rationale must come after the deploy and before the verify step');
    const between = WF.slice(rationale, step).split('\n').slice(0, -1);
    assert.ok(between.every((l) => /^\s*#/.test(l) || l.trim() === ''),
        'only the comment itself may stand between the rationale and its step');
});

test('case 2: the file does not trail off into a comment', () => {
    const last = WF.trimEnd().split('\n').pop();
    assert.ok(!/^\s*#/.test(last),
        `the file ends in a comment with nothing after it: ${JSON.stringify(last)}`);
});
