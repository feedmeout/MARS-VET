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
 * lets a marked tab in for the report only, in the camera demo's own storage,
 * holding the demo's consent so the form never paints; once the report is done
 * the student app takes the tab back to the demo page (app.js
 * _leaveCameraDemoReport), with the note 'camera-demo-said' when the team's
 * report was sent. There is one demo (owner, 12 December 2026): a station
 * opened from the camera demo runs as one of the student view, the visitor the
 * fourth member of Team Demo holding the station's role (js/demo-mode.js
 * placeCameraVisitor), and the report follows the class rule. The Recorder
 * writes it; any other role watches the simulated Recorder fill it in and send
 * it (js/demo-mode.js, installOpenDemoStudent 7.).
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
 *      report, in its own storage, where it holds the demo's consent and is no
 *      guest; no other tab is touched;
 *   4. the page's markup: steps first, the station list and the research
 *      settings each inside a fold that ships closed, the language outside;
 *   5. the two ends of each hand-over use the same key;
 *   6. app.js, run: the report done, a marked camera-demo tab goes back to the
 *      demo page, with the note only when the team's report was sent, by the
 *      visitor or by the simulated Recorder; every other tab goes on to the
 *      next station as before;
 *   7. js/demo-mode.js, run: a camera station or its report puts the visitor
 *      in Team Demo holding the role of its address, each page again, and the
 *      demo account is on Team Demo's roster, put back in a camera demo an
 *      older build seeded without it; nothing else is touched.
 *
 * MV-X-47/48. Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const CONFIG = read('ar-app/js/camera-ar-config.js');
const VIEWER = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const DEMO_HTML = read('ar-app/camera-demo.html');
const DEMO_JS = read('ar-app/js/camera-demo.js');
const APP = appSource();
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
    const run = (flags, { broken = false, search = '', prefix = 'demo-cam:', held = {} } = {}) => {
        const went = [];
        const s = store(flags);
        const local = store(held);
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

    // Marked and come for a station's report: in, in its language, in the
    // camera demo's own storage, holding the demo's consent (the record the
    // form's "I agree" writes) and no guest. The team and the role are
    // js/demo-mode.js's (7. below).
    const consent = (wrote) => {
        const c = JSON.parse(wrote.marsvet_research_consent);
        assert.ok(!Number.isNaN(Date.parse(c.timestamp)), 'stamped');
        delete c.timestamp;
        return c;
    };
    const AGREED = { dataCollection: true, anonymizedPublication: true, audioRecording: false, version: '1.0' };
    const report = run(MARKED, { search: REPORT });
    assert.deepEqual({ went: report.went, hidden: report.hidden, keys: Object.keys(report.wrote).sort() },
        { went: [], hidden: false, keys: ['marsvet_language', 'marsvet_research_consent'] }, 'the camera demo\'s report');
    assert.equal(report.wrote.marsvet_language, 'el');
    assert.deepEqual(consent(report.wrote), AGREED, 'the demo\'s consent');
    const older = run(MARKED, { search: REPORT, held: { marsvet_guest_mode: 'true', 'marsvet-team': '{"role":"critic"}' } });
    assert.equal(older.wrote.marsvet_guest_mode, undefined, 'an older build\'s guest entry goes');
    assert.deepEqual(consent(older.wrote), AGREED);
    assert.deepEqual(Object.keys(run(MARKED, { search: REPORT.replace('lang=el', 'lang=fr') }).wrote),
        ['marsvet_research_consent'], 'a language the app does not have is left as it is');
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
async function cardPage(search, init) {
    const sessionStorage = store(init);
    const node = (tag) => ({
        tag, children: [], appendChild(el) { this.children.push(el); }, addEventListener() {},
        setAttribute(k, v) { this[k] = v; },
    });
    const body = node('body');
    body.classList = { add() {} };
    let qr;
    const ctx = {
        URL, URLSearchParams, location: new URL('http://localhost/camera-demo.html?' + search), sessionStorage,
        document: { body, createElement: node, getElementById: () => node(), addEventListener() {} },
        StationCards: {
            loadManifest: async () => ({ targets: { sample: { scenarioId: 's', locationIndex: 0 } } }),
            scenarioList: () => [], scenarioName: () => 'Sample',
        },
        CameraARConfig: config(sessionStorage), QRCode: { toCanvas(_, url) { qr = url; } },
    };
    ctx.window = ctx;
    vm.runInNewContext(DEMO_JS, ctx);
    await new Promise(setImmediate);
    return { side: body.children[0]?.children.find((el) => el.className === 'side'), qr, prefs: sessionStorage.m };
}

test('MV-X-47: the named card QR has a matching link in both languages', async () => {
    for (const lang of ['en', 'el']) {
        const { side, qr } = await cardPage('card=sample', { 'camera-demo-lang': lang });
        const [canvas, link] = side.children;
        assert.equal(canvas.role, 'img');
        assert.equal(canvas['aria-label'], lang === 'el' ? 'Κωδικός QR για τον σταθμό 1' : 'QR code for station 1');
        assert.equal(link.tag, 'a');
        assert.equal(link.href, qr);
        assert.equal(link.textContent, lang === 'el' ? 'Άνοιξε αυτόν τον σταθμό' : 'Open this station');
    }
});

test('MV-X-48: station URLs carry non-default settings into a fresh tab', async () => {
    const defaults = await cardPage('card=sample');
    assert.equal(new URL(defaults.qr).search, '?station=sample');
    const { qr } = await cardPage('card=sample', { 'camera-demo-lang': 'el', 'camera-demo-arm': 'AR_SYMMETRIC' });
    const params = new URL(qr).searchParams;
    assert.equal(params.get('lang'), 'el');
    assert.equal(params.get('condition'), 'AR_SYMMETRIC');
    const { prefs } = await cardPage(params.toString());
    assert.equal(prefs['camera-demo-lang'], 'el');
    assert.equal(prefs['camera-demo-arm'], 'AR_SYMMETRIC');
    const bad = await cardPage('card=sample&lang=xx&condition=unknown');
    assert.equal(bad.qr, defaults.qr);
});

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
    const app = vm.runInContext('({ ' + lift(APP, '    _leaveCameraDemoReport() {') + ',\n'
        + lift(APP, '    _reportSentHere() {') + ' })', ctx);
    app._writingSubmitKey = () => 'hvac-refrigeration-01:0';
    // Sent from this device (the visitor is the Recorder), or by a teammate's,
    // the simulated Recorder's in the demo (the team's pending submission).
    app._submittedLocations = new Set(sent === 'here' ? ['hvac-refrigeration-01:0'] : []);
    app._teamReportsSent = new Set(sent === 'team' ? ['hvac-refrigeration-01:0'] : []);
    const left = app._leaveCameraDemoReport();
    return { left, went, said: session.getItem('camera-demo-said') };
}

