/**
 * The camera AR demo (camera-demo.html): a permanent demonstration of the
 * camera mode on sample data, for a viva or a visit, with no account.
 *
 * Even with the camera switch OFF (it ships on; the test
 * runs its tab switched off) and no test opt-in, the demo page must still
 * open every station in the camera, because it makes its tab a
 * demonstration tab: the in-browser demo backend (js/demo-mode.js, nothing
 * reaches the study's database) and the camera-demo storage namespace. The
 * ordinary demo must keep the screen view once the visitor goes back to
 * demo.html. A card's QR code opens its station in the demo.
 *
 * Chromium's fake camera plays a rendered station card (fixtures/fake-camera.mjs).
 */
import { test, expect, cameraSwitchOff } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { renderStationCardY4m, fakeCameraArgs } from './fixtures/fake-camera.mjs';

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'own Chromium launches; once is enough');
});

const KEY = 'hvac-refrigeration-01_walk_in_cooler';
const ART = 'images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg';

// switchedOff: the app with the camera switch off (it ships on): the demo must run the camera even then.
async function demoBrowser(page, baseURL, { switchedOff = false } = {}) {
    await page.goto((baseURL || '') + '/offline.html');
    const { file } = await renderStationCardY4m(page, ART);
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const context = await browser.newContext({ viewport: { width: 412, height: 860 } });
    if (switchedOff) await cameraSwitchOff(context);
    // Not on the fake: a demo tab with the real SDK left to load, so that
    // nothing reaching the backend is a finding.
    // Anything bound for the study's backend would show up here.
    const backend = [];
    context.on('request', (r) => {
        if (/firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|firebaseappcheck\.googleapis\.com|firebaseio\.com/.test(r.url())) backend.push(r.url());
    });
    return { browser, context, backend, base: baseURL || '' };
}

test('the camera demo opens a station in the camera, on sample data, with the switch off', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const { browser, context, backend, base } = await demoBrowser(page, baseURL, { switchedOff: true });
    try {
        const p = await context.newPage();
        await p.goto(base + '/camera-demo.html');
        await expect(p.locator('.st')).toHaveCount(30);
        // Every station folds under "All stations".
        await p.locator('#cd-all > summary').click();
        await expect(p.locator('.scn-h h4').first()).toBeVisible();
        expect(await p.evaluate(() => window.CameraARConfig.SWITCH)).toBe(false);

        // The first station of the cooler scenario, as the Recorder.
        const row = p.locator('.st', { has: p.locator(`img[src="${ART}"]`) });
        await row.locator('.roles a', { hasText: 'Recorder' }).click();
        await p.waitForURL(/scene-viewer\.html\?scenario=hvac-refrigeration-01&location=0&role=recorder/);
        await p.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 25000 });
        const st = await p.evaluate(() => ({
            cam: window.CameraAR.state(),
            demo: !!document.getElementById('marsvet-demo-ribbon'),
            prefix: window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix,
            onCard: window.AROverlay.cameraActive(),
        }));
        expect(st.cam.fallback).toBeNull();
        expect(st.cam.locked).toBe(true);
        expect(st.demo, 'the demo ribbon: the in-browser backend is in charge').toBe(true);
        expect(st.prefix, 'its own storage namespace').toBe('demo-cam:');
        expect(st.onCard).toBe(true);
        expect(backend, 'nothing went to the study\'s backend').toEqual([]);

        // Back on the ordinary demo page, the tab leaves the camera demo.
        await p.goto(base + '/demo.html');
        expect(await p.evaluate(() => sessionStorage.getItem('marsvet-camera-demo'))).toBeNull();
        await p.goto(base + '/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=recorder');
        await p.waitForFunction(() => window.AROverlay && window.AROverlay._state.active, null, { timeout: 15000 });
        // A fixed wait on purpose: the time the camera would take to come
        // up, were it going to. It must not.
        await p.waitForTimeout(1500);
        expect(await p.evaluate(() => ({ cam: window.AROverlay.cameraActive(), state: window.CameraAR.state() })))
            .toEqual({ cam: false, state: null });
    } finally { await browser.close(); }
});

test('a card\'s QR code opens its station in the demo; the card and the A4 sheets carry it', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const { browser, context, base } = await demoBrowser(page, baseURL);
    try {
        await context.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
        const p = await context.newPage();

        // The full-screen card: the art and a QR for the station page.
        await p.goto(base + '/camera-demo.html?card=' + KEY);
        await expect(p.locator('.card img.art')).toHaveAttribute('src', ART);
        await expect(p.locator('.card canvas')).toHaveCount(1);
        await expect(p.locator('.card')).toContainText('Station 1');

        // Where the QR leads: that station alone, a fresh tab included.
        const fresh = await context.newPage();
        await fresh.goto(base + '/camera-demo.html?station=' + KEY);
        await expect(fresh.locator('.st')).toHaveCount(1);
        await expect(fresh.locator('.st .roles a')).toHaveCount(4);
        await fresh.locator('.st .roles a', { hasText: 'Navigator' }).click();
        await fresh.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 25000 });
        expect((await fresh.evaluate(() => window.CameraAR.state())).locked).toBe(true);

        // The A4 sheets, with QR codes that open the demo.
        await p.goto(base + '/camera-demo.html');
        await p.locator('#cd-all > summary').click();
        const head = p.locator('.scn-h', { has: p.locator('h4') }).first();
        const [popup] = await Promise.all([context.waitForEvent('page'), head.locator('button', { hasText: 'Print cards' }).click()]);
        await popup.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 });
        const n = await popup.locator('.sc-sheet').count();
        expect(n).toBeGreaterThan(0);
        const urls = await p.locator('#print-area .sc-qr').evaluateAll((qs) => qs.map((q) => q.dataset.url));
        expect(urls.length).toBe(n);
        for (const u of urls) expect(u).toMatch(/\/camera-demo\.html\?station=[a-z0-9_-]+$/);
        await expect(popup.locator('.sc-footer').first()).toHaveText('Print on matte paper. Do not laminate.');
    } finally { await browser.close(); }
});

