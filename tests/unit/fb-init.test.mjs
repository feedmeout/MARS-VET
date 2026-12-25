/**
 * MV.fb.ensure, the one place a page starts Firebase (ar-app/js/fb/fb-init.js).
 *
 * Eighteen copies of "initialise the app if there is none, start App Check,
 * take the Firestore" sat in sixteen files, each with its own rules: some
 * skipped App Check, two asked Firestore for its offline cache before their
 * first read, the teacher sign-in kept the session across browser restarts,
 * and they did different things when Firebase could not be started. Each rule
 * is now an option of MV.fb.ensure. These cases pin:
 *
 *   1. each option, against a stub SDK that records every call in order:
 *      making the app once and reusing it, App Check (on, off, only for the
 *      call that made the app), the offline cache (asked for at once, before
 *      the function returns, and its promise handed back as the SDK gave it,
 *      a synchronous throw as a rejection), the kept sign-in, the services
 *      made only when the caller reads them, and the three answers to "cannot
 *      start" (null, throw, carry on without an app);
 *   2. that it works on every window.firebase the pages meet: the e2e fake,
 *      the demo-mode stand-in, and the emulator wiring firebase-config.js puts
 *      around initializeApp, which it goes through;
 *   3. that every page loading firebase-config.js loads fb-init.js right after
 *      it (and after mv-core.js), that the service worker caches it, and that
 *      no other file calls firebase.initializeApp or enablePersistence or
 *      MARSVET_initAppCheck any more.
 *
 * Fails against the tree before fb-init.js existed: every case does, the file
 * being absent.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import vm from 'node:vm';
import { REPO, loadUmd, MV_CORE } from './source.mjs';

const FB_INIT = 'ar-app/js/fb/fb-init.js';

/**
 * A compat-SDK stand-in that writes every call into `log`, in order. `apps`
 * seeds firebase.apps; `no` lists surfaces to leave out (firestore, auth,
 * enablePersistence); `persist` is what enablePersistence does.
 */
function stubSdk({ apps = [], no = [], persist } = {}) {
    const log = [];
    const persistence = persist || (() => Promise.resolve());
    const db = { name: 'db' };
    if (!no.includes('enablePersistence')) {
        db.enablePersistence = (o) => { log.push(['enablePersistence', o]); return persistence(); };
    }
    const auth = {
        name: 'auth',
        setPersistence: (p) => { log.push(['setPersistence', p]); return new Promise(() => {}); },
    };
    const fb = {
        apps: [...apps],
        initializeApp(cfg) {
            log.push(['initializeApp', cfg]);
            const app = { name: '[DEFAULT]', options: cfg };
            fb.apps.push(app);
            return app;
        },
    };
    if (!no.includes('firestore')) fb.firestore = () => { log.push(['firestore']); return db; };
    if (!no.includes('auth')) {
        fb.auth = () => { log.push(['auth']); return auth; };
        fb.auth.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };
    }
    return { fb, log, db, auth };
}

const CONFIG = { projectId: 'demo-unit' };

/** mv-core.js and fb-init.js in a fresh context, as a page loads them, with the globals given. */
function page(globals = {}) {
    const log = globals.__log || [];
    const ctx = loadUmd([MV_CORE, FB_INIT], {
        IS_FIREBASE_CONFIGURED: true,
        FIREBASE_CONFIG: CONFIG,
        MARSVET_initAppCheck: () => { log.push(['appCheck']); },
        ...globals,
    });
    return ctx;
}

/** A page with a stub SDK whose calls, and App Check's, go into one log. */
function withSdk(sdkOpts = {}, globals = {}) {
    const sdk = stubSdk(sdkOpts);
    const ctx = page({ firebase: sdk.fb, __log: sdk.log, ...globals });
    return { ...sdk, ctx, ensure: ctx.MV.fb.ensure };
}

const names = (log) => log.map((e) => e[0]);

// ── 1. The options ──────────────────────────────────────────────────────────

test('MV.fb is put on the MV that mv-core.js made, beside its four parts', () => {
    const ctx = page();
    assert.deepEqual(Object.keys(ctx.MV).sort(), ['csv', 'fb', 'html', 'i18n', 'json']);
    assert.deepEqual(Object.keys(ctx.MV.fb), ['ensure']);
    assert.equal(typeof ctx.MV.fb.ensure, 'function');
});

