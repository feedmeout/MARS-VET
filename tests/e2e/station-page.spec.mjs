/**
 * The station page with the student's own card first, the training guide
 * once, the shared brief folded on a phone, and the AR View's share line in
 * the scenario guide's name,
 * played in the open demo (a class without a research arm).
 *
 * Faults it guards against (finding B3 of the user test): about 330 words over three
 * phone screens before the card with the student's piece and the one
 * button to press; "how the session works" repeated at every station; a
 * shared brief of 4,700-5,500 px that tells every reader "Your torn piece …
 * Share this with your team."; a teammate's share in the AR View naming
 * "Maria Papadopoulos, Senior HVAC Technician" in the training mission. The
 * unit test tests/unit/station-page-role-card-first.test.mjs pins the parts,
 * a study class's unchanged page among them.
 *
 * Two cases for the v3 station page (js/briefing-v3.js,
 * seam BRIEF-V3). The first: the card heads the main column, after the
 * training guide and the station line (every class, the study class included), and the page reads in the order read, see, tell:
 * the card, then the scene doorway, then the share button in the team block
 * (not on the card, above the scenario); at the next station the guide is
 * one folded line and the card starts on the first screen. The second:
 * nothing on the shared brief folds any more, on a phone too (it folded
 * "All perspectives" and "Team tasks"): its four pieces and every job are in
 * view, each piece still worded for the team, and there is no share button
 * or team block. The third case is unchanged.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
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
    // The demo list leads with the hotel complaint; the training mission is named.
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
    // No bar at the foot of the screen: the card starts
    // within the screen itself.
    const box2 = await card2.boundingBox();
    expect(box2.y + 120).toBeLessThan(page.viewportSize().height);
    await expect(page.locator('#ar-screen .bv3-bar')).toHaveCount(0);
    await expect(page.locator('#ar-screen #ar-camera-btn')).toHaveCount(0);
    await guide.locator('summary').click();
    await expect(guide).toHaveJSProperty('open', true);
});

test('Next and Previous open the station at its top, not at the foot where they stand', async ({ page }) => {
    await enterAs(page);
    for (const [step, station] of [[1, '2'], [-1, '1']]) {
        await page.locator('#next-location-btn').scrollIntoViewIfNeeded();
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
        // Next waits for the report, so the step is taken through the function.
        await page.evaluate((to) => window.app.navigateLocation(to), step);
        await expect(page.locator('#ar-screen')).toContainText(new RegExp('station ' + station + '/2', 'i'));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    }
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
    // the jobs in view are pinned at the second station, in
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
    // the dialogue panel blocked the scene.
    // The chip is in the header: the findings panel has no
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

// The: on every entry to the AR View the chip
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
    await page.waitForTimeout(400);   // a fixed wait on purpose: time for a chip that must not come
    await expect(page.locator('#sv-share-chip.show')).toHaveCount(0);
    // A teammate shares while the student is in the view.
    await share('narrator', 'demo-student-a');
    await expect(page.locator('.ar-header #sv-share-chip.show')).toContainText('The Narrator shared their piece');
});

// The station page on a tablet or a computer (768 px and up): two columns,
// the words under the role card and the scene, the team block and the way
// on beside it, so the columns end at about the same height and the page
// still reads in the order read, see, tell. Turned to a phone's width the
// words go back to their place in the one column, after the team block;
// on the shared brief (both columns) they stay beside the doorway.
test.describe('on a tablet or a computer', () => {
    test.use({ viewport: { width: 1366, height: 900 }, hasTouch: false, isMobile: false });

    test('the words sit under the role card, the share button after the scene, and the columns end closer together; a phone\'s width puts the words back', async ({ page }) => {
        await enterAs(page);
        const box = (sel) => page.locator(sel).filter({ visible: true }).first().boundingBox();
        await expect(page.locator('#bv3-main > #vocab-panel')).toHaveCount(1);
        await expect(page.locator('#vocab-panel .bv3-chip').first()).toBeVisible();
        const [card, words, door, share] = [await box('#ar-content .bv3-card'), await box('#vocab-panel'), await box('#scene-doorway .bv3-door'), await box('#rashomon-timeline-panel .bv3-share')];
        expect(words.y, 'the words under the card').toBeGreaterThanOrEqual(card.y + card.height);
        expect(door.x, 'the scene beside the card').toBeGreaterThanOrEqual(card.x + card.width);
        expect(door.y + door.height, 'read, see, tell: the share button after the scene').toBeLessThanOrEqual(share.y);
        const ends = await page.evaluate(() => {
            const bottom = (el) => el.getBoundingClientRect().bottom;
            return { main: bottom(document.getElementById('bv3-main')), side: bottom(document.querySelector('#ar-content > .bv3-side')) };
        });
        // With the words in the side column (as before) the card's column
        // ended at the card, and the side column one block of words lower.
        const was = Math.abs((card.y + card.height) - (ends.side + 16 + words.height));
        const now = Math.abs(ends.main - ends.side);
        test.info().annotations.push({ type: 'columns', description: `the columns' ends ${Math.round(now)} px apart (${Math.round(was)} px with the words beside the card)` });
        expect(now, 'the two columns end closer together').toBeLessThan(was);

        // Turned to a phone's width: one column, the words after the team block, before the way on.
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.locator('#ar-content > .bv3-side > #vocab-panel')).toHaveCount(1);
        const order = await page.evaluate(() => [...document.querySelector('#ar-content > .bv3-side').children].map((c) => c.id || c.className).filter(Boolean));
        expect(order.indexOf('vocab-panel')).toBe(order.indexOf('rashomon-timeline-panel') + 1);
        expect(order[order.indexOf('vocab-panel') + 1]).toBe('ar-navigation');
        const [share2, words2] = [await box('#rashomon-timeline-panel .bv3-share'), await box('#vocab-panel')];
        expect(share2.y + share2.height).toBeLessThanOrEqual(words2.y);

        // And back: under the card again.
        await page.setViewportSize({ width: 1180, height: 820 });
        await expect(page.locator('#bv3-main > #vocab-panel')).toHaveCount(1);
    });

    test('the shared brief keeps the words beside the doorway, under the brief', async ({ page }) => {
        await enterAs(page);
        await page.evaluate(() => { localStorage.setItem('marsvet-class-info-mode', 'shared'); window.app.renderCurrentLocation(); });
        await expect(page.locator('#ar-content .bv3-brief')).toBeVisible();
        await expect(page.locator('#ar-content > .bv3-side > #vocab-panel')).toHaveCount(1);
        const [brief, door, words] = [await page.locator('#ar-content .bv3-brief').boundingBox(), await page.locator('#scene-doorway .bv3-door').boundingBox(), await page.locator('#vocab-panel').boundingBox()];
        expect(door.y).toBeGreaterThanOrEqual(brief.y + brief.height);
        expect(words.x, 'beside the doorway').toBeGreaterThanOrEqual(door.x + door.width);
    });
});
