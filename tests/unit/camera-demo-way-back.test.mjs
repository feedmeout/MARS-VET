/**
 * The camera AR demo: the way back from a station, and the page a first-time
 * visitor meets.
 *
 * What was wrong. In the user test of 2 December 2026 a partner on a video
 * call opened the Camera AR demo (camera-demo.html), opened Station 1 as the
 * Recorder and pressed "← Back": the student app opened on "Research Study
 * Consent - You are invited to participate in a research study"
 * (marsvet-usertest p1-partner, shots 059 and 060; FINDINGS A6). Every exit of
 * the scene viewer (goBackSmart, backToApp, goToReport; the bar's Scenario,
 * backToScenarios, until 7 Dec 2026) goes to index.html, and the camera demo
 * sets up no team, class or consent behind a station. The same testers, and the expert review (p6-37), found the page a
 * research control panel: five research settings first, then 30 stations
 * with four role buttons each, no steps, the last setting cut off on a phone.
 *
 * The fix. In a camera-demo tab (both flags camera-demo.html sets) the scene
 * viewer's exits lead back to the demo page the station was opened from
 * (CameraARConfig.demoReturn reads the address js/camera-demo.js keeps, and
 * follows only an address of the demo page); the report button leaves the page
 * a note saying where the report is written in class. index.html sends a
 * camera-demo tab back to the demo page before its consent form can paint.
 * In every other tab, a student's included, the exits and index.html are as
 * they were. The page leads with three steps and one station; every station
 * folds under "All stations" and the research settings under "Advanced
 * options (for the research team)", both closed.
 *
 *   1. demoReturn: null outside a camera-demo tab; inside one, the kept address
 *      of the demo page, or the page itself, never anything else;
 *   2. the scene viewer's three exits, run: a camera-demo tab goes back to the
 *      demo page (the report leaving its note), a student's tab and the
 *      ordinary demo's still go to index.html with the same addresses;
 *   3. index.html's head, run: a camera-demo tab leaves for the demo page
 *      before #consent-screen exists; no other tab is touched;
 *   4. the page's markup: steps first, the station list and the research
 *      settings each inside a fold that ships closed, the language outside;
 *   5. the two ends of each hand-over use the same key.
 *
 * Fails against the unmodified tree: 5 of 5 (cases 1, 3, 4 and 5 find nothing
 * to run or match; case 2's camera-demo tab lands on index.html).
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
const CONFIG = read('ar-app/js/camera-ar-config.js');
const VIEWER = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const DEMO_HTML = read('ar-app/camera-demo.html');
const DEMO_JS = read('ar-app/js/camera-demo.js');

const CAMERA_DEMO = { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' };
const ORDINARY_DEMO = { 'marsvet-demo-mode': '1' };

/** A sessionStorage over a plain object (writes land in it). */
function store(init = {}) {
    const m = { ...init };
    return {
        m,
        getItem: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
        setItem: (k, v) => { m[k] = String(v); },
        removeItem: (k) => { delete m[k]; },
    };
}

/** js/camera-ar-config.js in a vm, on the live host, with the given session. */
function config(session) {
    const win = {
        document: { readyState: 'complete', documentElement: { getAttribute: () => 'en' }, addEventListener() {}, querySelector: () => null, getElementById: () => null },
        location: { hostname: 'ar-vet.web.app', search: '', href: 'https://ar-vet.web.app/scene-viewer.html' },
        sessionStorage: session, localStorage: { getItem: () => null }, console,
    };
    win.window = win;
    vm.runInContext(CONFIG, vm.createContext(win), { filename: 'camera-ar-config.js' });
    return win.CameraARConfig;
}

