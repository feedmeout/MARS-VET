/**
 * The 3D room at every station (js/ar-depth.js; the DEPTH-ALL seam). Each station's room is drawn from
 * its card's own art and its scene config's `depth` block; here every one is
 * checked in a plain page, without the camera (tests/e2e/camera-depth.spec.mjs
 * runs the two Week 0 rooms through the camera, the tilt and the loss):
 *   - it builds: the plan finds every part and every layer is drawn;
 *   - straight on, without the light's additions (shadows, edges), it is the
 *     printed card. Compared at half size: the small print of the documents,
 *     drawn through the room's own rasters, differs from the print by its
 *     antialiasing only, which averages out there; a part missing or in the
 *     wrong place does not;
 *   - from its rest view (a little from above and the left) it shows its
 *     depth;
 *   - each part's box holds what the part draws (a part drawn on round its
 *     box, the sky seen through a window: the box inside it).
 * One page, every station in turn.
 */
import { test, expect } from '../fixtures.mjs';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SCENE_FILES = readdirSync(resolve(here, '..', '..', 'ar-app', 'js', 'ar-scenes')).filter((f) => f.endsWith('.js')).sort();

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'drawing only; once is enough');
});

// Every station has a room, so an iPhone asks for motion access once per
// page: after "Tap to see in 3D" at one station, the next station's room
// listens at once, with no button. The hint shows once too.
test('an iPhone is asked for motion once per page, not at every station', async ({ page, baseURL }) => {
    test.setTimeout(120000);
    await page.addInitScript(() => {
        window.__asked = 0;
        window.DeviceOrientationEvent.requestPermission = () => { window.__asked++; return Promise.resolve('granted'); };
        // Chrome's own answer (sensors allowed, nothing to ask) is not an iPhone's: Safari does not know the name.
        const query = navigator.permissions.query.bind(navigator.permissions);
        navigator.permissions.query = (d) => (d && d.name === 'accelerometer' ? Promise.reject(new TypeError('not a permission name')) : query(d));
        window.MARSVET_DEPTH_TEST_FAST = true;
    });
    await page.goto((baseURL || '') + '/offline.html');
    for (const f of ['js/camera-ar-config.js', 'js/ar-depth.js', ...SCENE_FILES.map((n) => 'js/ar-scenes/' + n)]) {
        await page.addScriptTag({ url: '/' + f });
    }
    const room = (sid, loc) => page.evaluate(async ([sid, loc]) => {
        const host = document.createElement('div'), chrome = document.createElement('div');
        host.style.cssText = 'position:absolute;left:0;top:0;width:600px;height:400px';
        chrome.style.cssText = 'position:absolute;left:0;top:0;width:600px;height:400px';
        document.body.appendChild(host); document.body.appendChild(chrome);
        const ctl = window.ARDepth.attach({ host, chrome, scene: window.AR_SCENES[sid][loc], lang: 'en', reduced: false });
        for (let i = 0; i < 1200 && !ctl.state().ready; i++) {
            ctl.frame(performance.now(), { show: true, pose: null, front: false, scale: 1 });
            await new Promise((ok) => setTimeout(ok, 25));
        }
        ctl.frame(performance.now(), { show: true, pose: null, front: false, scale: 1 });
        window.__ctl = ctl;
        return ctl.state();
    }, [sid, loc]);
    const first = await room('hvac-refrigeration-01', 'condenser_unit');
    expect(first.button, 'the first room asks').toBe(true);
    expect(first.motion).toBe(false);
    await page.locator('.cam-3d-btn').click();
    await page.waitForFunction(() => window.__ctl.state().motion === true);
    await page.evaluate(() => window.__ctl.destroy());
    const next = await room('tourism-01', 'tourism_01_loc1');
    expect(next.button, 'the next room does not ask again').toBe(false);
    expect(next.motion, 'it listens at once').toBe(true);
    expect(await page.evaluate(() => window.__asked)).toBe(1);
    expect(await page.locator('.cam-3d-hint').count(), 'the hint once').toBeLessThanOrEqual(1);
});

