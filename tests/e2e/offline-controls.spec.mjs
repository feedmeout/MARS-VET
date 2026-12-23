/**
 * The scene has no page scroll. A fixed offline notice can cover Back
 * and the language switch for the whole outage on a narrow phone.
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
