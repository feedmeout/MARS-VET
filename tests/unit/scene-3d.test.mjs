/**
 * A teacher's scene in 3D (js/scene-3d.js), outside the browser.
 *
 * A scene built in the Scene Builder is one picture: js/object-pool.js joins
 * the background and the objects placed on it. "See in 3D" turns that picture
 * into the 3D room js/ar-depth.js plans from it (ARDepth.kit.scenePlan) and
 * draws each object that has a stock model (assets/models/stock/models.json)
 * as that model. Checked here:
 *   1. the plan of a joined scene: the background as the wall, each object a
 *      part in front of it in the teacher's order, a model's depth from the
 *      manifest, a flat object where there is no model, room for steam, a
 *      picture of another shape fitted as the screen shows it, and what makes
 *      a picture unusable;
 *   2. the stock models: every pool object in the manifest, each file light,
 *      named by its content's hash and in use, each model's box inside its
 *      object's picture; the files cached for good by the host;
 *   3. the switch, the words in both languages, and which pictures offer the
 *      view;
 *   4. the viewer's wiring: the scripts in order, the bar's button, the offer
 *      on every load and once a teacher's picture comes in, the language flip,
 *      the precache, and the findings panel back on a teacher's own scenario;
 *   5. one layer: the room in the picture's frame, the hint in the findings
 *      panel's flow, its text justified.
 * The browser checks are in tests/e2e/scene-3d.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

function load(files, extra = {}) {
    const c = { console: { log() {}, warn() {} }, ...extra };
    c.window = c;
    withMV(vm.createContext(c));
    for (const f of files) vm.runInContext(read(f), c, { filename: f });
    return c;
}
const D = load(['ar-app/js/ar-depth.js']).ARDepth;
const K = D.kit, L = D._logic;
const OP = load(['ar-app/js/object-pool.js']).ObjectPool;
const S3 = load(['ar-app/js/object-pool.js', 'ar-app/js/scene-3d.js']).Scene3D;

const STOCK = 'ar-app/assets/models/stock/';
const MAN = JSON.parse(read(STOCK + 'models.json'));
const PACK = JSON.parse(read('ar-app/assets/object-pool/marsvet-stem/pack.json'));
const LIB = 'assets/scene-library/marsvet-stem/science-lab-fault.svg';

// A scene as the Scene Builder joins it: x, y the object's centre and w its
// width, in % of the picture.
function place(id, x, y, w, motion = 'none') {
    const o = PACK.objects.find((p) => p.id === id);
    return {
        def: { key: PACK.id + '/' + o.id, pivot: o.pivot || null, emit: o.emit || null, width: o.width, height: o.height },
        svg: read('ar-app/assets/object-pool/marsvet-stem/' + o.file), x, y, w, motion
    };
}
const LAB = [place('microscope', 30, 62, 14), place('bunsen-burner', 62, 60, 7, 'pulse'), place('kettle', 80, 70, 10, 'steam')];
const joined = (objects = LAB, base = { svg: read('ar-app/' + LIB), src: LIB }, width = 1200, height = 800) =>
    OP.composeScene({ width, height, base, objects });
const PHOTO = { href: 'data:image/jpeg;base64,/9j/AAAA' };
const objectTags = (svg) => [...svg.matchAll(/<svg class="mv-o" data-obj="([^"]+)" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)]
    .map((m) => ({ key: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));

// ── 1. the plan ─────────────────────────────────────────────────────────────

test('the plan of a joined scene: the background is the wall, each object a part in front of it, in the teacher\'s order', () => {
    const svg = joined();
    const p = K.scenePlan(svg, MAN);
    assert.deepEqual(plain(p.problems), []);
    assert.deepEqual(plain(p.layers.map((l) => [l.id, l.kind, l.key || null])),
        [['wall', 'wall', null], ['o1', 'part', 'marsvet-stem/microscope'], ['o2', 'part', 'marsvet-stem/bunsen-burner'], ['o3', 'part', 'marsvet-stem/kettle']]);
    assert.equal(p.layers[0].s, L.factor(0), 'the wall stays where the picture is');
    assert.deepEqual(plain(p.cfg), { wall: { z: 0, y: K.ART.height }, rim: false }, 'a picture has no card edge to draw');
    assert.deepEqual(plain(p.fit), { W: 1200, H: 800, s: 1, ox: 0 });
    // Each part's box is its object's place in the picture.
    const tags = objectTags(svg);
    tags.forEach((t, i) => {
        const b = p.layers[i + 1].box;
        near(b.x, t.x, 1e-9, t.key + ' x'); near(b.y, t.y, 1e-9, t.key + ' y');
        near(b.w, t.w, 1e-9, t.key + ' w'); near(b.h, t.h, 1e-9, t.key + ' h');
        assert.ok(p.layers[i + 1].s < 0, t.key + ': in front of the wall, so it moves against the eye');
    });
    // The art keeps the joined picture's own styles, its motion held still.
    assert.ok(p.art.defs.includes('@media all{'), 'the reduced-motion block holds for every view');
    assert.ok(!p.art.defs.includes('prefers-reduced-motion:reduce'));
});

test('a model\'s depth comes from the manifest: its back just off the wall, its front as far out again as the model is deep', () => {
    const p = K.scenePlan(joined(), MAN);
    assert.equal(p.models.length, 3, 'all three objects have a stock model');
    for (const m of p.models) {
        const layer = p.layers.find((l) => l.id === m.id), entry = MAN.objects[m.key];
        assert.equal(m.model.file, entry.file);
        // The model's box: the manifest's fractions of its object's box.
        const b = layer.box, want = [b.x + entry.art[0] * b.w, b.y + entry.art[1] * b.h, entry.art[2] * b.w, entry.art[3] * b.h];
        want.forEach((v, i) => near(m.model.art[i], v, 0.051, `${m.key} art[${i}]`));
        assert.ok(m.model.art[0] >= b.x - 0.1 && m.model.art[0] + m.model.art[2] <= b.x + b.w + 0.1, m.key + ': inside its box');
        // Its front: (LIFT + a) / (1 + a / EYE_D) for a = deep x its width, at most LIFT + DEEP_MAX.
        const a = entry.deep * want[2];
        const z = Math.min(L.SCENE_LIFT + L.SCENE_DEEP_MAX, (L.SCENE_LIFT + a) / (1 + a / L.EYE_D));
        near(layer.s, L.factor(z), 1e-9, m.key + ': its front');
        near(m.model.deep, Math.max(2, z - L.SCENE_LIFT), 0.051, m.key + ': its depth');
        assert.equal(layer.thick, 0, m.key + ': the model is its own edge');
        assert.ok(z > L.SCENE_LIFT && z <= L.SCENE_LIFT + L.SCENE_DEEP_MAX, m.key + ': off the wall, not too far');
    }
    // A wider model stands further out (the same object, placed larger).
    const big = K.scenePlan(joined([place('microscope', 50, 55, 40)]), MAN), small = K.scenePlan(joined([place('microscope', 50, 55, 8)]), MAN);
    assert.ok(big.layers[1].s < small.layers[1].s, 'larger, nearer');
});

test('an object without a model stands out flat, with an edge; drops, steam and bubbles get room past the object', () => {
    const table = { objects: { ...MAN.objects } };
    delete table.objects['marsvet-stem/kettle'];
    const p = K.scenePlan(joined(), table);
    assert.deepEqual(plain(p.models.map((m) => m.key)), ['marsvet-stem/microscope', 'marsvet-stem/bunsen-burner']);
    const kettle = p.layers[3];
    near(kettle.s, L.factor(L.SCENE_FLAT_Z), 1e-12, 'a flat object\'s place');
    assert.equal(kettle.thick, L.SCENE_FLAT_THICK);
    // The kettle's steam rises past its box: its raster takes room for it.
    assert.ok(kettle.crop, 'room for the steam');
    assert.ok(kettle.crop.y < kettle.box.y && kettle.crop.x <= kettle.box.x && kettle.crop.x + kettle.crop.w >= kettle.box.x + kettle.box.w);
    assert.equal(p.layers[1].crop, null, 'the microscope has nothing past its box');
    // Without a manifest (it failed to load) every object stands out flat.
    const none = K.scenePlan(joined(), null);
    assert.deepEqual(plain(none.models), []);
    assert.equal(none.layers.length, 4);
    assert.ok(none.layers.slice(1).every((l) => l.thick === L.SCENE_FLAT_THICK));
});

test('a picture of another shape is fitted as the screen shows it: as wide as it can be, from the top', () => {
    for (const [w, h] of [[1600, 900], [1200, 900], [800, 800]]) {
        const svg = joined([place('microscope', 50, 50, 20)], PHOTO, w, h);
        const p = K.scenePlan(svg, MAN);
        const s = Math.min(1200 / w, 800 / h), ox = (1200 - w * s) / 2;
        assert.deepEqual(plain(p.problems), [], `${w}x${h}`);
        near(p.fit.s, s, 1e-12, `${w}x${h} scale`); near(p.fit.ox, ox, 1e-9, `${w}x${h} offset`);
        assert.ok(p.art.head.includes(`viewBox="0 0 ${w} ${h}"`) && p.art.head.includes('preserveAspectRatio="xMidYMin meet"'));
        const t = objectTags(svg)[0], b = p.layers[1].box;
        near(b.x, ox + t.x * s, 1e-9, 'x'); near(b.y, t.y * s, 1e-9, 'y'); near(b.w, t.w * s, 1e-9, 'w');
    }
});

test('what makes a picture unusable is named, and plans nothing', () => {
    const none = (text) => { const p = K.scenePlan(text, MAN); return [p.layers.length, plain(p.problems)]; };
    assert.deepEqual(none('a photo'), [0, ['not an SVG']]);
    assert.deepEqual(none('<svg><g class="mv-base"/></svg>'), [0, ['no viewBox']]);
    assert.deepEqual(none('<svg viewBox="0 0 1200 800"><svg class="mv-o" x="1" y="1" width="9" height="9"/></svg>'), [0, ['no background']]);
    const p = K.scenePlan('<svg viewBox="0 0 1200 800"><g class="mv-base"/><svg class="mv-o" data-obj="marsvet-stem/microscope" x="10" y="10" width="0" height="9"/>' +
        '<svg class="mv-o" data-obj="marsvet-stem/microscope" x="10" y="10" width="90" height="120"/></svg>', MAN);
    assert.deepEqual(plain(p.problems), ['object 1: no place'], 'an object with no size is left out');
    assert.deepEqual(plain(p.layers.map((l) => l.id)), ['wall', 'o2'], 'the others keep their order');
});

// ── 2. the stock models ─────────────────────────────────────────────────────

test('the manifest: every entry a pool object, each model\'s box inside its object\'s picture, every file there and in use', () => {
    const keys = Object.keys(MAN.objects);
    assert.equal(keys.length, 61, 'the 61 objects the owner approved');
    const pool = new Set(PACK.objects.map((o) => PACK.id + '/' + o.id));
    for (const k of keys) {
        const m = MAN.objects[k];
        assert.ok(pool.has(k), k + ': an object of the pool');
        assert.ok(existsSync(resolve(repo, STOCK + m.file)), k + ': its file');
        const [x, y, w, h] = m.art;
        assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 1.0001 && y + h <= 1.0001, `${k}: ${m.art} inside its picture`);
        assert.ok(m.deep > 0 && m.deep <= 3, `${k}: a depth for its width (${m.deep})`);
        assert.ok(m.file.startsWith(k.split('/')[1] + '.'), k + ': named after its object');
    }
    const used = new Set(keys.map((k) => MAN.objects[k].file));
    const glbs = readdirSync(resolve(repo, STOCK)).filter((n) => n.endsWith('.glb'));
    assert.deepEqual(glbs.filter((n) => !used.has(n)), [], 'every file in use');
    assert.equal(used.size, keys.length, 'one file each');
    assert.equal(S3._logic.MANIFEST, 'assets/models/stock/models.json');
    assert.equal(S3._logic.MODELS_BASE, 'assets/models/stock/');
});

test('each stock model is light, named by its content\'s hash, meshopt with a WebP texture; they come to under 9 MB', () => {
    let total = 0;
    for (const f of readdirSync(resolve(repo, STOCK)).filter((n) => n.endsWith('.glb'))) {
        const m = /^[a-z0-9-]+\.([0-9a-f]{10})\.glb$/.exec(f);
        assert.ok(m, f + ': name.hash.glb');
        const bytes = readFileSync(resolve(repo, STOCK + f));
        assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 10), m[1], f + ': the hash of its content');
        assert.ok(bytes.length < 400 * 1024, f + ': under 400 KB');
        const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
        assert.ok((json.extensionsUsed || []).includes('EXT_meshopt_compression'), f + ': meshopt');
        assert.ok((json.images || []).length >= 1 && json.images.every((i) => i.mimeType === 'image/webp'), f + ': a WebP texture');
        total += bytes.length;
    }
    assert.ok(total < 9 * 1024 * 1024, `${(total / 1024 / 1024).toFixed(1)} MB`);
});

test('the stock models are cached for good (their names change with their content), and are the project\'s own', () => {
    const fb = JSON.parse(read('firebase.json'));
    const rule = fb.hosting.headers.find((h) => h.source === '/assets/models/stock/*.glb');
    assert.ok(rule, 'a rule for the files');
    assert.deepEqual(plain(rule.headers), [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
    const credits = read(STOCK + 'CREDITS.md');
    assert.match(credits, /Meshy/);
    assert.match(credits, /paid plan/);
    assert.match(credits, /repository's licence/);
});

// ── 3. the switch, the words, the pictures ──────────────────────────────────

function config({ search = '', source } = {}) {
    const win = {
        location: { hostname: 'ar-vet.web.app', search, href: 'https://ar-vet.web.app/scene-viewer.html' + search },
        sessionStorage: { getItem: () => null, setItem() {} },
        console: { log() {}, warn() {} },
    };
    win.window = win;
    withMV(vm.createContext(win));
    vm.runInContext(source || read('ar-app/js/camera-ar-config.js'), win);
    return win.CameraARConfig;
}

test('the switch: on for students; ?scene3d=off for one tab; the models with it unless ?models=off', () => {
    assert.equal(config().SCENE3D_SWITCH, true, 'shipped on');
    assert.equal(config().scene3d(), true);
    assert.equal(config().scene3dModels(), true);
    assert.equal(config({ search: '?scenario=x&scene3d=off' }).scene3d(), false);
    assert.equal(config({ search: '?scene3d=off' }).scene3dModels(), false, 'no view, no models');
    assert.equal(config({ search: '?models=off' }).scene3d(), true, 'the objects stand out flat');
    assert.equal(config({ search: '?models=off' }).scene3dModels(), false);
    const off = read('ar-app/js/camera-ar-config.js').replace('var SCENE3D_ENABLED = true;', 'var SCENE3D_ENABLED = false;');
    assert.notEqual(off, read('ar-app/js/camera-ar-config.js'), 'one line holds the switch');
    assert.equal(config({ source: off }).scene3d(), false);
    assert.equal(config({ source: off, search: '?scene3d=on' }).scene3d(), true, '?scene3d=on for a phone test');
});

test('the words, in English and in Greek', () => {
    const C = config();
    assert.equal(C.copy('en', 'scene3dButton'), 'See in 3D');
    assert.equal(C.copy('el', 'scene3dButton'), 'Δες σε 3D');
    assert.equal(C.copy('en', 'scene3dHintTilt'), 'Tilt the phone a little to look round the objects.');
    assert.equal(C.copy('el', 'scene3dHintTilt'), 'Γείρε λίγο το κινητό για να δεις γύρω από τα αντικείμενα.');
    assert.equal(C.copy('en', 'scene3dHintMouse'), 'Move the mouse over the picture to look round the objects.');
    assert.equal(C.copy('el', 'scene3dHintMouse'), 'Κίνησε το ποντίκι πάνω στην εικόνα για να δεις γύρω από τα αντικείμενα.');
    // "Picture" brings the picture back: the camera view's own word for it.
    assert.equal(C.copy('en', 'toScreen'), 'Picture');
    assert.equal(C.copy('el', 'toScreen'), 'Εικόνα');
    assert.match(read('ar-app/js/scene-3d.js'), /copy\(lang, want \? 'toScreen' : 'scene3dButton'\)/);
});

test('which pictures offer the view: a teacher\'s joined scene with objects on it, nothing else', () => {
    const { pictureOf } = S3._logic;
    const svg = joined();
    assert.equal(pictureOf(OP.toDataUrl(svg)), svg, 'a joined scene with objects');
    assert.equal(pictureOf(OP.toDataUrl(joined([]))), '', 'no objects placed: nothing to stand out');
    assert.equal(pictureOf(LIB), '', 'a library scene, by its path');
    assert.equal(pictureOf('data:image/jpeg;base64,/9j/AAAA'), '', 'a photo');
    assert.equal(pictureOf(null), '');
    assert.equal(pictureOf(''), '');
});

test('a dot\'s place in the picture, from its left and top in %', () => {
    const { dotPoint } = S3._logic;
    const p = dotPoint({ style: { left: '30%', top: '62%' } }, 800, 400);
    near(p.x, 240, 1e-9, 'x'); near(p.y, 248, 1e-9, 'y');
    assert.equal(dotPoint({ style: { left: '', top: '' } }, 800, 400), null, 'a dot not placed');
});

// ── 4. the viewer's wiring ──────────────────────────────────────────────────

const VIEWER = read('ar-app/scene-viewer.html');

test('the viewer loads the room, the object pool and the 3D view in that order, and the bar holds the button', () => {
    const at = (s) => VIEWER.indexOf(s);
    assert.ok(at('<script src="js/ar-depth.js"></script>') > 0);
    assert.ok(at('<script src="js/object-pool.js"></script>') > at('<script src="js/ar-depth.js"></script>'));
    assert.ok(at('<script src="js/scene-3d.js"></script>') > at('<script src="js/object-pool.js"></script>'));
    // Its switch and the room are read when a location offers the view, never as it loads.
    const js = read('ar-app/js/scene-3d.js');
    assert.match(js, /function kit\(\) \{ var D = global\.ARDepth; return D && D\.kit \? D\.kit : null; \}/);
    assert.match(js, /function cfg\(\) \{ return global\.CameraARConfig \|\| null; \}/);
    assert.ok(at('<script src="js/camera-ar-config.js"></script>') > 0);
    assert.match(VIEWER, /<button type="button" class="control-btn" id="scene-3d" hidden aria-labelledby="scene-3d-lbl">\s*<span class="icon" aria-hidden="true"><span class="micon micon-box" aria-hidden="true"><\/span><\/span>\s*<span id="scene-3d-lbl"><\/span>\s*<\/button>/);
    assert.ok(at('id="scene-3d"') > at('id="fd-cam"'), 'beside the camera button');
    assert.match(read('ar-app/icons.css'), /\.micon-box\{/, 'its icon');
});

test('the view is offered on every load of a location and once a teacher\'s picture comes in; a language flip keeps it', () => {
    assert.match(VIEWER, /image: \(locRef && locRef\.customSceneId && locRef\.sceneImage\) \|\| null/, 'only a teacher\'s picture');
    assert.match(VIEWER, /activateOverlayForLocation\(loc, currentLocation\);[\s\S]{0,400}offerScene3d\(loc\);/, 'on every load');
    const custom = VIEWER.indexOf('offerScene3d(locRef);');
    assert.ok(custom > 0 && /sceneImage/.test(VIEWER.slice(custom - 1500, custom)), 'once the teacher\'s picture is in');
    assert.match(VIEWER, /info: \{ scenarioId: currentScenario && currentScenario\.id, locationIndex: currentLocation, role: currentRole \}/,
        'the time is logged for the station');
    assert.match(VIEWER, /if \(window\.Scene3D\) window\.Scene3D\.setLang\(currentLang\);/, 'the words follow the language');
    assert.match(VIEWER, /if \(s3dKey !== scene3dFor\) \{ scene3dFor = s3dKey; scene3dSeq \+= 1; \}/, 'a new visit on a fresh entry');
});

test('the files are precached for the offline screen view', () => {
    const sw = read('ar-app/sw.js');
    const list = sw.slice(sw.indexOf('CACHE_FILES'), sw.indexOf('];', sw.indexOf('CACHE_FILES')));
    for (const f of ['/js/ar-depth.js', '/js/object-pool.js', '/js/scene-3d.js']) assert.ok(list.includes(`'${f}'`), f);
    assert.ok(!/models\/stock\//.test(list), 'the models load only after the tap, never with the page');
});

test('the findings panel comes back on a teacher\'s own scenario, which the first look always misses', () => {
    const found = VIEWER.indexOf("console.log('[SceneViewer] Loaded scenario:'");
    const notFound = VIEWER.indexOf("t('scenarioNotFound')");
    assert.ok(notFound > 0 && found > notFound);
    const between = VIEWER.slice(notFound, found);
    assert.match(between, /findings\.style\.display = 'none'/, 'the dead end hides it');
    assert.match(between, /if \(findingsBand && findingsBand\.style\.display === 'none'\) findingsBand\.style\.display = '';/, 'found, it comes back');
    assert.match(between, /if \(metaLine && metaLine\.style\.display === 'none'\) metaLine\.style\.display = '';/);
});

test('the rings follow the room in the screen view too: the overlay\'s parallax no longer needs the camera', () => {
    const ov = read('ar-app/js/ar-overlay.js');
    const at = ov.indexOf('function cameraParallax(at)');
    assert.ok(at > 0);
    const fn = ov.slice(at, ov.indexOf('\n    }\n', at));
    assert.match(fn, /if \(!S\.active \|\| !S\.root\) return;/, 'no camera needed');
    assert.ok(!/!S\.cam\b/.test(fn.split('\n').slice(0, 3).join('\n')), 'no return without the camera');
    assert.match(fn, /var k = \(parseFloat\(S\.root\.style\.width\) \|\| \(S\.cam && S\.cam\.width\) \|\| SCENE\.width\) \/ SCENE\.width;/,
        'its scale from the root\'s width, the camera\'s, or the scene\'s own');
});

// ── 5. one layer ────────────────────────────────────────────────────────────

test('one layer: the room takes the picture\'s place in its own frame; the hint sits in the findings panel\'s flow, justified', () => {
    const js = read('ar-app/js/scene-3d.js');
    const css = js.slice(js.indexOf('function injectStyles'), js.indexOf('function injectStyles') + 4000);
    assert.match(css, /\.s3d-canvas\{position:absolute;/, 'the canvas in the picture\'s wrapper');
    assert.match(css, /\.s3d-msg\{[^}]*text-align:justify/, 'running text justified');
    assert.ok(!/\.s3d-hint\{[^}]*position:(fixed|absolute)/.test(css), 'the hint is never laid over anything');
    // Station Info, Characters and a character's line are pages over the
    // findings panel: the hint stays where it is under them.
    assert.doesNotMatch(css, /has-layer/, 'nothing in the findings panel steps aside for a page');
    // The picture hides while the room shows, and comes back after.
    assert.match(js, /visibility/);
});
