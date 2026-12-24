/**
 * The teacher pages change language in place, on the screen that is open.
 *
 * Much of the hub is drawn by its scripts once, when a screen opens, and used
 * to stay in the language it was drawn in. Each test fills in such screens in
 * English, presses «ΕΛ» there and fails on any English left, words that never
 * had Greek included. It checks too that what the teacher chose and typed is
 * still there, and that «EN» leaves no Greek behind. There and back, a screen
 * says what it said before: words in the right language can be the wrong ones.
 *
 * What is typed here (S1, C1, …) counts as a code, not as English, and the
 * few examples for fields that take English stay English (EXAMPLES).
 */
import { test, expect, settled } from '../fixtures.mjs';
import { englishLeft, demoDataPhrases } from './fixtures/english-left.mjs';

const EXAMPLES = ['Automotive Service', 'compressor', 'TOO WARM', 'Patient Name', 'OBSERVATIONS',
    // names of objects in the scene library, and a key of the keyboard
    'Drone', 'Bunsen', 'Petri', 'DNA', 'LED', 'Delete'];
let phrases = [];

test.beforeEach(async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'the same texts at any width');
    test.setTimeout(90_000);
    await context.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.addInitScript(() => sessionStorage.setItem('camera-ar-test', '1')); // The ordinary demo hides station cards.
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible();
    await settled(page);
    phrases = [...EXAMPLES, ...await demoDataPhrases(page)];
});

/** Press the switch itself: a screen that covers it could not be switched. */
async function speak(page, lang) {
    await page.locator(`.mv-lang-opt[data-lang="${lang}"]:visible`).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await settled(page);
}

async function expectGreek(page, where) {
    const left = await englishLeft(page, phrases);
    expect(left.map((x) => `[${x.kind}] ${x.text} @ ${x.where}`), `${where}: English after «ΕΛ»`).toEqual([]);
}

async function expectEnglish(page, where) {
    const left = await page.evaluate(() => {
        const shown = (el) => el && el.checkVisibility() && !el.closest('[lang="el"]');
        const out = [];
        const note = (el, text) => {
            const t = (text || '').replace(/\s+/g, ' ').trim();
            // The language's own name, and the example of a subject's Greek name.
            if (/[α-ωά-ώ]{2}/i.test(t) && !/^Ελληνικά$|Αυτοκινήτων/.test(t) && shown(el)) out.push(t);
        };
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const el = walker.currentNode.parentElement;
            if (!/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) note(el.closest('select') || el, walker.currentNode.nodeValue);
        }
        for (const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) {
            for (const a of ['placeholder', 'title', 'aria-label']) note(el, el.getAttribute(a));
        }
        return out;
    });
    expect(left, `${where}: Greek after «EN»`).toEqual([]);
}

async function library(page, tab) {
    await page.locator(`.tab-nav .tab-btn[data-on-click*="'content-library'"]`).click();
    await page.locator(`.cl-subtabs [data-cl-tab="${tab}"]`).click();
    await settled(page);
}

