/**
 * The pre-submit review modal could push "Submit response" off-screen
 * with no way to scroll to it.
 *
 * The dialog is the last step of the core student flow: the Recorder taps
 * Submit, the modal lists the checklist and asks them to confirm. Its scrim
 * is built inline in ms-states.js as `position:fixed; inset:0` with
 * `align-items:center` and no overflow, and `.ms-submit-review` had no
 * max-height. So a dialog taller than the viewport hung off BOTH ends and
 * neither end could be scrolled to. Esc and a scrim tap still cancelled —
 * meaning on a short viewport the only reachable outcome of the submit flow
 * was to back out of it.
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
 * Open the review modal directly. Driving the whole writing task to its
 * submit button would need auth, a team and a scenario; the dialog under
 * test is a pure MarsStates entry point, and app.js reaches it through
 * exactly the call openReview() makes.
 */
async function openReview(page, checklist, meta) {
    await page.goto('/');
    await page.waitForFunction(() => !!(window.MarsStates && window.MarsStates.showSubmitReview));
    await page.evaluate(([rows, metaRows]) => {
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

    test('the dialog never grows past the viewport', async ({ page }) => {
        await openReview(page, LONG_CHECKLIST);
        const box = await page.locator('.ms-submit-review').boundingBox();
        expect(box.height).toBeLessThanOrEqual(LANDSCAPE_PHONE.height);
    });
});

test.describe('a roomy screen is unchanged', () => {
    test.use({ viewport: { width: 1024, height: 900 } });

    test('the short dialog is still centred, and nothing scrolls', async ({ page }) => {
        await openReview(page, REAL_CHECKLIST);

        const { box, view } = await fullyInViewport(page, '.ms-submit-review');
        const gapTop = box.y;
        const gapBottom = view.height - (box.y + box.height);
        // Centred to within a pixel of rounding.
        expect(Math.abs(gapTop - gapBottom)).toBeLessThanOrEqual(2);

        const scrolls = await page.locator('.ms-review-checklist')
            .evaluate((el) => el.scrollHeight > el.clientHeight + 1);
        expect(scrolls, 'a dialog that fits must not introduce a scrollbar').toBe(false);
    });
});
