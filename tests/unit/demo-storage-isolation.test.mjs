/**
 * A demonstration tab keeps to its own localStorage (ar-app/js/demo-storage.js).
 *
 * The demo must not share a key with a real session in the same browser. A teacher
 * showing the demo in a tab beside their own hub would otherwise have both tabs on
 * one class cache and one running-session record, and the hub adopts the record
 * another tab of the browser writes ('storage' events on 'marsvet-active-session'),
 * so the real tab could pick up the demo's session, and the demo would show the real
 * tab's classes.
 *
 * The file runs here against a Storage with the browser's own shape (methods on the
 * prototype, a `length`), on a window that is an EventTarget, so the replaced
 * property, the key prefix and the relayed 'storage' events are all the real code's.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app/js/demo-storage.js'), 'utf8');
const PREFIX = 'demo-open:';
// The open demo's seed version (demo-storage.js, DEMO_SEED_VERSION).
const SEED_VERSION = (SRC.match(/var DEMO_SEED_VERSION = '([^']+)';/) || [])[1];

class FakeStorage {
    constructor(cells) { Object.defineProperty(this, 'cells', { value: cells }); }
    get length() { return this.cells.size; }
    key(i) { return [...this.cells.keys()][i] ?? null; }
    getItem(k) { return this.cells.has(String(k)) ? this.cells.get(String(k)) : null; }
    setItem(k, v) { this.cells.set(String(k), String(v)); }
    removeItem(k) { this.cells.delete(String(k)); }
    clear() { this.cells.clear(); }
}

class StorageEvent extends Event {
    constructor(type, init = {}) {
        super(type);
        this.key = init.key === undefined ? null : init.key;
        this.oldValue = init.oldValue ?? null;
        this.newValue = init.newValue ?? null;
        this.url = init.url ?? '';
        this.storageArea = init.storageArea ?? null;
    }
}

/** A tab: a window over the origin's one real store. `lock` makes the property unreplaceable. */
function tab(cells, { lock = false, walkthrough = false } = {}) {
    const real = new FakeStorage(cells);
    const win = new EventTarget();
    Object.defineProperty(win, 'localStorage', { configurable: !lock, enumerable: true, get: () => real });
    win.sessionStorage = { getItem: (k) => (walkthrough && k === 'marsvet-demo-walkthrough' ? 'teacher-evaluation' : null) };
    const ctx = { window: win, Proxy, StorageEvent, Object, String, console };
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return { win, real, ls: win.localStorage, api: win.MARSVET_DEMO_STORAGE };
}

/** What another tab's write raises in the current tab. */
function storageEvent(t, key, newValue) {
    t.win.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: t.real }));
}

test('the demo reads and writes only its own keys', () => {
    const cells = new Map([['marsvet-classes', '[{"name":"Real class"}]'], ['marsvet-active-session', '{"state":"active"}']]);
    const t = tab(cells);
    assert.equal(t.api.isolated, true);
    assert.notEqual(t.ls, t.real, 'the tab sees a view, not the shared store');
    assert.equal(t.ls.getItem('marsvet-classes'), null, 'a real key is invisible to the demo');
    t.ls.setItem('marsvet-classes', '[{"name":"Demo class (Tourism)"}]');
    t.ls.setItem('__fakefs', '{}');
    assert.equal(cells.get('marsvet-classes'), '[{"name":"Real class"}]', 'the real class cache is untouched');
    assert.equal(cells.get(PREFIX + 'marsvet-classes'), '[{"name":"Demo class (Tourism)"}]');
    assert.equal(t.ls.getItem('marsvet-classes'), '[{"name":"Demo class (Tourism)"}]');
    t.ls.removeItem('marsvet-active-session');
    assert.equal(cells.get('marsvet-active-session'), '{"state":"active"}', 'a demo removal cannot reach a real key');
});

test('it walks like Storage: length, key(i), Object.keys and property access see the demo’s keys only', () => {
    // The namespace already carries the current seed version (a later page of
    // the same demo), so the version check keeps its keys.
    const cells = new Map([['real-a', '1'], [PREFIX + 'x', '2'], ['real-b', '3'], [PREFIX + 'y', '4'],
        [PREFIX + 'demo-seed-version', SEED_VERSION]]);
    const t = tab(cells);
    assert.equal(t.ls.length, 3);
    assert.deepEqual([t.ls.key(0), t.ls.key(1), t.ls.key(2), t.ls.key(3)], ['x', 'y', 'demo-seed-version', null]);
    assert.deepEqual(Object.keys(t.ls), ['x', 'y', 'demo-seed-version']);
    assert.equal(t.ls.x, '2');
    assert.equal(t.ls['real-a'], undefined);
    assert.equal('y' in t.ls, true);
    assert.equal(Object.prototype.hasOwnProperty.call(t.ls, 'real-b'), false);
    t.ls.z = '5';
    assert.equal(cells.get(PREFIX + 'z'), '5');
    delete t.ls.z;
    assert.equal(cells.has(PREFIX + 'z'), false);
});