/** Brace-match the block that starts at `sig` in `src`. */
function lift(src, sig) {
    const start = src.indexOf(sig);
    assert.notEqual(start, -1, `${sig} must exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
}

// ── 1. demoReturn ───────────────────────────────────────────────────────────
test('demoReturn: null outside a camera-demo tab; inside one, only an address of the demo page', () => {
    const at = (flags, kept) => {
        const s = store(flags);
        if (kept !== undefined) s.setItem('camera-demo-return', kept);
        const cfg = config(s);
        assert.equal(typeof cfg.demoReturn, 'function', 'CameraARConfig.demoReturn must exist');
        return cfg.demoReturn();
    };
    assert.equal(at({}), null, 'a student\'s tab');
    assert.equal(at({}, 'camera-demo.html#cd-feat'), null, 'a student\'s tab, even with an address kept');
    assert.equal(at(ORDINARY_DEMO), null, 'the ordinary demo (demo.html\'s entries)');
    assert.equal(at({ 'marsvet-camera-demo': '1' }), null, 'the camera flag alone');

    assert.equal(at(CAMERA_DEMO), 'camera-demo.html', 'a camera-demo tab with nothing kept');
    for (const kept of ['camera-demo.html', 'camera-demo.html#cd-feat', 'camera-demo.html#st-tourism-03_tourism_03_loc2',
        'camera-demo.html?station=hvac-refrigeration-01_walk_in_cooler']) {
        assert.equal(at(CAMERA_DEMO, kept), kept, kept);
    }
    for (const kept of ['index.html', 'index.html?resume=ar&scenario=hvac-refrigeration-01', 'https://example.org/camera-demo.html',
        '//example.org/camera-demo.html', 'javascript:alert(1)', 'camera-demo.html?card=hvac-refrigeration-01_walk_in_cooler',
        'camera-demo.html?station=x&next=index.html', 'camera-demo.html/../index.html', ' camera-demo.html', '']) {
        assert.equal(at(CAMERA_DEMO, kept), 'camera-demo.html', `refused: ${JSON.stringify(kept)}`);
    }
});

// ── 2. the scene viewer's exits, run ────────────────────────────────────────
function viewer(flags, kept) {
    const session = store(flags);
    if (kept) session.setItem('camera-demo-return', kept);
    const went = [];
    // The Decide page, closed unless a case opens it (← Back closes it first).
    const decide = { open: false, classList: { contains: (c) => c === 'active' && decide.open } };
    const win = {
        location: { replace: (u) => went.push(u), set href(u) { went.push('PUSH ' + u); } },
        sessionStorage: session, URLSearchParams, console,
        document: { getElementById: (id) => (id === 'decision-container' ? decide : null) },
        minimizeDecision: () => { went.push('CLOSE decide'); decide.open = false; },
    };
    win.window = win;
    win.CameraARConfig = config(session);
    const src = [
        "var scenarioId = 'hvac-refrigeration-01', currentScenario = { id: 'hvac-refrigeration-01' };",
        "var currentLocation = 1, currentLang = 'el', currentRole = 'recorder';",
        lift(VIEWER, 'function leaveViewer('),
        lift(VIEWER, 'window.backToApp = function') + ';',
        lift(VIEWER, 'window.goBackSmart = function') + ';',
        lift(VIEWER, 'function goToReport()'),
        'window.goToReport = goToReport;',
    ].join('\n');
    vm.runInContext(src, vm.createContext(win), { filename: 'scene-viewer exits' });
    const press = (fn) => { went.length = 0; win[fn](); return went.slice(); };
    return { press, session, decide };
}

test('the scene viewer\'s exits: back to the demo page in a camera-demo tab, to the student app everywhere else', () => {
    const back = 'index.html?resume=ar&scenario=hvac-refrigeration-01&location=1&lang=el&role=recorder';
    for (const [name, flags] of [['a student\'s tab', {}], ['the ordinary demo', ORDINARY_DEMO]]) {
        const v = viewer(flags, 'camera-demo.html#cd-feat');
        assert.deepEqual(v.press('goBackSmart'), [back], `${name}: Back`);
        assert.deepEqual(v.press('backToApp'), ['index.html'], `${name}: back to the app`);
        assert.deepEqual(v.press('goToReport'), [back + '&writing=1'], `${name}: the report`);
        assert.equal(v.session.getItem('camera-demo-said'), null, `${name}: no note for the demo page`);
    }

    const demo = viewer(CAMERA_DEMO, 'camera-demo.html#st-tourism-03_tourism_03_loc2');
    for (const fn of ['goBackSmart', 'backToApp']) {
        assert.deepEqual(demo.press(fn), ['camera-demo.html#st-tourism-03_tourism_03_loc2'], `camera demo: ${fn}`);
    }
    assert.equal(demo.session.getItem('camera-demo-said'), null, 'Back leaves no note');
    assert.deepEqual(demo.press('goToReport'), ['camera-demo.html#st-tourism-03_tourism_03_loc2'], 'camera demo: the report');
    assert.equal(demo.session.getItem('camera-demo-said'), 'report', 'the report leaves the demo page its note');
    assert.deepEqual(viewer(CAMERA_DEMO).press('goBackSmart'), ['camera-demo.html'], 'nothing kept: the demo page itself');

    // On the Decide page, ← Back is one step: back to the scene, and the
    // page goes nowhere (owner's test of 7 Dec 2026, second round: Decide
    // covers the scene, and the header's ← Back is its way out).
    for (const flags of [{}, CAMERA_DEMO]) {
        const v = viewer(flags, 'camera-demo.html#cd-feat');
        v.decide.open = true;
        assert.deepEqual(v.press('goBackSmart'), ['CLOSE decide'], 'Back from Decide: the scene');
        const then = v.press('goBackSmart');
        assert.ok(then.length === 1 && /^(index|camera-demo)\.html/.test(then[0]), 'then Back leaves the scene as before: ' + then);
    }
});

// ── 3. index.html, run ──────────────────────────────────────────────────────
test('index.html sends a camera-demo tab back to the demo page before the consent form exists, and no other tab', () => {
    const head = INDEX.slice(0, INDEX.indexOf('</head>'));
    const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ({ at: m.index, src: m[1] }));
    const guard = scripts.find((s) => s.src.includes("'marsvet-camera-demo'"));
    assert.ok(guard, 'a head script reads the camera-demo flag');
    assert.ok(guard.at > INDEX.indexOf('<script src="js/boot-watchdog.js"></script>'), 'after the boot watchdog, which stays first');
    assert.ok(guard.at < INDEX.indexOf('id="consent-screen"'), 'before the consent markup');

    const run = (flags, broken = false) => {
        const went = [];
        const s = store(flags);
        const win = {
            sessionStorage: broken ? { getItem() { throw new Error('blocked'); } } : s,
            location: { replace: (u) => went.push(u) },
            document: { documentElement: { style: {} } },
        };
        win.window = win;
        vm.runInContext(guard.src, vm.createContext(win), { filename: 'index.html head' });
        return { went, hidden: win.document.documentElement.style.visibility === 'hidden' };
    };
    assert.deepEqual(run(CAMERA_DEMO), { went: ['camera-demo.html'], hidden: true }, 'a camera-demo tab');
    assert.deepEqual(run({}), { went: [], hidden: false }, 'a student\'s tab');
    assert.deepEqual(run(ORDINARY_DEMO), { went: [], hidden: false }, 'the ordinary demo');
    assert.deepEqual(run({ 'marsvet-camera-demo': '1' }), { went: [], hidden: false }, 'the camera flag alone');
    assert.deepEqual(run(CAMERA_DEMO, true), { went: [], hidden: false }, 'storage blocked');
});

// ── 4. the page a first-time visitor meets ──────────────────────────────────
test('camera-demo.html: three steps first; every station and the research settings in folds that ship closed', () => {
    const html = DEMO_HTML.replace(/<!--[\s\S]*?-->/g, '');
    const at = (s) => { const i = html.indexOf(s); assert.notEqual(i, -1, `${s} must exist`); return i; };
    const fold = (id) => {
        const open = html.match(new RegExp(`<details\\b[^>]*\\bid="${id}"[^>]*>`));
        assert.ok(open, `<details id="${id}">`);
        assert.doesNotMatch(open[0], /\sopen\b/, `#${id} ships closed`);
        const from = open.index;
        return [from, html.indexOf('</details>', from)];
    };
    const steps = html.slice(at('<ol class="steps">'), html.indexOf('</ol>', at('<ol class="steps">')));
    assert.equal((steps.match(/<li>/g) || []).length, 3, 'three numbered steps');
    const [allFrom, allTo] = fold('cd-all');
    const [advFrom, advTo] = fold('cd-adv');
    assert.ok(at('<ol class="steps">') < at('id="cd-feat"') && at('id="cd-feat"') < allFrom, 'steps, then the one station, then the folds');
    assert.ok(at('id="cd-list"') > allFrom && at('id="cd-list"') < allTo, 'the station list sits in "All stations"');
    for (const id of ['cd-arm', 'cd-steady', 'cd-lively', 'cd-depth', 'cd-reset']) {
        const i = at(`id="${id}"`);
        assert.ok(i > advFrom && i < advTo, `#${id} sits in "Advanced options"`);
    }
    assert.match(html.slice(advFrom, html.indexOf('</summary>', advFrom)), /Advanced options \(for the research team\)/);
    assert.ok(at('id="cd-lang"') < at('<ol class="steps">'), 'the language stays in view, above the steps');
});

// ── 5. the hand-overs ───────────────────────────────────────────────────────
test('each hand-over between the page and the scene viewer uses one key at both ends', () => {
    assert.match(DEMO_JS, /setPref\('camera-demo-return', back\)/, 'the page keeps the way back');
    assert.match(CONFIG, /getItem\('camera-demo-return'\)/, 'demoReturn reads it');
    assert.match(lift(VIEWER, 'function leaveViewer('), /sessionStorage\.setItem\('camera-demo-said', 'report'\)/, 'the viewer leaves its note');
    assert.match(DEMO_JS, /pref\('camera-demo-said', ''\)/, 'the page reads it');
    assert.match(DEMO_JS, /sessionStorage\.removeItem\('camera-demo-said'\)/, 'once');
});
