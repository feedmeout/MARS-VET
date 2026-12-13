/**
 * Camera AR mode in a real browser, with Chromium's fake camera.
 *
 * The camera "sees" a rendered station card (tests/e2e/fixtures/fake-camera.mjs:
 * the station's target art on white paper on a grey table). With the camera
 * switch turned on for the test tab (MARSVET_CAMERA_AR_TEST on the local
 * server; the live host ignores it), the scene viewer must:
 *   1. lock onto the card within 2 s of the camera going live, and put every
 *      ring on its item on the card, where the 600 px screen view puts it;
 *   2. fall back to the screen view with the notice when the permission is
 *      refused;
 *   3. come back to the camera on "Try camera again";
 * and with the switch off it must never ask for the camera.
 *
 * CAMERA_AR_SWEEP=1 adds a run over every station that reports each one's
 * lock time and flags any above 2 s (it needs one browser per station, so it
 * is not part of the default run).
 *
 * Each test launches its own Chromium: the fake camera is a launch switch.
 */
import { test, expect, cameraSwitchOff, installFakeFirebase } from '../fixtures.mjs';
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderStationCardY4m, renderShakyCardY4m, fakeCameraArgs, CAMERA, BARCODE } from './fixtures/fake-camera.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(readFileSync(resolve(here, '..', '..', 'ar-app', 'assets', 'mind', 'manifest.json'), 'utf8'));
const LOCK_MS = 2000;
const PHONE = { width: 412, height: 860 };
const station = (sid, loc, role) => `/scene-viewer.html?scenario=${sid}&location=${loc}&role=${role}`;

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'own Chromium launches; once is enough');
});

async function cardFor(page, baseURL, key) {
    await page.goto((baseURL || '') + '/offline.html');
    return renderStationCardY4m(page, MANIFEST.targets[key].art);
}

// switchOn: true (the default) also sets the local test opt-in; 'shipped' is
// the app exactly as it ships (the switch on); false is the app with the
// switch off (cameraSwitchOff in tests/fixtures.mjs). The backend is the
// in-page fake with nobody signed in, as on a student's phone, except in a demo
// tab (demo: true), where firebase-config.js puts the demo's own in its place.
async function cameraPage(baseURL, file, { allow = true, switchOn = true, init, demo = false } = {}) {
    // A refused permission needs a browser that can show the prompt: the
    // headless shell answers every camera prompt with NotSupportedError, full
    // Chromium (channel 'chromium', installed with it) refuses it as a student
    // pressing Block does, with NotAllowedError.
    const browser = await chromium.launch({ args: fakeCameraArgs(file, { allow }), ...(allow ? {} : { channel: 'chromium' }) });
    const context = await browser.newContext({ viewport: PHONE });
    if (!demo) await installFakeFirebase(context, { user: null });
    if (switchOn === false) await cameraSwitchOff(context);
    if (switchOn === true) await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    return { browser, context, page, base: baseURL || '' };
}

const waitLock = (page, timeout = 20000) => page.waitForFunction(() => {
    const s = window.CameraAR && window.CameraAR.state();
    return !!(s && (s.locked || s.fallback));
}, null, { timeout });
const camState = (page) => page.evaluate(() => window.CameraAR.state());

test('locks onto the station card within 2 s and puts every ring on its item', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const key = 'hvac-refrigeration-01_walk_in_cooler';
    const { file, art } = await cardFor(page, baseURL, key);

    // The reference: the screen view in a 600 px window (no camera).
    const ref = await chromium.launch();
    let refRings;
    try {
        const refContext = await ref.newContext({ viewport: { width: 600, height: 900 }, reducedMotion: 'reduce' });
        await installFakeFirebase(refContext, { user: null });
        const rp = await refContext.newPage();
        await rp.goto((baseURL || '') + station('hvac-refrigeration-01', 0, 'recorder'));
        await rp.waitForFunction(() => window.AROverlay && window.AROverlay._state.active, null, { timeout: 15000 });
        refRings = await rp.evaluate(() => window.AROverlay._state.faults.map((f) => [f.id, f.ringX, f.ringY]));
    } finally { await ref.close(); }

    const { browser, page: p, base } = await cameraPage(baseURL, file);
    try {
        // The tracking's accuracy, on the flat card: the 3D room (js/ar-depth.js)
        // moves each ring with its part's depth, pinned in camera-depth*.spec.mjs.
        await p.goto(base + station('hvac-refrigeration-01', 0, 'recorder') + '&depth=off');
        await waitLock(p);
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.locked).toBe(true);
        const ms = Math.round(st.lockAt - st.liveAt);
        test.info().annotations.push({ type: 'lock', description: `${key}: ${ms} ms after the camera went live` });
        expect(ms, 'locks within 2 s of the camera going live').toBeLessThanOrEqual(LOCK_MS);

        // The intro plays from the lock beat and settles; the rings are then up.
        await p.waitForFunction(() => window.AROverlay._state.settled === true, null, { timeout: 10000 });
        const got = await p.evaluate(({ cam, art }) => {
            const S = window.AROverlay._state;
            // Where the camera image is drawn: the steady view's frame (the
            // pose's own camera frame, a little bigger than cover), else the video.
            const synced = document.querySelector('.cam-stage').classList.contains('is-synced');
            const pic = document.querySelector(synced ? '.cam-frame' : '.cam-video').getBoundingClientRect();
            const s = pic.width / cam.width;
            const ox = pic.left, oy = pic.top;
            return {
                visible: S.root.style.visibility,
                inStage: S.root.parentNode === document.querySelector('.cam-anchor'),
                cardWidth: art.width * s,
                rings: S.faults.map((f) => {
                    const b = f.dom.hotspot.getBoundingClientRect();
                    // Where the ring's scene point is in the camera image, on screen.
                    const ex = ox + (art.x + f.ringX / 1200 * art.width) * s;
                    const ey = oy + (art.y + f.ringY / 800 * art.height) * s;
                    return { id: f.id, ringX: f.ringX, ringY: f.ringY, dx: b.left + b.width / 2 - ex, dy: b.top + b.height / 2 - ey, size: b.width };
                }),
            };
        }, { cam: CAMERA, art });
        expect(got.visible).toBe('');
        expect(got.inStage).toBe(true);
        expect((await camState(p)).steady, 'the steady view shows the tracker\'s own frames').toBe('synced');
        expect(got.rings.length).toBeGreaterThan(0);
        for (const r of got.rings) {
            expect(Math.hypot(r.dx, r.dy), `${r.id} sits on its item on the card`).toBeLessThan(got.cardWidth * 0.03);
            expect(r.size, `${r.id} keeps its 40 px tap target`).toBeGreaterThanOrEqual(39);
        }
        // ...and the ring layout is the 600 px screen view's.
        expect(got.rings.map((r) => [r.id, Math.round(r.ringX), Math.round(r.ringY)]))
            .toEqual(refRings.map(([id, x, y]) => [id, Math.round(x), Math.round(y)]));
        // Buttons and notices stay on screen: the nudge is not on the card.
        const nudgeOnCard = await p.evaluate(() => {
            const n = document.querySelector('.arov-collab');
            return !!(n && n.closest('.cam-anchor'));
        });
        expect(nudgeOnCard).toBe(false);
    } finally { await browser.close(); }
});

