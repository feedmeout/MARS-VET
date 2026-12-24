/**
 * The offline banner, the "Back online" toast and the update banner are
 * announced to a screen reader.
 *
 * createOfflineIndicator(), showReconnectedMessage() and showUpdateAvailable()
 * build plain <div>s, and no student page has a live region they could re-use
 * (index.html: zero aria-live). The designed .ms-state-offline card sets aria-live
 * only on the writing screen; on scene-viewer, student-progress and the
 * questionnaire the banner and toast are the only signal. boot-watchdog.js, by
 * contrast, sets role="alert" and moves focus.
 *
 * So: role="status" + aria-live="polite" on the offline indicator and the
 * reconnected toast; role="status" on the update notification (polite is the
 * implicit live value for status). Copy, styling, dismissal and the O7
 * single-banner guard are not part of this.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const OM = readFileSync(resolve(repo, 'ar-app/js/offline-manager.js'), 'utf8');

function fakeElement(tag) {
    const el = { tag, attrs: {}, style: {}, children: [], classList: { add() {}, remove() {} } };
    el.setAttribute = (k, v) => { el.attrs[k] = v; };
    el.appendChild = (c) => { el.children.push(c); return c; };
    el.insertBefore = (c) => { el.children.unshift(c); return c; };
    el.querySelector = () => ({ style: {} });
    return el;
}

/** The three real methods on one holder, against a one-node fake DOM. */
function manager(app, page = {}) {
    const body = fakeElement('body');
    const head = fakeElement('head');
    const document = {
        body, head, firstChild: null,
        createElement: fakeElement,
        getElementById: (id) => page[id] || null,
        querySelector: () => null,
    };
    const src = [
        method(OM, 'createOfflineIndicator'),
        method(OM, 'showReconnectedMessage'),
        method(OM, 'showUpdateAvailable'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    const m = new Function('document', 'setTimeout', 'getComputedStyle', 'window',
        `return ({ ${src} });`)(document, () => {}, () => ({ position: 'sticky' }), { app });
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

test('reconnecting with an unsaved draft asks the writer to save again', () => {
    const { m, body } = manager({ _draftSaveFailed: true });
    m.showReconnectedMessage();
    const toast = body.children.find((c) => c.className === 'reconnected-message');
    const text = toast.children.map((c) => c.textContent).join('') || toast.textContent || toast.innerHTML;
    assert.match(text, /save your draft again/i);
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
    assert.match(method(OM, 'showUpdateAvailable'),
        /document\.querySelector\('\.update-notification'\);\s*if \(existing\) return;/,
        'O7: one banner, dismissible');
});

// It lay over More, Decide and, on a small phone, the open clue's answers.
// Fails against the unmodified tree: 1 of 1. The page itself:
// tests/e2e/offline-controls.spec.mjs.
test('on the AR page the update banner stands in the findings panel, not over the scene\'s buttons', () => {
    const findings = fakeElement('section');
    const { m, body } = manager(null, { 'inspection-findings': findings });
    m.showUpdateAvailable();
    const banner = findings.children.find((c) => c.className === 'update-notification');
    assert.ok(banner, 'in the panel');
    assert.equal(body.children.length, 0);
    assert.doesNotMatch(banner.style.cssText, /position: *(fixed|absolute|sticky)/);
});
