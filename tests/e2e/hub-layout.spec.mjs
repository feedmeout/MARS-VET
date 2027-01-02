/**
 * The class workspace of the teacher hub as a first-time teacher meets it in
 * the open demo, at
 * a first-time teacher's widths, a 1366 px laptop and a 390 px phone:
 *
 *   - a class opens on Teams, or on Session while its lesson runs; Settings is
 *     the last tab;
 *   - the "Needs attention" panel is open beside the class whose lesson runs
 *     and folded to a button beside another, which then has the room: every
 *     team card in sight;
 *   - the counts add up ("Students: 15 · In teams: 11 · Waiting: 4");
 *   - the session card has one clock line, and "Print materials for the
 *     lesson" opens station cards or the paper kit preset to the class;
 *   - Help starts with the first lesson in five steps, under a link to the
 *     teacher videos;
 *   - "Delete all teams" waits in a menu, and the × targets are 44 px.
 *
 * The rules behind them are run in tests/unit/class-workspace-layout and
 * session-print-and-help-steps.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});
test.skip(({ isMobile }) => isMobile, 'each test sets its own viewport');

const HVAC = 'HVAC & Refrigeration';
const TOURISM = 'Tourism & Hospitality';

async function enterAsTeacher(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn', { hasText: 'Tourism' })).toBeVisible();
}

const openClass = (page, name) => page.locator('.mc-class-btn', { hasText: name }).click();
const selectedTab = (page) => page.locator('#mc-class-tabs [role="tab"][aria-selected="true"]');

test('a class opens on Teams with the room to show every team; the running class opens on Session beside its panel', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await openClass(page, HVAC);
    await expect(page.locator('#mc-class-tabs [role="tab"]')).toHaveText(['Teams', 'Session', 'Grading', 'Settings']);
    await expect(selectedTab(page)).toHaveText('Teams');
    // The demo's lesson runs in the Tourism class: beside HVAC the panel is a
    // button that keeps the count.
    const toggle = page.locator('#mc-attn-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#attn-panel')).toBeHidden();
    await expect(toggle).toContainText('Needs attention');
    const detail = await page.locator('#mc-detail').boundingBox();
    expect(detail.width).toBeGreaterThan(900);
    await expect(page.locator('#mc-student-roster-container')).toContainText('Students: 15 · In teams: 11 · Waiting: 4', { timeout: 20_000 });
    const cards = page.locator('#mc-teams-container .tm8-card');
    await expect(cards).toHaveCount(3);
    for (const box of await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
        expect(box.right, 'every card inside the workspace').toBeLessThanOrEqual(detail.x + detail.width + 1);
        expect(box.width).toBeGreaterThan(200);
    }

    await openClass(page, TOURISM);
    await expect(selectedTab(page)).toHaveText('Session');
    await expect(page.locator('#attn-panel')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#mc-session-status-content .mc-session-clock'))
        .toHaveText(/^Running \d+ min( · locks automatically at \d{2}:\d{2})?$/);
    // The teacher folds it; it stays folded, as chosen.
    await toggle.click();
    await expect(page.locator('#attn-panel')).toBeHidden();
    await openClass(page, HVAC);
    await openClass(page, TOURISM);
    await expect(page.locator('#attn-panel')).toBeHidden();
});

async function openLessonPrint(page, condition) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(() => sessionStorage.setItem('camera-ar-test', '1')); // The ordinary demo hides station cards.
    await enterAsTeacher(page);
    await openClass(page, TOURISM);
    await expect(selectedTab(page)).toHaveText('Session');
    await page.evaluate((condition) => {
        const name = window.AppState.getSelectedClassName();
        const pins = window.getConditionAssignments();
        if (condition) pins[name] = { condition };
        else delete pins[name];
        localStorage.setItem('marsvet-condition-assignments', JSON.stringify(pins));
    }, condition);
    await page.getByRole('button', { name: 'Print materials for the lesson' }).click();
    await expect(page.locator('#instructional-materials')).toBeVisible();
}

for (const condition of [null, 'AR_SYMMETRIC']) {
    test('"Print materials for the lesson" opens camera station cards for ' + (condition || 'an unpinned class'), async ({ page }) => {
        await openLessonPrint(page, condition);
        await expect(page.locator('#qr-section')).toBeVisible();
        await expect(page.locator('#cards-section')).toBeHidden();
        await expect(page.locator('#station-cards-scenario')).toHaveValue('tourism-04');
        await expect(page.locator('#station-cards-preset-note')).toContainText('Demo · Tourism & Hospitality');
        await expect(page.locator('#qr-section').getByRole('button', { name: 'Station cards' })).toBeVisible();
    });
}

test('"Print materials for the lesson" opens the paper kit for a paper-pinned class', async ({ page }) => {
    await openLessonPrint(page, 'PAPER_SYMMETRIC');
    await expect(page.locator('#cards-section')).toBeVisible();
    await expect(page.locator('#qr-section')).toBeHidden();
    const list = page.locator('#cards-scenario-select');
    await expect(list.locator('option:checked')).toHaveText(/^Week 4 · The Season Handover/);
    await expect(page.locator('#cards-preset-note')).toContainText('Set for Demo · Tourism & Hospitality');
    await expect(page.locator('#cards-section').getByRole('button', { name: 'Print the team sheets' })).toBeVisible();
    // Its pages, at once. A class of a paper condition is observed: the observer's sheet stands behind the teacher's.
    await expect(page.locator('#physical-cards-output .cm-sheet')).toHaveCount(11);
    await expect(page.locator('#physical-cards-output .cm-sheet').last()).toHaveAttribute('data-cm', 'observer');
    await expect(page.locator('#print-mech-select')).toHaveValue('SYMMETRIC');
});

test('Help starts with the first lesson in five steps, Research mode below', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Help' }).click();
    const first = page.locator('#help-first-lesson');
    await expect(first).toBeVisible();
    await expect(first.locator('h2')).toHaveText(/Your first lesson in 5 steps/);
    await expect(first.locator('.help-step')).toHaveCount(5);
    const [stepsY, researchY] = await Promise.all([first.boundingBox(), page.locator('#help-research-mode-toggle').boundingBox()]);
    expect(stepsY.y).toBeLessThan(researchY.y);
    await first.getByRole('button', { name: /Teams tab/ }).click();
    await expect(page.locator('#my-classes')).toBeVisible();
    await expect(selectedTab(page)).toHaveText('Teams');
});

// Until 2 January 2027 the steps stood five in a row: 150 px for a text, later
// 194, so a justified line held two words, up to 7 em apart in a browser that
// cannot hyphenate Greek. The cards of the research conditions, four in a row,
// and those of Data collection, in the first four of five places, were alike.
test('on a laptop the texts of Help and of Data collection have the width their justified lines need', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await enterAsTeacher(page);
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Help' }).click();
    await expect(page.locator('#help-first-lesson')).toBeVisible();
    // A row for each step: number, title, text, button.
    const steps = await page.locator('.help-step').evaluateAll((rows) => rows.map((row) => {
        const [number, title, text, button] = ['.help-step__n', 'strong', 'p', '.help-step__go'].map((sel) => row.querySelector(sel).getBoundingClientRect());
        return { wide: text.width > 480, inOrder: number.right < title.left && title.right <= text.left && text.right <= button.left };
    }));
    expect(steps).toEqual(Array(9).fill({ wide: true, inOrder: true }));
    // Shown in research mode only, which the demo leaves off.
    await page.evaluate(() => document.body.classList.add('mv-research-mode'));
    const places = await page.locator('#help .rc-grid').evaluateAll((grids) => grids.map((grid) => [...grid.children].map((card) => {
        const box = card.getBoundingClientRect(), all = grid.getBoundingClientRect();
        return [box.left < all.left + 5 ? 'left' : 'right', Math.round((box.top - all.top) / box.height)].join(' ');
    })));
    expect(places, 'the conditions two by two').toEqual([['left 0', 'right 0', 'left 1', 'right 1'], ['left 0', 'right 0']]);

    await page.locator('nav.tab-nav').getByRole('button', { name: 'Analytics' }).click();
    await page.evaluate(() => window.ahSwitchSubtab('data', document.querySelector('[data-ah-tab="data"]')));
    const card = page.locator('.data-card:visible');
    await expect(card.first()).toBeVisible();
    const rows = await card.evaluateAll((cards) => cards.map((c) => ({
        y: Math.round(c.getBoundingClientRect().top), text: c.querySelector('p').getBoundingClientRect().width,
    })));
    expect(Math.min(...rows.map((r) => r.text))).toBeGreaterThan(215);
    expect(new Set(rows.map((r) => r.y)).size, 'the four of them in one row').toBe(1);
});

for (const [device, viewport, lang, name] of [
    ['a laptop', { width: 1366, height: 768 }, 'en', 'Open the videos'],
    ['a phone', { width: 390, height: 844 }, 'el', 'Άνοιγμα των βίντεο'],
]) {
    test(`on ${device}, Help opens the teacher videos in a tab of their own (${lang})`, async ({ page, context }) => {
        const folder = 'https://drive.google.com/drive/folders/1llmwqhpRbNJgQvwbMGk1W0XApeDp6Bri';
        await context.route('https://drive.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>the folder</title>' }));
        await page.setViewportSize(viewport);
        await enterAsTeacher(page);
        await page.locator(`.mv-lang-opt[data-lang="${lang}"]`).first().click();
        await page.locator('nav.tab-nav').getByRole('button', { name: lang === 'el' ? 'Βοήθεια' : 'Help' }).click();
        const link = page.locator('#help-videos').getByRole('link', { name });
        await expect(link).toBeInViewport({ ratio: 1 });
        const box = await link.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(44);
        // The demo turns the platform's own links into demo tabs; this one leaves the platform.
        const [videos] = await Promise.all([context.waitForEvent('page'), link.click()]);
        await expect(videos).toHaveURL(folder);
        await expect(videos).toHaveTitle('the folder');
        await expect(page.locator('#help-first-lesson')).toBeVisible();
    });
}

test('on a phone: "Delete all teams" waits in a menu, and each × is a 44 px target that overlaps no other', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterAsTeacher(page);
    await openClass(page, TOURISM);
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Teams' }).click();
    const container = page.locator('#mc-teams-container');
    await expect(container.locator('.tm8-card').first()).toBeVisible({ timeout: 20_000 });
    await expect(container.getByRole('button', { name: 'Delete all teams' })).toBeHidden();
    await container.locator('.tm8-more > summary').click();
    await expect(container.getByRole('button', { name: 'Delete all teams' })).toBeVisible();
    // The × targets in sight: on a phone a student who has joined is listed
    // once, as a member, so the roster's own row for them is not drawn
    // (teacher-phone.spec.mjs).
    const boxes = (await container.locator('.tm8-card').first().locator('.tm8-x').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON())))
        .filter((b) => b.width > 0 && b.height > 0);
    expect(boxes.length).toBeGreaterThan(3);
    for (const b of boxes) {
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
    }
    for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].top, 'the next × starts below the one before').toBeGreaterThanOrEqual(boxes[i - 1].bottom - 0.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

/**
 * The lists of the Session and Settings tabs were narrower than their Greek
 * words: «45 λεπτά (προεπιλογ», «B1 (μέτρια γνώση, προεπ».
 * Fails against the unmodified tree: 1 of 1.
 */
test('in Greek, the lists of a lesson and of a class\'s settings show the whole of what is chosen', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('.mv-lang-opt[data-lang="el"]:visible').click();
    await openClass(page, HVAC);
    for (const width of [768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        for (const [tab, lists] of [['Μάθημα', ['#mc-session-autolock']], ['Ρυθμίσεις', ['#mc-settings-cefr', '#mc-settings-deliberation']]]) {
            await page.locator('#mc-class-tabs [role="tab"]', { hasText: tab }).click();
            for (const list of lists) {
                await expect(page.locator(list)).toBeVisible();
                const { has, needs } = await page.locator(list).evaluate((el) => {
                    const free = el.cloneNode(true);
                    free.removeAttribute('id');
                    free.style.cssText += '; position: absolute; width: auto; visibility: hidden;';
                    el.after(free);
                    const needs = free.offsetWidth;
                    free.remove();
                    return { has: el.offsetWidth, needs };
                });
                expect(has, `${list} at ${width} px`).toBeGreaterThanOrEqual(needs);
            }
        }
    }
});
