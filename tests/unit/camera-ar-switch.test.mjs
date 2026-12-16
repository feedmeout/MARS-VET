/**
 * Camera AR mode: the safety switch, on as it ships, and off as it can be set again.
 *
 * The camera AR mode is built behind CAMERA_AR_ENABLED in
 * ar-app/js/camera-ar-config.js. It ships on, for the pilots: every
 * student in an AR class sees each station that has a card through the camera,
 * the consent screen carries its camera line, the hub has "Station cards".
 * Setting the switch back to `false` must restore everything as it was, and
 * the P3 claims check (the P3 claims check, C4) and the copy linter's
 * `no-markers` rule describe that switched-off app. So this file pins both:
 *
 *   1. the switch ships on, live host included, with no opt-in;
 *   2. switched off, only a local test server can turn it on for one tab — the
 *      live host ignores every test opt-in — and the camera demo still runs in
 *      its demonstration tabs;
 *   3. switched off, the scene viewer gets no camera frame for any station or
 *      role, never asks for the camera and loads no tracker;
 *   4. switched off, the consent screen gains no line and the hub's QR section
 *      no "Station cards"; on, as it ships, it gains both;
 *   5. the camera is requested in exactly one file (js/camera-mode.js), and
 *      that file only acts through forStation, which the switch gates;
 *   6. the camera wording lives only in the camera mode's own files — the
 *      copy linter exempts exactly those from `no-markers` and nothing else;
 *   7. the camera permission follows the task: camera=(self) on
 *      scene-viewer.html and on the 3D test page (test-3d-cooler.html, which
 *      no student page links to), camera=() on every other
 *      route;
 *   8. only demos and local test opt-ins can choose the view.
 * "Switched off" is the shipped config with that one line set to false.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import minimatch from 'minimatch';
import { fn, readSource, repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);
const CONFIG = read('ar-app/js/camera-ar-config.js');
const SWITCH_LINE = /^( {4}var CAMERA_AR_ENABLED = )(true|false);$/m;
// The config as it ships, with the one switch line set to false.
const CONFIG_OFF = CONFIG.replace(SWITCH_LINE, '$1false;');
const MODE = read('ar-app/js/camera-mode.js');
const CARDS = read('ar-app/js/station-cards.js');

/** The config (switched off unless `config` says otherwise, + optional modules) in a vm on a given host. */
function load({ host = 'ar-vet.web.app', optIn = undefined, storageOptIn = false, session = {}, extra = [], config = CONFIG_OFF } = {}) {
    const added = [];
    const el = (tag) => ({
        tag, children: [], id: '', textContent: '', className: '', dataset: {}, style: {},
        setAttribute() {}, addEventListener() {}, classList: { add() {}, remove() {} },
        get firstChild() { return this.children[0] || null; },
        appendChild(c) { this.children.push(c); added.push(c); return c; },
    });
    const list = el('ul');
    const qr = el('div');
    const document = {
        readyState: 'complete', documentElement: { getAttribute: () => 'en' },
        addEventListener() {}, createElement: el, createDocumentFragment: () => el('#fragment'),
        head: el('head'),
        querySelector: (s) => (s === '#consent-screen .consent-section .consent-list' ? list : null),
        getElementById: (id) => (id === 'qr-section' ? qr : null),
    };
    let asked = 0;
    const win = {
        document, console: { log() {}, warn() {}, error() {} },
        location: { hostname: host, href: `https://${host}/scene-viewer.html` },
        MARSVET_CAMERA_AR_TEST: optIn,
        sessionStorage: { getItem: (k) => (storageOptIn && k === 'camera-ar-test' ? '1' : (k in session ? session[k] : null)) },
        localStorage: { getItem: () => null },
        navigator: { mediaDevices: { getUserMedia() { asked += 1; return Promise.reject(new Error('asked')); } } },
        setTimeout() { return 0; }, clearTimeout() {}, requestAnimationFrame() { return 0; },
        addEventListener() {}, fetch() { asked += 100; return Promise.reject(new Error('fetched')); },
        URL,
    };
    win.window = win;
    const ctx = vm.createContext(win);
    for (const [name, src] of [['camera-ar-config.js', config], ...extra]) vm.runInContext(src, ctx, { filename: name });
    return { win, added, asked: () => asked };
}

