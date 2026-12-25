/**
 * Camera AR mode: when the camera runs, when it falls back, and what the
 * overlay does meanwhile.
 *
 * The task: every station of an AR scenario opens in the camera; the screen
 * view appears only as an automatic fallback, with a notice and a "Try camera
 * again" button, when getUserMedia is missing (unavailable), the permission
 * is refused (denied), the camera or MindAR fails to start (error), or the
 * card is not found within 10 s of the camera going live (no_lock). The 10-s
 * rule applies only before the first lock at a station; after it, losing the
 * card shows "Point at the station card" and keeps the overlay state. Every
 * new station starts with the camera. Role filtering and condition rules are
 * the screen view's own.
 *
 * BEHAVIOURAL. The real js/camera-ar-config.js, js/camera-mode.js,
 * js/ar-overlay.js and scene modules run in node:vm over a stub DOM, with a
 * hand-cranked clock. The camera and MindAR are stood in for through
 * CameraAR._deps. The scene viewer's own activation code
 * (activateOverlayForLocation and cameraFrameFor) is lifted from
 * scene-viewer.html and run as it is, so the wiring under test is the page's.
 *
 * MV-C-41/42. Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SV = read('ar-app/scene-viewer.html');

// ── stub DOM ────────────────────────────────────────────────────────────────
function mkEl(tag) {
    const props = {};
    const e = {
        tag, children: [], attrs: {}, _cls: new Set(), listeners: {}, parentNode: null, dataset: {},
        style: {
            setProperty(k, v) { props[k] = String(v); },
            getPropertyValue(k) { return props[k] || ''; },
        },
        get className() { return [...this._cls].join(' '); },
        set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
        classList: {
            add: (...c) => c.forEach((x) => e._cls.add(x)),
            remove: (...c) => c.forEach((x) => e._cls.delete(x)),
            contains: (c) => e._cls.has(c),
            toggle: (c, f) => { if (f === undefined) f = !e._cls.has(c); if (f) e._cls.add(c); else e._cls.delete(c); return f; },
        },
        get id() { return e.attrs.id || ''; },
        set id(v) { e.attrs.id = String(v); },
        appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = e; e.children.push(c); return c; },
        removeChild(c) { e.children = e.children.filter((x) => x !== c); c.parentNode = null; },
        setAttribute(k, v) { e.attrs[k] = String(v); if (k === 'class') e.className = String(v); },
        getAttribute(k) { return e.attrs[k] == null ? null : e.attrs[k]; },
        removeAttribute(k) { delete e.attrs[k]; },
        hasAttribute(k) { return k in e.attrs; },
        addEventListener(n, f) { (e.listeners[n] = e.listeners[n] || []).push(f); },
        removeEventListener(n, f) { e.listeners[n] = (e.listeners[n] || []).filter((x) => x !== f); },
        get textContent() { return e._text || ''; },
        set textContent(v) { e._text = String(v); },
        get innerHTML() { return e._html || ''; },
        set innerHTML(v) { e._html = v; e._parsed = parseHtml(v); },
        querySelector(sel) { return all(e).find((x) => match(x, sel)) || null; },
        querySelectorAll(sel) { return all(e).filter((x) => match(x, sel)); },
        getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
        get clientWidth() { return 600; },
        get clientHeight() { return 400; },
        offsetHeight: 0, offsetWidth: 0,
        click() { (e.listeners.click || []).forEach((f) => f({ stopPropagation() {}, target: e })); },
        play() { return Promise.resolve(); },
    };
    return e;
}
function parseHtml(h) {
    const out = [];
    for (const m of h.matchAll(/<(\w+)([^>]*)>/g)) {
        const c = mkEl(m[1]);
        const cm = /class="([^"]+)"/.exec(m[2]);
        if (cm) c.className = cm[1];
        out.push(c);
    }
    return out;
}
function all(e) {
    const r = [];
    (function walk(n) {
        for (const c of n.children || []) { r.push(c); walk(c); }
        for (const c of n._parsed || []) r.push(c);
    })(e);
    return r;
}
function match(x, sel) {
    return sel.split(',').some((s) => {
        const parts = s.trim().split(/\s+/);
        const m = /^(\w*)(#[\w-]+)?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/.exec(parts[parts.length - 1]);
        if (!m) return false;
        if (m[1] && x.tag !== m[1]) return false;
        if (m[2] && x.attrs.id !== m[2].slice(1)) return false;
        for (const c of m[3].split('.').filter(Boolean)) if (!x._cls.has(c)) return false;
        for (const a of (m[4].match(/\[([^\]=]+)(?:="?([^"\]]*)"?)?\]/g) || [])) {
            const am = /\[([^\]=]+)(?:="?([^"\]]*)"?)?\]/.exec(a);
            if (!(am[1] in x.attrs)) return false;
            if (am[2] != null && x.attrs[am[1]] !== am[2]) return false;
        }
        return true;
    });
}

// ── the catalogue and the scenes ────────────────────────────────────────────
const catalogue = (() => {
    const c = { console: { log() {}, warn() {} } }; c.window = c; vm.createContext(c);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) vm.runInContext(read(f), c);
    const byId = {};
    for (const subj of Object.values(c.window.SCENARIOS_DATA)) for (const s of subj.scenarios) byId[s.id] = byId[s.id] || s;
    return byId;
})();
const SCENE_FILES = readdirSync(resolve(repo, 'ar-app/js/ar-scenes')).filter((f) => f.endsWith('.js')).sort();

// The visibility predicate the engine's rings ask, from js/ar-hotspots.js.
const isVisibleTo = (() => {
    const c = { console: { log() {}, warn() {}, error() {} }, document: { readyState: 'complete', addEventListener() {} } };
    c.window = c; vm.createContext(c);
    vm.runInContext(read('ar-app/js/ar-hotspots.js'), c);
    return c.ARHotspots.isVisibleTo;
})();

// The scene viewer's activation code, as it is in the page.
const SV_ACTIVATION = (() => {
    const at = SV.indexOf('        function activateOverlayForLocation(locRef, locIndex) {');
    const endMark = 'var freshCameraEntry = false;';
    const end = SV.indexOf(endMark, at);
    assert.ok(at > 0 && end > at, 'scene-viewer.html: activateOverlayForLocation / cameraFrameFor moved');
    return SV.slice(at, end + endMark.length);
})();

/**
 * A page: the real modules in a vm, the scene viewer's activation code, a
 * fake camera (`cam`) and a hand-cranked clock (`advance`).
 */
function page({ switchOn = true, host = '127.0.0.1', role = 'navigator', condition = 'AR_ASYMMETRIC' } = {}) {
    const head = mkEl('head'), body = mkEl('body');
    const container = mkEl('div'); container.id = 'scene-container'; body.appendChild(container);
    const wrapper = mkEl('div'); container.appendChild(wrapper);
    const img = mkEl('img'); img.attrs.src = 'x'; wrapper.appendChild(img);
    const byId = (id) => [head, body].map((r) => all(r).find((x) => x.attrs.id === id)).find(Boolean) || null;
    const document = {
        head, body, documentElement: mkEl('html'), readyState: 'complete',
        createElement: mkEl, createElementNS: (ns, t) => mkEl(t),
        getElementById: byId, addEventListener() {},
        querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s),
    };
    let now = 0, seq = 0;
    const timers = new Map();
    const store = {};
    // Where the scene viewer went: a station of the scenario (goToLocation)
    // or another page (location.replace).
    const went = [], replaced = [];
    // The window's own listeners (pagehide, pageshow), fired by fire().
    const heard = [];
    const win = {
        document, console: { log() {}, warn() {}, error() {} },
        location: { hostname: host, href: `http://${host}/scene-viewer.html`, search: '', replace: (u) => { replaced.push(u); } },
        MARSVET_CAMERA_AR_TEST: switchOn,
        sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
        setTimeout: (f, ms) => { const id = ++seq; timers.set(id, { f, at: now + (ms || 0) }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        requestAnimationFrame: () => 0, cancelAnimationFrame() {},
        performance: { now: () => now },
        matchMedia: () => ({ matches: false }),
        addEventListener: (type, fn) => { heard.push({ type, fn }); }, removeEventListener() {},
        ResizeObserver: class { observe() {} disconnect() {} },
        navigator: {},
        LA: { events: [], logEvent(n, d) { this.events.push({ n, d: JSON.parse(JSON.stringify(d)) }); } },
        ARHotspots: { getObservationState: () => ({ items: [] }), subscribe: () => {}, isVisibleTo },
        URL, URLSearchParams,
    };
    win.window = win;
    const ctx = vm.createContext(win);
    for (const f of ['ar-app/js/camera-ar-config.js', 'ar-app/js/ar-overlay-spec.js', 'ar-app/js/ar-overlay.js', 'ar-app/js/ar-lively.js',
        ...SCENE_FILES.map((n) => 'ar-app/js/ar-scenes/' + n), 'ar-app/js/camera-mode.js']) {
        let src = read(f);
        // switchOn: false is the app with the safety switch off (the shipped
        // config with its one line set to false); otherwise as it ships (on).
        if (f === 'ar-app/js/camera-ar-config.js' && switchOn === false) {
            const off = src.replace(/^( {4}var CAMERA_AR_ENABLED = )(true|false);$/m, '$1false;');
            assert.ok(/^ {4}var CAMERA_AR_ENABLED = false;$/m.test(off), 'the switch line moved');
            src = off;
        }
        vm.runInContext(src, ctx, { filename: f });
    }

    // The fake camera and tracker.
    const cam = {
        present: true, open: null, trackFails: false, opened: 0, tracked: [], opts: [], stopped: 0, events: null,
        stream: { getVideoTracks: () => [{ readyState: 'live', addEventListener() {} }], getTracks: () => [] },
    };
    const D = win.CameraAR._deps;
    D.hasCamera = () => cam.present;
    D.permissionMayPrompt = () => Promise.resolve(true);
    D.openCamera = () => { cam.opened += 1; return cam.open ? Promise.reject(cam.open) : Promise.resolve(cam.stream); };
    D.attachVideo = (v) => { v.width = 640; v.height = 480; return Promise.resolve(); };
    D.startTracking = (v, url, events, onPose, opts) => {
        cam.tracked.push(url);
        cam.opts.push(opts || null);
        cam.events = events;
        cam.onPose = onPose;
        return cam.trackFails ? Promise.reject(new Error('MindAR could not start')) : Promise.resolve({ stop() { cam.stopped += 1; } });
    };

    // The scene viewer's closure, then its activation code.
    const sv = {
        currentScenario: null, currentRole: role, currentCondition: condition, visibilityCondition: condition,
        currentLang: 'en', wrapperEl: wrapper, imgEl: img,
        seatRolesFor: (r) => [r], Findings: { focus() {}, setScene() {} }, goToReport() {},
        goToLocation: (i) => { went.push(i); },
    };
    win.__sv = sv;
    vm.runInContext(`
        var currentScenario, currentRole = __sv.currentRole, currentCondition = __sv.currentCondition,
            visibilityCondition = __sv.visibilityCondition, currentLang = __sv.currentLang,
            wrapperEl = __sv.wrapperEl, imgEl = __sv.imgEl, Findings = __sv.Findings,
            goToReport = __sv.goToReport, seatRolesFor = __sv.seatRolesFor, goToLocation = __sv.goToLocation;
        ${SV_ACTIVATION}
        __sv.enter = function (scenario, index, fresh) {
            currentScenario = scenario;
            if (fresh) freshCameraEntry = true;
            activateOverlayForLocation(scenario.locations[index], index);
        };
        // The AR view's camera button.
        __sv.toggleCamera = function () { toggleStationCamera(); };
        __sv.camStation = function () { return camStation; };
    `, ctx);

    async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }
    async function advance(ms) {
        const until = now + ms;
        for (;;) {
            const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
            if (!due) break;
            timers.delete(due[0]);
            now = due[1].at;
            due[1].f();
            await flush();
        }
        now = until;
        await flush();
    }
    const S = win.AROverlay._state;
    return {
        win, cam, S, container, wrapper, flush, advance,
        enter: async (scenarioId, index, fresh = true) => { sv.enter(catalogue[scenarioId], index, fresh); await flush(); },
        notice: () => container.querySelector('.cam-notice'),
        stage: () => container.querySelector('.cam-stage'),
        fallbackEvents: () => win.LA.events.filter((e) => e.n === 'ar_camera_fallback'),
        // The camera button: a press, the station it asks about, its events.
        toggle: async () => { sv.toggleCamera(); await flush(); },
        station: () => sv.camStation(),
        choiceEvents: () => win.LA.events.filter((e) => e.n === 'ar_camera_choice'),
        // Another station's card: the line, the events, where the viewer went.
        caption: () => { const st = container.querySelector('.cam-stage'); return st ? st.querySelector('.cam-caption').textContent : null; },
        otherEvents: () => win.LA.events.filter((e) => e.n === 'ar_camera_other_card').map((e) => e.d),
        went, replaced,
        fire: async (type, e) => { heard.filter((h) => h.type === type).forEach((h) => h.fn(e)); await flush(); },
    };
}

const onScreen = (p) => {
    assert.equal(p.S.active, true, 'the overlay is active');
    assert.equal(p.S.cam, null, 'in the screen view');
    assert.equal(p.S.root.parentNode, p.wrapper, 'drawn on the scene image, as before');
    assert.equal(p.stage(), null, 'the camera stage is gone');
};
const inCamera = (p) => {
    assert.equal(p.S.active, true, 'the overlay is active');
    assert.ok(p.S.cam, 'in the camera frame');
    assert.equal(p.S.root.parentNode, p.S.cam.host, 'drawn on the tracked card');
    assert.ok(p.stage(), 'the camera stage is up');
};

