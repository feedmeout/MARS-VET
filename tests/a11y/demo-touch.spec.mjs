/**
 * The open demo as the user test of 2 December 2026 walked it: audited with
 * axe (WCAG 2.1 A and AA) and measured on a 390 x 844 touch phone.
 *
 * a11y.spec.mjs audits each entry page as it first loads. The testers'
 * failures were further in (marsvet-usertest/FINDINGS.md B10, B11; p6-43,
 * p6-47, p6-48): the DEMO ribbon on every page, the Teams roster's grey
 * e-mails, the scenario editor's unnamed selects and faded steps, the
 * analytics frame without a title, the analytics page's scroll box and
 * badges, the student's locked achievements and leaderboard notes; and on a
 * phone the ribbon and "Need help?" over the page, and 21-39 px tabs,
 * buttons and links. Here each of those screens is reached as a visitor
 * reaches it and must have no critical or serious violation, the DEMO bar
 * included; on the phone the bar must cover nothing and the controls a
 * finger needs must be 44 px.
 *
 * The station's check rewritten 3 Dec 2026 for the v3 station page: the
 * role card's tabs it measured are gone (the check had nothing left to
 * measure); it now measures the page's own controls, the share button, the
 * scene doorway, the word chips and the phone bar's two buttons, and fails
 * if they are not found.
 */
import { test, expect, prepareContext } from '../fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function stub(context) {
    // Third-party scripts are not what is audited (the demo runs without them).
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    // The build badge shows once version.json exists, as CI writes it (a11y.spec.mjs).
    await context.route(/\/version\.json(\?|$)/, async (route) => {
        const response = await route.fetch().catch(() => null);
        if (response && response.ok()) return route.fulfill({ response });
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: '2026-12-02T20:29:00Z-0000000' }) });
    });
}

/** Critical and serious violations on the page as it stands, one line each. */
async function blocking(page, where) {
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    return results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${where}: [${v.impact}] ${v.id} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

const settle = (page, ms = 900) => page.waitForTimeout(ms);

test.beforeEach(async ({ context }) => { await stub(context); });

test('a11y: the open demo\'s teacher screens, the DEMO bar included, have no critical or serious violations', async ({ page }) => {
    test.setTimeout(150_000);
    const bad = [];
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/hub\.html/);
    await expect(page.locator('#marsvet-demo-ribbon')).toBeVisible();
    await expect(page.locator('.mc-class-btn').nth(1)).toBeVisible({ timeout: 20_000 });
    bad.push(...await blocking(page, 'hub'));
    // The class with the lesson running: its Teams roster.
    await page.locator('.mc-class-btn').nth(1).click();
    await page.locator('#mc-class-tabs').getByText('Teams', { exact: true }).click();
    await expect(page.locator('#mc-student-roster-container .mcsr-row').first()).toBeVisible({ timeout: 15_000 });
    await settle(page);
    bad.push(...await blocking(page, 'Teams'));
    // The scenario editor's form, and Print Materials.
    await page.locator('.tab-btn[onclick*="\'content-library\'"]').click();
    await page.locator('[data-cl-tab="content-editor"]').click();
    await page.locator('#btn-create-story').click();
    await expect(page.locator('#story-specialization')).toBeVisible();
    // The sub-tabs fade their colours over 0.2 s (.data-tab-btn), and a scan taken
    // mid-fade reads a contrast nobody sees. Scan once they have settled, as the
    // other screens here are.
    await settle(page);
    bad.push(...await blocking(page, 'scenario editor'));
    await page.locator('[data-cl-tab="instructional-materials"]').click();
    await settle(page);
    bad.push(...await blocking(page, 'Print Materials'));
    // Analytics: the learning-analytics frame.
    await page.locator('.tab-btn[onclick*="\'analytics-hub\'"]').click();
    await page.locator('[data-ah-tab="analytics"]').click();
    await expect(page.locator('#dashboard-frame')).toHaveAttribute('title', 'Learning Analytics Dashboard');
    await settle(page);
    bad.push(...await blocking(page, 'Analytics'));
    // The live dashboard of the running lesson.
    await page.locator('.tab-btn[onclick*="\'my-classes\'"]').click();
    await page.locator('.mc-class-btn').nth(1).click();
    await page.locator('#mc-class-tabs').getByText('Session', { exact: true }).click();
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/teacher-dashboard\//);
    await expect(page.locator('.dashboard-header')).toBeVisible();
    await settle(page, 2500);
    bad.push(...await blocking(page, 'live dashboard'));
    // The learning-analytics page on its own.
    await page.goto('/analytics/teacher-dashboard.html');
    await expect(page.locator('#activity-feed')).toBeAttached();
    await settle(page, 2000);
    bad.push(...await blocking(page, 'analytics page'));
    expect(bad).toEqual([]);
});

