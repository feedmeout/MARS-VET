/**
 * The Decide card on a phone.
 *
 * N2: after an answer the feedback opened below the card's own scroll fold,
 * so Continue sat under the card's bottom edge, a thin strip of it showing
 * beside the bottom tab bar. Now the card scrolls itself until Continue is in
 * full view.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const viewer = (role = 'recorder') =>
    `/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=en&role=${role}`;

const waitActive = (page) =>
    page.waitForFunction(
        () => !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
        null, { timeout: 15000 });

test.describe('the Decide card on a phone', () => {
    test.beforeEach(async ({}, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    });

    test('360 x 640: after an answer, Continue is in full view inside the card (N2)', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 640 });
        await page.goto(viewer('recorder'));
        await waitActive(page);
        await page.waitForFunction(
            () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
                && window.decisionSystem.decisionPoints.dp1_diagnosis_priority), null, { timeout: 10000 });
        await page.evaluate(() => window.decisionSystem.triggerDecision('dp1_diagnosis_priority'));
        const card = page.locator('#decision-container');
        await expect(card).toHaveClass(/active/);
        await page.locator('#decision-options .decision-option').first().click();
        await page.locator('.decision-confirm-ok').click();
        await expect(page.locator('#decision-feedback')).toHaveClass(/active/);

        // The card is taller than the screen allows, so it scrolls...
        const fits = await card.evaluate((c) => c.scrollHeight <= c.clientHeight);
        expect(fits, 'the card overflows on a small phone, so the test means something').toBe(false);
        // ...and Continue is brought into full view inside it.
        await expect.poll(() => page.evaluate(() => {
            const c = document.getElementById('decision-container').getBoundingClientRect();
            const b = document.getElementById('decision-continue-btn').getBoundingClientRect();
            return b.top >= c.top - 1 && b.bottom <= c.bottom + 1;
        }), { timeout: 3000 }).toBe(true);
        // The feedback text is still on screen above it.
        const text = await page.evaluate(() => {
            const c = document.getElementById('decision-container').getBoundingClientRect();
            const t = document.getElementById('feedback-text').getBoundingClientRect();
            return t.bottom > c.top && t.top < c.bottom;
        });
        expect(text, 'the feedback is read before Continue').toBe(true);

        await page.locator('#decision-continue-btn').click();
        await expect(card).not.toHaveClass(/active/);
    });
});
