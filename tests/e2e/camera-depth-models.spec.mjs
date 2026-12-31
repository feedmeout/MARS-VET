/**
 * The stations' 3D models in the camera view's 3D room (js/ar-models.js), in
 * a real browser, with Chromium's fake camera showing a Week 0 station card.
 *
 * For each of the two Week 0 stations, as shipped (the switch on):
 *   1. the models wait for the student: "See in 3D" shows on the stage
 *      (on every phone, not only an iPhone), and until it is tapped the room
 *      has read the manifest but loads neither the models nor three.js;
 *   2. after the tap every model the manifest gives the station loads, and
 *      the room draws them;
 *   3. at rest (straight in front of the card, the light's additions left
 *      out) the room is still the printed card, models and all;
 *   4. turned, the models show what the flat parts cannot (their sides): the
 *      room differs from the same room without them where they stand;
 * and with ?models=off the room loads neither the models nor three.js, even
 * after the tap (a browser that asks for motion access still shows the
 * button for that).
 * Screenshots of the stage before the tap and of the room turned with the
 * models are attached for review.
 *
 * Each test launches its own Chromium: the fake camera is a launch switch.
 */
import { test, expect, installFakeFirebase } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderStationCardY4m, fakeCameraArgs } from './fixtures/fake-camera.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const APP = resolve(here, '..', '..', 'ar-app');
const MANIFEST = JSON.parse(readFileSync(resolve(APP, 'assets', 'mind', 'manifest.json'), 'utf8'));
const MODELS = JSON.parse(readFileSync(resolve(APP, 'assets', 'models', 'stations', 'models.json'), 'utf8'));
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

async function open(baseURL, file, loc, extra = '', noAsk = false, iphone = false) {
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const context = await browser.newContext({ viewport: PHONE });
    // The backend is the in-page fake, with nobody signed in, as on a student's phone.
    await installFakeFirebase(context, { user: null });
    await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; window.MARSVET_DEPTH_TEST_FAST = true; });
    // An iPhone: motion access is asked for, and Safari does not know the
    // sensors' permission by its name.
    if (iphone) {
        await context.addInitScript(() => {
            DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
            navigator.permissions.query = () => Promise.reject(new TypeError('not a permission name'));
        });
    }
    // A browser that never asks for motion access (as Chrome did before it
    // learnt to). The test sends the phone's orientation itself: the
    // browser's own readings (a test machine's sensor stand-in, if it has
    // one) are kept from the page. Each tilt hint is counted as it comes,
    // since it stays a few seconds only.
    if (noAsk) {
        await context.addInitScript(() => {
            delete DeviceOrientationEvent.requestPermission;
            if (window.DeviceMotionEvent) delete DeviceMotionEvent.requestPermission;
            window.addEventListener('deviceorientation', (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
            window.__hints = 0;
            new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
                if (n.classList && n.classList.contains('cam-3d-hint')) window.__hints++;
            }))).observe(document, { childList: true, subtree: true });
        });
    }
    const page = await context.newPage();
    const errors = [], asked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto((baseURL || '') + station(loc, extra));
    await page.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 30000 });
    await page.waitForFunction(() => { const s = window.CameraAR.state(); return !!(s && s.depth && (s.depth.on || s.depth.failed)); }, null, { timeout: 30000 });
    return { browser, page, errors, asked };
}

// The room drawn for the eye (the art's units) against the printed card, or
// against the same room without the models: the mean difference and the
// share of pixels off by more than 60 (of 255).
function compare(page, eye, against) {
    return page.evaluate(async ({ eye, against }) => {
        const d = window.CameraAR._depth();
        const room = d._render(eye, { shade: false });
        let ref;
        if (against === 'print') {
            const img = new Image();
            img.src = document.querySelector('.cam-art').src;
            await img.decode();
            ref = document.createElement('canvas'); ref.width = 1200; ref.height = 800;
            ref.getContext('2d').drawImage(img, 0, 0, 1200, 800);
        } else {
            ref = d._render(eye, { shade: false, models: false });
        }
        const a = ref.getContext('2d').getImageData(0, 0, 1200, 800).data, b = room.getContext('2d').getImageData(0, 0, 1200, 800).data;
        let sum = 0, big = 0;
        for (let i = 0; i < a.length; i += 4) {
            const e = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
            sum += e; if (e > 60) big++;
        }
        return { mean: sum / (a.length / 4), big: big / (a.length / 4) };
    }, { eye, against });
}

/**
 * Two screen frames: the view draws the room each frame (camera-mode.js), and
 * an eye set by the test is drawn on the next one, with no easing.
 */
const drawn = (p) => p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

