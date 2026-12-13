/**
 * The stations' 3D models in the camera view's 3D room (js/ar-models.js,
 * drawn by js/ar-depth.js).
 *
 * Pins what the models must keep, at every station:
 *
 *   1. the maths: at rest (the eye straight in front of the card) every point
 *      of a model lands where the print has it, and as the view turns it
 *      moves as the room's layers do (s(z) times the eye's offset); the model
 *      fills its object's box on the card, its front at its part's depth; its
 *      normals stay normal to its surfaces; everything it draws lies in the
 *      rectangle the painter clears for it;
 *   2. the manifest: every station's models are files that exist, named by
 *      their content's hash, light enough for a phone (about 0.6 MB a
 *      station), each on a part of that station's room and inside the card;
 *   3. the switch: on for students (MODELS_SWITCH), ?models=off turns them
 *      off for one tab, never without the 3D room;
 *   4. how they load: only when the 3D view opens with them on, after the
 *      room, and only after the student taps "Tap to see in 3D" (on every
 *      phone; on an iPhone the same tap asks for motion access); three.js
 *      from the vendored copy through the page's import map;
 *      the files kept a year by the browser; a slow phone loses the models
 *      before the room;
 *   5. the tracker uses a phone camera's focal length (the lens fix), set
 *      before it is given the card.
 *
 * The drawing itself (the room at rest against the print, the models
 * turning) is pinned in tests/e2e/camera-depth-models.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

// The module is an ES module served as .js (a type every host serves to a
// module import); it imports nothing at its top, so it loads here as it is.
const SRC = read('ar-app/js/ar-models.js');
const M = await import('data:text/javascript;base64,' + Buffer.from(SRC).toString('base64'));

const D = (() => {
    const c = { console: { log() {}, warn() {} } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(read('ar-app/js/ar-depth.js'), c);
    return c.ARDepth;
})();
const L = D._logic;

const SCENES = (() => {
    const c = { console: { log() {}, warn() {} } };
    c.window = c;
    vm.createContext(c);
    for (const f of readdirSync(resolve(repo, 'ar-app/js/ar-scenes')).filter((n) => n.endsWith('.js')).sort()) {
        vm.runInContext(read('ar-app/js/ar-scenes/' + f), c);
    }
    const out = [];
    for (const byScn of Object.values(c.window.AR_SCENES)) {
        for (const [k, e] of Object.entries(byScn)) if (k === e.locationId) out.push(e);
    }
    return out;
})();

const DIR = 'ar-app/' + L.MODELS_DIR;
const MAN = JSON.parse(read(DIR + 'models.json'));

function gate({ host = 'ar-vet.web.app', search = '', flags = {}, source } = {}) {
    const store = { ...flags };
    const win = {
        location: { hostname: host, search, href: `https://${host}/scene-viewer.html${search}` },
        sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
        console: { log() {}, warn() {} },
    };
    win.window = win;
    vm.createContext(win);
    vm.runInContext(source || read('ar-app/js/camera-ar-config.js'), win);
    return win.CameraARConfig;
}

// A few points of the room's space, in front of the card and behind it.
const POINTS = [[100, 80, 0], [600, 400, 120], [1100, 700, -300], [250, 620, 260], [900, 150, -40]];
const EYES = [{ x: -300, y: -210 }, { x: 650, y: -250 }, { x: -200, y: 450 }, { x: 0, y: 0 }];

test('the room\'s constants are the models\' (the card, its centre, the eye\'s distance)', () => {
    assert.deepEqual(plain(M.ART), plain(L.ART));
    assert.equal(M.EYE_D, L.EYE_D);
    assert.deepEqual(plain(M.C), { x: L.ART.width / 2, y: L.ART.height / 2 });
    for (const z of [-400, -50, 0, 80, 300]) near(M.factor(z), L.factor(z), 1e-12, 'the depth factor at ' + z);
});

test('at rest every point of a model lands where the print has it; turned, it moves as the room\'s layers do', () => {
    for (const [X, Y, Z] of POINTS) {
        const p = M.warp(X, Y, Z);
        const rest = M.project(p, { x: 0, y: 0 });
        near(rest[0], X, 1e-9, 'x at rest'); near(rest[1], Y, 1e-9, 'y at rest');
        for (const e of EYES) {
            const q = M.project(p, e), s = M.factor(Z);
            near(q[0] - X, s * e.x, 1e-9, `x moved for the eye ${JSON.stringify(e)}`);
            near(q[1] - Y, s * e.y, 1e-9, `y moved for the eye ${JSON.stringify(e)}`);
        }
    }
    // The point on the card itself (depth 0) never moves.
    const p = M.warp(321, 123, 0);
    assert.deepEqual(M.project(p, { x: 500, y: -300 }).map((v) => +v.toFixed(9)), [321, 123]);
});

test('the view\'s frustum draws the card exactly on the canvas, from the eye at its offset', () => {
    const near0 = 20;
    for (const e of EYES) {
        const f = M.frustum(e, near0);
        assert.deepEqual(f.pos, [M.C.x + e.x, -(M.C.y + e.y), M.EYE_D]);
        // The card's corners (depth 0) through the near plane land on the frustum's edges.
        const at = (x, y) => [(x - f.pos[0]) * near0 / M.EYE_D, (-y - f.pos[1]) * near0 / M.EYE_D];
        near(at(0, 0)[0], f.left, 1e-9, 'left'); near(at(0, 0)[1], f.top, 1e-9, 'top');
        near(at(1200, 800)[0], f.right, 1e-9, 'right'); near(at(1200, 800)[1], f.bottom, 1e-9, 'bottom');
    }
    // The rest view onto one part's rectangle (the depth map).
    const R = { x: 100, y: 200, w: 300, h: 150 }, r = M.restFrustum(R, 50);
    assert.deepEqual(r.pos, [600, -400, M.EYE_D]);
    near(r.left, (100 - 600) * 50 / M.EYE_D, 1e-12, 'left'); near(r.right, (400 - 600) * 50 / M.EYE_D, 1e-12, 'right');
    near(r.top, (400 - 200) * 50 / M.EYE_D, 1e-12, 'top'); near(r.bottom, (400 - 350) * 50 / M.EYE_D, 1e-12, 'bottom');
});

test('a model fills its object\'s box on the card: its front at its part\'s depth, reaching back as deep as the manifest says', () => {
    const bb = { min: [-0.4, -0.9, -0.25], max: [0.6, 1.1, 0.35] };
    const art = [300, 200, 250, 180], zf = 60, deep = 90;
    const f = M.fitter(bb, art, zf, deep);
    assert.deepEqual(f.point(-0.4, 1.1, 0.35).map((v) => +v.toFixed(9)), [300, 200, 60], 'top left front: the box\'s top left, at the front');
    assert.deepEqual(f.point(0.6, -0.9, -0.25).map((v) => +v.toFixed(9)), [550, 380, -30], 'bottom right back: the far corner, deep behind');
    // Normals: the art's y runs down, and the fit's stretch is undone.
    assert.deepEqual(f.normal(0, 0, 1).map((v) => +v.toFixed(9)), [0, 0, 1]);
    assert.deepEqual(f.normal(0, 1, 0).map((v) => +v.toFixed(9)), [0, -1, 0]);
    const n = f.normal(1, 1, 0);
    near(Math.hypot(...n), 1, 1e-12, 'a unit normal');
    near(n[0] / -n[1], f.sy / f.sx, 1e-9, 'the stretch undone');
});

test('a model\'s normals stay normal to its surfaces once laid in the room', () => {
    // A small plane in the art's space: its points carried into the room, its
    // normal carried by warpNormal, still at right angles to the plane.
    const planes = [{ p: [400, 300, 50], n: [0.2, -0.5, 0.84] }, { p: [1000, 650, -200], n: [-0.7, 0.1, 0.7] }, { p: [150, 90, 180], n: [0, 0, 1] }];
    for (const { p, n } of planes) {
        const nn = Math.hypot(...n), u = n.map((v) => v / nn);
        const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const t1 = cross(u, Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]), t2 = cross(u, t1);
        const w = M.warpNormal(u, ...p), o = M.warp(...p);
        for (const t of [t1, t2]) {
            const q = M.warp(p[0] + t[0] * 1e-3, p[1] + t[1] * 1e-3, p[2] + t[2] * 1e-3);
            const d = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], len = Math.hypot(...d);
            near((d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / len, 0, 1e-6, 'the normal against the surface');
        }
        near(Math.hypot(...w), 1, 1e-12, 'a unit normal');
    }
});

test('everything a model draws lies in the rectangle the painter clears for it, hover included', () => {
    const art = [700, 250, 120, 90], zf = 140, zb = 20;
    for (const e of EYES) {
        for (const h of [{ x: 0, y: 0 }, { x: 4, y: -6 }]) {
            const r = M.screenRect(art, zf, zb, e, h);
            for (const z of [zf, zb, (zf + zb) / 2]) {
                for (const [X, Y] of [[700, 250], [820, 250], [700, 340], [820, 340]]) {
                    // The model's hover moves it on the card by h at its front.
                    const p = M.warp(X, Y, z), q = M.project(p, e);
                    const x = q[0] + h.x, y = q[1] + h.y;
                    assert.ok(x >= r.x - 1e-9 && x <= r.x + r.w + 1e-9 && y >= r.y - 1e-9 && y <= r.y + r.h + 1e-9,
                        `(${X}, ${Y}, ${z}) for the eye ${JSON.stringify(e)} at (${x}, ${y}) outside ${JSON.stringify(r)}`);
                }
            }
        }
    }
});

test('the fronts take the card\'s picture, from either side of a surface; the light makes a front as bright as the print', () => {
    assert.equal(M.frontWeight([0, 0, 1]), 1);
    assert.equal(M.frontWeight([0, 0, -1]), 1, 'a thin sheet seen from its back');
    assert.equal(M.frontWeight([1, 0, 0]), 0, 'a side');
    assert.equal(M.frontWeight([0, 0.995, M.FRONT_NONE]), 0);
    assert.equal(M.frontWeight([0, 0.9, M.FRONT_FULL]), 1);
    const mid = M.frontWeight([0, 0.97, (M.FRONT_NONE + M.FRONT_FULL) / 2]);
    assert.ok(mid > 0.4 && mid < 0.6, 'half way, about half');
    near(M.shade(M.LIGHT), 1 + (1 - M.AMBIENT) * (1 / M.LIGHT[2] - 1), 1e-12, 'towards the light, brighter');
    near(M.shade([M.LIGHT[0], M.LIGHT[1], M.LIGHT[2]].map((v) => -v)), M.AMBIENT, 1e-12, 'turned from it, the ambient share');
    // A front facing the eye is as bright as the print.
    const front = M.shade([0, 0, 1]);
    near(front, 1, 1e-12, 'a front');
    assert.ok(M.LIGHT[1] > 0 && M.LIGHT[0] < 0 && M.LIGHT[2] > 0, 'from above and to the left, in front');
});

test('at rest the room is the card: a model covers exactly what the print shows, its own colours only where the print cannot be laid', () => {
    // Pinned in the shader: the art's colour and transparency on what the eye
    // sees at rest, the model cut away (right through) where the print has
    // nothing of the object, two passes (the model's depth, then its nearest
    // surface, premultiplied).
    assert.match(SRC, /if \(cut > 0\.5 && pic\.a < CUT_ALPHA && \(w > 0\.5 \|\| near\(vArt\) < CUT_ALPHA\)\) discard;/);
    assert.match(SRC, /gl_FragColor = vec4\(col \* alpha, alpha\);/);
    assert.match(SRC, /it\.scene\.overrideMaterial = it\.depthMat;\s*r\.render\(it\.scene, view\);\s*it\.scene\.overrideMaterial = null;\s*r\.render\(it\.scene, view\);/);
    assert.match(SRC, /blendSrc: T\.OneFactor, blendDst: T\.OneMinusSrcAlphaFactor/);
    assert.ok(M.CUT_REACH > 0 && M.CUT_REACH <= 4, 'the cut reaches only a few units round the art');
    assert.ok(M.EDGE > 0 && M.EDGE <= 3 && M.UNDER >= 6 && M.UNDER <= 16);
    // One canvas for the page, never larger than GL_MAX_PX.
    assert.match(SRC, /if \(shared && !shared\.lost\) return shared;/);
    assert.ok(M.GL_MAX_PX <= 2.5e6);
    // three.js only when a station's models load, from the import map's names.
    assert.doesNotMatch(SRC, /^\s*import\s/m, 'no import at the top');
    assert.match(SRC, /import\('three'\)/);
    assert.match(SRC, /import\('three\/addons\/loaders\/GLTFLoader\.js'\)/);
    assert.match(SRC, /import\('three\/addons\/libs\/meshopt_decoder\.module\.js'\)/);
    // A station that shows one model at several parts loads its file once.
    assert.match(SRC, /if \(!files\.has\(f\)\) files\.set\(f, loader\.loadAsync\(opts\.base \+ f\)\);/);
});

test('every station\'s models: on a part of its room, inside the card, each file present', () => {
    assert.ok(Object.keys(MAN.stations).length >= 28, 'the stations with models');
    for (const [key, parts] of Object.entries(MAN.stations)) {
        const scene = SCENES.find((e) => L.modelKey(e) === key);
        assert.ok(scene, key + ': a station of the app');
        assert.ok(scene.depth, key + ': with a 3D room');
        const pl = L.plan(L.parseArt(read('ar-app/' + scene.targetImg)), scene.depth);
        const got = L.modelParts(pl.layers, parts);
        assert.deepEqual(plain(got.map((x) => x.layer.id)).sort(), Object.keys(parts).sort(), key + ': every model on a part of the room');
        for (const { layer, model } of got) {
            const what = `${key} ${layer.id}`;
            assert.ok(existsSync(resolve(repo, DIR + model.file)), what + ': its file');
            assert.ok(model.deep >= 2 && model.deep <= 800, what + ': a depth');
            const [x, y, w, h] = model.art, b = layer.box;
            assert.ok(w > 0 && h > 0, what + ': a box');
            // Inside its part's box, but where that box is cut at the card's edge (the object drawn on past it).
            assert.ok(x >= b.x - 2 && y >= b.y - 2, `${what}: ${model.art} inside ${JSON.stringify(b)}`);
            assert.ok(x + w <= b.x + b.w + 2 || b.x + b.w >= L.ART.width - 1, `${what}: right edge`);
            assert.ok(y + h <= b.y + b.h + 2 || b.y + b.h >= L.ART.height - 1, `${what}: bottom edge`);
        }
    }
    // No file the manifest does not use.
    const used = new Set(Object.values(MAN.stations).flatMap((p) => Object.values(p).map((m) => m.file)));
    const glbs = readdirSync(resolve(repo, DIR)).filter((n) => n.endsWith('.glb'));
    assert.deepEqual(glbs.filter((n) => !used.has(n)), [], 'every file in use');
    assert.deepEqual([...used].filter((n) => !glbs.includes(n)), [], 'every file there');
});

test('each model is light, named by its content\'s hash, and a station\'s models come to about 0.6 MB', () => {
    const size = (f) => statSync(resolve(repo, DIR + f)).size;
    for (const f of readdirSync(resolve(repo, DIR)).filter((n) => n.endsWith('.glb'))) {
        const m = /^[a-z0-9-]+\.([0-9a-f]{10})\.glb$/.exec(f);
        assert.ok(m, f + ': name.hash.glb');
        const bytes = readFileSync(resolve(repo, DIR + f));
        assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 10), m[1], f + ': the hash of its content');
        assert.ok(bytes.length < 400 * 1024, f + ': under 400 KB');
        // Meshopt geometry and a WebP texture.
        const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
        assert.ok((json.extensionsUsed || []).includes('EXT_meshopt_compression'), f + ': meshopt');
        assert.ok((json.images || []).every((i) => i.mimeType === 'image/webp'), f + ': a WebP texture');
        assert.ok(json.meshes.length === 1, f + ': one mesh');
    }
    for (const [key, parts] of Object.entries(MAN.stations)) {
        const kb = [...new Set(Object.values(parts).map((m) => m.file))].reduce((s, f) => s + size(f), 0) / 1024;
        assert.ok(kb <= 650, `${key}: ${kb.toFixed(0)} KB`);
    }
});

test('the paid models are the project\'s own; the free test models keep their CC BY credit', () => {
    const credits = read(DIR + 'CREDITS.md');
    assert.match(credits, /Meshy/);
    assert.match(credits, /paid plan/);
    assert.match(credits, /repository's licence/);
    assert.match(credits, /CC BY 4\.0/);
});

test('the switch: the models are on for students; ?models=off for one tab; never without the room', () => {
    assert.equal(gate().MODELS_SWITCH, true, 'shipped on');
    assert.equal(gate().models(), true, 'a student on the live host');
    assert.equal(gate({ search: '?scenario=x&models=off' }).models(), false, '?models=off turns them off for a tab');
    assert.equal(gate({ search: '?models=offline' }).models(), true, 'only the exact flag');
    assert.equal(gate({ search: '?depth=off' }).models(), false, 'no room, no models');
    const off = read('ar-app/js/camera-ar-config.js').replace('var MODELS_ENABLED = true;', 'var MODELS_ENABLED = false;');
    assert.notEqual(off, read('ar-app/js/camera-ar-config.js'), 'one line holds the switch');
    assert.equal(gate({ source: off }).models(), false, 'switched off: no student');
    assert.equal(gate({ source: off, search: '?models=on' }).models(), true, 'and ?models=on turns them on for a tab (phone tests)');
    assert.equal(gate({ source: off, search: '?models=on&depth=off' }).models(), false, 'never without the room');
    // The camera view asks the switch, and hands the answer to the room.
    const cm = read('ar-app/js/camera-mode.js');
    assert.match(cm, /function modelsOn\(\) \{ var c = cfg\(\); return !!\(c && typeof c\.models === 'function' && c\.models\(\)\); \}/);
    assert.match(cm, /models: modelsOn\(\) \}\);/);
    assert.match(cm, /'models ' \+ modelsLine\(c\)/, 'the readout has its line');
});

test('the models load only when the room is up with them on and the student has tapped, and a slow phone loses them before the room', () => {
    const dp = read('ar-app/js/ar-depth.js');
    assert.equal(L.MODELS_DIR, 'assets/models/stations/');
    assert.equal(L.MODELS_MODULE, 'js/ar-models.js');
    assert.equal(L.modelKey({ scenarioId: 'week0-ministry-01', locationId: 'licensing_counter' }), 'week0-ministry-01_licensing_counter');
    assert.equal(L.modelKey({}), null);
    const layers = [{ kind: 'wall', id: 'wall' }, { kind: 'part', id: 'desk' }, { kind: 'floor', id: 'lamp' }, { kind: 'part', id: 'lamp' }];
    assert.deepEqual(plain(L.modelParts(layers, { lamp: { file: 'a' }, desk: { file: 'b' } })).map((x) => x.layer.id), ['desk', 'lamp'], 'parts only, in the room\'s order');
    assert.deepEqual(plain(L.modelParts(layers, null)), []);
    assert.match(dp, /if \(!opts\.models \|\| mLoading \|\| mParts \|\| painter \|\| mFailed \|\| dead \|\| !planned\) return;/);
    // The manifest first (whether the station has models: the button's reason), the models only after the tap.
    assert.match(dp, /function startModels\(\) \{\s*if \(!mParts \|\| !modelsTapped \|\| mLoading \|\| painter \|\| mFailed \|\| dead\) return;/);
    assert.match(dp, /importModule\(new global\.URL\(MODELS_MODULE, d\.baseURI\)\.href\)/);
    assert.match(dp, /function wantsTap\(\) \{ return !!mParts && !modelsTapped && !mFailed && !mOff; \}/);
    assert.match(dp, /if \(wantsMotion\(\) \|\| wantsTap\(\)\) ensureButton\(\);/, 'the button at a station with models, on every phone');
    assert.match(dp, /if \(opts\.models\) \{ modelsTapped = true; startModels\(\); \}/, 'the tap shows the models');
    // The iPhone's question comes straight from the tap, before anything else it starts.
    const click = dp.slice(dp.indexOf("btn.addEventListener('click'"), dp.indexOf('opts.chrome.appendChild(btn);'));
    assert.ok(click.indexOf('asker.requestPermission()') > 0 && click.indexOf('asker.requestPermission()') < click.indexOf('startModels()'));
    assert.match(dp, /if \(modelsOn\(\)\) \{ mOff = 'slow'; costs = \[\]; lastDraw = null; return; \}\s*slow = true; setOn\(false\);/);
    assert.match(dp, /if \(painter\) \{ painter\.dispose\(\); painter = null; \}/, 'a station left gives its models back');
});

test('three.js comes from the vendored copy through the scene viewer\'s import map, before any module', () => {
    const page = read('ar-app/scene-viewer.html');
    const m = /<script type="importmap">\s*([\s\S]*?)\s*<\/script>/.exec(page);
    assert.ok(m, 'an import map');
    const map = JSON.parse(m[1]).imports;
    assert.equal(map.three, './vendor/three/0.160.1/three.module.min.js');
    assert.equal(map['three/addons/'], './vendor/three/0.160.1/examples/jsm/');
    for (const f of ['three.module.min.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/libs/meshopt_decoder.module.js', 'examples/jsm/utils/BufferGeometryUtils.js']) {
        assert.ok(existsSync(resolve(repo, 'ar-app/vendor/three/0.160.1/' + f)), f);
    }
    const first = page.search(/<script[^>]*type="module"/);
    assert.ok(first === -1 || page.indexOf('type="importmap"') < first, 'the map before any module');
    assert.doesNotMatch(page, /unpkg|jsdelivr|cdnjs/, 'no CDN');
});

test('the browser keeps each model file a year (its name changes with it); the module itself is checked each load', () => {
    const fb = JSON.parse(read('firebase.json'));
    const headers = (Array.isArray(fb.hosting) ? fb.hosting[0] : fb.hosting).headers;
    const rule = (src) => headers.find((h) => h.source === src);
    const glb = rule('/assets/models/stations/*.glb');
    assert.ok(glb, 'a rule for the stations\' models');
    assert.equal(glb.headers.find((h) => h.key === 'Cache-Control').value, 'public, max-age=31536000, immutable');
    assert.equal(rule('**/*.js').headers.find((h) => h.key === 'Cache-Control').value, 'no-cache, must-revalidate');
    assert.equal(rule('**/*.json').headers.find((h) => h.key === 'Cache-Control').value, 'no-cache, must-revalidate', 'the manifest');
});