test('a refused camera falls back to the screen view with the notice', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    const { file } = await cardFor(page, baseURL, 'tourism-04_tourism_04_loc1');
    const { browser, page: p, base } = await cameraPage(baseURL, file, { allow: false });
    try {
        await p.goto(base + station('tourism-04', 0, 'navigator'));
        const notice = p.locator('.cam-notice');
        await expect(notice).toBeVisible({ timeout: 15000 });
        await expect(notice).toHaveAttribute('data-reason', 'denied');
        await expect(notice).toContainText('shown on the screen');
        await expect(notice.locator('.cam-retry')).toHaveText('Try camera again');
        await expect(p.locator('.cam-stage')).toHaveCount(0);
        const screen = await p.evaluate(() => {
            const S = window.AROverlay._state;
            return { active: S.active, cam: !!S.cam, inWrapper: S.root.parentNode === document.getElementById('scene-image-wrapper') };
        });
        expect(screen).toEqual({ active: true, cam: false, inWrapper: true });
        await expect(p.locator('#scene-image')).toBeVisible();
    } finally { await browser.close(); }
});

test('"Try camera again" returns to the camera', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    const { file } = await cardFor(page, baseURL, 'tourism-04_tourism_04_loc1');
    // The first request is refused (as a student pressing Block would), the next allowed.
    const { browser, page: p, base } = await cameraPage(baseURL, file, {
        init: () => {
            const md = navigator.mediaDevices, real = md.getUserMedia.bind(md);
            let n = 0;
            md.getUserMedia = (c) => (++n === 1 ? Promise.reject(new DOMException('refused', 'NotAllowedError')) : real(c));
        },
    });
    try {
        await p.goto(base + station('tourism-04', 0, 'navigator'));
        await expect(p.locator('.cam-notice')).toHaveAttribute('data-reason', 'denied', { timeout: 15000 });
        await p.locator('.cam-notice .cam-retry').click();
        await expect(p.locator('.cam-notice')).toHaveCount(0);
        await expect(p.locator('.cam-stage')).toHaveCount(1);
        await waitLock(p);
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.locked).toBe(true);
        expect(await p.evaluate(() => window.AROverlay._state.root.parentNode === document.querySelector('.cam-anchor'))).toBe(true);
    } finally { await browser.close(); }
});

// The student's camera button. In the
// ordinary demo, as shipped, a station opens on the screen with "Camera" in
// the findings panel's header: it opens the station in the camera, on the
// card, and reads "Picture", which goes back to the screen view.
test('the camera button: "Camera" opens the station in the camera, "Picture" goes back to the screen view', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const { file } = await cardFor(page, baseURL, 'tourism-x1_tourism_x1_loc1');
    const { browser, page: p, base } = await cameraPage(baseURL, file, {
        switchOn: 'shipped',
        demo: true,
        init: () => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) { /* no storage */ } },
    });
    try {
        await p.goto(base + station('tourism-x1', 0, 'narrator'));
        await p.waitForFunction(() => window.AROverlay && window.AROverlay._state.active, null, { timeout: 15000 });
        const btn = p.locator('#fd-cam');
        await expect(btn).toBeVisible();
        await expect(btn).toHaveText('Camera');
        await expect(p.locator('.cam-stage')).toHaveCount(0);
        await btn.click();
        await expect(p.locator('.cam-stage')).toHaveCount(1);
        await waitLock(p);
        const st = await camState(p);
        expect(st.fallback).toBeNull();
        expect(st.locked).toBe(true);
        await expect(btn).toHaveText('Picture');
        await btn.click();
        await expect(p.locator('.cam-stage')).toHaveCount(0);
        await expect(btn).toHaveText('Camera');
        expect(await p.evaluate(() => ({ cam: window.CameraAR.state(), choice: sessionStorage.getItem('marsvet-camera-choice'),
            inWrapper: window.AROverlay._state.root.parentNode === document.getElementById('scene-image-wrapper') })))
            .toEqual({ cam: null, choice: 'off', inWrapper: true });
    } finally { await browser.close(); }
});

