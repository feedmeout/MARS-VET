/**
 * The camera view's 3D room (js/ar-depth.js) in a real browser, with
 * Chromium's fake camera showing a Week 0 station card.
 *
 * For each of the two Week 0 stations:
 *   1. the room comes up on the pinned card, and at rest (the light's
 *      additions left out) it is the printed card, every part where the
 *      print has it; each part's box in the scene config holds the part;
 *   2. as the view turns, every clue's ring moves with the part it marks
 *      (its depth's share of the eye's offset), and the lively effects too;
 *   3. a tilt of the phone (deviceorientation) turns the view the way a window
 *      would, drifts back to the front when held, and an open clue turns it
 *      to the front;
 *   4. a short loss of the card keeps the room; a long one keeps the card
 *      and its room, still turning with the tilt (the hold), and with
 *      ?hold=off lets it go;
 *   5. ?depth=off draws no room (the flat card, as before); as shipped the
 *      room is drawn from the art also while the camera sees the card, and
 *      ?room=live (a phone test) cuts it from the camera's picture.
 * Screenshots of the room at rest and turned are attached for review.
 *
 * Each test launches its own Chromium: the fake camera is a launch switch.
 * MARSVET_DEPTH_TEST_FAST keeps the room's slow-phone guard out of the way:
 * the test browser draws in software.
 */
import { test, expect, installFakeFirebase } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderStationCardY4m, fakeCameraArgs } from './fixtures/fake-camera.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'mind', 'manifest.json'), 'utf8'));
const PHONE = { width: 412, height: 860 };
const STATIONS = [
    { loc: 0, key: 'week0-ministry-01_calibration_office' },
    { loc: 1, key: 'week0-ministry-01_licensing_counter' }
];
const station = (loc, extra = '') => `/scene-viewer.html?scenario=week0-ministry-01&location=${loc}&role=navigator${extra}`;

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'own Chromium launches; once is enough');
});

async function cardFile(page, baseURL, key) {
    await page.goto((baseURL || '') + '/offline.html');
    return (await renderStationCardY4m(page, MANIFEST.targets[key].art)).file;
}

async function open(baseURL, file, loc, extra = '', { ownReadings = false } = {}) {
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const context = await browser.newContext({ viewport: PHONE });
    // The backend is the in-page fake, with nobody signed in, as on a student's phone.
    await installFakeFirebase(context, { user: null });
    await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; window.MARSVET_DEPTH_TEST_FAST = true; });
    // The tilt test sends the phone's orientation itself: the browser's own
    // readings (a test machine's sensor stand-in, if it has one) are kept
    // from the page and counted, so the two never mix.
    if (ownReadings) {
        await context.addInitScript(() => {
            window.__trusted = 0;
            window.addEventListener('deviceorientation', (e) => { if (e.isTrusted) { window.__trusted++; e.stopImmediatePropagation(); } }, true);
        });
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto((baseURL || '') + station(loc, extra));
    await page.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 30000 });
    return { browser, page, errors };
}
const roomOn = (page) => page.waitForFunction(() => {
    const s = window.CameraAR.state();
    return !!(s && s.depth && (s.depth.on || s.depth.failed));
}, null, { timeout: 30000 });

/**
 * Two screen frames: the view draws the room each frame (camera-mode.js), and
 * an eye set by the test is drawn on the next one, with no easing.
 */
const drawn = (p) => p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