test('the report done, a marked camera-demo tab goes back to the demo page; every other tab goes on as before', () => {
    const MARKED = { ...CAMERA_DEMO, 'camera-demo-report': '1' };
    const station = 'camera-demo.html?station=hvac-refrigeration-01_walk_in_cooler';
    assert.deepEqual(studentApp(MARKED, { sent: 'here' }), { left: true, went: [station], said: 'report-sent' }, 'sent by the visitor: back, with the note');
    assert.deepEqual(studentApp(MARKED, { sent: 'team' }), { left: true, went: [station], said: 'report-sent' }, 'sent by the simulated Recorder: back, with the note');
    assert.deepEqual(studentApp(MARKED), { left: true, went: [station], said: null }, 'not sent: back, with no note');
    for (const [name, flags] of [['a student\'s tab', {}], ['a student\'s tab with the mark', { 'camera-demo-report': '1' }],
        ['the ordinary demo', ORDINARY_DEMO], ['a camera-demo tab never marked', CAMERA_DEMO]]) {
        for (const sent of ['here', 'team']) {
            assert.deepEqual(studentApp(flags, { sent }), { left: false, went: [], said: null }, `${name}, sent ${sent}`);
        }
    }
    assert.deepEqual(studentApp(MARKED, { sent: 'here', cfg: false }), { left: false, went: [], said: null }, 'no camera config on the page');

    // proceedAfterWriting asks first thing after the writing timer stops,
    // before it moves on to the next station or completes the scenario.
    const paw = lift(APP, '    async proceedAfterWriting() {');
    const stop = paw.indexOf('window.WritingTaskTimer.stop();');
    const ask = paw.indexOf('this._leaveCameraDemoReport()');
    assert.ok(stop !== -1 && ask > stop, 'after the timer stops');
    assert.ok(ask < paw.indexOf('this.showCompletion()') && ask < paw.indexOf('this.currentLocationIndex++'), 'before the next station');
    assert.match(paw, /if \(typeof this\._leaveCameraDemoReport === 'function' && this\._leaveCameraDemoReport\(\)\) return;/);
});

// ── 7. the visitor in Team Demo ─────────────────────────────────────────────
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

/** js/demo-mode.js placeCameraVisitor, run on a page at `path` + `search`. */
function place(path, search, cells) {
    const localStorage = {
        getItem: (k) => (k in cells ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; },
    };
    const win = { location: { pathname: path, search } };
    new Function('localStorage', 'window', lift(DEMO_MODE, '    function placeCameraVisitor() {') + '\nplaceCameraVisitor();')(localStorage, win);
    return cells;
}