// ── 1. each fallback reason leads to the screen view ───────────────────────
const REASONS = {
    unavailable: (p) => { p.cam.present = false; },
    denied: (p) => { p.cam.open = Object.assign(new Error('refused'), { name: 'NotAllowedError' }); },
    error: (p) => { p.cam.open = Object.assign(new Error('busy'), { name: 'NotReadableError' }); },
    no_lock: () => {},
};
for (const [reason, setup] of Object.entries(REASONS)) {
    test(`fallback "${reason}" leads to the screen view, with the notice, and logs one event`, async () => {
        const p = page();
        setup(p);
        await p.enter('hvac-refrigeration-01', 0);
        if (reason === 'no_lock') {
            inCamera(p);
            await p.advance(9999);
            inCamera(p);                                       // not yet: the 10-s rule
        }
        await p.advance(reason === 'no_lock' ? 2 : 1);
        onScreen(p);
        assert.equal(p.notice().dataset.reason, reason);
        assert.match(p.notice().querySelector('.cam-msg').textContent, /shown on the screen/);
        assert.equal(p.notice().querySelector('.cam-retry').textContent, 'Try camera again');
        assert.deepEqual(p.fallbackEvents().map((e) => e.d),
            [{ scenario: 'hvac-refrigeration-01', location: 0, role: 'navigator', reason }]);
        // A re-render of the same station (a language flip) stays on screen.
        await p.enter('hvac-refrigeration-01', 0, false);
        onScreen(p);
        assert.equal(p.fallbackEvents().length, 1);
    });
}

test('MV-C-41: a stalled camera request times out and releases a late stream', async () => {
    const p = page();
    let opened, stopped = 0;
    p.win.CameraAR._deps.openCamera = () => new Promise(resolve => { opened = resolve; });
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(19999);
    assert.equal(p.win.CameraAR.state().session, 'starting');
    await p.advance(1);
    onScreen(p);
    opened({ getTracks: () => [{ stop() { stopped++; } }] });
    await p.flush();
    assert.equal(stopped, 1);
    assert.equal(p.cam.tracked.length, 0);
    assert.equal(p.fallbackEvents().length, 1);
});

test('MV-C-41: a tracker that never starts falls back once after 20 seconds', async () => {
    const p = page();
    p.win.CameraAR._deps.startTracking = () => new Promise(() => {});
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(19999);
    assert.equal(p.win.CameraAR.state().session, 'starting');
    await p.advance(1);
    onScreen(p);
    assert.equal(p.notice().dataset.reason, 'error');
    await p.advance(20000);
    assert.equal(p.fallbackEvents().length, 1);
});

// The 20 seconds ran while the browser's question was still on the screen: a
// student who read it before tapping Allow got the picture and "The camera
// could not start", and the camera they had allowed was let go.
// Fails against the unmodified tree: 1 of 1.
test('the browser\'s camera question can be read: the 20 seconds start with its answer', async () => {
    const p = page();
    let opened;
    p.win.CameraAR._deps.permissionMayPrompt = () => Promise.resolve('prompt');
    p.win.CameraAR._deps.openCamera = () => new Promise(resolve => { opened = resolve; });
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(45000);
    assert.equal(p.win.CameraAR.state().session, 'starting', 'still asking');
    assert.equal(p.fallbackEvents().length, 0);
    opened(p.cam.stream);
    await p.flush();
    assert.equal(p.win.CameraAR.state().session, 'searching', 'allowed late: the camera runs');

    // Allowed, but the tracker never starts: 20 seconds, as without a question.
    const q = page();
    q.win.CameraAR._deps.permissionMayPrompt = () => Promise.resolve('prompt');
    q.win.CameraAR._deps.openCamera = () => new Promise(resolve => { opened = resolve; });
    q.win.CameraAR._deps.startTracking = () => new Promise(() => {});
    await q.enter('hvac-refrigeration-01', 0);
    await q.advance(45000);
    opened(q.cam.stream);
    await q.flush();
    await q.advance(19999);
    assert.equal(q.win.CameraAR.state().session, 'starting');
    await q.advance(1);
    onScreen(q);

    // Never answered: the scene is shown in the end.
    const r = page();
    r.win.CameraAR._deps.permissionMayPrompt = () => Promise.resolve('prompt');
    r.win.CameraAR._deps.openCamera = () => new Promise(() => {});
    await r.enter('hvac-refrigeration-01', 0);
    await r.advance(119999);
    assert.equal(r.win.CameraAR.state().session, 'starting');
    await r.advance(1);
    onScreen(r);
    assert.equal(r.notice().dataset.reason, 'error');
});

test('whether the browser asks for the camera: it says so, it will not, or it cannot say', async () => {
    const ask = (navigator) => {
        const p = page();
        p.win.navigator = navigator;
        const src = read('ar-app/js/camera-mode.js');
        vm.runInContext(src, p.win);
        return p.win.CameraAR._deps.permissionMayPrompt();
    };
    const says = (state) => ({ permissions: { query: () => Promise.resolve({ state }) } });
    assert.equal(await ask(says('prompt')), 'prompt');
    assert.equal(await ask(says('granted')), false);
    assert.equal(await ask({ permissions: { query: () => Promise.reject(new TypeError('camera')) } }), true);
    assert.equal(await ask({}), true);
});

// Left with the phone's Back button and opened again with Forward, the page
// comes back as the browser kept it. The camera view had ended when the page
// was left and took the rings with it: a scene with nothing to tap, or, in the
// screen view, a "Try camera again" that did nothing.
// Fails against the unmodified tree: 1 of 1.
test('a page the browser kept opens its station again', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    inCamera(p);
    await p.fire('pagehide', { persisted: true });
    assert.equal(p.stage(), null, 'left: the camera view ends');
    await p.fire('pageshow', { persisted: true });
    inCamera(p);
    assert.equal(p.cam.opened, 2);
    assert.equal(p.win.CameraAR.state().session, 'searching');

    // In the screen view, with a camera that has come free since.
    const q = page();
    q.cam.open = Object.assign(new Error('busy'), { name: 'NotReadableError' });
    await q.enter('hvac-refrigeration-01', 0);
    await q.advance(1);
    onScreen(q);
    q.cam.open = null;
    await q.fire('pagehide', { persisted: true });
    await q.fire('pageshow', { persisted: true });
    inCamera(q);
    assert.equal(q.notice(), null);

    // An ordinary load also fires pageshow: the station is opened once.
    const r = page();
    await r.enter('hvac-refrigeration-01', 0);
    await r.fire('pageshow', { persisted: false });
    assert.equal(r.cam.opened, 1);
});

test('fallback "error" also covers MindAR failing to start, and the camera stopping', async () => {
    const p = page();
    p.cam.trackFails = true;
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(1);
    onScreen(p);
    assert.equal(p.notice().dataset.reason, 'error');

    const q = page();
    await q.enter('hvac-refrigeration-01', 0);
    q.cam.events.found();
    q.cam.events.failed(new Error('track ended'));
    await q.advance(1);
    onScreen(q);
    assert.equal(q.notice().dataset.reason, 'error');
});

test('a refused permission names the refusal; other camera errors are "error"', () => {
    const { reasonForCameraError: r } = page().win.CameraAR._logic;
    for (const name of ['NotAllowedError', 'SecurityError', 'PermissionDeniedError']) assert.equal(r({ name }), 'denied', name);
    for (const name of ['NotFoundError', 'NotReadableError', 'OverconstrainedError', 'AbortError', 'TypeError']) assert.equal(r({ name }), 'error', name);
});

// ── 2. no fallback after the first lock ─────────────────────────────────────
test('after the first lock, losing the card never falls back and keeps the overlay state', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    inCamera(p);
    assert.equal(p.S.root.style.visibility, 'hidden', 'nothing on the card before it is found (the scan beat)');
    assert.equal(p.S.raf, null, 'and the intro has not started');

    await p.advance(4000);
    p.cam.events.found();
    assert.equal(p.S.root.style.visibility, '', 'found: the overlay appears on the card');
    assert.equal(p.S.t, 2.5, 'the intro starts at the lock beat (ar-overlay-spec.js beats.lock.start)');

    // Some overlay state to keep: a logged clue, a pinned clue.
    const [first] = p.S.faults;
    p.S.logged[first.id] = true;
    p.S.revealed[first.id] = true;
    p.S.pinned = first.id;

    await p.advance(8000);                                    // past the 10 s since live
    p.cam.events.lost();
    assert.equal(p.S.root.style.visibility, 'hidden', 'lost: the overlay leaves the card');
    assert.equal(p.stage().querySelector('.cam-caption').textContent, 'Point at the station card');
    assert.equal(p.win.CameraAR.state().session, 'lost');

    await p.advance(60000);
    inCamera(p);
    assert.equal(p.notice(), null, 'no fallback, however long the card is away');
    assert.equal(p.fallbackEvents().length, 0);

    p.cam.events.found();
    assert.equal(p.S.root.style.visibility, '', 'found again');
    assert.equal(p.S.logged[first.id], true, 'logged clue kept');
    assert.equal(p.S.revealed[first.id], true, 'revealed item kept');
    assert.equal(p.S.pinned, first.id, 'pin kept');
});

test('a lock before 10 s cancels the rule; a loss before the first lock is not a fallback either', async () => {
    const p = page();
    await p.enter('tourism-04', 1);
    p.cam.events.lost();                                      // nothing was found yet
    assert.equal(p.win.CameraAR.state().session, 'searching');
    await p.advance(9900);
    p.cam.events.found();
    await p.advance(30000);
    inCamera(p);
    assert.equal(p.fallbackEvents().length, 0);
});

// ── 3. each new station starts with the camera ──────────────────────────────
test('every new station starts with the camera, even after a fallback', async () => {
    const p = page();
    p.cam.open = Object.assign(new Error('refused'), { name: 'NotAllowedError' });
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(1);
    onScreen(p);
    assert.equal(p.cam.opened, 1);

    p.cam.open = null;                                        // the student allows it now
    await p.enter('hvac-refrigeration-01', 1);                // Next station
    inCamera(p);
    assert.equal(p.notice(), null, 'the old notice goes with the old station');
    assert.equal(p.cam.opened, 2, 'the camera is asked for again');
    assert.deepEqual(p.cam.tracked, ['assets/mind/hvac-refrigeration-01_condenser_unit.mind']);

    p.cam.events.found();
    await p.enter('hvac-refrigeration-01', 0);                // back to the first station
    inCamera(p);
    assert.equal(p.cam.stopped, 1, 'the previous station\'s tracker is stopped');
    assert.equal(p.cam.tracked[1], 'assets/mind/hvac-refrigeration-01_walk_in_cooler.mind');
    assert.equal(p.win.CameraAR.state().locked, false, 'a new entry starts unlocked, with its own 10-s rule');
});

test('"Try camera again" returns to the camera for the same station', async () => {
    const p = page();
    p.cam.open = Object.assign(new Error('refused'), { name: 'NotAllowedError' });
    await p.enter('tourism-02', 0);
    await p.advance(1);
    onScreen(p);
    p.cam.open = null;
    p.notice().querySelector('.cam-retry').click();
    await p.flush();
    inCamera(p);
    assert.equal(p.notice(), null);
    assert.equal(p.cam.opened, 2);
    p.cam.events.found();
    assert.equal(p.S.root.style.visibility, '');
});

test('a teacher or observer preview, a paper arm and a teacher-made scene keep the screen view', async () => {
    for (const role of ['teacher', 'observer']) {
        const p = page({ role });
        await p.enter('hvac-refrigeration-01', 0);
        onScreen(p);
        assert.equal(p.cam.opened, 0, role);
    }
    const d = page();
    const { eligible } = d.win.CameraAR._logic;
    const scene = { targetImg: 'images/scenes/x_target.svg' };
    assert.equal(eligible({ role: 'navigator', condition: 'PAPER_ASYMMETRIC', scene }), false);
    assert.equal(eligible({ role: 'navigator', condition: 'AR_ASYMMETRIC', scene: { targetImg: null } }), false, 'a teacher-made scene has no card');
    assert.equal(eligible({ role: 'navigator', condition: 'AR_SYMMETRIC', scene }), true);
});

test('as shipped (the switch on), the live host opens the camera for an AR student: no test flag, no demo tab', async () => {
    const live = page({ host: 'ar-vet.web.app' });
    await live.enter('hvac-refrigeration-01', 0);
    inCamera(live);
    assert.equal(live.cam.opened, 1, 'the camera is asked for');
    // A paper class never gets it.
    const paper = page({ host: 'ar-vet.web.app', condition: 'PAPER_ASYMMETRIC' });
    await paper.enter('hvac-refrigeration-01', 0);
    assert.equal(paper.cam.opened, 0, 'a paper class: no camera');
});

test('ar_overlay_activated says which view the station opened in (the CAMERA-AR-ON seam reads it)', async () => {
    const views = (p) => p.win.LA.events.filter((e) => e.n === 'ar_overlay_activated').map((e) => e.d.view);
    const cam = page();
    await cam.enter('hvac-refrigeration-01', 0);
    inCamera(cam);
    assert.deepEqual(views(cam), ['camera']);
    const screen = page({ switchOn: false });
    await screen.enter('hvac-refrigeration-01', 0);
    onScreen(screen);
    assert.deepEqual(views(screen), ['screen']);
});

test('switched off, on the live host the camera runs only in a camera-demo tab; the ordinary demo keeps the screen view', async () => {
    const open = page({ host: 'ar-vet.web.app', switchOn: false });
    open.win.sessionStorage.setItem('marsvet-demo-mode', '1');
    await open.enter('hvac-refrigeration-01', 0);
    onScreen(open);
    assert.equal(open.cam.opened, 0);

    const cam = page({ host: 'ar-vet.web.app', switchOn: false });
    cam.win.sessionStorage.setItem('marsvet-demo-mode', '1');
    cam.win.sessionStorage.setItem('marsvet-camera-demo', '1');
    await cam.enter('hvac-refrigeration-01', 0);
    inCamera(cam);
    assert.equal(cam.cam.opened, 1);
});

// ── the student's camera button ──────
test('the camera button: off goes back to the screen view and the next station opens there too; on brings the camera back', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    inCamera(p);
    assert.equal(p.win.CameraAR.usable(p.station().info), true, 'the button shows at the station');
    const opened = p.cam.opened;
    await p.toggle();
    onScreen(p);
    assert.equal(p.win.CameraAR.state(), null, 'the camera run is over');
    assert.equal(p.win.sessionStorage.getItem('marsvet-camera-choice'), 'off');
    assert.deepEqual(p.choiceEvents().map((e) => e.d), [{ scenario: 'hvac-refrigeration-01', location: 0, role: 'navigator', on: false }]);
    // The next station keeps the screen view: the choice holds for the tab.
    await p.enter('hvac-refrigeration-01', 1);
    onScreen(p);
    assert.equal(p.cam.opened, opened, 'the camera was not asked for again');
    // On again: the station opens in the camera, in a fresh run.
    await p.toggle();
    inCamera(p);
    assert.equal(p.cam.opened, opened + 1);
    assert.deepEqual(p.choiceEvents().map((e) => [e.d.location, e.d.on]), [[0, false], [1, true]]);
    assert.equal(p.fallbackEvents().length, 0, 'a choice is not a fallback');
});

