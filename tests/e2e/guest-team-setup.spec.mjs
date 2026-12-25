/**
 * Team Setup as a guest meets it, straight from the login page.
 *
 * Found 25 Dec 2026, by going in as a guest on a phone:
 *  1. The page said "Your teacher will add you to a team." A guest is never
 *     added to one, and the sentence written for guests never showed: the app
 *     asks window.ConsentManager who is there while it starts, and the page
 *     published that object after the app.
 *  2. The subject list was a bare 19-pixel box beside the full-size role list:
 *     the page's styles named the role list only. Students who wait for a team
 *     see the same two lists.
 *
 * Both checks fail without the change.
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

test('a guest reads that no team is needed, and picks subject and role in two equal lists', async ({ page }) => {
    await page.goto('/student-login.html');
    await page.locator('[data-on-click^="continueAsGuest"]').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#landing-screen')).toHaveClass(/active/);

    const info = page.locator('#team-assign-info p');
    await expect(info).toContainText('no team needed');
    await page.evaluate(() => window.app.setLanguage('el'));
    await expect(info).toContainText('δεν χρειάζεσαι ομάδα');

    const look = (id) => page.locator(id).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { width: Math.round(r.width), height: Math.round(r.height), font: getComputedStyle(el).fontSize };
    });
    const subject = await look('#specialization-select');
    expect(subject).toEqual(await look('#role-select'));
    expect(subject.height).toBeGreaterThanOrEqual(44);
});
