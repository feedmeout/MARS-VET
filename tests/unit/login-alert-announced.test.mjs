/**
 * A failed sign-in was never announced.
 *
 * Both login pages carried
 *
 *     <div id="alert" class="alert"></div>
 *
 * with no role and no aria-live, and showAlert() writes straight into it:
 *
 *     alert.textContent = message;
 *     alert.className = 'alert show alert-' + type;
 *
 * So "Invalid password" / "Network error" appeared as a red banner and a
 * screen-reader or voice user got nothing. They were left thinking the button
 * had done nothing, on the one screen where not recovering means not getting
 * in at all.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PAGES = ['ar-app/student-login.html', 'ar-app/teacher-login.html'];

test('both login pages announce the error banner', () => {
    // The finding. Both pages, because they were identical and one would have
    // been half a fix.
    for (const page of PAGES) {
        const src = read(page);
        const at = src.indexOf('<div id="alert"');
        assert.notEqual(at, -1, page + ' must still have the banner');
        const tag = src.slice(at, src.indexOf('>', at) + 1);
        assert.match(tag, /role="alert"/, page);
        assert.match(tag, /aria-live="assertive"/, page);
    }
});

test('the whole message is read, not just the changed part', () => {
    // aria-atomic. Without it a screen reader may announce only the diff when
    // one error replaces another — "password" instead of "Invalid password".
    for (const page of PAGES) {
        const src = read(page);
        const at = src.indexOf('<div id="alert"');
        const tag = src.slice(at, src.indexOf('>', at) + 1);
        assert.match(tag, /aria-atomic="true"/, page);
    }
});

test('the OLD markup had no live-region semantics — demonstrated', () => {
    // The banner as it shipped: a plain div. Nothing about it tells assistive
    // tech that its contents will change or matter.
    const old = '<div id="alert" class="alert"></div>';
    assert.ok(!/role=/.test(old));
    assert.ok(!/aria-live/.test(old));
});

test('the element is always in the DOM — which is what makes it work', () => {
    // A live region has to be registered BEFORE the message lands. showAlert
    // only changes className and textContent; if the div were created on
    // demand the announcement would be missed even with the attributes.
    for (const page of PAGES) {
        const src = read(page);
        assert.match(src, /function showAlert\(message, type\) \{[\s\S]{0,220}?alert\.textContent = message;/,
            page + ': showAlert must still write into the existing element');
        assert.ok(!/createElement\('div'\)[\s\S]{0,120}id\s*=\s*'alert'/.test(src),
            page + ': the banner must not be created on demand');
    }
});

test('hiding it does not remove it either', () => {
    for (const page of PAGES) {
        const src = read(page);
        const at = src.indexOf('function hideAlert');
        assert.notEqual(at, -1, page);
        const fn = src.slice(at, at + 300);
        assert.ok(!/\.remove\(\)/.test(fn), page + ': hideAlert must not detach the live region');
    }
});

test('the visual banner is unchanged', () => {
    // The a11y fix is additive. The class the stylesheet keys on stays.
    for (const page of PAGES) {
        const src = read(page);
        const at = src.indexOf('<div id="alert"');
        const tag = src.slice(at, src.indexOf('>', at) + 1);
        assert.match(tag, /class="alert"/, page);
        assert.match(src, /alert\.className = 'alert show alert-' \+ type;/, page);
    }
});