test('fb-init.js reads nothing at load: no SDK, no config, no App Check is touched', () => {
    const touched = [];
    const ctx = { console };
    ctx.window = ctx;
    for (const k of ['firebase', 'IS_FIREBASE_CONFIGURED', 'FIREBASE_CONFIG', 'MARSVET_initAppCheck']) {
        Object.defineProperty(ctx, k, { get() { touched.push(k); return undefined; } });
    }
    vm.createContext(ctx);
    for (const f of [MV_CORE, FB_INIT]) vm.runInContext(readFileSync(resolve(REPO, f), 'utf8'), ctx, { filename: f });
    assert.deepEqual(touched, []);
    assert.equal(typeof ctx.MV.fb.ensure, 'function');
});

test('no app yet: initializeApp(FIREBASE_CONFIG) once, then App Check, and nothing else', () => {
    const { ensure, log, fb } = withSdk();
    const h = ensure({ appCheck: true, onMissingConfig: 'throw' });
    assert.deepEqual(names(log), ['initializeApp', 'appCheck']);
    assert.equal(log[0][1], CONFIG, 'the config firebase-config.js published, by reference');
    assert.equal(h.app, fb.apps[0]);
    assert.equal(h.created, true);
    assert.equal(h.persistence, null);
});

test('an app already there is used as it is: no second initializeApp (idempotent)', () => {
    const { ensure, log, fb } = withSdk();
    const first = ensure({ appCheck: false });
    const second = ensure({ appCheck: false });
    assert.equal(names(log).filter((n) => n === 'initializeApp').length, 1);
    assert.equal(second.app, first.app);
    assert.equal(second.created, false);
    assert.equal(fb.apps.length, 1);
    // An app some other code made (firebase.apps not empty) is used the same way.
    const other = withSdk({ apps: [{ name: '[DEFAULT]' }] });
    const h = other.ensure({ appCheck: false });
    assert.deepEqual(names(other.log), []);
    assert.equal(h.app, other.fb.apps[0]);
    assert.equal(h.created, false);
});

test('appCheck: true starts it on every call, after the app; false never; the default is true', () => {
    const on = withSdk();
    on.ensure({ appCheck: true });
    on.ensure({ appCheck: true });
    assert.deepEqual(names(on.log), ['initializeApp', 'appCheck', 'appCheck'],
        'MARSVET_initAppCheck is idempotent itself; ensure calls it as each copy did');
    const off = withSdk();
    off.ensure({ appCheck: false });
    off.ensure({ appCheck: false });
    assert.deepEqual(names(off.log), ['initializeApp']);
    const dflt = withSdk();
    dflt.ensure();
    assert.deepEqual(names(dflt.log), ['initializeApp', 'appCheck']);
});

test("appCheck: 'ifCreated' starts it only on the call that made the app", () => {
    const { ensure, log } = withSdk();
    ensure({ appCheck: 'ifCreated' });
    ensure({ appCheck: 'ifCreated' });
    assert.deepEqual(names(log), ['initializeApp', 'appCheck']);
    const there = withSdk({ apps: [{}] });
    there.ensure({ appCheck: 'ifCreated' });
    assert.deepEqual(names(there.log), []);
});

test('a page without MARSVET_initAppCheck (the e2e fake replaces firebase-config.js) skips App Check', () => {
    const sdk = stubSdk();
    const ctx = page({ firebase: sdk.fb, MARSVET_initAppCheck: undefined });
    assert.doesNotThrow(() => ctx.MV.fb.ensure({ appCheck: true }));
    assert.deepEqual(names(sdk.log), ['initializeApp']);
});

test('db and auth are made when the caller reads them, not before, and each read asks the SDK', () => {
    const { ensure, log, db, auth } = withSdk();
    const h = ensure({ appCheck: false });
    assert.deepEqual(names(log), ['initializeApp'], 'neither service is made by ensure itself');
    assert.equal(h.auth, auth);
    assert.deepEqual(names(log), ['initializeApp', 'auth']);
    assert.equal(h.db, db);
    assert.deepEqual(names(log), ['initializeApp', 'auth', 'firestore']);
});

