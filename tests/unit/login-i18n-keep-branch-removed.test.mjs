/**
 * Login-i18n.js carried a `[data-i18n-keep]` / `key + '_prefix'`
 * branch that could never run and was described as live.
 *
 * applyLoginLanguage() special-cased any `[data-i18n]` element containing a
 * `[data-i18n-keep]` child: instead of swapping textContent it looked up
 * `key + '_prefix'` and wrote it into `el.firstChild`. No HTML page under
 * ar-app/ carries `data-i18n-keep`, the catalogue has no key ending in
 * `_prefix` (loaded in node:vm: 731 keys, 0 match), and nothing in tests/
 * references either — so the branch was unreachable, while its comment
 * presented it as "the" mechanism for links inside paragraphs. It was also
 * wrong if ever adopted: `el.firstChild.textContent = …` assumes the first
 * child is a text node and would have clobbered the kept link's own label
 * when the element started with the `<a>`.
 *
 * OBSERVED by running the pre-fix file in node:vm with a fake document
 * whose one `[data-i18n]` element contained a `[data-i18n-keep]` child:
 * the element's textContent was left untouched (the `_prefix` lookup
 * missed, so nothing was written) — a silent no-op the walker's fail-soft
 * contract does not cover.
 *
 * FIXED: the branch is gone; `data-i18n` is a plain textContent swap for
 * every element, which is what every page already relies on. The two docs
 * passages that recorded the branch as inert (10-i18n-content.md and
 * known-unknowns.md) now say it was removed. Deliberately NOT done: no
 * replacement "keep a child" mechanism was added — the pages already wrap
 * text in `<span data-i18n>` next to icons/links, and markup-bearing
 * strings go through `data-i18n-html`, so nothing needed one.
 *
 * Fails against the unmodified tree: 4 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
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
