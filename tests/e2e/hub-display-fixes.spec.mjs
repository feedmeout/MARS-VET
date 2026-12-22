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

test('the print buttons appear once a scenario is chosen; the address box and the list are labelled', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Content Library' }).click();
    await page.getByRole('button', { name: 'Print Materials' }).click();
    await expect(page.getByLabel('Address the QR code opens')).toBeVisible();
    await page.getByRole('button', { name: 'Printed station kits (no app)' }).click();
    const cards = page.locator('#cards-section');
    await expect(cards.getByRole('button', { name: 'Generate Printable Cards' })).toBeVisible();
    for (const name of ['Print whole kit', 'Print once (reusable)', 'Print weekly pages']) {
        await expect(cards.getByRole('button', { name })).toBeHidden();
    }
    const list = cards.getByLabel('Scenario', { exact: true });
    const option = list.locator('option', { hasText: 'The Season Handover' }).first();
    await expect(option).toBeAttached({ timeout: 20_000 });
    await list.selectOption({ label: (await option.textContent()).trim() });
    for (const name of ['Print whole kit', 'Print once (reusable)', 'Print weekly pages']) {
        await expect(cards.getByRole('button', { name })).toBeVisible();
    }
    await list.selectOption({ index: 0 });
    await expect(cards.getByRole('button', { name: 'Print whole kit' })).toBeHidden();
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
    await list.selectOption({ index: 2 });
    await expect(sheets, 'nothing is made before the teacher asks for it').toHaveCount(0);
    await page.getByRole('button', { name: 'Generate Printable Cards' }).click();
    await expect(kit).toContainText('ΠΩΣ ΣΥΝΑΡΜΟΛΟΓΕΙΤΑΙ ΤΟ ΚΙΤ');
    const all = await sheets.count(), title = await kit.locator('.cm-meta b').first().textContent();
    await language.selectOption('en');
    await expect(kit).toContainText('HOW TO ASSEMBLE THE KIT');
    await expect(sheets).toHaveCount(all);
    await language.selectOption('el');
    await expect(kit.locator('.cm-meta b').first()).toHaveText(title);
    await list.selectOption({ index: 3 });
    await expect(kit.locator('.cm-meta b').first()).not.toHaveText(title);
    await list.selectOption({ index: 0 });
    await expect(sheets).toHaveCount(0);
});