test('a service the page did not load throws where the caller reads it, as the direct call did', () => {
    const { ensure } = withSdk({ no: ['auth', 'firestore'] });
    const h = ensure({ appCheck: false });
    assert.throws(() => h.auth, { name: 'TypeError' });
    assert.throws(() => h.db, { name: 'TypeError' });
});

test("persistence: 'multiTab' asks at once, after the app and App Check, with synchronizeTabs", () => {
    let settle;
    const pending = new Promise((r) => { settle = r; });
    const { ensure, log } = withSdk({ persist: () => pending });
    const h = ensure({ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' });
    assert.deepEqual(names(log), ['initializeApp', 'appCheck', 'firestore', 'enablePersistence'],
        'enablePersistence is called before ensure returns, so before any read the caller makes');
    assert.deepEqual(JSON.parse(JSON.stringify(log[3][1])), { synchronizeTabs: true });
    assert.equal(h.persistence, pending, 'the promise the SDK returned, not a wrapper (no extra ticks)');
    settle();
});

test("persistence: a synchronous throw (Firestore already started) comes back as a rejection", async () => {
    const err = Object.assign(new Error('Firestore has already been started'), { code: 'failed-precondition' });
    const { ensure } = withSdk({ persist: () => { throw err; } });
    let h;
    assert.doesNotThrow(() => { h = ensure({ persistence: 'multiTab', appCheck: false }); });
    await assert.rejects(h.persistence, (e) => e === err);
});

test('persistence: a rejection from the SDK is handed back unchanged', async () => {
    const err = Object.assign(new Error('another tab'), { code: 'failed-precondition' });
    const { ensure } = withSdk({ persist: () => Promise.reject(err) });
    const h = ensure({ persistence: 'multiTab', appCheck: false });
    await assert.rejects(h.persistence, (e) => e === err);
});

test('persistence: a Firestore with no enablePersistence (a modular build) gives null', () => {
    const { ensure, log } = withSdk({ no: ['enablePersistence'] });
    const h = ensure({ persistence: 'multiTab', appCheck: false });
    assert.equal(h.persistence, null);
    assert.deepEqual(names(log), ['initializeApp', 'firestore']);
});

test('persistence: with the storage full or refused the cache is not asked for, and Firestore goes on without it', async () => {
    // Firestore keeps its state between tabs in localStorage. With no room
    // there its first write failed inside the SDK, and from then on the page
    // read nothing from the server and sent nothing.
    const full = { setItem() { throw new Error('QuotaExceededError'); }, removeItem() {} };
    // A window of its own: vm keeps back what a getter of its global throws.
    const refusing = { IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: CONFIG, get localStorage() { throw new Error('SecurityError'); } };
    for (const [name, globals] of [['full', { localStorage: full }], ['refused', { window: refusing }]]) {
        const sdk = stubSdk();
        const { log, db } = sdk;
        const { ensure } = page({ firebase: sdk.fb, __log: log, ...globals }).window.MV.fb;
        const h = ensure({ persistence: 'multiTab', appCheck: false });
        assert.ok(!names(log).includes('enablePersistence'), name);
        await assert.rejects(h.persistence, /No room/, name);
        assert.equal(h.db, db, name + ': the Firestore still comes back');
    }
});

test('persistence: with room in the storage the cache is asked for, and nothing is left there', () => {
    const kept = new Map(); let most = 0;
    const { ensure, log } = withSdk({}, { localStorage: {
        setItem: (k, v) => { kept.set(k, v); most = Math.max(most, v.length); }, removeItem: (k) => kept.delete(k),
    } });
    ensure({ persistence: 'multiTab', appCheck: false });
    assert.ok(names(log).includes('enablePersistence'));
    assert.equal(most, 50000, 'room for more than the one key');
    assert.equal(kept.size, 0);
});

test("persistence: 'none' (the default) never makes the Firestore or asks for the cache", () => {
    const { ensure, log } = withSdk();
    ensure({ persistence: 'none', appCheck: false });
    ensure({ appCheck: false });
    assert.deepEqual(names(log), ['initializeApp']);
});

test("authPersistence: 'local' sets LOCAL at once, without waiting for it", () => {
    const { ensure, log } = withSdk();
    // setPersistence's promise never settles here: ensure must not wait on it.
    const h = ensure({ appCheck: true, authPersistence: 'local' });
    assert.deepEqual(names(log), ['initializeApp', 'appCheck', 'auth', 'setPersistence']);
    assert.equal(log[3][1], 'local', 'firebase.auth.Auth.Persistence.LOCAL');
    assert.ok(h);
});

test('authPersistence: a throw from setPersistence is ignored, one from auth() is not', () => {
    const sdk = stubSdk();
    sdk.auth.setPersistence = () => { throw new Error('no storage'); };
    const ctx = page({ firebase: sdk.fb });
    assert.doesNotThrow(() => ctx.MV.fb.ensure({ appCheck: false, authPersistence: 'local' }));
    const none = withSdk({ no: ['auth'] });
    assert.throws(() => none.ensure({ appCheck: false, authPersistence: 'local' }), { name: 'TypeError' });
});

test('every option can be asked for at once, and runs in the documented order', () => {
    const { ensure, log } = withSdk();
    ensure({ appCheck: true, persistence: 'multiTab', authPersistence: 'local', onMissingConfig: 'throw' });
    assert.deepEqual(names(log),
        ['initializeApp', 'appCheck', 'firestore', 'enablePersistence', 'auth', 'setPersistence']);
});

test("no SDK on the page: null, a ReferenceError like the direct read's, or a handle that throws on use", () => {
    const ctx = page({ firebase: undefined });
    assert.equal(ctx.MV.fb.ensure({ onMissingConfig: 'null' }), null);
    assert.equal(ctx.MV.fb.ensure(), null, "'null' is the default");
    assert.throws(() => ctx.MV.fb.ensure({ onMissingConfig: 'throw' }),
        { name: 'ReferenceError', message: 'firebase is not defined' });
    const h = ctx.MV.fb.ensure({ onMissingConfig: 'open' });
    assert.equal(h.app, null);
    assert.equal(h.created, false);
    assert.throws(() => h.auth, /firebase is not defined/);
    assert.throws(() => h.db, /firebase is not defined/);
});

test('not configured and no app: nothing is started, and the caller gets its answer', () => {
    for (const globals of [{ IS_FIREBASE_CONFIGURED: false }, { FIREBASE_CONFIG: undefined },
                           { IS_FIREBASE_CONFIGURED: undefined }]) {
        const n = withSdk({}, globals);
        assert.equal(n.ensure({ onMissingConfig: 'null' }), null);
        assert.throws(() => n.ensure({ onMissingConfig: 'throw' }), /not configured/);
        const h = n.ensure({ onMissingConfig: 'open', appCheck: true, persistence: 'multiTab', authPersistence: 'local' });
        assert.equal(h.app, null);
        assert.equal(h.persistence, null);
        assert.deepEqual(names(n.log), [], 'no initializeApp, no App Check, no service');
        // Carrying on, the caller's first use reaches the SDK (the real one
        // throws "No Firebase App" there, inside the caller's try).
        assert.equal(h.auth, n.auth);
    }
});

test('the config is checked only when an app has to be made, as the copies that checked it did', () => {
    const { ensure, log, fb } = withSdk({ apps: [{ name: '[DEFAULT]' }] }, { IS_FIREBASE_CONFIGURED: false });
    const h = ensure({ appCheck: true, onMissingConfig: 'null' });
    assert.equal(h.app, fb.apps[0]);
    assert.deepEqual(names(log), ['appCheck']);
});

test('an error from initializeApp itself reaches the caller in every mode', () => {
    for (const mode of ['null', 'throw', 'open']) {
        const sdk = stubSdk();
        sdk.fb.initializeApp = () => { throw new Error('bad options'); };
        const ctx = page({ firebase: sdk.fb });
        assert.throws(() => ctx.MV.fb.ensure({ onMissingConfig: mode }), /bad options/, mode);
    }
});

test('an option it does not know is refused, so a typo cannot quietly drop a behaviour', () => {
    const { ensure } = withSdk();
    assert.throws(() => ensure({ persistence: 'multitab' }), { name: 'TypeError' });
    assert.throws(() => ensure({ appCheck: 'yes' }), { name: 'TypeError' });
    assert.throws(() => ensure({ authPersistence: 'LOCAL' }), { name: 'TypeError' });
    assert.throws(() => ensure({ onMissingConfig: 'fail' }), { name: 'TypeError' });
});

// ── 2. Every window.firebase the pages meet ─────────────────────────────────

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

/** Run a stand-in's source, then mv-core.js and fb-init.js, in one context. */
function onStandIn(src, filename) {
    const ctx = { console, localStorage: makeStorage(), sessionStorage: makeStorage(), setTimeout, clearTimeout };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename });
    for (const f of [MV_CORE, FB_INIT]) vm.runInContext(readFileSync(resolve(REPO, f), 'utf8'), ctx, { filename: f });
    return ctx;
}

