/**
 * The offline banner, the "Back online" toast and the update banner
 * were invisible to a screen reader.
 *
 * createOfflineIndicator() built a plain <div> toggled with a .visible class;
 * showReconnectedMessage() and showUpdateAvailable() appended plain <div>s.
 * None carried role="status", role="alert" or aria-live, and no student page
 * has a live region they could have re-used (index.html: zero aria-live). The
 * designed .ms-state-offline card does set aria-live, but only on the writing
 * screen; on scene-viewer, student-progress and the questionnaire the banner
 * and toast were the only signal — and a visual one. boot-watchdog.js, by
 * contrast, sets role="alert" and moves focus.
 *
 * FIXED: role="status" + aria-live="polite" on the offline indicator and the
 * reconnected toast; role="status" on the update notification (polite is the
 * implicit live value for status). Nothing else about the three elements
 * changed — copy, styling, dismissal and the O7 single-banner guard are as
 * they were.
 *
 * Fails against the unmodified tree: 3 of 4.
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
const OM = readFileSync(resolve(repo, 'ar-app/js/offline-manager.js'), 'utf8');

/** Brace-match a method out of the source (same approach as the other suites). */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

function fakeElement(tag) {
    const el = { tag, attrs: {}, style: {}, children: [], classList: { add() {}, remove() {} } };
    el.setAttribute = (k, v) => { el.attrs[k] = v; };
    el.appendChild = (c) => { el.children.push(c); return c; };
    el.insertBefore = (c) => { el.children.unshift(c); return c; };
    el.querySelector = () => ({ style: {} });
    return el;
}

/** The three real methods on one holder, against a one-node fake DOM. */
function manager() {
    const body = fakeElement('body');
    const head = fakeElement('head');
    const document = {
        body, head, firstChild: null,
        createElement: fakeElement,
        getElementById: () => null,
        querySelector: () => null,
    };
    const src = [
        lift(OM, 'createOfflineIndicator() {'),
        lift(OM, 'showReconnectedMessage() {'),
        lift(OM, 'showUpdateAvailable() {'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    const m = new Function('document', 'setTimeout', 'getComputedStyle',
        `return ({ ${src} });`)(document, () => {}, () => ({ position: 'fixed' }));
    m._statesT = (k, f) => f;
    m.updateOfflineIndicator = () => {};
    return { m, body };
}

test('the offline indicator is a polite live status region', () => {
    const { m, body } = manager();
    m.createOfflineIndicator();
    const indicator = body.children.find((c) => c.id === 'offline-indicator');
    assert.ok(indicator, 'the indicator must be inserted');
    assert.equal(indicator.attrs.role, 'status');
    assert.equal(indicator.attrs['aria-live'], 'polite');
});

test('the "Back online" toast is announced', () => {
    const { m, body } = manager();
    m.showReconnectedMessage();
    const toast = body.children.find((c) => c.className === 'reconnected-message');
    assert.ok(toast);
    assert.equal(toast.attrs.role, 'status');
    assert.equal(toast.attrs['aria-live'], 'polite');
});

test('the update banner is announced', () => {
    const { m, body } = manager();
    m.showUpdateAvailable();
    const banner = body.children.find((c) => c.className === 'update-notification');
    assert.ok(banner);
    assert.equal(banner.attrs.role, 'status');
});

test('the copy and the single-banner guard are untouched', () => {
    const { m, body } = manager();
    m.showUpdateAvailable();
    const banner = body.children.find((c) => c.className === 'update-notification');
    assert.match(banner.innerHTML, /Updated in the background\. Reload to finish\./);
    assert.match(banner.innerHTML, /OfflineManager\.applyUpdate\(this\.parentElement\)/);
    assert.match(lift(OM, 'showUpdateAvailable() {'),
        /document\.querySelector\('\.update-notification'\);\s*if \(existing\) return;/,
        'O7: one banner, dismissible');
});