test('switched off, the AR view never asks for the camera', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    const { file } = await cardFor(page, baseURL, 'hvac-refrigeration-01_walk_in_cooler');
    const { browser, page: p, base } = await cameraPage(baseURL, file, {
        switchOn: false,
        init: () => {
            window.__asked = 0;
            const md = navigator.mediaDevices, real = md.getUserMedia.bind(md);
            md.getUserMedia = (c) => { window.__asked += 1; return real(c); };
        },
    });
    try {
        await p.goto(base + station('hvac-refrigeration-01', 0, 'navigator'));
        await p.waitForFunction(() => window.AROverlay && window.AROverlay._state.active, null, { timeout: 15000 });
        // A fixed wait on purpose: the time a camera would take to be asked
        // for, were it going to be. None must be.
        await p.waitForTimeout(1500);
        expect(await p.evaluate(() => ({ asked: window.__asked, cam: !!window.AROverlay._state.cam, state: window.CameraAR.state() })))
            .toEqual({ asked: 0, cam: false, state: null });
        await expect(p.locator('.cam-stage')).toHaveCount(0);
        await expect(p.locator('.cam-notice')).toHaveCount(0);
        expect(await p.evaluate(() => window.CameraARConfig.SWITCH)).toBe(false);
    } finally { await browser.close(); }
});

// As it ships (the switch on, for the pilots): a student
// in an AR class gets the camera with no test opt-in, and the station opens on
// the card; the overlay records that it opened in the camera.
test('as shipped (the switch on), a student\'s AR view opens the camera with no test opt-in', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    const { file } = await cardFor(page, baseURL, 'hvac-refrigeration-01_walk_in_cooler');
    const { browser, page: p, base } = await cameraPage(baseURL, file, {
        switchOn: 'shipped',
        init: () => {
            window.__views = [];
            const hook = () => {
                if (!window.LA || window.LA.__wrapped) return;
                const real = window.LA.logEvent.bind(window.LA);
                window.LA.logEvent = (t, d) => { if (t === 'ar_overlay_activated') window.__views.push(d && d.view); return real(t, d); };
                window.LA.__wrapped = true;
            };
            setInterval(hook, 50);
        },
    });
    try {
        await p.goto(base + station('hvac-refrigeration-01', 0, 'navigator'));
        await waitLock(p);
        const st = await p.evaluate(() => ({ sw: window.CameraARConfig.SWITCH, opt: window.MARSVET_CAMERA_AR_TEST === true, cam: window.CameraAR.state() }));
        expect(st.sw).toBe(true);
        expect(st.opt, 'no test opt-in').toBe(false);
        expect(st.cam.fallback).toBeNull();
        expect(st.cam.locked).toBe(true);
        expect(st.cam.steady).toBe('synced');
        const views = await p.evaluate(() => window.__views);
        if (views.length) expect(views[0], 'the overlay records that the station opened in the camera').toBe('camera');
    } finally { await browser.close(); }
});