async function exerciseEveryOption(ctx, label) {
    const h = ctx.MV.fb.ensure({ appCheck: true, persistence: 'multiTab', authPersistence: 'local', onMissingConfig: 'throw' });
    assert.ok(h && h.app, label + ': an app');
    assert.equal(h.created, true, label);
    assert.equal(ctx.firebase.apps.length, 1, label);
    assert.ok(h.persistence && typeof h.persistence.then === 'function', label + ': its enablePersistence answers');
    await h.persistence;
    assert.equal(typeof h.db.collection, 'function', label + ': its Firestore');
    assert.equal(typeof h.auth.onAuthStateChanged, 'function', label + ': its Auth');
    const again = ctx.MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
    assert.equal(again.app, h.app, label + ': the same app');
    assert.equal(ctx.firebase.apps.length, 1, label);
}

test('the e2e fake (served in place of firebase-config.js) has everything ensure calls', async () => {
    const src = readFileSync(resolve(REPO, 'tests/e2e/fixtures/fake-firebase.js'), 'utf8');
    const ctx = onStandIn(src, 'fake-firebase.js');
    assert.equal(ctx.MARSVET_initAppCheck, undefined, 'the fake defines no App Check: ensure must skip it');
    await exerciseEveryOption(ctx, 'fake');
});

