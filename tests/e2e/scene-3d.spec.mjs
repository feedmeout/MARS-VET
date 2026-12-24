/**
 * A teacher's scene in 3D (js/scene-3d.js), in a real browser.
 *
 * The scene: the scene library's science lab, built in the Scene Builder
 * with a microscope, a Bunsen burner and a kettle with steam placed on it
 * (each has a stock model), a dot on the microscope and one on the wall. The
 * fake Firebase of the Scene Builder's own spec serves it to the student.
 *   1. the bar offers "See in 3D" on the teacher's scene, and nothing heavy
 *      loads before the tap (no models, no three.js);
 *   2. after the tap the room takes the picture's place, in the picture's
 *      own frame, the bar says "Picture", and the three models load;
 *   3. at rest (seen straight on, the light's additions left out) the room
 *      is still the picture, models and all;
 *   4. turned, the models show their sides (the room differs from the same
 *      room without them), and the dot on the microscope moves with it while
 *      the dot on the wall stays where it is;
 *   5. the phone's tilt turns the view, a line at the top of the findings
 *      panel says how, and the view's time is logged when it is turned off;
 *   6. on a computer the mouse over the picture turns it;
 *   7. a language flip keeps the view; "Picture" brings the picture back;
 *      a teacher's scene with no objects, and ?scene3d=off, offer no button;
 *      a visit that never used the view reports so, once, at its end; with
 *      ?models=off the objects stand out flat (no three.js).
 * Screenshots of the view at rest and turned are attached for review.
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const APP = resolve(here, '..', '..', 'ar-app');
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const STOCK = JSON.parse(readFileSync(resolve(APP, 'assets', 'models', 'stock', 'models.json'), 'utf8'));

const OWNER_UID = 'fake-teacher-uid';
const SCENARIO_ID = 'custom-science-lab-3d';
const SCENE_ID = (loc) => `cs__${OWNER_UID}__${SCENARIO_ID}__${loc}`;
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const LIB = 'assets/scene-library/marsvet-stem/science-lab-fault.svg';

// The picture the Scene Builder joins (js/object-pool.js composeScene), made
// here as the hub makes it: the library scene and the objects placed on it
// (x, y their centre and w their width, in % of the picture).
function joinedPicture() {
    const ctx = { window: {} };
    ctx.window.window = ctx.window;
    vm.createContext(ctx);
    // js/shared/mv-core.js first, as every page loads it: object-pool.js
    // calls MV by name.
    vm.runInContext(readFileSync(resolve(APP, 'js', 'shared', 'mv-core.js'), 'utf8'), ctx);
    ctx.MV = ctx.window.MV;
    vm.runInContext(readFileSync(resolve(APP, 'js', 'object-pool.js'), 'utf8'), ctx);
    const OP = ctx.window.ObjectPool;
    const pack = JSON.parse(readFileSync(resolve(APP, 'assets', 'object-pool', 'marsvet-stem', 'pack.json'), 'utf8'));
    const place = (id, x, y, w, motion) => {
        const o = pack.objects.find((p) => p.id === id);
        return {
            def: { key: pack.id + '/' + o.id, pivot: o.pivot || null, emit: o.emit || null, width: o.width, height: o.height },
            svg: readFileSync(resolve(APP, 'assets', 'object-pool', 'marsvet-stem', o.file), 'utf8'), x, y, w, motion
        };
    };
    const baseSvg = readFileSync(resolve(APP, LIB), 'utf8');
    const svg = OP.composeScene({
        width: 1200, height: 800, base: { svg: baseSvg, src: LIB },
        objects: [place('microscope', 30, 62, 14, 'none'), place('bunsen-burner', 62, 60, 7, 'pulse'), place('kettle', 80, 70, 10, 'steam')]
    });
    return OP.toDataUrl(svg);
}

const HOTSPOTS = [
    { n: 1, x: 30, y: 62, label: { en: 'Microscope', el: 'Μικροσκόπιο' }, observation: { en: 'Look at the stage.', el: 'Κοίτα την πλάκα.' } },
    { n: 2, x: 10, y: 20, label: { en: 'Fume hood', el: 'Απαγωγός' }, observation: { en: 'Look at the hood.', el: 'Κοίτα τον απαγωγό.' } }
];
const scenarioHotspots = (loc) => HOTSPOTS.map((h) => ({
    id: SCENE_ID(loc) + '__h' + h.n, label: h.label, observationPrompt: h.observation, sceneX: h.x, sceneY: h.y,
    visualStyle: 'warning', roleVisibility: ROLES, required: true, vocabularyLink: null, expectedDiagnosis: null, reportFieldKey: null
}));

async function seed(page, baseURL) {
    const image = joinedPicture();
    await page.context().route('**/firebase-config.js', (route) => route.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await page.context().route('**/vendor/firebase/**', (route) => route.fulfill({ contentType: 'application/javascript', body: '/* stubbed */' }));
    await page.goto((baseURL || '') + '/offline.html');
    await page.evaluate(({ image, owner, scenarioId, sceneIds, lib, hs, hotspots }) => {
        const loc = (id, n) => ({
            id, order: n, name: { en: 'Lab bench ' + n, el: 'Πάγκος ' + n }, customSceneId: sceneIds[id],
            content: { introduction: { en: 'A school lab.', el: 'Ένα σχολικό εργαστήριο.' }, scenario: { en: 'Something is wrong.', el: 'Κάτι δεν πάει καλά.' },
                vocabulary: [], hotspots: hs[id] },
            writingTask: null, arObjects: []
        });
        const store = {
            customScenarios: { [owner + '__' + scenarioId]: {
                id: scenarioId, ownerUid: owner, specialization: 'tourism', week: 1, sector: 'Science',
                name: { en: 'Science Lab', el: 'Εργαστήριο' }, description: { en: 'A school lab.', el: 'Ένα σχολικό εργαστήριο.' },
                estimatedDuration: 20, groupSize: { min: 3, max: 4 }, locations: [loc('loc_1', 1), loc('loc_2', 2)]
            } },
            customScenes: {
                // With objects: the joined picture. Without: the library scene itself.
                [sceneIds.loc_1]: { scenarioId, locationId: 'loc_1', ownerUid: owner, image, imageW: 1200, imageH: 800, base: lib, hotspots },
                [sceneIds.loc_2]: { scenarioId, locationId: 'loc_2', ownerUid: owner, image: lib, imageW: 1200, imageH: 800, hotspots }
            }
        };
        localStorage.setItem('__fakefs', JSON.stringify(store));
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({ teacherUid: owner, classCode: 'MARS-1234', className: 'E2E Class' }));
    }, {
        image, owner: OWNER_UID, scenarioId: SCENARIO_ID, sceneIds: { loc_1: SCENE_ID('loc_1'), loc_2: SCENE_ID('loc_2') }, lib: LIB,
        hs: { loc_1: scenarioHotspots('loc_1'), loc_2: scenarioHotspots('loc_2') }, hotspots: HOTSPOTS
    });
}

