/**
 * checkTeacherActivated() in teacher-login.html had no callers.
 *
 * The function sat under a "Check if teacher is activated" comment, but the
 * auth-state observer and the PIN flow both read teachers/{uid} inline and
 * nothing on the page, in the app, or in the tests ever invoked it (grep over
 * ar-app/, tests/ and docs/: only the definition). Worse than idle: it
 * collapsed a FAILED read into `false` — "could not check" reported as "not
 * activated" — which is exactly the fail-closed shape the fix removed from the
 * live path. Wiring it back in would have reintroduced that bug wholesale.
 *
 * It is removed. Nothing else on the page changed: the live activation check
 * in the auth observer and its 'activationCheckFailed' alert are untouched,
 * and the tests below pin that they are still there so the deletion cannot be
 * mistaken for a change of policy.
 *
 * Fails against the unmodified tree: 1 of 2.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

test('the uncalled fail-closed helper is gone', () => {
    const src = read('ar-app/teacher-login.html');
    assert.ok(!/checkTeacherActivated/.test(src),
        'checkTeacherActivated() had no callers and swallowed read failures into "not activated"');
});

test('the live activation check and its fail-open alert are untouched', () => {
    const src = read('ar-app/teacher-login.html');
    assert.match(src, /db\.collection\('teachers'\)\.doc\(user\.uid\)\.get\(\)/,
        'the auth observer still reads the teachers doc inline');
    assert.match(src, /teacher\.alert\.activationCheckFailed/,
        'a failed read is still reported as a failed read, not as a missing activation');
});
