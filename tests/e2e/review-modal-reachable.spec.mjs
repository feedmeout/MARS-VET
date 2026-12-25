/**
 * The pre-submit review follows the Submit bar and keeps both actions reachable.
 *
 * The checks are layout assertions, so they need a real browser: the unit test in
 * tests/unit/review-modal-reachable.test.mjs pins the CSS contract on every
 * PR, and the spec proves the contract actually produces a reachable button.
 *
 * Run via:  cd tests && BASE_URL=http://127.0.0.1:5050 npx playwright test \
 *               --project=chromium review-modal-reachable
 */

import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

// A small phone held sideways. The audit's repro; also roughly what a
// student sees after pinch-zooming a 640px-tall screen.
const LANDSCAPE_PHONE = { width: 720, height: 320 };

/** The three-item checklist app.js really passes (app.js ~7272-7298). */
const REAL_CHECKLIST = [
    { ok: true, label: 'Every station has a report' },
    { ok: true, label: 'Your team agreed on the findings' },
    { ok: false, label: 'Two teammates still editing', note: 'optional' },
];

/** A checklist long enough that the dialog cannot fit a short viewport. */
const LONG_CHECKLIST = Array.from({ length: 14 }, (_, i) => ({
    ok: i % 3 !== 0,
    label: `Checklist row ${i + 1} — a label long enough to wrap onto a second line`,
    note: 'note',
}));

/**
 * Open the review section directly. Driving the whole writing task to its
 * submit button would need auth, a team and a scenario; the dialog under
 * test is a pure MarsStates entry point, and app.js reaches it through
 * exactly the call openReview() makes.
 */
async function openReview(page, checklist, meta) {
    await page.goto('/');
    await page.waitForFunction(() => !!(window.MarsStates && window.MarsStates.showSubmitReview));
    await page.evaluate(([rows, metaRows]) => {
        document.querySelector('.screen.active')?.classList.remove('active');
        document.getElementById('writing-screen').classList.add('active');
        window.__reviewOutcome = null;
        window.MarsStates.showSubmitReview({ checklist: rows, meta: metaRows })
            .then((r) => { window.__reviewOutcome = r; });
    }, [checklist, meta || []]);
    await page.locator('.ms-submit-review').waitFor({ state: 'visible' });
}

/** True when the element's box lies entirely inside the viewport. */
async function fullyInViewport(page, selector) {
    const box = await page.locator(selector).boundingBox();
    const view = page.viewportSize();
    if (!box) return { ok: false, box, view };
    return {
        ok: box.y >= 0 && box.x >= 0 &&
            box.y + box.height <= view.height &&
            box.x + box.width <= view.width,
        box,
        view,
    };
}

test.describe('the submit action stays reachable', () => {
    test.use({ viewport: LANDSCAPE_PHONE });

    test('the real checklist: Submit is on-screen and actually submits', async ({ page }) => {
        await openReview(page, REAL_CHECKLIST);

        await expect(page.locator('.ms-submit-review h3')).toBeFocused();
        const seen = await fullyInViewport(page, '.ms-review-submit');
        expect(seen.ok, `submit button at ${JSON.stringify(seen.box)} in ${JSON.stringify(seen.view)}`)
            .toBe(true);

        // Reachable is not the same as clickable — a scrim or a clipped
        // parent can still swallow the tap.
        await page.locator('.ms-review-submit').click({ timeout: 5000 });
        await expect.poll(() => page.evaluate(() => window.__reviewOutcome)).toBe('submit');
    });

    test('a checklist far taller than the screen still shows the footer', async ({ page }) => {
        // The sharp case. Before the fix the dialog grew to its content
        // height and the footer sat below the fold with nothing to scroll.
        await openReview(page, LONG_CHECKLIST, [
            { label: 'Team', value: 'Rovers' },
            { label: 'Station', value: '3 of 3' },
        ]);

        await expect(page.locator('.ms-submit-review h3')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('.ms-review-checklist')).toBeFocused();
        const seen = await fullyInViewport(page, '.ms-review-submit');
        expect(seen.ok, `submit button at ${JSON.stringify(seen.box)} in ${JSON.stringify(seen.view)}`)
            .toBe(true);

        // ...and so does the way out. "Keep editing" is the other half of
        // the choice; a dialog that only offers one of them is not a choice.
        const cancel = await fullyInViewport(page, '.ms-review-cancel');
        expect(cancel.ok, `cancel button at ${JSON.stringify(cancel.box)}`).toBe(true);

        // The header is the label the dialog is announced by (aria-labelledby).
        const header = await fullyInViewport(page, '.ms-submit-review > header');
        expect(header.ok, `header at ${JSON.stringify(header.box)}`).toBe(true);
    });

    test('the checklist is what scrolls — the rows are not simply lost', async ({ page }) => {
        await openReview(page, LONG_CHECKLIST);

        const list = await page.locator('.ms-review-checklist').evaluate((el) => ({
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            rows: el.querySelectorAll('li').length,
        }));
        expect(list.rows).toBe(LONG_CHECKLIST.length);
        expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);

        // And scrolling it really does bring the last row into view, so the
        // content is bounded rather than clipped away.
        const lastRowVisible = await page.locator('.ms-review-checklist li').last()
            .evaluate((li) => {
                li.scrollIntoView({ block: 'nearest' });
                const r = li.getBoundingClientRect();
                const p = li.closest('.ms-review-checklist').getBoundingClientRect();
                return r.bottom <= p.bottom + 1 && r.top >= p.top - 1;
            });
        expect(lastRowVisible).toBe(true);
    });

    test('the review never grows past the viewport', async ({ page }) => {
        await openReview(page, LONG_CHECKLIST);
        const box = await page.locator('.ms-submit-review').boundingBox();
        expect(box.height).toBeLessThanOrEqual(LANDSCAPE_PHONE.height);
    });
});

test.describe('a roomy screen', () => {
    test.use({ viewport: { width: 1024, height: 900 } });

    test('the short review follows Submit in the page, and nothing scrolls', async ({ page }) => {
        await openReview(page, REAL_CHECKLIST);

        const review = page.locator('#writing-actions + .ms-submit-review');
        await expect(review).toBeVisible();
        const bar = await page.locator('#writing-actions').boundingBox();
        const box = await review.boundingBox();
        expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
        await expect(page.locator('.ms-modal-scrim')).toHaveCount(0);

        const scrolls = await page.locator('.ms-review-checklist')
            .evaluate((el) => el.scrollHeight > el.clientHeight + 1);
        expect(scrolls, 'a dialog that fits must not introduce a scrollbar').toBe(false);
    });
});

test.describe('a phone held upright', () => {
    test.use({ viewport: { width: 390, height: 780 } });

    test('the words found in the report do not squeeze the line they belong to', async ({ page }) => {
        // The row app.js sends for a report that uses the word list.
        await openReview(page, [
            { ok: true, label: 'Used 3 vocabulary words', note: 'evaporator coils · defrost cycle · door gasket' },
            { ok: true, label: 'All 4 roles are taken in your team', note: '' },
        ]);
        const boxes = await page.locator('.ms-review-checklist li').evaluateAll((rows) => rows.map((li) => {
            const words = li.querySelector('span:not(.tick):not(.note)');
            const lineHeight = parseFloat(getComputedStyle(words).fontSize) * 1.8;
            return { width: words.getBoundingClientRect().width / li.getBoundingClientRect().width,
                lines: Math.round(words.getBoundingClientRect().height / lineHeight) };
        }));
        for (const box of boxes) {
            expect(box.width).toBeGreaterThan(0.8);
            expect(box.lines).toBe(1);
        }
    });
});
