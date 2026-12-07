/**
 * The open demo's student view tells one story, played in the browser on the
 * real demo stand-in (demo.html → "Enter as a student", js/demo-mode.js).
 *
 * The user test of 2 Dec 2026 found the student demo contradicting itself:
 * "Full Story Assembled!" over four ticks while the report asked for pieces
 * the visitor never saw; a decision waiting 30 s and more for a simulated
 * Recorder; a "Write it yourself" button that moved nothing; "You worked on
 * the scenario on your own" after 4/4 shared; "Great work" after 21 % and
 * 36 %; a sample team marked "(You)" on the leaderboard. Each spec plays the
 * part a visitor plays and reads what the screen then says.
 *
 * The three simulated teammates share about 15, 30 and 45 s after a station
 * opens. To keep the specs short their shares are written at once, into the
 * same record the simulation writes (teamShares/T001__<scenario>__loc<n>,
 * by demo-student-a/b/c); the app reads them through its own listener.
 * The unit test tests/unit/demo-student-story.test.mjs pins the parts.
 *
 * The first case rewritten 3 Dec 2026 for the v3 station page: the Story
 * Timeline became the team block (js/briefing-v3.js). Decision 17 holds
 * there: once the simulated teammates have told, each told teammate's tile
 * opens to that teammate's piece (one at a time, closed until tapped),
 * worded for the team, under the demo note; the visitor's own tile opens
 * nothing, their piece being on their card. On the writing page a
 * teammate's finding now reads as the AR loupe completes it, not as the
 * clue's expected diagnosis (owner's decision of 3 Dec 2026; the unit test
 * pins the same).
 *
 * Rewritten 7 Dec 2026 (the owner's phone test: a wall of text). A told
 * teammate's tile opens to one line of what they said, never their whole
 * piece; the writing page shows the teammates' lines one at a time under
 * "Demo: you write for the team." (no "What your team shared" box, no note,
 * no button to the form); at a decision the simulated Narrator and Critic
 * suggest as badges on the options before the simulated Recorder confirms,
 * and the demo offers no "No Recorder" link.
 */
import { test, expect } from '../fixtures.mjs';

