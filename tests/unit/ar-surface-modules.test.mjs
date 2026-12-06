/**
 * Two modules the AR surface never got.
 *
 * Scene-viewer.html loaded no error reporter at all. index.html,
 * hub.html and both login pages load js/error-reporting.js, which self-installs
 * window.onerror and unhandledrejection handlers. The scene viewer — the most
 * complex page in the app (AR overlays, hotspot specs, 26 self-registering
 * scene configs) — had none, so a crash there was invisible.
 *
 * Scene-viewer.html loads vocab.js and vocab-popup.js and has a whole Key
 * Vocabulary panel, but nothing called MarsVocab.init(). Only app.js does, and
 * app.js is not loaded on scene-viewer.html.
 *
 * Uninitialised, MarsVocab is not merely empty — it is INERT, and that is the
 * part worth demonstrating rather than asserting:
 *
 *   - `state.dict` stays {}, so showForTerm() returns false for every term
 *   - init() is what registers the document click delegate for `.vocab-word`,
 *     so inline vocabulary was untappable here
 *   - init() is also what registers the `marsvet-language-changed` listener —
 *     and scene-viewer.html has been DISPATCHING that event all along, to
 *     nothing
 *   - loadPersisted() never ran, so the student's known/seen marks did not
 *     apply on the AR surface
 *
 * So vocabulary support was dead on the one screen carrying the most technical
 * terminology, for the Greek EFL students it exists for.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SCENE = read('ar-app/scene-viewer.html');
const SW = read('ar-app/sw.js');

// ── The missing error reporter ─────────────────────────────────────────

test('the AR surface loads the error reporter', () => {
    assert.match(SCENE, /<script src="js\/error-reporting\.js"><\/script>/,
        'a crash on the scene viewer was reported nowhere');
});

test('it loads BEFORE the scripts it is meant to watch', () => {
    // An error reporter added after the code it watches misses every
    // load-time failure — which on the scene viewer is 26 self-registering scene
    // configs plus the AR overlay stack.
    const reporter = SCENE.indexOf('js/error-reporting.js');
    const firstScene = SCENE.indexOf('js/ar-scenes/');
    const overlay = SCENE.indexOf('js/ar-overlay.js');
    assert.notEqual(reporter, -1);
    assert.notEqual(firstScene, -1);
    assert.ok(reporter < firstScene, 'must precede the scene configs');
    assert.ok(reporter < overlay, 'must precede the AR overlay stack');
});

test('it still comes after firebase, which it needs to upload', () => {
    const firebase = SCENE.indexOf('firebase-config.js');
    const reporter = SCENE.indexOf('js/error-reporting.js');
    assert.ok(firebase < reporter, 'the reporter uploads through firebase');
});

test('every student-facing page now has it', () => {
    // The scan that stops a sixth surface shipping without one.
    for (const page of ['index.html', 'scene-viewer.html', 'student-login.html',
                        'hub.html', 'teacher-login.html']) {
        assert.match(read(`ar-app/${page}`), /js\/error-reporting\.js/,
            `${page} reports no errors`);
    }
});

test('the reporter self-installs — a script tag IS the whole fix', () => {
    // Worth pinning: if it ever grows an explicit init, adding the tag alone
    // stops being sufficient and the row silently reopens.
    const src = read('ar-app/js/error-reporting.js');
    assert.match(src, /\n    install\(\);\n/, 'it must still install itself on load');
    assert.match(src, /window\.addEventListener\('error'|window\.onerror/,
        'and hook the global error path');
});

test('consent still gates the upload on this new surface', () => {
    // Adding a reporter to another page must not start shipping error text
    // for a student who has not consented.
    const src = read('ar-app/js/error-reporting.js');
    assert.match(src, /function hasConsented\(\)/);
    assert.match(src, /localStorage\.getItem\('marsvet_research_consent'\)/);
});

// ── The dictionary that was never initialised ──────────────────────────

/**
 * vocab.js in a realm with just enough DOM for init() to run. The listener
 * registry is the point: it makes "the click delegate does not exist yet"
 * observable instead of assumed.
 */
/**
 * A tolerant element. showForTerm() genuinely OPENS the popover, so the
 * assertion below exercises a real render path rather than a dictionary
 * lookup — which means the element has to answer whatever the DOM code asks
 * of it. Enumerating methods one failure at a time was turning the test into
 * a transcript of vocab.js's internals; a proxy that returns a no-op for
 * unknown members keeps the test about the finding.
 */
function makeEl() {
    // `style` needs the same treatment as the element: setProperty,
    // removeProperty and friends are all reached during a real popover render.
    const style = new Proxy({ cssText: '' }, {
        get: (t, p) => (p in t ? t[p] : (typeof p === 'symbol' ? undefined : () => undefined)),
        set: (t, p, v) => { t[p] = v; return true; },
    });
    const own = {
        style,
        dataset: {},
        classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
        innerHTML: '', textContent: '', id: '', className: '',
        getBoundingClientRect: () => ({ top: 0, left: 0, right: 1, bottom: 1, width: 1, height: 1 }),
        // An element the code has just built and filled finds its own
        // children — returning null here made openPopover's button wiring
        // throw, which is a defect in the fake, not in vocab.js.
        querySelector: () => makeEl(),
        querySelectorAll: () => [],
        closest: () => null,
        contains: () => false,
        appendChild: (c) => c,
        children: [],
    };
    return new Proxy(own, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop === 'symbol') return undefined;
            return () => undefined;      // any other DOM method: harmless no-op
        },
        set(target, prop, value) { target[prop] = value; return true; },
    });
}

