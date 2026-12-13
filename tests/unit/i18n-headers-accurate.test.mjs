/**
 * Both i18n module headers describe the files as they are.
 *
 * hub-i18n.js: loaded in node:vm the table holds ~1,186 keys and hub.html carries
 * 577 data-i18n* attributes across every tab (hub.ce 222, hub.an 85, hub.help 39,
 * hub.mc 31, hub.admin 17, …), plus grading, paper-condition and admin-PIN keys
 * resolved from script through hubT / window.i18nT. Its header says that it covers
 * every tab, and where the hub's language comes from up front (the teacher layer,
 * js/i18n-core.js).
 *
 * login-i18n.js: it drives EN/EL string switching for `student-login.html` and
 * `teacher-login.html`, and is also the sole table for index.html (the student app:
 * app.js's window.i18nT and a dozen js/ modules resolve against
 * window.LoginI18n.map) and student-progress.html (leaderboard-ui.js). The bulk of
 * its 731 keys (leaderboard.*, progress.*, writing.*, consent.*, app.*, tour.*, …)
 * belong to those two pages, so an edit there changes the whole student tier, not two
 * login screens.
 *
 * The tests pin the header claims against the tree they describe (script includes,
 * attribute coverage, the language source), so a header that drifts fails here.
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
const header = (src) => src.slice(0, src.indexOf('*/') + 2);

const LOGIN = read('ar-app/js/login-i18n.js');
const HUB = read('ar-app/js/hub-i18n.js');

test('login-i18n.js header names every page that loads it', () => {
    const h = header(LOGIN);
    for (const page of ['student-login.html', 'teacher-login.html', 'index.html', 'student-progress.html']) {
        assert.ok(h.includes('`' + page + '`'), 'header names ' + page);
        assert.match(read('ar-app/' + page), /<script src="js\/login-i18n\.js">/, page + ' really loads it');
    }
    assert.match(h, /window\.LoginI18n\.map/, 'header says JS modules resolve through LoginI18n.map');
    assert.match(h, /window\.i18nT/, 'and names the app.js helper');
    assert.match(read('ar-app/app.js'), /window\.LoginI18n\.map\[key\]/, 'app.js really does');
});

test('login-i18n.js header no longer claims a two-page scope', () => {
    const h = header(LOGIN);
    assert.ok(!/Drives EN\/EL string switching for `student-login\.html` and\s*\* `teacher-login\.html`\./.test(h),
        'the two-page claim is gone');
});

test('hub-i18n.js header states the whole-Hub scope and where the language comes from', () => {
    const h = header(HUB);
    assert.ok(!/incremental wiring/.test(h), 'no "incremental wiring"');
    assert.ok(!/follow-up slices/.test(h), 'no "follow-up slices"');
    for (const tab of ['My Classes', 'Content Library', 'Analytics', 'Help', 'Admin']) {
        assert.ok(h.includes(tab), 'header lists ' + tab + ' as covered');
    }
    // The teacher side is bilingual, and the header says so up front: the language comes from the teacher
    // layer, js/i18n-core.js, and the Greek speaks in the polite plural.
    assert.ok(!/ENGLISH-ONLY/.test(h), 'the English-only decision was reversed');
    assert.match(h, /js\/i18n-core\.js/, 'names the layer');
    assert.match(h, /marsvet_language/, 'and the shared key');
    assert.match(h, /polite plural/, 'and the voice');
    assert.ok(!/lands on a Greek Hub/.test(h), 'no claim about the login-screen choice');
});

test('the hub header claims hold against hub.html and the table', () => {
    const hub = read('ar-app/hub.html');
    for (const prefix of ['hub.mc', 'hub.ce', 'hub.an', 'hub.help', 'hub.admin']) {
        assert.ok(new RegExp('data-i18n[a-z-]*="' + prefix.replace('.', '\\.') + '\\.').test(hub),
            prefix + '.* attributes exist in hub.html');
    }
    assert.match(hub, /hubT\(/, 'hub.html resolves script-side keys through hubT');
    assert.match(hub, /<script src="js\/i18n-core\.js"><\/script>\s*<script src="js\/hub-i18n\.js"><\/script>/,
        'the layer is loaded just before the table, as the header says');
    assert.match(HUB, /window\.MarsI18n\.lang\(\)/, 'getLanguage() asks the layer');
    const keyCount = (HUB.match(/^\s*'[a-z][a-z0-9.-]*':\s*\{ en:/gim) || []).length;
    assert.ok(keyCount > 1000, 'the table is not a stub (' + keyCount + ' single-line keys counted)');
});