test('a story being written', async ({ page }) => {
    const step = async (n) => { await page.locator(`.wizard-step[data-step="${n}"]`).click(); await settled(page); };
    const each = async (check, name) => { for (const n of [1, 2, 3, 4, 5, 6]) { await step(n); await check(page, `${name}, step ${n}`); } };

    await library(page, 'content-editor');
    await page.locator('button[data-on-click="showStoryMode(\'templates\')"]').click();
    await page.locator('[data-on-click="selectTemplate(\'guided-protocol\')"]').click();
    await page.getByRole('dialog').locator('[data-act="ok"]').click();
    await expect(page.locator('#template-info-banner')).toBeVisible();

    await step(1);
    await page.fill('#story-title', 'S1');
    await page.selectOption('#story-specialization', 'tourism');
    await page.selectOption('#story-week', '4');
    await step(2);
    await page.locator('#step-2 .char-name').first().fill('C1');
    await step(3);
    await page.locator('#step-3 .scene-character').first().selectOption({ label: 'C1' });
    await step(4);
    await page.locator('#step-4 button[data-on-click^="addDecisionPoint"]').first().click();
    await step(5);
    await page.fill('#scaffold-high', 'T1\nF1: ___\nW1 ___ W2\n[ ] K1\n\nE1');
    await page.locator('#step-5 .tbe-toggle button').nth(1).click();
    await step(6);
    await page.locator('#step-6 button[data-on-click^="addMedia"]').first().click();
    await page.locator('#step-6 button[data-on-click^="addVocab"]').first().click();
    await page.locator('[data-on-click="saveStoryDraft()"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click();

    await speak(page, 'el');
    await each(expectGreek, 'Create a story');

    await expect(page.locator('#story-title')).toHaveValue('S1');
    await expect(page.locator('#story-specialization')).toHaveValue('tourism');
    await expect(page.locator('#story-week'), 'the week the teacher chose, not the template’s').toHaveValue('4');
    await expect(page.locator('#step-3 .scene-character').first().locator('option:checked')).toHaveText('C1');
    await expect(page.locator('#scaffold-high')).toHaveValue('T1\nF1: ___\nW1 ___ W2\n[ ] K1\n\nE1');

    // The preview holds the page while it is open, so it is opened in Greek.
    await page.locator('[data-on-click="previewFullStory()"]').click();
    await expectGreek(page, 'Story preview');
    await page.locator('#story-preview-close').click();

    await speak(page, 'en');
    await each(expectEnglish, 'Create a story');
});

test('a scene being built keeps its station and its unsaved work', async ({ page }) => {
    await library(page, 'scene-builder');
    await page.locator('#sb-scenario-select').selectOption({ index: 2 });
    await page.locator('#sb-location-select').selectOption({ index: 1 });
    await page.locator('#sb-library-btn').click();
    await page.locator('.slib-card').first().click();
    const canvas = page.locator('#sb-canvas');
    await expect(canvas).toBeVisible();
    await settled(page);
    const { width, height } = await canvas.boundingBox();
    await canvas.click({ position: { x: width * 0.3, y: height * 0.4 } });
    await page.fill('#sb-hs-1-label-en', 'H1');
    for (const summary of await page.locator('#sb-hs-1 summary').all()) {
        if (!await summary.evaluate((s) => s.parentElement.open)) await summary.click();
    }
    await page.selectOption('#sb-hs-1-anim-type', 'airflow');

    const kept = async (when) => {
        expect(await page.locator('#sb-location-select').evaluate((s) => s.selectedIndex), `${when}: the station`).toBe(1);
        await expect(page.locator('#sb-hs-1-label-en'), `${when}: the unsaved hotspot`).toHaveValue('H1');
    };

    await speak(page, 'el');
    await expectGreek(page, 'Scene Builder, hotspots');
    await kept('after «ΕΛ»');
    await expect(page.locator('#sb-hs-1-anim-type'), 'an open part of the card stays open').toBeVisible();

    await page.locator('[data-sb-mode="objects"]').click();
    await page.locator('#sb-pool-strip .sbo-tile').first().click();
    await expect(page.locator('#sb-canvas-objects .sbo-item')).toHaveCount(1);
    await speak(page, 'en');
    await expectEnglish(page, 'Scene Builder, objects');
    await speak(page, 'el');
    await expectGreek(page, 'Scene Builder, objects');
    await expect(page.locator('#sb-canvas-objects .sbo-item'), 'the object placed').toHaveCount(1);

    // Going to another part of the library and back went to the first station,
    // and the hotspots not yet published were gone.
    await library(page, 'subjects-manager');
    await library(page, 'scene-builder');
    await page.locator('[data-sb-mode="hotspots"]').click();
    await kept('after another tab');
});

test('a ready story being edited', async ({ page }) => {
    const tab = async (n) => { await page.locator(`.edit-tab[data-tab="${n}"]`).click(); await settled(page); };
    await library(page, 'content-editor');
    await page.locator('button[data-on-click="showStoryMode(\'edit\')"]').click();
    await page.locator('#edit-scenario-select').selectOption({ index: 2 });
    await expect(page.locator('#editor-panels')).toBeVisible();
    await settled(page);
    const story = await page.locator('#edit-scenario-select').inputValue();
    await tab(5);
    await page.locator('#writing-location-select').selectOption({ index: 1 });
    await page.fill('#edit-writing-instructions', 'I1');

    await speak(page, 'el');
    await expect(page.locator('#edit-scenario-select')).toHaveValue(story);
    await expect(page.locator('#edit-writing-instructions')).toHaveValue('I1');
    expect(await page.locator('#writing-location-select').evaluate((s) => s.selectedIndex)).toBe(1);
    await expect(page.locator('#edit-week')).toHaveValue(/^Εβδομάδα \d$/);
    await expect(page.locator('#edit-specialization')).toHaveValue(/[α-ω]/);
    for (const n of [5, 6, 1, 2, 3, 4]) {
        await tab(n);
        await expectGreek(page, `Edit a ready story, tab ${n}`);
    }

    // A save fills the list again. The story stayed open, and the list said
    // "Choose a scenario" above it.
    const named = () => page.locator('#edit-scenario-select option:checked').textContent();
    const before = await named();
    await page.locator('[data-on-click="saveScenarioChanges()"]').click();
    await expect(page.locator('#save-status')).toContainText('Αποθηκεύτηκε!');
    expect(await named(), 'the list still names the story after a save').toBe(before);

    await speak(page, 'en');
    await expect(page.locator('#save-status')).toHaveText(/Saved!|Editing custom version/);
    for (const n of [4, 5, 6, 1, 2, 3]) {
        await tab(n);
        await expectEnglish(page, `Edit a ready story, tab ${n}`);
    }
});

test('the forms and the print materials', async ({ page }) => {
    // The New class form.
    await page.locator('#mc-v2-new-class-btn').click();
    await page.locator('input[name="mc-v2-track"][value="tourism"]').check({ force: true });
    await page.selectOption('#mc-v2-new-cefr', 'A2');
    await page.selectOption('#mc-v2-new-deliberation', '45');
    await speak(page, 'el');
    await expectGreek(page, 'New class');
    await expect(page.locator('input[name="mc-v2-track"][value="tourism"]')).toBeChecked();
    await expect(page.locator('#mc-v2-new-cefr')).toHaveValue('A2');
    await expect(page.locator('#mc-v2-new-deliberation')).toHaveValue('45');
    await speak(page, 'en');
    await expectEnglish(page, 'New class');

    // A subject of the teacher's own: its form said "New subject" after the
    // switch while an existing one was being edited.
    await library(page, 'subjects-manager');
    await page.locator('#subject-new-btn').click();
    await page.fill('#subject-name-en', 'N1');
    await page.fill('#subject-name-el', 'N1');
    await page.locator('#subject-save-btn').click();
    await page.locator('#subjects-list button', { hasText: 'Edit' }).first().click();
    await expect(page.locator('#subject-editor-heading')).toHaveText('Edit subject');
    const colour = page.locator('input[name="subject-color"]').last();
    await colour.check({ force: true });
    await speak(page, 'el');
    await expect(page.locator('#subject-editor-heading')).toHaveText('Επεξεργασία ειδικότητας');
    await expect(page.locator('input[name="subject-color"]').last()).toBeChecked();
    await expectGreek(page, 'Edit subject');
    await speak(page, 'en');
    await expectEnglish(page, 'Edit subject');

    // Print materials, opened from a class's lesson.
    await page.locator(`.tab-nav .tab-btn[data-on-click*="'my-classes'"]`).click();
    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await page.locator('#mc-class-tabs [role="tab"][data-tab="session"]').click();
    await page.locator('#mc-session-print-btn').click();
    const cards = page.locator('#station-cards-scenario');
    await expect(cards.locator('option')).not.toHaveCount(1);
    for (const part of ['#print-lang-select', '#base-url', '#station-cards-scenario']) {
        await expect(page.locator(part), 'what can be printed is on screen').toBeInViewport({ ratio: 1 });
    }
    const lesson = await cards.inputValue();
    await speak(page, 'el');
    await expect(page.locator('#station-cards-preset-note')).toContainText('Demo · Tourism & Hospitality');
    await expect(cards).toHaveValue(lesson);
    await expectGreek(page, 'Station cards');
    await page.locator('.materials-sub-tab[data-on-click*="cards-section"]').click();
    await page.locator('#cards-scenario-select').selectOption({ index: 3 });
    const kit = await page.locator('#cards-scenario-select').inputValue();
    await speak(page, 'en');
    await expect(page.locator('#cards-scenario-select')).toHaveValue(kit);
    await expectEnglish(page, 'Printed station kits');
});

test('an open class keeps its name, and what is being typed in it', async ({ page }) => {
    const tab = async (name) => { await page.locator(`#mc-class-tabs [role="tab"][data-tab="${name}"]`).click(); await settled(page); };
    const words = () => page.locator('#my-classes').innerText();

    // The class's name gave way to "Select a class to begin".
    await page.locator('.mc-class-btn', { hasText: 'HVAC' }).click();
    for (const name of ['settings', 'teams', 'session', 'grading']) {
        await tab(name);
        const before = await words();
        expect(before).toContain('Demo · HVAC & Refrigeration');
        await speak(page, 'el');
        await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Demo · HVAC & Refrigeration');
        await speak(page, 'en');
        await expect.poll(words, `the ${name} tab, after «ΕΛ» and «EN»`).toBe(before);
    }

    // A new name for the class, not saved yet.
    await tab('settings');
    await page.fill('#mc-settings-rename-input', 'N2');
    await speak(page, 'el');
    await expect(page.locator('#mc-settings-rename-input')).toHaveValue('N2');
    await speak(page, 'en');

    // A grade half written: its form closed, and the feedback was gone.
    await tab('grading');
    const form = page.locator('.mc-grade-row');
    await page.getByRole('button', { name: 'Grade team report' }).first().click();
    await expect(form.locator('input')).toBeFocused();
    await form.locator('input').fill('15/20');
    await form.locator('textarea').fill('F1');
    // The comment has a line of its own, not the room that the buttons leave
    // in a card of this width.
    await form.evaluate((row) => { row.style.width = '496px'; });
    const wide = async (field) => Math.round((await form.locator(field).boundingBox()).width);
    expect(await wide('textarea')).toBe(await wide('input'));
    await speak(page, 'el');
    await expect(form.locator('input')).toHaveValue('15/20');
    await expect(form.locator('textarea')).toHaveValue('F1');
    await expect(form.locator('[type="submit"]')).toHaveText('Αποθήκευση βαθμού');
    await tab('teams');
    await tab('grading');
    await expect(form.locator('textarea'), 'after another tab').toHaveValue('F1');
    await form.locator('[data-act="cancel"]').click();
    await speak(page, 'en');
    await expect(page.getByRole('button', { name: 'Grade team report' }).first()).toBeEnabled();
    await expect(form, 'a form the teacher closed stays closed').toHaveCount(0);
});

test('the live dashboard keeps the team the teacher chose', async ({ page }) => {
    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await page.locator('#mc-class-tabs [role="tab"][data-tab="session"]').click();
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/teacher-dashboard\/index\.html/);
    const card = page.locator('#groups-grid .group-card').first();
    const team = await card.getAttribute('data-group-id');
    await card.click();
    const badge = page.locator('#selected-group-name');
    await expect(badge).toHaveText(team);
    for (const lang of ['el', 'en']) {
        await speak(page, lang);
        await expect(badge, `after «${lang}»: "None chosen" over an open team`).toHaveText(team);
    }
});

