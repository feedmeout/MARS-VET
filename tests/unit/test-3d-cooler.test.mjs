/**
 * The 3D test on the walk-in cooler card (test-3d-cooler.html, Thanos,
 * 9 December 2026).
 *
 * A test page only: it shows whether real 3D models make the camera view true
 * augmented reality before anything is paid for. This file pins what keeps it
 * apart from the study, and what it needs to show:
 *
 *   1. no other page or script links to it, so no student or teacher meets it;
 *   2. it loads nothing from the study's database and saves nothing (no
 *      Firebase, no analytics, no storage);
 *   3. every piece it shows has its model, inside the card's outline, and the
 *      station's tracker target exists;
 *   4. the camera's picture shows behind the models, and each pose goes on
 *      the screen with the camera frame it was computed from, the phone
 *      upright or sideways, the tracker using a phone camera's focal length;
 *   5. the station's markers, readings and animations sit on the 3D scene;
 *   6. the models carry their CC BY 4.0 credit, on the page and beside them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const PAGE = read('ar-app/test-3d-cooler.html');
const CODE = PAGE.replace(/<!--[\s\S]*?-->/g, '');   // the page without its comments

function files(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { if (name !== 'vendor' && name !== 'node_modules') out.push(...files(p)); }
        else if (/\.(html|js|json|mjs)$/.test(name)) out.push(p);
    }
    return out;
}

test('no other page or script links to the 3D test page', () => {
    const linking = files(app)
        .filter((p) => !p.endsWith('test-3d-cooler.html'))
        .filter((p) => readFileSync(p, 'utf8').includes('test-3d-cooler'))
        .map((p) => relative(repo, p));
    assert.deepEqual(linking, []);
});

test('the 3D test page loads nothing from the study and saves nothing', () => {
    for (const s of ['firebase', 'firestore', 'analytics', 'localStorage', 'sessionStorage', 'indexedDB', 'gtag']) {
        assert.ok(!CODE.toLowerCase().includes(s.toLowerCase()), `the page mentions ${s}`);
    }
    const scripts = [...CODE.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, [], 'the page loads no classic script of the app');
});

test('every piece has its model inside the card, and the tracker target exists', () => {
    const card = /w: (\d+), h: (\d+)/.exec(PAGE);
    assert.ok(card, 'the card size is stated');
    const [W, H] = [Number(card[1]), Number(card[2])];
    const pieces = [...PAGE.matchAll(/\{ id: '([a-z]+)',\s*box: \[([^\]]+)\]/g)].map((m) => ({ id: m[1], box: m[2].split(',').map(Number) }));
    assert.deepEqual(pieces.map((p) => p.id), ['door', 'evaporator', 'display', 'control', 'shelving']);
    for (const { id, box: [x, y, w, h] } of pieces) {
        assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= W && y + h <= H, `${id} lies inside the card`);
        const glb = resolve(app, 'assets/models/cooler', `${id}.glb`);
        assert.ok(existsSync(glb), `${id}.glb exists`);
        assert.equal(readFileSync(glb).subarray(0, 4).toString('latin1'), 'glTF', `${id}.glb is a binary glTF`);
    }
    // The shelves and the evaporator stand half as far out of the card as at first (9 Dec 2026).
    const depths = [...PAGE.matchAll(/\{ id: '([a-z]+)',\s*box: \[[^\]]+\],\s*depth: ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]);
    assert.equal(depths.length, 5);
    for (const [id, d] of depths) assert.ok(d > 0 && d <= 0.45, `${id} stands out ${d} of its depth`);
    for (const rel of [/art: '([^']+)'/.exec(PAGE)[1], /mind: '([^']+)'/.exec(PAGE)[1]]) {
        assert.ok(existsSync(resolve(app, rel)), `${rel} exists`);
    }
});

// MindAR puts the camera's video in the container at z-index -2. On the page
// of 9 Dec 2026 #stage had a black background and no stacking context of its
// own, so the background was painted over the video and the models stood on
// black, with no camera picture behind them.
test('the camera picture shows behind the models: #stage is a stacking context of its own', () => {
    const stage = /#stage\s*\{([^}]*)\}/.exec(CODE.replace(/\/\*[\s\S]*?\*\//g, ''));
    assert.ok(stage, '#stage has a rule');
    assert.match(stage[1], /isolation:\s*isolate/);
    assert.match(read('ar-app/vendor/mindar/1.2.5/mindar-image-three.prod.js'), /this\.video\.style\.zIndex = "-2"/,
        'MindAR still puts the video at z-index -2');
});

// The steadying (9 Dec 2026). On Thanos's phone the models trailed the phone
// and then jumped back onto the card: each pose came after the live video had
// moved on, and MindAR's default smoothing held slow movements back. The page
// now takes the poses raw and shows each one with the camera frame it was
// computed from, as the station page does (js/camera-mode.js).
test('the camera view shows each pose with the frame it came from, the poses raw', () => {
    assert.match(CODE, /filterMinCF:\s*1,\s*filterBeta:\s*1000/, 'the poses are raw');
    assert.match(CODE, /ctrl\.onUpdate = \(d\) =>/, 'the page takes the tracker\'s updates');
    assert.match(CODE, /ctrl\.inputLoader\.context\.canvas/, 'the frame is the tracker\'s own input frame');
    assert.match(CODE, /setAnimationLoop\(\(now\) => \{\s*steady\(\);\s*anim\.step\(now\);\s*renderer\.render/,
        'pose and frame go on the screen together, before the models are drawn');
    // Each pose goes on the screen as the tracker found it: the smoothed pose
    // tried on 9 Dec 2026 lagged whenever the phone moved, and the models swam.
    assert.match(CODE, /const showPose = \(d\) => \{\s*applyPose\(d\);\s*if \(TRACK && d\.worldMatrix\) track\(anchor\.group, mindar\.camera, shelfTop\);\s*\};/);
    assert.doesNotMatch(CODE, /projectionMatrix\.premultiply/, 'nothing warps the projection');
    // In the pinned MindAR build each camera frame is drawn onto the input
    // canvas before its pose is reported, and the next one only after.
    const ctrl = read('ar-app/vendor/mindar/1.2.5/controller-mGt1s8dJ.js');
    const loop = ctrl.slice(ctrl.indexOf('processVideo(t) {'), ctrl.indexOf('stopProcessVideo() {'));
    assert.equal(loop.split('this.inputLoader.loadInput(t)').length - 1, 1, 'one frame drawn per pass');
    assert.ok(loop.indexOf('this.inputLoader.loadInput(t)') < loop.indexOf('type: "updateMatrix"'), 'the frame is drawn before its pose is reported');
});

// When the tracker misses a frame but keeps the card, MindAR repeats the last
// pose it found; that pose belongs to an earlier frame and must not be shown
// with this one (9 Dec 2026, the models stood beside their pieces).
test('a pose repeated from an earlier frame is not shown with the new frame', () => {
    assert.match(CODE, /const state = ctrl\.trackingStates && ctrl\.trackingStates\[d\.targetIndex\];\s*if \(d\.worldMatrix && state && !state\.isTracking\) return;/);
    // The pinned build does repeat it: a frame it missed while still showing reports currentModelViewTransform.
    const ctrl = read('ar-app/vendor/mindar/1.2.5/controller-mGt1s8dJ.js');
    assert.match(ctrl, /i\.showing && \(i\.isTracking \? i\.trackMiss = 0 : \(i\.trackCount = 0, i\.trackMiss \+= 1/);
    assert.match(ctrl, /const a = this\._glModelViewMatrix\(i\.currentModelViewTransform, r\);/);
});

// The camera's lens (9 Dec 2026, "moving in and out", "coming to me"). MindAR
// takes every camera to see 45 degrees from the top of its picture to the
// bottom; a phone's main camera sees about 70 degrees across the long side.
// The page gives the tracker a phone camera's focal length before the card is
// added (the tracker and its worker take the lens then), and sizes the camera
// view again once MindAR has started.
test('the tracker gets a phone camera\'s focal length before it is given the card', () => {
    const ctrl = read('ar-app/vendor/mindar/1.2.5/controller-mGt1s8dJ.js');
    assert.match(ctrl, /h = 45 \* Math\.PI \/ 180, p = this\.inputHeight \/ 2 \/ Math\.tan\(h \/ 2\);/, 'the pinned MindAR takes 45 degrees');
    const from = ctrl.indexOf('  addImageTargetsFromBuffer(t) {'), add = ctrl.slice(from, ctrl.indexOf('  dispose() {', from));
    assert.match(add, /this\.tracker = new Q5\(i, o, this\.projectionTransform,/, 'the tracker takes the lens when the card is added');
    assert.match(add, /type: "setup",[\s\S]*projectionTransform: this\.projectionTransform,/, 'and so does its worker');
    assert.match(ctrl, /\bQQ as C\b/, 'the controller is exported as C');
    const three = read('ar-app/vendor/mindar/1.2.5/mindar-image-three.prod.js');
    assert.match(three, /\bC as Fd \} from "\.\/controller-mGt1s8dJ\.js";/, 'MindARThree builds that controller');
    assert.match(three, /await this\.controller\.addImageTargets\(this\.imageTargetSrc\)/);
    assert.match(CODE, /setLens\(\(await import\('\.\/vendor\/mindar\/1\.2\.5\/controller-mGt1s8dJ\.js'\)\)\.C\);\s*const mindar = new MindARThree\(/, 'the lens is set before MindAR starts');
    assert.match(CODE, /await mindar\.start\(\);\s*mindar\.resize\(\);/, 'and the camera view sized again after');

    // The lens, set on a stand-in for MindAR's controller.
    const at = CODE.indexOf('function setLens(Controller) {');
    const FOCAL = Number(/const FOCAL = ([\d.]+);/.exec(CODE)[1]);
    const setLens = new Function('FOCAL', CODE.slice(at, CODE.indexOf('\n        }\n', at) + 10) + '\nreturn setLens;')(FOCAL);
    class Stand {
        constructor(w, h) {
            const p = h / 2 / Math.tan(Math.PI / 8);
            this.inputWidth = w; this.inputHeight = h;
            this.projectionTransform = [[p, 0, w / 2], [0, p, h / 2], [0, 0, 1]];
        }
        _glProjectionMatrix(o) { return [o.projectionTransform[0][0], o.projectionTransform[1][1], o.width, o.height, o.near, o.far]; }
        addImageTargetsFromBuffer(buffer) { return { buffer, f: this.projectionTransform[0][0] }; }
    }
    setLens(Stand);
    const once = Stand.prototype.addImageTargetsFromBuffer;
    setLens(Stand);
    assert.equal(Stand.prototype.addImageTargetsFromBuffer, once, 'the lens is set only once');
    const f = 0.72 * 640;
    const upright = new Stand(480, 640);
    assert.deepEqual(upright.addImageTargetsFromBuffer('card'), { buffer: 'card', f }, 'the tracker gets the lens with the card');
    assert.deepEqual(upright.projectionMatrix, [f, f, 480, 640, 10, 100000], 'and the camera view with it');
    const sideways = new Stand(640, 480);
    sideways.addImageTargetsFromBuffer('card');
    assert.equal(sideways.projectionTransform[1][1], f, 'the same lens with the phone sideways');
    const across = 2 * Math.atan(320 / f) * 180 / Math.PI;
    assert.ok(across > 65 && across < 75, `${across.toFixed(1)} degrees across the long side`);
});

// The station's clue layer on the 3D scene: its three markers and readings,
// inside the card and each on a piece the page builds.
test('the station\'s markers and readings sit on the card, each on a piece that exists', () => {
    const ids = [...PAGE.matchAll(/\{ id: '([a-z]+)',\s*box:/g)].map((m) => m[1]);
    const marks = [...CODE.matchAll(/\{ n: (\d), at: \[(\d+), (\d+)\],\s*on: '([a-z]+)' \}/g)];
    assert.deepEqual(marks.map((m) => Number(m[1])), [1, 2, 3]);
    const tags = [...CODE.matchAll(/\{ lines: \[([^\]]+)\],\s*look: '([a-z]+)',\s*at: \[(\d+), (\d+)\], size: \[(\d+), (\d+)\],\s*on: '([a-z]+)' \}/g)];
    assert.deepEqual(tags.map((m) => m[1]), ["'6.0°C'", "'TARGET', '2–4°C'", "'420 RPM · LOW'", "'FROST on coil'", "'DEFROST 8/25 min'"]);
    const screens = [...CODE.matchAll(/\{ text: '([^']+)',\s*box: \[(\d+), (\d+), (\d+), (\d+)\], on: '([a-z]+)' \}/g)];
    assert.deepEqual(screens.map((m) => m[1]), ['DEFROST: 8 min']);
    for (const [, , x, y, on] of marks) assert.ok(x <= 1200 && y <= 800 && ids.includes(on), `marker on ${on}`);
    for (const m of tags) {
        const [x, y, w, h, on, look] = [m[3], m[4], m[5], m[6], m[7], m[2]].map((v, i) => (i < 4 ? Number(v) : v));
        assert.ok(x - w / 2 >= 0 && x + w / 2 <= 1200 && y - h / 2 >= 0 && y + h / 2 <= 800, `${m[1]} lies inside the card`);
        assert.ok(ids.includes(on), `${m[1]} sits on ${on}`);
        assert.match(CODE, new RegExp(`\\b${look}:\\s*\\{ bg:`), `${look} has a look`);
    }
    for (const [, text, x, y, w, h, on] of screens) {
        assert.ok(Number(x) + Number(w) <= 1200 && Number(y) + Number(h) <= 800 && ids.includes(on), `${text} on ${on}`);
    }
});

// Turning the phone between upright and sideways (9 Dec 2026): MindAR then
// draws each camera frame into its input canvas a quarter turned and turns
// the pose to fit the video; the page turns the frame back.
test('the steadying works with the phone turned: the frame is turned back as MindAR turned it', () => {
    assert.match(CODE, /const turned = src && sized && W !== H && src\.width === H && src\.height === W;/);
    assert.match(CODE, /g\.setTransform\(1, 0, 0, 1, W \/ 2, H \/ 2\);\s*g\.rotate\(-Math\.PI \/ 2\);\s*g\.drawImage\(src, -src\.width \/ 2, -src\.height \/ 2\);/);
    const ctrl = read('ar-app/vendor/mindar/1.2.5/controller-mGt1s8dJ.js');
    assert.match(ctrl, /t\.width === this\.height && t\.height === this\.width\) \{\s*let i = this\.context\.canvas\.width \/ 2, a = this\.context\.canvas\.height \/ 2, l = 90;\s*e\.save\(\), e\.translate\(i, a\), e\.rotate\(l \* Math\.PI \/ 180\), e\.drawImage\(t, -t\.width \/ 2, -t\.height \/ 2\)/,
        'MindAR turns the frame a quarter clockwise');
    assert.match(ctrl, /t\.width === this\.inputHeight && t\.height === this\.inputWidth && \(l = this\.getRotatedZ90Matrix\(l\)\)/, 'and turns the pose with it');
});

// The station's animations on the 3D scene: the counters, the fan on the
// card's own fan, and the frost glints at the scene's own points.
test('the animations follow the station: counters, the card\'s fan, the scene\'s frost glints', () => {
    assert.match(CODE, /readout: \{ dur: [\d.]+, text: \(p\) => \[\(5\.6 \+ 0\.4 \* p\)\.toFixed\(1\) \+ '°C'\] \}/);
    assert.match(CODE, /fan: +\{ dur: 1\.2, text: \(p\) => \[Math\.round\(420 \* p\) \+ ' RPM · LOW'\] \}/);
    // The fan sits on the card's fan (the evaporator group is drawn at 260, 156).
    const svg = read('ar-app/images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg');
    assert.match(svg, /<g transform="translate\(260,156\)">[\s\S]*?<circle cx="180" cy="60" r="22"/);
    assert.match(CODE, /const FAN = \{ at: \[440, 216\], r: 24, on: 'evaporator'/);
    const scene = read('ar-app/js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js');
    const points = /kind: 'glint', points: \[([^\]]+)\]/.exec(scene)[1];
    const fromScene = [...points.matchAll(/\{ x: (\d+), y: (\d+), s: (\d+) \}/g)].map((m) => m.slice(1).map(Number));
    const onPage = JSON.parse(/const GLINTS = \{ on: 'evaporator', points: (\[\[[^;]+\]\]) \};/.exec(CODE)[1]);
    assert.deepEqual(onPage, fromScene);
    assert.match(CODE, /anchor\.onTargetFound = \(\) => \{ anim\.restart\(\);/, 'the counters start again when the card is found');
});

test('the models carry their CC BY 4.0 credit, on the page and beside them', () => {
    assert.match(PAGE, /3D models made with Meshy \(meshy\.ai\), CC BY 4\.0/);
    const credits = read('ar-app/assets/models/cooler/CREDITS.md');
    assert.match(credits, /Meshy/);
    assert.match(credits, /CC BY 4\.0/);
});
