/**
 * "Words" under the blank: on the report form the word bank opens under the blank the student writes in
 * (app.js _placeBlankWords). The full writing help stands below the form, up to three screens from the first
 * blank on a phone, folded in most classes, and nothing above the form says so.
 *
 * The pages are the open demo's (demo.html, "Enter as a student"), in Greek. The stations are put on the writing
 * page one after the other, as app.js itself shows them.
 *
 * Fails against the unmodified tree: 6 of 8 (the two of a teammate who watches hold there too).
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** demo.html → student → a story, in Greek → the writing task of its first station. */
async function openForm(page, story, role = 'recorder') {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await page.selectOption('#role-select', role);
    await page.click('#start-btn');
    await page.locator(`#scenario-list .scenario-card[data-scenario-id="${story}"]`).first().click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="el"]').click();
    await page.click('#writing-task-btn');
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
}

/** Every blank of every form: how many, and what is wrong with the row under each. */
const everyBlank = (page) => page.evaluate(() => {
    const { app } = window;
    const wrong = [];
    let blanks = 0;
    const words = (id) => [...document.querySelectorAll(`#${id} .ws-chip`)].map((w) => w.textContent).join(', ');
    for (const [sector, { scenarios }] of Object.entries(window.SCENARIOS_DATA)) {
        for (const scenario of scenarios) {
            app.currentSpecialization = sector;
            app.currentScenario = app._normalizeScenarioShape(scenario);
            for (let i = 0; i < scenario.locations.length; i++) {
                app.currentLocationIndex = i;
                app.showWritingTask();
                // A week of light help is written as free text: no form, no blanks.
                if (!document.querySelector('#structured-response').offsetHeight) continue;
                const at = `${scenario.id} station ${i + 1}`;
                const sent = app.collectWritingResponse();
                const fields = [...document.querySelectorAll('#structured-response input.template-field')];
                if (document.getElementById('blank-words')) wrong.push(`${at}: a row before a blank is in use`);
                fields.forEach((field, n) => {
                    blanks++;
                    field.scrollIntoView({ block: 'center' });
                    const stood = field.getBoundingClientRect().top;
                    field.focus({ preventScroll: true });
                    const rows = document.querySelectorAll('#blank-words');
                    if (rows.length !== 1) { wrong.push(`${at}, blank ${n + 1}: ${rows.length} rows`); return; }
                    const here = field.getBoundingClientRect(), row = rows[0].getBoundingClientRect();
                    if (Math.abs(here.top - stood) > 1) wrong.push(`${at}, blank ${n + 1}: moved by ${here.top - stood}`);
                    const next = fields[n + 1]?.getBoundingClientRect();
                    const sameLine = innerWidth > 600 && fields[n + 1]?.closest('.tpl-line') === field.closest('.tpl-line');
                    if (row.top < here.bottom || (next && !sameLine && next.top < row.bottom)) wrong.push(`${at}, blank ${n + 1}: the row is not under it`);
                    if (n) return;
                    // Open at the first blank, it stays open on the way to the last.
                    rows[0].querySelector('button').click();
                    if (words('blank-words') !== words('ws-word-bank') || rows[0].querySelectorAll('.ws-chip').length < 6) wrong.push(`${at}: other words than the word bank's`);
                    for (const word of rows[0].querySelectorAll('.ws-chip')) {
                        const r = word.getBoundingClientRect(), box = word.parentElement.getBoundingClientRect();
                        if (!r.height || r.left < box.left || r.right > box.right) wrong.push(`${at}: "${word.textContent}" is cut`);
                        if (word.closest('[lang]').lang !== 'en') wrong.push(`${at}: "${word.textContent}" is not marked as English`);
                    }
                });
                if (!document.querySelector('#blank-words > button[aria-expanded="true"]')) wrong.push(`${at}: folded on the way`);
                if (app.collectWritingResponse() !== sent) wrong.push(`${at}: the row is in the report`);
            }
        }
    }
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page is wider than the screen');
    return { blanks, wrong: wrong.slice(0, 12) };
});