test('a camera station or its report puts the visitor in Team Demo holding its role, every page again', () => {
    const ACCOUNT = 'demo@classroom.local';
    assert.match(DEMO_MODE, /var FAKE_USER = \{[^}]*email: 'demo@classroom\.local'/, 'the account the stand-in signs in');
    for (const prefix of ['demo-open:', 'demo-cam:']) {
        assert.ok(seed(prefix).store.teams.T001.roster.includes(ACCOUNT), `${prefix} the visitor is on Team Demo's roster`);
    }
    // The camera demo's pages only, once the sample is seeded.
    assert.match(DEMO_MODE, /var cameraDemo = isolated && !walkthrough\s+&& window\.MARSVET_DEMO_STORAGE && window\.MARSVET_DEMO_STORAGE\.prefix === 'demo-cam:';/);
    assert.match(DEMO_MODE, /if \(!walkthrough\) seedSample\(\);\n\s*if \(cameraDemo\) placeCameraVisitor\(\);/);

    const cells = seed('demo-cam:').cells;
    cells.marsvet_guest_mode = 'true';                     // an older build's report entry
    const station = (role, scenario = 'hvac-refrigeration-01') =>
        `?scenario=${scenario}&location=0&role=${role}&lang=en&condition=AR_ASYMMETRIC`;
    const held = () => {
        const team = JSON.parse(cells['marsvet-team']);
        const store = JSON.parse(cells.__fakefs);
        const claim = store.roleRotationHistory.T001_w6;
        return {
            team: { ...team, teamMembers: team.teamMembers.map(({ joinedAt, ...m }) => m) },
            members: store.teams.T001.members.filter((m) => m.id === 'S001').map((m) => m.role),
            mine: Object.keys(claim.roles).filter((r) => claim.roles[r] === 'S001'),
            claim: { teamId: claim.teamId, week: claim.week, teamSize: claim.teamSize },
            onRoster: store.teams.T001.roster.includes(ACCOUNT),
        };
    };
    const teamFor = (role, specialization = 'hvac-refrigeration') => ({
        teamName: 'Team Demo', teamCode: 'MARS-DEMO', teamId: 'T001', classId: 'C00', teamVerified: true, isCaptain: false,
        teamMembers: [{ id: 'S001', name: 'Student S001', email: ACCOUNT, role }],
        teamMaxSize: 4, teamRosterSize: 4, role, roleWeek: 6, specialization,
    });

    place('/scene-viewer.html', station('critic'), cells);
    assert.deepEqual(held(), {
        team: teamFor('critic'), members: ['critic'], mine: ['critic'],
        claim: { teamId: 'T001', week: 6, teamSize: 4 }, onRoster: true,
    }, 'a station opened as the Critic');
    assert.equal(cells['marsvet-student-id'], 'S001');
    assert.equal(cells.marsvet_guest_mode, undefined, 'no guest: a guest\'s findings are dropped when a station opens');

    // The next station with another role: the new role, the old claim gone.
    place('/scene-viewer.html', station('navigator'), cells);
    assert.deepEqual([held().team.role, held().members, held().mine], ['navigator', ['navigator'], ['navigator']], 'the next station');
    place('/index.html', '?resume=ar&scenario=hvac-refrigeration-01&location=0&lang=en&role=recorder&writing=1', cells);
    assert.deepEqual([held().team.role, held().mine], ['recorder', ['recorder']], 'a report opened as the Recorder');
    place('/scene-viewer.html', station('narrator', 'tourism-03'), cells);
    assert.deepEqual(held().team, teamFor('narrator', 'tourism'), 'a tourism station');

    // A camera demo an older build seeded without the account on the roster.
    const older = seed('demo-cam:').cells;
    const store = JSON.parse(older.__fakefs);
    store.teams.T001.roster = store.teams.T001.roster.filter((e) => e !== ACCOUNT);
    older.__fakefs = JSON.stringify(store);
    place('/scene-viewer.html', station('critic'), older);
    assert.ok(JSON.parse(older.__fakefs).teams.T001.roster.includes(ACCOUNT), 'the account is put back');

    // Nothing written: not a station or its report, no role of the four, no team.
    for (const [why, path, search] of [
        ['the demo page', '/camera-demo.html', station('critic')],
        ['not a role', '/scene-viewer.html', station('teacher')],
        ['no role', '/scene-viewer.html', '?scenario=hvac-refrigeration-01&location=0'],
    ]) {
        const fresh = seed('demo-cam:').cells;
        const before = JSON.stringify(fresh);
        assert.equal(JSON.stringify(place(path, search, fresh)), before, why);
    }
    const empty = { __fakefs: '{}' };
    assert.deepEqual(place('/scene-viewer.html', station('critic'), empty), { __fakefs: '{}' }, 'no team in the store');
});
