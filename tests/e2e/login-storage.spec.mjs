// The login handoff needs the entry flag and a guest needs the consent
// decision. Stay on the same screen and explain how to retry if either fails.
import { test, expect, installFakeFirebase } from '../fixtures.mjs';

for (const mode of ['guest', 'student', 'blocked']) {
    test(`student login explains unavailable storage (${mode})`, async ({ page, context }) => {
        const signedIn = mode === 'student';
        const user = signedIn ? { uid: 'student', email: 'student@example.test', emailVerified: true } : null;
        await installFakeFirebase(context, { user });
        await page.goto('/student-login.html');
        const entry = page.locator(signedIn ? '[data-i18n="startLearning"]' : '[data-i18n="continueAsGuest"]');
        await expect(entry).toBeVisible();
        await page.evaluate((mode) => {
            if (mode === 'blocked') {
                for (const name of ['sessionStorage', 'localStorage']) {
                    Object.defineProperty(window, name, { get() { throw new DOMException('Blocked', 'SecurityError'); } });
                }
                return;
            }
            const full = mode === 'guest' ? localStorage : sessionStorage;
            const set = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                if (this === full) throw new DOMException('Full', 'QuotaExceededError');
                return set.call(this, key, value);
            };
        }, mode);
        if (mode === 'blocked') await page.locator('[data-lang="el"]').click();
        await entry.click();
        await expect(page.locator('#alert')).toContainText(mode === 'blocked' ? 'χώρο' : 'space', { timeout: 2500 });
        await expect(entry).toBeVisible();
    });
}
