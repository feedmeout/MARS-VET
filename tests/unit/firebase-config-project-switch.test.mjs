/**
 * Which Firebase project a page talks to is decided in one place:
 * ar-app/firebase-config.js, which every page loads before it calls
 * firebase.initializeApp(window.FIREBASE_CONFIG).
 *
 * There are three targets. The research deployment (ar-vet) is the default for
 * every host, exactly as before. The PX usability sandbox (ar-vet-px) is chosen
 * by its Hosting hostnames only, and never falls back to ar-vet when its key is
 * still a placeholder. The local emulators are chosen only on a loopback host
 * AND with an explicit opt-in (window.MARSVET_USE_EMULATOR or
 * sessionStorage['px-emulator']), with a demo- project id no backend serves.
 * Off the research deployment the page says which project it is on, in the
 * console and on <html data-mv-project>.
 *
 * The file is run as shipped, in a vm, once per case. The CI neuter (the sed in
 * .github/workflows/tests.yml) is applied to the source here too, because the
 * rig serves exactly that neutered copy and it must still reach the emulator,
 * while production and sandbox hosts must stay unconfigured.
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
const SRC = readSource(resolve(repo, 'ar-app/firebase-config.js'), 'utf8');
const WORKFLOW = readSource(resolve(repo, '.github/workflows/tests.yml'), 'utf8');

// The exact neuter CI runs, read from the workflow so the two cannot drift.
const SED = WORKFLOW.match(/sed -i 's\/(apiKey: "\[\^"\]\*")\/(apiKey: "YOUR_API_KEY")\/'/);
const neuter = (src) => src.replace(/apiKey: "[^"]*"/g, 'apiKey: "YOUR_API_KEY"');

function makeStorage(seed = {}) {
    const m = new Map(Object.entries(seed));
    return {
        get length() { return m.size; },
        key: (i) => [...m.keys()][i] ?? null,
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
    };
}

/** A compat-SDK stand-in that records the emulator wiring. */
function stubFirebase() {
    const calls = { firestore: [], auth: [], init: 0 };
    const fs = { useEmulator: (...a) => calls.firestore.push(a) };
    const au = { useEmulator: (...a) => calls.auth.push(a) };
    const fb = {
        apps: [],
        initializeApp(cfg) { calls.init++; fb.apps.push({ options: cfg }); return fb.apps[fb.apps.length - 1]; },
        firestore: () => fs,
        auth: () => au,
    };
    return { fb, calls, original: fb.initializeApp };
}

function load({ host, optIn, session = {}, src = SRC, withFirebase = true } = {}) {
    const window = {};
    if (optIn !== undefined) window.MARSVET_USE_EMULATOR = optIn;
    const warns = [];
    const stub = stubFirebase();
    const ctx = {
        window,
        localStorage: makeStorage(),
        sessionStorage: makeStorage(session),
        document: { write() {}, addEventListener() {}, documentElement: { dataset: {} } },
        console: { log() {}, info() {}, warn: (...a) => warns.push(a.join(' ')), error() {} },
        ...(host !== undefined ? { location: { hostname: host, href: `https://${host}/hub.html` } } : {}),
        ...(withFirebase ? { firebase: stub.fb } : {}),
    };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return { window, stub, warns, html: ctx.document.documentElement };
}

