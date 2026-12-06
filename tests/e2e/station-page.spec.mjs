/**
 * The station page with the student's own card first, the training guide
 * once, the shared brief folded on a phone, and the AR View's share line in
 * the scenario guide's name (decisions 11, 16 and 27 of review/REPORT.md),
 * played in the open demo (a class without a research arm).
 *
 * The user test of 2 Dec 2026 (FINDINGS.md B3): about 330 words over three
 * phone screens came before the card with the student's piece and the one
 * button to press; "how the session works" stood again at every station; the
 * shared brief ran to 4,700-5,500 px and told every reader "Your torn piece …
 * Share this with your team."; a teammate's share in the AR View came from
 * "Maria Papadopoulos, Senior HVAC Technician" in the training mission. The
 * unit test tests/unit/station-page-role-card-first.test.mjs pins the parts,
 * a study class's unchanged page among them.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** demo.html → student → the role → the training mission's first station. */
async function enterAs(page, role = 'navigator') {
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.waitForURL(/\/index\.html/);
    await expect(page.locator('#role-select')).toBeVisible();
    await page.selectOption('#role-select', role);
    await page.click('#start-btn');
    // The demo list leads with the hotel complaint (R7); the training mission is named.
    await page.locator('#scenario-list .scenario-card[data-scenario-id="week0-ministry-01"]').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
}

test('the student’s own card comes first, after the guide; at the next station the guide is one folded line', async ({ page }) => {
    await enterAs(page);
    const order = await page.evaluate(() => {
        const content = document.getElementById('ar-content');
        return [...content.children].map((c) => c.id).filter(Boolean).slice(0, 3);
    });
    expect(order).toEqual(['training-guide', 'role-actions', 'scene-illustration-host']);
    const share = page.locator('.bv2-sharebtn').filter({ visible: true }).first();
    const shareBox = await share.boundingBox();
    const scenarioBox = await page.locator('#scenario-panel').boundingBox();
    expect(shareBox.y).toBeLessThan(scenarioBox.y);
    await expect(page.locator('#training-guide')).toHaveJSProperty('tagName', 'DIV');

    // The next station: the guide folds to one line, the card is on the first screen.
    await page.evaluate(() => { window.app.currentLocationIndex = 1; window.app.renderCurrentLocation(); window.scrollTo(0, 0); });
    const guide = page.locator('#training-guide');
    await expect(guide).toHaveJSProperty('tagName', 'DETAILS');
    await expect(guide).toHaveJSProperty('open', false);
    await expect(guide.locator('summary')).toContainText('Training mission');
    const share2 = page.locator('.bv2-sharebtn').filter({ visible: true }).first();
    await expect(share2).toBeVisible();
    const box2 = await share2.boundingBox();
    expect(box2.y + box2.height).toBeLessThan(844 * 1.25);
    await guide.locator('summary').click();
    await expect(guide).toHaveJSProperty('open', true);
});

test('the shared brief on a phone: "All perspectives" and "Team tasks" folded, each piece worded for the team', async ({ page }) => {
    await enterAs(page);
    // The demo follows the class's Information setting: Shared.
    await page.evaluate(() => { localStorage.setItem('marsvet-class-info-mode', 'shared'); window.app.renderCurrentLocation(); });
    const folds = page.locator('#ar-content details.symc-fold');
    await expect(folds).toHaveCount(2);
    for (let i = 0; i < 2; i++) await expect(folds.nth(i)).toHaveJSProperty('open', false);
    await expect(folds.nth(0).locator('summary')).toContainText('All Perspectives');
    await expect(folds.nth(1).locator('summary')).toContainText('Team Tasks');
    const brief = page.locator('#ar-content .symc');
    await expect(brief).toContainText('The torn piece of the calibration report reads:');
    await expect(brief).not.toContainText('Your torn piece');
    await expect(brief).not.toContainText('Share this with your team');
    await expect(brief).toContainText('09:05 — The machine beeped politely three times.');
});

test('in the AR View a teammate’s share is a chip over the findings panel, no pop-up, and never Maria', async ({ page }) => {
    await enterAs(page);
    await page.click('#ar-camera-btn');
    await page.waitForURL(/\/scene-viewer\.html/);
    await page.waitForFunction(() => window.dialogueSystem && window.dialogueSystem._guide && window.dialogueSystem._guide.scenarioId);
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('perspective-shared', { detail: { role: 'narrator' } })));
    // R17 (user test of 3 Dec 2026): the dialogue panel blocked the scene.
    const chip = page.locator('#inspection-findings #sv-share-chip.show');
    await expect(chip).toContainText('The Narrator shared their piece');
    await expect(chip).not.toContainText('Maria');
    await expect(page.locator('#dialogue-container')).not.toHaveClass(/active/);
    // The student's own share: nothing at all.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('perspective-shared', { detail: { role: 'navigator' } })));
    await expect(chip).toContainText('The Narrator');
    await expect(page.locator('#dialogue-container')).not.toHaveClass(/active/);
});