// On a phone the card fills a third of the screen, so a clue's augmentation
// would be a few millimetres across and hard to find, and the guide's bubble
// would cover the card. The first ring sends out a beacon, a tapped clue zooms the view
// onto itself, the view holds the clue on the card's picture while the card
// is out of view, the guide speaks in the findings panel, and a phone held
// sideways puts the camera beside the panel at full height.
test('on a phone: the beacon, the zoom onto a tapped clue, the held view, the guide in the panel, the sideways layout', async ({ page, baseURL }) => {
    // Two pages that each find the card, and the waits below: on a busy
    // runner this test can take two minutes, so its budget is three.
    test.setTimeout(180000);
    const { file } = await cardFor(page, baseURL, 'hvac-refrigeration-06_electrical-room');
    const browser = await chromium.launch({ args: fakeCameraArgs(file) });
    const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
    try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        await installFakeFirebase(context, { user: null });
        await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
        const p = await context.newPage();
        await p.goto((baseURL || '') + station('hvac-refrigeration-06', 1, 'navigator'));
        // The station's role prompt: in the panel's slot, nothing over the
        // camera. It comes 1.2 s after the station opens (dialogue-system.js),
        // as a one-line chip: every line arrives folded and
        // opens only on a tap.
        const openLine = p.locator('#cam-guide-dock .gd-bubble.gd-open');
        await expect(p.locator('#cam-guide-dock .gd-bubble')).toHaveCount(1, { timeout: 15000 });
        await expect(openLine, 'folded on arrival').toHaveCount(0);
        await expect(p.locator('#scene-container .gd-bubble')).toHaveCount(0);
        await waitLock(p);
        expect((await camState(p)).locked).toBe(true);
        await p.waitForFunction(() => window.AROverlay._state.settled, null, { timeout: 15000 });
        await expect(p.locator('.arov-hotspot.is-beacon')).toHaveCount(1);
        // The card found: the line still in its slot (open, or its chip), nothing over the camera.
        await expect(p.locator('#cam-guide-dock .gd-bubble')).toHaveCount(1);
        await expect(p.locator('#scene-container .gd-bubble')).toHaveCount(0);
        const stage = await box(p, '.cam-stage');
        const dock = await box(p, '#cam-guide-dock');
        expect(dock.y).toBeGreaterThanOrEqual(stage.y + stage.h - 1);

        // The live card: before any tap, every clue's reading is on the card,
        // its text at least 10 px on screen.
        const readings = () => p.evaluate(() => [...document.querySelectorAll('.arov-data')].map((d) => ({
            o: +getComputedStyle(d).opacity, h: d.querySelector('.dv').getBoundingClientRect().height, open: d.classList.contains('is-open') })));
        await expect.poll(async () => { const r = await readings(); return r.length > 0 && r.every((x) => x.o > 0.9 && x.h >= 10); },
            { message: 'every reading faded in on the card', timeout: 10000 }).toBe(true);
        const live = await readings();
        expect(live.length).toBeGreaterThan(0);
        for (const r of live) { expect(r.o).toBeGreaterThan(0.9); expect(r.h).toBeGreaterThanOrEqual(10); }

        // A tap on the first ring: the view zooms onto the clue, and its
        // reading opens with the expected value, larger. The student opens
        // the guide's line first (a tap on its chip), so the test sees it
        // fold under the clue's card.
        await p.locator('#cam-guide-dock .gd-bubble').click();
        await expect(openLine).toHaveCount(1);
        await p.locator('.arov-hotspot').first().click({ force: true });
        // The zoom eases one frame at a time (camera-mode.js updateZoom: at
        // most 0.1 s of easing a frame), and a busy CI runner draws this page
        // at 1-3 frames a second: the waits on it allow for that.
        await p.waitForFunction(() => window.CameraAR.state().zoom > 1.5, null, { timeout: 15000 });
        await expect.poll(() => p.evaluate(() => window.AROverlay._state.pinned === window.AROverlay._state.faults[0].id), { timeout: 15000 }).toBe(true);
        await expect.poll(async () => { const z = (await readings()).filter((r) => r.open); return z.length === 1 && z[0].h > 12; },
            { message: 'the clue\'s reading opened, larger', timeout: 15000 }).toBe(true);
        await expect(p.locator('.arov-hotspot.is-beacon')).toHaveCount(0);
        const zoomed = (await readings()).filter((r) => r.open);
        expect(zoomed.length).toBe(1);
        expect(zoomed[0].h).toBeGreaterThan(12);   // larger than the live 10 px floor (Linux fonts render 13.8 where Windows gave 14+)
        await expect(p.locator('.arov-data.is-open .dxv')).toBeVisible();
        await expect(p.locator('.cam-out')).toBeVisible();
        await expect(p.locator('#cam-guide-dock .gd-bubble.gd-open')).toHaveCount(0);   // folded over the clue's card

        // The card leaves the camera (a blank picture of the same size): the clue stays.
        await p.evaluate(() => {
            const v = document.querySelector('.cam-video');
            window.__realStream = v.srcObject;
            const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
            const g = c.getContext('2d'); const paint = () => { g.fillStyle = '#556'; g.fillRect(0, 0, c.width, c.height); };
            paint(); window.__blank = setInterval(paint, 100);
            v.srcObject = c.captureStream(15);
        });
        await p.waitForFunction(() => window.CameraAR.state().held === true, null, { timeout: 15000 });
        expect(await p.evaluate(() => window.AROverlay._state.root.style.visibility)).toBe('');
        await expect(p.locator('.cam-caption')).toHaveText('The card stays on the screen: you can move the phone.');
        expect((await camState(p)).zoom).toBeGreaterThan(1.5);
        await p.evaluate(() => { clearInterval(window.__blank); document.querySelector('.cam-video').srcObject = window.__realStream; });
        await p.waitForFunction(() => window.CameraAR.state().session === 'locked' && !window.CameraAR.state().held, null, { timeout: 15000 });

        // "Whole card" closes the clue and zooms back out (on the busy CI
        // runner the easing back to exactly 1 took more than 5 s).
        await p.locator('.cam-out').click();
        await p.waitForFunction(() => window.CameraAR.state().zoom === 1, null, { timeout: 15000 });
        expect(await p.evaluate(() => window.AROverlay._state.pinned)).toBeNull();
        await context.close();

        // Sideways: the camera beside the findings panel, at full height.
        const side = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
        await installFakeFirebase(side, { user: null });
        await side.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
        const q = await side.newPage();
        await q.goto((baseURL || '') + station('hvac-refrigeration-06', 1, 'navigator'));
        await waitLock(q);
        const st = await box(q, '.cam-stage');
        const band = await box(q, '#inspection-findings');
        expect(st.h).toBeGreaterThan(240);
        expect(band.x).toBeGreaterThanOrEqual(st.x + st.w - 1);
        expect(band.y).toBeLessThan(st.y + 1);
        await side.close();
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
const ringCentres = (p) => p.evaluate(() => [...document.querySelectorAll('.arov-hotspot')].map((h) => {
    const r = h.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];
}));
const farthest = (a, b) => Math.max(...a.map((q, i) => Math.hypot(q[0] - b[i][0], q[1] - b[i][1])));
/** The rings' centres, once they hold still from one look to the next. */
const restingRings = async (p) => {
    let last = null;
    await expect.poll(async () => {
        const now = await ringCentres(p);
        const still = !!last && now.length > 0 && now.length === last.length && farthest(last, now) < 0.25;
        last = now;
        return still;
    }, { message: 'the rings at rest', timeout: 10000 }).toBe(true);
    return last;
};

// The hold: keeping the camera on the
// card the whole time was tiring. Once found, the card stays on the screen
// when the camera looks away, drawn from its own picture, its rings on their
// items, until the camera finds it again. ?hold=off keeps the view as before.
test('the hold: once found, the card stays on the screen when the camera looks away, its rings on their items; found again, live', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(150000);
    const { file } = await cardFor(page, baseURL, 'hvac-refrigeration-06_electrical-room');
    const { browser, page: p, base } = await cameraPage(baseURL, file);
    try {
        await p.goto(base + station('hvac-refrigeration-06', 1, 'navigator'));
        await waitLock(p);
        await p.waitForFunction(() => window.CameraAR.state().pinned === true, null, { timeout: 15000 });
        await p.waitForFunction(() => window.AROverlay._state.settled, null, { timeout: 20000 });
        const before = await restingRings(p);
        expect(before.length).toBeGreaterThan(0);
        expect((await camState(p)).hold, 'on as shipped').toBe(true);

        await p.evaluate(blank);
        await p.waitForFunction(() => window.CameraAR.state().held === true, null, { timeout: 15000 });
        const s = await camState(p);
        expect(s.pinned, 'in its pinned place').toBe(true);
        expect(s.fallback).toBeNull();
        expect(await p.evaluate(() => window.AROverlay._state.root.style.visibility), 'the rings stay').toBe('');
        await expect(p.locator('.cam-caption')).toHaveText('The card stays on the screen: you can move the phone.');
        await expect(p.locator('.cam-stage.is-scanning')).toHaveCount(0);
        // Once the picture's fade is over.
        await expect.poll(() => p.evaluate(() => ({
            art: +getComputedStyle(document.querySelector('.cam-art')).opacity,
            video: +getComputedStyle(document.querySelector('.cam-video')).opacity,
            artLoaded: document.querySelector('.cam-art').naturalWidth > 0,
        })), { message: 'the card\'s own picture, not the camera image' }).toEqual({ art: 1, video: 0, artLoaded: true });
        expect(farthest(before, await ringCentres(p)), 'every ring where it was').toBeLessThan(1.5);
        await testInfo.attach('held, the camera looking away', { body: await p.screenshot(), contentType: 'image/png' });

        // The line goes after a few seconds; the card stays.
        await expect(p.locator('.cam-caption')).toHaveText('', { timeout: 8000 });
        expect((await camState(p)).held).toBe(true);
        // A ring opens its clue on the held card, and closing it keeps the card.
        await p.locator('.arov-hotspot').first().click({ force: true });
        await p.waitForFunction(() => window.CameraAR.state().zoom > 1.5, null, { timeout: 5000 });
        await p.locator('.cam-out').click();
        await p.waitForFunction(() => window.CameraAR.state().zoom === 1, null, { timeout: 5000 });
        expect((await camState(p)).held, 'closing the clue keeps the card').toBe(true);

        // The card again: live, in the same place.
        await p.evaluate(unblank);
        await p.waitForFunction(() => { const st = window.CameraAR.state(); return st.session === 'locked' && !st.held; }, null, { timeout: 20000 });
        await expect.poll(async () => farthest(before, await ringCentres(p)), { message: 'found again, every ring where it was' }).toBeLessThan(2.5);
    } finally { await browser.close(); }

    // ?hold=off: as before, a lost card goes back to the search.
    const off = await cameraPage(baseURL, file);
    try {
        await off.page.goto(off.base + station('hvac-refrigeration-06', 1, 'navigator') + '&hold=off');
        await waitLock(off.page);
        await off.page.waitForFunction(() => window.CameraAR.state().pinned === true, null, { timeout: 15000 });
        expect((await camState(off.page)).hold).toBe(false);
        await off.page.evaluate(blank);
        await off.page.waitForFunction(() => { const st = window.CameraAR.state(); return st.session === 'lost' && !st.pinned; }, null, { timeout: 15000 });
        expect((await camState(off.page)).held).toBe(false);
        expect(await off.page.evaluate(() => window.AROverlay._state.root.style.visibility)).toBe('hidden');
        await expect(off.page.locator('.cam-stage.is-scanning')).toHaveCount(1);
    } finally { await off.browser.close(); }
});