test('the research deployment literal is byte-identical, so the CI neuter still matches it', () => {
    assert.ok(SRC.includes(`const firebaseConfig = {
    apiKey: "AIzaSyDObzMv8mlKYFQHfU6n93GGnr9cObMVsM8",
    authDomain: "ar-vet.firebaseapp.com",
    projectId: "ar-vet",
    storageBucket: "ar-vet.firebasestorage.app",
    messagingSenderId: "1023172613365",
    appId: "1:1023172613365:web:d7ec5663238803c08a61bc"
};`), 'the ar-vet config block changed');
    assert.ok(SED, 'the e2e job still neuters the apiKey with the sed this test mirrors');
    assert.match(WORKFLOW, /grep -q 'apiKey: "YOUR_API_KEY"' ar-app\/firebase-config\.js/);
    // Every double-quoted key is a line the sed rewrites; the emulator's key
    // is single-quoted on purpose and is not a project key.
    assert.equal((SRC.match(/apiKey: "[^"]*"/g) || []).length, 2,
        'two project keys (research + sandbox), both reachable by the neuter');
    assert.ok(neuter(SRC).includes('apiKey: "YOUR_API_KEY"'));
    assert.ok(!/apiKey: "AIza/.test(neuter(SRC)), 'the neutered copy carries no real key');
});

test('research hosts, unknown hosts and no location all keep ar-vet, unchanged', () => {
    for (const host of ['ar-vet.web.app', 'ar-vet.firebaseapp.com', 'ar-vet--preview-12-abc.web.app',
                        'example.org', 'ar-vet-px.web.app.example.org', 'xar-vet-px.web.app', undefined]) {
        const { window, stub } = load({ host });
        assert.equal(window.FIREBASE_CONFIG.projectId, 'ar-vet', String(host));
        assert.equal(window.FIREBASE_CONFIG.apiKey, 'AIzaSyDObzMv8mlKYFQHfU6n93GGnr9cObMVsM8', String(host));
        assert.equal(window.IS_FIREBASE_CONFIGURED, true, String(host));
        assert.equal(window.MARSVET_EMULATOR_INFO, null, String(host));
        assert.equal(stub.fb.initializeApp, stub.original, 'initializeApp is not wrapped off the emulator');
        const r = load({ host });
        assert.equal(r.html.dataset.mvProject, undefined, 'the research deployment is unmarked, as before');
        assert.ok(!r.warns.some((w) => w.startsWith('[config]')), String(host));
    }
});

test('the sandbox hosts select ar-vet-px and never fall back to ar-vet', () => {
    for (const host of ['ar-vet-px.web.app', 'ar-vet-px.firebaseapp.com', 'ar-vet-px--pilot-1a2b.web.app']) {
        const { window, stub } = load({ host });
        assert.equal(window.FIREBASE_CONFIG.projectId, 'ar-vet-px', host);
        assert.equal(window.FIREBASE_CONFIG.authDomain, 'ar-vet-px.firebaseapp.com', host);
        assert.ok(!/AIzaSyDObzMv8mlKYFQHfU6n93GGnr9cObMVsM8/.test(JSON.stringify(window.FIREBASE_CONFIG)),
            'the research key must never be paired with the sandbox host');
        // A placeholder key reads as "not set up": the page runs local-only,
        // it does not borrow the research project.
        const placeholder = window.FIREBASE_CONFIG.apiKey === 'YOUR_PX_API_KEY';
        assert.equal(window.IS_FIREBASE_CONFIGURED, !placeholder, host);
        assert.equal(stub.fb.initializeApp, stub.original);
        const r = load({ host });
        assert.equal(r.html.dataset.mvProject, 'ar-vet-px', host);
        assert.ok(r.warns.some((w) => w.startsWith('[config] projectId=ar-vet-px')), host);
    }
});

test('a loopback host without an opt-in stays on the default config and is not wrapped', () => {
    for (const host of ['127.0.0.1', 'localhost']) {
        const { window, stub } = load({ host });
        assert.equal(window.FIREBASE_CONFIG.projectId, 'ar-vet');
        assert.equal(window.MARSVET_EMULATOR_INFO, null);
        assert.equal(stub.fb.initializeApp, stub.original);
    }
});

test('opted in on loopback: demo project, configured, both services wired once', () => {
    const { window, stub, warns } = load({ host: '127.0.0.1', optIn: true });
    assert.equal(window.FIREBASE_CONFIG.projectId, 'demo-ar-vet-px');
    assert.equal(window.IS_FIREBASE_CONFIGURED, true);
    assert.notEqual(stub.fb.initializeApp, stub.original, 'initializeApp is wrapped');
    stub.fb.initializeApp(window.FIREBASE_CONFIG);
    assert.equal(stub.calls.init, 1, 'the real initializeApp still runs');
    assert.deepEqual(stub.calls.firestore, [['127.0.0.1', 8080]]);
    assert.deepEqual(JSON.parse(JSON.stringify(stub.calls.auth)),
        [['http://127.0.0.1:9099', { disableWarnings: true }]]);
    stub.fb.initializeApp(window.FIREBASE_CONFIG);
    assert.equal(stub.calls.firestore.length, 1, 'wired once per page');
    assert.equal(window.__MARSVET_EMULATOR_WIRED, true);
    assert.ok(warns.some((w) => w.startsWith('[config] projectId=demo-ar-vet-px (LOCAL emulators')),
        'says so as a warning, never an error (the smoke gate fails on console.error)');
    assert.equal(load({ host: '127.0.0.1', optIn: true }).html.dataset.mvProject, 'demo-ar-vet-px');
});

test('the wired flag is set only once both services took the emulator', () => {
    const r = load({ host: '127.0.0.1', optIn: true });
    let fail = true;
    r.stub.fb.auth = () => ({ useEmulator: () => { if (fail) throw new Error('auth already used'); } });
    r.stub.fb.initializeApp(r.window.FIREBASE_CONFIG);
    assert.notEqual(r.window.__MARSVET_EMULATOR_WIRED, true, 'a failed wiring must not read as wired');
    assert.ok(r.warns.some((w) => /\[emulator\] wiring failed/.test(w)));
    fail = false;
    r.stub.fb.initializeApp(r.window.FIREBASE_CONFIG);
    assert.equal(r.window.__MARSVET_EMULATOR_WIRED, true);
});

test('the opt-in may carry ports; anything that is not a port falls back to the default', () => {
    let r = load({ host: 'localhost', optIn: { fsPort: 8280, authPort: 9299 } });
    r.stub.fb.initializeApp(r.window.FIREBASE_CONFIG);
    assert.deepEqual(r.stub.calls.firestore, [['127.0.0.1', 8280]]);
    assert.equal(r.stub.calls.auth[0][0], 'http://127.0.0.1:9299');
    r = load({ host: '127.0.0.1', optIn: { fsPort: 'abc', authPort: 70000 } });
    assert.equal(r.window.MARSVET_EMULATOR_INFO.fsPort, 8080);
    assert.equal(r.window.MARSVET_EMULATOR_INFO.authUrl, 'http://127.0.0.1:9099');
});

test('sessionStorage px-emulator opts in with "1" or a JSON port map, and nothing else', () => {
    let r = load({ host: '127.0.0.1', session: { 'px-emulator': '1' } });
    assert.equal(r.window.FIREBASE_CONFIG.projectId, 'demo-ar-vet-px');
    r = load({ host: '127.0.0.1', session: { 'px-emulator': '{"fsPort":8280,"authPort":9299}' } });
    assert.equal(r.window.MARSVET_EMULATOR_INFO.fsPort, 8280);
    assert.equal(r.window.MARSVET_EMULATOR_INFO.authUrl, 'http://127.0.0.1:9299');
    for (const v of ['yes', 'true', '0', '{not json']) {
        r = load({ host: '127.0.0.1', session: { 'px-emulator': v } });
        assert.equal(r.window.FIREBASE_CONFIG.projectId, 'ar-vet', v);
    }
});

test('an opt-in on any non-loopback host is ignored, including the research and sandbox hosts', () => {
    for (const host of ['ar-vet.web.app', 'ar-vet-px.web.app', '192.168.1.20', 'localhost.example.org']) {
        const r = load({ host, optIn: { fsPort: 8280 }, session: { 'px-emulator': '1' } });
        assert.equal(r.window.MARSVET_EMULATOR_INFO, null, host);
        assert.notEqual(r.window.FIREBASE_CONFIG.projectId, 'demo-ar-vet-px', host);
        assert.equal(r.stub.fb.initializeApp, r.stub.original, host);
    }
});

test('demo mode wins over the emulator opt-in (its stub replaces the SDK)', () => {
    const r = load({ host: '127.0.0.1', optIn: true, session: { 'marsvet-demo-mode': '1' } });
    assert.equal(r.window.MARSVET_EMULATOR_INFO, null);
});

test('the neutered copy CI serves: research and sandbox unconfigured, emulator still reachable', () => {
    const src = neuter(SRC);
    for (const host of ['127.0.0.1', 'ar-vet.web.app', 'ar-vet-px.web.app']) {
        assert.equal(load({ host, src }).window.IS_FIREBASE_CONFIGURED, false, host);
    }
    const r = load({ host: '127.0.0.1', src, optIn: true });
    assert.equal(r.window.IS_FIREBASE_CONFIGURED, true);
    assert.equal(r.window.FIREBASE_CONFIG.projectId, 'demo-ar-vet-px');
});

test('no SDK on the page: nothing to wrap, and the config is still exported', () => {
    const r = load({ host: '127.0.0.1', optIn: true, withFirebase: false });
    assert.equal(r.window.FIREBASE_CONFIG.projectId, 'demo-ar-vet-px');
});