for (const st of STATIONS) {
    test(`${st.key}: the models wait for "See in 3D"; after it every model loads, the room at rest is still the print, and turned the models show their sides`, async ({ page, baseURL }) => {
        test.setTimeout(150000);
        const file = await cardFile(page, baseURL, st.key);
        const { browser, page: p, errors, asked } = await open(baseURL, file, st.loc);
        try {
            await p.waitForFunction(() => window.CameraAR.state().depth.button === true, null, { timeout: 30000 });
            // A fixed wait on purpose: time for a model to load, were one
            // going to before the tap. None must.
            await p.waitForTimeout(1500);
            const before = await p.evaluate(() => window.CameraAR.state().depth.models);
            expect(before.want).toBe(true);
            expect(before.tapped).toBe(false);
            expect(before.on).toBe(false);
            expect(before.parts).toBe(Object.keys(MODELS.stations[st.key]).length);
            expect(asked).toContain('/assets/models/stations/models.json');
            expect(asked.filter((u) => u.endsWith('.glb') || u.startsWith('/vendor/three/') || u.endsWith('/js/ar-models.js')), 'nothing heavy before the tap').toEqual([]);
            const btn = p.locator('.cam-3d-btn');
            await expect(btn).toHaveText('See in 3D');
            // Beside the picture at every size, never on a sign or a clue of it.
            for (const [width, height] of [[360, 740], [390, 800], [740, 360], [768, 1024], [1024, 768], [PHONE.width, PHONE.height]]) {
                await p.setViewportSize({ width, height });
                await expect.poll(() => p.evaluate(() => {
                    const b = document.querySelector('.cam-3d-btn').getBoundingClientRect(), s = document.querySelector('.cam-stage').getBoundingClientRect();
                    return b.width > 40 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight
                        && (b.top >= s.bottom || b.left >= s.right);
                }), { message: `clear of the picture at ${width} x ${height}` }).toBe(true);
            }
            // With a cue on Decide (the next decision is another station's) the
            // four buttons stay readable: Decide has a row of its own.
            await p.setViewportSize({ width: 360, height: 740 });
            const cued = await p.evaluate(() => {
                const b = document.getElementById('decide-btn'), cue = document.getElementById('decide-cue');
                const was = [b.className, cue.textContent];
                b.classList.add('has-cue');
                cue.textContent = 'Station 2 · The Customer’s View — The next decision opens at that station.';
                const out = { button: b.getBoundingClientRect().width, bar: document.querySelector('.bottom-controls').getBoundingClientRect().height };
                [b.className, cue.textContent] = was;
                return out;
            });
            expect(cued.button).toBeGreaterThan(300);
            expect(cued.bar).toBeLessThan(140);
            await p.setViewportSize(PHONE);
            await expect(p.locator('.cam-3d-hint'), 'the hint waits for the tap').toHaveCount(0);
            await test.info().attach(`${st.key}-before-the-tap.png`, { body: await p.locator('.cam-stage').screenshot(), contentType: 'image/png' });
            await btn.click();
            await expect(btn).toHaveCount(0);
            await p.waitForFunction(() => { const m = window.CameraAR.state().depth.models; return !!(m && (m.on || m.failed || m.off)); }, null, { timeout: 60000 });
            const m = await p.evaluate(() => window.CameraAR.state().depth.models);
            expect(m.failed).toBeNull();
            expect(m.off).toBe(false);
            expect(m.on).toBe(true);
            expect(m.parts).toBe(Object.keys(MODELS.stations[st.key]).length);
            expect(asked.some((u) => u.endsWith('/js/ar-models.js'))).toBe(true);
            expect(asked.some((u) => u.startsWith('/vendor/three/0.160.1/'))).toBe(true);
            expect(asked.filter((u) => u.startsWith('/assets/models/stations/') && u.endsWith('.glb')).length).toBeGreaterThan(0);

            const rest = await compare(p, { x: 0, y: 0 }, 'print');
            test.info().annotations.push({ type: 'rest', description: `${st.key}: mean ${rest.mean.toFixed(2)}, over 60: ${(rest.big * 100).toFixed(3)} %` });
            expect(rest.mean, 'the room at rest is the print').toBeLessThan(2.5);
            expect(rest.big, 'only the models\' edges differ').toBeLessThan(0.006);

            const turned = await compare(p, { x: -480, y: -160 }, 'flat');
            test.info().annotations.push({ type: 'turned', description: `${st.key}: ${(turned.big * 100).toFixed(2)} % of the card differs from the flat parts` });
            expect(turned.big, 'turned, the models show their sides').toBeGreaterThan(0.003);

            const stage = p.locator('.cam-stage');
            await p.evaluate(() => { window.CameraAR._depth()._eye = { x: -480, y: -160 }; });
            await drawn(p);
            await test.info().attach(`${st.key}-models-turned.png`, { body: await stage.screenshot(), contentType: 'image/png' });
            expect(errors).toEqual([]);
        } finally { await browser.close(); }
    });
}

