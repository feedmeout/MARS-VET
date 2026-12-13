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
 *   - the counts add up ("15 students · 11 in teams · 4 waiting");
 *   - the session card has one clock line, and "Print materials for the
 *     lesson" opens the kit preset to the class;
 *   - Help starts with the first lesson in five steps;
 *   - "Delete all teams" waits in a menu, and the × targets are 44 px.
 *
 * The rules behind them are run in tests/unit/class-workspace-layout and
 * session-print-and-help-steps.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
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
    await expect(page.locator('#mc-student-roster-container')).toContainText('15 students · 11 in teams · 4 waiting', { timeout: 20_000 });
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

test('"Print materials for the lesson" opens the station kit preset to the class', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAsTeacher(page);
    await openClass(page, TOURISM);
    await expect(selectedTab(page)).toHaveText('Session');
    await page.getByRole('button', { name: 'Print materials for the lesson' }).click();
    await expect(page.locator('#instructional-materials')).toBeVisible();
    await expect(page.locator('#cards-section')).toBeVisible();
    const list = page.locator('#cards-scenario-select');
    await expect(list.locator('option:checked')).toHaveText(/^Week 4 · The Season Handover/);
    await expect(page.locator('#cards-preset-note')).toContainText('Set for Demo · Tourism & Hospitality');
    await expect(page.locator('#cards-section').getByRole('button', { name: 'Print whole kit' })).toBeVisible();
    const infoMode = await page.evaluate(() => (window.getClasses().find((c) => /Tourism/.test(c.name)) || {}).infoMode || 'role');
    await expect(page.locator('#print-mech-select')).toHaveValue(infoMode === 'shared' ? 'SYMMETRIC' : 'ASYMMETRIC');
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
