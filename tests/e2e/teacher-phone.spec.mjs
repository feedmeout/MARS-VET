/**
 * The teacher's pages on a phone, measured, in the
 * open demo at a 390 px phone and, for what must not change, a 1366 px
 * laptop.
 *
 * What a 390 px phone shows, against the layout it replaced:
 *
 *   - the hub's header took 210 px (the logo, then the name, then the
 *     school, the language switch and Logout) → two rows: the logo beside
 *     Logout, the name and school beside the language switch;
 *   - the five tabs wrapped onto two uneven rows → one row, each an icon
 *     over its name ("Classes", "Library" where the long name will not
 *     fit);
 *   - two paddings left 280 px for the content → one, about 345 px;
 *   - a class's name stood three times above its Session controls → once;
 *   - every student of a team was listed twice on its card, as a member
 *     and on the roster → once, the roster keeping who has not joined;
 *   - a student took a 150 px card in Students → the name beside Remove;
 *   - Content Library's four sub-tabs stood one per row → two per row;
 *   - the build tag floated over the page → not drawn on a phone;
 *   - the live dashboard's header ran to six rows, its language switch
 *     alone on the last, and the stuck team stood twice, in the red bar
 *     and in Needs attention under it → four short rows, and once;
 *   - on the sign-in page the language switch sat on the logo.
 *
 * Running text is justified. The rules are pinned in
 * tests/unit/teacher-phone-layout.test.mjs.
 */
import { test, expect, installFakeFirebase } from '../fixtures.mjs';

test.skip(({ isMobile }) => isMobile, 'sets its own phone and laptop sizes, in the chromium project');

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1366, height: 768 };

async function enterAsTeacher(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn', { hasText: 'Tourism' })).toBeVisible();
}

const box = (loc) => loc.evaluate((el) => el.getBoundingClientRect().toJSON());
const noSidewaysScroll = async (page) =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
const openTab = (page, id) => page.locator(`.tab-nav .tab-btn[data-on-click*="'${id}'"]`).click();

test('phone: the hub\'s header in two rows, its tabs in one, one padding around the content', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await enterAsTeacher(page);

    const header = await box(page.locator('.main-header'));
    expect(header.height, 'the header').toBeLessThanOrEqual(130);
    const [logo, logout, name, lang] = await Promise.all([
        box(page.locator('.main-header h1')), box(page.locator('.logout-btn')),
        box(page.locator('#teacher-name')), box(page.locator('#user-info .mv-lang-switch'))]);
    expect(Math.abs((logo.top + logo.height / 2) - (logout.top + logout.height / 2)), 'the logo beside Logout').toBeLessThan(12);
    expect(Math.abs((name.top + name.height / 2) - (lang.top + lang.height / 2)), 'the name beside the language switch').toBeLessThan(14);
    expect(logo.left, 'the logo at the left').toBeLessThan(40);

    const tabs = page.locator('.tab-nav .tab-btn:visible');
    const tops = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops.length).toBe(5);
    expect(new Set(tops).size, 'the five tabs share one row').toBe(1);
    expect((await box(page.locator('.tab-nav'))).height).toBeLessThanOrEqual(64);
    await expect(tabs.nth(0)).toHaveText('Classes', { useInnerText: true });
    await expect(tabs.nth(2)).toHaveText('Library', { useInnerText: true });
    await expect(tabs.nth(0)).toHaveAccessibleName('Classes');

    // The content is about 345 px wide, not 280.
    const card = await page.locator('#my-classes > .section-card').evaluate((el) => el.clientWidth - 28);
    expect(card).toBeGreaterThanOrEqual(330);
    await expect(page.locator('#build-badge')).toBeHidden();

    // With no class open: no "Select a class to begin" and no empty card,
    // the introduction says it. Running text is justified.
    await expect(page.locator('#mc-detail-header')).toBeHidden();
    await expect(page.locator('.mc-empty-state')).toBeHidden();
    await expect(page.locator('#my-classes .section-card > p').first()).toHaveCSS('text-align', 'justify');
    await noSidewaysScroll(page);
});

test('phone: a class is named once above its tabs, its students once on a team card', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await enterAsTeacher(page);
    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await expect(page.locator('#mc-class-tabs [role="tab"][aria-selected="true"]')).toHaveText('Session');

    // One title (the sidebar's "My Classes" was a second), no introduction
    // once a class is open, and the Session tab does not name the class again.
    await expect(page.locator('#mc-sidebar > h3')).toBeHidden();
    await expect(page.locator('#my-classes p[data-i18n="hub.mc.intro"]')).toBeHidden();
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
    await expect(page.locator('.mc-session-for')).toBeHidden();
    await expect(page.locator('.mc-session-name')).toBeHidden();
    const [live, end] = await Promise.all([box(page.locator('#mc-open-live-dashboard-btn')), box(page.locator('#mc-active-session-controls .btn').nth(1))]);
    expect(Math.abs(live.top - end.top), 'Open live lesson beside End Session').toBeLessThan(2);
    await noSidewaysScroll(page);

    // Teams: the four figures in one row, the toolbar in one line.
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Teams' }).click();
    const container = page.locator('#mc-teams-container');
    await expect(container.locator('.tm8-card').first()).toBeVisible({ timeout: 20_000 });
    const statTops = await container.locator('.tm8-stat-box').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(statTops).size, 'the four figures share one row').toBe(1);
    const toolTops = await container.locator('.tm8-toolbar :is(input, button, summary):visible').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
    expect(Math.max(...toolTops) - Math.min(...toolTops), 'the toolbar in one line').toBeLessThan(8);

    // Team A: all four joined. Each is listed once, as a member, whose ×
    // takes them off the team and the roster alike; the roster block,
    // holding nobody who has not joined, is not drawn.
    const teamA = container.locator('.tm8-card', { hasText: 'Team A' });
    await expect(teamA.locator('.tm8-card-members .tm8-chip')).toHaveCount(4);
    await expect(teamA.locator('.tm8-roster')).toBeHidden();
    expect((await box(teamA)).height, 'a team card of four').toBeLessThan(420);
    // Size and seats on one line.
    const [size, seats] = await Promise.all([box(teamA.locator('.tm8-card-size')), box(teamA.locator('.tm8-avatars'))]);
    expect(Math.abs((size.top + size.height / 2) - (seats.top + seats.height / 2))).toBeLessThan(10);
    await noSidewaysScroll(page);

    // Grading: its title repeats the header, so it is read out, not drawn.
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Grading' }).click();
    const title = page.locator('.mc-grading-head h3');
    await expect(title).toContainText('Grading for');
    expect((await box(title)).width).toBeLessThanOrEqual(1);
    await expect(page.locator('.mc-grading-note')).toHaveCSS('text-align', 'justify');

    // Settings: each control as wide as its row.
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Settings' }).click();
    const [row, week] = await Promise.all([box(page.locator('.mc-set-row').nth(1)), box(page.locator('#mc-settings-week'))]);
    expect(week.width).toBeGreaterThan(row.width - 40);
    await noSidewaysScroll(page);
});