const viewer = (loc, extra = '') => `/scene-viewer.html?scenario=${SCENARIO_ID}&location=${loc}&role=navigator&lang=en&condition=AR_ASYM${extra}`;

async function open(page, baseURL, loc = 0, extra = '') {
    const asked = [], errors = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
    await page.context().addInitScript(() => { window.MARSVET_DEPTH_TEST_FAST = true; });
    await seed(page, baseURL);
    await page.goto((baseURL || '') + viewer(loc, extra), { waitUntil: 'load' });
    await expect(page.locator('#location-title')).toHaveText(/Lab bench/, { timeout: 15000 });
    // The view's time, as the page would log it (the session's own logging needs a joined class).
    await page.waitForFunction(() => !!window.LA);
    await page.evaluate(() => { window.__ev = []; window.LA.logEvent = (t, d) => window.__ev.push({ t, d }); });
    return { asked, errors };
}

async function seeIn3D(page) {
    await page.click('#scene-3d');
    await page.waitForFunction(() => { const s = window.Scene3D.state(); return !!(s && s.on && (s.models.on || s.models.failed)); }, null, { timeout: 60000 });
}

// The room drawn for the eye against the picture (still, as the room's
// layers hold it) or against the same room without the models: the mean
// difference and the share of pixels off by more than 60 (of 255).
function compare(page, eye, against) {
    return page.evaluate(async ({ eye, against }) => {
        const v = window.Scene3D._view();
        const room = v._render(eye, { shade: false });
        let ref;
        if (against === 'picture') {
            const text = window.ObjectPool.fromDataUrl(document.getElementById('scene-image').src)
                .replace('@media (prefers-reduced-motion:reduce),print{', '@media all{');
            const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
            const img = new Image();
            img.src = url;
            await img.decode();
            ref = document.createElement('canvas'); ref.width = 1200; ref.height = 800;
            ref.getContext('2d').drawImage(img, 0, 0, 1200, 800);
            URL.revokeObjectURL(url);
        } else {
            ref = v._render(eye, { shade: false, models: false });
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

const dots = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.scene-hotspot'))
    .map((n) => ({ n: n.dataset.hotspotId.slice(-1), tr: n.style.translate || '' })));
const px = (tr) => (tr ? tr.split(' ').map(parseFloat) : [0, 0]);

// The microscope's dot once it has stood still for a few frames, and is no
// longer where it was (the room draws only as the eye moves).
async function settled(page, was) {
    await page.waitForFunction((was) => {
        const tr = document.querySelector('.scene-hotspot[data-hotspot-id$="__h1"]').style.translate || '';
        const w = window.__settle || (window.__settle = { tr: null, n: 0 });
        if (tr === w.tr) w.n++; else { w.tr = tr; w.n = 0; }
        return tr !== was && w.n >= 5;
    }, was, { polling: 'raf', timeout: 10000 });
    return page.evaluate(() => { const tr = window.__settle.tr; window.__settle = null; return tr; });
}

test.describe('a teacher\'s scene in 3D', () => {
    test('"See in 3D" stands the objects out of the picture: the models load after the tap, the room at rest is the picture, turned the models show their sides and the dots follow their objects', async ({ page, baseURL }) => {
        test.setTimeout(150000);
        const { asked, errors } = await open(page, baseURL);
        const btn = page.locator('#scene-3d');
        await expect(btn).toBeVisible({ timeout: 15000 });
        await expect(btn).toHaveText('See in 3D');
        // The findings band is there on a teacher's own scenario (its first look misses it).
        await expect(page.locator('#inspection-findings')).toBeVisible();
        expect(asked.filter((u) => u.endsWith('.glb') || u.startsWith('/vendor/three/') || u.endsWith('/js/ar-models.js') || u.endsWith('/models.json')),
            'nothing heavy before the tap').toEqual([]);

        await seeIn3D(page);
        const st = await page.evaluate(() => window.Scene3D.state());
        expect(st.failed).toBeNull();
        expect(st.layers, 'the picture and its three objects').toBe(4);
        expect(st.models.failed).toBeNull();
        expect(st.models.on).toBe(true);
        expect(st.models.parts).toBe(3);
        expect(asked).toContain('/assets/models/stock/models.json');
        for (const id of ['microscope', 'bunsen-burner', 'kettle']) {
            expect(asked, id + "'s model").toContain('/assets/models/stock/' + STOCK.objects['marsvet-stem/' + id].file);
        }
        await expect(btn).toHaveText('Picture');
        await expect(btn).toHaveClass(/is-on/);
        // The room takes the picture's place, in the picture's frame; the picture hides.
        await expect(page.locator('.s3d-canvas.is-on')).toHaveCount(1);
        await expect(page.locator('#scene-image')).toHaveCSS('visibility', 'hidden');
        const frames = await page.evaluate(() => {
            const r = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; };
            return { canvas: r(document.querySelector('.s3d-canvas')), img: r(document.getElementById('scene-image')) };
        });
        frames.canvas.forEach((v, i) => expect(Math.abs(v - frames.img[i]), 'the room over the picture').toBeLessThan(1.5));

        // At rest, straight on: still the picture.
        const rest = await compare(page, { x: 0, y: 0 }, 'picture');
        test.info().annotations.push({ type: 'rest', description: `mean ${rest.mean.toFixed(2)}, over 60: ${(rest.big * 100).toFixed(3)} %` });
        expect(rest.mean, 'the room at rest is the picture').toBeLessThan(2.5);
        expect(rest.big).toBeLessThan(0.01);
        // Turned: the models show their sides.
        const turned = await compare(page, { x: -700, y: -500 }, 'flat');
        test.info().annotations.push({ type: 'turned', description: `against the flat objects: mean ${turned.mean.toFixed(2)}, over 60: ${(turned.big * 100).toFixed(3)} %` });
        expect(turned.big, 'turned, the models differ from the flat objects').toBeGreaterThan(0.001);

        // The dots: the microscope's moves with it, the wall's stays.
        const view = (eye) => page.evaluate((eye) => { window.Scene3D._view()._eye = eye; }, eye);
        const rest3d = await settled(page, '');
        await view({ x: -800, y: -210 });
        await settled(page, rest3d);
        const left = await dots(page);
        await test.info().attach('turned left', { body: await page.locator('#scene-container').screenshot(), contentType: 'image/png' });
        await view({ x: 600, y: -210 });
        await settled(page, left[0].tr);
        const right = await dots(page);
        await test.info().attach('turned right', { body: await page.locator('#scene-container').screenshot(), contentType: 'image/png' });
        test.info().annotations.push({ type: 'dots', description: `microscope: rest ${rest3d}, left ${left[0].tr}, right ${right[0].tr}` });
        expect(px(left[0].tr)[0], 'seen from the left, the microscope moves right').toBeGreaterThan(Math.max(5, px(rest3d)[0] + 2));
        expect(px(right[0].tr)[0], 'seen from the right, it moves left').toBeLessThan(-3);
        expect(left[1].tr, 'the dot on the wall stays').toBe('');
        expect(right[1].tr).toBe('');
        await view(null);

        // A language flip keeps the view; "Picture" brings the picture back.
        await page.click('#lang-toggle [data-lang="el"]');
        await expect(btn).toHaveText('Εικόνα');
        expect((await page.evaluate(() => window.Scene3D.state())).on).toBe(true);
        await btn.click();
        await expect(btn).toHaveText('Δες σε 3D');
        await expect(page.locator('.s3d-canvas.is-on')).toHaveCount(0);
        await expect(page.locator('#scene-image')).toHaveCSS('visibility', 'visible');
        expect((await dots(page)).map((d) => d.tr), 'the dots back in place').toEqual(['', '']);
        const ev = await page.evaluate(() => window.__ev.filter((e) => e.t === 'ar_scene_3d_time'));
        expect(ev.length).toBe(1);
        expect(ev[0].d).toMatchObject({ scenario: SCENARIO_ID, location: 0, role: 'navigator', tapped_3d: true, final: false });
        expect(ev[0].d.shown_s).toBeGreaterThan(0);
        expect(ev[0].d.models_s).toBeGreaterThan(0);
        expect(String(ev[0].d.visit)).toMatch(new RegExp('^' + SCENARIO_ID + '::0#\\d+@\\d+$'));

        // Another location: a teacher's scene with no objects offers no button.
        await page.goto((baseURL || '') + viewer(1), { waitUntil: 'load' });
        await expect(page.locator('#location-title')).toHaveText(/Lab bench 2/, { timeout: 15000 });
        // A fixed wait on purpose: time for the button to come, were it going to.
        await page.waitForTimeout(1500);
        await expect(btn).toBeHidden();
        expect(errors).toEqual([]);
    });

    test('the phone\'s tilt turns the view, a line in the findings panel says how, and the view\'s time is logged', async ({ page, baseURL }) => {
        test.setTimeout(120000);
        // A browser that never asks for motion access; the test sends the
        // phone's orientation itself (the browser's own readings kept out).
        await page.context().addInitScript(() => {
            if (window.DeviceOrientationEvent) delete DeviceOrientationEvent.requestPermission;
            if (window.DeviceMotionEvent) delete DeviceMotionEvent.requestPermission;
            window.addEventListener('deviceorientation', (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
        });
        await open(page, baseURL);
        await expect(page.locator('#scene-3d')).toBeVisible({ timeout: 15000 });
        // The sensors report from the start, as a phone's do. The browser of the
        // test has a mouse too: on a slow machine, with no reading yet when the
        // hint is due, it would be the mouse's hint.
        await page.evaluate(() => {
            window.__g = 0;
            window.__still = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g })), 50);
        });
        await seeIn3D(page);
        // An upright phone whose right edge goes away: gamma rises 16 degrees,
        // then held there (the same reading again and again).
        await page.evaluate(() => {
            for (let left = Math.round(16 / 0.75); left > 0; left--) {
                window.__g += 0.75;
                window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: window.__g }));
            }
        });
        await page.waitForFunction(() => { const s = window.Scene3D.state(); return s.source === 'gyro' && s.eye.x < -300 - 100; }, null, { timeout: 20000 });
        // The hint: one line at the top of the findings panel, after the guide's slot.
        const hint = page.locator('#inspection-findings > .s3d-hint');
        await expect(hint).toContainText('Tilt the phone a little to look round the objects.', { timeout: 10000 });
        expect(await page.evaluate(() => {
            const h = document.querySelector('.s3d-hint');
            return h.previousElementSibling && h.previousElementSibling.id;
        })).toBe('cam-guide-dock');
        await expect(page.locator('.s3d-hint .s3d-msg')).toHaveCSS('text-align', 'justify');
        await test.info().attach('tilted, with the hint', { body: await page.screenshot(), contentType: 'image/png' });
        await page.waitForFunction(() => window.Scene3D.state().times.turn >= 1, null, { timeout: 20000 });
        await page.evaluate(() => clearInterval(window.__still));
        await page.click('#scene-3d');
        const ev = await page.evaluate(() => window.__ev.filter((e) => e.t === 'ar_scene_3d_time'));
        expect(ev.length).toBe(1);
        expect(ev[0].d.turn_s).toBeGreaterThanOrEqual(1);
        expect(ev[0].d.shown_s).toBeGreaterThanOrEqual(ev[0].d.turn_s);
        await expect(page.locator('.s3d-hint'), 'the hint goes with the view').toHaveCount(0);
    });

    test('on a computer the mouse over the picture turns the view', async ({ page, baseURL }, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'a mouse: the desktop browser');
        test.setTimeout(120000);
        await open(page, baseURL);
        await expect(page.locator('#scene-3d')).toBeVisible({ timeout: 15000 });
        await seeIn3D(page);
        const r = await page.locator('#scene-image-wrapper').boundingBox();
        await page.mouse.move(r.x + r.width * 0.95, r.y + r.height * 0.5);
        await page.waitForFunction(() => { const s = window.Scene3D.state(); return s.source === 'mouse' && s.eye.x > 100; }, null, { timeout: 10000 });
        await expect(page.locator('#inspection-findings > .s3d-hint')).toContainText('Move the mouse over the picture to look round the objects.', { timeout: 10000 });
        await page.mouse.move(r.x + r.width * 0.5, r.y + r.height + 120);
        await page.waitForFunction(() => { const s = window.Scene3D.state(); return s.source === 'none' && Math.abs(s.eye.x + 300) < 20; }, null, { timeout: 10000 });
    });

    test('?scene3d=off offers no button; a visit that never used the view reports so at its end; ?models=off stands the objects out flat, with no three.js', async ({ page, baseURL }) => {
        test.setTimeout(120000);
        const { asked } = await open(page, baseURL, 0, '&scene3d=off');
        // A fixed wait on purpose: time for the button to come, were it going to.
        await page.waitForTimeout(2000);
        await expect(page.locator('#scene-3d')).toBeHidden();
        await page.goto((baseURL || '') + viewer(0, '&models=off'), { waitUntil: 'load' });
        await expect(page.locator('#scene-3d')).toBeVisible({ timeout: 15000 });
        // Offered and not used: the visit reports once, at its end, with no time.
        await page.waitForFunction(() => !!window.LA);
        const unused = await page.evaluate(() => {
            const ev = [];
            window.LA.logEvent = (t, d) => ev.push({ t, d });
            window.Scene3D.leave();
            window.Scene3D.leave();
            return ev.filter((e) => e.t === 'ar_scene_3d_time');
        });
        expect(unused.length).toBe(1);
        expect(unused[0].d).toMatchObject({ scenario: SCENARIO_ID, location: 0, shown_s: 0, models_s: 0, turn_s: 0, tapped_3d: false, final: true });
        await expect(page.locator('#scene-3d'), 'left, the button goes').toBeHidden();
        await page.reload({ waitUntil: 'load' });
        await expect(page.locator('#scene-3d')).toBeVisible({ timeout: 15000 });
        await page.click('#scene-3d');
        await page.waitForFunction(() => { const s = window.Scene3D.state(); return !!(s && s.on); }, null, { timeout: 30000 });
        // A fixed wait on purpose: time for the models or three.js to load,
        // were they going to. Neither must.
        await page.waitForTimeout(1000);
        const st = await page.evaluate(() => window.Scene3D.state());
        expect(st.models.want).toBe(false);
        expect(st.models.on).toBe(false);
        expect(asked.filter((u) => u.endsWith('.glb') || u.startsWith('/vendor/three/') || u.endsWith('/js/ar-models.js'))).toEqual([]);
    });
});

