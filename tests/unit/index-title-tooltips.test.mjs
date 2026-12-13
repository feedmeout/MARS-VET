/**
 * Three landing/header buttons localise their tooltip as well as their aria-label.
 *
 * #landing-me-btn, #me-btn and #progress-btn in index.html carry data-i18n-aria-label
 * (a11y.profile / scenarios.progress.aria, both keys have Greek) and
 * data-i18n-title with the same key, so LoginI18n's attribute walker (index.html's
 * walker; app.js hands setLanguage to it) sets both from one entry. The static `title`
 * text stays as the pre-walker default. Without data-i18n-title, and since no script
 * repaints their `title`, a student with a mouse on the Greek page would hover "Your
 * profile" / "Progress & leaderboard" over a Greek screen (touch devices never show a
 * tooltip, so it goes unnoticed).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const BUTTONS = ['landing-me-btn', 'progress-btn', 'me-btn'];

/** Opening tag of the button with the given id. */
function tagFor(id) {
    const m = read('ar-app/index.html').match(new RegExp(`<button id="${id}"[^>]*>`));
    assert.ok(m, `#${id} must still exist in index.html`);
    return m[0];
}

function loadSharedMap() {
    const ctx = {
        document: {
            readyState: 'complete',
            documentElement: { lang: 'en', setAttribute() {} },
            querySelectorAll: () => [],
            querySelector: () => null,
            addEventListener() {},
        },
        localStorage: { getItem: () => null, setItem() {} },
        console,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/login-i18n.js'), ctx);
    return ctx.window.LoginI18n.map;
}

test('each tooltip is localised with the key its aria-label already uses', () => {
    for (const id of BUTTONS) {
        const tag = tagFor(id);
        const aria = tag.match(/data-i18n-aria-label="([^"]+)"/);
        const title = tag.match(/data-i18n-title="([^"]+)"/);
        assert.ok(aria, `#${id} must keep its localised aria-label`);
        assert.ok(title, `#${id} has a title attribute but no data-i18n-title — English tooltip on the Greek page`);
        assert.equal(title[1], aria[1], `#${id}: tooltip and aria-label should come from one entry`);
    }
});

test('those keys carry Greek in the table index.html loads', () => {
    const map = loadSharedMap();
    for (const id of BUTTONS) {
        const key = tagFor(id).match(/data-i18n-aria-label="([^"]+)"/)[1];
        assert.ok(map[key] && map[key].el, `${key} must have an EL entry`);
        assert.match(map[key].el, /[Ͱ-Ͽ]/);
    }
    assert.match(read('ar-app/index.html'), /<script src="js\/login-i18n\.js"><\/script>/,
        'index.html must still load the catalogue these keys live in');
});

test('the walker still sets title from [data-i18n-title]', () => {
    const src = read('ar-app/js/login-i18n.js');
    assert.match(src, /querySelectorAll\('\[data-i18n-title\]'\)[\s\S]{0,200}el\.title = entry\[target\] \?\? entry\.en/);
});
