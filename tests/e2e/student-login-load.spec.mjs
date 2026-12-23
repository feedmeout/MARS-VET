// A student can sign in before any of the lesson controls download.
import { test, expect, installFakeFirebase } from '../fixtures.mjs';

test('student login leaves the session and report controls to the lesson', async ({ context, page }) => {
    const user = { uid: 'student', email: 'student@example.test', emailVerified: true };
    await installFakeFirebase(context, { user });
    const files = [];
    page.on('request', r => files.push(new URL(r.url()).pathname));
    await page.goto('/student-login.html');
    const start = page.locator('[data-i18n="startLearning"]');
    await expect(start).toBeVisible();
    expect(files.filter(path => /^\/js\/(session-join|ms-states)\.js$/.test(path))).toEqual([]);
    await start.click();
    await page.waitForURL(/\/index\.html/);
    expect(await page.evaluate(() => !!(window.SessionJoin && window.MarsStates))).toBe(true);
});

test('a first sign-in gives the browser a head start on setup without running lesson code', async ({ context, page }) => {
    await installFakeFirebase(context, { user: null });
    await page.goto('/student-login.html');
    const hints = page.locator('link[rel="prefetch"][as="script"]');
    await expect(hints).toHaveCount(0);
    await page.locator('#login-email').fill('student@example.test');
    await page.locator('#login-password').fill('example-password');
    expect(await hints.evaluateAll(links => links.map(l => l.getAttribute('href')).sort()))
        .toEqual(['app.js', 'scenarios-hvac.js', 'scenarios-tourism.js']);
    expect(await page.evaluate(() => !!(window.app || window.SCENARIOS_DATA))).toBe(false);
    await expect(page.locator('#login-btn')).toBeEnabled();
});

for (const mode of ['saveData', 'installed', 'offline']) {
    test(`student login skips setup downloads when ${mode}`, async ({ context, page }) => {
        await installFakeFirebase(context, { user: null });
        await page.addInitScript(mode => {
            const fields = {
                saveData: ['connection', { saveData: true }],
                installed: ['serviceWorker', { controller: {} }],
                offline: ['onLine', false],
            };
            const [key, value] = fields[mode];
            Object.defineProperty(navigator, key, { value, configurable: true });
        }, mode);
        await page.goto('/student-login.html');
        await page.locator('#login-email').fill('student@example.test');
        await expect(page.locator('link[rel="prefetch"]')).toHaveCount(0);
    });
}