test('clear() and wipe() empty the demo’s namespace and nothing else', () => {
    const cells = new Map([['marsvet-owner-uid', 'real'], [PREFIX + '__fakefs', '{}'], [PREFIX + 'marsvet-team', '{}']]);
    const t = tab(cells);
    t.ls.clear();
    assert.deepEqual([...cells.keys()], ['marsvet-owner-uid']);
    cells.set(PREFIX + 'again', '1');
    t.api.wipe();
    assert.deepEqual([...cells.keys()], ['marsvet-owner-uid']);
});

test('another demo tab’s write reaches the app with the prefix taken off', () => {
    const t = tab(new Map());
    const seen = [];
    t.win.addEventListener('storage', (e) => seen.push([e.key, e.newValue]));
    storageEvent(t, PREFIX + 'marsvet-active-session', '{"state":"active"}');
    assert.deepEqual(seen, [['marsvet-active-session', '{"state":"active"}']]);
});

test('a real tab’s write never reaches the demo’s listeners', () => {
    // The other half: the demo hub must not adopt the real tab's
    // running-session record through the same storage event.
    const t = tab(new Map());
    const seen = [];
    t.win.addEventListener('storage', (e) => seen.push(e.key));
    storageEvent(t, 'marsvet-active-session', '{"state":"active","sessionId":"real"}');
    storageEvent(t, 'marsvet-classes', '[]');
    assert.deepEqual(seen, []);
});

test('a browser that will not replace the property keeps the shared store, and says so', () => {
    const cells = new Map();
    const t = tab(cells, { lock: true });
    assert.equal(t.api.isolated, false, 'the exit link then falls back to the residue sweep');
    t.ls.setItem('k', 'v');
    assert.equal(cells.get('k'), 'v');
});

test('firebase-config.js loads it before the demo stand-in, and the service worker keeps both', () => {
    const cfg = readSource(resolve(repo, 'ar-app/firebase-config.js'), 'utf8');
    const storageAt = cfg.indexOf("document.write('<script src=\"/js/demo-storage.js\"");
    const demoAt = cfg.indexOf("document.write('<script src=\"/js/demo-mode.js\"");
    assert.ok(storageAt !== -1 && demoAt !== -1 && storageAt < demoAt, 'demo-storage.js must be written first');
    const sw = readSource(resolve(repo, 'ar-app/sw.js'), 'utf8');
    for (const f of ['/js/demo-storage.js', '/js/demo-walkthrough.js', '/js/demo-mode.js']) {
        assert.ok(sw.includes(`'${f}'`), `${f} must be cached`);
    }
});

test('the walkthrough keeps a namespace of its own, apart from the open demo\u2019s', () => {
    const cells = new Map();
    const open = tab(cells);
    const walk = tab(cells, { walkthrough: true });
    assert.equal(open.api.prefix, 'demo-open:');
    assert.equal(walk.api.prefix, 'demo-walk:');
    open.ls.setItem('__fakefs', '{"open":1}');
    walk.ls.setItem('__fakefs', '{"walk":1}');
    assert.equal(open.ls.getItem('__fakefs'), '{"open":1}');
    assert.equal(walk.ls.getItem('__fakefs'), '{"walk":1}');
    // Starting one wipes its own namespace only.
    walk.api.wipe();
    assert.equal(open.ls.getItem('__fakefs'), '{"open":1}');
    assert.equal(walk.ls.getItem('__fakefs'), null);
});

