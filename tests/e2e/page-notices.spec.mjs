/** Update actions belong in the tab order only while there is an update. */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: true });

for (const path of ['hub', 'student-progress']) {
    test(`${path} skips the hidden update and fits its actions at double text size`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.addInitScript(() => localStorage.setItem('marsvet_language', 'el'));
        await page.goto('/' + path + '.html');
        const banner = page.locator('#update-banner');
        await expect(banner).toBeHidden();
        await page.keyboard.press('Tab');
        await expect(page.locator(path === 'hub' ? '#teacher-school-btn' : '.header-back')).toBeFocused();
        await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
        await banner.evaluate(el => el.classList.add('show'));
        await expect(banner).toBeVisible();
        await banner.scrollIntoViewIfNeeded();
        const refresh = banner.locator('.update-banner-btn');
        const close = banner.locator('.update-banner-close');
        await expect(refresh).toBeInViewport({ ratio: 0.99 });
        await expect(close).toBeInViewport({ ratio: 0.99 });
        await refresh.focus();
        await page.keyboard.press('Tab');
        await expect(close).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(banner).toBeHidden();
    });
}