// The demonstration needs no third-party script: the stand-in replaces the
// Firebase SDK.
test.beforeEach(async ({ context }) => {
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

const SCENARIO = 'week0-ministry-01';

/** demo.html → student → the role → the training mission's first station. */
async function enterAs(page, role) {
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

/** Share the visitor's piece, then the simulated teammates' (written at once). */
async function shareAll(page, loc) {
    // The share button is in the station page's team block (briefing-v3).
    await page.locator('.bv3-share').filter({ visible: true }).first().click();
    await page.evaluate(({ id, loc }) => {
        const mine = window.app._getEffectiveRoles();
        const others = ['navigator', 'narrator', 'recorder', 'critic'].filter((r) => mine.indexOf(r) === -1);
        window.MARSVET_DEMO_DB.mutate((store) => {
            store.teamShares = store.teamShares || {};
            const doc = store.teamShares[id] || { teamId: 'T001', scenarioId: id.split('__')[1], locationIndex: loc, shares: {} };
            doc.shares = doc.shares || {};
            others.forEach((r, i) => {
                if (!doc.shares[r]) doc.shares[r] = { method: 'described_it', at: new Date().toISOString(), by: 'demo-student-' + 'abc'[i] };
            });
            store.teamShares[id] = doc;
        });
    }, { id: `T001__${SCENARIO}__loc${loc}`, loc });
    await expect(page.locator('#rashomon-timeline-panel')).toContainText('4 of 4 told');
}

/** Fill the report's first blanks, send it, and go on. */
async function sendReport(page, values) {
    const fields = page.locator('#structured-response input.template-field');
    for (let i = 0; i < values.length; i++) await fields.nth(i).fill(values[i]);
    await page.click('#submit-btn');
    // With blanks still empty the review asks "… Send anyway?" (report-form.spec.mjs).
    await page.getByRole('button', { name: /^(Submit response|Send anyway)$/ }).click();
    const cont = page.locator('#feedback-section button', { hasText: 'Continue' });
    await expect(cont).toBeVisible();
    await cont.click();
}

test('the team block and the writing page give the visitor one line from each teammate, and the form is theirs from the start', async ({ page }) => {
    await enterAs(page, 'navigator');
    await shareAll(page, 0);
    const block = page.locator('#rashomon-timeline-panel');
    await expect(block).toContainText('All four told. Write the report together.');
    await expect(block).toContainText('Demo: tap a teammate to see what they said.');
    // A told teammate's tile opens to one line of what they said, closed until it is tapped.
    const narratorBtn = block.locator('.bv3-tile-btn[aria-controls="bv3-piece-narrator"]');
    const narrator = block.locator('#bv3-piece-narrator');
    await expect(narrator).toBeHidden();
    await narratorBtn.click();
    await expect(narratorBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(narrator).toBeVisible();
    await expect(narrator.locator('.bv3-said')).toHaveCount(1);
    await expect(narrator.locator('.bv3-said-line')).toHaveText('09:05 — The machine beeped politely three times. Nobody listened. It beeped less politely.');
    // One at a time: the Critic's opens, the Narrator's closes.
    await block.locator('.bv3-tile-btn[aria-controls="bv3-piece-critic"]').click();
    await expect(block.locator('#bv3-piece-critic .bv3-said-line')).toContainText('09:15 — Inspector Pixel filed Form 4-4');
    await expect(narrator).toBeHidden();
    await expect(block).not.toContainText('Your torn piece');
    // The visitor's own piece is on their card: their tile opens nothing.
    await expect(block.locator('.bv3-tile.is-mine')).toHaveCount(1);
    await expect(block.locator('.bv3-tile.is-mine .bv3-tile-btn')).toHaveCount(0);

    await page.click('#writing-task-btn');
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
    // No takeover to find: the Navigator writes, and no watcher banner says otherwise.
    await expect(page.locator('#writing-role-gate')).toHaveCount(0);
    const first = page.locator('#structured-response input.template-field').first();
    await expect(first).toBeEditable();
    // The teammates' lines arrive one at a time, in the station's time order,
    // the next teammate shown as speaking, under one lead line.
    const tells = page.locator('#writing-demo-shared');
    await expect(tells.locator('.wd-tells-lead')).toHaveText('Demo: you write for the team.');
    const said = tells.locator('li.wd-tell:not(.is-speaking)');
    await expect(said).toHaveCount(1);
    await expect(tells.locator('li.wd-tell.is-speaking')).toHaveCount(1);
    await expect(said).toHaveCount(3, { timeout: 12_000 });
    await expect(tells.locator('li.wd-tell.is-speaking')).toHaveCount(0);
    await expect(said.nth(0)).toContainText('Narrator');
    await expect(said.nth(0).locator('q.wd-tell-line')).toHaveText('09:05 — The machine beeped politely three times. Nobody listened. It beeped less politely.');
    await expect(said.nth(2)).toContainText('Critic');
    for (const line of await tells.locator('q.wd-tell-line').allTextContents()) {
        expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(30);
    }
    // Nothing else to read on the way to the form.
    await expect(tells).not.toContainText('What your team shared');
    await expect(tells).not.toContainText('Found in the scene');
    await expect(page.locator('#writing-demo-note')).toHaveCount(0);
    await expect(page.locator('#writing-demo-goto-btn')).toHaveCount(0);
    await expect(page.locator('#writing-told')).toHaveCount(0);
});

test('at a decision the simulated teammates suggest, then the simulated Recorder confirms the visitor’s suggestion', async ({ page }) => {
    test.setTimeout(60_000);
    await enterAs(page, 'navigator');
    await page.click('#scene-doorway .bv3-door');
    await page.waitForURL(/\/scene-viewer\.html/);
    await page.locator('button.control-btn.primary', { hasText: 'Decide' }).click();
    const options = page.locator('.decision-option');
    await expect(options.first()).toBeVisible();
    // One line says who sends; the demo offers no link to send it yourself.
    await expect(page.locator('#decision-gate-note .decision-gate-lead')).toHaveText('Suggest an answer. The Recorder sends it.');
    await expect(page.locator('#decision-gate-unlock')).toHaveCount(0);
    await options.nth(1).click();
    await expect(options.nth(1).locator('.decision-badge', { hasText: 'You' })).toBeVisible();
    // The simulated Narrator and Critic suggest too, as badges on the options;
    // the Recorder's seat sends, it does not suggest.
    const badges = page.locator('.decision-option .decision-badge');
    await expect(badges.filter({ hasText: 'Narrator' })).toHaveCount(1, { timeout: 10_000 });
    await expect(badges.filter({ hasText: 'Critic' })).toHaveCount(1, { timeout: 10_000 });
    await expect(badges.filter({ hasText: 'Recorder' })).toHaveCount(0);
    const status = page.locator('#decision-gate-status');
    await expect(status).toContainText('Your Recorder (simulated in the demo) confirmed your suggestion: B.', { timeout: 20_000 });
    await expect(options.nth(1)).toHaveClass(/selected/);
});

test('Scenario Complete counts the simulated team, says what happened, and the leaderboard is an example', async ({ page }) => {
    test.setTimeout(90_000);
    await enterAs(page, 'narrator');
    await shareAll(page, 0);
    await page.click('#writing-task-btn');
    await sendReport(page, ['Team Demo', '2 December', '4', 'teamwork']);
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await shareAll(page, 1);
    await page.click('#writing-task-btn');
    await sendReport(page, ['Team Demo', 'MA-45']);

    const done = page.locator('#completion-screen');
    await expect(done).toHaveClass(/active/);
    await expect(done).not.toContainText('on your own');
    await expect(page.locator('#completion-message')).toHaveText(/^You completed "The Ministry of Augmentation"\. Report scores: Station 1: \d+% · Station 2: \d+%\.$/);
    await expect(page.locator('#completion-message')).not.toContainText('Great work');
    const team = page.locator('#completion-screen .ms-completion-roles li');
    await expect(team).toHaveCount(4);
    await expect(team.filter({ hasText: 'Narrator' })).toContainText('You');
    await expect(team.filter({ hasText: 'simulated' })).toHaveCount(3);
    const shares = page.locator('#responses-summary div', { hasText: /^\s*2\s*Times you shared something\s*$/ });
    await expect(shares).toHaveCount(1);

    await page.locator('#completion-screen').getByText('View the weekly leaderboard').click();
    await page.waitForURL(/\/student-progress\.html/);
    await expect(page.locator('#progress-demo-note')).toBeVisible();
    const board = page.locator('#student-leaderboard-container');
    await expect(board).toContainText('Example of a class leaderboard: the numbers are sample data, not from your run.');
    await expect(board).toContainText('Class standings');
    // "(You)" only beside the visitor's own team name, never a sample team's.
    const you = board.locator('.lb8-rank-name', { hasText: '(You)' });
    if (await you.count()) await expect(you).toContainText('Team Demo (You)');
});
