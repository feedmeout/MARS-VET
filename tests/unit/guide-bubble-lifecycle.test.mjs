/**
 * The AR guide bubble: dismissal leaked across stations, and the
 * comments around it described a guide that stays on screen all mission.
 *
 * TWO THINGS, one element.
 *
 * 1. The guide's × set S.guideRemoved = true and nothing ever cleared it.
 *    maybeActivate() resets S.t / pinned / revealed / calloutDismissed /
 *    settled per activation and deactivate() resets the DOM — neither
 *    touched guideRemoved. A student who hid the tutor bubble on station 1
 *    and pressed Next never saw station 2's scan-in guide ("Inspect the
 *    scene." / the collaboration nudge) until a full page reload. Fixed:
 *    guideRemoved joins the per-activation reset, exactly like
 *    calloutDismissed beside it. (Each activation builds a fresh guide
 *    element, so the flag was the only thing holding it hidden.)
 *
 * 2. The avoidance passes (chips and rings clear of the guide) and the
 *    playbook said the guide "carries the teaching text for the whole
 *    mission" and "returns on unpin". Measured here, with the real engine
 *    in a vm: the guide is on screen from ~4.6 s to 6 s of the scan-in and
 *    at no other time. The loop settles at INTRO_END on a frame parked at
 *    duration − REPORT + 0.6, which is past reportStart, so renderGuide's
 *    report beat hides it; rings only become tappable once settled, so an
 *    unpin repaints that same hidden frame. fit() runs at activation (t = 0,
 *    guide transparent) and on resize — so visibleBox(S.dom.guide) is null
 *    on every fit() except a resize inside that 1.4 s window.
 *
 *    NOT changed: the passes themselves. They are correct for that window
 *    (a resize/orientation change mid scan-in is real), they are pinned by
 *    ar-guide-banner-avoidance.test.mjs, and deleting them would not be a
 *    fix. Nor was the guide made to persist into the settled frame: that
 *    frame deliberately hands the bottom margin to the report CTA and the
 *    collaboration nudge. The comments, the playbook and the header
 *    now say what the code does; the timeline is pinned below so the next
 *    reader does not have to measure it again.
 *
 * BEHAVIOURAL: the real ar-overlay.js runs in a vm over a stub DOM with a
 * fake requestAnimationFrame clock, on real scene modules and the real
 * catalogue.
 *
 * Fails against the unmodified tree: cases 1, 2 and 5 (3 of 6).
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

const OV = read('ar-app/js/ar-overlay.js');
const PLAYBOOK = read('docs/AR_SCENE_PLAYBOOK.md');

// ---------------------------------------------------------------------------
// Stub DOM — only what the engine touches. innerHTML is parsed just far
// enough to expose class-named children (the guide's `.x` and `.g1`).
// ---------------------------------------------------------------------------
function mkEl(tag) {
    const e = {
        tag, style: {}, children: [], attrs: {}, _cls: new Set(), listeners: {}, parentNode: null,
        get className() { return [...this._cls].join(' '); },
        set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
        classList: {
            add: (...c) => c.forEach((x) => e._cls.add(x)),
            remove: (...c) => c.forEach((x) => e._cls.delete(x)),
            contains: (c) => e._cls.has(c),
            toggle: (c, f) => { if (f === undefined) f = !e._cls.has(c); if (f) e._cls.add(c); else e._cls.delete(c); return f; },
        },
        appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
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
    };
    return e;
}
function parseHtml(h) {
    const out = [];
    const re = /<(\w+)([^>]*)>/g;
    let m;
    while ((m = re.exec(h))) {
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
        const last = parts[parts.length - 1];
        const m = /^(\w*)((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/.exec(last);
        if (!m) return false;
        if (m[1] && x.tag !== m[1]) return false;
        for (const c of m[2].split('.').filter(Boolean)) if (!x._cls.has(c)) return false;
        for (const a of (m[3].match(/\[([^\]=]+)(?:="?([^"\]]*)"?)?\]/g) || [])) {
            const am = /\[([^\]=]+)(?:="?([^"\]]*)"?)?\]/.exec(a);
            if (!(am[1] in x.attrs)) return false;
            if (am[2] != null && x.attrs[am[1]] !== am[2]) return false;
        }
        return true;
    });
}

/** The visibility predicate the engine's rings ask, from js/ar-hotspots.js. */
function visibilityPredicate() {
    const c = { console: { log() {}, warn() {}, error() {} }, document: { readyState: 'complete', addEventListener() {} } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(read('ar-app/js/ar-hotspots.js'), c);
    return c.ARHotspots.isVisibleTo;
}

/** The real engine + two real scene modules, with a hand-cranked rAF clock. */
function engine() {
    const head = mkEl('head'), body = mkEl('body');
    const document = {
        head, body, createElement: mkEl, createElementNS: (ns, t) => mkEl(t),
        getElementById: () => null,
        querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s),
    };
    let rafQ = [];
    const clock = { now: 0 };
    const win = {
        document, console: { log() {}, warn() {}, error() {} },
        matchMedia: () => ({ matches: false }),
        requestAnimationFrame: (f) => { rafQ.push(f); return rafQ.length; },
        cancelAnimationFrame: () => {},
        performance: { now: () => clock.now },
        addEventListener() {}, removeEventListener() {},
        ResizeObserver: class { observe() {} disconnect() {} },
        LA: null,
        ARHotspots: { getObservationState: () => ({ items: [] }), subscribe: () => {}, isVisibleTo: visibilityPredicate() },
    };
    win.window = win;
    const ctx = vm.createContext(win);
    for (const f of [
        'ar-app/js/ar-overlay-spec.js',
        'ar-app/js/ar-overlay.js',
        'ar-app/js/ar-scenes/week0-ministry-01_calibration_office.js',
        'ar-app/js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js',
    ]) vm.runInContext(read(f), ctx, { filename: f });

    const cat = { console: { log() {}, warn() {} } }; cat.window = cat; vm.createContext(cat);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js']) vm.runInContext(read(f), cat);
    const scenarios = cat.window.SCENARIOS_DATA['hvac-refrigeration'].scenarios;

    const wrapper = mkEl('div'), img = mkEl('img');
    img.attrs.src = 'x';
    const S = win.AROverlay._state;

    /** Drive frames from `from` to `to` seconds at 100 ms, calling cb(t) after each. */
    function drive(from, to, cb) {
        for (let t = from; t <= to + 1e-9; t += 0.1) {
            clock.now = Math.round(t * 1000);
            const q = rafQ; rafQ = [];
            q.forEach((f) => f(clock.now));
            if (cb) cb(t);
        }
    }
    function activate(scenarioId, locationIndex) {
        const loc = scenarios.find((s) => s.id === scenarioId).locations[locationIndex];
        win.AROverlay.maybeActivate({
            scenarioId, locationIndex, locationId: loc.id, role: 'navigator', condition: 'AR_SYMMETRIC',
            hotspots: loc.content.hotspots, wrapperEl: wrapper, imgEl: img, lang: 'en',
            suppressCallout: true, deferMark: true, onInspect() {}, onReport() {},
        });
    }
    const guideOpacity = () => Number(S.dom.guide.style.opacity || 0);
    return { win, S, wrapper, activate, drive, guideOpacity, clock, get rafQ() { return rafQ; } };
}

