/**
 * The station page with the student's own card first, the training guide
 * once, the shared brief folded on a phone, and the AR View's share line in
 * the scenario guide's name (decisions 11, 16 and 27 of the demo review),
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
 *
 * Two cases rewritten 3 Dec 2026 for the v3 station page (js/briefing-v3.js,
 * seam BRIEF-V3). The first: the card heads the main column, after the
 * training guide and the station line (every class now, decision 27's study
 * exception overturned), and the page reads in the order read, see, tell:
 * the card, then the scene doorway, then the share button in the team block
 * (it was on the card, above the scenario); at the next station the guide is
 * one folded line and the card starts on the first screen. The second:
 * nothing on the shared brief folds any more, on a phone too (it folded
 * "All perspectives" and "Team tasks"): its four pieces and every job are in
 * view, each piece still worded for the team, and there is no share button
 * or team block. The third case is unchanged.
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

test('the student’s own card comes first, after the guide and the station line; then the scene, then the share button; at the next station the guide is one folded line', async ({ page }) => {
    await enterAs(page);
    const order = await page.evaluate(() => {
        const content = document.getElementById('ar-content');
        return {
            top: [...content.children].map((c) => c.id).filter(Boolean).slice(0, 3),
            first: document.getElementById('bv3-main').firstElementChild.id,
        };
    });
    expect(order.top).toEqual(['training-guide', 'scenario-panel', 'bv3-main']);
    expect(order.first).toBe('role-actions');
    // Read, see, tell: the card, the scene doorway, then the share button.
    const card = page.locator('#ar-content .bv3-card').filter({ visible: true }).first();
    const door = page.locator('#scene-doorway .bv3-door');
    const share = page.locator('#rashomon-timeline-panel .bv3-share').filter({ visible: true }).first();
    await expect(card).toBeVisible();
    await expect(share).toHaveText('Mark shared with my team');
    const [cardBox, doorBox, shareBox] = [await card.boundingBox(), await door.boundingBox(), await share.boundingBox()];
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(doorBox.y);
    expect(doorBox.y + doorBox.height).toBeLessThanOrEqual(shareBox.y);
    await expect(card.locator('.bv3-share, [role="tab"]')).toHaveCount(0);
    await expect(page.locator('#training-guide')).toHaveJSProperty('tagName', 'DIV');

    // The next station: the guide folds to one line, the card starts on the first screen.
    await page.evaluate(() => { window.app.currentLocationIndex = 1; window.app.renderCurrentLocation(); window.scrollTo(0, 0); });
    const guide = page.locator('#training-guide');
    await expect(guide).toHaveJSProperty('tagName', 'DETAILS');
    await expect(guide).toHaveJSProperty('open', false);
    await expect(guide.locator('summary')).toContainText('Training mission');
    const card2 = page.locator('#ar-content .bv3-card').filter({ visible: true }).first();
    await expect(card2).toBeVisible();
    // No bar at the foot of the screen since 7 Dec 2026: the card starts
    // within the screen itself.
    const box2 = await card2.boundingBox();
    expect(box2.y + 120).toBeLessThan(page.viewportSize().height);
    await expect(page.locator('#ar-screen .bv3-bar')).toHaveCount(0);
    await expect(page.locator('#ar-screen #ar-camera-btn')).toHaveCount(0);
    await guide.locator('summary').click();
    await expect(guide).toHaveJSProperty('open', true);
});

test('the shared brief on a phone: nothing folded, every piece in view, each piece worded for the team', async ({ page }) => {
    await enterAs(page);
    // The demo follows the class's Information setting: Shared.
    await page.evaluate(() => { localStorage.setItem('marsvet-class-info-mode', 'shared'); window.app.renderCurrentLocation(); });
    const brief = page.locator('#ar-content .bv3-brief');
    await expect(brief).toBeVisible();
    await expect(brief.locator('h2')).toHaveText('Team brief');
    await expect(page.locator('#ar-content details')).toHaveCount(0);
    const pieces = brief.locator('.bv3-brief-piece');
    await expect(pieces).toHaveCount(4);
    for (let i = 0; i < 4; i++) await expect(pieces.nth(i)).toBeVisible();
    // Week 0's first station gives no role a job since the texts were cut
    // (9 Dec 2026); the jobs in view are pinned at the second station, in
    // unit/station-page-role-card-first.test.mjs.
    await expect(brief.locator('.bv3-brief-jobs > li')).toHaveCount(0);
    await expect(brief.locator('.bv3-brief-piece.is-mine')).toHaveCount(1);
    await expect(brief).toContainText('The torn piece of the calibration report reads:');
    await expect(brief).not.toContainText('Your torn piece');
    await expect(brief).not.toContainText('Share this with your team');
    await expect(brief).toContainText('My record shows the Bureau-Tron beeping politely.');
    // Everyone holds everything: nothing to mark shared, no team block.
    await expect(page.locator('.bv3-share')).toHaveCount(0);
    await expect(page.locator('#rashomon-timeline-panel')).toBeHidden();
});

test('in the AR View a teammate’s share is a chip over the station’s name, no pop-up, and never Maria', async ({ page }) => {
    await enterAs(page);
    await page.click('#scene-doorway .bv3-door');
    await page.waitForURL(/\/scene-viewer\.html/);
    await page.waitForFunction(() => window.dialogueSystem && window.dialogueSystem._guide && window.dialogueSystem._guide.scenarioId);
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('perspective-shared', { detail: { role: 'narrator' } })));
    // R17 (user test of 3 Dec 2026): the dialogue panel blocked the scene.
    // Since 7 Dec 2026 the chip is in the header: the findings panel has no
    // header row.
    const chip = page.locator('.ar-header #sv-share-chip.show');
    await expect(chip).toContainText('The Narrator shared their piece');
    await expect(chip).not.toContainText('Maria');
    await expect(page.locator('#dialogue-container')).not.toHaveClass(/active/);
    // The student's own share: nothing at all.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('perspective-shared', { detail: { role: 'navigator' } })));
    await expect(chip).toContainText('The Narrator');
    await expect(page.locator('#dialogue-container')).not.toHaveClass(/active/);
});

// The owner's test of 7 Dec 2026: on every entry to the AR View the chip
// announced a share made before («The Critic shared their piece (3 of 4)»),
// which the station page had shown. The team's record as it stands when the
// view opens is a replay: no chip. A share made while the student is in the
// view still shows one.
test('in the AR View a share already in the team’s record makes no chip on entry; one made there does', async ({ page }) => {
    await enterAs(page);
    const RECORD = 'T001__week0-ministry-01__loc0';
    const share = (role, by) => page.evaluate(({ id, role, by }) => window.MARSVET_DEMO_DB.mutate((store) => {
        store.teamShares = store.teamShares || {};
        const doc = store.teamShares[id] || { teamId: 'T001', scenarioId: 'week0-ministry-01', locationIndex: 0, shares: {} };
        doc.shares = doc.shares || {};
        doc.shares[role] = { method: 'described_it', at: new Date().toISOString(), by };
        store.teamShares[id] = doc;
    }), { id: RECORD, role, by });
    // A teammate shared before the student opened the AR View.
    await share('critic', 'demo-student-c');
    await page.click('#scene-doorway .bv3-door');
    await page.waitForURL(/\/scene-viewer\.html/);
    await page.waitForFunction(() => window.dialogueSystem && window.dialogueSystem._guide && window.dialogueSystem._guide.scenarioId);
    // The record has been read: the critic's share is applied, and no chip came.
    await page.waitForFunction(() => {
        const sc = window.RashomonNarrative && window.RashomonNarrative.getStoryCompleteness();
        return !!(sc && sc.sharedRoles && sc.sharedRoles.indexOf('critic') !== -1);
    });
    await page.waitForTimeout(400);
    await expect(page.locator('#sv-share-chip.show')).toHaveCount(0);
    // A teammate shares while the student is in the view.
    await share('narrator', 'demo-student-a');
    await expect(page.locator('.ar-header #sv-share-chip.show')).toContainText('The Narrator shared their piece');
});