function loadVocab() {
    const docListeners = {};
    const winListeners = {};
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: {
            addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); },
            removeEventListener() {},
            querySelectorAll: () => [],
            querySelector: () => null,
            createElement: () => makeEl(),
            body: { appendChild() {}, contains: () => false },
            head: { appendChild() {} },
            getElementById: () => null,
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout: () => 0, clearTimeout: () => {},
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        module: undefined,
    };
    ctx.innerWidth = 390;
    ctx.innerHeight = 844;
    ctx.scrollX = 0;
    ctx.scrollY = 0;
    ctx.window = ctx;
    ctx.window.addEventListener = (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/vocab.js'), ctx);
    return { MarsVocab: ctx.window.MarsVocab, docListeners, winListeners };
}

const DICT = { cfm: { en: 'CFM', el: 'CFM', def: { en: 'Cubic feet per minute.', el: '…' } } };

test('uninitialised, MarsVocab resolves nothing — the finding', () => {
    const v = loadVocab();
    assert.equal(typeof v.MarsVocab.showForTerm, 'function', 'the module still loads');
    assert.equal(v.MarsVocab.showForTerm('cfm'), false,
        'every term missed, because the dictionary was never handed over');
});

test('uninitialised, inline vocabulary is untappable', () => {
    // The half a "dictionary is empty" reading of the row would miss: the
    // click delegate that makes `.vocab-word` spans interactive is registered
    // BY init(). Without it the words are decoration.
    const v = loadVocab();
    assert.equal((v.docListeners.click || []).length, 0,
        'no click delegate exists before init');
    v.MarsVocab.init({ dict: DICT, lang: 'en' });
    assert.equal((v.docListeners.click || []).length, 1,
        'init is what makes inline vocabulary tappable');
});

test('uninitialised, the language event lands on nothing', () => {
    // scene-viewer.html has been dispatching marsvet-language-changed all
    // along. vocab.js listens for it — but registers that listener inside
    // init(), so on scene-viewer.html the dispatch went nowhere.
    const v = loadVocab();
    assert.equal((v.docListeners['marsvet-language-changed'] || []).length, 0);
    v.MarsVocab.init({ dict: DICT, lang: 'en' });
    assert.equal((v.docListeners['marsvet-language-changed'] || []).length, 1,
        'which is why no separate setLang wiring is needed in the toggle');
});

test('after init the dictionary resolves', () => {
    const v = loadVocab();
    v.MarsVocab.init({ dict: DICT, lang: 'en' });
    assert.equal(v.MarsVocab.showForTerm('cfm'), true);
    assert.equal(v.MarsVocab.showForTerm('not-a-term'), false, 'unknown terms still miss');
});

test('the scene viewer calls init with the spec and the active language', () => {
    // The fix itself. `currentLang` is the page's reconciled language (URL
    // param, then the shared marsvet_language key) — initialising in English
    // for a Greek student would be its own defect.
    assert.match(SCENE, /window\.MarsVocab\.init\(\{ dict: spec\.dict \|\| \{\}, lang: currentLang \}\)/,
        'the scene viewer must initialise the dictionary in the active language');
    assert.match(SCENE, /fetch\('js\/vocab-spec\.json', \{ cache: 'force-cache' \}\)/,
        'and load the same spec app.js does');
});

test('init is guarded and runs after currentLang is resolved', () => {
    const initAt = SCENE.indexOf('initVocabForScene');
    const langAt = SCENE.indexOf("var currentLang = params.get('lang')");
    assert.notEqual(initAt, -1);
    assert.notEqual(langAt, -1);
    assert.ok(langAt < initAt, 'currentLang must be resolved before it is passed');
    assert.match(SCENE, /if \(!window\.MarsVocab \|\| typeof window\.MarsVocab\.init !== 'function'\) return;/,
        'a missing module must not throw on a page that still has to render');
});

test('a failed dictionary load never blocks the scene', () => {
    // The AR content is the lesson; vocabulary is an affordance. A 404 on the
    // spec must degrade, not white-screen.
    const at = SCENE.indexOf('initVocabForScene');
    const body = SCENE.slice(at, at + 1200);
    assert.match(body, /\.catch\(function \(err\)/, 'the fetch must be caught');
    assert.match(body, /console\.warn\('\[scene-viewer\] vocab spec load failed:'/,
        'and leave a trace rather than failing silently');
});

test('the spec is cached, so the AR surface has vocabulary offline', () => {
    // An AR station in a school basement is the normal case, not the edge.
    assert.match(SW, /'\/js\/vocab-spec\.json'/,
        'vocab-spec.json must be in the service worker install list');
});

test('app.js still initialises it too — this adds a surface, not a move', () => {
    // The student shell must keep working. A "fix" that relocated the init
    // would trade one dead surface for another.
    assert.match(read('ar-app/app.js'), /window\.MarsVocab\.init\(\{ dict: spec\.dict \|\| \{\}, lang: lang \}\)/);
});
