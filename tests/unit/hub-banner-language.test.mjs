/**
 * The hub's "Cannot reach the sign-in service" banner speaks the teacher's
 * language.
 *
 * HISTORY. showHubConnectionUnavailable in hub.html once picked its copy off
 * `window.LoginI18n.getLanguage() === 'el'`, but the hub never loads
 * login-i18n.js, so the Greek branch could never run. It was removed and the
 * banner made English-only, like every teacher surface then (this file was
 * hub-banner-english-only.test.mjs and pinned that).
 *
 * NOW. The owner turned Greek on for teachers on 2 Dec 2026. The hub loads
 * the teacher layer (js/i18n-core.js, window.MarsI18n), a local script that
 * is there even when the sign-in SDK is not, before the script that holds the
 * banner. The banner asks the layer for the language and carries both copies
 * itself, so it still needs nothing else the page may have failed to load.
 * Its English is unchanged, byte for byte, and both copies say not to start a
 * lesson until the connection comes back.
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

/** The banner function, brace-matched from its signature. */
function bannerSource() {
    const sig = 'function showHubConnectionUnavailable() {';
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'the banner function must still exist');
    const open = at + sig.length - 1;
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') {
            depth--;
            if (depth === 0) return HUB.slice(at, i + 1);
        }
    }
    throw new Error('unbalanced braces in showHubConnectionUnavailable');
}

/** Code only — comments may name the thing being avoided. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Paint the banner in a small document, with the layer saying `lang`. */
function paint(lang) {
    const made = [];
    const el = (tag) => {
        const node = { tag, children: [], style: {}, attrs: {}, textContent: '',
            setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); } };
        made.push(node);
        return node;
    };
    const body = { children: [], appendChild(c) { this.children.push(c); } };
    const document = { body, createElement: el, addEventListener() {} };
    const window = lang ? { MarsI18n: { lang: () => lang } } : {};
    const ctx = vm.createContext({ document, window });
    vm.runInContext(bannerSource() + '\nshowHubConnectionUnavailable();', ctx);
    const bar = body.children[0];
    return bar.children.map((c) => c.textContent).join('');
}

test('case 1 (premise): the hub loads the teacher layer before the banner, and not LoginI18n', () => {
    assert.ok(!/<script[^>]*login-i18n\.js/.test(HUB), 'the hub has its own table, js/hub-i18n.js');
    const core = HUB.indexOf('<script src="js/i18n-core.js"></script>');
    assert.ok(core > 0, 'the layer is loaded');
    assert.ok(core < HUB.indexOf('function showHubConnectionUnavailable() {'),
        'before the script that can paint the banner, so its Greek branch is reachable');
});

test('case 2: the banner keys off the layer, never off an i18n object this page does not load', () => {
    const src = code(bannerSource());
    assert.ok(!/LoginI18n/.test(src));
    assert.match(src, /window\.MarsI18n\.lang\(\) === 'el'/);
});

test('case 3: a Greek teacher reads it in Greek, with the same warning', () => {
    const text = paint('el');
    assert.match(text, /^Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή /);
    assert.match(text, /Ελέγξτε τη σύνδεσή σας/, 'the polite plural, like the sign-in page');
    assert.match(text, /Μην ξεκινήσετε μάθημα μέχρι να επανέλθει\.$/);
});

test('case 4 (preserved): the English copy is unchanged and still warns against starting a lesson', () => {
    const src = bannerSource();
    assert.match(src, /'Cannot reach the sign-in service'/);
    assert.match(src, /' The hub could not load what it needs\. Check your connection or your school network, then refresh\. Do not start a lesson until it comes back\.'/);
    assert.match(src, /textContent/);
    assert.ok(!/innerHTML/.test(src), 'text only, as before');
    assert.equal(paint('en'), 'Cannot reach the sign-in service The hub could not load what it needs. Check your connection or your school network, then refresh. Do not start a lesson until it comes back.');
    assert.equal(paint(null), paint('en'), 'without the layer, English, as before');
});

test('case 5 (preserved): the login pages\' copies of the banner stay bilingual', () => {
    for (const page of ['ar-app/teacher-login.html', 'ar-app/student-login.html']) {
        const src = read(page);
        assert.match(src, /<script[^>]*login-i18n\.js/, page + ' loads LoginI18n, so Greek is reachable there');
        assert.match(src, /Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή/, page + ' keeps its Greek banner title');
    }
});