// The hint to tilt the phone waits for the tap, the models and the phone's
// motion sensors (without them a tilt turns nothing), and shows once.
test('a browser that never asks for motion access still waits for the tap, and the tilt hint follows it once the sensors report', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    const st = STATIONS[1];
    const file = await cardFile(page, baseURL, st.key);
    const { browser, page: p, errors, asked } = await open(baseURL, file, st.loc, '', true);
    try {
        expect(await p.evaluate(() => typeof DeviceOrientationEvent.requestPermission)).toBe('undefined');
        await p.waitForFunction(() => window.CameraAR.state().depth.button === true, null, { timeout: 30000 });
        // A fixed wait on purpose: time for a model or the hint to come,
        // were either going to before the tap. Neither must.
        await p.waitForTimeout(2500);
        const s = await p.evaluate(() => window.CameraAR.state().depth);
        expect(s.motion, 'the tilt listens without asking').toBe(true);
        expect(s.models.on).toBe(false);
        expect(asked.filter((u) => u.endsWith('.glb') || u.startsWith('/vendor/three/')), 'nothing heavy before the tap').toEqual([]);
        expect(await p.evaluate(() => window.__hints), 'the hint waits for the button').toBe(0);
        expect(await p.evaluate(() => window.ARDepth.tapped()), 'not tapped yet').toBe(false);
        expect((await p.evaluate(() => window.CameraAR.state().times)).models, 'no model time before the tap').toBe(0);
        await p.locator('.cam-3d-btn').click();
        await expect(p.locator('.cam-3d-btn')).toHaveCount(0);
        expect(await p.evaluate(() => window.ARDepth.tapped()), 'the tap, for ar_camera_time').toBe(true);
        await p.waitForFunction(() => window.CameraAR.state().depth.models.on === true, null, { timeout: 60000 });
        // No reading from the sensors (a desktop browser): no hint, and the view holds its rest.
        // A fixed wait on purpose: the models' time must run past a second,
        // and a hint have the time to show, were one going to.
        await p.waitForTimeout(2500);
        expect(await p.evaluate(() => window.__hints), 'no hint without the sensors').toBe(0);
        expect(await p.evaluate(() => window.CameraAR.state().depth.source)).toBe('none');
        const before = await p.evaluate(() => window.CameraAR.state().times);
        expect(before.models, 'the models\' time counts').toBeGreaterThan(1);
        expect(before.tilt, 'no sensors, no tilt time').toBe(0);
        // The sensors report: the hint, once.
        await p.evaluate(() => { window.__tick = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: 0 })), 50); });
        await p.waitForFunction(() => window.__hints === 1, null, { timeout: 10000 });
        expect(await p.evaluate(() => window.CameraAR.state().depth.source)).toBe('gyro');
        // A fixed wait on purpose: time for a second hint, which must not
        // come, and for the tilt time to run past half a second.
        await p.waitForTimeout(1500);
        expect(await p.evaluate(() => window.__hints), 'once').toBe(1);
        expect((await p.evaluate(() => window.CameraAR.state().times)).tilt, 'the sensors turn the room: tilt time').toBeGreaterThan(0.5);
        await p.evaluate(() => clearInterval(window.__tick));
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});

for (const phone of ['Chrome', 'an iPhone']) {
    test(`with ?models=off the room loads neither the models nor three.js, even after the tap (${phone})`, async ({ page, baseURL }) => {
        test.setTimeout(120000);
        const st = STATIONS[1];
        const file = await cardFile(page, baseURL, st.key);
        const { browser, page: p, errors, asked } = await open(baseURL, file, st.loc, '&models=off', false, phone === 'an iPhone');
        try {
            // A fixed wait on purpose: time for the models or three.js to load,
            // were they going to. Neither must.
            await p.waitForTimeout(3000);
            const s = await p.evaluate(() => window.CameraAR.state().depth);
            expect(s.models.want).toBe(false);
            expect(s.models.on).toBe(false);
            // An iPhone still has the button, for motion access alone. Chrome
            // with its sensors allowed has nothing to ask, and listens at once.
            expect(s.button).toBe(phone === 'an iPhone');
            expect(s.motion).toBe(phone === 'Chrome');
            // After a tap too (a fixed wait on purpose: nothing must load).
            if (s.button) { await p.locator('.cam-3d-btn').click(); await p.waitForTimeout(1500); }
            expect((await p.evaluate(() => window.CameraAR.state().depth.models)).tapped, 'no models to tap for').toBe(false);
            expect(asked.filter((u) => u.startsWith('/assets/models/') || u.startsWith('/vendor/three/') || u.endsWith('/js/ar-models.js'))).toEqual([]);
            expect(errors).toEqual([]);
        } finally { await browser.close(); }
    });
}