test('Analytics calls a story by its name, and an open report follows the switch', async ({ page }) => {
    await page.locator('.tab-nav .tab-btn[data-on-click*="\'analytics-hub\'"]').click();
    const la = page.frameLocator('#dashboard-frame');
    const story = (body, i) => la.locator(`${body} td:nth-child(2)`).nth(i);
    const code = /hvac-refrigeration|tourism-\d/;

    await la.locator('[data-on-click*="\'teams\'"]').click();
    await expect(story('#team-table-body', 0)).toHaveText(/^[A-Z][^Α-Ωα-ω]{8,}$/);
    await expect(la.locator('#team-table-body')).not.toContainText(code);
    await speak(page, 'el');
    await expect(story('#team-table-body', 0)).toHaveText(/^[Α-ΩΆ-Ώ].*[α-ωά-ώ]{4}/);
    await expect(la.locator('#team-table-body')).not.toContainText(code);

    await la.locator('.tab-navigation .tab-btn', { hasText: 'Αναφορές' }).click();
    const list = '#submissions-list tbody';
    await expect(story(list, 0)).toHaveText(/^[Α-ΩΆ-Ώ].*[α-ωά-ώ]{4}/);
    const named = await story(list, 0).innerText();
    await la.locator(`${list} .btn`).first().click();
    await expect(la.locator('#grade-scenario')).toHaveText(named);
    await expect(la.locator('#grading-modal [data-on-click="closeSubmissionModal()"]').first()).toHaveAccessibleName('Κλείσιμο');
    const written = await la.locator('#grade-content').innerText();
    await speak(page, 'en');
    await expect(la.locator('#grading-modal')).toBeVisible();
    await expect(la.locator('#grade-scenario')).toHaveText(/^[A-Z][^Α-Ωα-ω]{8,}$/);
    await expect(la.locator('#grade-content')).toHaveText(written, { useInnerText: true });
});

test('a message on screen is said again in the new language', async ({ page }) => {
    // As on a network that lets the pages through and not the sign-in service.
    await page.addInitScript(() => {
        sessionStorage.clear(); // not the demo
        Object.defineProperty(window, 'IS_FIREBASE_CONFIGURED', { get: () => true, set() {} });
    });
    const strip = page.locator('body > [role="alert"]').last();
    for (const url of ['/teacher-login.html', '/hub.html']) {
        await page.goto(url);
        await expect(strip, url).toContainText('Cannot reach the sign-in service');
        await speak(page, 'el');
        await expect(strip, url).toContainText(/^Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή Η σελίδα δεν μπόρεσε/);
        await speak(page, 'en');
        await expect(strip, url).toContainText('Check your connection or your school network');
    }
});
