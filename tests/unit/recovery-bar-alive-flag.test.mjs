/**
 * The recovery bar's healthy-boot path is exercised: once app.js has set
 * window.__marsvetAlive, show() returns early and nothing is painted.
 *
 * recovery-bar-storage-guarded.test.mjs pins that the bar is painted once and only once. This file pins
 * the one property that case's healthy-boot name could not: the alive flag, set before the timer
 * fires, or stamped after registration but before the 15 s elapse, paints nothing. The test file
 * passes on a correct tree; its ability to fail is shown by mutation: with the
 * `window.__marsvetAlive` check removed from show(), 2 of 3 cases fail.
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
const INDEX = readSource(resolve(repo, 'ar-app/index.html'), 'utf8');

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

/** Run the IIFE; `window` is the object app.js stamps __marsvetAlive onto. */
function run({ alive = false } = {}) {
    const timers = [];
    const body = fakeElement('body');
    const window = alive ? { __marsvetAlive: true } : {};
    const sandbox = {
        window,
        document: { body, createElement: fakeElement },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        location: { reload() {} },
        navigator: {},
        localStorage: { getItem: () => null },
    };
    vm.createContext(sandbox);
    vm.runInContext(recoveryScript(), sandbox);
    return { timers, body, window };
}

test('control — with no alive flag the 15 s timer paints the bar', () => {
    const { timers, body } = run();
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 15000);
    timers[0].fn();
    assert.equal(body.children.length, 1, 'the premise: the bar exists when app.js never came up');
});

test('app.js alive before the timer fires — nothing is painted', () => {
    const { timers, body } = run({ alive: true });
    assert.equal(timers.length, 1, 'the timer is still registered on a healthy boot');
    timers[0].fn();
    assert.equal(body.children.length, 0, 'a healthy boot never shows the bar');
});

test('app.js stamps the flag after registration but before 15 s — still nothing', () => {
    const { timers, body, window } = run();
    window.__marsvetAlive = true;        // what app.js does once it initialises
    timers[0].fn();
    assert.equal(body.children.length, 0, 'the check is made when the timer fires, not when it is set');
});
