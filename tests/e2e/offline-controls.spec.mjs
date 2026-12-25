/**
 * The scene has no page scroll. A fixed offline notice can cover Back
 * and the language switch for the whole outage on a narrow phone. The notice
 * of a new version lay over More, Decide and, at 360 x 640, the open clue's
 * answers, until it was closed; it stands in the findings panel now
 * (js/offline-manager.js; its test fails against the unmodified tree).
 */
import { test, expect } from '../fixtures.mjs';

test.use({ serviceWorkers: 'block' });

test('a student can leave the scene while the offline notice is up', async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=el',
        { waitUntil: 'domcontentloaded' });
    await context.setOffline(true);
    const notice = page.locator('#offline-indicator');
    await expect(notice).toBeVisible();
    for (const [width, height] of [[360, 740], [740, 360]]) {
        await page.setViewportSize({ width, height });
        const bottom = await notice.evaluate(el => el.getBoundingClientRect().bottom);
        for (const id of ['#back-btn', '#lang-toggle']) {
            const control = page.locator(id);
            expect((await control.boundingBox()).y, id).toBeGreaterThanOrEqual(bottom);
        }
        await page.locator('#back-btn').click({ trial: true });
        await expect(page.locator('#decide-btn')).toBeInViewport();
    }
    await context.setOffline(false);
    await expect(notice).toBeHidden();
});

test('the notice of a new version leaves the clue, More and Decide free', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&role=navigator&lang=el',
        { waitUntil: 'domcontentloaded' });
    await page.locator('.arov-hotspot').first().waitFor();
    await page.evaluate(() => window.OfflineManager.showUpdateAvailable());
    const notice = page.locator('.update-notification');
    for (const [width, height] of [[360, 640], [390, 844], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await expect(notice).toBeVisible();
        const box = await notice.boundingBox();
        expect(box.x, `${width}: inside the page`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${width}: inside the page`).toBeLessThanOrEqual(width);
        for (const id of ['#back-btn', '#more-btn', '#decide-btn']) await page.locator(id).click({ trial: true });
        await page.locator('.arov-hotspot').first().click();
        await page.locator('#fd-opts .fd-opt').last().click({ trial: true });
    }
    await notice.locator('button').last().click();
    await expect(notice).toHaveCount(0);
});