for (const st of STATIONS) {
    test(`${st.key}: the 3D room comes up on the pinned card and at rest is the printed card`, async ({ page, baseURL }) => {
        test.setTimeout(120000);
        const file = await cardFile(page, baseURL, st.key);
        const { browser, page: p, errors } = await open(baseURL, file, st.loc);
        try {
            await roomOn(p);
            const s = await p.evaluate(() => window.CameraAR.state());
            expect(s.fallback).toBeNull();
            expect(s.pinned).toBe(true);
            expect(s.depth.failed).toBeNull();
            expect(s.depth.on).toBe(true);
            expect(s.depth.layers).toBeGreaterThan(8);
            await expect(p.locator('.cam-depth.is-on')).toHaveCount(1);

            // At rest, without the light's additions, the room is the print.
            const diff = await p.evaluate(async () => {
                const d = window.CameraAR._depth(), room = d._render({ x: 0, y: 0 }, { shade: false });
                const img = new Image();
                img.src = window.AROverlay._state.ctx ? document.querySelector('.cam-art').src : '';
                await img.decode();
                const c = document.createElement('canvas'); c.width = 1200; c.height = 800;
                const g = c.getContext('2d'); g.drawImage(img, 0, 0, 1200, 800);
                const a = g.getImageData(0, 0, 1200, 800).data, b = room.getContext('2d').getImageData(0, 0, 1200, 800).data;
                let sum = 0, big = 0;
                for (let i = 0; i < a.length; i += 4) {
                    const e = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
                    sum += e; if (e > 60) big++;
                }
                return { mean: sum / (a.length / 4), big: big / (a.length / 4) };
            });
            test.info().annotations.push({ type: 'rest', description: `${st.key}: mean ${diff.mean.toFixed(2)}, over 60: ${(diff.big * 100).toFixed(3)} %` });
            expect(diff.mean, 'the room at rest is the print').toBeLessThan(2.5);
            expect(diff.big, 'only antialiased edges differ').toBeLessThan(0.004);
            // Held still, the room is seen from its rest view (from above and
            // the left): its parts sit apart from where the print has them.
            const moved = await p.evaluate(() => {
                const d = window.CameraAR._depth(), rest = window.CameraAR.state().depth.rest;
                const a = d._render({ x: 0, y: 0 }).getContext('2d').getImageData(0, 0, 1200, 800).data;
                const b = d._render(rest).getContext('2d').getImageData(0, 0, 1200, 800).data;
                let n = 0;
                for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
                return n / (a.length / 4);
            });
            test.info().annotations.push({ type: 'rest view', description: `${st.key}: ${(moved * 100).toFixed(1)} % of the card differs from straight on` });
            expect(moved, 'held still, the room shows its depth').toBeGreaterThan(0.1);

            // Each part's box holds the part (a part drawn on round its box: the box inside it).
            const boxes = await p.evaluate(async () => {
                const L = window.ARDepth._logic, scene = window.AROverlay._state.ctx && window.AR_SCENES['week0-ministry-01'][window.AROverlay._state.ctx.locationIndex];
                const art = L.parseArt(await (await fetch(scene.targetImg)).text());
                const pl = L.plan(art, scene.depth), out = [];
                for (const l of pl.layers.filter((x) => x.kind === 'part')) {
                    const img = new Image();
                    img.src = URL.createObjectURL(new Blob([L.layerSvg(art, l, 1)], { type: 'image/svg+xml' }));
                    await img.decode();
                    const c = document.createElement('canvas'); c.width = 1200; c.height = 800;
                    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 1200, 800);
                    const px = g.getImageData(0, 0, 1200, 800).data;
                    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
                    for (let y = 0; y < 800; y++) for (let x = 0; x < 1200; x++) if (px[(y * 1200 + x) * 4 + 3] > 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
                    out.push({ id: l.id, pad: !!l.pad, extend: !!l.extend, box: l.box, got: { x0, y0, x1, y1 } });
                }
                return out;
            });
            for (const b of boxes) {
                const { box, got } = b;
                if (b.pad) {
                    expect(box.x >= got.x0 && box.y >= got.y0 && box.x + box.w <= got.x1 + 1 && box.y + box.h <= got.y1 + 1, b.id + ': its box inside it').toBe(true);
                    continue;
                }
                // One unit for an antialiased edge; two below a part that goes
                // on below its box (it is cut at that edge).
                const slack = b.extend ? 2 : 1;
                expect(got.x0 >= box.x - 1 && got.y0 >= box.y - 1 && got.x1 <= box.x + box.w + 1 && got.y1 <= box.y + box.h + slack,
                    `${b.id}: drawn ${JSON.stringify(got)} inside its box ${JSON.stringify(box)}`).toBe(true);
            }

            // For review: the room at rest and turned, on the phone's stage.
            const stage = p.locator('.cam-stage');
            await test.info().attach(`${st.key}-rest.png`, { body: await stage.screenshot(), contentType: 'image/png' });
            await p.evaluate(() => { window.CameraAR._depth()._eye = { x: -480, y: -160 }; });
            await drawn(p);
            await test.info().attach(`${st.key}-turned.png`, { body: await stage.screenshot(), contentType: 'image/png' });
            expect(errors).toEqual([]);
        } finally { await browser.close(); }
    });

    test(`${st.key}: as the view turns, each clue moves with the part it marks`, async ({ page, baseURL }) => {
        test.setTimeout(120000);
        const file = await cardFile(page, baseURL, st.key);
        const { browser, page: p } = await open(baseURL, file, st.loc);
        try {
            await roomOn(p);
            await p.waitForFunction(() => window.AROverlay._state.settled === true, null, { timeout: 15000 });
            const where = () => p.evaluate(() => window.AROverlay._state.faults.map((f) => {
                const b = f.dom.hotspot.getBoundingClientRect();
                return { id: f.id, x: b.left + b.width / 2, y: b.top + b.height / 2, shown: b.width > 0 };
            }));
            await p.evaluate(() => { window.CameraAR._depth()._eye = { x: 0, y: 0 }; });
            await drawn(p);
            const before = await where();
            const eye = { x: -420, y: 150 };
            await p.evaluate((e) => { window.CameraAR._depth()._eye = e; }, eye);
            await drawn(p);
            const after = await where();
            const expected = await p.evaluate((e) => {
                const L = window.ARDepth._logic, S = window.AROverlay._state;
                const scene = window.AR_SCENES['week0-ministry-01'][S.ctx.locationIndex];
                const card = document.querySelector('.cam-depth').getBoundingClientRect();
                const k = card.width / 1200;                               // screen px per scene unit
                return fetch(scene.targetImg).then((r) => r.text()).then((t) => {
                    const pl = L.plan(L.parseArt(t), scene.depth);
                    const out = {};
                    S.faults.forEach((f) => { const s = L.clueFactor(pl.layers, scene.depth, f); out[f.id] = { dx: s * e.x * k, dy: s * e.y * k, s }; });
                    return out;
                });
            }, eye);
            let moved = 0;
            for (const b of before) {
                const a = after.find((x) => x.id === b.id), want = expected[b.id];
                if (!b.shown) continue;
                expect(Math.abs((a.x - b.x) - want.dx), `${b.id}: moved ${a.x - b.x} px across, its part ${want.dx}`).toBeLessThan(1.5);
                expect(Math.abs((a.y - b.y) - want.dy), `${b.id}: moved ${a.y - b.y} px down, its part ${want.dy}`).toBeLessThan(1.5);
                if (Math.abs(want.dx) > 3) moved++;
            }
            expect(moved, 'the clues do move').toBeGreaterThan(1);
            // The lively effects (each piece: a count's item, or a whole effect)
            // stand in groups of their own, moved with their clue's surface.
            const lv = await p.evaluate(() => Array.from(document.querySelectorAll('.arov-lv-over g[data-plx="1"]')).map((g) => g.getAttribute('transform')));
            expect(lv.length).toBeGreaterThan(0);
            for (const t of lv) expect(t).toMatch(/^translate\(-?\d/);
            // Back at rest everything is back where it was.
            await p.evaluate(() => { window.CameraAR._depth()._eye = { x: 0, y: 0 }; });
            await drawn(p);
            const back = await where();
            for (const b of before) {
                const c = back.find((x) => x.id === b.id);
                if (b.shown) expect(Math.hypot(c.x - b.x, c.y - b.y), b.id + ' back in place').toBeLessThan(0.6);
            }
        } finally { await browser.close(); }
    });
}

test('a tilt of the phone turns the view as through a window, drifts back when held, and an open clue turns it to the front', async ({ page, baseURL }) => {
    test.setTimeout(180000);
    const file = await cardFile(page, baseURL, STATIONS[0].key);
    const { browser, page: p } = await open(baseURL, file, 0, '', { ownReadings: true });
    try {
        await roomOn(p);
        await p.waitForFunction(() => window.AROverlay._state.settled === true, null, { timeout: 15000 });
        test.info().annotations.push({ type: 'readings', description: 'the browser\'s own orientation readings kept out: ' + await p.evaluate(() => window.__trusted) });
        // An upright phone (beta 90, pointed at a screen) whose right edge
        // goes away: gamma rises `deg` degrees, in readings 0.75 degrees
        // apart sent together (a test browser may draw only a few frames a
        // second; spread over its timers, the tilt would take seconds and the
        // drift back to the front would eat into it).
        await p.evaluate(() => { window.__g = 0; });
        const tilt = (deg) => p.evaluate((deg) => {
            for (let left = Math.round(deg / 0.75); left > 0; left--) {
                window.__g += 0.75;
                window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g }));
            }
        }, deg);
        // Held still: the same reading, again and again.
        const keepAlive = () => p.evaluate(() => {
            window.__still = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g })), 50);
        });
        // A test browser draws few frames a second: wait for each turn, never a
        // fixed time; a wait that runs out says where the view stood.
        const until = async (fn, ms, what) => {
            try { await p.waitForFunction(fn, null, { timeout: ms }); } catch (e) {
                const s = await p.evaluate(() => ({ depth: window.CameraAR.state().depth, session: window.CameraAR.state().session, gamma: window.__g, own: window.__trusted }));
                throw new Error(what + ' (the view: ' + JSON.stringify(s) + ')');
            }
        };
        // Held still, the room is seen from its rest view (from above and the
        // left), not straight on.
        const rest = await p.evaluate(() => window.CameraAR.state().depth.rest);
        expect(rest.x, 'the rest view is from the left').toBeLessThan(-100);
        expect(rest.y, 'and from above').toBeLessThan(-100);
        await until(() => { const d = window.CameraAR.state().depth; return Math.abs(d.eye.x - d.rest.x) < 2 && Math.abs(d.eye.y - d.rest.y) < 2; }, 20000,
            'held still, the view is its rest view');
        // The tilt (16 degrees) turns the view further left. (It reaches the
        // view's largest turn, then drifts back: the check is the direction,
        // which holds for seconds whatever the frame rate.)
        await tilt(16);
        await keepAlive();
        await until(() => { const d = window.CameraAR.state().depth; return d.source === 'gyro' && d.eye.x < d.rest.x - 100; }, 20000,
            'the eye goes left: the room is seen from further left');
        const turned = await p.evaluate(() => window.CameraAR.state().depth);
        expect(Math.abs(turned.eye.y - turned.rest.y), 'a turn about one axis only').toBeLessThan(5);
        // Held still, the view drifts back to its rest view (over seconds, not at once).
        const t0 = Date.now();
        await until(() => { const d = window.CameraAR.state().depth; return Math.abs(d.eye.x - d.rest.x) < 60; }, 30000, 'a held tilt drifts back to the rest view');
        expect(Date.now() - t0, 'a drift, not a snap').toBeGreaterThan(1000);
        // A tilt, then a clue opens: the view turns most of the way to the front.
        await p.evaluate(() => clearInterval(window.__still));
        await tilt(16);
        await keepAlive();
        await until(() => { const d = window.CameraAR.state().depth; return d.eye.x < d.rest.x - 100; }, 20000, 'a second tilt turns it again');
        const id = await p.evaluate(() => window.AROverlay._state.faults[0].id);
        await p.evaluate((i) => window.AROverlay.cameraPin(i), id);
        await until(() => { const d = window.CameraAR.state().depth; return d.eye.x < 0 && Math.abs(d.eye.x) < Math.abs(d.rest.x) * 0.6; }, 20000,
            'an open clue turns the view most of the way to the front');
        await p.evaluate(() => clearInterval(window.__still));
    } finally { await browser.close(); }
});

