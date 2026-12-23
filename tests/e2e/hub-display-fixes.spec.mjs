/**
 * The teacher hub's decided display fixes, in the open demo, at the widths a teacher uses (a 1366 px laptop and a 390 px phone):
 *
 *   - decision 27: on a phone the Teams tab's student rows are about 60 px,
 *     the team menu beside the name (they were about 95 px);
 *   - decision 5: the Form teams menu and the team cards say "Team of 4",
 *     "Team of 3", "Pair";
 *   - decision 14: after a class is deleted, another class's Teams tab offers
 *     "Take all off" for the students still on its teams, and one press frees
 *     them all;
 *   - decision 30: the three print buttons appear once a scenario is chosen,
 *     and the address box and the scenario list have labels.
 *
 * The rules behind them are run in tests/unit/team-size-plain-labels,
 * take-all-off-deleted-class, teacher-formed-team-size and
 * print-materials-print-buttons.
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

async function openTeams(page, cls) {
    await page.locator('.mc-class-btn', { hasText: cls }).click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText(cls);
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Teams' }).click();
    await expect(page.locator('#mc-student-roster-container .mcsr-row').first()).toBeVisible({ timeout: 20_000 });
}

test('opening a class names it, brings focus to its heading and keeps the selected class in the list', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await enterAsTeacher(page);
    const tourism = page.locator('.mc-class-btn', { hasText: TOURISM });
    await tourism.press('Enter');
    const title = page.locator('#mc-detail-title');
    await expect(title).toHaveText(/Tourism/);
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    await expect(tourism).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Tab');
    await expect(page.locator('#mc-class-tabs [role="tab"][aria-selected="true"]')).toBeFocused();
    const hvac = page.locator('.mc-class-btn', { hasText: HVAC });
    await hvac.focus();
    await page.evaluate(() => mcRenderClassList());
    await expect(hvac).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(title).toHaveText(/HVAC/);
    await expect(title).toBeFocused();
    await expect(tourism).not.toHaveAttribute('aria-current', 'true');
});

test('section tabs keep focus when a class opens its team, session, grading or settings panel', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('.mc-class-btn', { hasText: TOURISM }).press('Enter');
    const tab = name => page.locator(`#mc-class-tabs [data-tab="${name}"]`);
    await tab('session').press('Enter');
    await expect(tab('session')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#mc-open-live-dashboard-btn')).toBeFocused();
    await tab('session').focus();
    for (const [key, name] of [['ArrowRight', 'grading'], ['End', 'settings'], ['ArrowRight', 'teams'], ['ArrowLeft', 'settings'], ['Home', 'teams']]) {
        await page.keyboard.press(key);
        await expect(tab(name)).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(tab(name)).toBeFocused();
        await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
        await expect(tab(name)).toHaveAttribute('aria-controls', 'mc-sub-' + name);
        await expect(page.locator('#mc-sub-' + name)).toHaveAccessibleName(await tab(name).innerText());
    }
});

test('on a phone a student row is about 60 px, with the team menu beside the name', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterAsTeacher(page);
    await openTeams(page, TOURISM);
    const rows = page.locator('#mc-student-roster-container .mcsr-list > .mcsr-row');
    const heights = await rows.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(10);
    expect(Math.max(...heights), `row heights ${heights.join(', ')}`).toBeLessThanOrEqual(64);
    // The menu shares the name's line: same top, to the right of it.
    const row = rows.first();
    const [nameBox, menuBox] = await Promise.all([row.locator('div').first().boundingBox(), row.locator('select').boundingBox()]);
    expect(menuBox.x).toBeGreaterThan(nameBox.x + nameBox.width - 1);
    expect(Math.abs((menuBox.y + menuBox.height / 2) - (nameBox.y + nameBox.height / 2))).toBeLessThan(12);
    // The "joined" badge rides on the e-mail line, and nothing scrolls sideways.
    await expect(row.locator('.mcsr-mail .mcsr-joined')).toHaveText('joined');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a pasted email column only filters existing accounts and Select all still takes waiting students only', async ({ page }) => {
    await enterAsTeacher(page);
    await openTeams(page, TOURISM);
    const roster = page.locator('#mc-student-roster-container');
    const search = roster.getByPlaceholder('Search name or email');
    const rows = roster.locator('.mcsr-row:visible');
    const ticks = roster.locator('.mcsr-tick:checked');
    await search.fill(' StudentL@classroom.local\nstudentl@classroom.local\n\nstudentn@classroom.local\nstudentb@classroom.local\nl@classroom.local');
    await expect(rows).toHaveCount(3);
    await expect(roster.getByRole('status').filter({ hasText: '3 of 4' })).toBeVisible();
    await expect(ticks).toHaveCount(0);
    await roster.getByLabel('Select all waiting').check();
    expect(await ticks.evaluateAll(els => els.map(e => e.dataset.email).sort()))
        .toEqual(['studentl@classroom.local', 'studentn@classroom.local']);
    await roster.getByLabel('Select all waiting').uncheck();
    await search.fill('Paper Name Sample\nstudentn@classroom.local');
    await expect(rows).toHaveCount(0);
    await expect(roster.getByRole('status').filter({ hasText: 'only email addresses' })).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('Paper Name Sample'))).toBe(false);
    await search.fill('Student N');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('studentn@classroom.local');
});

test('team sizes read "Team of 4", "Team of 3", "Pair"', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await openTeams(page, HVAC);
    const menu = page.getByLabel('Team size', { exact: true });
    await expect(menu.locator('option')).toHaveText(['Team of 4', 'Team of 3', 'Pair']);
    expect(await menu.locator('option').evaluateAll((os) => os.map((o) => o.value))).toEqual(['4', '3', '2']);
    await expect(page.locator('.tm8-card .tm8-card-size').first()).toHaveText('Team of 4');
});

test('after a class is deleted, "Take all off" frees its students in one go', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await page.locator('.mc-class-btn', { hasText: HVAC }).click();
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Settings' }).click();
    await page.getByRole('button', { name: 'Delete the class' }).click();
    const del = page.getByRole('dialog');
    await expect(del).toContainText('press "Take all off", or "Take off the team" for one student');
    await del.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('.mc-class-btn', { hasText: HVAC })).toHaveCount(0);

    await openTeams(page, TOURISM);
    const offer = page.locator('#mc-student-roster-container .mcsr-takeall');
    await expect(offer).toContainText('students are still on teams of a class that is not in your list', { timeout: 20_000 });
    const waitingBefore = await page.locator('#mc-student-roster-container .mcsr-list > .mcsr-row select').evaluateAll(
        (ss) => ss.filter((s) => s.value === '').length);
    await offer.getByRole('button', { name: 'Take all off' }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm).toContainText('Student A');
    await confirm.getByRole('button', { name: 'Take all off' }).click();
    await expect(page.locator('#mcsr-status')).toContainText('students are off those teams and can be placed now', { timeout: 20_000 });
    await expect(offer).toHaveCount(0);
    const waitingAfter = await page.locator('#mc-student-roster-container .mcsr-list > .mcsr-row select').evaluateAll(
        (ss) => ss.filter((s) => s.value === '').length);
    expect(waitingAfter).toBeGreaterThan(waitingBefore);
});

test('a chosen scenario shows its pages and the print buttons; the address box and the list are labelled', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Content Library' }).click();
    await page.getByRole('button', { name: 'Print Materials' }).click();
    await expect(page.getByLabel('Address the QR code opens')).toBeVisible();
    await page.getByRole('button', { name: 'Printed station kits (no app)' }).click();
    const cards = page.locator('#cards-section'), sheets = page.locator('#physical-cards-output .cm-sheet'), note = page.locator('#cards-print-note');
    const buttons = ['Print the team sheets', 'Print the teacher sheet'];
    for (const name of buttons) await expect(cards.getByRole('button', { name })).toBeHidden();
    await expect(note).toBeHidden();
    const list = cards.getByLabel('Scenario', { exact: true });
    const option = list.locator('option', { hasText: 'The Season Handover' }).first();
    await expect(option).toBeAttached({ timeout: 20_000 });
    await list.selectOption({ label: (await option.textContent()).trim() });
    await expect(sheets, 'four sides for each of its two stations, and the two of the teacher\'s sheet').toHaveCount(10);
    for (const name of buttons) await expect(cards.getByRole('button', { name })).toBeVisible();
    await expect(note).toContainText('Each team gets 4 sheets of A4, printed on both sides: 2 for each station.');
    await list.selectOption({ index: 0 });
    await expect(sheets).toHaveCount(0);
    for (const name of buttons) await expect(cards.getByRole('button', { name })).toBeHidden();
    await expect(note).toBeHidden();
});

test('the print language is chosen beside the QR card too, and what is on screen follows the menus', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Content Library' }).click();
    await page.getByRole('button', { name: 'Print Materials' }).click();
    const language = page.getByLabel('Print language'), card = page.locator('#qr-output .qr-card');
    await expect(language).toBeVisible();
    await page.getByRole('button', { name: 'Generate QR Code' }).click();
    await expect(card).toContainText('Scan to open');
    await language.selectOption('el');
    await expect(card).toContainText('Σαρώστε για να ανοίξει');
    await expect(card.locator('canvas')).toBeVisible();

    await page.getByRole('button', { name: 'Printed station kits (no app)' }).click();
    await expect(language).toBeVisible();
    const list = page.locator('#cards-scenario-select'), kit = page.locator('#physical-cards-output'), sheets = kit.locator('.cm-sheet');
    await expect(sheets, 'no scenario, no pages').toHaveCount(0);
    await list.selectOption({ index: 2 });
    await expect(kit).toContainText('Βήμα 1: Έλεγχος');
    const all = await sheets.count(), title = await kit.locator('.cm-title b').first().textContent();
    await language.selectOption('en');
    await expect(kit).toContainText('Step 1: Check');
    await expect(sheets).toHaveCount(all);
    await language.selectOption('el');
    await expect(kit.locator('.cm-title b').first()).toHaveText(title);
    // The other version: the cards give way to a sheet the team shares.
    await expect(kit.locator('.cm-card')).not.toHaveCount(0);
    await page.locator('#print-mech-select').selectOption('SYMMETRIC');
    await expect(kit.locator('.cm-card')).toHaveCount(0);
    await expect(sheets).toHaveCount(all);
    await page.locator('#print-mech-select').selectOption('ASYMMETRIC');
    await list.selectOption({ index: 3 });
    await expect(kit.locator('.cm-title b').first()).not.toHaveText(title);
    await list.selectOption({ index: 0 });
    await expect(sheets).toHaveCount(0);
});
