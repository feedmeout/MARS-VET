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
 *      upright or sideways, with the tilt calmed;
 *   5. the station's markers, readings and animations sit on the 3D scene;
 *   6. the models carry their CC BY 4.0 credit, on the page and beside them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

// The tilt (9 Dec 2026, "the boxes are shaking"): the models are drawn with a
// smoothed tilt, and the drawing is warped so that the card's outline lands
// where the raw pose puts it. The shelves and the evaporator stand half as far
// out of the card as before.
test('the tilt is calmed, the card\'s outline kept where the tracker puts it, and no piece stands far out', () => {
    assert.match(CODE, /qs\.slerp\(q, /, 'the tilt is smoothed');
    assert.match(CODE, /const g = homography\(project\(smooth\), project\(group\.matrix\)\);/, 'the smoothed outline is mapped onto the raw one');
    assert.match(CODE, /ps\.lerp\(pos, b\);/, 'the distance is smoothed as well (the models moved in and out)');
    assert.match(CODE, /const TURN_PER_SECOND = 60, DISTANCE_PER_SECOND = 1;/, 'a flip of the tilt can pull the pose only so fast');
    assert.match(CODE, /camera\.projectionMatrix\.premultiply\(warp\);/, 'the warp is applied after the projection');
    // The warp changes each point's w; with z halved no depth leaves the
    // range (parts of the models were cut off along a slanting line, 9 Dec 2026).
    assert.match(CODE, /warp\.set\(g\[0\], g\[1\], 0, g\[2\], g\[3\], g\[4\], 0, g\[5\], 0, 0, 0\.5, 0, g\[6\], g\[7\], 0, 1\);/);
    const depths = [...PAGE.matchAll(/\{ id: '([a-z]+)',\s*box: \[[^\]]+\],\s*depth: ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]);
    assert.equal(depths.length, 5);
    for (const [id, d] of depths) assert.ok(d > 0 && d <= 0.45, `${id} stands out ${d} of its depth`);

    // The homography itself, run on points.
    const start = CODE.indexOf('function homography(src, dst) {');
    const end = CODE.indexOf('\n        }\n', start);
    const homography = new Function(CODE.slice(start, end + 10) + '\nreturn homography;')();
    const src = [[-0.6, 0.4], [0.7, 0.35], [0.65, -0.45], [-0.55, -0.4]];
    const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
    assert.ok(close(homography(src, src), [1, 0, 0, 0, 1, 0, 0, 0]), 'four points onto themselves give no warp');
    const H = [1.05, 0.02, 0.01, -0.03, 0.97, -0.02, 0.04, -0.03];
    const apply = ([x, y]) => { const w = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
    assert.ok(close(homography(src, src.map(apply)), H), 'a known warp is found again');
    assert.equal(homography([[0, 0], [0, 0], [0, 0], [0, 0]], src), null, 'degenerate points give no warp');
});

// The calmed pose, run on poses with the pinned three.js: the jumps of the
// tilt are smoothed, a two-frame flip barely shows, a real turn is followed,
// and the card's outline still lands exactly where the tracker saw it.
test('the calmed pose smooths the jumps, barely shows a flip, follows a turn and keeps the outline', async () => {
    const THREE = await import(pathToFileURL(resolve(app, 'vendor/three/0.160.1/three.module.min.js')).href);
    const fn = (name) => { const i = CODE.indexOf(`function ${name}(`); return CODE.slice(i, CODE.indexOf('\n        }\n', i) + 10); };
    const poseCalmer = new Function('THREE', 'CARD', 'RAW_TILT', fn('homography') + fn('poseCalmer') + '\nreturn poseCalmer;')(THREE, { w: 1200, h: 800 }, false);
    const camera = new THREE.PerspectiveCamera(50, 0.5, 10, 100000);
    camera.updateProjectionMatrix();
    const calm = poseCalmer(camera);
    const group = new THREE.Group();
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    const truth = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.15, 0.05));
    const place = new THREE.Vector3(30, -20, -1600), size = new THREE.Vector3(1200, 1200, 1200);
    const raw = (q, wobble = 0) => new THREE.Matrix4().compose(place.clone().multiplyScalar(1 + wobble), q, size);
    const turned = (deg, x, y) => truth.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x * deg * Math.PI / 180, y * deg * Math.PI / 180, 0)));
    const off = (m) => { const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q.angleTo(truth) * 180 / Math.PI; };
    const plain = new THREE.PerspectiveCamera(50, 0.5, 10, 100000);   // the projection never warped
    plain.updateProjectionMatrix();
    const corners = (P, m) => [[-0.5, 1 / 3], [0.5, 1 / 3], [0.5, -1 / 3], [-0.5, -1 / 3]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(new THREE.Matrix4().multiplyMatrices(P, m)));
    let t = 0, rawOff = 0, calmOff = 0;
    for (let i = 0; i < 80; i++) {                          // jumps of about two degrees, at 20 poses a second
        const m = raw(turned(4, rand(), rand()), 0.02 * rand());
        group.matrix.copy(m);
        calm.apply(group, (t += 0.05));
        const want = corners(plain.projectionMatrix, m), got = corners(camera.projectionMatrix, group.matrix);
        if (i === 79) want.forEach((p, k) => { assert.ok(Math.abs(p.x - got[k].x) < 1e-6 && Math.abs(p.y - got[k].y) < 1e-6, 'the outline lands where the tracker saw it'); });
        if (i >= 20) { rawOff += off(m); calmOff += off(group.matrix); }
    }
    assert.ok(calmOff < 0.5 * rawOff, `the jumps are smoothed (${(calmOff / 60).toFixed(2)} against ${(rawOff / 60).toFixed(2)} degrees)`);
    for (let i = 0; i < 2; i++) { group.matrix.copy(raw(turned(20, 1, 0))); calm.apply(group, (t += 0.05)); }
    assert.ok(off(group.matrix) < 7, `a two-frame flip of 20 degrees moves the models ${off(group.matrix).toFixed(1)} degrees`);
    for (let i = 0; i < 20; i++) { group.matrix.copy(raw(turned(30, 0, 1))); calm.apply(group, (t += 0.05)); }
    const left = group.matrix.clone();
    group.matrix.copy(raw(turned(30, 0, 1)));
    const q = new THREE.Quaternion(); left.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const qWant = new THREE.Quaternion(); group.matrix.decompose(new THREE.Vector3(), qWant, new THREE.Vector3());
    assert.ok(q.angleTo(qWant) * 180 / Math.PI < 3, 'a real turn of 30 degrees is followed within a second');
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
