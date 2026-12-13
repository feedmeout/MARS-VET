/**
 * First-time tour regressions — the three issues found in manual QA:
 *
 *  1. The language step must spotlight the REAL toggle. The page hides the
 *     floating toggle while the tour runs (it shares the top-right corner
 *     with the Skip pill), so the step re-shows it via a body class
 *     (ms-tour-lang-step) — without that, the spotlight anchored to a
 *     display:none element, i.e. a zero rect at the top-LEFT corner.
 *  2. The "pick your subject and role" step must spotlight BOTH selects
 *     (.subject-role-group), not just the role.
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

// The spotlight animates top/left/width/height for 320ms on every step
// change — geometry must be asserted with a poll, not a one-shot read.
test('tour: language step spotlights the visible toggle, not the 0,0 corner', async ({ page }) => {
    await openTour(page);
    await next(page); // step 1 → 2

    // The toggle is re-shown for the language step…
    await expect(page.locator('#language-toggle-btn')).toBeVisible();

    // …the spotlight hugs it (8px pad on non-square steps)…
    await expect.poll(() => page.evaluate(() => {
        const spot = document.querySelector('.ms-tour-spotlight').getBoundingClientRect();
        const tgt = document.querySelector('#language-toggle-btn').getBoundingClientRect();
        return Math.abs(spot.left + 8 - tgt.left) < 2 && Math.abs(spot.top + 8 - tgt.top) < 2;
    })).toBe(true);

    // …and it sits in the right half of the viewport, not the corner.
    const { tgtLeft, tgtBottom, vw } = await page.evaluate(() => {
        const r = document.querySelector('#language-toggle-btn').getBoundingClientRect();
        return { tgtLeft: r.left, tgtBottom: r.bottom, vw: window.innerWidth };
    });
    expect(tgtLeft).toBeGreaterThan(vw / 2);

    // The Skip pill yields the corner: it sits below the toggle, no overlap.
    const skip = await page.locator('.ms-tour-skip-all').boundingBox();
    expect(skip.y).toBeGreaterThanOrEqual(tgtBottom - 1);
});

test('tour: subject-and-role step spotlights both selects', async ({ page }) => {
    await openTour(page);
    await next(page); await next(page); await next(page); // step 1 → 4

    await expect.poll(() => page.evaluate(() => {
        const spot = document.querySelector('.ms-tour-spotlight').getBoundingClientRect();
        const subj = document.querySelector('#specialization-select').getBoundingClientRect();
        const role = document.querySelector('#role-select').getBoundingClientRect();
        const contains = (o, i) =>
            o.top <= i.top && o.bottom >= i.bottom && o.left <= i.left && o.right >= i.right;
        return contains(spot, subj) && contains(spot, role);
    })).toBe(true);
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
    // teardown also restores the page chrome class
    await expect(page.locator('body.ms-tour-running')).toHaveCount(0);
});
