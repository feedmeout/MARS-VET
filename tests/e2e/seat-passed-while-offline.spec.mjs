/**
 * What a Recorder wrote while their phone was offline stays in sight when the
 * seat has passed to a teammate.
 *
 * The Recorder's phone alone lost the network, they filled the report in and
 * pressed Submit. After 90 s the Critic's phone took the seat, and the server
 * refused the late report (firestore.rules, currentReportWriter). The page had
 * shown the full report with its check; it turned into an empty form and
 * "Continue", with no word on what had happened, and the answers stood only in
 * the phone's storage. Now the student is told, and the page lists the answers
 * that the teammate's report does not have.
 *
 * A tap on the language there had ended the page's watch on the seat: a
 * Critic's phone then never took it, and a Recorder's never learned of it.
 *
 * Fails against the unmodified tree: 5 of 6 (the ordinary handover passes).
 *
 * Run via:  cd tests && npx playwright test e2e/seat-passed-while-offline.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null } });

const BLANKS = 12;

async function recorder(page, { lang = 'en', free = false } = {}) {
    await page.addInitScript((l) => {
        localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }));
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet_language', l);
    }, lang);
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA?.['hvac-refrigeration']?.scenarios?.length));
    await page.evaluate(({ l, freeText }) => {
        const app = window.app;
        window.__seat = { holder: 'recorder', reason: 'present' };
        window.MARSVET_RecorderSeat = {
            enter() {}, leave() {}, state: () => window.__seat, unsure: () => true, whenRead: async () => {}, lessonId: () => 'L1',
        };
        // The team's draft: the page's listener is told of each version.
        app._getDb = () => ({ collection: () => ({ doc: () => ({
            onSnapshot: (cb) => { window.__told = cb; return () => {}; },
            get: async () => ({ exists: false }),
            set: async () => { throw Object.assign(new Error('refused'), { code: 'permission-denied' }); },
        }) }) });
        window.SessionLock.writePendingSubmission = () => new Promise((done) => { window.__answer = done; });
        app.currentLanguage = l;
        app.currentSpecialization = 'hvac-refrigeration';
        app.currentScenario = window.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === 'hvac-refrigeration-01');
        app.currentLocationIndex = 0;
        app.currentRole = 'recorder';
        app.teamId = 'team_e2e';
        app.studentId = 'S001';
        app._getEffectiveRoles = () => ['recorder'];
        app.showScreen('writing-screen');
        app.showWritingTask();
        if (freeText) {
            document.getElementById('structured-response').style.display = 'none';
            document.getElementById('guided-freeform').style.display = '';
        }
    }, { l: lang, freeText: free });
    await expect(page.locator('#writing-screen')).toHaveClass(/active/);
}

/** The teammate's version of the report, as their phone shares it. */
const teammateHas = (page, blanks, text = '') => page.evaluate(({ given, words, n }) => {
    window.__at = (window.__at || Date.now()) + 1000;
    const fields = Array.from({ length: n }, (_, i) => given[i] || '');
    window.__told({ exists: true, data: () => ({
        teamId: 'team_e2e', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, role: 'critic',
        updatedAt: window.__at, text: words || fields.join(' '), fields, checks: [],
    }) });
}, { given: blanks, words: text, n: BLANKS });

const seatPasses = (page) => page.evaluate(() => {
    window.__seat = { holder: 'critic', reason: 'seated' };
    document.dispatchEvent(new CustomEvent('recorder-seat-changed', { detail: window.__seat }));
});

const fields = (page) => page.locator('#structured-response input.template-field');
const list = (page) => page.locator('#writing-own-answers p');

