/**
 * Three landing/header buttons localised their aria-label but not their
 * tooltip.
 *
 * #landing-me-btn, #me-btn and #progress-btn in index.html carry
 * data-i18n-aria-label (a11y.profile / scenarios.progress.aria — both keys
 * have Greek) and a hardcoded English `title`. LoginI18n owns index.html's
 * attribute walker (app.js hands setLanguage to it) and that walker already
 * handles [data-i18n-title]; the attribute was simply never put on the three
 * buttons, and no script repaints their `title`. So on the Greek page a
 * student with a mouse hovered "Your profile" / "Progress & leaderboard" over
 * a Greek screen. Touch devices never showed a tooltip, which is why it went
 * unnoticed.
 *
 * Fix: data-i18n-title with the same key the aria-label already uses, so the
 * walker sets both from one entry. The static `title` text stays as the
 * pre-walker default.
 *
 * Fails against the unmodified tree: 1 of 3.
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
