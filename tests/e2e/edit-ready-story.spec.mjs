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
});
