/**
 * First-time tour regressions — the three issues found in manual QA:
 *
 *  1. The language step leaves the toggle available above the card.
 *  2. The subject and role step sits beside both selects.
 *  3. The last step is interactive (tap Start to finish) but Start is
 *     disabled until a team code verifies — so the Done button must stay
 *     visible as the guaranteed close.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

// Seeded BEFORE the first load rather than between two of them; see the
// note in writing-prompt.spec.mjs. Two full loads of a page that pulls the
// whole scenario catalogue put the tests within a second of Playwright's 30s
// per-test timeout, so they passed only on an idle machine.
async function openTour(page) {
    await page.addInitScript(() => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
    });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.MarsTour && window.TOUR_STEPS && window.i18nT));
    await page.evaluate(() => {
        window.MarsTour.reset();
        window.MarsTour.start({ steps: window.TOUR_STEPS, t: window.i18nT });
    });
    await expect(page.locator('.ms-tour-tooltip')).toBeVisible();
}

const next = (page) => page.locator('.ms-tour-btn.primary').click();

test('tour: language step is below the visible toggle', async ({ page }) => {
    await openTour(page);
    await next(page); // step 1 → 2

    await expect(page.locator('#language-toggle-btn')).toBeVisible();
    await expect(page.locator('.ms-tour-scrim, .ms-tour-spotlight')).toHaveCount(0);
    await expect(page.locator('.landing-content > .ms-tour-tooltip')).toBeVisible();

    // The toggle sits in the right half of the viewport, not the corner.
    const { tgtLeft, tgtBottom, vw } = await page.evaluate(() => {
        const r = document.querySelector('#language-toggle-btn').getBoundingClientRect();
        return { tgtLeft: r.left, tgtBottom: r.bottom, vw: window.innerWidth };
    });
    expect(tgtLeft).toBeGreaterThan(vw / 2);

    // The whole card follows the toggle.
    const skip = await page.locator('.ms-tour-skip-all').boundingBox();
    expect(skip.y).toBeGreaterThanOrEqual(tgtBottom - 1);
    expect((await page.locator('.ms-tour-tooltip').boundingBox()).y).toBeGreaterThanOrEqual(tgtBottom - 1);
});

test('tour: subject-and-role step precedes both selects', async ({ page }) => {
    await openTour(page);
    await next(page); await next(page); await next(page); // step 1 → 4

    const group = page.locator('.ms-tour-tooltip + .subject-role-group');
    await expect(group.locator('#specialization-select')).toBeVisible();
    await expect(group.locator('#role-select')).toBeVisible();
    const card = await page.locator('.ms-tour-tooltip').boundingBox();
    expect((await group.boundingBox()).y).toBeGreaterThanOrEqual(card.y + card.height - 1);
});

test('tour: last step keeps a visible Done button that closes the tour', async ({ page }) => {
    await openTour(page);
    for (let i = 0; i < 4; i++) await next(page); // step 1 → 5

    // The interactive target genuinely can't be tapped here…
    await expect(page.locator('#start-btn')).toBeDisabled();

    // …so Done must be visible, labelled, and actually close the tour.
    const done = page.locator('.ms-tour-btn.primary');
    await expect(done).toBeVisible();
    await expect(done).toHaveText(/Done|Τέλος/);
    await done.click();
    await expect(page.locator('.ms-tour-tooltip')).toHaveCount(0);
    await expect(page.locator('#language-toggle-btn')).toBeVisible();
});
