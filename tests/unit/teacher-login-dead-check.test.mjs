/**
 * teacher-login.html carries no uncalled checkTeacherActivated().
 *
 * The auth-state observer and the PIN flow both read teachers/{uid} inline, and nothing on the page, in the app or in the tests would
 * invoke a separate checkTeacherActivated() (a grep over ar-app/, tests/ and docs/ finds no definition). Worse than idle: such a function
 * would collapse a FAILED read into `false`, "could not check" reported as "not activated", the fail-closed shape the live path avoids,
 * and wiring it in would reintroduce that bug wholesale.
 *
 * The live activation check in the auth observer and its 'activationCheckFailed' alert are pinned as present, so the absence of the
 * function cannot be mistaken for a change of policy.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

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
