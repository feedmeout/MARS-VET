/**
 * The tests.yml header lists every job the workflow runs.
 *
 * The header enumerated two jobs ("1. firestore-rules", "2. e2e") while the
 * workflow defines three: `unit`, `firestore-rules` and `e2e-smoke`. The
 * omitted `unit` job is the one that runs on every PR and push and the only
 * one that gates a PR without the `full-ci` label; the e2e job is not named
 * `e2e`. Observed by listing the top-level keys under `jobs:`.
 *
 * Fixed by adding the unit job to the list and using the real job id for
 * the smoke suite. The check below parses the workflow, so a job added or
 * renamed later lands here rather than in a stale header.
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
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');

const SRC = readFileSync(resolve(repo, '.github/workflows/tests.yml'), 'utf8');
const WF = yaml.load(SRC);
const JOB_IDS = Object.keys(WF.jobs);

/** The leading comment block, up to the first non-comment, non-blank line. */
function header() {
    const out = [];
    for (const line of SRC.split('\n')) {
        if (/^name:/.test(line) || line.trim() === '') continue;
        if (!/^#/.test(line)) break;
        out.push(line);
    }
    return out.join('\n');
}

/** Job names the header's numbered "Jobs:" list claims. */
const listed = () => [...header().matchAll(/^#\s+\d+\.\s+([a-z0-9-]+)\s+—/gm)].map((m) => m[1]);

test('case 1: every job in the workflow is named in the header', () => {
    assert.ok(JOB_IDS.length >= 3, 'the workflow lost a job — re-check what this header should say');
    for (const id of JOB_IDS) {
        assert.ok(listed().includes(id), `job "${id}" is missing from the header's Jobs list`);
    }
});

test('case 2: the header names no job that does not exist', () => {
    for (const name of listed()) {
        assert.ok(JOB_IDS.includes(name), `header lists "${name}" but jobs: has ${JOB_IDS.join(', ')}`);
    }
});
