/**
 * Writing-prompt integrity. The report screen's prompt (#task-instruction) must
 * show the scenario's OWN authored writingTask.instruction — never a generic
 * boilerplate that ignores the scenario.
 *
 * Regression guard for the scenario-blind bug where RashomonNarrative (active
 * on every scenario, since both study conditions are AR) replaced the authored
 * prompt with a hardcoded "reconstruct the timeline of events / each witness"
 * paragraph — so a tourism team was told to interview witnesses instead of
 * writing the hospitality report the scenario defines. The Rashomon collab
 * framing must only be APPENDED (and only the dynamic sharing nudge, in the
 * asymmetric condition while perspectives are still unshared).
 *
 * Reading load: nothing is appended. In the asymmetric
 * condition who has told shows as four role ticks under the task
 * (#writing-told); the symmetric condition shows none.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const GENERIC = /timeline of events|each witness|reconstruct the complete/i;

// Seed BEFORE the first load, not between two of them.
//
// The spec used to goto('/index.html'), write localStorage, then reload() so the
// app would boot with the seeded condition — two full loads of a page that
// pulls the whole 2.3 MB scenario catalogue and app.js. Measured on an idle
// box with a single worker, each test in the file took 27.6–29.3s against
// Playwright's 30s per-test timeout. The symmetric case, the slowest at 29.3s,
// had 0.7s of headroom and duly failed on a full sweep where 24 browsers share
// four cores. That is not an incidentally flaky test; it is a test that could
// only pass on an idle machine, and a suite that fails at random teaches
// everyone to ignore red.
//
// addInitScript runs before any page script on every navigation, so one load
// does what two did. It is already the convention in five other specs here.
async function bootApp(page, condition) {
    await page.addInitScript((cond) => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({
            dataCollection: true, timestamp: new Date().toISOString(), version: '1.0',
        }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-condition', JSON.stringify({
            condition: cond, assignedAt: new Date().toISOString(), method: 'manual',
        }));
    }, condition);
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA));
}

async function promptFor(page, scenarioId, lang) {
    await page.evaluate(({ sid, lng }) => {
        const app = window.app;
        app.currentLanguage = lng;
        app.currentRole = 'navigator';
        app.teamCode = 'MARS-1234';
        app.teamId = 'verification-team';
        let scenario = null;
        for (const k in window.SCENARIOS_DATA) {
            const c = window.SCENARIOS_DATA[k];
            if (c.scenarios) {
                const s = c.scenarios.find((x) => x.id === sid);
                if (s) { scenario = s; app.currentSpecialization = k; break; }
            }
        }
        app.startScenario(scenario);
    }, { sid: scenarioId, lng: lang });
    // The station open, its writing task to hand.
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await expect(page.locator('#writing-task-btn')).toBeVisible();
    await page.evaluate(() => { document.getElementById('writing-task-btn')?.click(); });
    await expect(page.locator('#task-instruction')).not.toHaveText('', { timeout: 5000 });
    return page.evaluate(() => document.getElementById('task-instruction').textContent);
}

test('tourism report prompt is the authored task, not generic boilerplate (asymmetric)', async ({ page }) => {
    await bootApp(page, 'AR_ASYMMETRIC');
    const txt = await promptFor(page, 'tourism-01', 'en');
    expect(txt).toMatch(/guest arrival record/i);   // the scenario's authored deliverable
    expect(txt).not.toMatch(GENERIC);
    // Asymmetric, nothing shared yet: the news is four role ticks under the
    // task, none ticked, never a sentence added to the task.
    expect(txt).not.toMatch(/shared so far|still to gather|missing viewpoint/i);
    await expect(page.locator('#writing-told .wt-tick')).toHaveCount(4);
    await expect(page.locator('#writing-told .wt-tick.is-told')).toHaveCount(0);
    await expect(page.locator('#writing-told')).toHaveAttribute('aria-label', /Not yet: .*Navigator/);
});

test('tourism report prompt is the authored task in the symmetric condition (no nudge)', async ({ page }) => {
    await bootApp(page, 'AR_SYMMETRIC');
    const txt = await promptFor(page, 'tourism-01', 'en');
    expect(txt).toMatch(/guest arrival record/i);
    expect(txt).not.toMatch(GENERIC);
    await expect(page.locator('#writing-told')).toHaveCount(0);
});

test('hvac report prompt is the authored inspection task, not generic boilerplate', async ({ page }) => {
    await bootApp(page, 'AR_SYMMETRIC');
    const txt = await promptFor(page, 'hvac-refrigeration-01', 'en');
    expect(txt).toMatch(/inspection form/i);
    expect(txt).not.toMatch(GENERIC);
});

test('Greek tourism prompt shows the authored Greek task (no English boilerplate)', async ({ page }) => {
    await bootApp(page, 'AR_ASYMMETRIC');
    const txt = await promptFor(page, 'tourism-01', 'el');
    expect(txt).not.toMatch(GENERIC);
    expect(txt).toMatch(/[Ͱ-Ͽ]/);        // contains Greek text
    expect(txt).not.toMatch(/guest arrival record/i); // English deliverable not leaking in EL
});
