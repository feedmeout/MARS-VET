/**
 * App Check bootstrap safety tests.
 *
 * App Check ships "off by default": it must be a no-op until an operator sets
 * APP_CHECK_SITE_KEY. The tests load the real firebase-config.js in a sandbox
 * and assert MARSVET_initAppCheck() never throws and never tries to activate
 * when there's no key / no firebase.
 *
 * Several pages call it from <head>, where document.body is still null and
 * the reCAPTCHA v3 provider's activate() throws. The last tests drive that
 * case: the bootstrap waits for <body>, activates once, and does not retry a
 * failed activate().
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
        // A document past <head>, as a call from a body script sees it.
        document: { body: {}, createElement: () => ({}), head: { appendChild() {} } },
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

// The document as the parser has it while <head> runs: no body yet. A test
// adds the body itself, then plays what the browser does at that point.
function headDocument() {
    const listeners = {};
    return {
        body: null,
        documentElement: {},
        head: { appendChild() {} },
        createElement: () => ({}),
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
        fire(type) { for (const fn of [...(listeners[type] || [])]) fn(); },
        listening(type) { return (listeners[type] || []).length; },
    };
}

// A MutationObserver stand-in that keeps each observer, so a test can deliver
// the mutation the parser makes when it adds <body>.
function observerRecorder() {
    const observers = [];
    class FakeMutationObserver {
        constructor(callback) { this.callback = callback; this.watching = false; observers.push(this); }
        observe() { this.watching = true; }
        disconnect() { this.watching = false; }
    }
    return { FakeMutationObserver, observers };
}

// firebase.appCheck().activate() as the reCAPTCHA v3 provider runs it: it
// appends a <div> to document.body, so it throws while there is no body.
function sdkActivate(document, onActivated) {
    return () => {
        if (!document.body) throw new TypeError("Cannot read properties of null (reading 'appendChild')");
        onActivated();
    };
}

function recordWarnings() {
    const warnings = [];
    return { warnings, console: { log() {}, info() {}, warn: (...args) => warnings.push(args.join(' ')) } };
}

test('called from <head>, it waits for <body>, then activates once', () => {
    const document = headDocument();
    const { FakeMutationObserver, observers } = observerRecorder();
    const { warnings, console: sandboxConsole } = recordWarnings();
    const ctx = loadConfig({ document, MutationObserver: FakeMutationObserver, console: sandboxConsole });
    let activateCalls = 0;
    ctx.firebase = { apps: [{}], appCheck: () => ({ activate: sdkActivate(document, () => { activateCalls++; }) }) };
    ctx.window.APP_CHECK_SITE_KEY = 'real-key';

    ctx.window.MARSVET_initAppCheck();
    assert.deepEqual(warnings, [], 'activate() must not run while document.body is null');
    assert.equal(activateCalls, 0);
    assert.equal(ctx.window.__APP_CHECK_STARTED, true, 'it is started, and waiting for <body>');
    ctx.window.MARSVET_initAppCheck(); // hub.html calls it a second time; that call is ignored
    assert.equal(observers.length, 1);

    observers[0].callback([]); // a mutation while still in <head>
    assert.equal(activateCalls, 0);
    document.body = {};
    observers[0].callback([]); // the parser adds <body>
    assert.equal(activateCalls, 1, 'it activates as soon as <body> exists');
    assert.equal(observers[0].watching, false, 'and stops watching');

    document.fire('DOMContentLoaded'); // the fallback must not activate it again
    assert.equal(activateCalls, 1);
    assert.equal(document.listening('DOMContentLoaded'), 0);
    assert.deepEqual(warnings, []);
});

test('without a MutationObserver, DOMContentLoaded starts it', () => {
    const document = headDocument();
    const ctx = loadConfig({ document });
    let activateCalls = 0;
    ctx.firebase = { apps: [{}], appCheck: () => ({ activate: sdkActivate(document, () => { activateCalls++; }) }) };
    ctx.window.APP_CHECK_SITE_KEY = 'real-key';

    ctx.window.MARSVET_initAppCheck();
    assert.equal(activateCalls, 0);
    document.body = {};
    document.fire('DOMContentLoaded');
    assert.equal(activateCalls, 1);
    assert.equal(document.listening('DOMContentLoaded'), 0, 'the listener removes itself');
});

test('when it has to load the App Check SDK first, it still waits for <body>', () => {
    const document = headDocument();
    const { FakeMutationObserver, observers } = observerRecorder();
    const ctx = loadConfig({ document, MutationObserver: FakeMutationObserver });
    const injected = [];
    document.createElement = () => { const el = {}; injected.push(el); return el; };
    let activateCalls = 0;
    ctx.firebase = { apps: [{}] }; // the App Check SDK is not on the page yet
    ctx.window.APP_CHECK_SITE_KEY = 'real-key';

    ctx.window.MARSVET_initAppCheck();
    assert.equal(injected.length, 1, 'it injects the App Check SDK');
    ctx.firebase.appCheck = () => ({ activate: sdkActivate(document, () => { activateCalls++; }) });
    injected[0].onload(); // the SDK arrives while <head> is still being parsed
    assert.equal(activateCalls, 0);
    document.body = {};
    observers[0].callback([]);
    assert.equal(activateCalls, 1);
});

test('a failed activate() is not retried by a later call', () => {
    const { warnings, console: sandboxConsole } = recordWarnings();
    const ctx = loadConfig({ console: sandboxConsole });
    let activateCalls = 0;
    ctx.firebase = {
        apps: [{}],
        appCheck: () => ({
            activate: () => {
                activateCalls++;
                // The SDK keeps the half-started instance; a second activate()
                // would return it without an error.
                if (activateCalls === 1) throw new Error('activate failed half way');
            },
        }),
    };
    ctx.window.APP_CHECK_SITE_KEY = 'real-key';

    ctx.window.MARSVET_initAppCheck();
    ctx.window.MARSVET_initAppCheck();
    assert.equal(activateCalls, 1, 'a second call must not activate again');
    assert.equal(ctx.window.__APP_CHECK_STARTED, true);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /activate failed/);
});