test('the camera button in the ordinary demo, as shipped: the station opens on the screen, and the button opens it in the camera', async () => {
    // The live host ignores the test flag: the switch as it ships.
    const p = page({ host: 'ar-vet.web.app' });
    p.win.sessionStorage.setItem('marsvet-demo-mode', '1');
    await p.enter('hvac-refrigeration-01', 0);
    onScreen(p);
    assert.equal(p.cam.opened, 0, 'the demo opens on the screen');
    assert.equal(p.win.CameraAR.usable(p.station().info), true, 'with the button');
    await p.toggle();
    inCamera(p);
    assert.equal(p.cam.opened, 1);
    assert.deepEqual(p.choiceEvents().map((e) => e.d.on), [true]);
});

test('the camera button after a fallback: "Camera" opens the camera again, as "Try camera again" does', async () => {
    const p = page();
    p.cam.open = Object.assign(new Error('refused'), { name: 'NotAllowedError' });
    await p.enter('hvac-refrigeration-01', 0);
    await p.advance(1);
    onScreen(p);
    assert.ok(p.notice(), 'the notice shows');
    p.cam.open = null;
    await p.toggle();
    assert.equal(p.notice(), null, 'the notice goes');
    inCamera(p);
    assert.deepEqual(p.choiceEvents().map((e) => e.d.on), [true]);
});

test('switched off, the camera button never shows: no station can use the camera', async () => {
    const p = page({ host: 'ar-vet.web.app', switchOn: false });
    await p.enter('hvac-refrigeration-01', 0);
    onScreen(p);
    assert.equal(p.win.CameraAR.usable(p.station().info), false);
});

// ── 4. identical hotspot sets per role in camera and screen views ───────────
test('every station shows each role the same rings in the camera as on the screen', () => {
    const p = page();
    const AR = p.win.AROverlay, S = p.S;
    const host = mkEl('div'), chrome = mkEl('div'), tap = mkEl('div');
    const ctxFor = (scenarioId, index, role, condition, camera) => {
        const loc = catalogue[scenarioId].locations[index];
        return {
            scenarioId, locationIndex: index, locationId: loc.id, role, seatRoles: [role], condition,
            hotspots: loc.content.hotspots, wrapperEl: p.wrapper, imgEl: mkEl('img'), lang: 'en',
            suppressCallout: true, deferMark: true, onInspect() {}, onReport() {},
            ...(camera ? { camera: { host, chromeHost: chrome, tapEl: tap, width: 600, height: 400 } } : {}),
        };
    };
    const ring = () => ({ ids: S.faults.map((f) => f.id), numbers: S.faults.map((f) => f.dom.hotspot.querySelector('.dot').textContent) });
    let compared = 0;
    for (const file of SCENE_FILES) {
        const src = read('ar-app/js/ar-scenes/' + file);
        const scenarioId = /scenarioId:\s*'([^']+)'/.exec(src)[1];
        const index = Number(/locationIndex:\s*(\d+)/.exec(src)[1]);
        for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
            for (const condition of ['AR_ASYMMETRIC', 'AR_SYMMETRIC']) {
                AR.deactivate();
                AR.maybeActivate(ctxFor(scenarioId, index, role, condition, false));
                const screen = S.active ? ring() : { ids: [], numbers: [] };
                AR.deactivate();
                AR.maybeActivate(ctxFor(scenarioId, index, role, condition, true));
                const camera = S.active ? ring() : { ids: [], numbers: [] };
                assert.deepEqual(camera, screen, `${scenarioId}#${index} ${role} ${condition}`);
                if (S.active) assert.equal(S.root.parentNode, host, 'the camera run really used the camera frame');
                compared += 1;
            }
        }
    }
    AR.deactivate();
    assert.equal(compared, SCENE_FILES.length * 8);
});

// ── 5. the card transform ───────────────────────────────────────────────────
test('the card transform lays the frame corners on the projected card corners', () => {
    const { cardTransform, projectArt, coverFit, homography, FRAME, ART } = page().win.CameraAR._logic;
    // A card 900 units in front of the camera, tilted, in MindAR's GL convention.
    const c = Math.cos(0.3), s = Math.sin(0.3);
    const world = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, -500, -300, -1800, 1];
    const f = 2.414213562;                                    // 45° vertical FOV
    const proj = [f * 480 / 640, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0002, -1, 0, 0, -20.002, 0];
    const video = { width: 640, height: 480 };
    const cover = coverFit(640, 480, 412, 275);
    const t = cardTransform(world, proj, video, cover);
    assert.ok(t, 'the card is in front of the camera');
    const H = homography([[0, 0], [FRAME.width, 0], [FRAME.width, FRAME.height], [0, FRAME.height]], t.corners);
    const at = (x, y) => { const w = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
    // The frame's centre lands on the projection of the art's centre (a
    // homography maps the plane exactly, so any point checks the mapping).
    const p = projectArt(ART.width / 2, ART.height / 2, world, proj, 640, 480);
    const [x, y] = at(FRAME.width / 2, FRAME.height / 2);
    assert.ok(Math.abs(x - (p.x * cover.scale + cover.left)) < 0.01 && Math.abs(y - (p.y * cover.scale + cover.top)) < 0.01);
    assert.match(t.css, /^matrix3d\((-?[\d.e-]+,){15}-?[\d.e-]+\)$/);
    assert.ok(t.scale > 0);
    // Behind the camera: no transform at all.
    const behind = world.slice(); behind[14] = 1800;
    assert.equal(cardTransform(behind, proj, video, cover), null);
});

test('the ring scale keeps a 40 px tap target on a small card and grows with a large one', () => {
    const p = page();
    const host = mkEl('div');
    const loc = catalogue['hvac-refrigeration-01'].locations[0];
    p.win.AROverlay.maybeActivate({
        scenarioId: 'hvac-refrigeration-01', locationIndex: 0, locationId: loc.id, role: 'recorder', condition: 'AR_SYMMETRIC',
        hotspots: loc.content.hotspots, wrapperEl: p.wrapper, imgEl: mkEl('img'), lang: 'en',
        camera: { host, chromeHost: mkEl('div'), tapEl: mkEl('div'), width: 600, height: 400 },
    });
    p.win.AROverlay.cameraRingScale(0.5);
    assert.equal(p.S.root.style.getPropertyValue('--arov-ring-k'), '2.000', 'card at half size: rings drawn at twice, 40 px on screen');
    p.win.AROverlay.cameraRingScale(1.6);
    assert.equal(p.S.root.style.getPropertyValue('--arov-ring-k'), '1.000', 'card larger than the frame: rings ride with it');
});

test('a role with nothing to draw at a station keeps the screen view and is never asked for the camera', async () => {
    const p = page({ role: 'navigator', condition: 'AR_ASYMMETRIC' });
    // The same station with every clue another role's: the navigator's set is empty.
    const base = catalogue['hvac-refrigeration-01'];
    const scenario = JSON.parse(JSON.stringify(base));
    for (const h of scenario.locations[0].content.hotspots) h.roleVisibility = ['critic'];
    p.win.__sv.enter(scenario, 0, true);
    await p.flush();
    assert.equal(p.S.active, false, 'no overlay for the role');
    assert.equal(p.stage(), null, 'and no camera stage over the scene dots');
    assert.equal(p.cam.opened, 0);
    assert.equal(p.win.CameraAR.state(), null);
});

// ── 6. the camera view's zoom and held view ─────────────────────────────────
// Tracking holds, but a clue's augmentation is a few millimetres across on a
// phone, so a first-time student cannot find it. A tapped clue zooms the view onto itself; if the card leaves the
// view while a clue is open, the clue stays, on the card's picture.

test('the zoom brings a clue to the centre, filling most of the view, at most 2.5 times, the video still covering it', () => {
    const { zoomTarget, zoomPan, coverFit, ZOOM_MAX, ZOOM_FILL } = page().win.CameraAR._logic;
    assert.equal(ZOOM_MAX, 2.5);
    // The card drawn flat: frame px to stage px at 0.56 (a 336 px card in a
    // 390 x 260 portrait view), from (27, 18).
    const s = 0.56, ox = 27, oy = 18;
    const h = [s, 0, ox, 0, s, oy, 0, 0];
    const sw = 390, sh = 260;
    const small = zoomTarget({ x: 300, y: 150, w: 100, h: 60 }, h, sw, sh);
    assert.equal(small.z, ZOOM_MAX, 'a small clue: as far as the cap');
    assert.ok(Math.abs(small.cx - (ox + 350 * s)) < 1e-9 && Math.abs(small.cy - (oy + 180 * s)) < 1e-9, 'centred on the clue');
    const mid = zoomTarget({ x: 100, y: 100, w: 300, h: 100 }, h, sw, sh);
    assert.ok(Math.abs(mid.z - sw * ZOOM_FILL / (300 * s)) < 1e-9, 'a wider clue fills the view\'s width');
    assert.equal(zoomTarget({ x: 0, y: 0, w: 600, h: 400 }, h, sw, sh).z, 1, 'never below the card as it is');
    assert.equal(zoomTarget(null, h, sw, sh), null);
    assert.equal(zoomTarget({ x: 0, y: 0, w: 10, h: 10 }, null, sw, sh), null);

    const video = coverFit(640, 480, sw, sh);                 // 390 x 292.5, 16.25 px cut top and bottom
    // (a plain object of this realm, and -0 read as 0)
    const pan = (...a) => { const r = zoomPan(...a); return { tx: r.tx + 0, ty: r.ty + 0 }; };
    assert.deepEqual(pan(2, sw / 2, sh / 2, sw, sh, video), { tx: -sw / 2, ty: -sh / 2 }, 'the clue at the centre');
    assert.deepEqual(pan(2, 10, sh / 2, sw, sh, video), { tx: 0, ty: -sh / 2 },
        'a clue at the left edge sits off-centre rather than beside an empty band');
    assert.deepEqual(pan(2, 10, sh / 2, sw, sh, null), { tx: sw / 2 - 20, ty: -sh / 2 },
        'without the video (the view holds the card\'s picture) it is centred');
});

// The page with the station locked, the overlay laid out in its frame, a
// pose for the card and frames to run by hand.
// search: the station's address (?hold=off runs the view without the hold).
async function lockedWithFrames(search = '', before) {
    const raf = [];
    let t = 1000;
    const p = page();
    if (search) p.win.location.search = search;
    if (before) before(p);
    p.win.requestAnimationFrame = (f) => { raf.push(f); return raf.length; };
    await p.enter('hvac-refrigeration-01', 0);
    // The stub DOM lays nothing out: give the root its 600 x 400 frame and
    // lay the frame out again (a language flip does that in the camera view).
    p.S.root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400 });
    p.win.AROverlay.setLang('en');
    const video = p.stage().querySelector('.cam-video');
    video.videoWidth = 640; video.videoHeight = 480;
    p.cam.events.found();
    // A card 1800 units in front of the camera, as in the transform test.
    const c = Math.cos(0.3), si = Math.sin(0.3);
    const world = [c, 0, -si, 0, 0, 1, 0, 0, si, 0, c, 0, -500, -300, -1800, 1];
    const f = 2.414213562;
    const proj = [f * 480 / 640, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0002, -1, 0, 0, -20.002, 0];
    p.cam.onPose(world, proj, { width: 640, height: 480 });
    const frames = (n) => { for (let i = 0; i < n; i++) { t += 16; raf.splice(0).forEach((fn) => fn(t)); } };
    frames(1);
    return Object.assign(p, { frames, state: () => p.win.CameraAR.state() });
}

test('the overlay hands the camera the open clue\'s region; "Next clue" and "Whole card" open and close it without a log', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    p.cam.events.found();
    p.S.root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400 });
    p.win.AROverlay.setLang('en');
    assert.equal(p.win.AROverlay.cameraFocus(), null, 'no clue open: no zoom');
    const clue = p.S.faults[p.S.faults.length - 1];
    p.win.AROverlay.cameraPin(clue.id);
    assert.equal(p.S.pinned, clue.id, 'the clue the panel asks about opens on the card');
    const box = p.win.AROverlay.cameraFocus();
    const ax = clue.anchor.x / 2, ay = clue.anchor.y / 2;    // frame px are half the scene's units
    assert.ok(box.x <= ax && ax <= box.x + box.w && box.y <= ay && ay <= box.y + box.h, 'around the clue');
    assert.ok(box.x <= clue.ringX / 2 - 20 + 1e-6 && clue.ringX / 2 + 20 <= box.x + box.w + 1e-6, 'its ring included');
    assert.ok(box.w < 600 && box.h < 400, 'a part of the card, not the card');
    p.win.AROverlay.cameraPin(null);
    assert.equal(p.S.pinned, null);
    assert.equal(p.win.AROverlay.cameraFocus(), null);
    assert.equal(p.win.LA.events.filter((e) => e.n === 'ar_overlay_hotspot_tap').length, 0, 'neither is a ring tap: nothing is logged');
    // A ring tap still pins as it did, and ends the beacon for the station.
    const r = p.S.faults[0];
    p.S.settled = true;
    p.win.AROverlay._seek(p.S.duration - 1);                  // the settled frame, every ring out
    assert.ok(r.dom.hotspot.classList.contains('is-beacon'), 'before the first tap: the first open ring carries the beacon');
    r.dom.hotspot.click();
    assert.equal(p.S.pinned, r.id);
    assert.equal(r.dom.hotspot.classList.contains('is-beacon'), false, 'gone with the first tap');
    p.win.AROverlay.cameraPin(null);
    p.win.AROverlay.setLang('en');
    assert.equal(p.S.root.querySelectorAll('.is-beacon').length, 0, 'and it stays gone');
});

