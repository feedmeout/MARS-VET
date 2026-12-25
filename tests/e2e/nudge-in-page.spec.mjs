/**
 * A coaching nudge or a teacher's hint stands in the page under the
 * screen's header, never over it (one layer at a time: no overlapping layers
 * of sub-windows).
 *
 * The notice (CollabUI.showNudge, js/collaboration-ui.js) must not be fixed over the
 * top of the screen, where on the station page it would cover the back button, the
 * lesson clock and the language switch. It stands right under the
 * active screen's header and pushes the page down. A teacher's hint that
 * arrives while the student is further down the page is scrolled into view;
 * a coaching nudge then is not shown, and so not counted as delivered, as
 * the AR view's own nudge is not while a panel covers its place (PR #12).
 */
import { test, expect } from '../fixtures.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

async function station(page) {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible({ timeout: 20_000 });
    await page.selectOption('#role-select', 'narrator');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card[data-scenario-id="tourism-x1"]').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await page.waitForFunction(() => !!(window.CollabUI && typeof window.CollabUI.showNudge === 'function'));
}

test('the nudge stands under the station header and covers nothing', async ({ page }) => {
    await station(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => window.CollabUI.showNudge('Remember, each person witnessed a different moment. Share what you saw!', 'suggestion'));
    const nudge = page.locator('#living-story-nudge-notification');
    await expect(nudge).toBeVisible();
    await expect(nudge).not.toHaveCSS('position', 'fixed');
    const place = await page.evaluate(() => {
        const n = document.getElementById('living-story-nudge-notification');
        const h = document.querySelector('#ar-screen > [role="banner"]');
        const hr = h.getBoundingClientRect();
        const nr = n.getBoundingClientRect();
        // What a finger on the header's back button and on its middle meets.
        const hit = [[hr.left + 30, hr.top + hr.height / 2], [hr.left + hr.width / 2, hr.top + 20]]
            .map(([x, y]) => document.elementFromPoint(x, y))
            .map((el) => !!el && h.contains(el));
        return { follows: n.previousElementSibling === h, below: nr.top >= hr.bottom - 1, hit };
    });
    expect(place.follows, 'right after the header').toBe(true);
    expect(place.below, 'under the header').toBe(true);
    expect(place.hit, 'the header is not covered').toEqual([true, true]);
});

test('a teacher\'s hint further down the page is brought into view', async ({ page }) => {
    await station(page);
    await page.evaluate(() => window.scrollTo(0, 1200));
    await page.evaluate(() => window.app._showTeacherHint('Look again at the folio for Room 305: what does the total include?', 'suggestion'));
    const nudge = page.locator('#living-story-nudge-notification');
    await expect(nudge).toBeInViewport();
    await expect(nudge).toContainText('Room 305');
});

test('a teacher\'s message goes along when the screen changes; a coaching nudge stays with its page', async ({ page }) => {
    await station(page);
    const nudge = page.locator('#living-story-nudge-notification');
    // As a page opens after the AR view: the message comes first, the station a moment later.
    await page.evaluate(() => { window.app.showScreen('scenario-screen'); window.app._showTeacherHint('Look again at the folio', 'suggestion'); });
    await expect(nudge).toBeVisible();
    await page.evaluate(() => window.app.showScreen('ar-screen'));
    await expect(nudge).toBeInViewport();
    expect(await nudge.evaluate((n) => n.previousElementSibling === document.querySelector('#ar-screen > [role="banner"]')), 'under the new screen\'s header').toBe(true);
    await nudge.getByRole('button').click();
    await page.evaluate(() => { window.CollabUI.showNudge('Share what you saw!', 'suggestion'); window.app.showScreen('scenario-screen'); });
    await expect(nudge).toBeHidden();
});

test('a coaching nudge waits while the student is further down the page', async ({ page }) => {
    await station(page);
    await page.evaluate(() => window.scrollTo(0, 1200));
    const delivered = await page.evaluate(() => {
        const detail = { nudge: { text: 'Remember, each person witnessed a different moment.', type: 'suggestion' } };
        document.dispatchEvent(new CustomEvent('living-story-nudge', { detail }));
        return detail.delivered === true;
    });
    expect(delivered, 'not counted as delivered').toBe(false);
    await expect(page.locator('#living-story-nudge-notification')).toHaveCount(0);
    // Back at the top of the page it is shown, and counted.
    await page.evaluate(() => window.scrollTo(0, 0));
    const shown = await page.evaluate(() => {
        const detail = { nudge: { text: 'Remember, each person witnessed a different moment.', type: 'suggestion' } };
        document.dispatchEvent(new CustomEvent('living-story-nudge', { detail }));
        return detail.delivered === true;
    });
    expect(shown).toBe(true);
    await expect(page.locator('#living-story-nudge-notification')).toBeVisible();
});
