/**
 * A story, a scene, an edited ready scenario, a grade and the entries of the
 * paper log live on the page alone until the teacher saves or publishes them.
 * The hub asks before it loses one: when another one is opened over it, when
 * the teacher signs out, and when the page is closed or reloaded (there the
 * browser asks, in its own words). Runs in the demonstration (demo.html,
 * "Enter as a teacher"), so it needs no account.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ page, context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
});

const question = (page) => page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Unsaved changes' });
const stay = (page) => question(page).getByRole('button', { name: 'Stay here' }).click();
const goOn = (page) => question(page).getByRole('button', { name: 'Go on without them' }).click();

/** Reloads as the browser's own button does, and says whether the browser asked. The teacher stays. */
async function reloadAsks(page) {
    let asked = false;
    const answer = async (dialog) => { asked = dialog.type() === 'beforeunload'; await dialog.dismiss(); };
    page.on('dialog', answer);
    await page.evaluate(() => { window.stillHere = true; setTimeout(() => location.reload(), 0); });
    await page.waitForTimeout(700);
    page.off('dialog', answer);
    if (asked) expect(await page.evaluate(() => window.stillHere)).toBe(true);
    return asked;
}

test('a story that is being written is not lost without a question', async ({ page }) => {
    await page.click('button[data-cl-tab="content-editor"]');
    await page.locator('#btn-create-story').click();
    expect(await reloadAsks(page), 'an empty form').toBe(false);
    await page.waitForLoadState();

    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.click('button[data-cl-tab="content-editor"]');
    await page.locator('#btn-create-story').click();
    await page.fill('#story-title', 'The unattended burner');
    expect(await reloadAsks(page), 'typed, not saved').toBe(true);
    await expect(page.locator('#story-title')).toHaveValue('The unattended burner');

    await page.locator('.wizard-step[data-step="6"]').click();
    await page.locator('[data-on-click="saveStoryDraft()"]:visible').click();
    await page.getByRole('dialog').locator('[data-act="ok"]').click();
    await page.locator('.wizard-step[data-step="1"]').click();
    await page.fill('#story-title', 'The burner nobody watched');

    // Its saved version opens over it only after a yes.
    const draft = page.locator('#story-drafts-list, #story-drafts').getByRole('button', { name: 'Open' }).first();
    await draft.click();
    await stay(page);
    await expect(page.locator('#story-title')).toHaveValue('The burner nobody watched');
    await draft.click();
    await goOn(page);
    await expect(page.locator('#story-title')).toHaveValue('The unattended burner');
    expect(await reloadAsks(page), 'a draft as it was saved').toBe(false);
});

test('a scene that is not published stays when the teacher says so', async ({ page }) => {
    await page.click('button[data-cl-tab="scene-builder"]');
    const stories = page.locator('#sb-scenario-select'), stations = page.locator('#sb-location-select');
    await stories.selectOption('hvac-refrigeration-01');
    const first = await stations.inputValue();
    await stations.selectOption({ index: 1 });
    await expect(question(page), 'nothing on it yet').toHaveCount(0);
    await stations.selectOption(first);

    await page.click('#sb-library-btn');
    await page.click('.slib-card[data-scene="science-lab"]');
    await page.locator('#sb-canvas').click({ position: { x: 60, y: 60 } });
    await page.fill('#sb-hs-1-label-en', 'Lit burner');

    await stations.selectOption({ index: 1 });
    await stay(page);
    await expect(stations).toHaveValue(first);
    await stories.selectOption('hvac-refrigeration-02');
    await stay(page);
    await expect(stories).toHaveValue('hvac-refrigeration-01');
    await expect(page.locator('#sb-hs-1-label-en')).toHaveValue('Lit burner');
    expect(await reloadAsks(page)).toBe(true);

    await stories.selectOption('hvac-refrigeration-02');
    await goOn(page);
    await expect(stories).toHaveValue('hvac-refrigeration-02');
    await expect(page.locator('#sb-editor')).toBeHidden();
    expect(await reloadAsks(page)).toBe(false);
});

test('a published scene opens another without a question', async ({ page }) => {
    await page.click('button[data-cl-tab="scene-builder"]');
    await page.locator('#sb-scenario-select').selectOption('hvac-refrigeration-01');
    await page.click('#sb-library-btn');
    await page.click('.slib-card[data-scene="science-lab"]');
    await page.locator('#sb-canvas').click({ position: { x: 60, y: 60 } });
    await page.fill('#sb-hs-1-label-en', 'Lit burner');
    await page.fill('#sb-hs-1-label-el', 'Αναμμένος λύχνος');
    await page.fill('#sb-hs-1-obs-en', 'The flame is on.');
    await page.fill('#sb-hs-1-obs-el', 'Η φλόγα είναι αναμμένη.');
    await page.locator('[data-on-click="sbSaveScene()"]').click();
    await expect(page.locator('#sb-status')).toContainText('Scene published.');
    await page.locator('#sb-location-select').selectOption({ index: 1 });
    await expect(page.locator('#sb-editor')).toBeHidden();
    await expect(question(page)).toHaveCount(0);
});