test('with the hold off: a clue opens with the zoom; the view holds the clue on the card\'s picture while the card is away; closing it lets go', async () => {
    const p = await lockedWithFrames('?scenario=hvac-refrigeration-01&hold=off');
    assert.equal(p.state().hold, false, '?hold=off');
    const stage = p.stage();
    const caption = () => stage.querySelector('.cam-caption').textContent;
    assert.equal(p.state().zoom, 1);
    const [a, b] = p.S.faults;
    p.win.AROverlay.cameraPin(a.id);
    p.frames(60);
    assert.ok(p.state().zoom > 1.5, 'zoomed onto the clue: ' + p.state().zoom);
    assert.ok(stage.classList.contains('is-zoomed'), '"Whole card" shows');
    assert.match(stage.querySelector('.cam-zoom').style.transform, /^translate\(-?[\d.]+px,-?[\d.]+px\) scale\([\d.]+\)$/);
    assert.equal(stage.querySelector('.cam-art').src, 'images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg',
        'the card\'s picture waits under the clue');

    p.cam.events.lost();
    assert.equal(p.state().held, true, 'the card left: the view holds');
    assert.ok(stage.classList.contains('is-held') && !stage.classList.contains('is-scanning'));
    assert.equal(p.S.root.style.visibility, '', 'the clue stays on screen');
    assert.equal(caption(), 'The card stays on the screen: you can move the phone.');
    p.frames(5);
    assert.ok(p.state().zoom > 1.5, 'still zoomed');
    p.cam.events.found();
    assert.equal(p.state().held, false, 'found again: live');
    assert.equal(caption(), '');

    // Away again, then the clue is closed ("Whole card"): back to the search.
    p.cam.events.lost();
    assert.equal(p.state().held, true);
    stage.querySelector('.cam-out').click();
    p.frames(60);
    assert.equal(p.state().held, false);
    assert.equal(p.state().zoom, 1, 'zoomed out');
    assert.equal(p.S.root.style.visibility, 'hidden', 'the overlay waits for the card');
    assert.equal(caption(), 'Point at the station card');
    assert.ok(stage.classList.contains('is-scanning'));

    // "Next clue" while the card is away: the clue shows on the card's picture.
    p.win.AROverlay.cameraPin(b.id);
    p.frames(2);
    assert.equal(p.state().held, true);
    assert.equal(p.S.root.style.visibility, '');
    assert.equal(p.fallbackEvents().length, 0, 'none of it is a fallback');

    // The phone turns while the view holds: the held picture has no pose any
    // more, so the view goes back to the camera image to aim with.
    const video = stage.querySelector('.cam-video');
    video.videoWidth = 480; video.videoHeight = 640;
    p.frames(2);
    assert.equal(p.state().held, false);
    assert.equal(stage.classList.contains('is-held'), false, 'the camera image shows again');
    assert.equal(p.S.root.style.visibility, 'hidden');
    assert.equal(caption(), 'Point at the station card');
    assert.equal(p.S.pinned, b.id, 'the clue stays open for when the card is found');
});

// Turning the phone upright to sideways must not throw the view into
// disorder. A turn restarts the tracker; it must
// do so once, after the camera image has settled on its new size, without
// reloading the running video, and never with two trackers at once.
test('a turn: the old tracker stops at once, the new one starts when the image settles, one restart at a time', async () => {
    const { createSession } = page().win.CameraAR._logic;
    const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
    const deferred = () => { let ok; const promise = new Promise((r) => { ok = r; }); return { promise, ok }; };
    let live = 0, maxLive = 0, starts = 0, events = null;
    const pending = [], settles = [];
    const s = createSession({
        hasCamera: () => true, openCamera: () => Promise.resolve({ id: 'stream' }),
        setTimeout: () => 1, clearTimeout() {},
        startTracking: (stream, ev) => {
            starts++; events = ev;
            const d = deferred(); pending.push(d);
            return d.promise.then(() => { live++; maxLive = Math.max(maxLive, live); return { stop() { live--; } }; });
        },
        settle: () => { const d = deferred(); settles.push(d); return d.promise; },
        onPrompt() {}, onStarting() {}, onLive() {}, onLock() {}, onLost() {},
        onFallback(reason) { throw new Error('no fallback expected: ' + reason); },
    });
    s.start(); await flush();
    pending.shift().ok(); await flush();
    events.found();
    assert.equal(s.state(), 'locked');
    assert.equal(live, 1);

    s.restart();                                          // the phone turns
    assert.equal(live, 0, 'the old tracker stops at once');
    assert.equal(s.state(), 'lost', 'the card counts as lost meanwhile');
    assert.equal(s.restarting(), true);
    s.restart();                                          // reported again while the image settles
    assert.equal(settles.length, 1, 'one wait for the image, not two');
    settles.shift().ok(); await flush();
    assert.equal(starts, 2, 'one new tracker, on the settled size');
    s.restart();                                          // reported again while that tracker starts
    pending.shift().ok(); await flush();
    assert.equal(live, 0, 'the tracker that started meanwhile stops: it runs once more');
    assert.equal(settles.length, 1);
    settles.shift().ok(); await flush();
    pending.shift().ok(); await flush();
    assert.equal(live, 1, 'one tracker runs');
    assert.equal(maxLive, 1, 'never two at once');
    assert.equal(s.restarts(), 2);
    assert.equal(s.restarting(), false);
    events.found();
    assert.equal(s.state(), 'locked', 'found again');
});

test('a turn in the camera view (the hold off): one restart once the image holds its new size, the overlay waiting meanwhile', async () => {
    const p = await lockedWithFrames('?hold=off');
    // As in the browser: the stream plays on, the video takes its new size.
    p.win.CameraAR._deps.attachVideo = (v) => { v.width = v.videoWidth; v.height = v.videoHeight; return Promise.resolve(); };
    const video = p.stage().querySelector('.cam-video');
    assert.equal(p.cam.tracked.length, 1);
    video.videoWidth = 480; video.videoHeight = 640;      // the phone turns upright
    p.frames(1);
    assert.equal(p.cam.stopped, 1, 'the old tracker stops at once');
    assert.equal(p.S.root.style.visibility, 'hidden', 'the overlay waits for the card');
    assert.equal(p.state().session, 'lost');
    await p.advance(150);
    video.videoWidth = 470; video.videoHeight = 640;      // a size in between, as a turning phone reports
    p.frames(1);
    await p.advance(150);
    video.videoWidth = 480; video.videoHeight = 640;
    p.frames(1);
    await p.advance(200);
    assert.equal(p.cam.tracked.length, 1, 'not yet: the image is still settling');
    await p.advance(250);
    p.frames(1);
    assert.equal(p.cam.tracked.length, 2, 'then one new tracker');
    assert.equal(p.state().restarts, 1, 'one restart for the whole turn');
    p.frames(3);
    assert.equal(p.cam.tracked.length, 2, 'and no more');
    p.cam.events.found();
    assert.equal(p.state().session, 'locked');
    assert.equal(p.S.root.style.visibility, '', 'found again: the overlay is back');
    assert.equal(p.fallbackEvents().length, 0, 'a turn is never a fallback');
});

test('a restart keeps the running video: it is not attached again (no reload, no black flash)', async () => {
    const c = { console: { log() {}, warn() {} }, addEventListener() {}, setTimeout: () => 0, performance: { now: () => 0 }, navigator: {} };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(read('ar-app/js/camera-mode.js'), c);
    const { attachVideo } = c.CameraAR._deps;
    let played = 0;
    const stream = { id: 'camera' };
    const playing = { srcObject: stream, videoWidth: 480, videoHeight: 640, width: 640, height: 480, addEventListener() {}, play() { played++; return Promise.resolve(); } };
    await attachVideo(playing, stream);
    assert.equal(played, 0, 'the playing video is left alone');
    assert.equal(playing.srcObject, stream);
    assert.deepEqual([playing.width, playing.height], [480, 640], 'it takes the new size');
    // A first attach: the stream goes on the video, which plays.
    const fresh = {
        srcObject: null, videoWidth: 0, videoHeight: 0, width: 0, height: 0, listeners: {},
        addEventListener(n, f) { this.listeners[n] = f; },
        play() { played++; this.videoWidth = 640; this.videoHeight = 480; if (this.listeners.loadedmetadata) this.listeners.loadedmetadata(); return Promise.resolve(); },
    };
    await attachVideo(fresh, stream);
    assert.equal(fresh.srcObject, stream);
    assert.equal(played, 1);
    assert.deepEqual([fresh.width, fresh.height], [640, 480]);
});

test('?camdebug=1 puts the phone-test readout on the stage; a student\'s address has none', async () => {
    const plain = page({ host: 'ar-vet.web.app' });
    await plain.enter('hvac-refrigeration-01', 0);
    assert.equal(plain.stage().querySelector('.cam-debug'), null);

    const dbg = page({ host: 'ar-vet.web.app' });
    dbg.win.location.search = '?scenario=hvac-refrigeration-01&location=0&camdebug=1';
    await dbg.enter('hvac-refrigeration-01', 0);
    const box = dbg.stage().querySelector('.cam-debug');
    assert.ok(box, 'the readout');
    await dbg.advance(600);
    const text = box.textContent;
    for (const k of ['build', 'session', 'restarts', 'steady', 'tracker', 'video', 'stage']) assert.match(text, new RegExp(k), k);
    assert.equal(box.getAttribute('aria-hidden'), 'true', 'kept from screen readers');
});

test('"Next clue" opens its clue on the card; the first tap on that ring keeps it open, as on the screen', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    p.cam.events.found();
    const taps = () => p.win.LA.events.filter((e) => e.n === 'ar_overlay_hotspot_tap').map((e) => e.d);
    const [a, b] = p.S.faults;
    p.win.AROverlay.cameraPin(b.id);
    b.dom.hotspot.click();
    assert.equal(p.S.pinned, b.id, 'still open');
    assert.deepEqual(taps(), [{ faultId: b.id, pinned: true }], 'logged as the screen view logs a first tap');
    b.dom.hotspot.click();
    assert.equal(p.S.pinned, null, 'a second tap closes it, as before');
    a.dom.hotspot.click();
    assert.equal(p.S.pinned, a.id);
    a.dom.hotspot.click();
    assert.equal(p.S.pinned, null, 'a ring the student opened toggles as before');
});

test('in the screen view the camera hooks do nothing: no zoom, no pin, no beacon', async () => {
    const p = page({ switchOn: false });
    await p.enter('hvac-refrigeration-01', 0);
    onScreen(p);
    p.win.AROverlay.cameraPin(p.S.faults[0].id);
    assert.equal(p.S.pinned, null);
    assert.equal(p.win.AROverlay.cameraFocus(), null);
    p.S.settled = true;
    p.win.AROverlay.setLang('en');
    assert.equal(p.S.root.querySelectorAll('.is-beacon').length, 0);
});

// ── 7. the camera view's live card ─────────────────────────────────────────
// What the camera view augments at the end of the day: with only the
// focused reveal it would show rings and nothing else until a ring was tapped,
// and most clues' augmentation would be a bracket box. In the camera frame, once the card is found and the scan-in
// has played, every clue now plays on the card together, with its reading
// (the scene config's reading / expected, which the findings panel shows);
// opening a clue shows that one alone, with its expected value.

// How visible a clue's own augmentation is (its main element's opacity).
function shownOf(f) {
    const a = (n) => +(n.getAttribute('opacity') || 0);
    switch (f.anim) {
        case 'gauge': return +f.dom.gauge.style.opacity || 0;
        case 'timer': return +f.dom.timer.style.opacity || 0;
        case 'ice': return +f.dom.haze.style.opacity || 0;
        case 'infil': case 'gasket': return a(f.dom.shimmer[0]);
        case 'mark': return a(f.dom.mark);
        case 'thermal': return a(f.dom.thermal);
        case 'electrical': return a(f.dom.elec);
        case 'leak': return a(f.dom.leak);
        case 'vibration': return a(f.dom.vib);
        case 'airflow': return a(f.dom.air);
        default: return 0;
    }
}

test('the live card: once found, every clue plays on the card with its reading; an open clue shows alone, with its expected value', async () => {
    const p = page({ role: 'recorder', condition: 'AR_SYMMETRIC' });
    await p.enter('hvac-refrigeration-01', 0);
    p.cam.events.found();
    p.S.settled = true;                                       // the scan-in has played
    p.win.AROverlay._seek(p.S.duration - 1);                  // the settled frame
    assert.ok(p.S.faults.length >= 3);
    for (const f of p.S.faults) {
        assert.ok(shownOf(f) > 0, f.id + ' (' + f.anim + ') plays on the card without a tap');
        if (f.anim === 'gauge' || f.anim === 'timer') { assert.equal(f.dom.data, undefined, f.id + ' shows its own reading'); continue; }
        assert.ok(f.dom.data, f.id + ' has its reading on the card');
        assert.equal(f.dom.data.style.opacity, 1);
        assert.equal(f.dom.data.querySelector('.dv').textContent, f.reading.en);
        assert.equal(f.dom.data.classList.contains('is-open'), false, 'the expected value waits for the clue to open');
    }
    const open = p.S.faults.find((f) => f.dom.data);
    p.win.AROverlay.cameraPin(open.id);
    for (const f of p.S.faults) {
        if (f === open) {
            assert.ok(shownOf(f) > 0);
            assert.ok(f.dom.data.classList.contains('is-open'));
            assert.equal(f.dom.data.querySelector('.dxk').textContent, 'expected');
            assert.equal(f.dom.data.querySelector('.dxv').textContent, open.expected.en);
        } else {
            assert.equal(shownOf(f), 0, f.id + ' steps back while ' + open.id + ' is open');
            if (f.dom.data) assert.equal(f.dom.data.style.opacity, 0);
        }
    }
    p.win.AROverlay.cameraPin(null);
    assert.ok(p.S.faults.every((f) => shownOf(f) > 0), 'closed: the card is live again');
    p.win.AROverlay.setLang('el');
    assert.equal(open.dom.data.querySelector('.dv').textContent, open.reading.el, 'the readings follow the language');
    assert.equal(p.win.LA.events.filter((e) => e.n === 'ar_overlay_hotspot_tap').length, 0, 'nothing is logged as a tap');
});

test('the live card waits for the card: nothing plays before the first lock', async () => {
    const p = page();
    await p.enter('hvac-refrigeration-01', 0);
    p.S.settled = true;
    p.win.AROverlay._seek(p.S.duration - 1);
    assert.ok(p.S.faults.every((f) => shownOf(f) === 0), 'not found yet: no augmentation');
    assert.ok(p.S.faults.every((f) => !f.dom.data || +f.dom.data.style.opacity === 0));
});

test('the screen view keeps the focused reveal: no readings on the scene, nothing plays once settled', async () => {
    const p = page({ switchOn: false, role: 'recorder', condition: 'AR_SYMMETRIC' });
    await p.enter('hvac-refrigeration-01', 0);
    onScreen(p);
    p.S.settled = true;
    p.win.AROverlay._seek(p.S.duration - 1);
    assert.ok(p.S.faults.every((f) => shownOf(f) === 0), 'settled: rings only, as before');
    assert.equal(p.S.root.querySelectorAll('.arov-data').length, 0, 'no readings added');
    assert.ok(p.S.faults.every((f) => !f.dom.data), 'labels stay as authored');
});

