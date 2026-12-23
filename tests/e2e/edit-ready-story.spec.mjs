/**
 * A teacher changes a ready story and goes back to the original, and picks a
 * story template. Runs in the demonstration (demo.html, "Enter as a teacher"),
 * so it needs no account. The rules behind the buttons are run in
 * tests/unit/hub-content-editor.test.mjs and story-wizard.test.mjs.
 */
import { test, expect, installFakeFirebase, prepareContext } from '../fixtures.mjs';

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
        [4, '#edit-collab-navigator'], [4, '#edit-panel-4 input[type="text"][data-index="0"]:not([data-option])'], [4, '#edit-panel-4 input[data-option="1"] >> nth=0'],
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

test('a teacher corrects the cooler reading, answer and comments, prints the key and restores the original', async ({ page, browser, baseURL }) => {
    test.slow();
    const select = page.locator('#edit-scenario-select');
    const line = page.locator('#save-status');
    const save = page.locator('[data-on-click="saveScenarioChanges()"]');
    const dialog = page.getByRole('dialog');
    const ok = dialog.locator('[data-act="ok"]');
    const radio = page.locator('input[name="edit-right-0"]');
    const en = page.locator('#edit-feedback-0-0-en');
    const el = page.locator('#edit-feedback-0-0-el');
    const recorder = page.locator('#edit-collab-recorder');
    const open = async () => {
        await page.locator('#btn-edit-story').click();
        const option = select.locator('option', { hasText: 'Routine Check' }).first();
        await select.selectOption({ label: await option.textContent() });
        await expect(line).toHaveText(/Editing/);
        await page.locator('.edit-tab[data-tab="4"]').click();
    };
    await open();
    await expect(radio.nth(1)).toBeChecked();
    const original = [await en.inputValue(), await el.inputValue()];
    const comment = ['The display reads <8> & rising.', 'Κοίτα την ένδειξη. Η θερμοκρασία ανεβαίνει.'];
    await radio.first().check();
    await expect(radio.nth(1)).not.toBeChecked();
    await en.fill(comment[0]);
    await el.fill('   ');
    await save.click();
    await expect(dialog).toContainText('Question 1, answer A');
    await ok.click();
    await expect(el).toBeFocused();
    await page.locator('.mv-lang-opt[data-lang="el"]:visible').first().click();
    await save.click();
    await expect(dialog).toContainText('Γράψτε ένα σχόλιο στα ελληνικά');
    await ok.click();
    await el.fill(comment[1]);
    const preview = page.locator('button[data-on-click^="previewEditDecision"]').first();
    await preview.click();
    await expect(dialog).toContainText(comment[1]);
    await expect(dialog).toContainText('Σωστή απάντηση');
    await ok.click();
    await page.locator('.mv-lang-opt[data-lang="en"]:visible').first().click();
    await recorder.fill((await recorder.inputValue()).replace('6°C', '8 °C'));
    const check = page.locator('#edit-role-checks');
    await expect(check).toContainText('Actual temperature');
    await expect(check).toContainText('6 °C');
    await check.locator('#edit-expected-2-value').fill('8');
    await save.click();
    await expect(line).toHaveText(/Saved!/);
    await page.reload();
    await openEditor(page);
    await open();
    await expect(radio.first()).toBeChecked();
    await expect(en).toHaveValue(comment[0]);
    await expect(el).toHaveValue(comment[1]);
    await expect(recorder).toHaveValue(/8 °C/);
    await expect(check).toBeHidden();

    // Two phones receive the same saved document. Only the class outside the study uses it.
    const copy = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('__fakefs')).customScenarios)
        .find(s => s.id === 'hvac-refrigeration-01'));
    expect(copy.locations[0].writingTask.scaffolding.high.answers[2].num.value).toBe(8);
    for (const readyOnly of [false, true]) {
        const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
        try {
            await prepareContext(phone);
            await installFakeFirebase(phone, { user: null });
            await phone.addInitScript(({ story, study }) => {
                const doc = story.ownerUid + '__' + story.id;
                localStorage.setItem('__fakefs', JSON.stringify({ customScenarios: { [doc]: story } }));
                localStorage.setItem('marsvet-active-class-session', JSON.stringify({ teacherUid: story.ownerUid, readyOnly: study }));
            }, { story: copy, study: readyOnly });
            const student = await phone.newPage();
            await student.goto('/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=el&role=recorder');
            await student.locator('#decide-btn').click();
            await student.locator('#decision-options .decision-option').first().click();
            await student.locator('.decision-confirm-ok').click();
            await expect(student.locator('#feedback-text')).toHaveText(readyOnly ? original[1] : comment[1]);
            if (readyOnly) await expect(student.locator('#feedback-points')).not.toContainText('+10');
            else await expect(student.locator('#feedback-points')).toContainText('+10');
        } finally {
            await phone.close();
        }
    }

    await page.locator('button[data-cl-tab="instructional-materials"]').click();
    await page.locator('button[data-on-click*="cards-section"]').click();
    const version = page.locator('#print-version-select');
    const kit = page.locator('#cards-scenario-select');
    await version.selectOption('own');
    await kit.selectOption({ label: await kit.locator('option', { hasText: 'Routine Check' }).first().textContent() });
    const key = page.locator('#physical-cards-output .cm-key-choice').first();
    await expect(key).toContainText(comment[0]);
    await expect(key).toContainText(/✓\s*A\./);
    await expect(page.locator('#physical-cards-output [data-station]:not([data-station=""])')).toHaveCount(8);
    await version.selectOption('original');
    await expect(key).toContainText(/✓\s*B\./);
    await expect(key).not.toContainText(comment[0]);

    await page.locator('button[data-cl-tab="content-editor"]').click();
    await page.locator('#edit-btn-reset').click();
    await ok.click();
    await expect(line).toHaveText(/The original is back/);
    await expect(radio.nth(1)).toBeChecked();
    await expect(en).toHaveValue(original[0]);
    await expect(el).toHaveValue(original[1]);
    await expect(recorder).toHaveValue(/6°C/);
});
