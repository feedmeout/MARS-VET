/**
 * Decide as a page of its own.
 *
 * On his phone Decide was a card in the middle of the scene, with the scene,
 * the findings panel and the bar around it, a "Discuss: 10s" countdown on it,
 * a confirm card over a dimmed screen over it, and a pulsing "Decision
 * Pending" button over the bar once it was down: "we still have the
 * multilayering problem which I hate. Make the Decide window cover the whole
 * screen of the scene. Also 10 seconds to decide is more like a joke."
 *
 * Played in the browser, against the real page:
 *   1. Decide takes everything under the header to the bottom of the screen;
 *      the scene, the findings panel and the bar are inert under it and the
 *      header is not; no countdown shows. The header's ← Back brings the
 *      scene back, the Decide button carries a dot (said "Decision pending"
 *      to a screen reader), and a tap on it reopens the same decision.
 *      Escape closes it too and gives focus back to the Decide button.
 *   2. The sender's confirm is a step in the page: the other options step
 *      aside, the chosen one stays, nothing covers the page; "Choose again"
 *      brings the options back, and so does a language switch, which
 *      redraws them; Confirm shows the feedback and its Continue.
 *   3. A team answer that comes in while the page is left open is shown when
 *      Decide is tapped, with its Continue; before, the Decide button asked
 *      for the next unanswered decision and skipped it, or greyed out.
 *   4. In Greek on a 360 x 640 phone the header is taller and the page starts
 *      at its edge; the dot is said in Greek.
 *
 *   5. A teammate's tap closes the page and says what they suggested; Decide
 *      reopens it, and another tap changes it. The answer that comes in with
 *      the page closed is said, and the Decide button reads "See answer"
 *      until it is opened (owner's test of 12 December 2026).
 *
 * Cases 1 to 4 fail against the tree before the page: 4 of 4, run there with the Decide button
 * given the id it has now: the card's top sat 163 px below the
 * header on the 390 px phone and 34 px on the 360 px one (cases 1 and 4), the
 * confirm was not in the card (case 2), and ← Back left the scene for the
 * station page with the card open (case 3).
 *
 * Run via:  cd tests && npx playwright test e2e/decide-page.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const viewer = (role, lang = 'en') =>
    `/scene-viewer.html?scenario=hvac-refrigeration-01&location=0&lang=${lang}&role=${role}`;

const seedTeam = (page, role) => page.addInitScript((r) => {
    try {
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: 'E2E Decide Team',
            teamId: 'E2E-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
            teamMembers: ['s1', 's2', 's3', 's4'],
            role: r,
        }));
    } catch (e) {}
}, role);

const ready = (page) => page.waitForFunction(
    () => !!(window.decisionSystem && window.decisionSystem.decisionPoints
        && window.decisionSystem.decisionPoints.dp1_diagnosis_priority
        && window.AROverlay && window.AROverlay._state && window.AROverlay._state.active),
    null, { timeout: 15000 });

/** Where the page and the header are, and what is under the bar's middle. */
const layout = (page) => page.evaluate(() => {
    const d = document.getElementById('decision-container').getBoundingClientRect();
    const h = document.querySelector('.ar-header').getBoundingClientRect();
    const bar = document.querySelector('.bottom-controls').getBoundingClientRect();
    const hit = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
    return {
        page: { top: d.top, bottom: d.bottom, left: d.left, right: d.right },
        headBottom: h.bottom, vw: innerWidth, vh: innerHeight,
        nameLines: Math.round(document.getElementById('location-title').getBoundingClientRect().height
            / parseFloat(getComputedStyle(document.getElementById('location-title')).lineHeight)),
        barCovered: !!(hit && hit.closest('#decision-container')),
        inert: ['.bottom-controls', '#scene-container', '#inspection-findings', '.ar-header']
            .map((s) => [s, document.querySelector(s).hasAttribute('inert')]),
    };
});

test.beforeEach(async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one run; the viewport is set here');
    await context.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net)\/|\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