// The card leaves the camera (a blank picture of the same size), and comes back.
const blank = () => {
    const v = document.querySelector('.cam-video');
    window.__realStream = v.srcObject;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); const paint = () => { g.fillStyle = '#556'; g.fillRect(0, 0, c.width, c.height); };
    paint(); window.__blank = setInterval(paint, 100);
    v.srcObject = c.captureStream(15);
};
const unblank = () => { clearInterval(window.__blank); document.querySelector('.cam-video').srcObject = window.__realStream; };

test('a short loss of the card keeps the room; a lasting one keeps the card and its room, still turning with the tilt (the hold); ?hold=off lets it go; ?depth=off draws none; as shipped the room is drawn, ?room=live cuts it from the camera', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180000);
    const file = await cardFile(page, baseURL, STATIONS[1].key);
    const { browser, page: p } = await open(baseURL, file, 1, '&room=live&camdebug=1', { ownReadings: true });
    try {
        await roomOn(p);
        expect((await p.evaluate(() => window.CameraAR.state())).picture).toBe('live');
        // A phone test's ?room=live: while the camera sees the card, the room is cut from its picture
        await p.waitForFunction(() => { const c = window.CameraAR.state().depth.cam; return c && c.mix === 1 && c.builds > 0 && !c.off; }, null, { timeout: 20000 });
        // The phone test's readout (?camdebug=1) says so, with the cut's cost.
        await expect(p.locator('.cam-debug')).toContainText(/picture camera · cut [\d.]+ms · cuts \d+/, { timeout: 5000 });
        // The visit's time counts it (ar_camera_time's room_s and picture_s).
        await p.waitForFunction(() => { const t = window.CameraAR.state().times; return t.picture >= 0.5 && t.room >= t.picture; }, null, { timeout: 15000 });
        await testInfo.attach('live: the room cut from the camera\'s picture of the card', { body: await p.screenshot(), contentType: 'image/png' });
        await p.evaluate(blank);
        await p.waitForFunction(() => window.CameraAR.state().session === 'lost', null, { timeout: 15000 });
        // Just lost: the room, the pin and the clues stay.
        const just = await p.evaluate(() => ({ s: window.CameraAR.state(), vis: window.AROverlay._state.root.style.visibility }));
        expect(just.s.depth.on).toBe(true);
        expect(just.s.pinned).toBe(true);
        expect(just.vis).toBe('');
        // Lost for good: the card is held, with its room and its clues.
        await p.waitForFunction(() => window.CameraAR.state().held === true, null, { timeout: 5000 });
        const held = await p.evaluate(() => ({ s: window.CameraAR.state(), vis: window.AROverlay._state.root.style.visibility }));
        expect(held.s.hold).toBe(true);
        expect(held.s.depth.on, 'the room stays').toBe(true);
        expect(held.s.pinned, 'in its place').toBe(true);
        expect(held.vis, 'the clues stay').toBe('');
        // Held, the camera sees no card: the drawn room fades back.
        await p.waitForFunction(() => window.CameraAR.state().depth.cam.mix === 0, null, { timeout: 5000 });
        await expect(p.locator('.cam-debug')).toContainText('picture drawn (held)', { timeout: 5000 });
        // Held: the room's time goes on, its picture time does not.
        const t0 = await p.evaluate(() => window.CameraAR.state().times);
        await p.waitForFunction((r0) => window.CameraAR.state().times.room >= r0 + 0.5, t0.room, { timeout: 15000 });
        expect((await p.evaluate(() => window.CameraAR.state().times)).picture, 'held: no picture time').toBeLessThanOrEqual(t0.picture + 0.11);
        await testInfo.attach('held, the camera looking away', { body: await p.screenshot(), contentType: 'image/png' });
        // The phone's own tilt still turns the room, with no card in the camera.
        await p.evaluate(() => {
            window.__g = 0;
            for (let left = Math.round(16 / 0.75); left > 0; left--) {
                window.__g += 0.75;
                window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g }));
            }
            window.__still = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g })), 50);
        });
        await p.waitForFunction(() => { const d = window.CameraAR.state().depth; return d.source === 'gyro' && d.eye.x < d.rest.x - 100; }, null, { timeout: 20000 });
        expect((await p.evaluate(() => window.CameraAR.state())).held, 'still held').toBe(true);
        await p.evaluate(() => clearInterval(window.__still));
        // Found again: live, the room on.
        await p.evaluate(unblank);
        await p.waitForFunction(() => { const s = window.CameraAR.state(); return s.session === 'locked' && !s.held && s.depth.on; }, null, { timeout: 20000 });
    } finally { await browser.close(); }

    // ?hold=off: a lasting loss goes back to the search, the room gone.
    const let_go = await open(baseURL, file, 1, '&hold=off');
    try {
        await roomOn(let_go.page);
        expect((await let_go.page.evaluate(() => window.CameraAR.state())).hold).toBe(false);
        await let_go.page.evaluate(blank);
        await let_go.page.waitForFunction(() => window.CameraAR.state().session === 'lost', null, { timeout: 15000 });
        await let_go.page.waitForFunction(() => { const s = window.CameraAR.state(); return !s.pinned && !s.depth.on; }, null, { timeout: 5000 });
        expect(await let_go.page.evaluate(() => window.AROverlay._state.root.style.visibility)).toBe('hidden');
        await let_go.page.evaluate(unblank);
        await let_go.page.waitForFunction(() => { const s = window.CameraAR.state(); return s.session === 'locked' && s.depth.on; }, null, { timeout: 20000 });
    } finally { await let_go.browser.close(); }

    // ?depth=off: the flat card, as before the room.
    const off = await open(baseURL, file, 1, '&depth=off');
    try {
        await off.page.waitForFunction(() => window.CameraAR.state().pinned === true, null, { timeout: 15000 });
        expect((await off.page.evaluate(() => window.CameraAR.state())).depth).toBeNull();
        await expect(off.page.locator('.cam-depth')).toHaveCount(0);
    } finally { await off.browser.close(); }

    // As shipped (and the demo's own): the room drawn from the card's art,
    // also while the camera sees the card.
    const drawn = await open(baseURL, file, 1, '&camdebug=1');
    try {
        await roomOn(drawn.page);
        await drawn.page.waitForFunction(() => { const s = window.CameraAR.state(); return s.session === 'locked' && s.times && s.times.live >= 3; }, null, { timeout: 30000 });
        const s = await drawn.page.evaluate(() => window.CameraAR.state());
        expect(s.picture).toBe('drawn');
        expect(s.depth.on).toBe(true);
        expect(s.depth.cam.builds, 'never cut from the camera').toBe(0);
        expect(s.depth.cam.mix).toBe(0);
        expect(s.times.picture, 'no picture time').toBe(0);
        await expect(drawn.page.locator('.cam-debug')).toContainText('picture drawn (as shipped)', { timeout: 5000 });
    } finally { await drawn.browser.close(); }
});
