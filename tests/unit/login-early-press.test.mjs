/**
 * "Log in" pressed before the page is ready keeps what was typed.
 *
 * The forms of the two login pages are handled by js/pages/<page>/login.js,
 * the last script of the page. On a slow school line it arrives some 6 to 8
 * seconds after the form is on screen. Until then the browser sent the form
 * itself: the page loaded again from the start, with the e-mail and the
 * password gone. A form with method="dialog" that is in no <dialog> sends
 * nothing (HTML, form submission algorithm), so the words stay and the next
 * press, with the script there, logs in.
 *
 * Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ar-app');

for (const [page, forms] of [['student-login.html', 3], ['teacher-login.html', 4]]) {
    test(`${page}: no form reloads the page while its script is on the way`, () => {
        const html = readFileSync(resolve(app, page), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        const tags = html.match(/<form\b[^>]*>/g) || [];
        assert.equal(tags.length, forms);
        for (const tag of tags) {
            assert.match(tag, /data-on-submit=/, `${tag} is handled by the script`);
            assert.match(tag, /\bmethod="dialog"/, `${tag} reloads the page when pressed early`);
        }
        assert.doesNotMatch(html, /<dialog\b/, 'inside a <dialog> the press would close it');
    });
}