test('1. Decide takes the screen under the header; ← Back brings the scene back and the Decide button marks the decision', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await ready(page);
    await page.click('#decide-btn');
    const decide = page.locator('#decision-container');
    await expect(decide).toHaveClass(/active/);
    const id = await page.evaluate(() => window.decisionSystem.currentDecision.id);

    const at = await layout(page);
    expect(Math.abs(at.page.top - at.headBottom)).toBeLessThanOrEqual(1);
    expect(at.page.bottom).toBe(at.vh);
    expect(at.page.left).toBe(0);
    expect(at.page.right).toBe(at.vw);
    expect(at.barCovered, 'the bar is under the page').toBe(true);
    expect(Object.fromEntries(at.inert)).toEqual({
        '.bottom-controls': true, '#scene-container': true, '#inspection-findings': true, '.ar-header': false });
    // No clock: the window runs unseen.
    await expect(page.locator('#decision-timer')).toBeHidden();
    await expect(decide).not.toContainText(/Discuss:|Time to decide/);
    // The one line on who sends, said once.
    await expect(page.locator('#decision-gate-note')).toContainText('Suggest an answer. The Recorder sends it.');
    await expect(page.locator('#decision-gate-status')).toHaveText('');

    // ← Back: the scene, not the station page.
    await page.click('#back-btn');
    await expect(decide).not.toHaveClass(/active/);
    expect(new URL(page.url()).pathname).toBe('/scene-viewer.html');
    await expect(page.locator('#decide-btn')).toHaveClass(/is-pending/);
    await expect(page.locator('#decide-state')).toHaveText('Decision pending');
    await expect(page.locator('#decision-reminder')).toHaveCount(0);
    expect((await layout(page)).inert.every(([, v]) => v === false), 'nothing stays inert').toBe(true);

    // Decide again: the same decision, and the dot goes.
    await page.click('#decide-btn');
    await expect(decide).toHaveClass(/active/);
    expect(await page.evaluate(() => window.decisionSystem.currentDecision.id)).toBe(id);
    await expect(page.locator('#decide-btn')).not.toHaveClass(/is-pending/);

    // Escape closes it as well, and focus goes back to the Decide button.
    await page.keyboard.press('Escape');
    await expect(decide).not.toHaveClass(/active/);
    expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('decide-btn');
});

test('2. the sender\'s confirm is a step in the page, under the chosen option', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // A student on their own sends at once: no team, no window.
    await page.goto(viewer('recorder'));
    await ready(page);
    await page.click('#decide-btn');
    const options = page.locator('#decision-options .decision-option');
    await expect(options).toHaveCount(3);
    await options.nth(1).click();

    const step = page.locator('#decision-container #decision-confirm');
    await expect(step).toBeVisible();
    await expect(step).toContainText('Do you want to select this answer?');
    await expect(page.locator('#decision-options .decision-option:visible')).toHaveCount(1);
    await expect(options.nth(1)).toBeVisible();
    // Nothing over the page: the step is in it, not a card over a dimmed screen.
    expect(await page.evaluate(() => [...document.body.children].some((c) =>
        c.id !== 'decision-container' && getComputedStyle(c).position === 'fixed'
        && parseInt(getComputedStyle(c).zIndex, 10) > 400 && c.offsetParent !== null
        && c.getBoundingClientRect().height > 200))).toBe(false);

    await page.locator('.decision-confirm-cancel').click();
    await expect(step).toHaveCount(0);
    await expect(page.locator('#decision-options .decision-option:visible')).toHaveCount(3);

    // A language switch redraws the options: an open step goes with them,
    // never left under a list with every option hidden.
    await options.nth(2).click();
    await expect(step).toBeVisible();
    await page.locator('#lang-toggle .mv-lang-opt[data-lang="el"]').click();
    await expect(step).toHaveCount(0);
    await expect(page.locator('#decision-options .decision-option:visible')).toHaveCount(3);
    await expect(page.locator('#decision-title')).toHaveText('Σημείο απόφασης');
    await page.waitForTimeout(300);   // the switch ignores a second tap within 200 ms
    await page.locator('#lang-toggle .mv-lang-opt[data-lang="en"]').click();
    await expect(page.locator('#decision-title')).toHaveText('Decision Point');

    await options.first().click();
    await page.locator('.decision-confirm-ok').click();
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    await expect(page.locator('#decision-continue-btn')).toBeInViewport();
    await page.click('#decision-continue-btn');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    await expect(page.locator('#decide-btn')).not.toHaveClass(/is-pending/);
});

