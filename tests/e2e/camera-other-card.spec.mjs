/**
 * Another station's card in the camera, in a real browser with Chromium's
 * fake camera (CARD-PICTURES).
 *
 * The camera knows the cards of the scenario's other stations, and in the
 * camera demo every station's (assets/mind/manifest.json). Its tracker
 * starts on the station's own card, then takes the others on, merged with
 * the station's own, while the card is not live in the camera. Here the
 * fake camera shows another station's card from the start:
 *   1. in class, the line names it ("The card in the camera is for Station
 *      2. Your team is at Station 1."), nothing is drawn on it, and the 10-s
 *      rule waits while it is in view, so the station never falls back;
 *   2. in the camera demo, a card of the scenario's other station opens that
 *      station in the page, and the camera locks on it;
 *   3. in the camera demo, another scenario's card opens that station as a
 *      new page, the address's other settings kept, and the camera locks on it.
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
const MANIFEST = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'mind', 'manifest.json'), 'utf8'));
const PHONE = { width: 412, height: 860 };
const CONDENSER = 'hvac-refrigeration-01_condenser_unit';     // Station 2 of the scenario
const OTHER_SCENARIO = 'tourism-04_tourism_04_loc2';

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'own Chromium launches; once is enough');
});

// A browser whose camera shows the card of `key`. demo: the tab is a
// camera-demo tab (camera-demo.html sets it up, as a visitor's phone does),
// whose backend is the demo's own (js/demo-mode.js); in class it is the
// in-page fake, with nobody signed in, as on a student's phone.
async function cameraOn(page, baseURL, key, { demo = false } = {}) {
    const base = baseURL || '';
    await page.goto(base + '/offline.html');
    const { file } = await renderStationCardY4m(page, MANIFEST.targets[key].art);
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const context = await browser.newContext({ viewport: PHONE });
    if (!demo) await installFakeFirebase(context, { user: null });
    if (!demo) await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
    const p = await context.newPage();
    // Errors thrown in the page: a stopped tracker's tensors are freed
    // (camera-mode.js end()), and nothing may reach them after.
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    if (demo) await p.goto(base + '/camera-demo.html');
    return { browser, p, base, errors };
}
const camState = (p) => p.evaluate(() => window.CameraAR && window.CameraAR.state());
const caption = (p) => p.evaluate(() => { const c = document.querySelector('.cam-stage .cam-caption'); return c ? c.textContent : null; });

test('in class, another station\'s card is named, never drawn on, and the station does not fall back while it is in view', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    const { browser, p, base, errors } = await cameraOn(page, baseURL, CONDENSER);
    try {
        await p.goto(base + '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator');
        await p.waitForFunction((k) => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.otherCard === k || s.fallback)); },
            CONDENSER, { timeout: 30000 });
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.otherCard).toBe(CONDENSER);
        expect(st.cards, 'the station\'s own card and the scenario\'s other one').toBe(2);
        expect(st.locked).toBe(false);
        expect(await caption(p)).toBe('The card in the camera is for Station 2. Your team is at Station 1.');
        expect(await p.evaluate(() => window.AROverlay._state.root.style.visibility), 'nothing is drawn on it').toBe('hidden');
        // Past the 10 s since the camera went live: the camera works, the
        // student holds the wrong card, so the station stays in the camera.
        const live = st.liveAt;
        await p.waitForFunction((t0) => performance.now() - t0 > 13000, live, { timeout: 20000 });
        const later = await camState(p);
        expect(later.fallback, 'no fallback while the card is in view').toBeNull();
        expect(later.otherCard).toBe(CONDENSER);
        expect(await p.evaluate(() => location.search)).toBe('?scenario=hvac-refrigeration-01&location=0&role=navigator');
        expect(errors, 'the first tracker, stopped for the merged one, is freed without an error').toEqual([]);
    } finally { await browser.close(); }
});

test('in the camera demo, the card of the scenario\'s other station opens it in the page and the camera locks on it', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    const { browser, p, base, errors } = await cameraOn(page, baseURL, CONDENSER, { demo: true });
    try {
        await p.goto(base + '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=recorder&lang=en&condition=AR_ASYMMETRIC');
        await p.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && ((s.locked && /::1#/.test(s.entryKey)) || s.fallback)); },
            null, { timeout: 45000 });
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.entryKey, 'Station 2 is open').toMatch(/^hvac-refrigeration-01::1#/);
        expect(st.locked, 'on its own card now').toBe(true);
        expect(await p.evaluate(() => window.AROverlay._state.root.style.visibility)).toBe('');
        expect(new URL(p.url()).pathname).toBe('/scene-viewer.html');
        // The trackers of Station 1 were stopped and are freed 3 s after: a
        // fixed wait on purpose, past that, and the card must still be locked.
        await p.waitForTimeout(4000);
        expect((await camState(p)).locked).toBe(true);
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});

test('in the camera demo, another scenario\'s card opens its station as a new page, the other settings kept', async ({ page, baseURL }) => {
    test.setTimeout(150000);
    const { browser, p, base } = await cameraOn(page, baseURL, OTHER_SCENARIO, { demo: true });
    try {
        await p.goto(base + '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=recorder&lang=en&condition=AR_ASYMMETRIC&depth=off');
        await p.waitForURL(/scenario=tourism-04&location=1/, { timeout: 60000 });
        expect(new URL(p.url()).search).toBe('?scenario=tourism-04&location=1&role=recorder&lang=en&condition=AR_ASYMMETRIC&depth=off');
        await p.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); },
            null, { timeout: 45000 });
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.entryKey).toMatch(/^tourism-04::1#/);
        expect(st.locked).toBe(true);
    } finally { await browser.close(); }
});