const REPORT = 4.5, INTRO_END = 6.0;

// ---------------------------------------------------------------------------
// 1. Dismissal is per scene.
// ---------------------------------------------------------------------------
test('case 1: hiding the guide on one station does not hide the next station\'s guide', () => {
    const e = engine();
    e.activate('week0-ministry-01', 0);
    e.drive(0, 8);
    e.S.dom.guide.querySelector('.x').listeners.click[0]({ stopPropagation() {} });
    assert.equal(e.S.guideRemoved, true, 'the × hides this station\'s guide');

    e.activate('hvac-refrigeration-01', 0);          // Next → a different scene
    assert.equal(e.S.active, true);
    let seen = false;
    e.drive(20, 28, () => { if (e.guideOpacity() > 0.5) seen = true; });
    assert.ok(seen, 'station 2\'s scan-in guide never appeared — the dismissal leaked across scenes');
});

test('case 2: guideRemoved is part of the per-activation reset', () => {
    const e = engine();
    e.activate('week0-ministry-01', 0);
    e.S.dom.guide.querySelector('.x').listeners.click[0]({ stopPropagation() {} });
    e.activate('hvac-refrigeration-01', 0);
    assert.equal(e.S.guideRemoved, false);
    // Structural twin, so a refactor of the reset line cannot drop it silently.
    const reset = OV.slice(OV.indexOf('S.active = true; S.t = 0;'), OV.indexOf('S.active = true; S.t = 0;') + 400);
    assert.match(reset, /S\.guideRemoved = false;/);
});

// ---------------------------------------------------------------------------
// 2. The measured timeline — what the avoidance comments now describe.
// ---------------------------------------------------------------------------
test('case 3: the guide is on screen only during the scan-in, and hidden once settled', () => {
    const e = engine();
    e.activate('week0-ministry-01', 0);
    assert.equal(e.guideOpacity(), 0, 'transparent at fit()-time (activation, t = 0)');
    const onAt = [];
    e.drive(0, 8, (t) => { if (e.guideOpacity() > 0.05) onAt.push(Number(t.toFixed(1))); });
    assert.ok(onAt.length, 'the guide does show during the scan-in');
    assert.ok(Math.min(...onAt) >= 4.6, 'not before the 4.6 s fade-in: ' + Math.min(...onAt));
    assert.ok(Math.max(...onAt) <= INTRO_END, 'never past INTRO_END: ' + Math.max(...onAt));
    assert.equal(e.S.settled, true);
    const reportStart = e.S.duration - REPORT;
    assert.ok(e.S.t >= reportStart, 'the settled clock is parked past reportStart');
    assert.equal(e.guideOpacity(), 0, 'settled frame: hidden so the CTA owns the bottom margin');
});

test('case 4: after settling, pin then unpin repaints the hidden guide — it does not "return"', () => {
    const e = engine();
    e.activate('week0-ministry-01', 0);
    e.drive(0, 8);
    const ring = e.S.faults[0].dom.hotspot;
    ring.listeners.click[0]({ stopPropagation() {} });
    assert.equal(e.S.pinned, e.S.faults[0].id);
    assert.equal(e.guideOpacity(), 0, 'hidden while pinned');
    e.wrapper.listeners.click[0]();                   // background tap → unpin
    assert.equal(e.S.pinned, null);
    assert.equal(e.guideOpacity(), 0, 'still hidden: the unpin repaints the settled frame');
});

test('case 5: the comments and the playbook say so', () => {
    assert.ok(!/The guide returns on unpin\./.test(PLAYBOOK),
        'the playbook must not promise a guide that comes back after settling');
    assert.match(PLAYBOOK, /only on screen during the scan-in/);
    assert.ok(!/whole mission/.test(OV), 'the avoidance passes must not claim a mission-long guide');
    assert.match(OV, /visibleBox\(\) below\s*\n\s*\/\/ is null on every fit\(\) except a resize/);
});

test('case 6: the avoidance passes are still there (correct for the scan-in window)', () => {
    assert.equal((OV.match(/visibleBox\(S\.dom\.guide\)/g) || []).length, 2,
        'chip pass and ring pass both still read the guide box');
});
