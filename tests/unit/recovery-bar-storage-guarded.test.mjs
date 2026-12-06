/**
 * The app-shell recovery bar was never registered where storage access
 * throws.
 *
 * index.html's last inline script is the 15 s watchdog that paints
 * "Loading is taking longer than usual." with Reload and Reset & reload when
 * app.js never sets window.__marsvetAlive. Its first line read localStorage
 * outside any try/catch:
 *
 *     var el = (typeof localStorage !== 'undefined' && localStorage.getItem(...))
 *
 * In Chromium with site data blocked (cookie policy, some kiosk profiles) the
 * localStorage ACCESSOR itself throws SecurityError — `typeof` does not save
 * it, because evaluating the identifier is what throws — so the IIFE aborted
 * before setTimeout(show, 15000) and the recovery bar never existed. On
 * exactly the locked-down devices that stall. Every other storage read on the
 * page, and js/boot-watchdog.js pickLang(), already wrapped the read.
 *
 * OBSERVED by running the exact expression with a throwing accessor:
 * "SecurityError: Access is denied for this document."
 *
 * FIXED: the read is wrapped, defaulting to English (the same shape
 * boot-watchdog.js uses). The bar's copy, buttons and 15 s timer are
 * unchanged — pinned below in both languages.
 *
 * The third case pins that the bar is painted once and only once; the
 * healthy-boot path (window.__marsvetAlive set, nothing painted) is pinned by
 * recovery-bar-alive-flag.test.mjs.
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
const INDEX = readFileSync(resolve(repo, 'ar-app/index.html'), 'utf8');

/** The recovery-bar IIFE: the inline script that owns window.__marsvetAlive. */
function recoveryScript() {
    const scripts = [...INDEX.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const src = scripts.filter((s) => s.includes('__marsvetAlive') && s.includes('setTimeout(show, 15000)'));
    assert.equal(src.length, 1, 'exactly one inline recovery script');
    return src[0];
}

/** A one-node fake DOM: enough for the bar to be built and appended. */
function fakeElement(tag) {
    const el = { tag, children: [], attrs: {}, style: {}, textContent: '' };
    el.setAttribute = (k, v) => { el.attrs[k] = v; };
    el.appendChild = (c) => { el.children.push(c); return c; };
    return el;
}

/** Run the IIFE in a realm whose localStorage behaves as `storage` says. */
function run({ storage }) {
    const timers = [];
    const body = fakeElement('body');
    const sandbox = {
        window: {},
        document: { body, createElement: fakeElement },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        location: { reload() {} },
        navigator: {},
    };
    vm.createContext(sandbox);
    if (storage === 'throws') {
        // Chromium with site data blocked: the accessor on the GLOBAL throws.
        // It has to be defined inside the realm — an accessor on the sandbox
        // object is not consulted by the contextified global's lookup.
        vm.runInContext(`Object.defineProperty(globalThis, 'localStorage', {
            get() { throw new Error('SecurityError: Access is denied for this document.'); },
            configurable: true,
        });`, sandbox);
    } else {
        sandbox.localStorage = { getItem: () => storage };
    }
    vm.runInContext(recoveryScript(), sandbox);
    return { timers, body };
}

test('a throwing localStorage accessor no longer kills the recovery bar', () => {
    // The finding. With storage denied, the timer must still be registered.
    const { timers, body } = run({ storage: 'throws' });
    assert.equal(timers.length, 1, 'the 15 s watchdog must be registered');
    assert.equal(timers[0].ms, 15000);
    timers[0].fn();                      // app.js never set __marsvetAlive
    assert.equal(body.children.length, 1, 'the bar must be painted');
    const bar = body.children[0];
    assert.equal(bar.attrs.role, 'alert');
    assert.equal(bar.children[0].textContent, 'Loading is taking longer than usual.',
        'English by default when the preference cannot be read');
});

test('a stored Greek preference still selects the Greek copy', () => {
    const { timers, body } = run({ storage: 'el' });
    timers[0].fn();
    const bar = body.children[0];
    assert.equal(bar.children[0].textContent, 'Η φόρτωση καθυστερεί περισσότερο από το συνηθισμένο.');
    assert.equal(bar.children[2].textContent, 'Επαναφορά & επαναφόρτωση');
});

test('the bar is painted once and only once', () => {
    const { timers, body } = run({ storage: null });
    // No alive flag on the sandbox `window`: the 15 s timer paints the bar.
    timers[0].fn.call(null);
    assert.equal(body.children.length, 1, 'premise: with no alive flag it paints');
    const again = run({ storage: null });
    again.timers[0].fn();               // first call paints
    assert.equal(again.body.children.length, 1);
    again.timers[0].fn();               // `shown` guard
    assert.equal(again.body.children.length, 1, 'never painted twice');
});
