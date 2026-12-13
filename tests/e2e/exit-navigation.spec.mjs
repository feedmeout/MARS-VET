/**
 * In-scenario exit affordance. From the active scenario view (ar-screen) a
 * student must be able to return to the scenario list (scenario-screen)
 * without reloading the app: the banner's "← Scenarios" button. The rest of
 * the flow already routes through ar-screen (writing-screen's "Back to
 * Location", the AR camera's close), so "← Scenarios" is the single exit that
 * completes the chain.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

// Consent/tour/condition seeding shared by every flow in the file.
// Seeded BEFORE the first load rather than between two of them; see the
// note in writing-prompt.spec.mjs. Two full loads of a page that pulls the
// whole scenario catalogue put the tests within a second of Playwright's 30s
// per-test timeout, so they passed only on an idle machine.
async function bootApp(page) {
    await page.addInitScript(() => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1'); // MarsTour SEEN_KEY — keep the tour out of the flow
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: 'AR_ASYMMETRIC', assignedAt: new Date().toISOString(), method: 'manual',
        }));
    });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() =>
        !!(window.app && window.SCENARIOS_DATA?.['hvac-refrigeration']?.scenarios?.length));
}

/**
 * A student who is legitimately inside a scenario.
 *
 * _mayBrowseScenarios() sends a team student with no live session to the
 * waiting room rather than the picker, because they were able
 * to reach graded content the teacher had never unlocked. #exit-to-scenarios-btn
 * re-applies that gate.
 *
 * The flows below shortcut into a scenario with startScenario/loadScenarioById,
 * which skips the entry gate — so without seeding a session they simulate a
 * state W deliberately made unreachable, and the exit correctly refused. The
 * live session is what the real path would have set; the gate's own behaviour
 * is covered by its own test below rather than by leaving the flows ambiguous.
 */
async function enterAsLiveTeamStudent(page) {
    await page.evaluate(() => {
        const app = window.app;
        app.currentSpecialization = 'hvac-refrigeration';
        app.currentRole = 'navigator';
        app.teamCode = 'MARS-1234';
        app._liveSession = { id: 'sess_e2e', status: 'active' };
    });
}

test('ar-screen banner exits back to the scenario list (EN + EL label)', async ({ page }) => {
    await bootApp(page);

    // Enter a scenario the way subjects-registry.spec does (team-code
    // verification is out of scope here).
    await enterAsLiveTeamStudent(page);
    await page.evaluate(() => {
        const app = window.app;
        app.showScreen('scenario-screen');
        app.loadScenarioList();
        app.startScenario(window.SCENARIOS_DATA['hvac-refrigeration'].scenarios[0]);
    });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);

    // The exit is visible in the banner and returns to the scenario list.
    const exit = page.locator('#exit-to-scenarios-btn');
    await expect(exit).toBeVisible();
    await exit.click();
    await expect(page.locator('#scenario-screen')).toHaveClass(/active/);
    await expect(page.locator('#ar-screen')).not.toHaveClass(/active/);

    // Greek label after the language toggle.
    await page.evaluate(() => {
        window.LoginI18n.setLanguage('el');
        window.app.showScreen('ar-screen');
    });
    await expect(exit).toContainText('Σενάρια');
});

// Regression: QR-scan and scene-viewer-resume entries call loadScenarioById,
// which goes straight to ar-screen without ever painting the scenario list.
// "← Scenarios" then landed on an EMPTY scenario-screen, and the only thing
// left to click was its back button — dropping students on team setup, which
// reads like a logout. showScreen('scenario-screen') must therefore render
// the list itself, for every entry path.
test('exit after a deep-link entry (loadScenarioById) still shows scenario cards', async ({ page }) => {
    await bootApp(page);

    await enterAsLiveTeamStudent(page);
    await page.evaluate(() => {
        // The QR / resume path: no showScreen('scenario-screen'), no
        // loadScenarioList — straight into the scenario.
        window.app.loadScenarioById(window.SCENARIOS_DATA['hvac-refrigeration'].scenarios[0].id, 0);
    });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);

    await page.locator('#exit-to-scenarios-btn').click();
    await expect(page.locator('#scenario-screen')).toHaveClass(/active/);
    await expect(page.locator('#scenario-list .scenario-card').first()).toBeVisible();

    // The list's own back button declares its destination (team setup)
    // instead of a bare "Back" that looks like a logout.
    await expect(page.locator('#scenario-screen .back-btn')).toContainText('Team Setup');
});

// At the level it was reported — found by walking the app, not by reading
// it. A student whose teacher has NOT started a live
// session played the Week 0 training mission from the waiting room, tapped
// "back to scenarios", and landed in the graded Tourism scenario — content the
// teacher never unlocked.
//
// The gate was never missing; it lived in the classSessions snapshot handler,
// which only runs when the SNAPSHOT fires. Navigating back fires nothing, so
// #exit-to-scenarios-btn has to re-apply the decision itself.
test('with no live session, the exit returns to the waiting room, not the picker', async ({ page }) => {
    await bootApp(page);

    await page.evaluate(() => {
        const app = window.app;
        app.currentSpecialization = 'hvac-refrigeration';
        app.currentRole = 'navigator';
        app.teamCode = 'MARS-1234';
        // Deliberately NO _liveSession, and not guest/solo or revision mode —
        // the three states W is permissive about.
        app._liveSession = null;
        app._inLiveScenario = false;
        app._revisionMode = false;
        app.startScenario(window.SCENARIOS_DATA['hvac-refrigeration'].scenarios[0]);
    });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);

    await page.locator('#exit-to-scenarios-btn').click();
    await expect(page.locator('#waiting-room-screen')).toHaveClass(/active/);
    await expect(page.locator('#scenario-screen')).not.toHaveClass(/active/);
});

// The permissive half of the same gate. A guest has no teacher to wait for, so
// refusing them would strand them with no way out at all — worse than the
// bypass W closed.
test('a guest with no session still reaches the picker', async ({ page }) => {
    await bootApp(page);

    await page.evaluate(() => {
        const app = window.app;
        app.currentSpecialization = 'hvac-refrigeration';
        app.currentRole = 'navigator';
        app._liveSession = null;
        // _isGuestSolo() is DEFINED as !teamId && !teamVerified && isGuestMode(),
        // so all three have to hold — and the flag key uses underscores
        // (`marsvet_guest_mode`), which is what ConsentManager reads.
        localStorage.setItem('marsvet_guest_mode', 'true');
        app.teamCode = null;
        app.teamId = null;
        app.teamVerified = false;
        app.startScenario(window.SCENARIOS_DATA['hvac-refrigeration'].scenarios[0]);
    });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);

    await page.locator('#exit-to-scenarios-btn').click();
    await expect(page.locator('#scenario-screen')).toHaveClass(/active/);
});