// The steady view: the camera "sees" a card held in a trembling hand
// (fixtures/fake-camera.mjs renderShakyCardY4m: a 9 Hz tremor, a sway, a
// little turn). For each pose the screen shows, the page records which camera
// frame is on the screen (its barcode), where the card was tracked (q), the
// steadying move (m) and the zoom. Then, at the whole card and zoomed in:
//   - on the screen the card shakes far less than in the camera image;
//   - the overlay's ring sits on its item in the very frame it is drawn on;
//   - the camera image always covers the stage.
const quadCen = (q) => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
// The pin's warp (3 x 3, stage to stage; none when the camera image is drawn as it is).
const applyH3 = (H, p) => {
    if (!H) return p;
    const w = H[2][0] * p[0] + H[2][1] * p[1] + H[2][2];
    return [(H[0][0] * p[0] + H[0][1] * p[1] + H[0][2]) / w, (H[1][0] * p[0] + H[1][1] * p[1] + H[1][2]) / w];
};
const onScreen = (d, p) => { const u = applyH3(d.H, p); return [d.tx + d.z * u[0], d.ty + d.z * u[1]]; };
function shakeOf(pts) {
    // RMS distance from the half-second average (the trembling, not the drift).
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
        let ax = 0, ay = 0, n = 0;
        for (let j = Math.max(0, i - 7); j <= Math.min(pts.length - 1, i + 7); j++) { ax += pts[j][0]; ay += pts[j][1]; n++; }
        sum += (pts[i][0] - ax / n) ** 2 + (pts[i][1] - ay / n) ** 2;
    }
    return Math.sqrt(sum / Math.max(1, pts.length));
}
// A steady view alone (a similarity
// move inside an 8 % margin, giving way at the edge) makes no visible
// difference in a real hand. The card is pinned: the camera image is
// warped so the card lands in one place whatever the hand does.
test('the steady view: a card in a trembling hand is pinned on a phone, the overlay on it', async ({ page, baseURL }) => {
    test.setTimeout(150000);
    const key = 'hvac-refrigeration-06_electrical-room';
    await page.goto((baseURL || '') + '/offline.html');
    const shake = await renderShakyCardY4m(page, MANIFEST.targets[key].art, { seconds: 2 });
    const truth = (k) => shake.frames[((k % shake.frames.length) + shake.frames.length) % shake.frames.length];
    const browser = await chromium.launch({ args: fakeCameraArgs(shake.file) });
    try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        await installFakeFirebase(context, { user: null });
        await context.addInitScript(() => { window.MARSVET_CAMERA_AR_TEST = true; });
        const p = await context.newPage();
        // The flat card: the 3D room moves each ring with its part's depth.
        await p.goto((baseURL || '') + station('hvac-refrigeration-06', 1, 'navigator') + '&depth=off');
        await waitLock(p, 30000);
        await p.waitForFunction(() => window.AROverlay._state.settled, null, { timeout: 20000 });
        expect((await camState(p)).steady).toBe('synced');
        // One record per pose on the screen, for `ms` and until there are
        // `min` of them (at most 20 s): a busy runner's tracker gave fewer
        // than 10 poses in 4 s.
        const sample = (ms, min = 12) => p.evaluate(({ ms, min, BC }) => new Promise((done) => {
            const sc = document.createElement('canvas'); sc.width = 640; sc.height = 480;
            const sg = sc.getContext('2d', { willReadFrequently: true });
            const frameNo = () => {
                sg.drawImage(document.querySelector('.cam-frame'), 0, 0);
                const d = sg.getImageData(BC.x, BC.y, BC.cell * BC.bits, BC.cell).data;
                let v = 0;
                for (let b = 0; b < BC.bits; b++) if (d[((BC.cell >> 1) * BC.cell * BC.bits + b * BC.cell + (BC.cell >> 1)) * 4] > 128) v |= 1 << b;
                return v;
            };
            const out = [], start = performance.now();
            let seq = -1;
            const tick = () => {
                const d = window.CameraAR._steady();
                if (d && d.synced && d.seq !== seq) {
                    seq = d.seq;
                    const stage = document.querySelector('.cam-stage').getBoundingClientRect();
                    const f0 = window.AROverlay._state.faults[0], r = f0.dom.hotspot.getBoundingClientRect();
                    out.push({ d, k: frameNo(), sw: stage.width, sh: stage.height,
                        ring: [r.left + r.width / 2 - stage.left, r.top + r.height / 2 - stage.top], item: [f0.ringX / 1200, f0.ringY / 800] });
                }
                const t = performance.now() - start;
                if (t < ms || (out.length < min && t < 20000)) requestAnimationFrame(tick); else done(out);
            };
            requestAnimationFrame(tick);
        }), { ms, min, BC: BARCODE });
        const whole = await sample(4000);
        await p.locator('.arov-hotspot').first().click({ force: true });
        // The zoom eases a frame at a time (camera-mode.js updateZoom: at
        // most 0.1 s of easing a frame). On a runner drawing 1-2 frames a
        // second it was still easing 1.2 s later, and the easing counted as
        // shake: the zoomed view is measured once it is at rest.
        await p.waitForFunction(() => window.CameraAR.state().zoom > 1.5, null, { timeout: 15000 });
        await p.waitForFunction(() => {
            const d = window.CameraAR._steady();
            if (!d) return false;
            const was = window.__zoomWas;
            window.__zoomWas = d.z;
            return was !== undefined && Math.abs(d.z - was) < 1e-4;
        }, null, { timeout: 20000 });
        // ...and then until the easing's tail is spent too: the zoom moving
        // by less than 1e-5 a frame, five looks in a row.
        await p.waitForFunction(() => {
            const d = window.CameraAR._steady();
            if (!d) return false;
            const was = window.__zoomTail;
            window.__zoomTail = d.z;
            window.__zoomQuiet = (was !== undefined && Math.abs(d.z - was) < 1e-5) ? (window.__zoomQuiet || 0) + 1 : 0;
            return window.__zoomQuiet >= 5;
        }, null, { timeout: 30000 });
        const zoomed = await sample(4000);

        for (const [name, S] of [['whole card', whole], ['zoomed in', zoomed]]) {
            expect(S.length, `${name}: poses on the screen`).toBeGreaterThanOrEqual(10);
            // The card on the screen were it drawn where the camera sees it, and as drawn.
            const tracked = S.map((s) => { const c = quadCen(s.d.q); return [s.d.tx + s.d.z * c[0], s.d.ty + s.d.z * c[1]]; });
            const drawn = S.map((s) => quadCen(s.d.q.map((p) => onScreen(s.d, p))));
            const raw = shakeOf(tracked), steady = shakeOf(drawn);
            test.info().annotations.push({ type: 'shake', description: `${name}: ${raw.toFixed(2)} px in the camera, ${steady.toFixed(2)} px on the screen` });
            expect(raw, `${name}: the hand really shakes the card`).toBeGreaterThan(1);
            expect(steady, `${name}: on the screen the card does not move (${steady.toFixed(3)} against ${raw.toFixed(2)} px)`).toBeLessThan(Math.max(0.15, raw * 0.05));
            // The ring on its item, in the frame that is on the screen.
            const off = S.map((s) => {
                const q = truth(s.k), [u, v] = s.item;
                const cam = [(1 - u) * (1 - v) * q[0][0] + u * (1 - v) * q[1][0] + u * v * q[2][0] + (1 - u) * v * q[3][0],
                    (1 - u) * (1 - v) * q[0][1] + u * (1 - v) * q[1][1] + u * v * q[2][1] + (1 - u) * v * q[3][1]];
                const at = onScreen(s.d, [s.d.fit.left + cam[0] * s.d.fit.scale, s.d.fit.top + cam[1] * s.d.fit.scale]);
                return Math.hypot(s.ring[0] - at[0], s.ring[1] - at[1]);
            });
            const last = S[S.length - 1].d;
            const card = Math.hypot(last.s[1][0] - last.s[0][0], last.s[1][1] - last.s[0][1]) * last.z;
            const mean = off.reduce((a, b) => a + b, 0) / off.length;
            test.info().annotations.push({ type: 'overlay', description: `${name}: ring ${mean.toFixed(2)} px from its item on average, ${Math.max(...off).toFixed(2)} px at most (card ${card.toFixed(0)} px wide)` });
            expect(mean, `${name}: the ring stays on its item`).toBeLessThan(card * 0.02);
            expect(Math.max(...off)).toBeLessThan(card * 0.05);
            // Pinned: drawn in one place, the same in every frame.
            for (const s of S) {
                expect(s.d.pin, `${name}: pinned`).toBe('pinned');
                for (let k = 0; k < 4; k++) {
                    expect(Math.hypot(s.d.s[k][0] - S[0].d.s[k][0], s.d.s[k][1] - S[0].d.s[k][1]), `${name}: corner ${k} stays put`).toBeLessThan(1e-6);
                }
            }
        }
    } finally { await browser.close(); }
});

