/**
 * During a lesson, only the lesson's scenario opens for work.
 *
 * Codex QA of 18 Dec 2026: in a live Tourism Week 2 lesson the Recorder
 * opened the unlocked Week 1 scenario from Scenarios, submitted its report,
 * and the teacher found a Week 1 report waiting under Grading for the Week 2
 * class, while the team stayed in Week 2. The study runs one scenario per
 * weekly session and weekly courses are not retaken actively (revision after
 * the course is read-only), so another open week now starts nothing during a
 * lesson and says which scenario the class is on. A finished scenario keeps
 * its review card; later weeks stay locked; outside a lesson nothing changes.
 *
 * Run via:  cd tests && npx playwright test e2e/lesson-scenario-only.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

async function bootApp(page, { completed = [] } = {}) {
    await page.addInitScript((done) => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), method: 'manual',
        }));
        localStorage.setItem('marsvet-completed-scenarios', JSON.stringify(done));
    }, completed);
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA?.tourism?.scenarios?.length));
}

/** The scenario list as a team student sees it, in a lesson on `scenarioId` or outside one. */
async function list(page, scenarioId) {
    await page.evaluate((lesson) => {
        const app = window.app;
        app.currentSpecialization = 'tourism';
        app.currentRole = 'recorder';
        app.teamCode = 'MARS-1234';
        app.getCurrentWeek = () => 2;
        app._liveSession = lesson ? { id: 'sess_e2e', status: 'active', scenarioId: lesson } : null;
        app.showScreen('scenario-screen');
        app.loadScenarioList();
    }, scenarioId);
}

const card = (page, id) => page.locator(`.scenario-card[data-scenario-id="${id}"]`);

test('in a Week 2 lesson, Week 1 starts nothing and names the lesson\'s scenario; Week 2 opens', async ({ page }) => {
    await bootApp(page);
    await list(page, 'tourism-02');
    const week1 = card(page, 'tourism-01');
    await expect(week1).toHaveClass(/not-this-lesson/);
    await expect(week1).toHaveAttribute('aria-disabled', 'true');
    await expect(week1).toHaveAttribute('aria-label', /not in the lesson now/);
    // A tap: aria-disabled keeps Playwright's click from acting, as it does
    // for a locked card, though a finger still reaches the handler.
    await week1.dispatchEvent('click');
    await expect(page.locator('.mv-dialog-body')).toContainText(/Your class is working on ".+" in the lesson now\./);
    await expect(page.locator('#ar-screen')).not.toHaveClass(/active/);
    await expect(card(page, 'tourism-03')).toHaveClass(/locked/);
    await expect(card(page, 'tourism-02')).not.toHaveClass(/not-this-lesson/);
    await page.locator('.mv-dialog [data-act="ok"]').click();
    await card(page, 'tourism-02').click();
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
});

test('a finished week keeps its review card during the lesson', async ({ page }) => {
    await bootApp(page, { completed: ['tourism-01'] });
    await list(page, 'tourism-02');
    const week1 = card(page, 'tourism-01');
    await expect(week1).toHaveClass(/completed/);
    await expect(week1).not.toHaveClass(/not-this-lesson/);
});

test('outside a lesson nothing changes', async ({ page }) => {
    await bootApp(page);
    await list(page, null);
    await expect(card(page, 'tourism-01')).not.toHaveClass(/not-this-lesson/);
    await expect(card(page, 'tourism-02')).not.toHaveClass(/not-this-lesson/);
});
