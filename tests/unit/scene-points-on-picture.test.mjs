/**
 * A point of a teacher's scene stands on the same part of the picture wherever
 * the picture is shown. The builder saved percent of its own 800 x 500 frame,
 * the station page stretched the picture into that frame, the AR view and the
 * printed kit read the numbers as percent of a 3:2 stage and of the picture: a
 * point put on a gauge in a phone's photo stood beside it for the student.
 * tests/e2e/scene-builder.spec.mjs looks at the pages themselves.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadFn, loadUmd, repoSource } from './source.mjs';

const load = (globals = {}) => { const ctx = loadUmd('ar-app/js/custom-scenes.js', globals); return (ctx.window || ctx).CustomScenes; };
const CS = load();
const SHAPES = { 'a phone held sideways': [1280, 960], 'a phone held upright': [960, 1280], 'a wide photo': [1280, 720], 'a panorama': [1280, 400], 'a drawn scene': [1200, 800], 'the frame’s own shape': [800, 500] };
const scene = ([imageW, imageH], points, more = {}) => ({ id: 'cs__t__s__l', scenarioId: 's', locationId: 'l', image: 'data:photo', imageW, imageH, ...more,
    hotspots: points.map(([x, y], i) => ({ n: i + 1, x, y, label: { en: 'A', el: 'Α' }, anim: { type: 'mark', status: 'info' } })) });
/** Percent of a frame of that shape, which shows the picture whole: what the builder used to save (in the middle), and what a stage shows (at the top). */
const inFrame = ([w, h], frame, [x, y], top) => { const s = w / h, kw = Math.min(1, s / frame), kh = Math.min(1, frame / s); return [50 + (x - 50) * kw, top ? y * kh : 50 + (y - 50) * kh]; };
const near = (got, want, by, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= by, `${what}: ${got} for ${want}`));
const POINTS = [[80, 20], [10, 90], [50, 50]];

test('a scene saved before the change is read as percent of the picture, once', () => {
    for (const [name, size] of Object.entries(SHAPES)) {
        const old = scene(size, POINTS.map((p) => inFrame(size, 1.6, p).map((v) => Math.round(v * 10) / 10)));
        const doc = CS.onPicture(old);
        assert.equal(doc.pointsOn, 'picture');
        POINTS.forEach((p, i) => near([doc.hotspots[i].x, doc.hotspots[i].y], p, 0.35, name));
        const again = CS.onPicture(doc);
        POINTS.forEach((p, i) => near([again.hotspots[i].x, again.hotspots[i].y], p, 0.35, name + ', read twice'));
        assert.equal(doc.hotspots[0].label.el, 'Α', 'the rest of the point stays');
    }
});

test('a new scene, and one that does not say its size, keep their numbers', () => {
    const fresh = CS.onPicture(scene([1280, 960], POINTS, { pointsOn: 'picture' }));
    assert.deepEqual(Array.from(fresh.hotspots, (h) => [h.x, h.y]), POINTS);
    const unknown = CS.onPicture(scene([0, 0], POINTS));
    assert.deepEqual(Array.from(unknown.hotspots, (h) => [h.x, h.y]), POINTS);
    assert.equal(unknown.pointsOn, undefined);
    assert.equal(CS.toStage(unknown), null);
    assert.equal(CS.toSpecScene(unknown).shape, 0, 'the frame keeps its own shape');
});

test('every page reads a stored scene through it', async () => {
    const size = SHAPES['a phone held sideways'], old = scene(size, [inFrame(size, 1.6, [80, 20])]);
    const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, id: old.id, data: () => structuredClone(old) }) }) }) };
    const cs = load({ IS_FIREBASE_CONFIGURED: true, MV: { fb: { ensure() {} } }, localStorage: { getItem: () => null }, currentTeacher: { uid: 't' }, firebase: { apps: [{}], firestore: () => db } });
    const doc = await cs.getForLocation('s', 'l');
    assert.ok(doc, 'the scene is found');
    near([doc.hotspots[0].x, doc.hotspots[0].y], [80, 20], 0.35, 'getForLocation');
    near([cs.toScenarioHotspots(doc)[0].sceneX, cs.toScenarioHotspots(doc)[0].sceneY], [80, 20], 0.35, 'the story’s copy');
    const effect = cs.toEngineScene(doc);
    near([effect.visuals[old.id + '__h1'].anchor.x / 12.8, effect.visuals[old.id + '__h1'].anchor.y / 9.6], [80, 20], 0.35, 'the effect');
});

