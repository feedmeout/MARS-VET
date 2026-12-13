/**
 * A failed sign-in is announced to assistive technology.
 *
 * showAlert() writes straight into the page's alert element:
 *
 *     alert.textContent = message;
 *     alert.className = 'alert show alert-' + type;
 *
 * so on both login pages the element needs a role and aria-live, or "Invalid
 * password" / "Network error" appears as a red banner and a screen-reader or
 * voice user gets nothing, on the one screen where not recovering means not
 * getting in at all.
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

const PAGES = ['ar-app/student-login.html', 'ar-app/teacher-login.html'];

test('both login pages announce the error banner', () => {
    // Both pages, because they are identical.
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
    // A plain div tells assistive tech nothing about changing contents.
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