// Lively clues (js/ar-lively.js), the demo's prototype: the condenser unit's
// card comes alive in the demo (its fan turns, the needle stands on 22 bar,
// dust settles, leaves cling, the stamp lands), while a student's camera view
// of the same card, the app as shipped, draws none of it.
const LIVELY_ART = 'images/scenes/hvac-refrigeration-01_condenser_unit_target.svg';
const CONDENSER = '/scene-viewer.html?scenario=hvac-refrigeration-01&location=1&role=critic&condition=AR_SYMMETRIC';
const lockedAndLive = async (p) => {
    await p.waitForFunction(() => { const s = window.CameraAR && window.CameraAR.state(); return !!(s && (s.locked || s.fallback)); }, null, { timeout: 25000 });
    expect((await p.evaluate(() => window.CameraAR.state())).locked).toBe(true);
    await p.waitForFunction(() => window.AROverlay && window.AROverlay._state.settled, null, { timeout: 15000 });
};

test('lively clues: the demo\'s condenser card comes alive on a phone, and for a student too (LIVELY-ALL)', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    const base = baseURL || '';
    await page.goto(base + '/offline.html');
    const { file } = await renderStationCardY4m(page, LIVELY_ART);
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    try {
        const demo = await browser.newContext({ viewport: { width: 412, height: 860 } });
        const p = await demo.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base + '/camera-demo.html');
        // The stations with lively clues are badged: every station.
        await expect(p.locator('.st .lv')).toHaveCount(30);
        await expect(p.locator('.st', { has: p.locator('.lv') }).locator(`img[src="${LIVELY_ART}"]`), 'the condenser unit is one').toHaveCount(1);
        await p.goto(base + CONDENSER);
        await lockedAndLive(p);
        const read = () => p.evaluate(() => {
            const q = (s) => document.querySelector(s);
            const deg = (n) => { const m = /rotate\(([-\d.]+)\)/.exec((n && n.getAttribute('transform')) || ''); return m ? +m[1] : null; };
            return {
                // Each effect, in the 3D room inside the group that moves it with its part.
                kinds: [...document.querySelectorAll('.arov-lv-over > g:not([data-plx]), .arov-lv-over > g[data-plx] > g')].map((g) => g.getAttribute('class')).sort(),
                fan: deg(q('.arov-lv-fan > g > g')), fanOn: +q('.arov-lv-fan').getAttribute('opacity'),
                needle: deg(q('.arov-lv-dial > g > g')),
                stamp: +q('.arov-lv-stamp').getAttribute('opacity'),
                dust: document.querySelectorAll('.arov-lv-dust > g[opacity="0.9"]').length,
                stuck: [...document.querySelectorAll('.arov-lv-debris > g')].filter((g) => +g.getAttribute('opacity') > 0.9).length,
                reticle: window.AROverlay._state.faults.find((f) => f.id === 'dirty_condenser_coils').dom.mark.getAttribute('display'),
            };
        });
        // Once the effects have played in: the stamp landed, the dust
        // settled, the leaves stuck and the needle on its reading.
        await expect.poll(async () => { const r = await read(); return r.stamp > 0.8 && r.dust > 10 && r.stuck > 5 && r.needle > 320 && r.needle < 345; },
            { message: 'the condenser\'s effects played in', timeout: 15000 }).toBe(true);
        const a = await read();
        expect(a.kinds).toEqual(['arov-lv-debris', 'arov-lv-dial', 'arov-lv-dust', 'arov-lv-stamp', 'arov-lv-strain']);
        expect(a.fanOn).toBeGreaterThan(0.9);
        await expect.poll(async () => (await read()).fan, { message: 'the fan turns' }).not.toBe(a.fan);
        expect(a.needle, 'the needle stands on 22 bar, in the red').toBeGreaterThan(320);
        expect(a.needle).toBeLessThan(345);
        expect(a.stamp, 'the stamp has landed').toBeGreaterThan(0.8);
        expect(a.dust, 'dust has settled').toBeGreaterThan(10);
        expect(a.stuck, 'leaves cling to the grille').toBeGreaterThan(5);
        expect(a.reticle, 'the coil\'s reticle gives way to its dust').toBe('none');
        expect(errors).toEqual([]);

        await demo.close();   // free the CPU: a second tracker on a CI runner would not lock in time
        // A student, the app as shipped (the switch on, no demo tab).
        const student = await browser.newContext({ viewport: { width: 412, height: 860 } });
        const s = await student.newPage();
        await s.goto(base + CONDENSER);
        await lockedAndLive(s);
        // A student runs the blocks opened to students: every station's, the condenser's included.
        expect(await s.evaluate(() => window.CameraARConfig.lively())).toBe('students');
        await expect.poll(() => s.evaluate(() => !!window.AROverlay._state.lively), { message: 'the condenser comes alive for a student' }).toBe(true);
        await expect(s.locator('.arov-lv-fan'), 'its fan turns for a student too').toHaveCount(1);
    } finally { await browser.close(); }
});