test("the demo-mode stand-in has everything ensure calls", async () => {
    const full = readFileSync(resolve(REPO, 'ar-app/js/demo-mode.js'), 'utf8');
    // The stand-in is the first of the file's two parts; the second is the
    // demo's bootstrap (gates, the DEMO bar), which needs a whole page.
    const cut = full.indexOf('/**\n * ---- Demonstration-mode bootstrap');
    assert.ok(cut > 0, 'the bootstrap marker moved');
    const ctx = onStandIn(full.slice(0, cut), 'demo-mode.js');
    await exerciseEveryOption(ctx, 'demo');
});

test('with the emulators on, ensure goes through the wiring firebase-config.js wraps around initializeApp', () => {
    const sdk = stubSdk();
    const wired = [];
    sdk.db.useEmulator = (...a) => wired.push(['firestore', ...a]);
    sdk.auth.useEmulator = (...a) => wired.push(['auth', a[0]]);
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        localStorage: makeStorage(),
        sessionStorage: makeStorage(),
        location: { hostname: '127.0.0.1', href: 'http://127.0.0.1:5058/hub.html' },
        document: { write() {}, addEventListener() {}, documentElement: { dataset: {} } },
        firebase: sdk.fb,
        MARSVET_USE_EMULATOR: true,
    };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of [MV_CORE, 'ar-app/firebase-config.js', FB_INIT]) {
        vm.runInContext(readFileSync(resolve(REPO, f), 'utf8'), ctx, { filename: f });
    }
    const h = ctx.MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
    assert.equal(h.created, true);
    assert.equal(sdk.log[0][1].projectId, 'demo-ar-vet-px', 'the emulator config firebase-config.js chose');
    assert.deepEqual(wired, [['firestore', '127.0.0.1', 8080], ['auth', 'http://127.0.0.1:9099']]);
    assert.equal(ctx.__MARSVET_EMULATOR_WIRED, true);
});

// ── 3. Where it is loaded, and that it is the only place ───────────────────

const APP = resolve(REPO, 'ar-app');

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) { if (name !== 'vendor' && name !== 'node_modules') walk(full, out); continue; }
        out.push(full);
    }
    return out;
}
const rel = (full) => relative(APP, full).replace(/\\/g, '/');
const PAGES = walk(APP).filter((f) => f.endsWith('.html'));
const SCRIPTS = walk(APP).filter((f) => f.endsWith('.js'));

