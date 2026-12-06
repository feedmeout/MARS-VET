/**
 * The camera view's steady view: the pinned card, the maths.
 *
 * A phone held in the hand shook the camera AR view: the overlay slid against
 * the card (it was laid on the newest camera image with an older frame's
 * pose), and the whole picture moved with the hand, magnified by the zoom.
 * The first steady view moved the picture by a similarity inside an 8 %
 * margin and gave way at the edge, which an ordinary hand's sway already
 * passed: on the owner's phone (27 November 2026) it made no visible
 * difference. The steady view now pins the card (js/camera-mode.js, "steady
 * view: the pinned card"): each pose's own frame is warped by a homography
 * so the card lands on one fixed place on the stage, whatever the hand does,
 * and the overlay is laid on that place. These cases pin the parts that
 * decide where the card is drawn:
 *   - the pinned place: the card's 3:2 art, as large as the stage allows with
 *     a margin, centred, in any stage shape;
 *   - the warp takes the card, wherever the camera sees it (moved, turned,
 *     tilted in perspective), exactly onto the pinned place: a hand of any
 *     size leaves the card still;
 *   - as CSS: the same map for the camera image's own box, and the matrix3d;
 *   - the glide in and out (lerp), and the box a quad spans.
 * The wiring into the frame loop is pinned in camera-ar-session.test.mjs; the
 * whole thing in a browser, with a shaking camera, in tests/e2e/camera-ar.spec.mjs.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(resolve(here, '..', '..', 'ar-app', 'js', 'camera-mode.js'), 'utf8');
const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(SRC, ctx, { filename: 'camera-mode.js' });
const L = ctx.CameraAR._logic;
const plain = (x) => JSON.parse(JSON.stringify(x));

const TAU = Math.PI * 2;
// A card on the stage as the camera sees it: moved, turned, scaled, and with
// a perspective tilt (the top edge narrower), as a hand holding a phone does.
function card(dx = 0, dy = 0, rot = 0, k = 1, tilt = 0) {
    const w = 330 * k, h = 220 * k, cx = 195 + dx, cy = 260 + dy, c = Math.cos(rot), s = Math.sin(rot);
    return [[-w / 2 * (1 - tilt), -h / 2], [w / 2 * (1 - tilt), -h / 2], [w / 2 * (1 + tilt), h / 2], [-w / 2 * (1 + tilt), h / 2]]
        .map(([x, y]) => [cx + c * x - s * y, cy + s * x + c * y]);
}
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) < eps, `${what}: ${a} against ${b}`);

test('the pinned place: the card\'s 3:2 art, as large as the stage allows with a margin, centred', () => {
    for (const [sw, sh] of [[390, 260], [390, 520], [600, 400], [844, 300], [412, 860]]) {
        const D = plain(L.pinQuad(sw, sh));
        const w = D[1][0] - D[0][0], h = D[3][1] - D[0][1];
        near(w / h, 1.5, 1e-9, `${sw}x${sh}: 3:2`);
        near(D[0][0] + w / 2, sw / 2, 1e-9, `${sw}x${sh}: centred across`);
        near(D[0][1] + h / 2, sh / 2, 1e-9, `${sw}x${sh}: centred down`);
        assert.ok(w <= sw * L.PIN_FILL + 1e-9 && h <= sh * L.PIN_FILL + 1e-9, `${sw}x${sh}: inside the margin`);
        assert.ok(Math.abs(w - sw * L.PIN_FILL) < 1e-9 || Math.abs(h - sh * L.PIN_FILL) < 1e-9, `${sw}x${sh}: as large as it fits`);
        assert.deepEqual(D[2], [D[1][0], D[3][1]], 'a rectangle, corners in the card\'s order');
    }
    assert.ok(L.PIN_FILL >= 0.85 && L.PIN_FILL < 1, 'a margin round the card, but most of the stage');
});

test('a hand of any size: the warp lays the card exactly on its pinned place, the overlay with it', () => {
    const D = plain(L.pinQuad(390, 520));
    const frame = [[0, 0], [600, 0], [600, 400], [0, 400]];
    // A tremor, a sway, a turn and a tilt far beyond the old view's 8 % margin.
    for (let i = 0; i < 90; i++) {
        const t = i / 30;
        const q = card(60 * Math.sin(TAU * 1.1 * t) + 6 * Math.sin(TAU * 9 * t), 45 * Math.sin(TAU * 0.7 * t + 1) + 5 * Math.sin(TAU * 8 * t),
            0.25 * Math.sin(TAU * 0.5 * t), 0.8 + 0.3 * (0.5 + 0.5 * Math.sin(TAU * 0.3 * t)), 0.12 * Math.sin(TAU * 0.9 * t));
        const H = L.h3(L.homography(q, D));
        for (let k = 0; k < 4; k++) {
            const p = plain(L.applyH3(H, q[k][0], q[k][1]));
            near(p[0], D[k][0], 1e-6, `frame ${i} corner ${k} x`); near(p[1], D[k][1], 1e-6, `frame ${i} corner ${k} y`);
        }
        // A point inside the card (the item a ring marks) lands where the
        // overlay puts it: the overlay frame onto the pinned place.
        const A = L.h3(L.homography(frame, q));                    // frame -> card as the camera sees it
        const item = plain(L.applyH3(A, 412, 133));
        const drawn = plain(L.applyH3(H, item[0], item[1]));
        const ring = plain(L.applyH3(L.h3(L.homography(frame, D)), 412, 133));
        near(drawn[0], ring[0], 1e-6, `frame ${i}: the item under its ring (x)`);
        near(drawn[1], ring[1], 1e-6, `frame ${i}: the item under its ring (y)`);
    }
});

test('as CSS: the warp for the camera image\'s own box (origin at its top-left), and the matrix3d', () => {
    const q = card(30, -20, 0.2, 0.9, 0.08), D = plain(L.pinQuad(390, 520));
    const H = L.h3(L.homography(q, D));
    const fit = L.coverFit(640, 480, 390, 520);                    // the camera image's box on the stage
    const M = L.shift(H, fit.left, fit.top);
    for (const [x, y] of [[0, 0], [120, 75], [500, 300], [fit.width, fit.height]]) {
        // The box draws its own point (x, y) at fit + M(x, y); the warp wants H(fit + (x, y)).
        const a = plain(L.applyH3(M, x, y)), b = plain(L.applyH3(H, fit.left + x, fit.top + y));
        near(a[0] + fit.left, b[0], 1e-6, `(${x},${y}) x`); near(a[1] + fit.top, b[1], 1e-6, `(${x},${y}) y`);
    }
    const css = L.css3d(M);
    const m = /^matrix3d\(([^)]+)\)$/.exec(css)[1].split(',').map(Number);
    assert.equal(m.length, 16);
    // CSS matrix3d is column-major: x' = (m0 x + m4 y + m12) / (m3 x + m7 y + m15).
    const [x, y] = [210, 140], w = m[3] * x + m[7] * y + m[15];
    const via = [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w], direct = plain(L.applyH3(M, x, y));
    // To a thousandth of a pixel (the CSS keeps 8 decimals).
    near(via[0], direct[0], 1e-3, 'matrix3d x'); near(via[1], direct[1], 1e-3, 'matrix3d y');
});

test('the glide in and out, and the box a quad spans', () => {
    const a = card(-80, 40, 0.3, 0.7, 0.1), b = plain(L.pinQuad(390, 520));
    const q0 = plain(L.lerpQuad(a, b, 0)), q1 = plain(L.lerpQuad(a, b, 1));
    for (let k = 0; k < 4; k++) for (const i of [0, 1]) { near(q0[k][i], a[k][i], 1e-9, 'start'); near(q1[k][i], b[k][i], 1e-9, 'end'); }
    const mid = plain(L.lerpQuad(a, b, 0.5));
    for (let k = 0; k < 4; k++) near(mid[k][0], (a[k][0] + b[k][0]) / 2, 1e-9, 'halfway');
    const box = plain(L.quadBox(a));
    near(box.left, Math.min(...a.map((p) => p[0])), 1e-9, 'left');
    near(box.top + box.height, Math.max(...a.map((p) => p[1])), 1e-9, 'bottom');
    assert.ok(L.PIN_MS >= 200 && L.PIN_MS <= 600 && L.RELEASE_MS >= 150 && L.RELEASE_MS <= 400, 'short glides');
    // Dimmed so its movement does not draw the eye, and since 28 November 2026
    // (owner's request) light enough that the real table stays in view.
    assert.ok(L.PIN_SHADE >= 0.3 && L.PIN_SHADE <= 0.7, 'the camera image round the card is dimmed, the real world still in view');
});

test('the steady view (the pin) is the default; ?steady=off keeps the camera image as it is', () => {
    assert.match(SRC, /c\.steadyOff = \/\[\?&\]steady=off/);
    assert.match(SRC, /if \(c\.steadyOff \|\| !c\.fit\) return;/, 'off: no pin');
    assert.match(SRC, /if \(c\.steadyOff\) c\.anchor\.style\.transform = t\.css;/, 'off: the overlay on the card as the camera sees it');
    assert.match(SRC, /if \(!src \|\| c\.steadyOff/, 'off: the live video, no frame copies');
    // stageFit: k = 1 is plain cover.
    assert.deepEqual(plain(L.stageFit(640, 480, 390, 520, 1)), plain(L.coverFit(640, 480, 390, 520)));
});