// ── 1. the switch ──────────────────────────────────────────────────────────
test('the switch ships on: the live host, with no opt-in (for the pilots)', () => {
    assert.match(CONFIG, /^ {4}var CAMERA_AR_ENABLED = true;$/m, 'CAMERA_AR_ENABLED is committed as true');
    const cfg = load({ config: CONFIG }).win.CameraARConfig;
    assert.equal(cfg.SWITCH, true);
    assert.equal(cfg.enabled(), true, 'on the live host, no test flag, no demo tab');
    // ...and "switched off" below really is off: the one line, set to false.
    assert.notEqual(CONFIG_OFF, CONFIG, 'the switch line moved');
    assert.equal(load().win.CameraARConfig.SWITCH, false);
    assert.equal(load().win.CameraARConfig.enabled(), false);
});

test('as shipped, only a local test server can run a tab as if the switch were off (the tests of the screen view)', () => {
    for (const host of ['ar-vet.web.app', 'ar-vet.firebaseapp.com', 'example.org']) {
        const cfg = load({ host, optIn: false, config: CONFIG }).win.CameraARConfig;
        assert.equal(cfg.enabled(), true, `${host}: the false flag is ignored on a real host`);
        assert.equal(cfg.SWITCH, true);
    }
    for (const host of ['127.0.0.1', 'localhost']) {
        assert.equal(load({ host, config: CONFIG }).win.CameraARConfig.enabled(), true, `${host}, no flag: as shipped`);
        const off = load({ host, optIn: false, config: CONFIG });
        // optIn: false sets window.MARSVET_CAMERA_AR_TEST = false, the opt-out.
        assert.equal(off.win.CameraARConfig.enabled(), false, `${host}, the flag set to false`);
        assert.equal(off.win.CameraARConfig.SWITCH, false, 'the switch as the tab sees it');
        const demo = load({ host, optIn: false, config: CONFIG, session: { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' } });
        assert.equal(demo.win.CameraARConfig.enabled(), true, `${host}: a camera-demo tab still has the camera`);
    }
});

test('as shipped, the ordinary demo keeps the screen view; the camera demo has the camera', () => {
    for (const host of ['ar-vet.web.app', '127.0.0.1']) {
        assert.equal(load({ host, config: CONFIG, session: { 'marsvet-demo-mode': '1' } }).win.CameraARConfig.enabled(), false,
            `${host}: demo.html's entries (a demo tab, not a camera-demo tab)`);
        assert.equal(load({ host, config: CONFIG, session: { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' } }).win.CameraARConfig.enabled(), true,
            `${host}: camera-demo.html's tab`);
        assert.equal(load({ host, config: CONFIG }).win.CameraARConfig.enabled(), true, `${host}: a student, no demo`);
    }
});

test('switched off, only a local test server can turn it on, for its own tab', () => {
    for (const host of ['ar-vet.web.app', 'ar-vet.firebaseapp.com', 'ar-vet--staging-abc.web.app', 'example.org']) {
        assert.equal(load({ host, optIn: true, storageOptIn: true }).win.CameraARConfig.enabled(), false, host);
    }
    for (const host of ['127.0.0.1', 'localhost']) {
        assert.equal(load({ host }).win.CameraARConfig.enabled(), false, `${host} without an opt-in`);
        assert.equal(load({ host, optIn: true }).win.CameraARConfig.enabled(), true, `${host}, window opt-in`);
        assert.equal(load({ host, storageOptIn: true }).win.CameraARConfig.enabled(), true, `${host}, tab opt-in`);
    }
});

test('...and the camera demo, only in a demonstration tab (sample data, nothing saved)', () => {
    // camera-demo.html sets both flags. The demo flag is what swaps the
    // backend for the in-browser stand-in, so the camera never runs on the
    // live host against the study's database.
    const both = { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' };
    for (const host of ['ar-vet.web.app', '127.0.0.1']) {
        const cfg = load({ host, session: both }).win.CameraARConfig;
        assert.equal(cfg.enabled(), true, `${host}: a camera-demo tab`);
        assert.equal(cfg.cameraDemo(), true);
        assert.equal(load({ host, session: { 'marsvet-camera-demo': '1' } }).win.CameraARConfig.enabled(), false,
            `${host}: the camera-demo flag without the demo backend does nothing`);
        assert.equal(load({ host, session: { 'marsvet-demo-mode': '1' } }).win.CameraARConfig.enabled(), false,
            `${host}: the ordinary demo keeps the screen view`);
    }
    const DEMO = read('ar-app/js/camera-demo.js');
    assert.match(DEMO, /sessionStorage\.setItem\('marsvet-demo-mode', '1'\);\s*sessionStorage\.setItem\('marsvet-camera-demo', '1'\);/,
        'the camera demo page makes its tab a demonstration tab');
    const DEMO_HTML = read('ar-app/demo.html');
    // Back on the demo page the tab leaves the camera demo, before any entry
    // is pressed, so the student and teacher entries run the ordinary demo.
    const firstScript = DEMO_HTML.slice(DEMO_HTML.indexOf('<script>'), DEMO_HTML.indexOf("var link = document.querySelector('a.teacher');"));
    assert.match(firstScript, /^try \{ sessionStorage\.removeItem\('marsvet-camera-demo'\); \}/m,
        'demo.html clears the camera flag when it loads');
    assert.match(DEMO_HTML, /<a class="camera" href="camera-demo\.html">/, 'and the demo page links the camera demo');
});

// ── 2. the scene viewer ────────────────────────────────────────────────────
test('switched off, no station gets the camera and nothing is asked for', () => {
    const p = load({ extra: [['camera-mode.js', MODE]] });
    const CAM = p.win.CameraAR;
    for (const file of readdirSync(resolve(repo, 'ar-app/js/ar-scenes')).filter((f) => f.endsWith('.js'))) {
        const src = read('ar-app/js/ar-scenes/' + file);
        const scenarioId = /scenarioId:\s*'([^']+)'/.exec(src)[1];
        const locationId = /locationId:\s*'([^']+)'/.exec(src)[1];
        const targetImg = /targetImg:\s*'([^']+)'/.exec(src)[1];
        for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
            const frame = CAM.forStation({
                scenarioId, locationId, locationIndex: 0, role, condition: 'AR_ASYMMETRIC',
                scene: { targetImg }, container: { appendChild() {}, classList: { add() {}, remove() {} } }, entryKey: file + role,
            });
            assert.equal(frame, null, `${file} ${role}`);
        }
    }
    CAM.start();
    assert.equal(p.asked(), 0, 'getUserMedia was never called and no target was fetched');
    assert.equal(CAM.state(), null);
});

