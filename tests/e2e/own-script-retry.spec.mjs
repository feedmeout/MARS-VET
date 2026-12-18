/**
 * A page started without one of its own scripts reloads once.
 *
 * Codex QA of 18 Dec 2026: one start in eleven logged "MVActions is not
 * defined": js/event-actions.js had not run, so its fetch had failed, and
 * every data-on-* control on the page answered nothing. js/boot-watchdog.js
 * now reloads the page once when one of the site's own scripts fails while
 * the page is starting; a session flag, cleared once a load completes, stops
 * a file that is really missing from reloading for ever.
 *
 * Run via:  cd tests && npx playwright test e2e/own-script-retry.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

// The teacher sign-in page: it loads the watchdog and the actions like the
// student pages and, signed out, stays where it is (index.html sends a
// signed-out device on to the login page). No service worker, so every
// request reaches the route below.
test.use({ fakeFirebase: { user: null }, serviceWorkers: 'block' });

/** Each request for js/event-actions.js: the first `failures` fail. */
async function start(page, failures) {
    let tries = 0;
    await page.route('**/js/event-actions.js', (route) => (tries++ < failures ? route.abort('failed') : route.continue()));
    await page.goto('/teacher-login.html', { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    return () => tries;
}

test('the actions script fails once: the page reloads and starts with it', async ({ page }) => {
    const tries = await start(page, 1);
    await page.waitForFunction(() => !!window.MVActions, null, { timeout: 10000 });
    expect(tries()).toBe(2);
    expect(await page.evaluate(() => sessionStorage.getItem('mv-boot-script-retry'))).toBeNull();
});

test('a file that keeps failing reloads the page once, not for ever', async ({ page }) => {
    const tries = await start(page, 99);
    await page.waitForTimeout(2000);
    expect(tries()).toBe(2);
    expect(await page.evaluate(() => !!window.MVActions)).toBe(false);
});

test('a normal start does not reload', async ({ page }) => {
    const tries = await start(page, 0);
    expect(tries()).toBe(1);
    expect(await page.evaluate(() => !!window.MVActions)).toBe(true);
});
