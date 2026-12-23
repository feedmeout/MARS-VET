/**
 * A teacher's own subject, from nothing to a class that teaches it, by the one
 * button each screen offers: Subjects, Scenario editor, Scene Builder, My
 * Classes. Runs in the demonstration (demo.html, "Enter as a teacher"), so it
 * needs no account. The rules behind the buttons are run in
 * tests/unit/new-subject-path.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';

const MODELS = Object.keys(JSON.parse(readFileSync(new URL('../../ar-app/assets/models/stock/models.json', import.meta.url), 'utf8')).objects);
const ID = 'subj-laboratory-assistant';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

async function contentLibrary(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
}

async function newSubject(page) {
    await page.click('#subject-new-btn');
    await page.fill('#subject-name-en', 'Laboratory Assistant');
    await page.fill('#subject-name-el', 'Βοηθός Εργαστηρίου');
    await page.click('#subject-save-btn');
}

const row = (page) => page.locator('#subjects-list > div', { hasText: /Laboratory Assistant|Βοηθός Εργαστηρίου/ });

test('a new subject leads to its story, its scene and its class, one button at a time', async ({ page }) => {
    test.setTimeout(120_000);
    await contentLibrary(page);

    // 1. The subject. Its row takes over with the next step.
    await newSubject(page);
    await expect(row(page)).toContainText('Step 2 of 4.');
    await expect(row(page).getByRole('button', { name: /Write its first story/ })).toBeFocused();
    await expect(page.locator('#subjects-list > div', { hasText: 'Tourism & Hospitality' }).locator('.hub-next')).toHaveCount(0);

    // The Scene Builder says why the subject is not in its list, and leads on from there too.
    await page.click('button[data-cl-tab="scene-builder"]');
    await expect(page.locator('#sb-no-story')).toContainText('“Laboratory Assistant” is not in the list, because it has no story yet.');
    await page.locator('#sb-no-story button').click();

    // 2. The story, its subject chosen, with examples that suit any field.
    const subject = page.locator('#story-specialization'), title = page.locator('#story-title');
    await expect(subject).toHaveValue(ID);
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute('placeholder', 'e.g., The Delivery Nobody Ordered');
    await subject.selectOption('hvac-refrigeration');
    await expect(title).toHaveAttribute('placeholder', 'e.g., Restaurant Walk-in Cooler Emergency');
    await subject.selectOption(ID);
    await title.fill('The unattended burner');
    await page.locator('.wizard-step[data-step="3"]').click();
    const station = page.locator('#scenes-list .scene-card').first();
    await station.locator('.scene-location').fill('Chemistry bench');
    await station.locator('.scene-narrative').fill('The gas burner is lit and nobody is at the bench.');
    await page.locator('.wizard-step[data-step="5"]').click();
    await page.fill('#scaffold-high', 'The burner was ___.');
    await page.locator('.wizard-step[data-step="6"]').click();
    await page.locator('[data-on-click="publishStory()"]').click();
    const published = page.getByRole('dialog');
    await expect(published).toContainText('Story published');
    await published.getByRole('button', { name: 'Build its scene' }).click();

    // 3. The scene, on the story just published, which leads the list.
    const list = page.locator('#sb-scenario-select');
    await expect(list).toHaveValue(/^custom-/);
    await expect(list.locator('optgroup').first()).toHaveAttribute('label', 'Your stories');
    await expect(page.locator('#sb-no-story')).toBeHidden();
    await expect(page.locator('#sb-library-btn')).toBeFocused();
    await page.click('#sb-library-btn');
    await page.click('.slib-card[data-scene="chemistry-bench"]');
    await expect(page.locator('#sb-editor')).toBeVisible();

    // The objects with a 3D model are marked, and can be shown alone.
    await page.click('[data-sb-mode="objects"]');
    const tiles = page.locator('#sb-pool-strip .sbo-tile');
    await expect(tiles.locator('.sbo-3d')).toHaveCount(MODELS.length);
    await page.click('#sb-pool-groups .sbo-chip[data-group="3d"]');
    await expect(tiles.filter({ visible: true })).toHaveCount(MODELS.length);

    await page.click('[data-sb-mode="hotspots"]');
    await page.locator('#sb-canvas').click({ position: { x: 60, y: 60 } });
    await page.fill('#sb-hs-1-label-en', 'Lit burner');
    await page.fill('#sb-hs-1-label-el', 'Αναμμένος λύχνος');
    await page.fill('#sb-hs-1-obs-en', 'The flame is on.');
    await page.fill('#sb-hs-1-obs-el', 'Η φλόγα είναι αναμμένη.');
    await page.locator('[data-on-click="sbSaveScene()"]').click();
    await expect(page.locator('#sb-status')).toContainText('Scene published.');

    // 4. The class, its subject chosen.
    await expect(page.locator('#sb-next')).toContainText('No class teaches the subject yet.');
    await page.locator('#sb-next button').click();
    const form = page.getByRole('form', { name: 'New class' });
    await expect(form.locator(`input[name="mc-v2-track"][value="${ID}"]`)).toBeChecked();
    await expect(form).toContainText('A class keeps the subject it starts with.');
    await form.getByLabel('Class name').fill('Laboratory A');
    await form.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Laboratory A');

    // The path is complete, and the row says so.
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await expect(row(page)).toContainText('Ready. Start a lesson in its class');
    await expect(row(page).locator('.hub-next button')).toHaveCount(0);
});

test('the story form, the Scene Builder and the scenario editor leave one another’s work in place', async ({ page }) => {
    test.setTimeout(120_000);
    await contentLibrary(page);
    await newSubject(page);
    await row(page).getByRole('button', { name: /Write its first story/ }).click();
    await page.fill('#story-title', 'The unattended burner');
    const tab = (n) => page.locator(`.wizard-step[data-step="${n}"]`).click();
    const words = page.locator('#scenes-list .scene-card').first().locator('.scene-narrative');
    await tab(3);
    await page.locator('#scenes-list .scene-card').first().locator('.scene-location').fill('Chemistry bench');
    await words.fill('The gas burner is lit.');
    await tab(5);
    await page.fill('#scaffold-high', 'The burner was ___.');
    const dialog = page.getByRole('dialog'), screen = (name) => page.click(`button[data-cl-tab="${name}"]`);
    const stored = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('__fakefs')).customScenarios).find((s) => s.name.en === 'The unattended burner'));
    const wired = async () => !!(await stored()).locations[0].customSceneId;
    const publish = () => page.locator('[data-on-click="publishStory()"]').click();
    const publishScene = async () => {
        await page.click('#sb-library-btn');
        await page.click('.slib-card[data-scene="chemistry-bench"]');
        await page.locator('#sb-canvas').click({ position: { x: 60, y: 60 } });
        for (const [field, text] of [['label-en', 'Lit burner'], ['label-el', 'Αναμμένος λύχνος'], ['obs-en', 'It is on.'], ['obs-el', 'Είναι αναμμένος.']]) {
            await page.fill('#sb-hs-1-' + field, text);
        }
        await page.locator('[data-on-click="sbSaveScene()"]').click();
        await expect(page.locator('#sb-status')).toContainText('Scene published.');
    };

    await tab(6);
    await publish();
    await dialog.getByRole('button', { name: 'Build its scene' }).click();
    await publishScene();
    expect(await wired()).toBe(true);

    // The form still holds the story. A better word, and out again.
    await screen('content-editor');
    await tab(3);
    await words.fill('The gas burner is lit and nobody is at the bench.');
    await tab(6);
    await publish();
    await expect(dialog, 'nothing but the scene was added since').toContainText('Story published');
    await dialog.getByRole('button', { name: 'Later' }).click();
    expect((await stored()).locations[0].content.scenario.en).toMatch(/nobody is at the bench/);
    expect(await wired(), 'the class lost the picture').toBe(true);

    // The story stands open in the editor while its scene is deleted and made anew.
    await page.locator('#btn-edit-story').click();
    const list = page.locator('#edit-scenario-select');
    await list.selectOption({ label: await list.locator('option', { hasText: 'The unattended burner' }).textContent() });
    await expect(page.locator('#edit-name-en')).toHaveValue('The unattended burner');
    const save = async (field, text) => {
        await page.fill(field, text);
        await page.locator('[data-on-click="saveScenarioChanges()"]').click();
        await expect(page.locator('#save-status')).toContainText('Saved!');
    };
    await screen('scene-builder');
    await page.click('#sb-delete-btn');
    await dialog.locator('[data-act="ok"]').click();
    await expect(page.locator('#sb-status')).toContainText('Scene and its image deleted.');
    await screen('content-editor');
    await save('#edit-desc-en', 'One word');
    expect(await wired(), 'the deleted scene is back').toBe(false);
    await screen('scene-builder');
    await publishScene();
    await screen('content-editor');
    await save('#edit-desc-en', 'Another word');
    expect(await wired(), 'the save took the picture away from the class').toBe(true);
    expect(await stored()).toMatchObject({ description: { en: 'Another word' }, locations: [{ content: { hotspots: [{ label: { en: 'Lit burner' } }] } }] });
});

test('a story published again while the editor is open needs a choice before saving', async ({ page }) => {
    await contentLibrary(page);
    await page.click('[data-cl-tab="content-editor"]');
    await page.fill('#story-title', 'The last visitor');
    const dialog = page.getByRole('dialog');
    const tab = n => page.click(`.wizard-step[data-step="${n}"]`);
    const publish = () => page.click('[data-on-click="publishStory()"]');
    const save = () => page.click('[data-on-click="saveScenarioChanges()"]');
    const later = () => dialog.getByRole('button', { name: 'Later' }).click();
    await tab(3);
    await page.locator('.scene-card .scene-location').first().fill('Entrance');
    await tab(5);
    await page.fill('#scaffold-high', 'The visitor arrived at ___.');
    await tab(6);
    await page.click('[data-on-click="saveStoryDraft()"]');
    await dialog.locator('[data-act="ok"]').click();
    await publish();
    await later();
    await page.click('#btn-edit-story');
    const list = page.locator('#edit-scenario-select');
    await list.selectOption({ label: await list.locator('option', { hasText: 'The last visitor' }).textContent() });
    await page.fill('#edit-name-en', 'Mine');
    await page.click('#btn-create-story');
    await page.click('#story-draft-list button');
    await page.fill('#story-title', 'A later visitor');
    await tab(6);
    await publish();
    await dialog.locator('[data-act="ok"]').click();
    await later();
    await page.click('#btn-edit-story');
    await save();
    await expect(dialog).toContainText('A later visitor');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#edit-name-en')).toHaveValue('Mine');
    await save();
    await dialog.getByRole('button', { name: 'Load the new one' }).click();
    await expect(page.locator('#edit-name-en')).toHaveValue('A later visitor');
});

test('the path and the animation block speak Greek, also when the language changes on the way', async ({ page }) => {
    await contentLibrary(page);
    await newSubject(page);
    await page.locator('.mv-lang-opt[data-lang="el"]').click();
    await expect(row(page)).toContainText('Βήμα 2 από 4.');
    await page.click('button[data-cl-tab="scene-builder"]');
    await expect(page.locator('#sb-no-story')).toContainText('«Βοηθός Εργαστηρίου»');
    await page.locator('#sb-no-story button').click();
    await expect(page.locator('#story-title')).toHaveAttribute('placeholder', /^π\.χ\. Η παράδοση/);
    await page.click('button[data-cl-tab="scene-builder"]');
    await page.selectOption('#sb-scenario-select', 'hvac-refrigeration-01');
    await page.click('#sb-library-btn');
    await page.click('.slib-card[data-scene="science-lab"]');
    await page.locator('#sb-canvas').click({ position: { x: 60, y: 60 } });
    await expect(page.locator('#sb-hs-1 summary').last()).toHaveText(/^Κίνηση AR/);
});

test('Help opens each screen of the path', async ({ page }) => {
    await contentLibrary(page);
    const go = async (n) => {
        await page.locator('.tab-nav .tab-btn', { hasText: 'Help' }).click();
        await page.locator('#help-new-subject .help-step').nth(n - 1).getByRole('button').click();
    };
    await go(1);
    await expect(page.locator('#subject-name-en')).toBeFocused();
    await go(2);
    await expect(page.locator('#story-wizard')).toBeVisible();
    await go(3);
    await expect(page.locator('#sb-scenario-select')).toBeVisible();
    await go(4);
    const form = page.getByRole('form', { name: 'New class' });
    await expect(form).toBeVisible();
    // No subject is picked in advance: a class keeps the one it starts with.
    await expect(form.locator('input[name="mc-v2-track"]:checked')).toHaveCount(0);
    await form.getByLabel('Class name').fill('Lab A');
    await form.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(form.locator('#mc-v2-track-options + [role="alert"]')).toHaveText('Choose a subject.');
    await expect(form.locator('#mc-v2-track-options + [role="alert"]')).toBeInViewport();
});
