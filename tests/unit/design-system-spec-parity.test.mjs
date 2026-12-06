/**
 * The app ships three spec files its pages fetch at runtime:
 *
 *   ar-app/teacher-dashboard/attention-spec.json
 *   ar-app/js/vocab-spec.json
 *   ar-app/assets/scenes-spec.json
 *
 * The three files used to be copies of "canonical" files under
 * design-system/polish/, with a parity pin holding each pair together. A repo
 * cleanup (2026-08-23) removed the design-system tree: the shipped files ARE the
 * spec now — there is no second copy to drift from, so the parity half of
 * the guard retired with it.
 *
 * What stays load-bearing is that each file exists and parses. The runtime
 * fetches the files over HTTP and treats a failed load as "no spec": a missing
 * file or a trailing comma is a blank panel, not an error anyone sees.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SHIPPED = [
    { what: 'attention', shipped: 'ar-app/teacher-dashboard/attention-spec.json' },
    { what: 'vocab', shipped: 'ar-app/js/vocab-spec.json' },
    { what: 'scenes', shipped: 'ar-app/assets/scenes-spec.json' },
];

for (const { what, shipped } of SHIPPED) {
    test(`${what}: the shipped spec exists`, () => {
        assert.ok(existsSync(resolve(repo, shipped)), shipped + ' is gone');
    });

    test(`${what}: the shipped spec parses as JSON`, () => {
        // Runtime fetches the file; a trailing comma is a blank panel, not an error.
        assert.doesNotThrow(() => JSON.parse(read(shipped)), shipped + ' is not valid JSON');
    });
}