// Turning the phone from upright to
// sideways must not throw the view into disorder. A phone camera's image swaps its
// sides when the phone turns; here the camera is a canvas stream whose sides
// swap on __turn(), and the viewport turns with it. Each turn must restart the
// tracker once and find the card again, without reloading the running video
// and never with two trackers at once.
test('turning the phone: one restart per turn, the card found again, the video never reloaded', async ({ baseURL }) => {
    test.setTimeout(90000);
    const base = baseURL || '';
    const art = '/' + MANIFEST.targets['week0-ministry-01_calibration_office'].art;
    const UPRIGHT = { width: 390, height: 844 }, SIDEWAYS = { width: 844, height: 390 };
    const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
    try {
        const context = await browser.newContext({ viewport: UPRIGHT, isMobile: true, hasTouch: true });
        await installFakeFirebase(context, { user: null });
        await context.addInitScript((src) => {
            const img = new Image(); img.src = src;
            const cv = document.createElement('canvas'); cv.width = 480; cv.height = 640;   // upright
            const ctx = cv.getContext('2d');
            (function draw() {
                const W = cv.width, H = cv.height, cw = Math.min(W * 0.86, H * 0.86 * 1.5), ch = cw / 1.5;
                ctx.fillStyle = '#6f7378'; ctx.fillRect(0, 0, W, H);
                ctx.fillStyle = '#fff'; ctx.fillRect((W - cw) / 2 - 12, (H - ch) / 2 - 12, cw + 24, ch + 24);
                if (img.complete && img.naturalWidth) ctx.drawImage(img, (W - cw) / 2, (H - ch) / 2, cw, ch);
                setTimeout(draw, 33);
            })();
            const stream = cv.captureStream(30);
            navigator.mediaDevices.getUserMedia = async () => stream;
            window.__turn = () => { const w = cv.width; cv.width = cv.height; cv.height = w; };
        }, art);
        const p = await context.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base + station('week0-ministry-01', 0, 'navigator'));
        await waitLock(p, 25000);
        expect((await camState(p)).locked).toBe(true);
        // From here on: every tracker started and stopped, and every reload of the video.
        await p.evaluate(() => {
            const d = window.CameraAR._deps, real = d.startTracking;
            window.__live = 0; window.__maxLive = 0; window.__emptied = 0;
            d.startTracking = function () {
                return real.apply(this, arguments).then((t) => {
                    window.__live++; window.__maxLive = Math.max(window.__maxLive, window.__live);
                    const stop = t.stop;
                    t.stop = function () { window.__live--; return stop.apply(this, arguments); };
                    return t;
                });
            };
            document.querySelector('.cam-video').addEventListener('emptied', () => { window.__emptied++; });
        });
        for (const [n, viewport] of [[1, SIDEWAYS], [2, UPRIGHT]]) {
            await Promise.all([p.evaluate(() => window.__turn()), p.setViewportSize(viewport)]);
            await p.waitForFunction((k) => {
                const s = window.CameraAR.state();
                return !!(s && s.restarts === k && s.session === 'locked');
            }, n, { timeout: 20000 });
            const r = await p.evaluate(() => ({
                st: window.CameraAR.state(), live: window.__live, maxLive: window.__maxLive, emptied: window.__emptied,
                video: [document.querySelector('.cam-video').videoWidth, document.querySelector('.cam-video').videoHeight],
                overlay: window.AROverlay._state.root.style.visibility,
            }));
            expect(r.st.fallback, `turn ${n}: no fallback`).toBeNull();
            expect(r.video, `turn ${n}: the image swapped its sides`).toEqual(n === 1 ? [640, 480] : [480, 640]);
            expect(r.live, `turn ${n}: one tracker runs`).toBe(1);
            expect(r.maxLive, 'never two trackers at once').toBe(1);
            expect(r.emptied, 'the running video was never reloaded').toBe(0);
            expect(r.overlay, `turn ${n}: the overlay is back on the card`).toBe('');
            expect(r.st.steady, `turn ${n}: the steady view again`).toBe('synced');
        }
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});

