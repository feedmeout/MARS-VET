/**
 * Buttons and fields have the letters of the page they stand on. A browser gives button, input, select and
 * textarea letters of its own (Arial), so until 2 January 2027 a page had one letter type for its text and
 * another for 5 to 41 of its controls. Every page's CSS now says `font-family: inherit` for the four of them.
 *
 * Hidden controls count too: a dialog or a panel that opens later is held as well.
 *
 * Fails against the unmodified tree: 3 of 3.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** Every control has the letters of the text around it or of the page, but for the few with letters chosen for them. */
async function oneLetterType(page, least) {
    const { controls, others } = await page.evaluate(() => {
        // The form editors line their blanks up in fixed-width letters, a subject's short code too; .x is a ✕ sign.
        const chosen = '#scaffold-high, #scaffold-low, #edit-scaffold-high, #edit-scaffold-low, #subject-short-code, button.x';
        const letters = (el) => getComputedStyle(el).fontFamily.split(',')[0];
        const all = [...document.querySelectorAll('button, input:not([type="hidden"]), select, textarea')];
        return {
            controls: all.length,
            others: all.filter((el) => !el.matches(chosen) && ![letters(el.parentElement), letters(document.body)].includes(letters(el)))
                .map((el) => `${el.tagName.toLowerCase()}${el.id && '#' + el.id} "${el.textContent.trim().slice(0, 30)}": ${letters(el)}`),
        };
    });
    expect(others.slice(0, 10)).toEqual([]);
    expect(controls).toBeGreaterThanOrEqual(least);
}

test('on a student\'s pages: Team Setup, a report and a scene', async ({ page }) => {
    await page.goto('/demo.html');
    await oneLetterType(page, 3);
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await oneLetterType(page, 30);
    await page.selectOption('#role-select', 'recorder');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card[data-scenario-id="hvac-refrigeration-01"]').first().click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await page.click('#writing-task-btn');
    await page.locator('#structured-response input.template-field').nth(3).click();
    await expect(page.locator('#blank-words')).toHaveCount(1);
    await oneLetterType(page, 90);
    await page.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=walk_in_cooler');
    await expect(page.locator('#decide-btn')).toHaveCount(1);
    await oneLetterType(page, 20);
});

test('on a teacher\'s pages: a class, the learning analytics and the live view', async ({ page }) => {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html/);
    await page.locator('.mc-class-btn').first().click();
    await expect(page.locator('#mc-class-tabs [role="tab"]').first()).toBeVisible();
    await oneLetterType(page, 200);
    await page.goto('/analytics/teacher-dashboard.html?demo=1');
    await oneLetterType(page, 15);
    await page.goto('/teacher-dashboard/index.html');
    await oneLetterType(page, 30);
});

test('on the pages that stand alone: signing in, the questionnaires, progress and no connection', async ({ page }) => {
    for (const [name, least] of [['student-login', 10], ['teacher-login', 10], ['research-questionnaire', 12], ['paper-survey', 5],
        ['student-progress', 5], ['offline', 1], ['camera-demo', 1]]) {
        await page.goto(`/${name}.html`);
        await oneLetterType(page, least);
    }
});
