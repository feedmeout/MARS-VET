/**
 * loadTeacherList carried a non-admin rendering branch it can never
 * reach.
 *
 * The function returns early for a non-admin (the /teachers list is
 * admin-only data and firestore.rules denies the query), painting "Only
 * admins can manage teacher accounts." Everything after that runs for
 * admins only — yet the row template still wrapped its action buttons in
 * `${currentUserIsAdmin ? … : ''}`, and a second `if (!currentUserIsAdmin)`
 * block appended the same notice again, under a comment describing a
 * non-admin render. currentUserIsAdmin is a const computed once before the
 * early return, so both were dead and read as if non-admins could get there.
 *
 * FIXED: the dead block and the template guard are gone; the buttons render
 * unconditionally, which is what they always did for the only callers that
 * reach them. The early return, the notice it paints, and the buttons
 * themselves are unchanged.
 *
 * Fails against the unmodified tree: 2 of 4.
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

// Region, not brace-matched: the escape helper inside holds regex literals
// with quotes, which a brace-matcher misreads.
function loadTeacherList() {
    const at = HUB.indexOf('async function loadTeacherList() {');
    assert.notEqual(at, -1);
    const end = HUB.indexOf('// Revoke teacher access (admin only)', at);
    assert.notEqual(end, -1, 'the function that follows moved — re-point this test');
    return HUB.slice(at, end);
}
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the non-admin notice is painted once, on the early return', () => {
    const fn = code(loadTeacherList());
    assert.equal((fn.match(/Only admins can manage teacher accounts\./g) || []).length, 1,
        'a second copy after the early return can never run');
    const ret = fn.indexOf('if (!currentUserIsAdmin) {');
    assert.notEqual(ret, -1, 'the early return is gone');
    assert.ok(ret < fn.indexOf("db.collection('teachers')"), 'and it precedes the admin-only query');
    assert.equal((fn.match(/if \(!currentUserIsAdmin\)/g) || []).length, 1);
});

test('the row template no longer guards on a value that is always true there', () => {
    const fn = code(loadTeacherList());
    assert.ok(!/\$\{currentUserIsAdmin \?/.test(fn), 'the dead template guard is still there');
});

test('the admin actions are still rendered', () => {
    const fn = loadTeacherList();
    assert.match(fn, /onclick="makeAdmin\('\$\{t\.id\}'\)"/);
    assert.match(fn, /onclick="revokeTeacher\('\$\{t\.id\}'\)"/);
    assert.match(fn, /Your account/, 'the self row still hides Revoke');
});

test('the early return still refuses to fire the query for a non-admin', () => {
    const fn = code(loadTeacherList());
    const at = fn.indexOf('if (!currentUserIsAdmin) {');
    const block = fn.slice(at, fn.indexOf('}', at));
    assert.match(block, /return;/);
    assert.match(block, /Only admins can manage teacher accounts/);
});