test('the scene viewer asks the camera mode on every activation and keeps the screen view when it says no', () => {
    const SV = read('ar-app/scene-viewer.html');
    const fn = SV.slice(SV.indexOf('function activateOverlayForLocation('), SV.indexOf('var freshCameraEntry = false;'));
    assert.match(fn, /cameraFrame = cameraFrameFor\(overlayCtx, locRef, locIndex\);/);
    assert.match(fn, /if \(cameraFrame\) overlayCtx\.camera = cameraFrame;/, 'only a frame turns the camera on');
    assert.match(fn, /if \(cameraFrame && window\.CameraAR\)/, 'and only then is the camera started');
    assert.match(fn, /if \(!window\.CameraAR \|\| typeof window\.CameraAR\.forStation !== 'function'\) return null;/);
    // The scripts are loaded, in order, after the scene configs they read.
    const cfgAt = SV.indexOf('<script src="js/camera-ar-config.js"></script>');
    const modeAt = SV.indexOf('<script src="js/camera-mode.js"></script>');
    assert.ok(SV.indexOf('<script src="js/ar-overlay.js"></script>') < cfgAt && cfgAt < modeAt);
    // MindAR is never a script tag: it is imported when a station starts.
    assert.ok(!/<script[^>]+vendor\/mindar/.test(SV));
});

// ── 3. the consent screen and the hub ──────────────────────────────────────
test('switched off, the consent screen gains no line and the hub no station cards', () => {
    const off = load({ extra: [['station-cards.js', CARDS]] });
    assert.equal(off.win.CameraARConfig.addConsentLine(), null);
    assert.equal(off.win.StationCards.mount(), null);
    assert.deepEqual(off.added, [], 'nothing was added to any page');

    // The same code with the switch on (local test server) does add them,
    // so the two checks above can fail.
    const on = load({ host: '127.0.0.1', optIn: true, extra: [['station-cards.js', CARDS]] });
    const li = on.win.CameraARConfig.addConsentLine();
    assert.ok(li && /stay on your device/.test(li.textContent), 'the one consent line');
    assert.ok(on.win.StationCards.mount(), 'the station cards block');
    // ...and so does the app as it ships, on the live host.
    const shipped = load({ config: CONFIG, extra: [['station-cards.js', CARDS]] });
    assert.ok(/stay on your device/.test((shipped.win.CameraARConfig.addConsentLine() || {}).textContent || ''), 'as shipped: the consent line');
    assert.ok(shipped.win.StationCards.mount(), 'as shipped: the station cards');
});