test('a11y: the open demo\'s student screens, the DEMO bar included, have no critical or serious violations', async ({ page }) => {
    test.setTimeout(120_000);
    const bad = [];
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible();
    bad.push(...await blocking(page, 'Team Setup'));
    await page.selectOption('#role-select', 'narrator');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card').first().click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await settle(page, 1500);
    bad.push(...await blocking(page, 'station (Narrator)'));
    await page.goto('/student-progress.html');
    await settle(page, 2000);
    bad.push(...await blocking(page, 'progress'));
    const tab = page.getByRole('tab', { name: /leaderboard/i }).first();
    if (await tab.count()) {
        await tab.click();
        await settle(page, 1500);
        bad.push(...await blocking(page, 'leaderboard'));
    }
    expect(bad).toEqual([]);
});

test('on a 390 x 844 touch phone the DEMO bar covers nothing and the controls a finger needs are 44 px', async ({ browser }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await prepareContext(context);
    await stub(context);
    const page = await context.newPage();
    const boxes = (sel) => page.locator(sel).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => {
        const r = e.getBoundingClientRect();
        return { text: (e.getAttribute('aria-label') || e.innerText || '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height), top: r.top, bottom: r.bottom, position: getComputedStyle(e).position };
    }));
    const small = (list) => list.filter((b) => b.h < 44).map((b) => `${b.text} ${b.w}x${b.h}`);

    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/hub\.html/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
    // The bar: first in the page, in its flow, the page beginning below it.
    const bar = (await boxes('#marsvet-demo-ribbon'))[0];
    expect(bar.position).not.toBe('fixed');
    expect(bar.top).toBe(0);
    const next = await page.locator('#marsvet-demo-ribbon').evaluate((el) => {
        let n = el.nextElementSibling;
        while (n && (n.tagName === 'SCRIPT' || n.getBoundingClientRect().height === 0)) n = n.nextElementSibling;
        return n ? n.getBoundingClientRect().top : null;
    });
    expect(next).toBeGreaterThanOrEqual(bar.bottom - 0.5);
    expect(small(await boxes('#marsvet-demo-ribbon a')), 'Restart and Exit').toEqual([]);
    // The hub's tabs, Logout, "Set your school", "+ New class".
    expect(small(await boxes('.tab-nav .tab-btn')), 'main tabs').toEqual([]);
    expect(small(await boxes('#mc-v2-new-class-btn')), '+ New class').toEqual([]);
    const header = await page.locator('button', { hasText: /^\s*Logout\s*$/ }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    for (const h of header.filter((x) => x > 0)) expect(h, 'Logout').toBeGreaterThanOrEqual(44);
    await page.locator('.mc-class-btn').nth(1).click();
    await expect(page.locator('#mc-class-tabs')).toBeVisible();
    expect(small(await boxes('#mc-class-tabs [role="tab"], #mc-class-tabs button')), 'class tabs').toEqual([]);
    expect(small(await boxes('.attn-filters button')), 'attention filter').toEqual([]);
    await page.locator('.tab-btn[onclick*="\'content-library\'"]').click();
    expect(small(await boxes('#content-library .data-tab-btn')), 'sub-tabs').toEqual([]);

    // The student: the back link, the station page's own controls, "Need help?" in the page.
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible();
    await page.selectOption('#role-select', 'navigator');
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card').first().click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    expect(small(await boxes('#ar-screen .back-btn')), 'back to the scenarios').toEqual([]);
    // Rewritten 3 Dec 2026 for the v3 station page: the role card's tabs are
    // gone. Its controls now are the share button in the team block, the
    // scene doorway, the word chips and the way on after them (Writing Task,
    // Previous and Next; no phone bar since 7 Dec 2026), all measured (and
    // found, so the check cannot pass on nothing).
    const controls = await boxes('#ar-screen .bv3-share, #ar-screen .bv3-door, #ar-screen .bv3-chip, #ar-screen .ar-navigation .nav-btn');
    expect(controls.length, 'the station page’s controls are on the page').toBeGreaterThanOrEqual(5);
    expect(small(controls), 'the station page’s controls').toEqual([]);
    const help = page.locator('#student-help-btn');
    await expect(help).toBeVisible();
    const hb = (await boxes('#student-help-btn'))[0];
    expect(hb.position, '"Need help?" is in the page, not over it').toBe('static');
    expect(hb.h).toBeGreaterThanOrEqual(44);
    expect(await help.evaluate((b) => b.closest('.screen.active') !== null), 'at the end of the active screen').toBe(true);
    await context.close();
});
