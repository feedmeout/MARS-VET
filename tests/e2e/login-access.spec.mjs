/** Replacing the sign-in form hides the link the keyboard user just followed. */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

test('student account links leave room for a finger when they wrap', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/student-login.html');
    for (const lang of ['el', 'en']) {
        await page.locator(`button[data-lang="${lang}"]`).click();
        const sizes = await page.locator('.login-links a').evaluateAll(links =>
            links.map(link => link.getBoundingClientRect().height));
        expect(sizes).toHaveLength(2);
        for (const height of sizes) expect(height).toBeGreaterThanOrEqual(24);
    }
});

for (const who of ['student', 'teacher']) {
    test(`${who} sign-in keeps focus in each new screen, in either language`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`/${who}-login.html`);
        const follow = async (target) => {
            const link = page.locator(`.screen.active a[data-on-click*="'${target}-screen'"]`);
            await link.focus();
            await page.keyboard.press('Enter');
            await expect(page.locator(`#${target}-screen`)).toBeVisible();
        };
        for (const lang of ['en', 'el']) {
            await page.locator(`button[data-lang="${lang}"]`).click();
            await follow('register');
            await expect(page.locator('#register-name')).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(page.locator('#register-email')).toBeFocused();
            await follow('login');
            await expect(page.locator('#login-email')).toBeFocused();
            await follow('reset');
            await expect(page.locator('#reset-email')).toBeFocused();
            await expect(page.locator('#reset-email')).toHaveAccessibleDescription(/.+/);
            await follow('login');
            await expect(page.locator('#login-email')).toBeFocused();
        }
    });
}
