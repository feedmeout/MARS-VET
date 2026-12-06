/**
 * Lively clues at every station (js/ar-lively.js; owner's go-ahead of
 * 28 November 2026, the LIVELY-ALL seam). Each station's scene config has a
 * `lively` block; here every one is run in a plain page, over its card's own
 * art, without the camera (tests/e2e/camera-ar.spec.mjs runs a Week 0 and a
 * regular station through the camera as a student sees them):
 *   - every lively clue gets its effect, and every effect shows;
 *   - it moves (the effects are drawn again over time);
 *   - in Greek the same effects build, with their texts;
 *   - under reduced motion every effect holds a still pose.
 * The placement of each effect on its printed item was checked by eye when
 * the blocks were written; tests/unit/ar-lively.test.mjs keeps every effect
 * on the card. One page, every station in turn.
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

test('every station\'s lively clues attach, show and move; in Greek too; still under reduced motion', async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto((baseURL || '') + '/offline.html');
    for (const f of ['js/ar-lively.js', ...SCENE_FILES.map((n) => 'js/ar-scenes/' + n)]) await page.addScriptTag({ url: '/' + f });
    const stations = await page.evaluate(() => {
        const out = [];
        for (const [sid, byScn] of Object.entries(window.AR_SCENES)) {
            for (const [k, e] of Object.entries(byScn)) if (k === e.locationId) out.push([sid, k]);
        }
        return out;
    });
    expect(stations.length).toBe(30);
    const rows = [];
    for (const [sid, loc] of stations) {
        const row = await page.evaluate(async ([sid, loc]) => {
            const e = window.AR_SCENES[sid][loc];
            const NS = 'http://www.w3.org/2000/svg';
            document.body.innerHTML = '';
            document.body.style.margin = '0';
            const box = document.createElement('div');
            box.style.cssText = 'position:absolute;left:0;top:0;width:1200px;height:800px;overflow:hidden';
            const img = document.createElement('img');
            img.src = '/' + e.targetImg;
            img.style.cssText = 'position:absolute;left:0;top:0;width:1200px;height:800px';
            box.appendChild(img);
            document.body.appendChild(box);
            await img.decode();
            const run = async ({ reduced = false, lang = 'en', keep = false } = {}) => {
                const vec = document.createElementNS(NS, 'svg');
                vec.setAttribute('viewBox', '0 0 1200 800');
                vec.setAttribute('width', '1200'); vec.setAttribute('height', '800');
                vec.style.cssText = 'position:absolute;left:0;top:0';
                box.appendChild(vec);
                const faults = Object.entries(e.visuals || {}).map(([id, v], n) => ({ id, n, observed: v.observed, reading: v.reading, mark: v.mark, dom: {} }));
                const ctl = window.ARLively.attach({ scene: e, faults, vec, reduced, lang });
                if (!ctl) { vec.remove(); return null; }
                const t0 = performance.now();
                let early = null;
                await new Promise((res) => {
                    (function frame() {
                        ctl.scene();
                        faults.forEach((f) => ctl.fault(f, 1));
                        const t = performance.now() - t0;
                        if (early === null && t > 300) early = vec.innerHTML;
                        if (t < 1800) requestAnimationFrame(frame); else res();
                    })();
                });
                const effects = [...vec.querySelectorAll('.arov-lv-over > g')];
                const r = {
                    kinds: ctl.kinds.length,
                    effects: effects.length,
                    shown: effects.filter((g) => +(g.getAttribute('opacity') || 0) > 0).length,
                    moved: early !== vec.innerHTML,
                    texts: [...vec.querySelectorAll('.arov-lv-over text')].map((t) => t.textContent).filter(Boolean),
                    scene: (e.lively.fans || []).length + (e.lively.glows || []).length + (e.lively.clocks || []).length,
                    sceneParts: vec.querySelectorAll('.arov-lv-under > g').length
                };
                if (!keep) { ctl.destroy(); vec.remove(); }
                return r;
            };
            const el = await run({ lang: 'el' });
            const still = await run({ reduced: true });
            const en = await run({ keep: true });
            return { key: sid + '_' + loc, visuals: Object.keys(e.lively && e.lively.visuals || {}).length, students: !!(e.lively && e.lively.students), en, el, still };
        }, [sid, loc]);
        // The card with its effects running, for review.
        await testInfo.attach(row.key, { body: await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 800 } }), contentType: 'image/png' });
        rows.push(row);
    }
    for (const r of rows) {
        expect(r.en, r.key + ': a lively block').not.toBeNull();
        expect(r.students, r.key + ': opened to students').toBe(true);
        expect(r.en.kinds, r.key + ': an effect for each lively clue').toBe(r.visuals);
        expect(r.en.effects, r.key + ': each drawn').toBe(r.visuals);
        expect(r.en.shown, r.key + ': every effect shows').toBe(r.en.effects);
        expect(r.en.sceneParts, r.key + ': the card\'s own lights, fans and clocks').toBe(r.en.scene);
        expect(r.en.moved, r.key + ': it moves').toBe(true);
        expect(r.el.kinds, r.key + ': in Greek too').toBe(r.visuals);
        expect(r.el.texts.length, r.key + ': the same texts in Greek').toBe(r.en.texts.length);
        expect(r.still.kinds, r.key + ': under reduced motion too').toBe(r.visuals);
        expect(r.still.moved, r.key + ': and still').toBe(false);
    }
    expect(errors).toEqual([]);
});