// The training scenario's two stations come
// alive for students too, in the camera view, with the card pinned.
test('a student\'s Week 0 station, as shipped: the card pinned, its clues alive', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const { file } = await cardFor(page, baseURL, 'week0-ministry-01_calibration_office');
    const { browser, page: p, base } = await cameraPage(baseURL, file, { switchOn: 'shipped' });
    try {
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base + station('week0-ministry-01', 0, 'navigator'));
        await waitLock(p);
        await p.waitForFunction(() => window.AROverlay._state.settled, null, { timeout: 15000 });
        const ants = () => p.evaluate(() => document.querySelector('.arov-lv-slot rect:last-child').getAttribute('stroke-dashoffset'));
        const look = () => p.evaluate(() => ({
            st: window.CameraAR.state(),
            mode: window.CameraARConfig.lively(),
            // Each effect, or (the 3D room moving it with its item) inside its depth group.
            kinds: [...document.querySelectorAll('.arov-lv-over > g:not([data-plx]), .arov-lv-over > g[data-plx] > g')].map((g) => g.getAttribute('class')).sort(),
            screen: [...document.querySelectorAll('.arov-lv-screen text')].map((t) => t.textContent),
        }));
        // Once the clues have come alive.
        await expect.poll(async () => { const x = await look(); return { pinned: x.st.pinned, steady: x.st.steady, kinds: x.kinds, screen: x.screen }; }, { timeout: 15000 })
            .toEqual({ pinned: true, steady: 'synced', kinds: ['arov-lv-count', 'arov-lv-count', 'arov-lv-screen', 'arov-lv-slot'], screen: ['ERROR 4.4', 'TEAMWORK-REQUIRED'] });
        const r = await look();
        const a0 = await ants();
        expect(r.mode, 'a student: the blocks opened to students').toBe('students');
        expect(r.st.pinned, 'the card is pinned').toBe(true);
        expect(r.st.steady).toBe('synced');
        expect(r.kinds).toEqual(['arov-lv-count', 'arov-lv-count', 'arov-lv-screen', 'arov-lv-slot']);
        expect(r.screen, 'the machine\'s screen reads its error').toEqual(['ERROR 4.4', 'TEAMWORK-REQUIRED']);
        await expect.poll(ants, { message: 'the dashes run round the empty frame' }).not.toBe(a0);
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});