for (const [screen, use] of [['a phone', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }], ['a computer', { viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false }]]) {
    test.describe(`on ${screen}`, () => {
        test.use({ ...use, serviceWorkers: 'block' });

        test('every blank of every form has the words under it, and the report stays the same text', async ({ page }) => {
            await openForm(page, 'hvac-refrigeration-02');
            const { blanks, wrong } = await everyBlank(page);
            expect(wrong).toEqual([]);
            expect(blanks).toBeGreaterThan(200);
        });

        test('a student opens the words at a blank, taps one, and goes on to the next blank', async ({ page }) => {
            await openForm(page, 'hvac-refrigeration-01');
            const fields = page.locator('#structured-response input.template-field');
            const blank = fields.nth(3), row = page.locator('#blank-words'), button = row.getByRole('button', { name: 'Λέξεις', exact: true });
            await expect(row).toHaveCount(0);
            await blank.click();
            await expect(button).toHaveAttribute('aria-expanded', 'false');
            await expect(row.locator('.ws-chip').first()).toBeHidden();

            // Little room, as over a phone's keyboard: the words come into view and the blank stays there.
            await page.setViewportSize({ width: use.viewport.width, height: 420 });
            await blank.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 60));
            await button.click();
            await expect(button).toHaveAttribute('aria-expanded', 'true');
            const seen = await page.evaluate(() => [document.activeElement.getBoundingClientRect().top, window.innerHeight - document.getElementById('blank-words').getBoundingClientRect().bottom]);
            for (const room of seen) expect(room).toBeGreaterThanOrEqual(0);

            const word = row.locator('.ws-chip').last();
            await expect(word).toContainText(/[Ͱ-Ͽ]/);
            const english = await word.evaluate((el) => el.firstChild.textContent);
            await word.click();
            await expect(blank).toHaveValue(english + ' ');
            await expect(blank).toBeFocused();

            await page.setViewportSize(use.viewport);
            const next = fields.nth(4);
            await next.scrollIntoViewIfNeeded();
            const stood = (await next.boundingBox()).y;
            await next.click();
            await expect(next).toBeFocused();
            expect(Math.abs((await next.boundingBox()).y - stood)).toBeLessThanOrEqual(1);
            await expect(row).toHaveCount(1);
            await expect(row.locator('.ws-chip').first()).toBeVisible();
            expect(await page.evaluate(() => window.app.collectWritingResponse())).not.toMatch(/Λέξεις|[Ͱ-Ͽ]/);
        });

        test('a teammate who watches the form has no such button', async ({ page }) => {
            await openForm(page, 'hvac-refrigeration-01', 'navigator');
            const blank = page.locator('#structured-response input.template-field').nth(3);
            await expect(blank).toHaveJSProperty('readOnly', true);
            await blank.click();
            await expect(page.locator('#blank-words')).toHaveCount(0);
        });

        test('it goes when the teacher takes the help back, and when the report is sent', async ({ page }) => {
            await openForm(page, 'hvac-refrigeration-01');
            const blank = page.locator('#structured-response input.template-field').nth(3);
            await blank.fill('ice on the coils');
            await expect(page.locator('#blank-words')).toHaveCount(1);

            // The Same tool study without scaffolding: the form the team has begun stays, without help.
            const level = (name) => page.evaluate((to) => window.app.switchScaffoldLevel(to, { preserveWork: true }), name);
            await level('none');
            await expect(blank).toHaveValue('ice on the coils');
            await expect(page.locator('#blank-words')).toHaveCount(0);
            await page.locator('#structured-response input.template-field').nth(4).click();
            await expect(page.locator('#blank-words')).toHaveCount(0);

            await level('high');
            await blank.click();
            await expect(page.locator('#blank-words')).toHaveCount(1);
            await page.evaluate(() => window.app._setWritingSurfacesReadOnly(true));
            await expect(page.locator('#blank-words')).toHaveCount(0);
            await blank.click();
            await expect(page.locator('#blank-words')).toHaveCount(0);
        });
    });
}