for (const [lang, title, body, lead] of [
    ['en', 'The Critic now writes the report', "Your device was offline, so your report did not reach your team. The report's page still shows what you wrote. Read it to your team.",
        'You wrote the lines below, but the report does not have them. Read them to your team.'],
    ['el', 'Την αναφορά τη γράφει τώρα ο Κριτικός', 'Η συσκευή σου ήταν εκτός σύνδεσης, οπότε η αναφορά σου δεν έφτασε στην ομάδα σου. Στη σελίδα της αναφοράς βλέπεις ακόμα όσα έγραψες. Διάβασέ τα στην ομάδα σου.',
        'Αυτά τα έγραψες εσύ, αλλά η αναφορά δεν τα έχει. Διάβασέ τα στην ομάδα σου.'],
]) {
    test(`the answers written offline are listed until the teammate has them (${lang})`, async ({ page }) => {
        await recorder(page, { lang });
        await expect(fields(page)).toHaveCount(BLANKS);
        await fields(page).nth(2).fill('6');
        await fields(page).nth(3).fill('covered with thick frost');
        await fields(page).nth(5).fill('worn and torn');
        await page.waitForTimeout(1300);               // the autosave
        await page.locator('#submit-btn').scrollIntoViewIfNeeded();   // where they pressed Submit
        await seatPasses(page);
        await teammateHas(page, {});                   // the Critic's blank form
        await expect(page.locator('.mv-dialog-title')).toHaveText(title);
        await expect(page.locator('.mv-dialog-body')).toHaveText(body);
        await page.locator('.mv-dialog [data-act="ok"]').click();
        await expect(page.locator('#writing-own-answers h4')).toHaveText(lead);
        await expect(page.locator('#writing-own-answers h4')).toBeInViewport();
        await expect(list(page)).toHaveCount(3);
        await expect(list(page).nth(1)).toHaveText(/^Coil condition covered with thick frost$/);
        await expect(fields(page).nth(3)).toHaveValue('');
        // Read out, it stays while the Critic types it, and goes as they move on.
        await teammateHas(page, { 3: 'covered wi' });
        await expect(list(page)).toHaveCount(3);
        await teammateHas(page, { 3: 'covered with frost' });
        await expect(list(page)).toHaveCount(3);
        await teammateHas(page, { 2: '6', 3: 'covered with frost' });
        await expect(list(page)).toHaveCount(1);
        await expect(list(page)).toHaveText(/worn and torn$/);
        await expect(page.locator('.mv-dialog')).toHaveCount(0);   // told once
        // Sent by the Critic: nothing left to read out.
        await page.evaluate(() => {
            window.app._teamReportsFinal = new Set(['hvac-refrigeration-01:0']);
            window.app._applyWritingRoleGate();
        });
        await teammateHas(page, { 2: '6', 3: 'covered with frost' });
        await expect(page.locator('#writing-own-answers')).toHaveCount(0);
    });
}

test('an ordinary handover lists nothing: the teammate carries the answers on', async ({ page }) => {
    await recorder(page);
    await fields(page).nth(3).fill('covered with frost');
    await fields(page).nth(5).fill('worn');
    await page.waitForTimeout(1300);
    await seatPasses(page);
    await teammateHas(page, { 3: 'covered with thick frost', 5: 'worn' });
    await expect(fields(page).nth(3)).toHaveValue('covered with thick frost');
    await teammateHas(page, { 5: 'worn' });            // they empty one, to write it anew
    await expect(fields(page).nth(3)).toHaveValue('');
    await expect(page.locator('#writing-own-answers')).toHaveCount(0);
    await expect(page.locator('.mv-dialog')).toHaveCount(0);
});

test('a free text is shown whole until its last words are in the report', async ({ page }) => {
    await recorder(page, { free: true });
    await page.locator('#team-response').fill('The cooler is at 6 degrees.\nThe coil is covered with thick frost.');
    await page.waitForTimeout(1300);
    await seatPasses(page);
    await teammateHas(page, {}, 'The cooler is at 6 degrees.');
    await page.locator('.mv-dialog [data-act="ok"]').click();
    await expect(list(page)).toHaveText('The cooler is at 6 degrees.\nThe coil is covered with thick frost.', { useInnerText: true });
    await teammateHas(page, {}, 'The cooler is at 6 degrees. The coil is covered with thick frost. Clean it.');
    await expect(page.locator('#writing-own-answers')).toHaveCount(0);
});

test('a tap on the language keeps the report\'s page watching for the seat', async ({ page }) => {
    await recorder(page);
    const asked = await page.evaluate(() => {
        const calls = [];
        window.MARSVET_RecorderSeat.enter = (opts) => { calls.push(opts.listen); };
        window.app.showWritingTask();
        window.toggleLanguage('el');
        return calls;
    });
    await expect(page.locator('#submit-btn')).toHaveText(/Στείλε/);
    expect(asked).toEqual([true]);                     // it had left the seat to be watched by nobody
});

test('a report sent offline and refused is told of on the station page too', async ({ page }) => {
    await recorder(page);
    await fields(page).nth(3).fill('covered with thick frost');
    await page.waitForTimeout(1300);
    await page.evaluate(() => {
        const app = window.app;
        app._localSubmitFallback({
            version: 1, teamId: app.teamId, scenarioId: app.currentScenario.id, key: 'hvac-refrigeration-01:0', locationIndex: 0,
            response: 'x', userText: 'x', wordCount: 1, timeSpent: 1, pendingWrite: window.SessionLock.writePendingSubmission({}),
        });
        app.showScreen('ar-screen');
        window.__seat = { holder: 'critic', reason: 'seated' };
        window.__answer(null);
    });
    await expect(page.locator('#ar-screen .mv-dialog-title')).toHaveText('The Critic now writes the report');
});
