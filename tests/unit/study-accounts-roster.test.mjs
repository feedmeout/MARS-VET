/**
 * The teacher evaluation's accounts on the Admin tab's Activated Teachers.
 *
 * The study ran on a test server of its own, so /teachers never held its
 * accounts. The owner asked for the platform to show them all the same, with
 * every participant's identity protected: loadTeacherList appends them, for
 * the designated admin only, below the live roster, from STUDY_ACCOUNTS in
 * hub.html. Nothing is read or written for them.
 *
 * Pinned here:
 *   - one tile per teacher, "Teacher 01" to "Teacher 18", with no study code
 *     and no address anywhere in the group;
 *   - no sample-data line on the tiles and no sentence about the test
 *     server: the owner asked for both to go (every account had the same
 *     sample class, so the line repeated on all eighteen tiles);
 *   - eighteen accounts, the count docs/RESEARCH_ARCHIVE.md gives;
 *   - the group is added only for the designated admin, after the roster.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');

/** STUDY_ACCOUNTS and studyAccountsHtml, as hub.html defines them. */
function load() {
    const at = HUB.indexOf('const STUDY_ACCOUNTS = ');
    assert.notEqual(at, -1, 'STUDY_ACCOUNTS is gone from hub.html');
    const end = HUB.indexOf('// Load activated teachers list', at);
    assert.notEqual(end, -1, 'the roster no longer follows the study accounts — re-point the test');
    const ctx = {};
    vm.runInNewContext(HUB.slice(at, end) + '\nthis.S = STUDY_ACCOUNTS; this.html = studyAccountsHtml;', ctx);
    return ctx;
}
const { S, html } = load();
const OUT = html();
const tiles = OUT.split('class="study-account"').slice(1);

test('one tile per teacher, numbered, with the identity protected', () => {
    assert.equal(tiles.length, 18);
    tiles.forEach((tile, k) => {
        assert.match(tile, new RegExp(`<strong>Teacher ${String(k + 1).padStart(2, '0')}</strong>`));
    });
    assert.doesNotMatch(OUT, /\bPX/i, 'no study code in the group');
    assert.doesNotMatch(OUT, /@|example\.org/, 'no address in the group');
});

test('no repeated sample-data line and no test-server sentence', () => {
    for (const tile of tiles) assert.doesNotMatch(tile, /demonstration|simulated|Students:/);
    assert.doesNotMatch(OUT, /test server|demonstration students|simulated students/);
});

test('eighteen accounts, as the study\'s record gives', () => {
    assert.equal(S.accounts, 18);
    assert.match(read('docs/RESEARCH_ARCHIVE.md'), /18 practising teachers, codes PX01 to PX18/);
});

test('the group is added for the designated admin only, after the live roster', () => {
    const at = HUB.indexOf('async function loadTeacherList() {');
    const fn = HUB.slice(at, HUB.indexOf('// Revoke teacher access (admin only)', at));
    const guard = fn.indexOf("if (window.currentTeacher?.isDesignatedAdmin === true) {");
    assert.notEqual(guard, -1, 'the designated-admin guard is gone');
    assert.match(fn.slice(guard, fn.indexOf('}', guard)), /listEl\.insertAdjacentHTML\('beforeend', studyAccountsHtml\(\)\)/);
    assert.ok(guard > fn.lastIndexOf("`).join('');"), 'the group follows the roster rows');
    assert.equal((HUB.match(/studyAccountsHtml\(\)\)/g) || []).length, 1, 'rendered from one place');
    // No buttons: an account on another server can be neither promoted nor revoked.
    assert.doesNotMatch(OUT, /<button|onclick=/);
});
