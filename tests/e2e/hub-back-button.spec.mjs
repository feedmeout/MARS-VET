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

test('a step is there as soon as the click is done, though the page is still busy', async ({ page }) => {
    // Back pressed while Analytics loads its dashboard left out the tab before it.
    const places = await page.evaluate(() => ['content-library', 'analytics-hub'].map((tab) => {
        document.querySelector(`.tab-nav .tab-btn[data-on-click*="${tab}"]`).click();
        return history.state && history.state.hubPlace.tab;
    }));
    expect(places).toEqual(['content-library', 'analytics-hub']);
    await page.goBack();
    await expect(page.locator('.tab-content.active')).toHaveAttribute('id', 'content-library');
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

// Both stayed open while the tab behind them changed.
test('Back closes an open question or the New class form first, and the tab stays', async ({ page }) => {
    const classes = page.locator('.mc-class-btn'), title = page.locator('#mc-detail-title'), dialog = page.locator('.mv-dialog');
    const classTab = page.locator('#mc-class-tabs [aria-selected="true"]'), form = page.locator('#mc-v2-create-class-modal'), name = page.locator('#mc-v2-new-name');
    const names = await classes.evaluateAll((all) => all.map((b) => b.dataset.className));
    // The demo's own class cannot be deleted.
    const own = await page.evaluate(() => getClasses().findIndex((c) => !c.isDefault)), other = own ? 0 : 1;
    await classes.nth(other).click();
    await classes.nth(own).click();
    await page.locator('#mc-class-tabs [data-tab="settings"]').click();
    const stays = async () => {
        await expect(title).toContainText(names[own]);
        await expect(classTab).toHaveAttribute('data-tab', 'settings');
        await expect(classes).toHaveCount(names.length);
    };

    await page.locator('[data-on-click="mcSettingsDeleteClass()"]').click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await stays();

    await page.locator('#mc-v2-new-class-btn').click();
    await expect(name).toBeVisible();
    await page.goBack();
    await expect(form).toBeHidden();
    await stays();

    await page.locator('#mc-v2-new-class-btn').click();
    await name.fill('Γ Μηχανικών');
    await page.goBack();
    await expect(dialog).toContainText('New class');
    // Back again answers this question as «Stay here» does.
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(name).toHaveValue('Γ Μηχανικών');
    await stays();
    await page.goBack();
    await dialog.locator('[data-act="ok"]').click();
    await expect(form).toBeHidden();
    await stays();

    // Nothing is open: the steps are as they were.
    await page.goBack();
    await expect(classTab).not.toHaveAttribute('data-tab', 'settings');
    await expect(title).toContainText(names[own]);
    await page.goBack();
    await expect(title).toContainText(names[other]);
});

test('Back closes "Delete Team?" and the scene library first, and the tab stays', async ({ page }) => {
    await page.locator('.mc-class-btn').first().click();
    const opener = page.locator('.tm8-icon-btn--danger').first(), question = page.locator('.tm-confirm-dialog');
    await opener.click();
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.locator('#mc-class-tabs [aria-selected="true"]')).toHaveAttribute('data-tab', 'teams');

    await page.evaluate(() => document.querySelector('.tab-nav .tab-btn[data-on-click*="content-library"]').click());
    await page.locator('button[data-cl-tab="scene-builder"]').click();
    const library = page.locator('[data-scene-library]'), builder = page.locator('button[data-cl-tab="scene-builder"]');
    await page.evaluate(() => { SceneLibrary.open({ packs: [], opener: document.querySelector('button[data-cl-tab="scene-builder"]') }); });
    await expect(library).toBeVisible();
    await page.goBack();
    await expect(library).toHaveCount(0);
    await expect(builder).toHaveClass(/active/);

    // Nothing is open: Back goes to the tab before.
    await page.goBack();
    await expect(builder).not.toHaveClass(/active/);
});

test('leaving the hub with a name in the New class form is asked about', async ({ page }) => {
    await page.locator('#mc-v2-new-class-btn').click();
    await page.locator('#mc-v2-new-name').fill('Beta');
    const asked = page.waitForEvent('dialog');
    page.reload().catch(() => {});
    const question = await asked;
    expect(question.type()).toBe('beforeunload');
    await question.dismiss();
    await expect(page.locator('#mc-v2-new-name')).toHaveValue('Beta');
});
