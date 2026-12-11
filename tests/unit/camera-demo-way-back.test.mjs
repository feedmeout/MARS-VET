/**
 * The camera AR demo: the way back from a station, and the page a first-time
 * visitor meets.
 *
 * Every exit of the scene viewer (goBackSmart, backToApp, goToReport) goes to
 * index.html, and the camera demo sets up no team, class or consent behind a
 * station, so pressing "← Back" from a station would open the student app on
 * "Research Study Consent - You are invited to participate in a research study".
 * In a camera-demo tab (both flags camera-demo.html sets) Back therefore leads
 * back to the demo page the station was opened from (CameraARConfig.demoReturn
 * reads the address js/camera-demo.js keeps, and follows only an address of the
 * demo page). index.html sends a camera-demo tab back to the demo page before
 * its consent form can paint. In every other tab, a student's included, the
 * exits and index.html are unchanged.
 *
 * The report button is the exception (owner's phone test, 11 December 2026: it
 * led back to the demo page, and the owner wanted the report). The scene viewer
 * marks the tab ('camera-demo-report') and goes on to the report; index.html
 * lets a marked tab in for the report only, as a guest holding the station's
 * role, in the camera demo's own storage; once the report is done the student
 * app takes the tab back to the demo page (app.js _leaveCameraDemoReport), with
 * the note 'camera-demo-said' when it was sent. The demo account stays off the
 * camera demo's rosters (js/demo-mode.js), so the visitor writes the report: on
 * Team Demo's roster the student app placed them in the team, where the
 * Recorder writes, and their Submit went on without sending it.
 *
 * The demo page leads with three steps and one station: a first-time visitor
 * should not meet a research control panel. Every station folds under "All
 * stations" and the research settings under "Advanced options (for the research
 * team)", both closed.
 *
 *   1. demoReturn: null outside a camera-demo tab; inside one, the kept address
 *      of the demo page, or the page itself, never anything else;
 *   2. the scene viewer's three exits, run: in a camera-demo tab Back goes to
 *      the demo page and the report goes on to the report, marking the tab; a
 *      student's tab and the ordinary demo's go to index.html with the same
 *      addresses and no mark; Back closes an open page first;
 *   3. index.html's head, run: a camera-demo tab leaves for the demo page
 *      before #consent-screen exists, unless it is marked and comes for a
 *      report, in its own storage; no other tab is touched;
 *   4. the page's markup: steps first, the station list and the research
 *      settings each inside a fold that ships closed, the language outside;
 *   5. the two ends of each hand-over use the same key;
 *   6. app.js, run: the report done, a marked camera-demo tab goes back to the
 *      demo page, with the note only when the report was sent; every other tab
 *      goes on to the next station as before;
 *   7. js/demo-mode.js's seed, run: the demo account is on no roster in the
 *      camera demo's storage, healed in one an older build seeded, and stays on
 *      Team Demo's in the open demo.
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
const APP = read('ar-app/app.js');
const DEMO_MODE = read('ar-app/js/demo-mode.js');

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
function viewer(flags, kept, session = store(flags)) {
    if (kept) session.setItem('camera-demo-return', kept);
    const went = [];
    // The Decide page and Station Info, closed unless a case opens them
    // (← Back closes an open page first).
    const decide = { open: false, classList: { contains: (c) => c === 'active' && decide.open } };
    const info = {
        open: false, style: {},
        classList: { contains: (c) => c === 'active' && info.open, remove: (c) => { if (c === 'active') { info.open = false; went.push('CLOSE info'); } } },
    };
    const win = {
        location: { replace: (u) => went.push(u), set href(u) { went.push('PUSH ' + u); } },
        sessionStorage: session, URLSearchParams, console,
        document: { getElementById: (id) => (id === 'decision-container' ? decide : id === 'ar-info-panel' ? info : null) },
        minimizeDecision: () => { went.push('CLOSE decide'); decide.open = false; },
    };
    win.window = win;
    win.CameraARConfig = config(session);
    const src = [
        "var scenarioId = 'hvac-refrigeration-01', currentScenario = { id: 'hvac-refrigeration-01' };",
        "var currentLocation = 1, currentLang = 'el', currentRole = 'recorder';",
        'function setMoreMenu() {}',
        lift(VIEWER, 'function layerOpen('),
        lift(VIEWER, 'function closeLayers('),
        lift(VIEWER, 'function leaveViewer('),
        lift(VIEWER, 'window.backToApp = function') + ';',
        lift(VIEWER, 'window.goBackSmart = function') + ';',
        lift(VIEWER, 'function goToReport()'),
        'window.goToReport = goToReport;',
    ].join('\n');
    vm.runInContext(src, vm.createContext(win), { filename: 'scene-viewer exits' });
    const press = (fn) => { went.length = 0; win[fn](); return went.slice(); };
    return { press, session, decide, info };
}

test('the scene viewer\'s exits: in a camera-demo tab Back goes to the demo page and the report to the report; elsewhere as before', () => {
    const back = 'index.html?resume=ar&scenario=hvac-refrigeration-01&location=1&lang=el&role=recorder';
    for (const [name, flags] of [['a student\'s tab', {}], ['the ordinary demo', ORDINARY_DEMO]]) {
        const v = viewer(flags, 'camera-demo.html#cd-feat');
        assert.deepEqual(v.press('goBackSmart'), [back], `${name}: Back`);
        assert.deepEqual(v.press('backToApp'), ['index.html'], `${name}: back to the app`);
        assert.deepEqual(v.press('goToReport'), [back + '&writing=1'], `${name}: the report`);
        assert.equal(v.session.getItem('camera-demo-report'), null, `${name}: the tab is not marked`);
        assert.equal(v.session.getItem('camera-demo-said'), null, `${name}: no note for the demo page`);
    }

    const demo = viewer(CAMERA_DEMO, 'camera-demo.html#st-tourism-03_tourism_03_loc2');
    for (const fn of ['goBackSmart', 'backToApp']) {
        assert.deepEqual(demo.press(fn), ['camera-demo.html#st-tourism-03_tourism_03_loc2'], `camera demo: ${fn}`);
    }
    assert.equal(demo.session.getItem('camera-demo-report'), null, 'Back does not mark the tab');
    assert.deepEqual(demo.press('goToReport'), [back + '&writing=1'], 'camera demo: the report opens');
    assert.equal(demo.session.getItem('camera-demo-report'), '1', 'and the tab is marked for it');
    assert.equal(demo.session.getItem('camera-demo-said'), null, 'no note yet: the report is not sent');
    assert.deepEqual(viewer(CAMERA_DEMO).press('goBackSmart'), ['camera-demo.html'], 'nothing kept: the demo page itself');

    // A tab whose storage refuses the mark: the report could not open there
    // (index.html would send the tab to the demo page), so it goes to the
    // demo page at once.
    const full = store(CAMERA_DEMO);
    full.setItem = (k, v) => { if (k === 'camera-demo-report') throw new Error('quota'); full.m[k] = String(v); };
    assert.deepEqual(viewer(CAMERA_DEMO, 'camera-demo.html#cd-feat', full).press('goToReport'), ['camera-demo.html#cd-feat'],
        'the mark refused: the demo page');

    // On Station Info (and Characters, a character's line: pages under the
    // header too), ← Back closes the page and goes nowhere.
    for (const flags of [{}, CAMERA_DEMO]) {
        const v = viewer(flags, 'camera-demo.html#cd-feat');
        v.info.open = true;
        assert.deepEqual(v.press('goBackSmart'), ['CLOSE info'], 'Back from Station Info: the scene');
        assert.equal(v.info.open, false);
    }

    // On the Decide page, ← Back is one step: back to the scene, and the
    // page goes nowhere (Decide covers the scene, and the header's ← Back is its
    // way out).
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

    const REPORT = '?resume=ar&scenario=hvac-refrigeration-01&location=0&lang=el&role=critic&writing=1';
    const MARKED = { ...CAMERA_DEMO, 'camera-demo-report': '1' };
    const run = (flags, { broken = false, search = '', prefix = 'demo-cam:' } = {}) => {
        const went = [];
        const s = store(flags);
        const local = store();
        const win = {
            sessionStorage: broken ? { getItem() { throw new Error('blocked'); } } : s,
            localStorage: local, URLSearchParams,
            location: { replace: (u) => went.push(u), search },
            document: { documentElement: { style: {} } },
        };
        if (prefix) win.MARSVET_DEMO_STORAGE = { prefix, isolated: true };
        win.window = win;
        vm.runInContext(guard.src, vm.createContext(win), { filename: 'index.html head' });
        return { went, hidden: win.document.documentElement.style.visibility === 'hidden', wrote: local.m };
    };
    const left = { went: ['camera-demo.html'], hidden: true, wrote: {} };
    const untouched = { went: [], hidden: false, wrote: {} };
    assert.deepEqual(run(CAMERA_DEMO), left, 'a camera-demo tab');
    assert.deepEqual(run(CAMERA_DEMO, { search: REPORT }), left, 'a camera-demo tab with a report address but no mark');
    assert.deepEqual(run({}), untouched, 'a student\'s tab');
    assert.deepEqual(run({}, { search: REPORT }), untouched, 'a student\'s report');
    assert.deepEqual(run({ 'camera-demo-report': '1' }, { search: REPORT }), untouched, 'a student\'s tab, even with the mark');
    assert.deepEqual(run(ORDINARY_DEMO), untouched, 'the ordinary demo');
    assert.deepEqual(run({ 'marsvet-camera-demo': '1' }), untouched, 'the camera flag alone');
    assert.deepEqual(run(CAMERA_DEMO, { broken: true }), untouched, 'storage blocked');

    // Marked and come for a station's report: in, as a guest holding the
    // station's role, in its language, in the camera demo's own storage.
    assert.deepEqual(run(MARKED, { search: REPORT }), {
        went: [], hidden: false,
        wrote: { marsvet_guest_mode: 'true', 'marsvet-team': '{"role":"critic"}', marsvet_language: 'el' },
    }, 'the camera demo\'s report');
    assert.deepEqual(run(MARKED, { search: REPORT.replace('lang=el', 'lang=fr') }).wrote,
        { marsvet_guest_mode: 'true', 'marsvet-team': '{"role":"critic"}' }, 'a language the app does not have is left as it is');
    for (const [why, search] of [
        ['not the report', REPORT.replace('&writing=1', '')],
        ['no scenario', REPORT.replace('scenario=hvac-refrigeration-01&', '')],
        ['not a role', REPORT.replace('role=critic', 'role=teacher')],
        ['no role', REPORT.replace('&role=critic', '')],
        ['not the AR return', REPORT.replace('resume=ar', 'resume=x')],
    ]) {
        assert.deepEqual(run(MARKED, { search }), left, `marked, but ${why}: the demo page`);
    }
    assert.deepEqual(run(MARKED, { search: REPORT, prefix: null }), left, 'marked, but without its own storage: the demo page, nothing written');
    assert.deepEqual(run(MARKED, { search: REPORT, prefix: 'demo-open:' }), left, 'marked, but in another demo\'s storage: the demo page');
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
    assert.match(lift(VIEWER, 'function leaveViewer('), /sessionStorage\.setItem\('camera-demo-report', '1'\)/, 'the viewer marks the tab for the report');
    assert.match(INDEX, /ss\.getItem\('camera-demo-report'\) === '1'/, 'index.html reads the mark');
    assert.match(lift(APP, '    _leaveCameraDemoReport() {'), /getItem\('camera-demo-report'\) !== '1'/, 'and so does the student app');
    assert.match(lift(APP, '    _leaveCameraDemoReport() {'), /setItem\('camera-demo-said', 'report-sent'\)/, 'which leaves the note');
    assert.match(DEMO_JS, /pref\('camera-demo-said', ''\)/, 'the page reads it');
    assert.match(DEMO_JS, /said === 'report-sent'/, 'as the report sent');
    assert.match(DEMO_JS, /sessionStorage\.removeItem\('camera-demo-said'\)/, 'once');
    assert.doesNotMatch(DEMO_JS + lift(VIEWER, 'function leaveViewer('), /'camera-demo-said', 'report'\)|said === 'report'/,
        'the old note (the report written in class, in the student app) is gone');
});

// ── 6. the student app, once the report is done ─────────────────────────────
function studentApp(flags, { sent = false, cfg = true } = {}) {
    const session = store(flags);
    session.setItem('camera-demo-return', 'camera-demo.html?station=hvac-refrigeration-01_walk_in_cooler');
    const went = [];
    const win = { sessionStorage: session, location: { replace: (u) => went.push(u) }, console };
    win.window = win;
    if (cfg) win.CameraARConfig = config(session);
    const ctx = vm.createContext(win);
    const leave = vm.runInContext('({ ' + lift(APP, '    _leaveCameraDemoReport() {') + ' })._leaveCameraDemoReport', ctx);
    const app = {
        _writingSubmitKey: () => 'hvac-refrigeration-01:0',
        _submittedLocations: new Set(sent ? ['hvac-refrigeration-01:0'] : []),
    };
    const left = leave.call(app);
    return { left, went, said: session.getItem('camera-demo-said') };
}

test('the report done, a marked camera-demo tab goes back to the demo page; every other tab goes on as before', () => {
    const MARKED = { ...CAMERA_DEMO, 'camera-demo-report': '1' };
    const station = 'camera-demo.html?station=hvac-refrigeration-01_walk_in_cooler';
    assert.deepEqual(studentApp(MARKED, { sent: true }), { left: true, went: [station], said: 'report-sent' }, 'sent: back, with the note');
    assert.deepEqual(studentApp(MARKED), { left: true, went: [station], said: null }, 'not sent: back, with no note');
    for (const [name, flags] of [['a student\'s tab', {}], ['a student\'s tab with the mark', { 'camera-demo-report': '1' }],
        ['the ordinary demo', ORDINARY_DEMO], ['a camera-demo tab never marked', CAMERA_DEMO]]) {
        assert.deepEqual(studentApp(flags, { sent: true }), { left: false, went: [], said: null }, name);
    }
    assert.deepEqual(studentApp(MARKED, { sent: true, cfg: false }), { left: false, went: [], said: null }, 'no camera config on the page');

    // proceedAfterWriting asks first thing after the writing timer stops,
    // before it moves on to the next station or completes the scenario.
    const paw = lift(APP, '    async proceedAfterWriting() {');
    const stop = paw.indexOf('window.WritingTaskTimer.stop();');
    const ask = paw.indexOf('this._leaveCameraDemoReport()');
    assert.ok(stop !== -1 && ask > stop, 'after the timer stops');
    assert.ok(ask < paw.indexOf('this.showCompletion()') && ask < paw.indexOf('this.currentLocationIndex++'), 'before the next station');
    assert.match(paw, /if \(typeof this\._leaveCameraDemoReport === 'function' && this\._leaveCameraDemoReport\(\)\) return;/);
});

// ── 7. the demo account in the camera demo's storage ───────────────────────
const BOOT_CONSTS = (DEMO_MODE.slice(DEMO_MODE.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
function seedBlock() {
    const at = DEMO_MODE.indexOf('    function seedSample() {');
    assert.notEqual(at, -1, 'seedSample must exist');
    const tryAt = DEMO_MODE.indexOf('    try {', at);
    let depth = 0, i = DEMO_MODE.indexOf('{', tryAt);
    for (; i < DEMO_MODE.length; i++) { if (DEMO_MODE[i] === '{') depth++; else if (DEMO_MODE[i] === '}') { depth--; if (depth === 0) break; } }
    return DEMO_MODE.slice(tryAt, DEMO_MODE.indexOf('}', DEMO_MODE.indexOf('catch', i)) + 1);
}
function seed(prefix, cells = {}) {
    const localStorage = {
        getItem: (k) => (k in cells ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; },
    };
    const win = { MARSVET_DEMO_STORAGE: { isolated: true, prefix } };
    new Function('localStorage', 'window', BOOT_CONSTS + '\n' + seedBlock())(localStorage, win);
    return { cells, store: JSON.parse(cells.__fakefs || '{}') };
}

test('the demo account is on no roster in the camera demo\'s storage, and stays on Team Demo\'s in the open demo', () => {
    const ACCOUNT = 'demo@classroom.local';
    assert.match(DEMO_MODE, /var FAKE_USER = \{[^}]*email: 'demo@classroom\.local'/, 'the account the stand-in signs in');

    const open = seed('demo-open:');
    assert.ok(open.store.teams.T001.roster.includes(ACCOUNT), 'the open demo: the visitor is on Team Demo');

    const cam = seed('demo-cam:');
    assert.ok(cam.store.teams && cam.store.teams.T001, 'the camera demo is seeded');
    for (const [id, t] of Object.entries(cam.store.teams)) {
        assert.ok(!t.roster.includes(ACCOUNT), `the camera demo: not on ${id}`);
    }
    assert.deepEqual(cam.store.teams.T001.roster, ['studenta@classroom.local', 'studentb@classroom.local', 'studentc@classroom.local'],
        'Team Demo keeps its sample students');

    // A camera demo an older build seeded: healed on the next load.
    const older = seed('demo-open:');
    const healed = seed('demo-cam:', older.cells);
    assert.equal(healed.cells['marsvet-demo-sample-data'], '1', 'seeded before');
    assert.ok(!healed.store.teams.T001.roster.includes(ACCOUNT), 'the account is taken off');
});