// ── the steady view (the pinned card), wired into the frame loop ────────────
// A card trembling and swaying in the camera (poses up to 30 px apart, 9 Hz
// and 1 Hz): the camera image is warped every frame so the card lands on its
// pinned place, and the overlay frame, laid on that place, does not move at
// all. (The maths on its own: tests/unit/camera-steady-view.test.mjs.)
async function trembleSession(p) {
    const c = Math.cos(0.3), si = Math.sin(0.3), f = 2.414213562;
    const proj = [f * 480 / 640, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0002, -1, 0, 0, -20.002, 0];
    const { applyH3 } = p.win.CameraAR._logic;
    const video = p.stage().querySelector('.cam-video'), anchor = p.stage().querySelector('.cam-anchor');
    const cen = (q) => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
    const pose = (i) => {
        const t = i / 30;
        const dx = 12 * Math.sin(2 * Math.PI * 9 * t) + 18 * Math.sin(2 * Math.PI * t), dy = 10 * Math.sin(2 * Math.PI * 9 * t + 1.3);
        p.cam.onPose([c, 0, -si, 0, 0, 1, 0, 0, si, 0, c, 0, -500 + dx, -300 + dy, -1800, 1], proj, { width: 640, height: 480 });
        p.frames(1);
    };
    pose(0);
    await p.advance(400);                                       // the card glides to its pinned place
    p.frames(1);
    const out = { tracked: [], drawn: [], anchors: new Set(), warped: 0 };
    for (let i = 1; i <= 45; i++) {
        pose(i);
        const d = p.win.CameraAR._steady();
        if (/matrix3d\(/.test(video.style.transform)) out.warped++;
        out.anchors.add(anchor.style.transform);
        out.tracked.push(cen(d.q));
        out.drawn.push(cen(d.H ? d.q.map(([x, y]) => applyH3(d.H, x, y)) : d.q));
    }
    const travel = (a) => a.slice(1).reduce((s, v, i) => s + Math.hypot(v[0] - a[i][0], v[1] - a[i][1]), 0);
    return Object.assign(out, { travelTracked: travel(out.tracked), travelDrawn: travel(out.drawn) });
}

test('steady view: the card is pinned; a trembling hand leaves it, and the overlay on it, perfectly still', async () => {
    const p = await lockedWithFrames('?hold=off');
    const r = await trembleSession(p);
    assert.ok(r.travelTracked > 40, 'the card really trembles in the camera image: ' + r.travelTracked.toFixed(1) + ' px');
    assert.equal(r.warped, 45, 'the camera image is warped onto the pinned place every frame');
    assert.ok(r.travelDrawn < 0.01, `as drawn, the card does not move at all: ${r.travelDrawn.toFixed(4)} px against ${r.travelTracked.toFixed(1)} px`);
    assert.equal(r.anchors.size, 1, 'the overlay frame stays where it is: not one transform change while the hand trembles');
    const { pinQuad } = p.win.CameraAR._logic;
    const d = p.win.CameraAR._steady(), D = pinQuad(600, 400);
    for (let k = 0; k < 4; k++) assert.ok(Math.hypot(d.s[k][0] - D[k][0], d.s[k][1] - D[k][1]) < 1e-9, 'drawn on its pinned place, corner ' + k);
    assert.equal(p.state().pinned, true);
    assert.equal(p.state().steady, 'live', 'no frame from the tracker here (a stand-in): the live camera image, pinned');
    const shade = p.stage().querySelector('.cam-shade');
    assert.equal(+shade.style.opacity, p.win.CameraAR._logic.PIN_SHADE, 'the camera image round the card is covered');
    // The shade's box a pixel inside the card's place, so no hairline of the camera image shows along the card's edge.
    const xs = D.map((q) => q[0]), ys = D.map((q) => q[1]);
    const box = [shade.style.left, shade.style.top, shade.style.width, shade.style.height].map(parseFloat);
    const want = [Math.min(...xs) + 1, Math.min(...ys) + 1, Math.max(...xs) - Math.min(...xs) - 2, Math.max(...ys) - Math.min(...ys) - 2];
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(box[k] - want[k]) < 1e-6, `shade box ${['left', 'top', 'width', 'height'][k]}: ${box[k]} against ${want[k]}`);
    // Lost: the search shows the camera image as it is, the pin easing back
    // over a quarter of a second instead of snapping.
    p.cam.events.lost();
    p.frames(1);
    const video = p.stage().querySelector('.cam-video');
    assert.match(video.style.transform, /matrix3d\(/, 'at the loss the warp is still on (it eases out)');
    await p.advance(300);
    p.frames(2);
    assert.equal(video.style.transform, '', 'then the camera image as it is');
    assert.equal(shade.style.opacity, '0', 'and no shade');
    assert.equal(p.state().pinned, false);
});

// The hold: keeping the camera on the
// card the whole time was tiring. Once found, the card stays on the screen.
test('the hold: a short loss changes nothing; a lasting one keeps the card in its place, drawn from its picture, its clues on it; found again, it is live', async () => {
    const p = await lockedWithFrames();
    await trembleSession(p);
    const stage = p.stage(), caption = () => stage.querySelector('.cam-caption').textContent;
    const anchor = stage.querySelector('.cam-anchor'), video = stage.querySelector('.cam-video'), shade = stage.querySelector('.cam-shade');
    assert.equal(p.state().hold, true, 'on as shipped');
    assert.equal(p.state().pinned, true);
    const placed = anchor.style.transform;
    assert.match(placed, /matrix3d\(/);
    const { LOSS_GRACE_MS, HOLD_TELL_MS, PIN_SHADE } = p.win.CameraAR._logic;
    await p.advance(2000);                                      // the lock's own line has gone
    p.frames(1);
    assert.equal(caption(), '');

    // Lost for a moment: nothing changes, not even the line.
    p.cam.events.lost();
    p.frames(2);
    assert.equal(p.state().held, false, 'not held yet');
    assert.equal(p.state().pinned, true, 'still pinned');
    assert.equal(p.S.root.style.visibility, '', 'the clues stay');
    assert.match(video.style.transform, /matrix3d\(/, 'the last frame stays warped onto the card');
    assert.equal(caption(), '');
    p.cam.events.found();
    await p.advance(LOSS_GRACE_MS + 100);
    p.frames(2);
    assert.equal(p.state().held, false, 'found within the grace: never held');
    assert.equal(p.state().session, 'locked');

    // Lost for good: the card stays, drawn from its picture.
    p.cam.events.lost();
    await p.advance(LOSS_GRACE_MS + 10);
    p.frames(3);
    assert.equal(p.state().held, true, 'held');
    assert.ok(stage.classList.contains('is-held') && !stage.classList.contains('is-scanning'), 'the card\'s picture, no search');
    assert.equal(p.S.root.style.visibility, '', 'the clues stay on it');
    assert.equal(anchor.style.transform, placed, 'in the very place it was pinned');
    assert.equal(+shade.style.opacity, PIN_SHADE, 'the shade stays round it');
    assert.equal(p.state().pinned, true);
    assert.equal(caption(), 'The card stays on the screen: you can move the phone.');
    await p.advance(HOLD_TELL_MS + 10);
    assert.equal(caption(), '', 'the line goes after a few seconds');

    // A clue opened and closed while held: the card stays.
    const [a] = p.S.faults;
    p.win.AROverlay.cameraPin(a.id);
    p.frames(30);
    assert.ok(p.state().zoom > 1.5, 'the clue zooms on the held card');
    stage.querySelector('.cam-out').click();
    p.frames(60);
    assert.equal(p.state().zoom, 1);
    assert.equal(p.state().held, true, 'closing the clue keeps the card');
    assert.equal(p.S.root.style.visibility, '');
    assert.ok(!stage.classList.contains('is-scanning'));
    await p.advance(60000);
    p.frames(2);
    assert.equal(p.state().held, true, 'however long the card is away');
    assert.equal(p.notice(), null);

    // Found again: live, in the same place.
    p.cam.events.found();
    assert.equal(p.state().held, false, 'live');
    await trembleSession(p);
    assert.equal(anchor.style.transform, placed, 'the card did not move');
    assert.equal(p.state().steady, 'live');

    // Lost again: held again, without the line this time.
    p.cam.events.lost();
    await p.advance(LOSS_GRACE_MS + 10);
    p.frames(2);
    assert.equal(p.state().held, true);
    assert.equal(caption(), '', 'the line shows the first time only');
    assert.equal(p.fallbackEvents().length, 0, 'none of it is a fallback');
});

test('the hold: a turned phone keeps the card held, in its place on the turned screen, until the card is found again', async () => {
    const p = await lockedWithFrames();
    p.win.CameraAR._deps.attachVideo = (v) => { v.width = v.videoWidth; v.height = v.videoHeight; return Promise.resolve(); };
    await trembleSession(p);
    const stage = p.stage(), video = stage.querySelector('.cam-video'), anchor = stage.querySelector('.cam-anchor');
    video.videoWidth = 480; video.videoHeight = 640;      // the phone turns upright
    p.frames(1);
    assert.equal(p.cam.stopped, 1, 'the old tracker stops at once');
    assert.equal(p.state().held, true, 'the card stays, held');
    assert.equal(p.S.root.style.visibility, '', 'with its clues');
    p.frames(2);
    const { pinQuad, homography, h3, css3d, FRAME } = p.win.CameraAR._logic;
    const D = pinQuad(stage.clientWidth, stage.clientHeight);
    const want = css3d(h3(homography([[0, 0], [FRAME.width, 0], [FRAME.width, FRAME.height], [0, FRAME.height]], D)));
    assert.equal(anchor.style.transform, want, 'in its pinned place on the screen as it is now');
    await p.advance(700);
    p.frames(1);
    assert.equal(p.cam.tracked.length, 2, 'the tracker restarted');
    assert.equal(p.state().held, true, 'still held while the camera looks');
    p.cam.events.found();
    assert.equal(p.state().held, false, 'found: live again');
    assert.equal(p.state().session, 'locked');
    assert.equal(p.fallbackEvents().length, 0);
});

// How much of each station's camera
// view was live AR, and how much the card was held on the screen.
test('ar_camera_time: the visit\'s time live and held, counted by screen frames, reported once when the view ends', async () => {
    const p = await lockedWithFrames();
    await trembleSession(p);                                     // the card live, frame after frame
    const live = p.state().times.live;
    assert.ok(live > 0.5 && p.state().times.held === 0, 'live: ' + JSON.stringify(p.state().times));
    p.cam.events.lost();
    await p.advance(p.win.CameraAR._logic.LOSS_GRACE_MS + 10);  // no frames meanwhile: no time
    p.frames(100);                                                // 1.6 s of frames, held
    const t = p.state().times;
    assert.ok(Math.abs(t.held - 1.6) < 0.05, 'held: ' + t.held);
    assert.equal(t.live, live, 'held time is not live time');
    const times = () => p.win.LA.events.filter((e) => e.n === 'ar_camera_time').map((e) => e.d);
    assert.equal(times().length, 0, 'nothing logged while the view is on');
    await p.enter('hvac-refrigeration-01', 1);                    // the next station
    assert.equal(times().length, 1, 'one report when the view ends');
    const d = times()[0];
    assert.equal(d.scenario, 'hvac-refrigeration-01');
    assert.equal(d.location, 0);
    assert.equal(d.final, true);
    assert.ok(Math.abs(d.live_s - live) < 0.11 && Math.abs(d.held_s - t.held) < 0.11, JSON.stringify(d));
    assert.ok(typeof d.visit === 'string' && d.visit.length > 3, 'the visit has an id');
    // A station that never showed the camera view reports nothing.
    await p.enter('hvac-refrigeration-01', 0);
    assert.equal(times().length, 1, 'no time, no report');
});

// With the live picture (DEPTH-ALL): of the visit's time, the seconds the 3D
// room was shown, and of those the seconds it was cut from the camera's picture.
test('ar_camera_time: the seconds the 3D room was shown, and of those cut from the camera\'s picture', async () => {
    const room = { on: true, mix: 1 };
    const p = await lockedWithFrames('', (pg) => {
        pg.win.ARDepth = { attach: () => ({ frame() {}, found() {}, setLang() {}, destroy() {}, state() { return { on: room.on }; }, shown() { return { on: room.on, mix: room.mix }; } }) };
    });
    await trembleSession(p);                                     // live, the room cut from the camera
    let t = p.state().times;
    assert.ok(t.room > 0.5 && Math.abs(t.room - t.live) < 0.11, 'the room the whole live time: ' + JSON.stringify(t));
    assert.ok(Math.abs(t.picture - t.room) < 0.11, 'and cut from the camera\'s picture');
    room.mix = 0;                                                 // the drawn room (a slow phone, or held)
    p.frames(60);
    const t2 = p.state().times;
    assert.ok(t2.room > t.room + 0.8, 'the room still counts');
    assert.equal(t2.picture, t.picture, 'the picture does not');
    room.on = false;                                              // the room off (too slow)
    p.frames(60);
    assert.equal(p.state().times.room, t2.room, 'no room, no room time');
    await p.enter('hvac-refrigeration-01', 1);
    const d = p.win.LA.events.filter((e) => e.n === 'ar_camera_time').map((e) => e.d)[0];
    assert.ok(Math.abs(d.room_s - t2.room) < 0.11 && Math.abs(d.picture_s - t.picture) < 0.11, JSON.stringify(d));
    assert.ok(d.picture_s <= d.room_s && d.room_s <= d.live_s + d.held_s + d.search_s + 0.05, 'each a share of the one before');
    assert.equal(d.tapped_3d, false, 'a room without the page-wide tap reading: not tapped');
});

// The 3D models and the tilt (MODELS-3D): of the room's time, the seconds its
// parts were drawn as their models and turned by the motion sensors, and
// whether "Tap to see in 3D" was tapped on the page.
test('ar_camera_time: the seconds the 3D models showed and the motion sensors turned the room, and the 3D tap', async () => {
    const room = { on: true, mix: 0, models: false, tilt: false };
    let tapped = false;
    const p = await lockedWithFrames('', (pg) => {
        pg.win.ARDepth = { tapped: () => tapped, attach: () => ({ frame() {}, found() {}, setLang() {}, destroy() {}, state() { return { on: room.on }; }, shown() { return Object.assign({}, room); } }) };
    });
    await trembleSession(p);                                     // the room, flat and still: no tap yet, no sensors
    const t = p.state().times;
    assert.ok(t.room > 0.5 && t.models === 0 && t.tilt === 0, JSON.stringify(t));
    tapped = true; room.models = true; room.tilt = true;         // tapped: the models, and the sensors report
    p.frames(60);
    const t2 = p.state().times;
    assert.ok(t2.models > 0.8 && Math.abs(t2.models - (t2.room - t.room)) < 0.11, 'the models count from the tap: ' + JSON.stringify(t2));
    assert.ok(Math.abs(t2.tilt - t2.models) < 0.11, 'and the tilt with them');
    room.on = false;                                              // the room off (too slow): nothing more counts
    p.frames(60);
    assert.equal(p.state().times.models, t2.models);
    assert.equal(p.state().times.tilt, t2.tilt);
    await p.enter('hvac-refrigeration-01', 1);
    const d = p.win.LA.events.filter((e) => e.n === 'ar_camera_time').map((e) => e.d)[0];
    assert.ok(Math.abs(d.models_s - t2.models) < 0.11 && Math.abs(d.tilt_s - t2.tilt) < 0.11, JSON.stringify(d));
    assert.equal(d.tapped_3d, true);
    assert.ok(d.models_s <= d.room_s && d.tilt_s <= d.room_s, 'each a share of the room\'s time');
});

// The 3D room cut from the camera's picture of the card. Every point of the art lands where the camera saw it.
test('the art to the camera frame it was seen in: the homography the 3D room cuts its layers with', () => {
    const p = page();
    const { artToFrame, projectArt, applyH } = p.win.CameraAR._logic;
    const c = Math.cos(0.3), si = Math.sin(0.3), f = 2.414213562;
    const world = [c, 0, -si, 0, 0, 1, 0, 0, si, 0, c, 0, -500, -300, -1800, 1];
    const proj = [f * 480 / 640, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0002, -1, 0, 0, -20.002, 0];
    const h = artToFrame({ world, proj, input: { width: 640, height: 480 } });
    assert.equal(h.length, 8, 'eight numbers');
    for (const [u, v] of [[0, 0], [1200, 0], [1200, 800], [0, 800], [600, 400], [300, 650], [1100, 90]]) {
        const want = projectArt(u, v, world, proj, 640, 480), got = applyH(h, u, v);
        assert.ok(Math.abs(got.x - want.x) < 1e-6 && Math.abs(got.y - want.y) < 1e-6, `${u},${v}: ${got.x},${got.y} against ${want.x},${want.y}`);
    }
});

test('ar_overlay_activated says whether the camera view keeps the card (the CAMERA-HOLD seam reads it)', async () => {
    const act = (p) => p.win.LA.events.filter((e) => e.n === 'ar_overlay_activated').map((e) => e.d);
    const on = page();
    await on.enter('hvac-refrigeration-01', 0);
    assert.equal(act(on).at(-1).view, 'camera');
    assert.equal(act(on).at(-1).hold, true, 'kept once found');
    const off = page();
    off.win.location.search = '?scenario=hvac-refrigeration-01&location=0&hold=off';
    await off.enter('hvac-refrigeration-01', 0);
    assert.equal(act(off).at(-1).hold, false, '?hold=off');
    const screen = page({ role: 'teacher' });
    await screen.enter('hvac-refrigeration-01', 0);
    assert.equal(act(screen).at(-1).view, 'screen');
    assert.equal(act(screen).at(-1).hold, false, 'the screen view has none');
});

test('steady view: ?steady=off keeps the view exactly as before (plain cover, no warp, the overlay on the card as seen)', async () => {
    const p = page();
    p.win.location.search = '?scenario=hvac-refrigeration-01&steady=off';
    const raf = [];
    let t = 1000;
    p.win.requestAnimationFrame = (f) => { raf.push(f); return raf.length; };
    await p.enter('hvac-refrigeration-01', 0);
    p.S.root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400 });
    p.win.AROverlay.setLang('en');
    const video = p.stage().querySelector('.cam-video');
    video.videoWidth = 640; video.videoHeight = 480;
    p.cam.events.found();
    p.frames = (n) => { for (let i = 0; i < n; i++) { t += 16; raf.splice(0).forEach((fn) => fn(t)); } };
    const r = await trembleSession(p);
    assert.equal(r.warped, 0, 'no warp');
    assert.ok(Math.abs(r.travelDrawn - r.travelTracked) < 1e-6, 'the card is drawn where the camera sees it');
    assert.ok(r.anchors.size > 20, 'the overlay follows the card as the camera sees it');
    assert.equal(video.style.width, '600px', 'the camera image at plain cover (600 px for 640 x 480 on a 600 x 400 stage)');
    assert.equal(p.win.CameraAR.state().steady, 'off');
    assert.equal(p.win.CameraAR.state().pinned, false);
});

// ── lively clues (js/ar-lively.js) ──────────────────────────────────────────
// The condenser unit (hvac-refrigeration-01, location 1) was the prototype,
// in the camera demo only. Every station's lively block is now opened to
// students too (seam LIVELY-ALL),
// in the camera view; the screen view never has them.
const demoTab = (p) => {
    p.win.sessionStorage.setItem('marsvet-demo-mode', '1');
    p.win.sessionStorage.setItem('marsvet-camera-demo', '1');
};
const lively = (p, kind) => (p.S.root ? p.S.root.querySelector('.arov-lv-' + kind) : null);
const shownLively = (p, kind) => { const n = lively(p, kind); return n ? +(n.getAttribute('opacity') || 0) : null; };
async function liveAt(p, scenarioId, index) {
    await p.enter(scenarioId, index);
    inCamera(p);
    p.cam.events.found();
    p.S.settled = true;                                       // the scan-in has played
    p.win.AROverlay._seek(p.S.duration - 1);                  // the live card
}
const faultsById = (p) => Object.fromEntries(p.S.faults.map((f) => [f.id, f]));

// The camera centres a reading on this point in the card's 1200 by 800 space.
function readingCentre(f) {
    const style = (f.dom.data || f.dom.gauge).style;
    return { x: parseFloat(style.left) * 12, y: parseFloat(style.top) * 8 };
}

test('the freezer readings leave the alarm log, shelves and meltwater visible', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-02', 0);
    const f = faultsById(p);
    const temp = readingCentre(f.freezer_temp_critical);
    const dry = readingCentre(f.dry_evaporator_coils);
    const stock = readingCentre(f.thawed_inventory_damage);
    const water = readingCentre(f.floor_water_evidence);
    const log = readingCentre(f.alarm_timeline_placard);
    assert.ok(temp.y - 46 > 230, 'below the display and the whole-card button');
    assert.ok(dry.y + 38 < 142, 'above the evaporator');
    assert.ok(stock.x > 770 && stock.y < 630, 'away from the pool');
    assert.ok(water.y - 40 > 705 && water.y + 40 < 800);
    assert.ok(log.x > 240 && log.y - 52 > 444, 'comparison fits below the log');
});

