/**
 * The teacher demo tells one lesson's story, driven in the page: demo.html,
 * "Enter as a teacher", then the hub on the demo's own stand-in (a partner must be able to see a lesson there).
 *
 *   - the first Start in the sample class, before its Teams tab was opened,
 *     asks about the running lesson, never "the class has no teams" (p6-01);
 *   - the Session tab says one lesson runs at a time before any click, and
 *     opens the running class;
 *   - Team C needs attention within a minute, a hint reaches it, and the
 *     card clears once it carries on;
 *   - "Restart the demo" after the lesson ended brings the lesson back;
 *   - four students wait to be placed, the sample class has a report to grade
 *     beside its answer key, the Leaderboard names the demo's own teams, and
 *     the QR code leads to the demo.
 *
 * The seeds, the simulation and the rules behind them are run in
 * tests/unit/demo-teacher-story.test.mjs, hub-one-live-lesson.test.mjs and
 * leaderboard-demo-sample.test.mjs.
 */
import { readFileSync } from 'node:fs';
import { test, expect } from '../fixtures.mjs';
import { cellsOf } from '../unit/xlsx.mjs';

// The demonstration needs no third-party script: the stand-in replaces the
// Firebase SDK, and the hub has its own copy of the icon set.
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

const TOURISM = 'Demo · Tourism & Hospitality';
const HVAC = 'Demo · HVAC & Refrigeration';

async function enterAsTeacher(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn', { hasText: 'Tourism' })).toBeVisible();
}

async function openClass(page, name, tab) {
    await page.locator('.mc-class-btn', { hasText: name.replace('Demo · ', '') }).click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText(name.replace('Demo · ', ''));
    if (tab) await page.locator('#mc-class-tabs [role="tab"]', { hasText: tab }).click();
}

const demoStore = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('__fakefs') || '{}'));

test('one live lesson, said before any click; the first Start asks about it, not about teams', async ({ page }) => {
    await enterAsTeacher(page);
    // The Session tab first: the class's Teams tab has not been opened on
    // this device, so its copy of the class's teams is empty (p6-01).
    await openClass(page, HVAC, 'Session');
    const note = page.locator('#mc-one-live');
    await expect(note).toContainText('One live lesson at a time.');
    await expect(note).toContainText(`${TOURISM} is running a lesson now; starting one here ends it.`);

    await page.locator('#mc-start-session-btn').click();
    const dialog = page.locator('#my-classes > .mv-dialog');
    await expect(dialog).toHaveCSS('position', 'static');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(dialog).toContainText('One live lesson at a time');
    await expect(dialog).toContainText('its students can no longer send work');
    await expect(dialog).not.toContainText('The class has no teams');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#mc-session-message')).toContainText('Kept the live session running');

    await page.locator('#mc-open-live-class-btn').click();
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Tourism');
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
    await expect(page.locator('#mc-open-live-dashboard-btn')).toBeVisible();
});

test('a lesson started in the HVAC class shows that class’s own teams at work, and ends with it (R4)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same data at any width');
    await enterAsTeacher(page);
    await openClass(page, HVAC, 'Session');
    await page.locator('#mc-start-session-btn').click();
    await page.getByRole('dialog').getByRole('button', { name: 'End it and start' }).click();
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');

    // The class's sample students join within seconds: Team Demo's three
    // (the visitor's device is the fourth), Team Phoenix and Team Odyssey.
    const liveTeams = async () => Object.values((await demoStore(page)).sessions || {})
        .filter((s) => s.endTime === null && s.classId === 'C00').map((s) => s.teamName).sort();
    await expect.poll(liveTeams, { timeout: 20000 }).toEqual([
        ...Array(3).fill('Team Demo'), ...Array(4).fill('Team Odyssey'), ...Array(4).fill('Team Phoenix')]);
    const store = await demoStore(page);
    const lesson = Object.values(store.classSessions).find((s) => s.className === HVAC && s.state === 'active');
    const live = Object.values(store.sessions).filter((s) => s.endTime === null && s.classId === 'C00');
    expect([...new Set(live.map((s) => s.classCode))]).toEqual([lesson.classCode]);
    const visits = Object.values(store.events).filter((e) => e.classSessionId === lesson.sessionId && e.eventType === 'location_visit');
    expect([...new Set(visits.map((e) => e.teamId))].sort()).toEqual(['T001', 'T002', 'T003']);

    // The live lesson shows them.
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/teacher-dashboard\/index\.html$/);
    for (const team of ['Team Demo', 'Team Phoenix', 'Team Odyssey']) {
        await expect(page.locator('#groups-grid')).toContainText(team, { timeout: 20000 });
    }
    await expect(page.locator('#groups-grid')).not.toContainText('Team A');

    // The lesson ends: so do their sessions.
    await page.goto('/hub.html');
    await openClass(page, HVAC, 'Session');
    await page.locator('#mc-active-session-controls button', { hasText: 'End Session' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('#mc-session-status-content')).toContainText('No active session');
    await expect.poll(liveTeams, { timeout: 20000 }).toEqual([]);
});