test('a changed ready scenario stays open when the teacher says so, and signing out asks too', async ({ page }) => {
    await page.click('button[data-cl-tab="content-editor"]');
    await page.locator('#btn-edit-story').click();
    const story = page.locator('#edit-scenario-select'), name = page.locator('#edit-name-en');
    const listed = () => story.locator('option:checked').textContent();
    await story.selectOption({ index: 2 });
    await page.locator('[data-on-click="goToEditTab(4)"]').click();
    await story.selectOption({ index: 3 });
    await expect(question(page), 'read, not changed').toHaveCount(0);

    const delivered = await name.inputValue(), label = await listed();
    await name.fill('A title of my own');
    await story.selectOption({ index: 2 });
    await stay(page);
    expect(await listed()).toBe(label);
    await expect(name).toHaveValue('A title of my own');
    expect(await reloadAsks(page)).toBe(true);

    // The question at the door names the place, for the teacher may be far from it.
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    await page.locator('[data-on-click="handleLogout()"]:visible').first().click();
    await expect(question(page)).toContainText('• Scenario editor');
    await expect(question(page)).not.toContainText('Scene Builder');
    await stay(page);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.click('button[data-cl-tab="content-editor"]');
    await expect(name).toHaveValue('A title of my own');

    await story.selectOption({ index: 2 });
    await goOn(page);
    await expect(name).not.toHaveValue('A title of my own');
    await story.selectOption({ index: 3 });
    await expect(name).toHaveValue(delivered);
    await expect(question(page)).toHaveCount(0);
});

test('the way out of the demo asks before it empties the demo', async ({ page }) => {
    await page.click('button[data-cl-tab="content-editor"]');
    await page.locator('#btn-create-story').click();
    await page.fill('#story-title', 'The unattended burner');
    await page.locator('#marsvet-demo-exit').click();
    await stay(page);
    await expect(page.locator('#story-title')).toHaveValue('The unattended burner');
    expect(await page.evaluate(() => sessionStorage.getItem('marsvet-demo-mode'))).toBeTruthy();

    let browserAsked = false;
    page.on('dialog', (dialog) => { browserAsked = true; return dialog.accept(); });
    await page.locator('#marsvet-demo-exit').click();
    await goOn(page);
    await page.waitForURL(/\/demo\.html$/);
    expect(browserAsked, 'asked once, not twice').toBe(false);
});

test('the paper log keeps the entries of a class the teacher leaves before saving', async ({ page }) => {
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    const classes = page.locator('.mc-class-btn');
    await expect(classes).toHaveCount(2);
    await page.evaluate(() => {
        const pins = getConditionAssignments();
        getClasses().forEach((c) => { pins[c.name] = { condition: 'PAPER_ASYMMETRIC' }; });
        localStorage.setItem('marsvet-condition-assignments', JSON.stringify(pins));
    });
    // Two classes, each with students of its own.
    const grading = async (name) => {
        await classes.filter({ hasText: name }).click();
        await page.locator('.mc-class-tab', { hasText: 'Grading' }).click();
        await expect(page.locator('#pp-week')).toBeVisible();
    };
    const row = page.locator('#pp-grid tr[data-pp-id]').first();
    await grading('Tourism');
    await expect(row).toBeVisible();
    const student = await row.getAttribute('data-pp-id');
    expect(await reloadAsks(page), 'read, not changed').toBe(false);
    await page.waitForLoadState();
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    await grading('Tourism');
    await expect(row).toBeVisible();

    await page.locator('#pp-week').selectOption('W2');
    await row.locator('.pp-att').check();
    await row.locator('.pp-grade').fill('17/20');
    await grading('HVAC');
    await expect(row).toBeVisible();
    await expect(row, 'the students of the other class').not.toHaveAttribute('data-pp-id', student);
    await page.locator('#pp-week').selectOption('W3');
    expect(await reloadAsks(page), 'entries of the other class').toBe(true);

    await grading('Tourism');
    await expect(page.locator('#pp-week')).toHaveValue('W2');
    await expect(row).toHaveAttribute('data-pp-id', student);
    await expect(row.locator('.pp-att')).toBeChecked();
    await expect(row.locator('.pp-grade')).toHaveValue('17/20');
    await page.locator('[data-on-click="mcPpSave()"]').click();
    await expect(page.locator('#pp-status')).toHaveText('Saved.');
    expect(await reloadAsks(page), 'saved').toBe(false);
});

test('a grade that is being written counts, an open form alone does not', async ({ page }) => {
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    const open = async () => {
        await page.locator('.mc-class-btn').first().click();
        await page.locator('.mc-class-tab', { hasText: 'Grading' }).click();
        await page.locator('#mc-pending-submissions button[data-gid]').first().click();
        await expect(page.locator('.mc-grade-row')).toBeVisible();
    };
    await open();
    expect(await reloadAsks(page)).toBe(false);
    await page.waitForLoadState();
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    await open();
    await page.locator('.mc-grade-row textarea').fill('Your report names the fault and its cause.');
    expect(await reloadAsks(page)).toBe(true);
    await page.locator('.mc-grade-row [data-act="cancel"]').click();
    expect(await reloadAsks(page)).toBe(false);
});
