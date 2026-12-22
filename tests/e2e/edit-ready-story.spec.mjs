/**
 * A teacher changes a ready story and goes back to the original, and picks a
 * story template. Runs in the demonstration (demo.html, "Enter as a teacher"),
 * so it needs no account. The rules behind the buttons are run in
 * tests/unit/hub-content-editor.test.mjs and story-wizard.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ page, context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await openEditor(page);
});

async function openEditor(page) {
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.locator('button[data-cl-tab="content-editor"]').click();
}

test('a ready story the teacher changed goes back to the original, on another day too', async ({ page }) => {
    const story = page.locator('#edit-scenario-select'), name = page.locator('#edit-name-en');
    const line = page.locator('#save-status'), back = page.locator('#edit-btn-reset');
    const open = async () => { await page.locator('#btn-edit-story').click(); await story.selectOption({ index: 2 }); };
    const listed = () => story.locator('option:checked').textContent();

    await open();
    await expect(line).toHaveText(/Editing original version/);
    await expect(back, 'there is nothing to go back from').toBeHidden();
    const delivered = await name.inputValue(), label = await listed();

    await name.fill('A title of my own');
    await page.locator('[data-on-click="saveScenarioChanges()"]').click();
    await expect(line).toHaveText(/Saved!/);
    await expect(back).toBeVisible();

    // Another day: the page loads with the teacher's copy in the lists.
    await page.reload();
    await openEditor(page);
    await expect(story.locator('option', { hasText: 'A title of my own' })).toHaveCount(1);
    await open();
    await expect(line).toHaveText(/Editing custom version/);
    await expect(name).toHaveValue('A title of my own');

    await back.click();
    await page.getByRole('dialog').locator('[data-act="ok"]').click();
    await expect(line).toHaveText(/The original is back/);
    await expect(name).toHaveValue(delivered);
    expect(await listed()).toBe(label);
    await expect(back).toBeHidden();
});

test('the tabs of a ready story open at their top', async ({ page }) => {
    await page.locator('#btn-edit-story').click();
    await page.locator('#edit-scenario-select').selectOption({ index: 2 });
    for (const tab of [2, 3, 4, 5, 6]) {
        await page.locator('#edit-btn-next').click();
        await expect(page.locator(`#edit-panel-${tab} h3`).first()).toBeInViewport();
        await expect(page.locator(`#edit-panel-${tab} h3`).first()).toBeFocused();
    }
});

test('a template says all it has to say, and plans the story under the name on its card', async ({ page }) => {
    await page.locator('.mv-lang-opt[data-lang="el"]:visible').first().click();
    await page.locator('#btn-templates').click();
    const cut = await page.locator('.template-card-desc').evaluateAll(
        (all) => all.filter((el) => el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent.trim().slice(0, 40)));
    expect(cut, 'descriptions cut short').toEqual([]);

    const card = page.locator('.template-card').nth(3);
    const name = (await card.locator('h4').innerText()).trim();
    await card.locator('button').click();
    await page.getByRole('dialog').locator('[data-act="ok"]').click();
    const banner = page.locator('#template-info-banner');
    await expect(banner).toContainText(name);
    for (const part of ['Σταθμός 1:', 'Σταθμός 2:', 'Εργασία γραφής:', 'Βασική γλωσσική εστίαση:']) await expect(banner).toContainText(part);
    await expect(banner, 'the page opens at the plan, not where the card was').toBeInViewport({ ratio: 0.95 });
});

test('a text changed in both languages keeps both, in every kind of field', async ({ page }) => {
    const box = (field) => page.locator(field).locator('xpath=following-sibling::details[1]');
    const fields = [
        [1, '#edit-name-en'], [1, '#edit-desc-en'],
        [2, '#edit-panel-2 input[data-i18n-placeholder="hub.ee.char.ph.role"] >> nth=0'], [2, '#edit-char-says-0'],
        [3, '#edit-panel-3 input >> nth=0'], [3, '#edit-panel-3 textarea[lang="en"] >> nth=0'],
        [4, '#edit-collab-navigator'], [4, '#edit-panel-4 input[data-index="0"]:not([data-option])'], [4, '#edit-panel-4 input[data-option="1"] >> nth=0'],
        [5, '#edit-writing-instructions'], [6, '#vocab-edit-list input >> nth=1'],
    ];
    const open = async () => {
        await page.locator('#btn-edit-story').click();
        await page.locator('#edit-scenario-select').selectOption({ index: 2 });
        await expect(page.locator('#save-status')).toHaveText(/Editing/);
    };
    await open();
    for (const [i, [tab, field]] of fields.entries()) {
        await page.locator(`.edit-tab[data-tab="${tab}"]`).click();
        await expect(box(field)).not.toHaveAttribute('open');
        await page.locator(field).fill('New text ' + i);
        await expect(box(field).locator('summary')).toHaveText(/still the old text/);
        await box(field).locator('textarea').fill('Νέο κείμενο ' + i);
        await expect(box(field).locator('small')).toBeHidden();
    }
    const places = page.locator('#edit-characters-list select');
    await page.locator('.edit-tab[data-tab="2"]').click();
    await expect(places.nth(2), 'the owner stands at the second station only').toHaveValue('2');
    await places.nth(1).selectOption('2');
    await places.nth(2).selectOption('0');
    // Only the English of the second scene's name: its Greek is asked for again on another day.
    await page.locator('.edit-tab[data-tab="3"]').click();
    await page.locator('#edit-panel-3 input').nth(1).fill('Yard');
    await page.locator('[data-on-click="saveScenarioChanges()"]').click();
    await expect(page.locator('#save-status')).toHaveText(/Saved!/);

    await page.reload();
    await openEditor(page);
    await open();
    for (const [i, [tab, field]] of fields.entries()) {
        await page.locator(`.edit-tab[data-tab="${tab}"]`).click();
        await expect(page.locator(field)).toHaveValue('New text ' + i);
        await expect(box(field).locator('textarea')).toHaveValue('Νέο κείμενο ' + i);
        await expect(box(field).locator('small')).toBeHidden();
    }
    await expect(places.nth(1)).toHaveValue('2');
    await expect(places.nth(2)).toHaveValue('0');
    await page.locator('.edit-tab[data-tab="3"]').click();
    await expect(box('#edit-panel-3 input >> nth=1').locator('summary')).toHaveText(/still the old text/);
    await page.locator('.mv-lang-opt[data-lang="el"]:visible').first().click();
    await expect(page.locator('#edit-scenario-select option:checked')).toHaveText(/Νέο κείμενο 0/);
});