test('a real tab\u2019s clean-ups leave a running demo alone', () => {
    // A student signing out (MARSVET_clearStudentState in firebase-config.js)
    // sweeps every app prefix; a demo namespace under one of them was swept
    // with it, mid-walkthrough.
    const store = new Map([
        ['marsvet-team', '{"id":"T001"}'], ['la_sessions', '[]'], ['mvet:tapped:x', '1'],
        ['demo-walk:__fakefs', '{"walk":1}'], ['demo-walk:marsvet-walkthrough', '{}'], ['demo-open:__fakefs', '{"open":1}'],
    ]);
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            get length() { return store.size; },
            key: (i) => [...store.keys()][i] ?? null,
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: (k) => { store.delete(k); },
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        document: { write() {}, addEventListener() {} },
        JSON, Object, Array, String, Number, Set, Map, Math, Date,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(readSource(resolve(repo, 'ar-app/firebase-config.js'), 'utf8'), ctx);
    ctx.window.MARSVET_clearStudentState();
    assert.equal(store.has('marsvet-team'), false, 'the sweep still runs');
    for (const k of ['demo-walk:__fakefs', 'demo-walk:marsvet-walkthrough', 'demo-open:__fakefs']) {
        assert.equal(store.has(k), true, `${k} was swept`);
    }
    // The other two clean-ups match app prefixes with the patterns read below.
    const app = readSource(resolve(repo, 'ar-app/app.js'), 'utf8');
    const withdraw = app.match(/if \((\/\^marsvet[^\n]*?\/i)\.test\(k\)\)/);
    assert.ok(withdraw, 'the consent-withdrawal sweep moved');
    const re = new Function('return ' + withdraw[1])();
    assert.equal(re.test('demo-walk:__fakefs') || re.test('demo-open:__fakefs'), false);
    const hub = readSource(resolve(repo, 'ar-app/hub.html'), 'utf8');
    const reset = hub.slice(hub.indexOf('const SHOULD_REMOVE = (key) => {'), hub.indexOf('const toRemove = [];', hub.indexOf('const SHOULD_REMOVE = (key) => {')));
    for (const p of [...reset.matchAll(/startsWith\('([^']+)'\)/g)].map((m) => m[1])) {
        assert.ok(!'demo-walk:'.startsWith(p) && !'demo-open:'.startsWith(p), `the sandbox reset sweeps ${p}`);
    }
});

test('the first script on every page installs the demo\u2019s storage before the page reads a key', () => {
    // index.html reads the consent record and writes the font scale in its
    // head, before firebase-config.js. Read from the shared store, a real
    // consent decision hid the demo's consent screen and left a blank page.
    const app = resolve(repo, 'ar-app');
    const pages = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'vendor' || name === 'node_modules') continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) walk(full);
            else if (name.endsWith('.html')) pages.push(full);
        }
    };
    walk(app);
    let checked = 0;
    for (const page of pages) {
        const html = readSource(page, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        if (!html.includes('firebase-config.js')) continue;
        checked++;
        const first = html.match(/<script\b[^>]*>/);
        assert.ok(first && /src="(\.\.\/)?js\/boot-watchdog\.js"/.test(first[0]),
            `${page.slice(app.length)}: the first script must be js/boot-watchdog.js, found ${first && first[0]}`);
    }
    assert.ok(checked >= 8, `only ${checked} pages load firebase-config.js`);

    const watchdog = readSource(resolve(repo, 'ar-app/js/boot-watchdog.js'), 'utf8');
    const run = (flag) => {
        const written = [];
        const ctx = {
            window: {}, document: { write: (h) => written.push(h), readyState: 'loading', addEventListener() {}, documentElement: {} },
            setTimeout: () => 0, clearTimeout() {}, navigator: { language: 'en' }, console,
        };
        ctx.window.sessionStorage = { getItem: (k) => (k === 'marsvet-demo-mode' ? flag : null) };
        ctx.window.addEventListener = () => {};
        Object.assign(ctx, { sessionStorage: ctx.window.sessionStorage, addEventListener: () => {} });
        vm.createContext(ctx);
        try { vm.runInContext(watchdog, ctx); } catch (e) { /* the watchdog's own DOM work needs a real page */ }
        return written;
    };
    assert.deepEqual(run('1').filter((h) => h.includes('demo-storage.js')), ['<script src="/js/demo-storage.js"></script>']);
    assert.deepEqual(run(null).filter((h) => h.includes('demo-storage.js')), []);
});

// ---------------------------------------------------------------------------
// The open demo's seed version: a browser holding an earlier sample starts
// on the new sample data, not on the old namespace the seeds only add to.
// ---------------------------------------------------------------------------

test('an open-demo namespace from an earlier demo is emptied once, before anything seeds it', () => {
    assert.ok(SEED_VERSION, 'demo-storage.js names its seed version');
    const cells = new Map([
        ['marsvet-classes', '[{"name":"Real class"}]'],
        [PREFIX + 'marsvet-classes', '[{"name":"Demo Class"}]'],
        [PREFIX + 'marsvet-condition-assignments', '{"Demo Class":{"condition":"AR_ASYMMETRIC"}}'],
        ['demo-walk:marsvet-walkthrough', '{}'],
    ]);
    tab(cells);
    assert.deepEqual([...cells.keys()].sort(),
        [PREFIX + 'demo-seed-version', 'demo-walk:marsvet-walkthrough', 'marsvet-classes'].sort(),
        'only the old open-demo keys went; a real key and the walkthrough stayed');
    assert.equal(cells.get('marsvet-classes'), '[{"name":"Real class"}]');
    assert.equal(cells.get(PREFIX + 'demo-seed-version'), SEED_VERSION);
    // The next page of the same demo keeps what the first one seeded.
    cells.set(PREFIX + '__fakefs', '{"teams":{}}');
    tab(cells);
    assert.equal(cells.get(PREFIX + '__fakefs'), '{"teams":{}}');
});

test('the walkthrough namespace is never emptied by the open demo’s seed version', () => {
    const cells = new Map([['demo-walk:marsvet-walkthrough', '{"id":"teacher-evaluation"}']]);
    tab(cells, { walkthrough: true });
    assert.deepEqual([...cells.keys()], ['demo-walk:marsvet-walkthrough']);
});

test('a tab that cannot have a namespace of its own wipes nothing', () => {
    const cells = new Map([['marsvet-classes', '[]'], [PREFIX + 'old', '1']]);
    const t = tab(cells, { lock: true });
    assert.equal(t.api.isolated, false);
    assert.deepEqual([...cells.keys()], ['marsvet-classes', PREFIX + 'old']);
});
