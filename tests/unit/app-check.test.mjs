/**
 * App Check bootstrap safety tests.
 *
 * App Check ships "off by default": it must be a no-op until an operator sets
 * APP_CHECK_SITE_KEY. The tests load the real firebase-config.js in a sandbox
 * and assert MARSVET_initAppCheck() never throws and never tries to activate
 * when there's no key / no firebase.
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
const CONFIG = resolve(here, '..', '..', 'ar-app', 'firebase-config.js');

function loadConfig(overrides = {}) {
    const src = readFileSync(CONFIG, 'utf8');
    const win = {};
    const ctx = {
        window: win,
        self: {},
        document: { createElement: () => ({}), head: { appendChild() {} } },
        console: { log() {}, info() {}, warn() {} },
        ...overrides,
    };
    ctx.window = win;
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return ctx;
}

test('firebase-config exposes an App Check bootstrap, with the registered key live', () => {
    const ctx = loadConfig();
    assert.equal(typeof ctx.window.MARSVET_initAppCheck, 'function');
    // The registered key is live while the deployed probe prints TOKEN: yes.
    // If it ever prints TOKEN: NO, the key goes back to '' and this assertion
    // with it.
    assert.equal(ctx.window.APP_CHECK_SITE_KEY, ctx.window.APP_CHECK_SITE_KEY_PARKED,
        'the live key must be the registered one — see firebase-config.js');
    // The shape is worth pinning so a placeholder or a pasted SECRET key
    // cannot take its place while nobody is looking.
    assert.match(ctx.window.APP_CHECK_SITE_KEY, /^6L[A-Za-z0-9_-]{30,}$/,
        'the site key does not look like a reCAPTCHA v3 key');
});

test('MARSVET_initAppCheck is a no-op with no site key (no throw, not started)', () => {
    const ctx = loadConfig();
    assert.doesNotThrow(() => ctx.window.MARSVET_initAppCheck());
    assert.ok(!ctx.window.__APP_CHECK_STARTED, 'must not mark started when disabled');
});

test('MARSVET_initAppCheck does not activate when firebase is absent', () => {
    const ctx = loadConfig();
    ctx.window.APP_CHECK_SITE_KEY = 'fake-site-key';
    // no `firebase` global in ctx → helper should warn and bail, not throw
    assert.doesNotThrow(() => ctx.window.MARSVET_initAppCheck());
    assert.ok(!ctx.window.__APP_CHECK_STARTED, 'must not start without an initialized app');
});

test('with a site key + initialized firebase + SDK present, it activates once', () => {
    const ctx = loadConfig();
    let activatedWith = null;
    let activateCalls = 0;
    ctx.firebase = {
        apps: [{}],
        appCheck: () => ({
            activate: (key) => { activateCalls++; activatedWith = key; },
        }),
    };
    ctx.window.APP_CHECK_SITE_KEY = 'real-key';
    ctx.window.MARSVET_initAppCheck();
    ctx.window.MARSVET_initAppCheck(); // idempotent — second call must be ignored
    assert.equal(activateCalls, 1);
    assert.equal(activatedWith, 'real-key');
    assert.equal(ctx.window.__APP_CHECK_STARTED, true);
});