test('phone: Students in short rows, Content Library\'s sub-tabs two to a row', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await enterAsTeacher(page);
    await openTab(page, 'students');
    const rows = page.locator('#mc-all-students-container .mcs-row');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    const heights = await rows.evaluateAll((els) => els.slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(Math.max(...heights), `row heights ${heights.join(', ')}`).toBeLessThanOrEqual(110);
    const [who, remove] = await Promise.all([box(rows.first().locator('.mcs-who')), box(rows.first().locator('button'))]);
    expect(remove.left, 'Remove beside the name').toBeGreaterThan(who.right - 1);
    expect(remove.top).toBeLessThan(who.bottom);
    await noSidewaysScroll(page);

    await openTab(page, 'content-library');
    const subTops = await page.locator('.cl-subtabs > .data-tab-btn').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(subTops).size, 'four sub-tabs in two rows').toBe(2);
    await noSidewaysScroll(page);
});

test('phone: the live dashboard\'s header in four short rows, the stuck team said once', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await enterAsTeacher(page);
    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/\/teacher-dashboard\/index\.html$/);
    await expect(page.locator('.group-card')).toHaveCount(4, { timeout: 15_000 });

    const header = await box(page.locator('.dashboard-header'));
    expect(header.height, 'the header').toBeLessThanOrEqual(200);
    const [back, lang] = await Promise.all([box(page.locator('#back-link')), box(page.locator('.dashboard-header .mv-lang-switch'))]);
    expect(Math.abs((back.top + back.height / 2) - (lang.top + lang.height / 2)), 'the way back beside the language switch').toBeLessThan(6);
    const btnTops = await page.locator('.header-right .btn:visible').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(btnTops.length).toBe(4);
    expect(new Set(btnTops).size, 'Lock, End, Message all and Export in one row').toBe(1);
    await expect(page.locator('#lock-session-btn .btn-label')).toBeVisible();

    // Team C is stuck: the card in Needs attention carries it, with its
    // hint; the red bar above it does not say it a second time.
    await expect(page.locator('#attn-panel')).toContainText('may be stuck', { timeout: 15_000 });
    await expect(page.locator('#attn-panel .attn-detail').first()).toHaveCSS('text-align', 'justify');
    await expect(page.locator('#alert-bar')).not.toContainText('may be stuck');
    await noSidewaysScroll(page);
});

test('laptop: the same pages keep their wide layout', async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    await enterAsTeacher(page);
    const header = await box(page.locator('.main-header'));
    expect(header.height).toBeLessThanOrEqual(180);
    const tabs = page.locator('.tab-nav .tab-btn:visible');
    await expect(tabs.nth(0)).toHaveText('My Classes', { useInnerText: true });
    await expect(tabs.nth(2)).toHaveText('Content Library', { useInnerText: true });
    await expect(page.locator('#mc-detail-header')).toBeVisible();
    await expect(page.locator('#mc-sidebar > h3')).toBeVisible();

    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await expect(page.locator('.mc-session-for')).toBeVisible();
    await expect(page.locator('.mc-session-name')).toBeVisible();
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Teams' }).click();
    const teamA = page.locator('#mc-teams-container .tm8-card', { hasText: 'Team A' });
    await expect(teamA.locator('.tm8-roster')).toBeVisible({ timeout: 20_000 });

    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Session' }).click();
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/\/teacher-dashboard\/index\.html$/);
    await expect(page.locator('#attn-panel')).toContainText('may be stuck', { timeout: 15_000 });
    await expect(page.locator('#alert-bar')).toContainText('may be stuck');
});

test('phone: on the sign-in page the language switch keeps off the logo', async ({ page, context }) => {
    // Not a demo tab: the backend is the in-page fake, with nobody signed in.
    await installFakeFirebase(context, { user: null });
    await page.setViewportSize(PHONE);
    await page.goto('/teacher-login.html');
    const [lang, logo] = await Promise.all([box(page.locator('.mv-lang-switch')), box(page.locator('.login-header h1 svg'))]);
    expect(lang.bottom, 'the switch ends above the logo').toBeLessThanOrEqual(logo.top + 1);
    await noSidewaysScroll(page);
});
