/**
 * The word bank on the writing page, in the browser: at every station a class
 * at any level sees six words or more, whole, each one a button as tall as a
 * finger on a phone. On a Greek page each has its Greek under it, on an English
 * page none has, and a tap writes the English word alone.
 *
 * The pages are the open demo's (demo.html, "Enter as a student"). The stations
 * and levels are put on the writing page one after the other, as app.js itself
 * shows them. Which words they are: tests/unit/word-bank-every-level.test.mjs.
 *
 * Fails against the unmodified tree: 2 of 2.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/**
 * demo.html → student → the training mission, in Greek → its first writing task, with the writing help open. The
 * dictionary comes last, as on the way back from a station's scene: the station's own term gets its Greek then.
 */
async function openHelp(page) {
    let arrive;
    const held = new Promise((done) => { arrive = done; });
    await page.route('**/js/vocab-spec.json', async (route) => { await held; await route.continue(); });
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await page.selectOption('#role-select', 'recorder');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card[data-scenario-id="week0-ministry-01"]').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await page.locator('#language-toggle-btn .mv-lang-opt[data-lang="el"]').click();
    await page.click('#writing-task-btn');
    await page.locator('#scaffolding-section > summary').click();
    const term = page.locator('#ws-word-bank .ws-chip').first();
    await expect(term).toHaveText(/^[a-z -]+$/i);
    arrive();
    await expect(term).toContainText(/[Ͱ-Ͽ]/);
}

/** Every station at every level: how many were shown, and what is wrong with their words. */
const everyStation = (page, lang) => page.evaluate((lang) => {
    const { app } = window;
    const wrong = [];
    let shown = 0;
    app.setLanguage(lang);
    app.showScreen('writing-screen');
    for (const [sector, { scenarios }] of Object.entries(window.SCENARIOS_DATA)) {
        for (const scenario of scenarios) {
            app.currentSpecialization = sector;
            app.currentScenario = app._normalizeScenarioShape(scenario);
            for (let i = 0; i < scenario.locations.length; i++) {
                for (const level of ['A1', 'A2', 'B1', 'B2']) {
                    localStorage.setItem('marsvet-class-cefr-level', level);
                    app.currentLocationIndex = i;
                    app.showWritingTask();
                    document.getElementById('scaffolding-section').open = true;
                    const bank = document.getElementById('ws-word-bank');
                    if (bank.style.display === 'none') app.toggleWritingSupport('wordBank');
                    const box = bank.getBoundingClientRect();
                    const words = [...bank.querySelectorAll('.ws-chip')];
                    const at = `${scenario.id} station ${i + 1} at ${level}`;
                    if (words.length < 6 || !box.height) wrong.push(`${at}: ${words.length} words`);
                    for (const word of words) {
                        const r = word.getBoundingClientRect(), greek = word.querySelector('.ws-chip-el[lang="el"]');
                        if (r.left < box.left || r.right > box.right || word.scrollWidth > word.clientWidth + 1) wrong.push(`${at}: "${word.textContent}" is cut`);
                        if (matchMedia('(pointer: coarse)').matches && r.height < 43.5) wrong.push(`${at}: "${word.textContent}" is ${r.height}px tall`);
                        if (lang === 'el' ? !greek || !greek.textContent : /[Ͱ-Ͽ]/.test(word.textContent)) wrong.push(`${at}: "${word.textContent}" on a page in ${lang}`);
                    }
                    shown++;
                }
            }
        }
    }
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page is wider than the screen');
    return { shown, wrong: wrong.slice(0, 12) };
}, lang);

for (const [screen, use] of [['a phone', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }], ['a computer', { viewport: { width: 1280, height: 900 } }]]) {
    test.describe(`on ${screen}`, () => {
        test.use({ ...use, serviceWorkers: 'block' });

        test('every station gives a class at any level six whole words, with their Greek on a Greek page', async ({ page }) => {
            await openHelp(page);

            // A student taps a word: the English goes into the blank they write in.
            const word = page.locator('#ws-word-bank .ws-chip').last(), blank = page.locator('#structured-response input.template-field:not([type="number"])').last();
            const english = await word.evaluate((el) => el.firstChild.textContent);
            await expect(word).toContainText(/[Ͱ-Ͽ]/);
            await blank.click();
            await word.click();
            await expect(blank).toHaveValue(english + ' ');

            for (const lang of ['el', 'en']) expect(await everyStation(page, lang), lang).toEqual({ shown: 128, wrong: [] });
        });
    });
}