// Seam LIVELY-ALL: every station comes alive
// for students too. Here a regular one, scenario 05's walk-in cooler, whose
// suction gauge's needle falls to its reading and whose display shows the
// temperature: each of the role's lively clues gets its effect.
test('a student\'s regular station, as shipped: its clues alive too', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(90000);
    const t = MANIFEST.targets['hvac-refrigeration-05_walk-in-cooler'];
    const { file } = await cardFor(page, baseURL, 'hvac-refrigeration-05_walk-in-cooler');
    const { browser, page: p, base } = await cameraPage(baseURL, file, { switchOn: 'shipped' });
    try {
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base + station(t.scenarioId, t.locationIndex, 'navigator'));
        await waitLock(p);
        await p.waitForFunction(() => window.AROverlay._state.settled, null, { timeout: 15000 });
        const look = () => p.evaluate(() => {
            const S = window.AROverlay._state;
            const scene = Object.values(window.AR_SCENES['hvac-refrigeration-05']).find((e) => e.locationId === 'walk-in-cooler');
            return {
                mode: window.CameraARConfig.lively(),
                pinned: window.CameraAR.state().pinned,
                kinds: S.lively ? [...S.lively.kinds].sort() : null,
                want: S.faults.filter((f) => scene.lively.visuals[f.id]).map((f) => scene.lively.visuals[f.id].kind).sort(),
                drawn: [...document.querySelectorAll('.arov-lv-over > g:not([data-plx]), .arov-lv-over > g[data-plx] > g')]
                    .filter((g) => +(g.getAttribute('opacity') || 0) > 0).length
            };
        });
        // Once the clues have come alive: an effect drawn for each.
        await expect.poll(async () => { const x = await look(); return x.pinned === true && x.want.length > 0 && x.drawn === x.want.length && JSON.stringify(x.kinds) === JSON.stringify(x.want); },
            { message: 'an effect drawn for each of the role\'s lively clues', timeout: 15000 }).toBe(true);
        const r = await look();
        await testInfo.attach('the walk-in cooler, alive', { body: await p.screenshot(), contentType: 'image/png' });
        expect(r.mode, 'a student: the blocks opened to students').toBe('students');
        expect(r.pinned).toBe(true);
        expect(r.want.length, 'the role sees a lively clue here: ' + JSON.stringify(r.want)).toBeGreaterThan(0);
        expect(r.kinds, 'an effect for each of the role\'s lively clues').toEqual(r.want);
        expect(r.drawn, 'each on the card').toBe(r.want.length);
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});

test('every station locks (CAMERA_AR_SWEEP=1)', async ({ page, baseURL }) => {
    test.skip(process.env.CAMERA_AR_SWEEP !== '1', 'set CAMERA_AR_SWEEP=1 to run the sweep');
    test.setTimeout(30 * 60000);
    const rows = [];
    for (const [key, t] of Object.entries(MANIFEST.targets)) {
        const { file } = await cardFor(page, baseURL, key);
        const { browser, page: p, base } = await cameraPage(baseURL, file);
        try {
            await p.goto(base + station(t.scenarioId, t.locationIndex, 'navigator'));
            await waitLock(p, 25000).catch(() => {});
            const st = await camState(p);
            const ms = st && st.locked ? Math.round(st.lockAt - st.liveAt) : null;
            rows.push({ key, ms, fallback: st && st.fallback, features: t.features.fullScale });
        } finally { await browser.close(); }
    }
    const slow = rows.filter((r) => r.ms == null || r.ms > LOCK_MS);
    for (const r of rows) test.info().annotations.push({ type: r.ms != null && r.ms <= LOCK_MS ? 'lock' : 'FLAG', description: `${r.key}: ${r.ms == null ? 'no lock (' + r.fallback + ')' : r.ms + ' ms'}, ${r.features} features` });
    console.log('\nCamera AR lock sweep\n' + rows.map((r) => `${r.ms != null && r.ms <= LOCK_MS ? '  ' : '! '}${r.key.padEnd(42)} ${r.ms == null ? 'no lock' : r.ms + ' ms'}`).join('\n'));
    expect(rows.filter((r) => r.ms == null), 'every station locks eventually').toEqual([]);
    if (slow.length) console.log(`Flagged (above ${LOCK_MS} ms): ${slow.map((r) => r.key).join(', ')}`);
});
