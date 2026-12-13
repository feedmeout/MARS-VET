/**
 * Login-i18n.js has no `[data-i18n-keep]` / `key + '_prefix'` branch.
 *
 * applyLoginLanguage() treats `data-i18n` as a plain textContent swap for every
 * element. No HTML page under ar-app/ carries `data-i18n-keep`, the catalogue has
 * no key ending in `_prefix`, and nothing in tests/ references either, so a branch
 * for them would be unreachable and silent (a fake document with one `[data-i18n]`
 * element containing a `[data-i18n-keep]` child leaves textContent untouched).
 * The docs (10-i18n-content.md and known-unknowns.md) say it was removed. No
 * replacement "keep a child" mechanism exists: pages wrap text in
 * `<span data-i18n>` next to icons and links, and markup-bearing strings go
 * through `data-i18n-html`.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/js/login-i18n.js');

// Runs the whole module against a minimal fake document. `elements` is the
// list the fake returns for querySelectorAll('[data-i18n]'); every other
// selector returns nothing, so only the text-content walk is exercised.
function runApplier(elements) {
    const store = {};
    const document = {
        readyState: 'complete',
        documentElement: {},
        querySelectorAll: (sel) => (sel === '[data-i18n]' ? elements : []),
        querySelector: () => null,
        addEventListener() {},
        dispatchEvent() {},
    };
    const win = {
        document,
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
        CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
    };
    win.window = win;
    vm.runInNewContext(SRC, win);
    return win.LoginI18n;
}

test('the premise — no page, key or test uses data-i18n-keep / *_prefix', () => {
    const pages = readdirSync(resolve(repo, 'ar-app')).filter((f) => f.endsWith('.html'));
    for (const p of pages) {
        assert.ok(!read('ar-app/' + p).includes('data-i18n-keep'), p + ' carries no data-i18n-keep');
    }
    const map = runApplier([]).map;
    assert.ok(Object.keys(map).length > 500, 'catalogue loaded');
    assert.deepEqual(Object.keys(map).filter((k) => k.endsWith('_prefix')), [],
        'no *_prefix key exists in the catalogue');
});

test('the applier no longer carries the unreachable branch', () => {
    assert.ok(!SRC.includes('data-i18n-keep'), 'no data-i18n-keep marker convention');
    assert.ok(!SRC.includes("'_prefix'"), 'no key + _prefix lookup');
    assert.ok(!SRC.includes('firstChild.textContent'), 'no firstChild write');
});

test('an element with a child element gets the plain textContent swap', () => {
    // Pre-fix, a [data-i18n-keep] child made the walker skip the element
    // entirely (the _prefix lookup missed) — the text stayed English.
    const el = {
        getAttribute: () => 'emailLabel',
        textContent: 'Email Address',
        querySelector: (sel) => (sel === '[data-i18n-keep]' ? { textContent: 'link' } : null),
    };
    const api = runApplier([el]);
    api.apply('el');
    assert.equal(el.textContent, api.map.emailLabel.el,
        'data-i18n is a plain textContent swap regardless of child markup');
});

test('the applier comment describes the live contract', () => {
    const start = SRC.indexOf('function applyLoginLanguage(');
    const end = SRC.indexOf("document.querySelectorAll('[data-i18n-html]')", start);
    const walk = SRC.slice(start, end);
    assert.match(walk, /Plain textContent swap/, 'the text-content walk says what it does');
    assert.match(walk, /data-i18n-html/, 'and points markup-bearing strings at data-i18n-html');
});

test('the docs no longer describe the branch as present', () => {
    const arch = read('docs/architecture/10-i18n-content.md');
    assert.ok(!/so this branch is inert/.test(arch), '10-i18n-content.md no longer records an inert branch');
    assert.match(arch, /Neither applier preserves child elements/);
    const ku = read('docs/architecture/known-unknowns.md');
    assert.ok(!/`data-i18n-keep` plus the/.test(ku), 'known-unknowns no longer lists it as an open question');
});