test('the E07 time and K2 stay clear of the numbers and the maintenance record', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-02', 1);
    const f = faultsById(p);
    const code = readingCentre(f.error_code_e07);
    const k2 = readingCentre(f.burnt_contactor);
    const log = readingCentre(f.maintenance_log_overdue);
    const oil = readingCentre(f.low_oil_sight_glass);
    const amps = readingCentre(f.silent_compressor);
    assert.ok(code.x > 280 && code.y + 55 < 320, 'open comparison above the display');
    assert.ok(k2.y + 90 < log.y && log.x < 970, 'separate readings inside the right edge');
    assert.ok(oil.x - 175 > 750 && oil.y > 690, 'clear of the drop');
    assert.ok(amps.x + 210 < 730 && Math.abs(amps.x - oil.x) > 400, 'clear of the low oil reading');
});

test('the technician comparisons fit beside the form and leave the measured gap visible', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-03', 0);
    const f = faultsById(p);
    const form = readingCentre(f.tech_install_records);
    const gap = readingCentre(f.wall_extension_blockage);
    const heat = readingCentre(f.thermal_camera_scan);
    const checklist = readingCentre(f.blank_limitation_fields);
    const call = readingCentre(f.phone_recording_excerpt);
    assert.ok(form.x > 330 && form.y < 510 && checklist.x > 265, 'the longer comparisons fit at the left');
    assert.ok(gap.y - 56 > 549 && gap.x - heat.x > 290, 'measuring ticks and exhaust temperature both visible');
    assert.ok(call.x < 790 && call.x - 212 > 320, 'beside the tablet');
});

test('the customer readings fit and reveal the diary, promise and statement', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-03', 1);
    const f = faultsById(p);
    const diary = readingCentre(f.customer_temp_diary);
    const mail = readingCentre(f.salesperson_email_promise);
    const note = readingCentre(f.neighbor_heat_testimony);
    const law = readingCentre(f.consumer_law_printout);
    const calls = readingCentre(f.service_call_history);
    assert.ok(diary.y > 705 && diary.y < 755);
    assert.ok(mail.x > 280 && mail.x < 400 && mail.y + 52 < 290);
    assert.ok(note.x < 640 && note.y + 52 < 160);
    assert.ok(law.x < 950 && law.y - 52 > 676);
    assert.ok(calls.x > 500 && calls.x < 800 && calls.y - 50 > 445);
});

test('the rooftop comparisons fit above the first two units and beside the materials', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-04', 0);
    const f = faultsById(p);
    const first = readingCentre(f.hvac04_odu1_ready);
    const second = readingCentre(f.hvac04_odu2_breaker_wait);
    const stock = readingCentre(f.hvac04_materials_low);
    assert.ok(first.x > 285 && first.x < 385 && first.y + 60 < 230);
    assert.ok(second.x > 480 && second.x < 655 && second.y + 60 < 350);
    assert.ok(stock.x > 790 && stock.y - 60 > 580 && stock.y + 60 < 757);
});

test('the hotel room comparisons fit between the doors, directory, tray and toolbox', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-04', 1);
    const f = faultsById(p);
    const drain = readingCentre(f.hvac04_room105_drain);
    const fittings = readingCentre(f.hvac04_room207_parts);
    const sign = readingCentre(f.hvac04_floor3_available);
    const tools = readingCentre(f.hvac04_tools_location);
    assert.ok(drain.x > 310 && drain.x < 495 && drain.y + 60 < 575);
    assert.ok(fittings.x < 695 && fittings.y - 60 > 322 && fittings.y < 400);
    assert.ok(sign.x < 955 && sign.y - 60 > 398);
    assert.ok(tools.x > 460 && tools.x < 690 && tools.y < 680);
});

test('the restaurant references switch language and the comparisons leave both valve cards clear', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-05', 0);
    const f = faultsById(p);
    const dial = f.hvac05_suction_pressure_low;
    const temp = f.hvac05_temp_climbing;
    const chip = (item) => item.dom.gauge.querySelector('.chip').innerHTML;
    assert.equal(chip(dial), 'NORMAL<br>2–3 bar');
    assert.equal(chip(temp), 'TARGET<br>0–4°C');
    p.win.AROverlay.setLang('el');
    assert.equal(chip(dial), 'ΦΥΣΙΟΛ.<br>2–3 bar');
    assert.equal(chip(temp), 'ΣΤΟΧΟΣ<br>0–4°C');
    const spare = readingCentre(f.hvac05_substitute_valve_van);
    const marks = readingCentre(f.hvac05_previous_repair_marks);
    assert.ok(spare.x < 934 && spare.y > 702);
    assert.ok(marks.x < 805 && marks.y > 432 && marks.y < 565);
    assert.ok(readingCentre(dial).y > 710 && readingCentre(dial).y < 755);
    assert.ok(readingCentre(temp).y + 60 < 180);
});

test('the repair temperatures and contract fit in Greek without covering the report number', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-05', 1);
    const f = faultsById(p);
    const hot = readingCentre(f.hvac05_compressor_strain);
    const job = readingCentre(f.hvac05_catering_contract);
    const blank = readingCentre(f.hvac05_service_report_blank);
    const product = f.hvac05_product_temp_12c;
    p.win.AROverlay.setLang('el');
    assert.equal(product.dom.gauge.querySelector('.chip').innerHTML, 'ΑΣΦΑΛΕΣ<br>< 4°C');
    assert.ok(hot.x < 920 && hot.y < 430);
    assert.ok(job.x > 269 && job.x < 425 && job.y > 685);
    assert.ok(blank.y < 443 && Math.abs(blank.x - hot.x) > 283);
});

test('the server room readings leave the estimate, the temperature and both placards in view', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-06', 0);
    const f = faultsById(p);
    const flow = readingCentre(f.hvac06_cable_tray_crossing);
    const map = readingCentre(f.hvac06_cfd_thermal_data);
    const cost = readingCentre(f.hvac06_electrical_cost_sheet);
    const load = readingCentre(f.hvac06_ceiling_load_rating);
    const clause = readingCentre(f.hvac06_pue_penalty_clause);
    assert.ok(flow.y > 400 && flow.y < 555);
    assert.ok(map.y + 62 < 510);
    assert.ok(cost.y + 55 < 560 && cost.x < 935);
    assert.ok(load.y > 285 && load.x < 941);
    assert.ok(clause.y > 285 && clause.x > 279);
});

