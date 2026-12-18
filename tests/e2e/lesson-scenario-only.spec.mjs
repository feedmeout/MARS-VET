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
 * Codex QA, the same day: the picker was never opened. An AR link from the
 * Week 1 lesson, opened again in a new tab during the Week 2 lesson, let the
 * Critic suggest and the Recorder confirm; Week 1's teamDecisions took the
 * answer, and decision_made and session_start carried the Week 2
 * classSessionId. The AR page now checks the lesson's scenario on entry
 * (ar-session-guard.js) and closes for work on another week; the app checks
 * it again before a report or a draft is sent. After a round trip through
 * the AR page the lesson's scenario comes from the class link.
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

test('after the AR round trip, the class link names the lesson\'s scenario', async ({ page }) => {
    // _rearmLiveFollowAfterNavigation re-arms the follow from the live cache,
    // which keeps no scenario; the class link written at admission does.
    await bootApp(page);
    await page.evaluate(() => {
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({
            sessionId: 'sess_e2e', classCode: 'E2E', scenarioId: 'tourism-02', className: 'E2E',
        }));
        const app = window.app;
        app.currentSpecialization = 'tourism';
        app.currentRole = 'recorder';
        app.teamCode = 'MARS-1234';
        app.getCurrentWeek = () => 2;
        app._liveSession = { sessionId: 'sess_e2e', state: 'active' };
        app.showScreen('scenario-screen');
        app.loadScenarioList();
    });
    await expect(card(page, 'tourism-01')).toHaveClass(/not-this-lesson/);
    await expect(card(page, 'tourism-02')).not.toHaveClass(/not-this-lesson/);
});

test('a Week 1 report left open sends nothing during the Week 2 lesson', async ({ page }) => {
    await bootApp(page);
    const out = await page.evaluate(async () => {
        const app = window.app;
        app.currentSpecialization = 'tourism';
        app.currentScenario = window.SCENARIOS_DATA.tourism.scenarios.find((s) => s.id === 'tourism-01');
        app._liveSession = { sessionId: 'sess_e2e', state: 'active', scenarioId: 'tourism-02' };
        let reached = false;
        app._isDesignatedWriter = () => { reached = true; return true; };
        await app.submitWritingTask();
        return { reached, screen: document.querySelector('.screen.active')?.id };
    });
    expect(out.reached).toBe(false);
    await expect(page.locator('.mv-dialog-body')).toContainText(/Your class is working on ".+" in the lesson now\./);
});

// ── the AR page, opened from an older link ──────────────────────────────────

const viewer = (scenario) => `/scene-viewer.html?scenario=${scenario}&location=0&lang=en&role=critic`;

/** The device as the Week 2 lesson left it: a running clock and the class link. */
async function inLesson(page, { lessonScenario = 'tourism-02', clock = true } = {}) {
    await page.addInitScript(({ lessonScenario, clock }) => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), method: 'manual',
        }));
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamId: 'team_e2e', teamName: 'E2E Team', role: 'critic', specialization: 'tourism',
        }));
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({
            sessionId: 'sess_w2', classCode: 'E2E', scenarioId: lessonScenario, className: 'E2E',
        }));
        if (clock) {
            const start = Date.now() - 5 * 60 * 1000;
            localStorage.setItem('marsvet-live-cache', JSON.stringify({
                classId: 'class_e2e', sessionId: 'sess_w2', classCode: 'E2E',
                liveStartTimeMs: start, durationMs: 45 * 60 * 1000, endMs: start + 45 * 60 * 1000,
            }));
        }
    }, { lessonScenario, clock });
}

const arState = (page) => page.evaluate(() => ({
    closed: window.MARSVET_NOT_THIS_LESSON === true,
    over: window.MARSVET_SESSION_OVER === true,
    laActive: !!(window.LA && window.LA.isActive),
}));

test('an old Week 1 AR link opened in the Week 2 lesson closes for work and starts no session', async ({ page }) => {
    await inLesson(page);
    await page.goto(viewer('tourism-01'), { waitUntil: 'load' });
    const overlay = page.locator('#ar-session-over-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText('Your class is in another scenario');
    await expect(overlay.locator('a')).toHaveAttribute('href', 'index.html');
    await page.waitForFunction(() => !!window.LA);
    const st = await arState(page);
    expect(st).toEqual({ closed: true, over: true, laActive: false });
    // The official answer and a suggestion are both refused on the page.
    await page.waitForFunction(() => !!(window.decisionSystem && window.decisionSystem.decisionPoints
        && Object.keys(window.decisionSystem.decisionPoints).length), null, { timeout: 15000 });
    const ds = await page.evaluate(() => {
        const d = window.decisionSystem;
        const dp = Object.values(d.decisionPoints)[0];
        let published = 0;
        let votes = 0;
        d._publishSuggestion = () => { published++; };
        d.recordVote = () => { votes++; };
        d.currentDecision = dp;
        d.answerSelected = false;
        d.suggestOption(dp.options[0], null);
        return { canSubmit: d._canSubmit(), published, votes };
    });
    expect(ds).toEqual({ canSubmit: false, published: 0, votes: 0 });
});

test('the lesson\'s own AR link opens as before', async ({ page }) => {
    await inLesson(page);
    await page.goto(viewer('tourism-02'), { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.LA && window.LA.isActive), null, { timeout: 15000 });
    await expect(page.locator('#ar-session-over-overlay')).toHaveCount(0);
    const st = await arState(page);
    expect(st).toEqual({ closed: false, over: false, laActive: true });
});

test('outside a lesson an old AR link opens as before (practice, revision)', async ({ page }) => {
    await inLesson(page, { clock: false });
    await page.goto(viewer('tourism-01'), { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.LA && window.LA.isActive), null, { timeout: 15000 });
    await expect(page.locator('#ar-session-over-overlay')).toHaveCount(0);
    expect((await arState(page)).closed).toBe(false);
});