// In Greek, on a phone 360 px wide, the button is over half the picture wide:
// at the walk-in cooler it lay on two of the three clues' rings, which could
// not be tapped until the button was gone. The rings below stand where they
// do there, on a picture of that phone's size.
// Fails against the unmodified tree: 1 of 1.
test('the 3D button leaves every clue\'s ring free on a narrow phone', async ({ page, baseURL }) => {
    await page.addInitScript(() => { window.MARSVET_DEPTH_TEST_FAST = true; });
    await page.goto((baseURL || '') + '/offline.html');
    for (const f of ['js/camera-ar-config.js', 'js/ar-depth.js', ...SCENE_FILES.map((n) => 'js/ar-scenes/' + n)]) {
        await page.addScriptTag({ url: '/' + f });
    }
    // This page's own buttons are as wide as it is; the AR page's are not.
    await page.addStyleTag({ content: 'button { width: auto; }' });
    const corner = (rings, front = false) => page.evaluate(async ({ rings, front }) => {
        document.querySelectorAll('.t-stage').forEach((n) => n.remove());
        const stage = document.createElement('div'), host = document.createElement('div'), chrome = document.createElement('div');
        stage.className = 't-stage';
        stage.style.cssText = 'position:fixed;left:8px;top:116px;width:344px;height:240px;z-index:99';
        host.style.cssText = 'position:absolute;inset:0';
        chrome.className = 'cam-chrome';
        chrome.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2';
        rings.forEach(([x, y]) => {
            const r = document.createElement('button');
            r.className = 'arov-hotspot';
            r.style.cssText = `position:absolute;left:${x - 20}px;top:${y - 20}px;width:40px;height:40px;padding:0;border:0`;
            host.appendChild(r);
        });
        stage.append(host, chrome); document.body.appendChild(stage);
        const ctl = window.ARDepth.attach({ host, chrome, scene: window.AR_SCENES['hvac-refrigeration-01'].walk_in_cooler, lang: 'el', reduced: false, models: true });
        const until = performance.now() + 20000;
        for (let more = 6; more && performance.now() < until;) {
            ctl.frame(performance.now(), { show: true, pose: null, front, scale: 0.57 });
            await new Promise((ok) => setTimeout(ok, 60));
            if (ctl.state().button) more -= 1;
        }
        const b = chrome.querySelector('.cam-3d-btn'), at = b.getBoundingClientRect(), box = stage.getBoundingClientRect();
        const free = [...host.querySelectorAll('.arov-hotspot')].map((r) => {
            const q = r.getBoundingClientRect();
            return document.elementFromPoint((q.left + q.right) / 2, (q.top + q.bottom) / 2) === r;
        });
        const out = { text: b.textContent, width: at.width, left: at.left - box.left, top: at.top - box.top, below: box.bottom - at.bottom, beside: box.right - at.right, free };
        ctl.destroy();
        return { ...out, left_behind: chrome.className };
    }, { rings, front });

    const cooler = await corner([[191, 19], [84, 25], [266, 91]]);
    expect(cooler.text).toBe('Πάτησε για να δεις σε 3D');
    expect(cooler.width, 'over half the picture').toBeGreaterThan(172);
    expect(cooler.free, 'every ring takes a tap').toEqual([true, true, true]);
    expect([cooler.left, cooler.below], 'the bottom left corner').toEqual([8, 8]);
    expect(cooler.left_behind, 'the next station starts afresh').toBe('cam-chrome');
    const clear = await corner([[251, 135], [176, 128], [30, 200]]);
    expect([clear.left, clear.top], 'no ring under it: its own corner').toEqual([8, 8]);
    // Another role's third clue there, at the foot of the shelves.
    const shelves = await corner([[191, 19], [84, 25], [17, 188]]);
    expect(shelves.free).toEqual([true, true, true]);
    expect([shelves.beside, shelves.below], 'the bottom right corner').toEqual([8, 8]);
    // The Recorder's clues at the condensing unit: a ring reaches into each
    // corner, the second one 12 px beside the button at the bottom left.
    const unit = await corner([[270, 163], [cooler.width + 20, 185], [84, 50]]);
    expect(unit.free, 'the middle of every ring takes a tap').toEqual([true, true, true]);
    expect([unit.left, unit.below], 'the corner that leaves the rings most room').toEqual([8, 8]);
    const all = await corner([[84, 25], [84, 210], [300, 210]]);
    expect([all.left, all.top], 'a ring in every corner: its own').toEqual([8, 8]);
    const open = await corner([[84, 25], [266, 91]], true);
    expect([open.left, open.top], 'while a clue is open the picture is zoomed, and the button stays').toEqual([8, 8]);
});

