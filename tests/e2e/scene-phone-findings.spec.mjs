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
 *
 * The AR view tidied the same day (owner's decision): the strip under the
 * header went (its count sits over the station's name, its Next is on the
 * station page), the findings panel lost its header row, the bar is More,
 * the camera and Decide, the guide's lines arrive folded, and the scene's
 * caption is off. On the iPhone the card now fits the panel as it is. A
 * phone held sideways shows the scene and the panel side by side: stacked,
 * the scene was a strip 24 px tall.
 *
 * The owner's test of 7 Dec 2026 (reading load): a character's box sat over
 * a clue's card over the scene. Station Info, Characters and a character's
 * line now open one at a time in the findings panel's place, under the
 * scene, and closing one brings the findings back. (Vocabulary did too until
 * 8 Dec 2026, when it went from the AR view: the station page's Words list
 * and the writing page's word bank carry the same words.)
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
        const bar = await page.locator('.bottom-controls .control-btn:visible')
            .evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), h: r.height }; }));
        // More, Decide, and the camera where the station can use it.
        expect(bar.length).toBeGreaterThanOrEqual(2);
        expect(bar.length).toBeLessThanOrEqual(3);
        expect(new Set(bar.map((b) => b.top)).size, 'one row').toBe(1);
        for (const b of bar) expect(b.h, '44 px to a finger').toBeGreaterThanOrEqual(44);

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

    test('393 x 696, the demo: a quiet entry (the guide folded, no strip, no caption, no notice) and the card fits the panel as it is', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=en');
        await waitActive(page);
        await page.waitForFunction(() => !!document.querySelector('#cam-guide-dock .gd-bubble'), null, { timeout: 15000 });
        await expect(page.locator('#cam-guide-dock .gd-bubble'), 'the line arrives folded').not.toHaveClass(/gd-open/);
        await expect(page.locator('#observation-tracker')).toHaveCount(0);
        await expect(page.locator('.fd-band-h')).toHaveCount(0);
        await expect(page.locator('.arov-guide'), 'no caption over the scene').toBeHidden();
        await expect(page.locator('#sv-share-chip.show')).toHaveCount(0);
        await expect(page.locator('#obs-count')).toHaveText('Findings 0/3');
        await expect(page.locator('#location-badge')).toHaveText('Station 1/2');

        await page.locator('.arov-hotspot').filter({ has: page.locator('.dot', { hasText: /^2$/ }) }).first().click();
        await expect(page.locator('#fd-opts .fd-opt')).toHaveCount(2);
        const fit = await page.evaluate(() => {
            const main = document.querySelector('.fd-main');
            return { h: main.getBoundingClientRect().height, scrolled: main.scrollTop,
                tight: document.getElementById('inspection-findings').classList.contains('fd-tight') };
        });
        // 120 px under the strip and the panel's header row, before.
        expect(fit.h, 'the room for the card').toBeGreaterThan(180);
        expect(fit.tight, 'the card fits as it is').toBe(false);
        expect(fit.scrolled, 'and needs no scroll').toBe(0);
    });

    test('393 x 696: More opens Station Info and Characters over the bar; a row opens its panel; Escape or a tap elsewhere closes it', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-x1&location=0&role=narrator&lang=en');
        await waitActive(page);
        const more = page.locator('#more-btn');
        const menu = page.locator('#more-menu');
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'true');
        const rows = menu.locator('button');
        await expect(rows).toHaveText(['Station Info', 'Characters']);
        await expect(rows.first()).toBeFocused();
        const at = await page.evaluate(() => {
            const m = document.getElementById('more-menu').getBoundingClientRect();
            const b = document.querySelector('.bottom-controls').getBoundingClientRect();
            return { bottom: m.bottom, barTop: b.top, left: m.left, right: m.right,
                rows: [...document.querySelectorAll('#more-menu button')].map((r) => r.getBoundingClientRect().height) };
        });
        expect(at.bottom, 'over the bar').toBeLessThanOrEqual(at.barTop);
        expect(at.left).toBeGreaterThanOrEqual(0);
        expect(at.right).toBeLessThanOrEqual(393);
        for (const h of at.rows) expect(h, '44 px to a finger').toBeGreaterThanOrEqual(44);

        await rows.nth(1).click();
        await expect(menu).toBeHidden();
        await expect(page.locator('#agents-panel')).toHaveClass(/active/);
        await page.keyboard.press('Escape');
        await expect(page.locator('#agents-panel')).not.toHaveClass(/active/);
        await expect(more, 'focus back on More').toBeFocused();

        await more.click();
        await rows.first().click();
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        await page.locator('#ar-info-panel .dialogue-close').click();
        await expect(page.locator('#ar-info-panel')).not.toHaveClass(/active/);

        await more.click();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await more.click();
        await page.locator('#location-title').click();
        await expect(menu, 'a tap elsewhere').toBeHidden();
    });
    test('393 x 696: one layer at a time, in the findings panel\'s place: Station Info, Characters and a character\'s line never cover the scene, and closing one brings the findings back', async ({ page }) => {
        await page.addInitScript(() => { try { sessionStorage.setItem('marsvet-demo-mode', '1'); } catch (e) {} });
        await page.goto('/scene-viewer.html?scenario=tourism-01&location=0&role=narrator&lang=en');
        await waitActive(page);
        const box = (sel) => page.evaluate((s) => {
            const el = document.querySelector(s);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, h: r.height };
        }, sel);
        const scene = await box('#scene-image-wrapper');
        const panel = await box('#inspection-findings');
        const findings = page.locator('#inspection-findings');
        const inPanel = async (sel) => {
            const b = await box(sel);
            expect(b.h, sel + ' is open').toBeGreaterThan(80);
            expect(b.top, sel + ' starts in the panel').toBeGreaterThanOrEqual(panel.top - 1);
            expect(b.bottom, sel + ' ends in the panel').toBeLessThanOrEqual(panel.bottom + 1);
            expect(b.top, sel + ' is under the scene').toBeGreaterThanOrEqual(scene.bottom - 1);
        };
        const more = page.locator('#more-btn');
        const rows = page.locator('#more-menu button');

        await more.click();
        await rows.nth(0).click();
        await expect(page.locator('#ar-info-panel')).toHaveClass(/active/);
        await expect(findings).toHaveClass(/has-layer/);
        await expect(page.locator('.fd-main')).toBeHidden();
        await inPanel('#ar-info-panel');

        // Characters replaces Station Info: one layer, the station's own
        // characters, each a name and a job with no bio.
        await more.click();
        await rows.nth(1).click();
        await expect(page.locator('#agents-panel')).toHaveClass(/active/);
        await expect(page.locator('#ar-info-panel')).not.toHaveClass(/active/);
        await inPanel('#agents-panel');
        const cards = page.locator('#agents-list > *');
        const expected = await page.evaluate(() => {
            const all = [];
            for (const k in window.SCENARIOS_DATA) for (const s of (window.SCENARIOS_DATA[k].scenarios || [])) if (s.id === 'tourism-01') all.push(s);
            const s = all[0];
            const here = s.locations[0].id;
            return s.characters.filter((c) => !(Array.isArray(c.stations) && c.stations.length && c.stations.indexOf(here) === -1)).length;
        });
        await expect(cards).toHaveCount(expected);
        expect(await page.locator('#agents-list p').count(), 'no bio on a card').toBe(0);

        // A character says one line, in the same place.
        await cards.first().click();
        await expect(page.locator('#dialogue-container')).toHaveClass(/active/);
        await expect(page.locator('#agents-panel')).not.toHaveClass(/active/);
        await inPanel('#dialogue-container');
        await expect.poll(async () => (await page.locator('#dialogue-text').innerText()).trim().split(/\s+/).length,
            { message: 'the whole line, typed out', timeout: 8000 }).toBeGreaterThan(5);
        await page.waitForTimeout(2500);
        const said = (await page.locator('#dialogue-text').innerText()).trim();
        expect(said.split(/\s+/).length, said).toBeLessThanOrEqual(15);

        // Closing it brings the findings back.
        await page.locator('#dialogue-container .dialogue-close').click();
        await expect(findings).not.toHaveClass(/has-layer/);
        await expect(page.locator('.fd-main')).toBeVisible();
    });
});

test.describe('the scene on a phone held sideways', () => {
    test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the device is set here');
    });

    test('844 x 390: the scene and the findings panel side by side, the scene as tall as its row', async ({ page }) => {
        await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=en&role=navigator');
        await waitActive(page);
        const box = (sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        const scene = await box('#scene-container');
        const pic = await box('#scene-image-wrapper');
        const panel = await box('#inspection-findings');
        expect(panel.x, 'the panel beside the scene').toBeGreaterThanOrEqual(scene.x + scene.w - 1);
        expect(Math.abs(panel.y - scene.y), 'on the same row').toBeLessThan(2);
        // Stacked under the strip, the scene was 24 px tall.
        expect(pic.h, 'the scene as tall as its row').toBeGreaterThan(scene.h - 2);
        expect(Math.abs(pic.w / pic.h - 1.5), 'still 3:2').toBeLessThan(0.02);
        expect(pic.x + pic.w).toBeLessThanOrEqual(scene.x + scene.w + 1);
    });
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