test('the tracker sees with a phone camera\'s focal length, set before it is given the card; ?lens=mindar keeps MindAR\'s', () => {
    const cm = read('ar-app/js/camera-mode.js');
    assert.match(cm, /var LENS_FOCAL = 0\.72;/);
    // Each tracker made (the station's own card, then every card it knows).
    assert.match(cm, /if \(opts && opts\.lens\) setLens\(cc\);\s*var added = cc\.addImageTargetsFromBuffer\(buf\);/);
    assert.match(cm, /\{ filter: TRACKER_RAW, lens: lensOn\(\), cards: cards \}/);
    assert.match(cm, /return !\/\[\?&\]lens=mindar\(\?:&\|\$\)\/\.test\(/);
    // setLens as MindAR's constructor makes the projection, with the phone's focal length.
    const body = /function setLens\(ctrl\) \{([\s\S]*?)\n    \}/.exec(cm)[1];
    const ctrl = {
        inputWidth: 640, inputHeight: 480, projectionTransform: [[1, 0, 320], [0, 1, 240], [0, 0, 1]],
        _glProjectionMatrix(o) { this.got = o; return ['matrix']; },
    };
    new Function('ctrl', 'LENS_FOCAL', body)(ctrl, 0.72);
    near(ctrl.projectionTransform[0][0], 0.72 * 640, 1e-9, 'fx');
    near(ctrl.projectionTransform[1][1], 0.72 * 640, 1e-9, 'fy');
    assert.deepEqual(ctrl.projectionMatrix, ['matrix']);
    assert.equal(ctrl.got.near, 10); assert.equal(ctrl.got.far, 100000);
    assert.equal(ctrl.got.width, 640); assert.equal(ctrl.got.height, 480);
});
