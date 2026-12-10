/**
 * The stations' 3D models in the camera view's 3D room (js/ar-models.js), in
 * a real browser, with Chromium's fake camera showing a Week 0 station card.
 *
 * For each of the two Week 0 stations, with ?models=on:
 *   1. every model the manifest gives the station loads, and the room draws
 *      them;
 *   2. at rest (straight in front of the card, the light's additions left
 *      out) the room is still the printed card, models and all;
 *   3. turned, the models show what the flat parts cannot (their sides): the
 *      room differs from the same room without them where they stand;
 * and without ?models=on (the switch off, as shipped), the room loads neither
 * the models nor three.js.
 * Screenshots of the room turned, with and without the models, are attached
 * for review.
 *
 * Each test launches its own Chromium: the fake camera is a launch switch.
 */
import { test, expect } from '../fixtures.mjs';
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

async function open(baseURL, file, loc, extra = '') {
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const context = await browser.newContext({ viewport: PHONE });
    await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; window.MARSVET_DEPTH_TEST_FAST = true; });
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

for (const st of STATIONS) {
    test(`${st.key}: with ?models=on every model loads, the room at rest is still the print, and turned the models show their sides`, async ({ page, baseURL }) => {
        test.setTimeout(150000);
        const file = await cardFile(page, baseURL, st.key);
        const { browser, page: p, errors, asked } = await open(baseURL, file, st.loc, '&models=on');
        try {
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
            await p.waitForTimeout(800);
            await test.info().attach(`${st.key}-models-turned.png`, { body: await stage.screenshot(), contentType: 'image/png' });
            expect(errors).toEqual([]);
        } finally { await browser.close(); }
    });
}

test('as shipped (the switch off), the room loads neither the models nor three.js', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    const st = STATIONS[1];
    const file = await cardFile(page, baseURL, st.key);
    const { browser, page: p, errors, asked } = await open(baseURL, file, st.loc);
    try {
        await p.waitForTimeout(3000);
        const m = await p.evaluate(() => window.CameraAR.state().depth.models);
        expect(m.want).toBe(false);
        expect(m.on).toBe(false);
        expect(asked.filter((u) => u.startsWith('/assets/models/') || u.startsWith('/vendor/three/') || u.endsWith('/js/ar-models.js'))).toEqual([]);
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});