test('every station\'s 3D room builds, is its printed card straight on, and shows its depth from its rest view', async ({ page, baseURL }) => {
    test.setTimeout(600000);
    await page.goto((baseURL || '') + '/offline.html');
    // A software-drawn test browser is slow by nature: no slow-phone guard here.
    await page.evaluate(() => { window.MARSVET_DEPTH_TEST_FAST = true; });
    for (const f of ['js/camera-ar-config.js', 'js/ar-depth.js', ...SCENE_FILES.map((n) => 'js/ar-scenes/' + n)]) {
        await page.addScriptTag({ url: '/' + f });
    }
    const stations = await page.evaluate(() => {
        const out = [];
        for (const [sid, byScn] of Object.entries(window.AR_SCENES)) {
            for (const [k, e] of Object.entries(byScn)) if (k === e.locationId && e.depth) out.push([sid, k]);
        }
        return out;
    });
    expect(stations.length, 'every station has its room').toBe(30);

    for (const [sid, loc] of stations) {
        const name = sid + '_' + loc;
        const r = await page.evaluate(async ([sid, loc]) => {
            const L = window.ARDepth._logic, scene = window.AR_SCENES[sid][loc];
            const text = await (await fetch(scene.targetImg)).text();
            const art = L.parseArt(text);
            const pl = L.plan(art, scene.depth);
            const out = { problems: pl.problems.slice(), boxes: [] };
            const draw = async (markup) => {
                const img = new Image();
                img.src = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
                await img.decode();
                const c = document.createElement('canvas'); c.width = 1200; c.height = 800;
                c.getContext('2d').drawImage(img, 0, 0, 1200, 800);
                return c;
            };
            for (const l of pl.layers.filter((x) => x.kind === 'part')) {
                const px = (await draw(L.layerSvg(art, l, 1))).getContext('2d').getImageData(0, 0, 1200, 800).data;
                let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
                for (let y = 0; y < 800; y++) for (let x = 0; x < 1200; x++) if (px[(y * 1200 + x) * 4 + 3] > 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
                out.boxes.push({ id: l.id, pad: !!l.pad, extend: !!l.extend, box: l.box, got: { x0, y0, x1, y1 } });
            }
            const host = document.createElement('div');
            host.style.cssText = 'position:absolute;left:0;top:0;width:600px;height:400px';
            document.body.appendChild(host);
            const ctl = window.ARDepth.attach({ host, scene, lang: 'en', reduced: true });
            for (let i = 0; i < 1200 && !(ctl.state().ready || ctl.state().failed); i++) {
                ctl.frame(performance.now(), { show: true, pose: null, front: false, scale: 1 });
                await new Promise((ok) => setTimeout(ok, 25));
            }
            const st = ctl.state();
            out.ready = st.ready; out.failed = st.failed;
            if (st.ready) {
                const half = (c) => {
                    const h = document.createElement('canvas'); h.width = 600; h.height = 400;
                    const g = h.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, 600, 400);
                    return g.getImageData(0, 0, 600, 400).data;
                };
                const a = half(await draw(text)), b = half(ctl._render({ x: 0, y: 0 }, { shade: false }));
                let sum = 0, big = 0;
                for (let i = 0; i < a.length; i += 4) {
                    const e = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
                    sum += e; if (e > 60) big++;
                }
                out.mean = sum / (a.length / 4); out.big = big / (a.length / 4);
                const z = ctl._render({ x: 0, y: 0 }).getContext('2d').getImageData(0, 0, 1200, 800).data;
                const rv = ctl._render(L.REST).getContext('2d').getImageData(0, 0, 1200, 800).data;
                let n = 0;
                for (let i = 0; i < z.length; i += 4) if (Math.abs(z[i] - rv[i]) + Math.abs(z[i + 1] - rv[i + 1]) + Math.abs(z[i + 2] - rv[i + 2]) > 60) n++;
                out.moved = n / (z.length / 4);
            }
            ctl.destroy(); host.remove();
            return out;
        }, [sid, loc]);

        expect(r.problems, `${name}: the plan`).toEqual([]);
        expect(r.failed, `${name}: the room builds`).toBeNull();
        expect(r.ready, `${name}: the room builds`).toBe(true);
        test.info().annotations.push({ type: 'rest', description: `${name}: mean ${r.mean.toFixed(2)}, over 60: ${(r.big * 100).toFixed(3)} %, rest view ${(r.moved * 100).toFixed(1)} %` });
        expect(r.mean, `${name}: straight on, the room is the print`).toBeLessThan(2.5);
        expect(r.big, `${name}: only antialiased edges differ`).toBeLessThan(0.004);
        expect(r.moved, `${name}: held still, the room shows its depth`).toBeGreaterThan(0.1);
        for (const b of r.boxes) {
            const { box, got } = b;
            if (b.pad) {
                expect(box.x >= got.x0 && box.y >= got.y0 && box.x + box.w <= got.x1 + 1 && box.y + box.h <= got.y1 + 1, `${name} ${b.id}: its box inside it`).toBe(true);
                continue;
            }
            const slack = b.extend ? 2 : 1;
            expect(got.x0 >= box.x - 1 && got.y0 >= box.y - 1 && got.x1 <= box.x + box.w + 1 && got.y1 <= box.y + box.h + slack,
                `${name} ${b.id}: drawn ${JSON.stringify(got)} inside its box ${JSON.stringify(box)}`).toBe(true);
        }
    }
});
