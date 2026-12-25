/**
 * The camera view's 3D room (js/ar-depth.js).
 *
 * Pins where it may run (CameraARConfig.depth: every depth block in a
 * camera-demo tab, only the blocks opened to students elsewhere, none with
 * ?depth=off or the switch off), the depth maths, which way a tilt turns the
 * view (as through a window), how the gyroscope's axes are checked against
 * the tracker's, how the tracker's shake is kept out, and the two Week 0
 * rooms' plans against their printed art: every element of the art in
 * exactly one layer, parts drawn in the art's own order where they overlap,
 * every clue standing on a part or the wall. The drawing itself, the rest
 * view against the print and the clues moving with their items are pinned in
 * tests/e2e/camera-depth.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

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
const CAMERA_DEMO = { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' };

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
const WITH_DEPTH = SCENES.filter((e) => e.depth);
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

test('where the 3D room runs: every block in a camera-demo tab, a student only the blocks opened to students', () => {
    assert.equal(gate().depth(), 'students', 'a student on the live host');
    assert.equal(gate({ search: '?depth=on' }).depth(), 'students', 'the live host ignores ?depth=on');
    assert.equal(gate({ flags: CAMERA_DEMO }).depth(), 'all', 'a camera-demo tab');
    assert.equal(gate({ flags: CAMERA_DEMO, search: '?scenario=x&depth=off' }).depth(), 'none', 'the demo\'s menu turned off');
    assert.equal(gate({ search: '?depth=off' }).depth(), 'none', '?depth=off anywhere');
    assert.equal(gate({ host: '127.0.0.1', search: '?depth=on' }).depth(), 'all', 'a local server that asks');
    assert.equal(gate({ host: '127.0.0.1', search: '?depth=onward' }).depth(), 'students', 'only the exact flag');
    assert.equal(gate().DEPTH_SWITCH, true, 'the 3D room ships on');
    // The switch, set off, turns it off everywhere (the camera demo included).
    const off = read('ar-app/js/camera-ar-config.js').replace('var DEPTH_ENABLED = true;', 'var DEPTH_ENABLED = false;');
    assert.notEqual(off, read('ar-app/js/camera-ar-config.js'), 'one line holds the switch');
    assert.equal(gate({ source: off }).depth(), 'none');
    assert.equal(gate({ source: off, flags: CAMERA_DEMO }).depth(), 'none');
});

// Every station with a printed card has a room (the DEPTH-ALL seam).
test('every station with a printed card has a 3D room, and every room is opened to students', () => {
    const carded = SCENES.filter((e) => typeof e.targetImg === 'string' && /_target\.svg$/.test(e.targetImg));
    assert.equal(carded.length, 30, 'the thirty stations');
    assert.deepEqual(WITH_DEPTH.map((e) => e.scenarioId + '_' + e.locationId).sort(),
        carded.map((e) => e.scenarioId + '_' + e.locationId).sort());
    for (const e of WITH_DEPTH) assert.equal(e.depth.students, true, e.locationId);
});

test('depth maths: a layer at depth z moves -z / (D - z) times the eye\'s offset; the floor turns as one plane', () => {
    assert.equal(Math.abs(L.factor(0)), 0, 'the card itself stays');
    assert.ok(L.factor(-330) > 0 && L.factor(90) < 0, 'into the card moves with the eye, out of it against');
    near(L.factor(-330), 330 / (L.EYE_D + 330), 1e-12, 'the wall');
    for (const z of [-720, -330, -60, 0, 45, 90]) near(L.depthOf(L.factor(z)), z, 1e-9, 'depthOf undoes factor at ' + z);
    const wall = { y: 560, z: -330 };
    near(L.floorFactor(560, wall), L.factor(-330), 1e-12, 'at the wall\'s foot, the wall');
    assert.equal(L.floorFactor(800, wall), 0, 'at the card\'s lower edge, nothing');
    near(L.floorFactor(680, wall), L.factor(-330) / 2, 1e-12, 'straight between');
    near(L.floorFactor(100, wall), L.factor(-330), 1e-12, 'held at the wall above its foot');
    // A floor that comes forward out of the card (floorNear): at the card's lower edge, that depth.
    near(L.floorFactor(800, wall, undefined, 200), L.factor(200), 1e-12, 'its near edge out in front');
    near(L.floorFactor(680, wall, undefined, 200), (L.factor(-330) + L.factor(200)) / 2, 1e-12, 'straight between');
    near(L.partFactor({ base: 680 }, { wall, floorNear: 200 }), L.floorFactor(680, wall, undefined, 200), 1e-12);
    near(L.partFactor({ base: 680 }, { wall }), L.floorFactor(680, wall), 1e-12, 'a part standing on the floor moves with it');
    near(L.partFactor({ z: 90 }, { wall }), L.factor(90), 1e-12, 'a part with a depth of its own');
});

test('the phone\'s turn comes from its orientation as matrices: about its own axes, the same whatever angles report it', () => {
    const r = Math.PI / 180;
    // Upright (beta 90: pointing at a screen), the right edge going away is a turn about the device's y.
    const up = L.turnBetween(L.orientMatrix(0, 90, 0), L.orientMatrix(0, 90, 5));
    near(up.y, 5 * r, 1e-3, 'upright: about y'); near(up.x, 0, 1e-9, 'upright: not about x');
    // Flat on a table: gamma is about y, beta about x.
    near(L.turnBetween(L.orientMatrix(0, 0, 0), L.orientMatrix(0, 0, 4)).y, 4 * r, 1e-3, 'flat: gamma about y');
    near(L.turnBetween(L.orientMatrix(0, 0, 0), L.orientMatrix(0, 4, 0)).x, 4 * r, 1e-3, 'flat: beta about x');
    // A heading the browser re-bases (alpha) is about the world's vertical, not the screen's axes of a flat phone.
    const h = L.turnBetween(L.orientMatrix(0, 0, 0), L.orientMatrix(6, 0, 0));
    near(h.x, 0, 1e-9); near(h.y, 0, 1e-9); near(h.z, 6 * r, 1e-3);
    // The same small turn, from two different starting orientations, reads the same about the device's own axes.
    const A = L.orientMatrix(25, 70, -10), B = L.orientMatrix(140, 20, 35);
    const turnY = (M, d) => { const c = Math.cos(d), s = Math.sin(d); return M.map((row) => [row[0] * c - row[2] * s, row[1], row[0] * s + row[2] * c]); };
    near(L.turnBetween(A, turnY(A, 0.03)).y, 0.03, 1e-4, 'from A'); near(L.turnBetween(B, turnY(B, 0.03)).y, 0.03, 1e-4, 'from B');
    // A large turn reads as large as it is (its angle, not the angle's sine).
    const big = L.turnBetween(L.orientMatrix(0, 90, 0), L.orientMatrix(0, 90, 45));
    near(big.y, 45 * r, 1e-9, 'a 45 degree step'); near(big.angle, 45 * r, 1e-9);
    // On a turned screen the device's axes are the screen's turned.
    const s90 = L.screenTurn(1, 2, 90), s270 = L.screenTurn(1, 2, 270), s0 = L.screenTurn(1, 2, 0);
    near(s0.x, 1, 1e-12); near(s0.y, 2, 1e-12);
    near(s90.x, -2, 1e-12); near(s90.y, 1, 1e-12);
    near(s270.x, 2, 1e-12); near(s270.y, -1, 1e-12);
});

test('a tilt turns the view as through a window, at most TILT_MAX', () => {
    // The phone's right edge goes away (a turn about its y axis, gamma > 0):
    // the eye looks in from the left; its top edge comes nearer (beta > 0):
    // the eye looks in from above (scene y runs down).
    const e1 = L.eyeFor(0, 0.05);
    assert.ok(e1.x < 0 && Math.abs(e1.y) < 1e-9);
    const e2 = L.eyeFor(0.05, 0);
    assert.ok(e2.y < 0 && Math.abs(e2.x) < 1e-9);
    near(L.eyeFor(0, 0.05).x, -L.EYE_D * Math.tan(0.05 * L.TILT_GAIN), 1e-9, 'TILT_GAIN times the phone\'s turn');
    near(L.eyeFor(0, 1).x, -L.EYE_D * Math.tan(L.TILT_MAX), 1e-9, 'at most TILT_MAX');
    near(L.eyeFor(-1, 0).y, L.EYE_D * Math.tan(L.TILT_MAX), 1e-9);
});

// The card's pose in the camera (MindAR's world matrix, column-major) for a
// camera turned by ax about its x axis and ay about its y axis from facing it.
function poseFor(ax, ay) {
    // The card's axes in the camera's frame: R_x(-ax) * R_y(-ay).
    const cy = Math.cos(-ay), sy = Math.sin(-ay), cx = Math.cos(-ax), sx = Math.sin(-ax);
    const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
    const Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]];
    const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Rx[i][0] * Ry[0][j] + Rx[i][1] * Ry[1][j] + Rx[i][2] * Ry[2][j]));
    return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, 0, 0, -1500, 1];
}

test('the tracker\'s angle has the gyroscope\'s sense: a camera turned about its y axis reads the same turn', () => {
    const a0 = L.poseAngles(poseFor(0, 0));
    near(a0.x, 0, 1e-12, 'facing x'); near(a0.y, 0, 1e-12, 'facing y');
    const a1 = L.poseAngles(poseFor(0, 0.2));
    near(a1.y, 0.2, 1e-9, 'a turn about y'); near(a1.x, 0, 1e-9);
    const a2 = L.poseAngles(poseFor(-0.15, 0));
    near(a2.x, -0.15, 1e-9, 'a turn about x');
    // A card whose normal the matrix gives facing away reads the same.
    const flipped = poseFor(0, 0.2).map((v, i) => (i >= 8 && i <= 10 ? -v : v));
    near(L.poseAngles(flipped).y, 0.2, 1e-9);
    assert.equal(L.poseAngles(null), null);
});

test('each sensor axis is checked against the tracker\'s once the tracker saw a real turn, and only when clear', () => {
    const N = L.CAL_N, SEEN = L.CAL_SEEN + 0.01;
    assert.equal(L.calibrate(0.01, 0.01, 0.1, N), 0, 'the tracker has not turned far enough yet');
    assert.equal(L.calibrate(0.01, 0.01, SEEN, N - 1), 0, 'too few stretches yet');
    assert.equal(L.calibrate(0.01, 0.01, SEEN, N), 1, 'agreeing');
    assert.equal(L.calibrate(-0.009, 0.01, SEEN, N), -1, 'mirrored');
    assert.equal(L.calibrate(0.006, 0.01, SEEN, N), 0, 'no clear answer: the browser\'s sense stands');
    // The phone turns while the tracker sees a still card (only its shake):
    // nothing is decided, however much the phone turns.
    for (let seed = 1; seed <= 40; seed++) {
        const tl = L.createTilt();
        let t = 1000, g = 0, r = seed;
        const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647 - 0.5; };
        for (let i = 0; i < 200; i++) {
            g += 0.6 * Math.sin(i / 5);                    // degrees: the phone swings to and fro
            tl.orient(0, 90, g, 0, t);
            tl.pose(poseFor(0.004 * rnd(), 0.004 * rnd()), t);
            tl.step(t, false);
            t += 40;
        }
        assert.equal(tl.state().map, null, 'seed ' + seed + ': the tracker\'s shake decided ' + tl.state().map);
    }
    // Through the tilt: an upright phone turning about its y axis (gamma),
    // on a browser that reports it mirrored.
    const run = (mirror) => {
        const tl = L.createTilt();
        let t = 1000;
        for (let i = 0; i < 80; i++) {
            const turn = 0.12 * Math.sin(i / 6);
            tl.orient(0, 90, mirror * turn * 180 / Math.PI, 0, t);
            tl.pose(poseFor(0, turn), t);
            tl.step(t, false);
            t += 40;
        }
        return { tl, t };
    };
    assert.equal(run(-1).tl.state().map, 'x? y-', 'the mirrored axis is found, the still one left as it is');
    assert.equal(run(1).tl.state().map, 'x? y+', 'an agreeing axis is confirmed');
    // Once known, a mirrored axis turns the view as the tracker says: on that
    // phone a falling gamma is the right edge going away, so the eye goes left.
    let { tl, t } = run(-1);
    const g0 = -0.12 * Math.sin(79 / 6) * 180 / Math.PI;
    for (let i = 1; i <= 20; i++) { t += 16; tl.orient(0, 90, g0 - i * 0.6, 0, t); tl.step(t, false); }
    for (let i = 0; i < 10; i++) { t += 16; tl.orient(0, 90, g0 - 12, 0, t); tl.step(t, false); }
    assert.ok(tl.step(t + 16, false).x < L.REST.x - 50, 'the eye goes left of its rest view');
});

test('the view: the phone\'s tilt turns it, a held tilt drifts back to the front, an open clue turns it to the front', () => {
    const tl = L.createTilt();
    let t = 0, gamma = 0;
    // An upright phone; `rate` degrees a second about its y axis.
    const run = (ms, rate = 0, front = false) => {
        let e;
        for (let s = 0; s < ms; s += 16) { t += 16; gamma += rate * 0.016; tl.orient(0, 90, gamma, 0, t); e = tl.step(t, front); }
        return e;
    };
    run(100);
    const turned = run(250, 40);                         // the right edge goes away
    assert.ok(turned.x < L.REST.x - 100, 'the eye moves to the left of its rest view: ' + turned.x);
    assert.equal(tl.state().source, 'gyro');
    const held = run(400);
    const later = run(4000);
    assert.ok(Math.abs(later.x - L.REST.x) < Math.abs(held.x - L.REST.x) * 0.45, 'a held tilt drifts back to the rest view: ' + held.x + ' then ' + later.x);
    run(250, 40);
    const front = run(2500, 0, true);
    assert.ok(front.x < 0 && Math.abs(front.x) < Math.abs(L.REST.x) * 0.8, 'an open clue turns the view most of the way to the front, the same side: ' + front.x);
    near(L.viewGoal({ x: 0, y: 0 }, L.REST, true).x, L.REST.x * L.FRONT_K, 1e-9, 'held still with a clue open: FRONT_K of the rest view');
});

test('a busy page\'s late reading is still the hand\'s turn; a re-based heading is none', () => {
    // A stalled page reads the phone late: one step of 25 degrees.
    const tl = L.createTilt();
    let t = 0;
    tl.orient(0, 90, 0, 0, t); tl.step(t, false);
    t += 450; tl.orient(0, 90, 25, 0, t);
    let e;
    for (let i = 0; i < 40; i++) { t += 16; tl.orient(0, 90, 25, 0, t); e = tl.step(t, false); }
    assert.ok(e.x < -400, 'the late step turned the view: ' + e.x);
    // The browser re-bases its heading (alpha leaps 150 degrees): no turn.
    const tb = L.createTilt();
    let u = 0, f;
    tb.orient(0, 90, 0, 0, u); tb.step(u, false);
    u += 16; tb.orient(150, 90, 0, 0, u);
    for (let i = 0; i < 40; i++) { u += 16; tb.orient(150, 90, 0, 0, u); f = tb.step(u, false); }
    assert.ok(Math.abs(f.x - L.REST.x) < 1 && Math.abs(f.y - L.REST.y) < 1, 'nothing turned: ' + JSON.stringify(f));
    // Whatever the hand does, the summed turn stays within G_MAX: the view comes back in seconds.
    const tc = L.createTilt();
    let v = 0;
    for (let i = 0; i <= 90; i++) { v += 16; tc.orient(0, 90, i * 0.9, 0, v); tc.step(v, false); }
    for (let i = 0; i < 300; i++) { v += 16; tc.orient(0, 90, 81, 0, v); tc.step(v, false); }
    assert.ok(Math.abs(tc.step(v + 16, false).x - L.REST.x) < 400, 'back toward the rest view within 5 s of an 81 degree tilt (unbounded, it would still be at its largest turn)');
});

// On an iPhone the tracker's angle wavers from frame to frame, and a view
// that follows it swings however it is smoothed: without the sensors the
// view holds its rest.
test('the view without the motion sensors holds its rest, whatever the tracker reads', () => {
    const tl = L.createTilt();
    let t = 0, e;
    // The tracker's angle shaking by a third of a degree, then wavering by several, then a real turn.
    for (let i = 0; i < 120; i++) {
        t += 40;
        const jit = 0.006 * Math.sin(i * 2.7) * Math.cos(i * 1.3);
        tl.pose(poseFor(jit, -jit), t);
        e = tl.step(t, false);
    }
    for (let i = 0; i < 120; i++) { t += 40; tl.pose(poseFor(0.08 * Math.sin(i * 0.9), 0.06 * Math.cos(i * 1.7)), t); e = tl.step(t, false); }
    for (let i = 0; i < 25; i++) { t += 40; tl.pose(poseFor(0, 0.004 * i), t); e = tl.step(t, false); }
    assert.equal(tl.state().source, 'none');
    assert.equal(tl.sensing(t), false, 'no sensors: no hint to tilt the phone');
    assert.ok(Math.abs(e.x - L.REST.x) < 1e-6 && Math.abs(e.y - L.REST.y) < 1e-6, 'nothing moves from the rest view: ' + JSON.stringify(e));
    // The sensors start: they turn it, and the tracker's next angles still do not.
    for (let i = 0; i <= 20; i++) { t += 16; tl.orient(0, 90, i * 0.5, 0, t); tl.pose(poseFor(0.05 * Math.sin(i), 0), t); e = tl.step(t, false); }
    assert.equal(tl.state().source, 'gyro');
    assert.equal(tl.sensing(t), true);
    assert.ok(e.x < L.REST.x - 40, 'the sensors turned it: ' + e.x);
    // They stop: half a second later the view eases back to its rest.
    for (let i = 0; i < 90; i++) { t += 16; tl.pose(poseFor(0.05 * Math.sin(i), 0), t); e = tl.step(t, false); }
    assert.equal(tl.state().source, 'none');
    assert.ok(Math.abs(e.x - L.REST.x) < 1 && Math.abs(e.y - L.REST.y) < 1, 'back at rest: ' + JSON.stringify(e));
});

// ── every room against its art ──────────────────────────────────────────────

// The lively effects (js/ar-lively.js): where each moving piece stands (its
// own logic, so the test and the room agree), and the points it covers.
const LV = (() => {
    const c = { console: { log() {}, warn() {} } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(read('ar-app/js/ar-lively.js'), c);
    return c.ARLively._logic;
})();
function livelyCover(sp) {
    if (sp.items) return sp.items.map((it) => [[it.x, it.y], [it.x - it.w * 0.45, it.y], [it.x + it.w * 0.45, it.y]]);
    if (sp.kind === 'drips') return [sp.points.flatMap((p) => [[p.x, p.y], [p.x, p.y + (p.len || 16)]])];
    if (sp.points) return [sp.points.map((p) => [p.x, p.y])];
    if (sp.kind === 'flow') return [sp.path.map((p) => [p[0], p[1]])];
    if (sp.kind === 'flakes') return [[[sp.x, sp.y], [sp.x + sp.w, sp.y], [sp.x + sp.w / 2, sp.y + (sp.fall || 30)]]];
    if (sp.kind === 'measure') return [[[sp.x1, sp.y1], [sp.x2, sp.y2], [(sp.x1 + sp.x2) / 2, (sp.y1 + sp.y2) / 2]]];
    if (sp.kind === 'ripple') return [[[sp.x, sp.y], [sp.x - sp.rx * 0.8, sp.y], [sp.x + sp.rx * 0.8, sp.y], [sp.x, sp.y - sp.ry], [sp.x, sp.y + sp.ry]]];
    if (sp.w != null && sp.kind !== 'stamp' && sp.kind !== 'ticket') {
        const { x, y, w, h } = sp;
        return [[[x + w / 2, y + h / 2], [x + w * 0.1, y + h * 0.1], [x + w * 0.9, y + h * 0.1], [x + w * 0.1, y + h * 0.9], [x + w * 0.9, y + h * 0.9]]];
    }
    const p = plain(LV.piecePoints(sp))[0];
    return [[[p.x, p.y]]];
}

for (const scene of WITH_DEPTH) {
    const name = scene.locationId;
    const art = L.parseArt(read('ar-app/' + scene.targetImg));
    const planned = L.plan(art, scene.depth);

    // The room moves each piece of a lively effect with its clue's surface
    // where the piece stands, rigidly: every point it covers must stand on
    // that surface, or the effect slides off its printed item as the view
    // turns (0.012 of the eye's offset: a few units at a full tilt).
    if (scene.lively) test(`${name}: every lively effect stands on the surface that moves it with its clue`, () => {
        for (const [id, sp] of Object.entries(scene.lively.visuals || {})) {
            const f = { id, anchor: scene.visuals[id].anchor };
            const refs = plain(LV.piecePoints(sp)), covers = livelyCover(sp);
            assert.equal(refs.length, covers.length, `${id}: a reference point for each moving piece`);
            refs.forEach((ref, i) => {
                const s = L.clueFactorAt(planned.layers, scene.depth, f, ref.x, ref.y);
                for (const [x, y] of covers[i]) {
                    const here = L.factorAt(planned.layers, scene.depth, x, y);
                    assert.ok(Math.abs(here - s) < 0.012, `${id} (${sp.kind}) at ${Math.round(x)},${Math.round(y)}: moves with ${s.toFixed(3)}, stands on ${here.toFixed(3)}`);
                }
            });
        }
    });

    test(`${name}: the plan finds every part in the art, and every element of the art lands in one layer`, () => {
        assert.ok(art && art.items.length > 10, 'the art parses');
        assert.deepEqual(plain(planned.problems), []);
        // Count the art's top-level elements (or, split, their children) in
        // the layers' markup: each exactly once.
        const all = planned.layers.map((l) => l.nodes.join('')).join('');
        for (const it of art.items) {
            const whole = L.serialize(it.node);
            const n = all.split(whole).length - 1;
            if (n === 1) continue;
            assert.equal(n, 0, `${it.section} #${it.at} drawn ${n} times`);
            // Split by children: each child once.
            const kids = it.node.kids.filter((k) => k.t === 'el').map(L.serialize);
            for (const k of kids) assert.ok(all.split(k).length - 1 >= 1, `${it.section} #${it.at}: a child is missing`);
        }
        const kinds = planned.layers.map((l) => l.kind);
        const wallAt = kinds.indexOf('wall');
        assert.ok(wallAt >= 0 && kinds[wallAt + 1] === 'floor', 'the wall, then the floor');
        planned.layers.slice(0, wallAt).forEach((l) => assert.ok(l.behind, l.id + ': only what lies behind the wall comes first'));
        if (kinds.includes('front')) assert.equal(kinds[kinds.length - 1], 'front', 'the card\'s own vignette (where it has one) last');
        const parts = planned.layers.filter((l) => l.kind === 'part' && !l.behind);
        for (let i = 1; i < parts.length; i++) assert.ok(parts[i - 1].s >= parts[i].s, 'parts back to front');
    });

    test(`${name}: where two parts overlap, the deeper is drawn first in the art too`, () => {
        const first = (l) => {
            const p = scene.depth.parts.find((q) => q.id === l.id);
            const hit = art.items.filter((it) => (p.exact ? it.section === p.section : it.section.indexOf(p.section) === 0) && (!p.pick || p.pick.includes(it.at)))
                .filter((it, i) => !p.nth || p.nth.includes(i));
            return Math.min(...hit.map((it) => it.index));
        };
        const parts = planned.layers.filter((l) => l.kind === 'part' && !l.behind);
        const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        for (let i = 0; i < parts.length; i++) {
            for (let j = i + 1; j < parts.length; j++) {
                const a = parts[i], b = parts[j];
                if (!a.box || !b.box || !over(a.box, b.box)) continue;
                const fa = first(a), fb = first(b);
                if (fa === fb) continue;                      // one element split by children: the block's order
                assert.ok(fa < fb, `${a.id} is drawn before ${b.id} in the room but after it in the art`);
            }
        }
    });

    test(`${name}: every clue stands on a part or the wall, and every part names real clues`, () => {
        const ids = Object.keys(scene.visuals);
        for (const p of scene.depth.parts) for (const c of p.clues || []) assert.ok(ids.includes(c), `${p.id}: no clue ${c}`);
        for (const c of scene.depth.wallClues || []) assert.ok(ids.includes(c), `wallClues: no clue ${c}`);
        // A mark on the floor itself stands where the floor under it is.
        for (const c of scene.depth.floorClues || []) {
            assert.ok(ids.includes(c), `floorClues: no clue ${c}`);
            assert.ok(scene.visuals[c].anchor.y >= scene.depth.wall.y, `${c}: a floor clue lies on the floor`);
        }
        for (const id of ids) {
            const f = { id, anchor: scene.visuals[id].anchor };
            const s = L.clueFactor(planned.layers, scene.depth, f);
            assert.ok(Number.isFinite(s) && s > -0.2 && s < 0.35, `${id}: ${s}`);
            const named = [scene.depth.parts.some((p) => (p.clues || []).includes(id)), (scene.depth.wallClues || []).includes(id),
                (scene.depth.floorClues || []).includes(id)].filter(Boolean).length === 1;
            assert.ok(named, `${id} is placed by its part, the wall or the floor (once), not by where its anchor happens to fall`);
        }
        // Each part's box is inside the card and the clue anchors of a part inside its box.
        for (const p of scene.depth.parts) {
            const b = p.box;
            assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.w <= 1200 && b.y + b.h <= 800, p.id + ': box on the card');
            for (const c of p.clues || []) {
                const a = scene.visuals[c].anchor;
                assert.ok(a.x >= b.x - 2 && a.x <= b.x + b.w + 2 && a.y >= b.y - 2 && a.y <= b.y + b.h + 2, `${c}'s anchor in ${p.id}'s box`);
            }
        }
    });
}

test('the depths: the wall deep in the card, the floor coming forward to it, Inspector Pixel out in front at the counter', () => {
    const co = WITH_DEPTH.find((e) => e.locationId === 'calibration_office');
    const lc = WITH_DEPTH.find((e) => e.locationId === 'licensing_counter');
    for (const e of [co, lc]) {
        assert.ok(e.depth.wall.z <= -250 && e.depth.wall.z >= -450, 'the wall well inside the card');
        for (const p of e.depth.parts) if (typeof p.base === 'number') assert.ok(p.base >= e.depth.wall.y && p.base <= 800, p.id + ' stands on the floor');
    }
    const pixel = lc.depth.parts.find((p) => p.id === 'pixel');
    assert.ok(pixel.z > 0 && pixel.hover && pixel.spin.length === 2, 'out in front, hovering, two rotors');
    const coPixel = co.depth.parts.find((p) => p.id === 'pixel');
    assert.ok(coPixel.behind && coPixel.z < co.depth.wall.z, 'at the office, outside the window');
    assert.ok(co.depth.hole && co.depth.parts.find((p) => p.id === 'sky').pad > 0, 'the window opens onto the sky');
});

test('the overlay moves each clue with its item; the lively effects tell it which parts are theirs', () => {
    const ov = read('ar-app/js/ar-overlay.js');
    assert.match(ov, /cameraFocus: cameraFocus, cameraPin: cameraPin, cameraParallax: cameraParallax,/);
    assert.match(ov, /function cameraParallax\(at\) \{/);
    assert.match(ov, /n\.style\.translate = /, 'HTML parts by the translate property, on top of their own transform');
    assert.match(ov, /w = svg\('g', \{ 'data-plx': '1' \}\);/, 'SVG parts inside a group of their own');
    assert.match(ov, /plxMoved\.forEach\(function \(n, i\) \{ n\.style\.translate = plxKept\[i\]; \}\);/, 'the layout measures without the offsets');
    assert.match(ov, /lively: !!S\.lively, depth: !!\(S\.cam && S\.cam\.depth\)[,}]/, 'ar_overlay_activated says whether the room ran');
    const lv = read('ar-app/js/ar-lively.js');
    assert.match(lv, /itemNodes: function \(id\) \{/);
    assert.match(lv, /sceneNodes: function \(\) \{/);
    // Each piece of an effect (a marker's line, a count's item, or the whole
    // effect) moves with its clue's surface where it stands.
    assert.match(ov, /S\.lively\.itemNodes\(f\.id\)\.forEach\(function \(p\) \{ plxShift\(p\.node, at \? at\(f, p\.x, p\.y\) : null, k\); \}\);/);
    const dp = read('ar-app/js/ar-depth.js');
    assert.match(dp, /var s = f \? clueFactorAt\(planned\.layers, cfg, f, x, y\) : factorAt\(planned\.layers, cfg, x, y\);/);
});

test('a floor clue\'s items move with the floor where each lies; a part\'s or the wall\'s, with the whole', () => {
    const art = L.parseArt('<svg xmlns="http://www.w3.org/2000/svg"><!-- Floor --><rect/><!-- Desk --><rect/></svg>');
    const cfg = { wall: { y: 500, z: -430 }, floorNear: 200, floor: [{ section: 'Floor', exact: true }],
        parts: [{ id: 'desk', section: 'Desk', z: -200, box: { x: 100, y: 100, w: 200, h: 200 }, clues: ['onDesk'] }],
        wallClues: ['onWall'], floorClues: ['onFloor'] };
    const pl = L.plan(art, cfg);
    const floor = (y) => L.floorFactor(y, cfg.wall, undefined, cfg.floorNear);
    near(L.clueFactorAt(pl.layers, cfg, { id: 'onFloor', anchor: { x: 600, y: 600 } }, 600, 700), floor(700), 1e-12, 'an item lower down: the floor there');
    near(L.clueFactorAt(pl.layers, cfg, { id: 'onFloor', anchor: { x: 600, y: 600 } }, 600, 600), floor(600), 1e-12, 'at the anchor: the clue\'s own');
    near(L.clueFactorAt(pl.layers, cfg, { id: 'onFloor', anchor: { x: 600, y: 600 } }, 600, 300), floor(500), 1e-12, 'never above the wall\'s foot');
    near(L.clueFactorAt(pl.layers, cfg, { id: 'onDesk', anchor: { x: 150, y: 150 } }, 900, 700), L.clueFactor(pl.layers, cfg, { id: 'onDesk' }), 1e-12, 'a part\'s, wherever');
    near(L.clueFactorAt(pl.layers, cfg, { id: 'onWall', anchor: { x: 600, y: 200 } }, 600, 700), L.factor(-430), 1e-12, 'the wall\'s, wherever');
    assert.ok(floor(700) < floor(600), 'the floor comes forward');
});

test('the camera view draws the room on the pinned card, rides out a short loss with it, and says so in camdebug', () => {
    const cm = read('ar-app/js/camera-mode.js');
    assert.match(cm, /if \(!c\.steadyOff && depthFor\(info\.scene\) && global\.ARDepth/, 'only on the pinned card');
    assert.match(cm, /if \(c\.depth\) depthFrame\(c, ts\);/);
    assert.match(cm, /var show = c\.pinMode === 'pinned' \|\| c\.pinMode === 'locking' \|\| !!c\.held;/);
    assert.match(cm, /var LOSS_GRACE_MS = 900[,;]/);
    assert.match(cm, /'3d ' \+ depthLine\(c\)/);
    assert.match(cm, /if \(c\.depth\) \{ try \{ c\.depth\.destroy\(\); \}/, 'the room goes with the stage');
});

test('a slow phone is judged by the room\'s own drawing, never by the page\'s frame rate (the tracker sets that)', () => {
    const src = read('ar-app/js/ar-depth.js');
    assert.match(src, /var SLOW_DRAW_MS = 16, SLOW_N = 40;/);
    assert.match(src, /var d0 = global\.performance\.now\(\);\s*drawRoom\(g, planned, eye, now \/ 1000, \{ still: reduced, cam: [^\n]*\}\);\s*if \(on\) watchSpeed\(global\.performance\.now\(\) - d0, now\);/);
    assert.doesNotMatch(src, /SLOW_MS|frames\.push\(now\)/, 'no frame-interval rule is left');
});

test('the demo names a Week 0 station by its name, and passes camdebug on to the station', () => {
    const js = read('ar-app/js/camera-demo.js');
    assert.match(js, /function pickName\(v\) \{ return \(v && typeof v === 'object'\) \? \(v\[lang\] \|\| v\.en \|\| ''\) : \(v \|\| ''\); \}/);
    assert.match(js, /return pickName\(loc\.name\);/);
    assert.match(js, /if \(camdebug\) p\.set\('camdebug', '1'\);/);
});

test('the scene viewer loads it before the camera mode, the service worker keeps it, the demo has its menu', () => {
    const sv = read('ar-app/scene-viewer.html');
    const l = sv.indexOf('<script src="js/ar-lively.js"></script>');
    const d = sv.indexOf('<script src="js/ar-depth.js"></script>');
    const c = sv.indexOf('<script src="js/camera-mode.js"></script>');
    assert.ok(l > 0 && d > l && c > d, 'ar-lively.js, ar-depth.js, camera-mode.js in that order');
    assert.match(read('ar-app/sw.js'), /'\/js\/ar-depth\.js',/);
    assert.match(read('ar-app/camera-demo.html'), /<select id="cd-depth">\s*<option value="on" data-el="Ναι, από την εικόνα της κάρτας">On: drawn from the card&#8217;s art<\/option>\s*<option value="live" data-el="Ναι, από την κάμερα \(δοκιμή\)">[^<]+<\/option>\s*<option value="off" data-el="Όχι, επίπεδη κάρτα">[^<]+<\/option>/);
    const js = read('ar-app/js/camera-demo.js');
    assert.match(js, /pref\('camera-demo-depth', 'on'\)/, 'on in the demo unless turned off');
    assert.match(js, /if \(depth !== 'off' && depth !== 'live'\) depth = 'on';/, 'a stored \'drawn\' is the drawn room, now the demo\'s own');
    assert.match(js, /if \(depth === 'off'\) p\.set\('depth', 'off'\);/, 'off reaches the station\'s address');
    assert.match(js, /if \(depth === 'live'\) p\.set\('room', 'live'\);/, 'the camera picture reaches it too');
    assert.match(js, /if \(depth !== 'off' && DEPTH_STATIONS\[t\.key\]\) head\.appendChild\(el\('span', 'd3', '3D'\)\);/, 'the 3D badge wherever the room is on');
    const listed = /var DEPTH_STATIONS = \{([^}]*)\}/.exec(js)[1].match(/'([^']+)': true/g).map((x) => x.split("'")[1]).sort();
    assert.deepEqual(listed, WITH_DEPTH.map((e) => e.scenarioId + '_' + e.locationId).sort(), 'the demo\'s 3D badges match the configs');
});

test('the export records the change: the DEPTH-WEEK0 seam, read from ar_overlay_activated\'s depth', () => {
    const seams = read('ar-app/analytics/export-seams.js');
    assert.match(seams, /id: 'DEPTH-WEEK0',/);
    assert.match(seams, /ar_overlay_activated carries data\.depth/);
});

test('a room left behind gives its canvas memory back at once (iOS caps a page\'s canvas memory)', () => {
    const src = read('ar-app/js/ar-depth.js');
    assert.match(src, /function release\(p\) \{/);
    assert.match(src, /\[r\.c, r\.edge, r\.shadow, r\.left, r\.sil\]\.forEach\(function \(cv\) \{ if \(cv\) \{ cv\.width = 0; cv\.height = 0; \} \}\);/, 'a model\'s outline and the art beyond it too');
    assert.match(src, /if \(painter\) \{ painter\.dispose\(\); painter = null; \}\s*release\(planned\);/, 'and the models (their GPU memory) first');
    assert.match(src, /release\(planned\);\s*releaseCam\(camLayers\); camLayers = null;[^\n]*\n[^\n]*camSeen = null;\s*planned = null;\s*el\.width = 0; el\.height = 0;/, 'on destroy, the live picture\'s layers too');
    assert.match(src, /if \(dead\) \{ release\(p\); return; \}/, 'and a room built after its station was left');
});

// The room is made of the real card. While
// the camera sees the card, each layer is the camera's own picture of the
// card cut to the art's shape; a held card gets the drawn art back.
test('the live picture: each layer cut from the camera where the card is, a part only within its own box', () => {
    const wallRaster = { kind: 'wall' };
    near(L.CAM_K, 0.5, 0, 'half a pixel per scene unit: the camera sees the card at about 400 px');
    // The wall's raster runs PAD round the card: the camera's picture only where the card is.
    assert.deepEqual(plain(L.camRegion(wallRaster, -240, -240, 1680, 1040 + 240)), { x: 0, y: 0, w: 1200, h: 800 });
    // A part: its own box, inside its raster (a margin round it), inside the card.
    const part = { kind: 'part', box: { x: 100, y: 500, w: 200, h: 150 } };
    assert.deepEqual(plain(L.camRegion(part, 96, 496, 208, 158)), { x: 100, y: 500, w: 200, h: 150 });
    // A figure drawn on below its box (behind a counter): the camera only within the box.
    const clerk = { kind: 'part', box: { x: 400, y: 296, w: 104, h: 127 } };
    assert.deepEqual(plain(L.camRegion(clerk, 396, 292, 112, 215)), { x: 400, y: 296, w: 104, h: 127 });
    // A part's box past the card's edge is cut at the edge; one outside the raster gives none.
    assert.deepEqual(plain(L.camRegion({ kind: 'part', box: { x: 1100, y: 700, w: 200, h: 200 } }, 1096, 696, 104, 104)), { x: 1100, y: 700, w: 100, h: 100 });
    assert.equal(L.camRegion(part, 600, 0, 50, 50), null);
});

test('the live picture: the camera view hands the room its frame while the card is seen, never a held card nor a drawn tab', () => {
    const cm = read('ar-app/js/camera-mode.js'), dp = read('ar-app/js/ar-depth.js');
    assert.match(cm, /cam: c\.picture !== 'drawn' && c\.synced && !c\.held && c\.camH && c\.frameEl \? \{ frame: c\.frameEl, h: c\.camH, seq: c\.camSeq \} : null/);
    assert.match(cm, /if \(c\.pose\.framed\) \{ showFrame\(c\); c\.camH = artToFrame\(c\.pose\); c\.camSeq = c\.pose\.seq; \}/, 'the frame the pose came from, with its homography');
    assert.match(dp, /if \(info\.cam && info\.cam\.frame && info\.cam\.h && !camOff\) \{/);
    assert.match(dp, /if \(s\[Math\.floor\(s\.length \/ 2\)\] > CAM_CUT_MS\) camOff = 'slow';/, 'a slow phone keeps the drawn room');
    // The shot the print is checked against stays the drawn art (no camera).
    assert.match(dp, /_render: function \(eye, opts2\) \{[\s\S]*?drawRoom\(cg, planned, eye \|\| \{ x: 0, y: 0 \}, 0, \{ shade: !\(opts2 && opts2\.shade === false\), still: true,\s*models: opts2 && opts2\.models === false \? null : modelsOn\(\) \}\);/);
});

// A phone test is costly (the phone cannot reach the development machine), so
// the first one must show plainly what the live picture does. It is a phone
// test's only: on an iPhone each pose's small error moves the cut picture
// against the card and a wrong pose smears it dark, so the students' room is
// drawn.
test('the live picture is a phone test\'s: full precision on phone GPUs, why it stops, ?room= to turn it on', () => {
    const dp = read('ar-app/js/ar-depth.js');
    // Phones compute mediump in half precision: off by a pixel or so.
    assert.match(dp, /var fs = '#ifdef GL_FRAGMENT_PRECISION_HIGH\\nprecision highp float;\\n#else\\nprecision mediump float;\\n#endif\\n' \+/);
    assert.doesNotMatch(dp, /var fs = 'precision mediump float;/);
    assert.match(dp, /if \(!cam\.frame\.width \|\| !cam\.frame\.height\) return;/, 'a frame not drawn yet waits; it never stops the picture');
    assert.match(dp, /if \(!R\) \{ camOff = 'webgl'; return; \}/);
    assert.match(dp, /if \(!rect\) \{ camOff = 'lost'; return; \}/);
    assert.match(dp, /var keepCam = !!opts\.keepCam;/);
    assert.match(dp, /if \(!api\._noSlow && !keepCam && camCosts\.length >= CAM_N\) \{/, '?room=forced: past the slow rule');
    const cm = read('ar-app/js/camera-mode.js');
    assert.match(cm, /c\.picture = pictureFor\(\);/);
    assert.match(cm, /keepCam: c\.picture === 'forced', models: modelsOn\(\) \}\);/);
    assert.match(cm, /'picture ' \+ pictureLine\(c\)/, 'the readout has its line');
    // The switch: as shipped the drawn room; ?room=live, ?room=forced for a phone test.
    assert.equal(gate().roomPicture(), 'drawn');
    assert.equal(gate({ search: '?scenario=x&room=drawn' }).roomPicture(), 'drawn');
    assert.equal(gate({ search: '?scenario=x&room=live' }).roomPicture(), 'live');
    assert.equal(gate({ search: '?room=forced&camdebug=1' }).roomPicture(), 'forced');
    assert.equal(gate({ search: '?room=livelier' }).roomPicture(), 'drawn', 'only the exact value');
    const fakeCfg = (v) => { const ctx = { console: { log() {}, warn() {} }, CameraARConfig: v === undefined ? undefined : { roomPicture: () => v } }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(cm, ctx); return ctx.CameraAR._logic.pictureFor(); };
    assert.equal(fakeCfg(undefined), 'drawn', 'without the config: drawn');
    assert.equal(fakeCfg('live'), 'live');
    assert.equal(fakeCfg('forced'), 'forced');
    assert.equal(fakeCfg('camera'), 'drawn', 'anything else: drawn');
});

test('the readout\'s picture line: the camera\'s picture, or drawn and why, the cut\'s cost and count', () => {
    const ctx = { console: { log() {}, warn() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/camera-mode.js'), ctx);
    const line = ctx.CameraAR._logic.pictureLine;
    const at = (cam, extra = {}) => line({ picture: 'live', held: false, ...extra, depth: { state: () => ({ cam }) } });
    assert.equal(at({ mix: 1, builds: 42, off: false, ms: 0.8 }), 'camera · cut 0.8ms · cuts 42');
    assert.equal(at({ mix: 0.5, builds: 43, off: false, ms: 0.8 }, { held: true }), 'fading 0.50 · cut 0.8ms · cuts 43');
    assert.equal(at({ mix: 0, builds: 43, off: false, ms: 0.8 }, { held: true }), 'drawn (held) · cut 0.8ms · cuts 43');
    assert.equal(at({ mix: 0, builds: 15, off: 'slow', ms: 14.2 }), 'drawn (slow) · cut 14.2ms · cuts 15');
    assert.equal(at({ mix: 0, builds: 0, off: 'webgl', ms: null }), 'drawn (webgl) · cuts 0');
    assert.equal(at({ mix: 0, builds: 0, off: false, ms: null }, { picture: 'drawn' }), 'drawn (as shipped) · cuts 0');
    assert.equal(at({ mix: 1, builds: 60, off: false, ms: 12.5 }, { picture: 'forced' }), 'camera · forced · cut 12.5ms · cuts 60');
    assert.equal(line({ picture: 'live', depth: null }), '-', 'no room');
});

test('every station: the DEPTH-ALL seam records it, read from ar_overlay_activated\'s depth', () => {
    const seams = read('ar-app/analytics/export-seams.js');
    const at = seams.indexOf("id: 'DEPTH-ALL',");
    assert.ok(at > 0, 'the seam is there');
    const block = seams.slice(at, seams.indexOf('notFolded', at));
    assert.match(block, /data\.depth/);
    assert.match(block, /affectedConditions: \['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'\]/);
});

test('the art parser: text whose second character is a slash ("4/10") is text, not a closing tag', () => {
    const art = L.parseArt('<svg xmlns="http://www.w3.org/2000/svg"><!-- A --><g><text>4/10</text><rect/></g><!-- B --><rect/></svg>');
    assert.equal(art.items.length, 2, 'two top-level elements');
    assert.equal(art.items[0].section, 'A');
    assert.equal(art.items[0].node.kids.filter((k) => k.t === 'el').length, 2, 'the text and the rect stay inside the group');
    assert.equal(art.items[1].section, 'B');
});

test('selectors: exact sections, the nth of sections that share a comment; a floor clue moves with the floor; a card with no floor', () => {
    const art = L.parseArt('<svg xmlns="http://www.w3.org/2000/svg"><!-- Floor --><rect/><!-- Floor water puddle --><rect/>' +
        '<!-- Pin --><circle/><!-- Pin --><circle/><!-- Pin --><circle/></svg>');
    const ids = (cfg) => plain(L.plan(art, cfg).layers.filter((l) => l.kind === 'part').map((l) => l.id + ':' + l.nodes.length));
    const wall = { y: 400, z: -430 };
    // "Floor" alone matches the puddle too; exact matches only itself.
    assert.ok(L.plan(art, { wall, floor: [{ section: 'Floor' }], parts: [{ id: 'puddle', section: 'Floor water puddle', z: -300 }] }).problems.length > 0, 'claimed twice');
    assert.deepEqual(plain(L.plan(art, { wall, floor: [{ section: 'Floor', exact: true }], parts: [{ id: 'puddle', section: 'Floor water puddle', z: -300 }] }).problems), []);
    // nth: the second of the three "Pin" sections.
    assert.deepEqual(ids({ wall, floor: [{ section: 'Floor', exact: true }], parts: [{ id: 'pin', section: 'Pin', exact: true, nth: [1], z: -400 }] }), ['pin:1']);
    // A floor clue's factor is the floor's under its anchor.
    const cfg = { wall, floorNear: 200, floor: [{ section: 'Floor', exact: true }], floorClues: ['mark'], parts: [] };
    const pl = L.plan(art, cfg);
    near(L.clueFactor(pl.layers, cfg, { id: 'mark', anchor: { x: 600, y: 700 } }), L.floorFactor(700, wall, undefined, 200), 1e-12, 'the floor under it');
    // No floor: a wall down to the card's lower edge needs none, and stays one plane.
    const flat = { wall: { y: 800, z: -430 }, floor: [], parts: [{ id: 'pin', section: 'Pin', exact: true, nth: [0], z: -402 }] };
    assert.deepEqual(plain(L.plan(art, flat).problems), []);
    near(L.floorFactor(800, flat.wall), L.factor(-430), 1e-12, 'no floor: the wall\'s factor, never NaN');
    assert.ok(L.plan(art, { wall: { y: 600, z: -430 }, floor: [], parts: [] }).problems.includes('no floor'), 'a wall with its foot above the edge needs a floor');
});

// Chrome 152 and later have DeviceOrientationEvent.requestPermission, as an
// iPhone does, but send the readings without it while the site's sensor setting
// is allowed (its default). Taken for an iPhone, such a phone got a room that
// stood still, and no hint, until "Tap to see in 3D" was tapped.
// Fails against the unmodified tree: 1 of 1.
test('only a browser with something left to ask waits for the tap: an iPhone does, Chrome with the sensors allowed or blocked does not', async () => {
    const load = async (win) => {
        const c = { console: { log() {}, warn() {} }, ...win };
        c.window = c;
        vm.createContext(c);
        vm.runInContext(read('ar-app/js/ar-depth.js'), c);
        await new Promise((ok) => setTimeout(ok, 0));
        return c.ARDepth.kit;
    };
    const asked = [];
    const asks = { requestPermission: () => Promise.resolve('granted') };
    const permissions = (answer) => ({ permissions: { query: (d) => { asked.push(d.name); return answer(); } } });
    const chrome = (state) => ({ DeviceOrientationEvent: asks, navigator: permissions(() => Promise.resolve({ state })) });

    const old = await load({ DeviceOrientationEvent: {}, navigator: {} });
    assert.equal(old.needsMotion(), false, 'no question to ask (Android before Chrome 152, Firefox)');
    for (const state of ['granted', 'denied']) {
        const k = await load(chrome(state));
        assert.equal(k.needsMotion(), false, `Chrome, sensors ${state}: nothing to ask`);
        assert.equal(k.motionAllowed(), true, `Chrome, sensors ${state}: the room listens at once`);
    }
    assert.deepEqual([...new Set(asked)], ['accelerometer']);
    const prompt = await load(chrome('prompt'));
    assert.equal(prompt.needsMotion(), true, 'a Chrome set to ask: the tap asks');
    for (const navigator of [permissions(() => Promise.reject(new TypeError('not a permission name'))), permissions(() => { throw new TypeError('no'); }), {}]) {
        const iphone = await load({ DeviceOrientationEvent: asks, navigator });
        assert.equal(iphone.needsMotion(), true, 'an iPhone: the tap asks');
        assert.equal(iphone.motionAllowed(), false);
        assert.equal(await iphone.askMotion(), true);
        assert.equal(iphone.motionAllowed(), true, 'and the answer holds for the page');
    }
});