test('Team C needs attention within a minute; a hint reaches it and the card clears', async ({ page }) => {
    test.setTimeout(240000);
    await enterAsTeacher(page);
    await openClass(page, TOURISM, 'Session');
    const rail = page.locator('#attn-panel');
    await expect(rail).toContainText('may be stuck', { timeout: 90000 });
    await expect(rail.locator('.attn-card')).toHaveCount(1);
    await expect(rail.locator('.attn-card .who')).toHaveText('Team C');
    // The card's text has the card's width, with the button under it.
    const [card, text, button] = await Promise.all(['', ' .attn-detail', ' .attn-action'].map((s) => rail.locator('.attn-card' + s).first().boundingBox()));
    expect(text.width).toBeGreaterThan(card.width * 0.7);
    expect(button.y).toBeGreaterThan(text.y + text.height);

    await rail.locator('button', { hasText: 'Send hint' }).click();
    const hints = Object.values((await demoStore(page)).hints || {});
    expect(hints.map((h) => h.teamId)).toEqual(['demo-team-C']);
    await expect(rail).toContainText('No current alerts', { timeout: 90000 });
});

test('"Restart the demo" after the lesson ended brings the lesson and its teams back', async ({ page, isMobile }) => {
    await enterAsTeacher(page);
    await openClass(page, TOURISM, 'Session');
    await page.locator('#mc-active-session-controls button', { hasText: 'End Session' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('#mc-session-status-content')).toContainText('No active session');

    const restart = page.locator('#marsvet-demo-restart');
    await expect(restart).toHaveText(isMobile ? 'Restart' : 'Restart the demo', { useInnerText: true });
    await restart.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Restart the demo?');
    await Promise.all([
        page.waitForEvent('load'),
        dialog.getByRole('button', { name: 'Restart' }).click(),
    ]);
    await expect(page.locator('.mc-class-btn', { hasText: 'Tourism' })).toBeVisible();
    const store = await demoStore(page);
    expect(Object.values(store.classSessions).map((s) => [s.className, s.state])).toEqual([[TOURISM, 'active']]);
    await openClass(page, TOURISM, 'Session');
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
});

test('students to place, a report to grade, the demo’s own teams on the Leaderboard', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same data at any width; the phone path is in the tests above');
    await enterAsTeacher(page);
    await openClass(page, HVAC, 'Teams');
    await expect(page.locator('#mc-student-roster-container')).toContainText('Students: 15 · In teams: 11 · Waiting: 4');
    await expect(page.locator('#mc-student-roster-container')).toContainText('Student O');

    await openClass(page, HVAC, 'Grading');
    const grading = page.locator('#mc-sub-grading');
    await expect(grading).toContainText('Team Phoenix');
    await expect(grading).toContainText('Week 1 · The Routine Check');
    await expect(grading).toContainText('Correct: 5 · No match: 0');

    await page.locator('.tab-nav .tab-btn', { hasText: 'Analytics' }).click();
    await page.locator('#analytics-hub [data-ah-tab="leaderboard"]').click();
    const board = page.locator('#teacher-leaderboard-container');
    await expect(board).toContainText('Team Odyssey');
    for (const name of ['Team A', 'Team B', 'Team C', 'Team D', 'Team Demo']) await expect(board).toContainText(name);
    await expect(board).not.toContainText('Frost Force');
    await expect(board.locator('tr.lb8-row--warning')).toHaveCount(1);
    await expect(board.locator('tr.lb8-row--warning')).toContainText('Team C');
});

