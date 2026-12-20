/**
 * The teacher evaluation's eighteen accounts are no longer on the Admin tab.
 *
 * loadTeacherList used to append "Teacher 01" to "Teacher 18" below the live
 * roster, for the designated admin, from a list written into the page (the
 * accounts of a study that ran on a test server of its own). The owner wiped
 * the platform's data on 20 December 2026 and asked for the tiles to go too:
 * the Activated Teachers list now shows only the teachers the database holds.
 * This file pinned the tiles, and is rewritten on purpose.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource } from './source.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = hubSource();
const I18N = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ar-app', 'js', 'hub-i18n.js'), 'utf8');

test('the page carries no list of study accounts and draws no tiles', () => {
    assert.doesNotMatch(HUB, /STUDY_ACCOUNTS|studyAccountsHtml/);
    assert.doesNotMatch(HUB, /id="study-accounts"|class="study-account"/);
    assert.doesNotMatch(I18N, /'hub\.admin\.study\./, 'their strings are gone with them');
});

test('the Activated Teachers list shows only the teachers the database holds', () => {
    const at = HUB.indexOf('async function loadTeacherList() {');
    assert.notEqual(at, -1, 'the roster moved: re-point the test');
    const fn = HUB.slice(at, HUB.indexOf('// Revoke teacher access (admin only)', at));
    assert.match(fn, /db\.collection\('teachers'\)\.where\('activated', '==', true\)\.get\(\)/);
    assert.doesNotMatch(fn, /insertAdjacentHTML/, 'nothing is appended below the roster');
});
