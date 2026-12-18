/**
 * A Recorder who is not taking part in the research is told, before they
 * type and at Submit, that their device sends no report; when the seat
 * passes to a teammate in the research, they watch and are told why.
 *
 * Codex QA on ed6c785: the Recorder withdrew ("Keep my data") before Start,
 * filled all 17 fields of the Tourism Week 2 report and submitted. The page
 * said "Response sent · your team can still undo"; the three teammates still
 * saw a blank form, no pending submission ever existed and the teacher had
 * no report to grade. The consent gates are kept: the device still sends
 * nothing. Its seat now passes to a teammate in the research
 * (js/recorder-seat.js, watchOnly; unit tests in recorder-seat.test.mjs),
 * and the page says what is true.
 *
 * Run via:  cd tests && npx playwright test e2e/recorder-not-in-research.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

async function recorderPage(page, { inResearch }) {
    await page.addInitScript((consenting) => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify(consenting
            ? { dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }
            : { dataCollection: false, withdrawn: true, timestamp: new Date().toISOString(), version: '1.0' }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), method: 'manual',
        }));
    }, inResearch);
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA?.tourism?.scenarios?.length));
    await page.evaluate(() => {
        const app = window.app;
        window.__pendingWrites = 0;
        if (window.SessionLock) {
            window.SessionLock.writePendingSubmission = async () => { window.__pendingWrites++; return null; };
        }
        // The seat as every device reads it until a teammate takes it.
        window.__seat = { holder: 'recorder', reason: 'due' };
        window.MARSVET_RecorderSeat = {
            enter() {}, leave() {}, state: () => window.__seat,
        };
        app.currentSpecialization = 'tourism';
        app.currentScenario = window.SCENARIOS_DATA.tourism.scenarios.find((s) => s.id === 'tourism-02');
        app.currentLocationIndex = 0;
        app.currentRole = 'recorder';
        app.teamId = 'team_e2e';
        app.teamCode = 'TEAM-E2E';
        app.studentId = 'S001';
        app._getEffectiveRoles = () => ['recorder'];
        app.showScreen('writing-screen');
        app.showWritingTask();
    });
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
}

test('the Recorder not in the research is told before typing, and Submit sends nothing and says so', async ({ page }) => {
    await recorderPage(page, { inResearch: false });
    const note = page.locator('#writing-unsent-note');
    await expect(note).toBeVisible();
    await expect(note).toContainText('You are not taking part in the research, so your device does not send the team\'s report.');
    await expect(note).toContainText('If nobody in your team takes part, tell your teacher.');
    await page.evaluate(() => window.app.submitWritingTask());
    await expect(page.locator('.mv-dialog-body')).toContainText(/^Your report is not sent\./);
    expect(await page.evaluate(() => window.__pendingWrites)).toBe(0);
    await expect(page.getByText('Response sent', { exact: false })).toHaveCount(0);
    await page.locator('.mv-dialog [data-act="ok"]').click();
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
});

test('when a teammate takes the seat, the Recorder watches and is told why', async ({ page }) => {
    await recorderPage(page, { inResearch: false });
    await page.evaluate(() => {
        window.__seat = { holder: 'critic', reason: 'seated' };
        document.dispatchEvent(new CustomEvent('recorder-seat-changed', { detail: window.__seat }));
    });
    const banner = page.locator('#writing-role-gate');
    await expect(banner).toContainText('The Critic is writing.');
    await expect(banner).toContainText('You are not taking part in the research, so your device does not send the report.');
    await expect(page.locator('#writing-unsent-note')).toHaveCount(0);
});

test('a Recorder in the research writes as before, with no such note', async ({ page }) => {
    await recorderPage(page, { inResearch: true });
    await expect(page.locator('#writing-unsent-note')).toHaveCount(0);
    await expect(page.locator('#writing-role-gate')).toHaveCount(0);
});
