/**
 * The scene viewer's findings panel on a phone and on a desktop (user test of
 * 3 Dec 2026, round 2).
 *
 * R10: on a 390 px phone in Greek the bottom bar wrapped to two rows and the
 * third word of a finding sat under the findings panel's bottom edge. Now the
 * bar stays on one row and the panel scrolls the step to act on into view.
 *
 * R15: on a 1280 x 800 desktop the scene was a 425 x 285 picture with half
 * the screen an empty findings panel under it. Now the two sit side by side,
 * about 60/40, the picture as large as its column allows.
 *
 * The owner's test of 7 Dec 2026: in Safari on an iPhone the open card's
 * question sat out of sight under the guide's slot while its two calls
 * showed. Now the question stays in view with its calls, and a panel too
 * short for its card tightens (.fd-tight).
 */
import { test, expect } from '../fixtures.mjs';

const TRAINING = (lang) => `/scene-viewer.html?scenario=week0-ministry-01&location=0&lang=${lang}&role=navigator`;

const waitActive = (page) =>
    page.waitForFunction(
        () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
        null, { timeout: 15000 });

/** Click the right call on the open card, found from the scene's own data. */
async function makeRightCall(page) {
    const label = await page.evaluate(() => {
        const q = (document.getElementById('fd-q') || {}).textContent || '';
        const scenes = window.AR_SCENES || {};
        for (const sid in scenes) for (const lk in scenes[sid]) {
            const vis = (scenes[sid][lk] && scenes[sid][lk].visuals) || {};
            for (const id in vis) {
                const j = vis[id].judge;
                if (!j || !j.q) continue;
                if (q === j.q.en || q === j.q.el) {
                    const ok = j.opts.find((o) => o.ok);
                    return [ok.label.en, ok.label.el];
                }
            }
        }
        return null;
    });
    expect(label).not.toBeNull();
    const opt = page.locator('#fd-opts .fd-opt').filter({ hasText: new RegExp('^(' + label.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$') });
    await opt.first().click();
}

test.describe('findings panel on a phone', () => {
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    });

    test('Greek, 390 px: the bottom bar is one row and all three words of a finding are in view (R10)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(TRAINING('el'));
        await waitActive(page);
        const tops = await page.locator('.bottom-controls .control-btn')
            .evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
        expect(tops.length).toBe(5);
        expect(new Set(tops).size, 'one row').toBe(1);

        await page.locator('.arov-hotspot').first().click();
        await expect(page.locator('#fd-opts .fd-opt').first()).toBeVisible();
        await makeRightCall(page);
        const words = page.locator('#fd-build .fd-word');
        await expect(words).toHaveCount(3);
        const outside = await page.evaluate(() => {
            const m = document.querySelector('.fd-main').getBoundingClientRect();
            return [...document.querySelectorAll('#fd-build .fd-word')]
                .filter((b) => { const r = b.getBoundingClientRect(); return r.top < m.top - 1 || r.bottom > m.bottom + 1; })
                .map((b) => b.textContent);
        });
        expect(outside, 'every word inside the panel').toEqual([]);
    });
});

// The owner's test of 7 Dec 2026: in Safari on an iPhone (393 x 696 of page
// with the browser's bars, the demo's bar on top) the panel scrolled the two
// calls into view and the question went up under the guide's slot. A touch
// screen, as there: its 44 px targets take more of the panel.
test.describe('findings panel on an iPhone in Safari', () => {
    test.use({ viewport: { width: 393, height: 696 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the device is set here');
    });

    for (const lang of ['en', 'el']) {
        test(`393 x 696, the demo, ${lang}: the open card's question and both calls are in the panel`, async ({ page }) => {
            await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
            await page.goto(`/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=${lang}`);
            await waitActive(page);
            // As on the phone: the guide's line has arrived in its slot first.
            await page.waitForFunction(() => !!document.querySelector('#cam-guide-dock .gd-bubble'), null, { timeout: 15000 });
            await page.locator('.arov-hotspot').filter({ has: page.locator('.dot', { hasText: /^2$/ }) }).first().click();
            await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
            const seen = await page.evaluate(() => {
                const m = document.querySelector('.fd-main').getBoundingClientRect();
                const inside = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= m.top - 1 && r.bottom <= m.bottom + 1; };
                return {
                    question: (document.getElementById('fd-q').textContent || '').trim().length > 0 && inside(document.getElementById('fd-q')),
                    calls: [...document.querySelectorAll('#fd-opts .fd-opt')].map(inside),
                };
            });
            expect(seen.question, 'the question').toBe(true);
            expect(seen.calls, 'both calls').toEqual([true, true]);
        });
    }
});

test.describe('the scene on a desktop', () => {
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    });

    test('1280 x 800: the scene and the findings panel side by side, the scene filling its column (R15)', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=en&role=navigator');
        await waitActive(page);
        const box = (sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        const scene = await box('#scene-container');
        const pic = await box('#scene-image-wrapper');
        const panel = await box('#inspection-findings');
        // Stacked, the picture was about 425 x 285 with an empty panel under it.
        expect(panel.x, 'the panel beside the scene').toBeGreaterThanOrEqual(scene.x + scene.w - 1);
        expect(Math.abs(panel.y - scene.y), 'on the same row').toBeLessThan(2);
        expect(scene.w / 1280, 'about 60 % of the width').toBeGreaterThan(0.55);
        expect(pic.w, 'the picture as wide as its column').toBeGreaterThan(scene.w - 2);
        expect(Math.abs(pic.w / pic.h - 1.5), 'still 3:2').toBeLessThan(0.02);
        expect(pic.y + pic.h).toBeLessThanOrEqual(scene.y + scene.h + 1);
    });
});