// They were CSV files, which a Greek Excel shows in one column.
test('the leaderboard, the team list and the grades download as Excel files', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same files at any width');
    const saved = async (button) => {
        const file = page.waitForEvent('download', (d) => /\.xlsx$/.test(d.suggestedFilename()));
        await button.click();
        const download = await file;
        return { name: download.suggestedFilename(), cells: cellsOf(readFileSync(await download.path())) };
    };
    const column = (cells, col) => Object.keys(cells).filter((at) => /^[A-Z]+/.exec(at)[0] === col).map((at) => cells[at]);
    await enterAsTeacher(page);
    await openClass(page, HVAC, 'Teams');
    const teams = await saved(page.locator('.tm8-toolbar-actions').getByRole('button', { name: 'Export' }));
    expect(teams.name).toMatch(/^marsvet-teams-/);
    expect(column(teams.cells, 'A')).toEqual(expect.arrayContaining(['Team Name', 'Team Phoenix']));

    await page.locator('.tab-nav .tab-btn', { hasText: 'Analytics' }).click();
    const analytics = page.frameLocator('#dashboard-frame');
    await analytics.locator('.tab-btn', { hasText: 'Grades' }).click();
    const grades = await saved(analytics.getByRole('button', { name: 'Export Grades' }));
    expect(grades.name).toMatch(/^student-grades-/);
    expect(grades.cells.H1).toBe('Final Grade (1-20)');
    expect(column(grades.cells, 'A').join()).toContain('Team Phoenix');
    expect(typeof grades.cells.B2).toBe('number');

    await page.locator('#analytics-hub [data-ah-tab="leaderboard"]').click();
    const board = await saved(page.locator('#teacher-leaderboard-container').getByRole('button', { name: 'Export to Excel' }));
    expect(board.name).toMatch(/^leaderboard-/);
    expect(column(board.cells, 'B')).toEqual(expect.arrayContaining(['Team Name', 'Team Odyssey']));
});

test('the QR code the teacher prints leads to the demo', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.locator('[data-cl-tab="instructional-materials"]').click();
    await expect(page.locator('#base-url')).toHaveValue(/\/demo\.html$/);
    await page.getByRole('button', { name: 'Generate QR Code' }).click();
    await expect(page.locator('#qr-output')).toContainText('Scan to open the MARS-VET demo');
    await expect(page.locator('#qr-output .qr-url')).toHaveText(/\/demo\.html$/);
});

async function checkCard(card, opener) {
    await expect(card).toHaveCSS('position', 'static');
    await expect(card).toHaveAccessibleName(/.+/);
    await expect(card).toBeInViewport();
    expect(await card.evaluate(el => !el.closest('[inert]') && el.contains(document.activeElement))).toBe(true);
    expect(await opener.evaluate(el => !!el.closest('[inert]'))).toBe(true);
}

test('consent opens above the demo paths and stays closed when loading finishes', async ({ page }) => {
    await page.goto('/demo.html');
    let resume;
    const pending = new Promise(resolve => { resume = resolve; });
    await page.route('**/index.html', async route => { await pending; await route.fallback(); });
    const opener = page.locator('#consent-open');
    const card = page.locator('#consent-dialog');
    await opener.click();
    await checkCard(card, opener);
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    resume();
    await expect(card.locator('.consent-section').first()).toBeAttached();
    await expect(card).toBeHidden();
    await opener.click();
    await checkCard(card, opener);
    expect(await card.evaluate(el => el.getBoundingClientRect().bottom <=
        document.getElementById('open').getBoundingClientRect().top)).toBe(true);
    await card.locator('#consent-close').click();
    await expect(opener).toBeFocused();
});

test('story preview opens in the wizard and Escape returns to Preview Story', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Content Library' }).click();
    await page.locator('[data-cl-tab="content-editor"]').click();
    await page.locator('.wizard-step[data-step="6"]').click();
    const opener = page.locator('[data-on-click="previewFullStory()"]');
    await opener.click();
    const card = page.locator('#story-preview-modal');
    await checkCard(card, opener);
    await expect(page.locator('#story-wizard > :first-child')).toHaveId('story-preview-modal');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(opener).toBeFocused();
});

test('team confirmation is beside the action and returns to the current controls', async ({ page }) => {
    await enterAsTeacher(page);
    await openClass(page, HVAC, 'Teams');
    const opener = page.locator('.tm8-icon-btn--danger').first();
    await opener.click();
    const card = page.locator('.tm-confirm-dialog');
    await checkCard(card, opener);
    await expect(page.locator('.tm8-card .tm-confirm-dialog')).toHaveCount(1);
    await expect(page.locator('#tm-confirm-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    const more = page.locator('.tm8-more summary');
    await more.click();
    await page.locator('.tm8-more-menu button').click();
    await checkCard(card, more);
    await page.locator('#tm-confirm-cancel').click();
    await expect(more).toBeFocused();
});

test('the unwired session summary fits in the leaderboard and Continue returns focus', async ({ page }) => {
    await enterAsTeacher(page);
    await page.locator('.tab-nav .tab-btn', { hasText: 'Analytics' }).click();
    const opener = page.locator('[data-ah-tab="leaderboard"]');
    await opener.click();
    await opener.focus();
    await page.evaluate(() => LeaderboardUI.showSessionSummary({ compositeScore: 85, breakdown: {
        wordCount: 85, turnBalance: 80, infoSharing: 90
    } }, []));
    const card = page.locator('#leaderboard [role="region"]', { has: page.locator('.lb-modal') });
    await checkCard(card, opener);
    await card.getByRole('button', { name: 'Continue' }).click();
    await expect(card).toHaveCount(0);
    await expect(opener).toBeFocused();
});