// ── 4. the camera is requested in one place ────────────────────────────────
test('getUserMedia appears only in js/camera-mode.js', () => {
    const hits = [];
    const walk = (d) => {
        for (const n of readdirSync(d)) {
            const full = join(d, n);
            if (statSync(full).isDirectory()) { if (n !== 'vendor' && n !== 'node_modules') walk(full); continue; }
            if (!/\.(js|html)$/.test(n)) continue;
            if (/getUserMedia|mediaDevices|enumerateDevices/.test(readSource(full, 'utf8'))) hits.push(relative(repo, full).split('\\').join('/'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(hits, ['ar-app/js/camera-mode.js']);
    // The vendored MindAR image build does not open the camera itself.
    for (const f of ['mindar-image.prod.js', 'controller-mGt1s8dJ.js', 'ui-fBadYuor.js']) {
        assert.ok(!/getUserMedia/.test(read('ar-app/vendor/mindar/1.2.5/' + f)), f);
    }
});

// ── 5. the copy linter ─────────────────────────────────────────────────────
test('the no-markers rule still covers every surface but the camera mode\'s own files', () => {
    const AUDIT = read('tests/audit-copy.mjs');
    const set = /const CAMERA_MODE_FILES = new Set\(\[([^\]]*)\]\);/.exec(AUDIT);
    assert.ok(set, 'CAMERA_MODE_FILES moved');
    assert.deepEqual([...set[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(),
        ['camera-demo.html', 'js/camera-ar-config.js', 'js/camera-demo.js', 'js/camera-mode.js', 'js/station-cards.js']);
    assert.match(AUDIT, /if \(rule\.id === 'no-markers' && CAMERA_MODE_FILES\.has\(file\)\) continue;/,
        'the exemption is the no-markers rule only, for those files only');
    assert.match(AUDIT, /\{ id: 'no-markers', re: \/\\bAR markers\?\\b\|/, 'the rule itself is unchanged');
    // The camera copy is in those files and nowhere a student sees with the switch off.
    // Comments are for readers of the code, not for students: strip them.
    const visible = (src) => src.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1 ');
    for (const f of ['ar-app/index.html', 'ar-app/scene-viewer.html', 'ar-app/hub.html', 'ar-app/js/login-i18n.js', 'ar-app/js/hub-i18n.js']) {
        const src = visible(read(f));
        for (const s of ['finds the station card', 'Try camera again', 'Point at the station card', 'Camera pictures', 'Do not laminate']) {
            assert.ok(!src.includes(s), `${f} carries camera-mode copy "${s}"`);
        }
    }
});

// ── 6. the camera permission ───────────────────────────────────────────────
test('camera=(self) on scene-viewer.html and the 3D test page only, camera=() everywhere else', () => {
    const FB = JSON.parse(read('firebase.json'));
    const headersFor = (pathname) => {
        const out = {};
        for (const block of FB.hosting.headers) {
            if (!minimatch(pathname, block.source)) continue;
            for (const h of block.headers) out[h.key] = h.value;
        }
        return out;
    };
    const camera = (p) => /(^|,\s*)camera=(\([^)]*\))/.exec(headersFor(p)['Permissions-Policy'] || '')?.[2];
    assert.equal(camera('/scene-viewer.html'), '(self)');
    assert.equal(camera('/test-3d-cooler.html'), '(self)');
    assert.equal(headersFor('/test-3d-cooler.html')['Permissions-Policy'], headersFor('/scene-viewer.html')['Permissions-Policy']);
    for (const p of ['/', '/index.html', '/hub.html', '/student-login.html', '/student-progress.html', '/teacher-login.html',
        '/demo.html', '/paper-survey.html', '/research-questionnaire.html', '/teacher-dashboard/index.html',
        '/analytics/teacher-dashboard.html', '/offline.html']) {
        assert.equal(camera(p), '()', p);
    }
    // The other directives are the same on the scene viewer as everywhere.
    assert.equal(headersFor('/scene-viewer.html')['Permissions-Policy'].replace('camera=(self)', 'camera=()'),
        headersFor('/index.html')['Permissions-Policy']);
    // The one block that sets camera=() for every path still does.
    const blocks = FB.hosting.headers.filter((b) => b.headers.some((h) => h.key === 'Permissions-Policy' && /camera=\(\)/.test(h.value)));
    assert.deepEqual(blocks.map((b) => b.source), ['**']);
});

// ── 7. the camera button (MV-X-03). Fails against the unmodified tree: 2 of 3.
test('class tabs ignore a stored choice while demo and local test choices hold', () => {
    for (const host of ['ar-vet.web.app', '127.0.0.1']) {
        const student = load({ host, config: CONFIG }).win.CameraARConfig;
        assert.equal(student.available(), true, host);
        assert.equal(student.wanted(), true, host);
        assert.equal(load({ host, config: CONFIG, session: { 'marsvet-camera-choice': 'off' } }).win.CameraARConfig.wanted(), true,
            host + ': an earlier choice cannot turn off the class camera');
        assert.equal(load({ host, config: CONFIG, session: { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1', 'marsvet-camera-choice': 'off' } }).win.CameraARConfig.wanted(), false);
        const demo = load({ host, config: CONFIG, session: { 'marsvet-demo-mode': '1' } }).win.CameraARConfig;
        assert.equal(demo.available(), true, `${host}: the ordinary demo has the button`);
        assert.equal(demo.wanted(), false, `${host}: ...and opens on the screen`);
        assert.equal(load({ host, config: CONFIG, session: { 'marsvet-demo-mode': '1', 'marsvet-camera-choice': 'on' } }).win.CameraARConfig.wanted(),
            true, `${host}: turned on, the ordinary demo opens in the camera`);
    }
    // A tab whose storage refuses the write keeps the choice for the page.
    const memo = load({ host: 'localhost', optIn: true, config: CONFIG }).win.CameraARConfig;
    memo.setChoice(false);
    assert.equal(memo.choice(), 'off');
    assert.equal(memo.wanted(), false);
    memo.setChoice(true);
    assert.equal(memo.wanted(), true);
});

test('the scene viewer shows the button only in demos and opted-in local tests', () => {
    const viewer = read('ar-app/js/pages/scene-viewer/controller.js');
    const update = fn(viewer, 'updateCameraButton');
    for (const [options, visible] of [
        [{}, false], [{ host: 'localhost' }, false], [{ optIn: true }, false],
        [{ session: { 'marsvet-demo-mode': '1' } }, true],
        [{ session: { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' } }, true],
        [{ host: 'localhost', storageOptIn: true }, true],
    ]) {
        const { win } = load({ config: CONFIG, ...options });
        const btn = { hidden: false, classList: { toggle() {} }, querySelector() {} };
        win.document.getElementById = id => id === 'fd-cam' ? btn : null;
        win.AROverlay = { _state: { active: true } };
        let choices = 0;
        win.CameraAR = { usable: () => true, choose: () => { choices++; } };
        vm.runInNewContext(update + '\nupdateCameraButton()', { window: win, document: win.document, camStation: { info: {} }, cameraOn: () => true });
        assert.equal(btn.hidden, !visible, JSON.stringify(options));
        vm.runInNewContext(fn(viewer, 'toggleStationCamera') + '\ntoggleStationCamera()', {
            window: win, camStation: { info: {}, reactivate() {} }, cameraOn: () => true,
        });
        assert.equal(choices, visible ? 1 : 0);
    }
});

test('switched off, no camera button and no camera, whatever the tab chose', () => {
    for (const host of ['ar-vet.web.app', 'example.org']) {
        for (const session of [{}, { 'marsvet-camera-choice': 'on' }, { 'marsvet-demo-mode': '1', 'marsvet-camera-choice': 'on' }]) {
            const cfg = load({ host, session }).win.CameraARConfig;
            assert.equal(cfg.available(), false, `${host} ${JSON.stringify(session)}`);
            assert.equal(cfg.wanted(), false, `${host} ${JSON.stringify(session)}`);
        }
    }
    const info = {
        scenarioId: 'tourism-x1', locationId: 'tourism_x1_loc1', locationIndex: 0, role: 'narrator', condition: 'AR_ASYMMETRIC',
        scene: { targetImg: 'images/scenes/tourism-x1_tourism_x1_loc1_target.svg' },
    };
    const off = load({ session: { 'marsvet-camera-choice': 'on' }, extra: [['camera-mode.js', MODE]] }).win.CameraAR;
    assert.equal(off.usable(info), false, 'no station can use the camera');
    assert.equal(off._logic.eligible(info), false, 'and none opens in it');
    // The same station, as shipped: usable, except for a teacher, a paper arm or a scene with no printed card.
    const on = load({ config: CONFIG, extra: [['camera-mode.js', MODE]] }).win.CameraAR;
    assert.equal(on.usable(info), true);
    assert.equal(on.usable({ ...info, role: 'teacher' }), false, 'a teacher preview');
    assert.equal(on.usable({ ...info, condition: 'PAPER_ASYMMETRIC' }), false, 'a paper arm');
    assert.equal(on.usable({ ...info, scene: { targetImg: null } }), false, 'a scene with no printed card');
});
