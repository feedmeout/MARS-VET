/** Work through the student screens with the keyboard, including the first focus stop. */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

test('leaving consent opens Team Setup at the top and the student can revisit the choice', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/index.html');
    const decline = page.locator('#consent-decline-btn');
    await decline.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(decline).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Continue without the research' }).press('Enter');
    const heading = page.locator('#landing-screen h2');
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.locator('#grant-consent-btn').press('Enter');
    await expect(page.locator('#consent-screen h1')).toBeFocused();
    await expect(page.locator('#consent-screen h1')).toBeInViewport();
    await page.locator('#consent-data-collection').check();
    await page.locator('#consent-anonymized-publication').check();
    await page.locator('#consent-accept-btn').press('Enter');
    await page.getByRole('button', { name: 'Skip tour' }).press('Enter');
    await expect(heading).toBeFocused();
});

test('the consent caption follows the language without repeating the heading to a screen reader', async ({ page }) => {
    await page.goto('/index.html');
    const header = page.locator('.consent-header');
    const lang = page.locator('#language-toggle-btn');
    for (const [code, caption] of [['en', 'Research consent'], ['el', 'Συναίνεση για την έρευνα']]) {
        await lang.locator(`[data-lang="${code}"]`).click();
        await expect(header).toContainText(caption);
        expect(await header.ariaSnapshot()).not.toContain(caption);
    }
});

test('the first Tab reveals the skip link and Enter moves focus to the app', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/index.html');
    const skip = page.locator('a[href="#app"]');
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    expect(box.width).toBeGreaterThan(24);
    await expect(skip).toHaveCSS('clip', 'auto');
    await expect(skip).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
});
