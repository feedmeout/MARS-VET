/**
 * The browser's Back button inside the teacher's hub.
 *
 * The hub is one page, so Back left it from any tab and the teacher lost
 * their place. Every step here fails without the change: the first Back
 * opens the demo's front page.
 */
import { test, expect, settled } from '../fixtures.mjs';

test.beforeEach(async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible();
    await settled(page);
});

test('Back and Forward go through the tabs and classes the teacher opened, and leave from the first one', async ({ page }) => {
    const mainTab = page.locator('.tab-content.active'), classTab = page.locator('#mc-class-tabs [aria-selected="true"]');
    const title = page.locator('#mc-detail-title'), classes = page.locator('.mc-class-btn');
    const open = (n) => classes.nth(n).click();
    const names = await classes.evaluateAll((all) => all.map((b) => b.dataset.className));
    const startsOn = await page.evaluate(() => AppState.getSelectedClassName());
    const [a, b] = names.map((name, i) => i).filter((i) => names[i] !== startsOn);

    await open(a);
    await page.locator('#mc-class-tabs [data-tab="settings"]').click();
    await expect(classTab).toHaveAttribute('data-tab', 'settings');
    await open(b);
    await expect(title).toContainText(names[b]);
    const firstTabOfB = await classTab.getAttribute('data-tab');
    await page.locator('.tab-nav [data-on-click*="content-library"]').click();
    await page.locator('[data-cl-tab="content-editor"]').click();
    await expect(page.locator('#content-editor')).toBeVisible();
    // The tab that is open already is no new step.
    await page.locator('[data-cl-tab="content-editor"]').click();
    await page.locator('.tab-nav [data-on-click*="analytics-hub"]').click();
    await expect(mainTab).toHaveAttribute('id', 'analytics-hub');

    await page.goBack();
    await expect(mainTab).toHaveAttribute('id', 'content-library');
    await expect(page.locator('#content-editor')).toBeVisible();
    await expect(page.locator('.tab-nav .tab-btn.active')).toHaveAttribute('data-on-click', /content-library/);
    await page.goBack();
    await expect(page.locator('#subjects-manager')).toBeVisible();
    await page.goBack();
    await expect(mainTab).toHaveAttribute('id', 'my-classes');
    await expect(title).toContainText(names[b]);
    await page.goBack();
    await expect(title).toContainText(names[a]);
    await expect(classTab).toHaveAttribute('data-tab', 'settings');
    await expect(page.locator('#mc-settings-rename-input')).toBeVisible();

    await page.goForward();
    await expect(title).toContainText(names[b]);
    await expect(classTab).toHaveAttribute('data-tab', firstTabOfB);
    await page.goBack();
    await page.goBack();
    await expect(title).toContainText(names[a]);
    await page.goBack();
    expect(await page.evaluate(() => AppState.getSelectedClassName())).toBe(startsOn);
    expect(page.url()).toMatch(/\/hub\.html$/);
    await page.goBack();
    await page.waitForURL(/\/demo\.html/);
});

test('Back does not open a class that is no longer there, and a page loaded again keeps its steps', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same at any width');
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const classes = page.locator('.mc-class-btn'), title = page.locator('#mc-detail-title');
    const names = await classes.evaluateAll((all) => all.map((b) => b.dataset.className));
    await classes.nth(0).click();
    await classes.nth(1).click();
    await page.evaluate((gone) => {
        const kept = getClasses().filter((c) => c.name !== gone);
        localStorage.setItem('marsvet-classes', JSON.stringify(kept));
        window.getClasses = () => kept;
    }, names[0]);
    await page.goBack();
    await expect(title).toContainText(names[1]);

    await page.locator('.tab-nav [data-on-click*="\'help\'"]').click();
    await page.reload();
    await expect(classes.first()).toBeVisible();
    await settled(page);
    await page.goBack();
    await expect(page.locator('.tab-content.active')).toHaveAttribute('id', 'my-classes');
    expect(page.url()).toMatch(/\/hub\.html$/);
    expect(errors).toEqual([]);
});