/** The same-origin script srcs of a page, resolved against ar-app/, in order. */
function scriptsOf(page) {
    const html = readFileSync(page, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const base = relative(APP, resolve(page, '..')).replace(/\\/g, '/');
    return [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)]
        .map((m) => m[1])
        .filter((s) => !/^https?:/.test(s))
        .map((s) => (s.startsWith('/') ? s.slice(1) : join(base, s).replace(/\\/g, '/')));
}

test('every page that loads firebase-config.js loads js/fb/fb-init.js right after it, after mv-core.js', () => {
    const firebasePages = PAGES.filter((p) => scriptsOf(p).includes('firebase-config.js'));
    assert.ok(firebasePages.length >= 10, `only ${firebasePages.length} pages load firebase-config.js`);
    for (const p of firebasePages) {
        const s = scriptsOf(p);
        const at = s.indexOf('firebase-config.js');
        assert.equal(s[at + 1], 'js/fb/fb-init.js', rel(p) + ': fb-init.js right after firebase-config.js');
        assert.ok(s.indexOf('js/shared/mv-core.js') !== -1 && s.indexOf('js/shared/mv-core.js') < at,
            rel(p) + ': mv-core.js before it');
    }
    // And no page loads it without firebase-config.js.
    for (const p of PAGES) {
        const s = scriptsOf(p);
        if (s.includes('js/fb/fb-init.js')) assert.ok(s.includes('firebase-config.js'), rel(p));
    }
});

test('the service worker precaches fb-init.js with firebase-config.js', () => {
    const sw = readFileSync(resolve(APP, 'sw.js'), 'utf8');
    const list = sw.slice(sw.indexOf('const CACHE_FILES = ['), sw.indexOf('];', sw.indexOf('const CACHE_FILES = [')));
    assert.match(list, /'\/firebase-config\.js',/);
    assert.match(list, /'\/js\/fb\/fb-init\.js',/);
});

test('every file that calls MV.fb.ensure runs only on pages that load fb-init.js before it', () => {
    const callers = SCRIPTS.filter((f) => f !== resolve(REPO, FB_INIT) && /MV\.fb\.ensure\(/.test(readFileSync(f, 'utf8')));
    assert.ok(callers.length >= 15, `only ${callers.length} callers`);
    for (const f of callers) {
        const r = rel(f);
        const pages = PAGES.filter((p) => scriptsOf(p).includes(r));
        assert.ok(pages.length > 0, r + ' is loaded by some page');
        for (const p of pages) {
            const s = scriptsOf(p);
            assert.ok(s.indexOf('js/fb/fb-init.js') !== -1 && s.indexOf('js/fb/fb-init.js') < s.indexOf(r),
                `${rel(p)} loads fb-init.js before ${r}`);
        }
    }
});

/** The app's code with its comments taken out, so a sentence about a call is not a call. */
function code(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
}

test('no file but fb-init.js starts Firebase: initializeApp, enablePersistence, setPersistence, App Check', () => {
    // firebase-config.js defines MARSVET_initAppCheck (and wraps
    // initializeApp for the emulators without calling it); the demo stand-in
    // defines its own initializeApp and enablePersistence as properties.
    // Neither starts a page.
    const allowed = {
        'firebase-config.js': ['MARSVET_initAppCheck'],
        'js/fb/fb-init.js': ['initializeApp', 'enablePersistence', 'setPersistence', 'MARSVET_initAppCheck'],
    };
    const found = [];
    for (const f of SCRIPTS) {
        const r = rel(f);
        const c = code(readFileSync(f, 'utf8'));
        for (const [what, re] of [
            ['initializeApp', /\b(?:firebase|fb)\.initializeApp\(/],
            ['enablePersistence', /\.enablePersistence\(/],
            ['setPersistence', /\.setPersistence\(/],
            ['MARSVET_initAppCheck', /MARSVET_initAppCheck\(\)/],
        ]) {
            if (re.test(c) && !(allowed[r] || []).includes(what)) found.push(`${r}: ${what}`);
        }
    }
    assert.deepEqual(found, []);
});