test('the electrical room comparisons leave the pipe, Gantt chart and PUE screen visible', async () => {
    const p = page({ condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-06', 1);
    const f = faultsById(p);
    const pipe = readingCentre(f.hvac06_pipe_route_conflict);
    const duct = readingCentre(f.hvac06_duct_modification_results);
    const gantt = readingCentre(f.hvac06_parallel_schedule);
    const pue = readingCentre(f.hvac06_hybrid_pue_projection);
    assert.ok(pipe.y > 386 && pipe.y < 512);
    assert.ok(duct.x < 924 && duct.y + 48 < 550);
    assert.ok(gantt.y > 285 && gantt.y + 65 < duct.y);
    assert.ok(pue.x > 260 && pue.y > 285);
});

test('the hidden report button takes no space beside the condenser intake', async () => {
    const p = page({ role: 'critic' });
    await liveAt(p, 'hvac-refrigeration-01', 1);
    assert.equal(p.S.suppressCallout, true);
    assert.equal(p.S.dom.cta.style.display, 'none');
});

test('the pressure reference switches language with the other readings', async () => {
    const p = page();
    await liveAt(p, 'hvac-refrigeration-01', 1);
    const chip = faultsById(p).elevated_high_pressure.dom.gauge.querySelector('.chip');
    p.win.AROverlay.setLang('el');
    assert.equal(chip.innerHTML, 'ΦΥΣΙΟΛ.<br>16–18 bar');
    p.win.AROverlay.setLang('en');
    assert.equal(chip.innerHTML, 'NORMAL<br>16–18 bar');
});

test('the condenser labels clear the dial, the intake and the service stamp', async () => {
    const p = page({ role: 'critic', condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-01', 1);
    const f = faultsById(p);
    const gauge = readingCentre(f.elevated_high_pressure);
    const fins = readingCentre(f.dirty_condenser_coils);
    const intake = readingCentre(f.blocked_air_intake);
    const service = readingCentre(f.service_history_gap);
    assert.ok(gauge.y - 46 > 603 && gauge.x + 230 < 940, 'the phone readout clears the dial');
    assert.ok(Math.abs(fins.y - gauge.y) > 84, 'the fins label leaves the pressure legible');
    assert.ok(intake.y < 680 && Math.abs(intake.y - fins.y) > 74, 'the intake comparison fits above the grille');
    const compressor = readingCentre(f.laboured_compressor);
    assert.ok(compressor.y < 552 && intake.y + 74 < compressor.y);
    assert.ok(service.y < 745 && service.x + 185 < 940, 'room to the left of the stamped record');
});

test('the cooler comparisons leave the threshold and its ripple visible', async () => {
    const p = page({ role: 'narrator', condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'hvac-refrigeration-01', 0);
    const { door_propping_evidence: water, worn_door_gasket: seal } = faultsById(p);
    assert.ok(readingCentre(water).x - 200 > water.anchor.x + 60);
    assert.ok(readingCentre(seal).y + 60 < 550, 'clear of both door numbers');
});

test('the office readings clear the two rows of licences and the watering log', async () => {
    const p = page({ role: 'recorder', condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'week0-ministry-01', 0);
    const { licence_wall: wall, ministry_plant: plant } = faultsById(p);
    const frame = readingCentre(wall), water = readingCentre(plant);
    assert.ok(frame.y + 48 < 128, 'the open reading clears the top of the board');
    assert.ok(frame.x >= 275 && water.x >= 230, 'room to the left for the Greek comparison');
    assert.ok(water.y - 40 > 700 && water.y + 40 < 800, 'the reading fits below the log');
});

test('the bell and ticket readings fit beside the sign and dispenser', async () => {
    const p = page({ role: 'narrator', condition: 'AR_SYMMETRIC' });
    await liveAt(p, 'week0-ministry-01', 1);
    const label = readingCentre(faultsById(p).complaints_bell);
    assert.ok(label.y + 48 < 204, 'the sign starts at y 204');
    assert.ok(label.x >= 340, 'the comparison clears the left edge');
    const ticket = readingCentre(faultsById(p).queue_dispenser);
    assert.ok(ticket.x + 242 < 1200, 'the Greek comparison clears the right edge');
});

test('lively clues: the condenser card\'s parts move for a student and in a camera-demo tab', async () => {
    const student = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    await liveAt(student, 'hvac-refrigeration-01', 1);
    assert.ok(student.S.lively, 'a student: lively (LIVELY-ALL)');
    assert.deepEqual([...student.S.lively.kinds].sort(), ['debris', 'dial', 'dust', 'stamp', 'strain']);
    assert.ok(student.S.faults.every((f) => shownOf(f) > 0), 'the clues play on the card as before');

    const demo = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    demoTab(demo);
    await liveAt(demo, 'hvac-refrigeration-01', 1);
    assert.ok(demo.S.lively, 'the camera demo: lively');
    assert.deepEqual([...demo.S.lively.kinds].sort(), ['debris', 'dial', 'dust', 'stamp', 'strain'], 'one for each of the station\'s clues');
    for (const kind of ['fan', 'dial', 'dust', 'debris', 'strain']) assert.ok(shownLively(demo, kind) > 0, kind + ' on the card');
    // The ordinary augmentation steps aside where a lively one takes its
    // place; the gauge keeps its readout, every clue its reading.
    const F = faultsById(demo);
    assert.equal(F.dirty_condenser_coils.dom.mark.getAttribute('display'), 'none');
    assert.equal(F.laboured_compressor.dom.mark.getAttribute('display'), 'none');
    assert.equal(F.service_history_gap.dom.mark.getAttribute('display'), 'none');
    assert.equal(F.blocked_air_intake.dom.shimmer[0].getAttribute('display'), 'none');
    assert.notEqual(F.elevated_high_pressure.dom.gauge.style.display, 'none', 'the gauge keeps its readout');
    for (const id of ['dirty_condenser_coils', 'blocked_air_intake', 'laboured_compressor', 'service_history_gap']) {
        assert.ok(F[id].dom.data && F[id].dom.data.style.display !== 'none' && +F[id].dom.data.style.opacity === 1, id + ' keeps its reading');
    }
    // It moves: the fan turns, the stamp lands.
    const fanTurn = () => lively(demo, 'fan').children[1].children[0].getAttribute('transform');
    const a0 = fanTurn();
    assert.equal(shownLively(demo, 'stamp'), 0, 'the stamp has not landed yet');
    await demo.advance(700);
    demo.win.AROverlay._seek(demo.S.duration - 1);
    assert.notEqual(fanTurn(), a0, 'the fan turns');
    assert.ok(shownLively(demo, 'stamp') > 0.8, 'the stamp has landed');
    // Leaving the station takes them with it.
    demo.win.AROverlay.deactivate();
    assert.equal(demo.S.lively, null);
});

// The training scenario's two stations, and every other station, come alive
// for students too.
test('a student sees each station come alive, Week 0 and the regular ones; the activation says which', async () => {
    const lv = (p) => p.win.LA.events.filter((e) => e.n === 'ar_overlay_activated').map((e) => e.d.lively);
    for (const [index, kinds] of [[0, ['count', 'count', 'screen', 'slot']], [1, ['count', 'glint', 'loupe', 'ticket']]]) {
        // Every role sees every Week 0 clue (the training rule; the scene
        // viewer's own visibility, which this harness takes as the arm).
        const p = page({ host: 'ar-vet.web.app', role: 'navigator', condition: 'AR_SYMMETRIC' });
        await liveAt(p, 'week0-ministry-01', index);
        assert.ok(p.S.lively, 'Week 0 station ' + (index + 1) + ': lively for a student');
        assert.deepEqual([...p.S.lively.kinds].sort(), kinds);
        assert.deepEqual(lv(p), [true], 'ar_overlay_activated says the lively clues ran');
        await p.advance(1500);
        p.win.AROverlay._seek(p.S.duration - 1);
        for (const k of kinds) assert.ok(shownLively(p, k) > 0, k + ' on the card');
    }
    // A regular station, the walk-in cooler, comes alive too (LIVELY-ALL).
    const reg = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    await liveAt(reg, 'hvac-refrigeration-01', 0);
    assert.ok(reg.S.lively, 'a regular station: lively for a student');
    assert.deepEqual(lv(reg), [true]);
    // ?lively=off turns them off at Week 0 too; the screen view never has them.
    const off = page({ host: 'ar-vet.web.app' });
    off.win.location.search = '?scenario=week0-ministry-01&location=0&lively=off';
    await liveAt(off, 'week0-ministry-01', 0);
    assert.equal(off.S.lively, null);
    const screen = page({ host: 'ar-vet.web.app' });
    screen.cam.present = false;
    await screen.enter('week0-ministry-01', 0);
    await screen.advance(1);
    onScreen(screen);
    assert.equal(screen.S.lively, null);
    assert.deepEqual(lv(screen).slice(-1), [false], 'the screen view: none');
});

test('lively clues follow the overlay\'s rules: the role\'s clues, an open clue alone, the language, reduced motion; never the screen view or ?lively=off', async () => {
    // A navigator (asymmetric arm) does not see the service record: no stamp.
    const nav = page({ host: 'ar-vet.web.app', role: 'navigator' });
    demoTab(nav);
    await liveAt(nav, 'hvac-refrigeration-01', 1);
    assert.ok(!nav.S.faults.some((f) => f.id === 'service_history_gap'), 'the navigator\'s clues');
    assert.equal(lively(nav, 'stamp'), null, 'no stamp for a clue the role does not see');
    assert.ok(lively(nav, 'fan'), 'the fan is the card\'s own, every role\'s');

    // An open clue shows its own lively part alone.
    const p = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    demoTab(p);
    await liveAt(p, 'hvac-refrigeration-01', 1);
    p.win.AROverlay.cameraPin('elevated_high_pressure');
    assert.ok(shownLively(p, 'dial') > 0, 'the open clue');
    for (const kind of ['dust', 'debris', 'strain', 'stamp']) assert.equal(shownLively(p, kind), 0, kind + ' steps back');
    p.win.AROverlay.cameraPin(null);
    for (const kind of ['dial', 'dust', 'debris', 'strain']) assert.ok(shownLively(p, kind) > 0, kind + ' is back on the live card');
    // The stamp reads the clue's own tag, in the student's language.
    const stampText = () => lively(p, 'stamp').querySelectorAll('text').map((t) => t.textContent);
    assert.deepEqual(stampText(), ['OVERDUE', '5 MO']);
    p.win.AROverlay.setLang('el');
    assert.deepEqual(stampText(), ['ΕΚΠΡΟΘΕΣΜΟ', '5 Μ.']);

    // Reduced motion: still poses, and the fan stays the print's own.
    const still = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    demoTab(still);
    still.win.matchMedia = () => ({ matches: true });
    await still.enter('hvac-refrigeration-01', 1);
    still.cam.events.found();
    assert.ok(still.S.lively);
    assert.equal(shownLively(still, 'fan'), 0, 'no spinning fan');
    assert.ok(shownLively(still, 'stamp') > 0.8, 'the stamp already on the record');
    assert.equal(lively(still, 'dial').children[3].children[0].getAttribute('transform'), 'rotate(333)', 'the needle on 22 bar');

    // The screen view (here, no camera) and the demo's menu turned off draw none.
    const screen = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    demoTab(screen);
    screen.cam.present = false;
    await screen.enter('hvac-refrigeration-01', 1);
    await screen.advance(1);
    onScreen(screen);
    assert.equal(screen.S.lively, null, 'the screen view: nothing lively');
    assert.equal(screen.S.root.querySelectorAll('.arov-lv').length, 0);

    const off = page({ host: 'ar-vet.web.app', role: 'critic', condition: 'AR_SYMMETRIC' });
    demoTab(off);
    off.win.location.search = '?scenario=hvac-refrigeration-01&location=1&lively=off';
    await liveAt(off, 'hvac-refrigeration-01', 1);
    assert.equal(off.S.lively, null, 'the demo\'s menu off: the clues without motion');

    // Every station has a lively block now (LIVELY-ALL): the walk-in cooler's too.
    const other = page({ host: 'ar-vet.web.app' });
    demoTab(other);
    await liveAt(other, 'hvac-refrigeration-01', 0);
    assert.ok(other.S.lively, 'the walk-in cooler comes alive');
});

// ── another station's card (CARD-PICTURES) ─────────────────────────────────
// The camera knows the scenario's other stations' cards, and in the camera
// demo every station's (assets/mind/manifest.json). One in view is never
// drawn on: in class the line says whose card it is, and the 10-s rule waits
// while it is in view; in the camera demo it opens that station.
const MANIFEST = JSON.parse(read('ar-app/assets/mind/manifest.json'));
const withCards = (p) => {
    p.win.fetch = (url) => (url === 'assets/mind/manifest.json'
        ? Promise.resolve({ ok: true, json: () => Promise.resolve(MANIFEST) })
        : Promise.reject(new Error('no ' + url)));
    return p;
};
const COOLER = 'hvac-refrigeration-01_walk_in_cooler', CONDENSER = 'hvac-refrigeration-01_condenser_unit';
// Values made in the page's realm, as this realm's plain values.
const plain = (x) => JSON.parse(JSON.stringify(x));

test('another station\'s card in class: named, never drawn on, logged once; the 10-s rule waits while it is in view', async () => {
    const p = withCards(page());
    await p.enter('hvac-refrigeration-01', 0);                // the walk-in cooler, Station 1
    inCamera(p);
    assert.equal(p.caption(), 'Point at the station card');
    await p.advance(6000);
    p.cam.events.other(CONDENSER);
    assert.equal(p.caption(), 'The card in the camera is for Station 2. Your team is at Station 1.');
    assert.equal(p.S.root.style.visibility, 'hidden', 'nothing is drawn on another station\'s card');
    assert.equal(p.win.CameraAR.state().otherCard, CONDENSER);
    assert.equal(p.win.CameraAR.state().session, 'searching');
    assert.deepEqual(p.otherEvents(), [{ scenario: 'hvac-refrigeration-01', location: 0, role: 'navigator',
        card_scenario: 'hvac-refrigeration-01', card_location: 1 }]);
    p.cam.events.other(CONDENSER);                            // the same sighting goes on
    assert.equal(p.otherEvents().length, 1, 'one event per sighting');
    await p.advance(30000);
    inCamera(p);
    assert.equal(p.fallbackEvents().length, 0, 'no fallback while the card is in view: the camera works');
    p.win.CameraAR.setLang('el');
    assert.equal(p.caption(), 'Η κάρτα στην κάμερα είναι για τον σταθμό 2. Η ομάδα σου είναι στον σταθμό 1.');
    p.win.CameraAR.setLang('en');
    assert.deepEqual(p.went, [], 'in class the station never changes');

    p.cam.events.otherLost(CONDENSER);
    assert.equal(p.caption(), 'Point at the station card', 'gone: back to the search');
    assert.equal(p.win.CameraAR.state().otherCard, null);
    await p.advance(9999);
    inCamera(p);                                              // a full 10 s again
    await p.advance(2);
    onScreen(p);
    assert.deepEqual(p.fallbackEvents().map((e) => e.d.reason), ['no_lock']);
});

test('after the first lock another card changes the line only; found again, the station\'s own card is live', async () => {
    const p = withCards(page());
    await p.enter('hvac-refrigeration-01', 1);                // the condenser, Station 2
    p.cam.events.found();
    p.cam.events.lost();
    assert.equal(p.caption(), 'Point at the station card');
    p.cam.events.other(COOLER);
    assert.equal(p.caption(), 'The card in the camera is for Station 1. Your team is at Station 2.');
    p.cam.events.otherLost(COOLER);
    assert.equal(p.caption(), 'Point at the station card');
    p.cam.events.found();
    assert.equal(p.win.CameraAR.state().session, 'locked');
    assert.equal(p.S.root.style.visibility, '', 'the station\'s own card is drawn on');
    await p.advance(60000);
    assert.equal(p.fallbackEvents().length, 0);
    assert.equal(p.otherEvents().length, 1);
});

test('a turned phone with another card in view: the line goes back to the search and the new tracker looks again', async () => {
    const raf = [];
    let t = 1000;
    const p = withCards(page());
    p.win.requestAnimationFrame = (f) => { raf.push(f); return raf.length; };
    p.win.CameraAR._deps.attachVideo = (v) => { v.width = v.videoWidth; v.height = v.videoHeight; return Promise.resolve(); };
    const frames = (n) => { for (let i = 0; i < n; i++) { t += 16; raf.splice(0).forEach((fn) => fn(t)); } };
    const video = () => p.stage().querySelector('.cam-video');
    await p.enter('hvac-refrigeration-01', 0);
    frames(1);
    // The other cards were merged with the station's own meanwhile.
    const merged = { buffer: new ArrayBuffer(4), keys: ['assets/mind/hvac-refrigeration-01_walk_in_cooler.mind', CONDENSER] };
    p.cam.opts[0].cards.onMerged(merged);
    p.cam.events.other(CONDENSER);
    assert.equal(p.caption(), 'The card in the camera is for Station 2. Your team is at Station 1.');
    video().videoWidth = 480; video().videoHeight = 640;      // the phone turns upright
    frames(1);
    assert.equal(p.cam.stopped, 1, 'the old tracker stops at once');
    assert.equal(p.win.CameraAR.state().otherCard, null, 'the stopped tracker no longer says when the card leaves');
    assert.equal(p.caption(), 'Point at the station card');
    await p.advance(700);
    frames(1);
    assert.equal(p.cam.tracked.length, 2, 'the tracker restarted');
    assert.equal(p.cam.opts[1].cards.merged, merged, 'on every card at once');
    p.cam.events.other(CONDENSER);                            // the new tracker sees it too
    assert.equal(p.caption(), 'The card in the camera is for Station 2. Your team is at Station 1.');
    assert.equal(p.otherEvents().length, 2, 'a sighting of its own');

    // The session itself.
    const { createSession } = p.win.CameraAR._logic;
    const seen = [];
    let armed = 0, ev = null;
    const s2 = createSession({
        hasCamera: () => true, openCamera: () => Promise.resolve({}), settle: () => Promise.resolve(),
        startTracking: (stream, events) => { ev = events; return Promise.resolve({ stop() {} }); },
        setTimeout: (_, ms) => { if (ms === 10000) armed += 1; return armed; }, clearTimeout() {},
        onPrompt() {}, onStarting() {}, onLive() {}, onLock() {}, onLost() {}, onFallback() {},
        onOther: (k) => seen.push('in ' + k), onOtherLost: (k) => seen.push('out ' + k),
    });
    s2.start();
    await p.flush();
    assert.equal(armed, 1, 'live: the 10-s rule runs');
    ev.other('a');
    ev.other('a');
    assert.equal(s2.other(), 'a');
    s2.restart();
    assert.deepEqual(seen, ['in a', 'out a'], 'once in, once out with the stopped tracker');
    assert.equal(s2.other(), null);
    await p.flush();
    assert.equal(armed, 2, 'the new tracker runs the 10-s rule again');
    ev.otherLost('a');
    assert.deepEqual(seen, ['in a', 'out a'], 'a card the new tracker never saw is not lost twice');
    s2.stop();
});

test('in the camera demo a card seen for 700 ms opens its station: the scenario\'s in the page, another scenario\'s as a new page', async () => {
    const p = withCards(page({ role: 'critic', condition: 'AR_SYMMETRIC' }));
    demoTab(p);
    p.win.location.search = '?scenario=hvac-refrigeration-01&location=0&role=critic&lang=en&condition=AR_SYMMETRIC&camdebug=1';
    await p.enter('hvac-refrigeration-01', 0);
    inCamera(p);
    const { OTHER_DWELL_MS } = p.win.CameraAR._logic;
    assert.equal(OTHER_DWELL_MS, 700);
    p.cam.events.other(CONDENSER);
    assert.equal(p.caption(), 'Opening the station on the card in the camera…');
    await p.advance(OTHER_DWELL_MS - 1);
    assert.deepEqual(p.went, [], 'a card glimpsed in passing opens nothing');
    await p.advance(1);
    assert.deepEqual(p.went, [1], 'the condenser, Station 2, opens in the page');
    assert.deepEqual(p.otherEvents().map((e) => [e.card_scenario, e.card_location]), [['hvac-refrigeration-01', 1]]);

    // Another scenario's card: a new page, the address's other settings kept.
    const q = withCards(page({ role: 'critic', condition: 'AR_SYMMETRIC' }));
    demoTab(q);
    q.win.location.search = '?scenario=hvac-refrigeration-01&location=0&role=critic&lang=en&condition=AR_SYMMETRIC&camdebug=1';
    await q.enter('hvac-refrigeration-01', 0);
    q.cam.events.other('tourism-04_tourism_04_loc2');
    await q.advance(OTHER_DWELL_MS);
    assert.deepEqual(q.replaced, ['scene-viewer.html?scenario=tourism-04&location=1&role=critic&lang=en&condition=AR_SYMMETRIC&camdebug=1']);
    assert.deepEqual(q.went, []);
});

test('in the camera demo a card that leaves the view before 700 ms opens nothing; leaving the station drops a pending one', async () => {
    const p = withCards(page());
    demoTab(p);
    await p.enter('hvac-refrigeration-01', 0);
    p.cam.events.other(CONDENSER);
    await p.advance(300);
    p.cam.events.otherLost(CONDENSER);
    assert.equal(p.caption(), 'Point at the station card');
    await p.advance(2000);
    assert.deepEqual(p.went, []);
    p.cam.events.other(CONDENSER);
    await p.advance(300);
    p.win.CameraAR.leave();
    await p.advance(2000);
    assert.deepEqual(p.went, [], 'the station was left first');
    assert.equal(p.otherEvents().length, 2, 'two sightings');
});

test('the cards the camera knows: the scenario\'s other stations in class, every station in the camera demo', async () => {
    const { otherCards } = page().win.CameraAR._logic;
    assert.deepEqual(plain(otherCards(MANIFEST, 'hvac-refrigeration-01', 'walk_in_cooler', false).map((t) => t.key)), [CONDENSER]);
    const all = otherCards(MANIFEST, 'hvac-refrigeration-01', 'walk_in_cooler', true);
    assert.equal(all.length, Object.keys(MANIFEST.targets).length - 1, 'every other station');
    assert.equal(all[0].key, CONDENSER, 'the scenario\'s own first');
    assert.ok(!all.some((t) => t.key === COOLER), 'never the station\'s own card');
    assert.deepEqual(plain(all[0]), { key: CONDENSER, scenarioId: 'hvac-refrigeration-01', locationId: 'condenser_unit', locationIndex: 1,
        mind: 'assets/mind/hvac-refrigeration-01_condenser_unit.mind' });
    assert.deepEqual(plain(otherCards(null, 'hvac-refrigeration-01', 'walk_in_cooler', true)), [], 'no manifest, no other card');

    // The station's tracker is asked for them (a restart: the turned phone, above).
    const p = withCards(page());
    await p.enter('hvac-refrigeration-01', 0);
    const cards = p.cam.opts[0].cards;
    assert.deepEqual(plain((await cards.list).map((t) => t.key)), [CONDENSER]);
    assert.equal(cards.merged, null, 'the first run starts on the station\'s own card alone');
    // No manifest (offline): the station's own card, as before.
    const q = page();
    await q.enter('hvac-refrigeration-01', 0);
    assert.deepEqual(plain(await q.cam.opts[0].cards.list), []);
    q.cam.events.found();
    assert.equal(q.win.CameraAR.state().session, 'locked');
});

test('MV-C-42: card fetches are bounded and merge in order even with a failed card', async () => {
    const list = Array.from({ length: 10 }, (_, i) => ({ key: String(i), mind: i }));
    const calls = [], pending = [];
    let merged;
    const start = loadFn(read('ar-app/js/camera-mode.js'), 'startMindTracking', {
        loadMindAR: async () => ({ Controller: class {
            addImageTargetsFromBuffer() { return { dimensions: [1] }; }
            dummyRun() {}
            processVideo() {}
        } }),
        fetch: async () => ({ ok: true, arrayBuffer: () => 'own' }),
        global: { fetch: (i) => new Promise((resolve) => {
            calls.push(i);
            pending.push(() => resolve({ ok: i !== 2, arrayBuffer: () => 'card' + i }));
        }) },
        searchInTurn() {}, mergeTargets: (_, buffers) => buffers,
    });
    await start({}, 'own', {}, null, { cards: { list, onMerged: (m) => { merged = m; } } });
    const size = pending.length;
    assert.ok(size === 3 || size === 4, 'first batch size ' + size);
    while (pending.length) {
        assert.ok(pending.length <= size);
        pending.splice(0).reverse().forEach((finish) => finish());
        await new Promise(setImmediate);
    }
    assert.deepEqual(calls, list.map((c) => c.mind));
    const keys = list.filter((c) => c.mind !== 2).map((c) => c.key);
    assert.deepEqual(merged.keys, ['own', ...keys]);
    assert.deepEqual(merged.buffer, ['own', ...keys.map((k) => 'card' + k)]);
});

test('the other cards join the tracker only while the station\'s own card is not live', async () => {
    const raf = [];
    let t = 1000, ready = false, swaps = 0;
    const p = withCards(page());
    p.win.requestAnimationFrame = (f) => { raf.push(f); return raf.length; };
    p.win.CameraAR._deps.startTracking = (v, url, events) => {
        p.cam.events = events;
        return Promise.resolve({ stop() {}, ready: () => ready, swap: () => { swaps += 1; ready = false; return true; }, cards: () => (swaps ? 2 : 1) });
    };
    await p.enter('hvac-refrigeration-01', 0);
    const video = p.stage().querySelector('.cam-video');
    video.videoWidth = 640; video.videoHeight = 480;
    const frames = (n) => { for (let i = 0; i < n; i++) { t += 16; raf.splice(0).forEach((fn) => fn(t)); } };
    p.cam.events.found();
    ready = true;
    frames(3);
    assert.equal(swaps, 0, 'live: the tracker is not started again');
    p.cam.events.lost();
    await p.advance(p.win.CameraAR._logic.LOSS_GRACE_MS + 10);
    frames(1);
    assert.equal(swaps, 1, 'not live: the other cards join');
    assert.equal(p.win.CameraAR.state().cards, 2);
    frames(3);
    assert.equal(swaps, 1, 'once');
});

test('the merged target list: the cards\' bytes under one list, the station\'s own first; another layout goes through MindAR\'s Compiler', () => {
    const { mergeTargets } = page().win.CameraAR._logic;
    const HEAD = [0x82, 0xa1, 0x76, 0x02, 0xa8, ...Buffer.from('dataList'), 0x91];
    const file = (...card) => new Uint8Array([...HEAD, ...card]).buffer;
    const two = new Uint8Array(mergeTargets(null, [file(0xc0), file(0x01, 0x02)]));
    assert.deepEqual([...two], [0x82, 0xa1, 0x76, 0x02, 0xa8, ...Buffer.from('dataList'), 0x92, 0xc0, 0x01, 0x02]);
    const many = new Uint8Array(mergeTargets(null, Array.from({ length: 30 }, (_, i) => file(i))));
    assert.deepEqual([...many.subarray(13, 16)], [0xdc, 0, 30], '16 cards or more: a list with a 2-byte length');
    assert.deepEqual([...many.subarray(16)], Array.from({ length: 30 }, (_, i) => i));
    // The real files have the layout the join reads.
    const real = ['hvac-refrigeration-01_walk_in_cooler', 'tourism-04_tourism_04_loc2'].map((k) => {
        const b = readFileSync(resolve(repo, 'ar-app/assets/mind/' + k + '.mind'));
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    });
    const joined = new Uint8Array(mergeTargets(null, real));
    assert.equal(joined.length, real[0].byteLength + real[1].byteLength - 14, 'one header for both');
    // Another layout: decoded and encoded again by the Compiler.
    const calls = [];
    const mod = { Compiler: class { importData(b) { calls.push(b.byteLength); return [{ n: b.byteLength }]; } exportData() { return { data: this.data }; } } };
    const out = mergeTargets(mod, [new Uint8Array([1, 2, 3]).buffer, file(0xc0)]);
    assert.deepEqual(calls, [3, HEAD.length + 1]);
    assert.deepEqual(plain(out.data), [{ n: 3 }, { n: HEAD.length + 1 }]);
});

test('each frame of the search tries the station\'s own card and three of the others, in turn', () => {
    const { searchInTurn, SEARCH_OTHERS } = page().win.CameraAR._logic;
    assert.equal(SEARCH_OTHERS, 3);
    const tried = [];
    const cc = { markerDimensions: new Array(30).fill([1200, 800]), _detectAndMatch(input, idx) { tried.push(idx); return Promise.resolve({ targetIndex: -1 }); } };
    searchInTurn(cc);
    const all = Array.from({ length: 30 }, (_, i) => i);
    for (let i = 0; i < 11; i++) cc._detectAndMatch(null, all);
    assert.deepEqual(plain(tried.slice(0, 3)), [[0, 1, 2, 3], [0, 4, 5, 6], [0, 7, 8, 9]]);
    assert.ok(tried.every((x) => x.length === 4 && x[0] === 0), 'the station\'s own card first, every frame');
    const seen = new Set(tried.flatMap((x) => x.slice(1)));
    assert.equal(seen.size, 29, 'every other card within ten frames');
    // Few cards (class): all of them, every frame, as MindAR asks.
    const few = [];
    const small = { markerDimensions: [[1], [1]], _detectAndMatch(input, idx) { few.push(idx); } };
    const own = small._detectAndMatch;
    searchInTurn(small);
    assert.equal(small._detectAndMatch, own, 'two cards: unchanged');
});