test('3. a team answer that came in while the page was left open is shown when Decide is tapped', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await ready(page);
    await page.click('#decide-btn');
    await page.click('#back-btn');
    await expect(page.locator('#decide-btn')).toHaveClass(/is-pending/);

    // The Recorder sends, with the navigator's page down.
    await page.evaluate(() => {
        const ds = window.decisionSystem;
        ds._applyRemoteAnswer({ decisionId: ds.currentDecision.id,
            optionId: ds.currentDecision.options[0].id, submittedByRole: 'recorder' });
    });
    // Still a decision to see: not "Done", still marked, and it says so.
    await expect(page.locator('#lbl-decide')).toHaveText('See answer');
    await expect(page.locator('#decide-state')).toHaveText("The team's answer is in");
    await expect(page.locator('#decide-btn')).toHaveClass(/is-pending/);

    await page.click('#decide-btn');
    await expect(page.locator('#decision-container')).toHaveClass(/active/);
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    await expect(page.locator('#decision-gate-status')).toHaveText('Answered by your Recorder.');
    await page.click('#decision-continue-btn');
    await expect(page.locator('#decision-container')).not.toHaveClass(/active/);
    await expect(page.locator('#decide-btn')).not.toHaveClass(/is-pending/);
});

test('4. in Greek on a 360 x 640 phone the page starts at the taller header\'s edge', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(viewer('recorder', 'el'));
    await ready(page);
    await page.click('#decide-btn');
    await expect(page.locator('#decision-container')).toHaveClass(/active/);
    const at = await layout(page);
    // The station's name takes two lines, so the header is the taller one.
    // The header's height also turns on whether the "Station 1/2 · Findings
    // 0/3" line above the name wraps, a matter of a few pixels and of the
    // fonts drawn by then. It wrapped in a local run (84 px) and fitted in
    // a CI run (68 px), so the name's own lines are counted.
    expect(at.nameLines).toBe(2);
    expect(Math.abs(at.page.top - at.headBottom)).toBeLessThanOrEqual(1);
    expect(at.page.bottom).toBe(at.vh);
    expect(at.barCovered).toBe(true);
    await expect(page.locator('#back-btn')).toHaveText('← Πίσω');
    await page.click('#back-btn');
    await expect(page.locator('#decide-state')).toHaveText('Εκκρεμεί απόφαση');
});

test('5. a teammate\'s tap closes the page, Decide reopens it, and the answer that comes in is said', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedTeam(page, 'navigator');
    await page.goto(viewer('navigator'));
    await ready(page);
    await page.click('#decide-btn');
    const decide = page.locator('#decision-container');
    const options = page.locator('#decision-options .decision-option');
    const chip = page.locator('.ar-header #sv-share-chip.show');

    // The tap is the way out: no Back, no confirm.
    await options.nth(0).click();
    await expect(decide).not.toHaveClass(/active/);
    await expect(chip).toHaveText('You suggested A to the Recorder');
    await expect(page.locator('#decide-btn')).toHaveClass(/is-pending/);
    await expect(page.locator('#lbl-decide')).toHaveText('Decide');
    await expect(page.locator('#decide-btn')).toBeFocused();
    expect((await layout(page)).inert.every(([, v]) => v === false), 'the scene is back').toBe(true);

    // Opened again by hand: the pick is marked, and another tap changes it.
    await page.click('#decide-btn');
    await expect(options.nth(0).locator('.decision-badge', { hasText: 'You' })).toBeVisible();
    await options.nth(2).click();
    await expect(decide).not.toHaveClass(/active/);
    await expect(chip).toHaveText('You suggested C to the Recorder');

    // The Recorder sends another option: said over the scene, which stays.
    await page.evaluate(() => {
        const ds = window.decisionSystem;
        ds._applyRemoteAnswer({ decisionId: ds.currentDecision.id,
            optionId: ds.currentDecision.options[1].id, submittedByRole: 'recorder' });
    });
    await expect(decide).not.toHaveClass(/active/);
    await expect(chip).toHaveText("The Recorder sent the team's answer: B");
    await expect(page.locator('#lbl-decide')).toHaveText('See answer');
    await page.click('#decide-btn');
    await expect(options.nth(1)).toHaveClass(/selected/);
    await expect(page.locator('#decision-feedback')).toHaveClass(/active/);
    await page.click('#decision-continue-btn');
    await expect(decide).not.toHaveClass(/active/);
    await expect(page.locator('#decide-btn')).not.toHaveClass(/is-pending/);
    await expect(page.locator('#lbl-decide')).not.toHaveText('See answer');
});
