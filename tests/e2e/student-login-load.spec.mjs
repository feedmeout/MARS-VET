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