test('the AR view puts the dot on the picture inside its 3:2 stage, and the frame takes the picture’s shape', () => {
    for (const [name, size] of Object.entries(SHAPES)) {
        const doc = scene(size, POINTS, { pointsOn: 'picture' }), at = CS.toStage(doc);
        POINTS.forEach((p, i) => { const s = at[`${doc.id}__h${i + 1}`]; near([s.x, s.y], inFrame(size, 1.5, p, true), 0.001, name); });
        assert.ok(Math.abs(CS.toSpecScene(doc).shape - size[0] / size[1]) < 1e-9, name);
    }
});

test('a dot moves to its place once the scene is in, and a ready scene’s dot stays where the story puts it', () => {
    const placeDot = loadFn(repoSource('ar-app/js/pages/scene-viewer/controller.js'), 'placeDot', {});
    const dot = (id) => { const on = new Set(); return { dataset: { hotspotId: id }, style: {}, on, classList: { toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) } }; };
    const d = dot('p1'), loc = {};
    placeDot(d, loc, { sceneX: 74.4, sceneY: 70 });
    assert.deepEqual([d.style.left, d.style.top, d.on.has('label-above')], ['74.4%', '70%', true]);
    placeDot(d, loc, null);
    assert.equal(d.style.left, '74.4%', 'no scene yet: it stays');
    loc.scenePoints = { p1: { x: 76, y: 20 } };
    placeDot(d, loc, null);
    assert.deepEqual([d.style.left, d.style.top, d.on.has('label-above')], ['76%', '20%', false]);
    const other = dot('p9');
    placeDot(other, loc, { });
    assert.deepEqual([other.style.left, other.style.top], ['50%', '50%'], 'a point without a place stands in the middle, as before');
});

// On a phone the label of a point near a side of the picture lost its first or
// last letters: it was centred on the point, half of it off the screen.
// Fails against the unmodified tree: 1 of 1.
test('the label of a dot near a side opens towards the middle of the picture', () => {
    const placeDot = loadFn(repoSource('ar-app/js/pages/scene-viewer/controller.js'), 'placeDot', {});
    const side = (x) => {
        const on = new Set();
        placeDot({ dataset: { hotspotId: 'p' }, style: {}, classList: { toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) } }, {}, { sceneX: x, sceneY: 20 });
        return [...on].join();
    };
    assert.deepEqual([5, 33, 50, 67, 95].map(side), ['label-right', 'label-right', '', 'label-left', 'label-left']);
    const css = repoSource('ar-app/scene-viewer.html');
    assert.match(css, /\.label-right::after \{ left: 0; transform: none; \}/);
    assert.match(css, /\.label-left::after \{ left: auto; right: 0; transform: none; \}/);
});

test('the question before a scene is deleted says what the station shows afterwards', async () => {
    for (const [sceneImage, says] of [['images/scenes/ready.svg', /ready picture and points back/], ['', /keep the text content/]]) {
        const asked = [], ctx = { window: { CustomScenes: {} }, sbState: { existing: true, scenarioId: 's', locationId: 'l' }, sbT: (key, en) => en,
            sbFindScenario: () => ({ locations: [{ id: 'l', sceneImage }] }), mvConfirm: async (text) => { asked.push(text); return false; } };
        await loadFn(repoSource('ar-app/js/pages/hub/controller.js'), 'sbDeleteScene', ctx)();
        assert.equal(asked.length, 1);
        assert.match(asked[0], says);
    }
});
