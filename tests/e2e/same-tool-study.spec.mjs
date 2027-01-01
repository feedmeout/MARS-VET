/**
 * The two study types in the browser.
 *
 * Research mode offers "AR vs paper" and "Same tool". In "Same tool" both
 * groups do the same AR lesson; one writes its reports with all the help and
 * the other with none (the owner's request of 1 January 2027; the rules are in
 * tests/unit/same-tool-study.test.mjs). Played here: the teacher picks the
 * study in the New class form and finds it in the class Settings, and a student
 * of each group opens the report of a week 2 and of a week 5 story.
 *
 * Fails against the unmodified tree: 5 of 6 (the form of week 2 is the same in
 * every condition).
 *
 * Run via:  cd tests && npx playwright test e2e/same-tool-study.spec.mjs
 */
import { test, expect } from '../fixtures.mjs';

const WITH = 'AR_ASYMMETRIC_SCAFFOLDED';
const WITHOUT = 'AR_ASYMMETRIC_UNSCAFFOLDED';

test.describe('the teacher', () => {
    test.use({ fakeFirebase: true });

    test('picks one of two studies in the New class form, and the class Settings say which', async ({ page, isMobile }) => {
        await page.addInitScript(() => localStorage.setItem('mvet-research-mode', '1'));
        await page.goto('/hub.html', { waitUntil: 'load' });
        await page.evaluate(() => { window.gotoTab('my-classes'); window.mcV2OpenCreateClassModal(); });
        const form = page.getByRole('form', { name: 'New class' });
        const paper = form.getByRole('group', { name: 'AR vs paper', exact: true });
        const same = form.getByRole('group', { name: 'Same tool', exact: true });
        await expect(paper.getByRole('radio')).toHaveCount(4);
        await expect(same.getByRole('radio')).toHaveCount(2);
        await expect(paper).toContainText('Compares two tools');
        await expect(same).toContainText('Only the writing help differs');
        // Nothing of the boxes is cut off or runs out of them, on a phone too.
        for (const box of [paper, same]) {
            const over = await box.evaluate((el) => [...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).length);
            expect(over).toBe(0);
        }

        await form.getByLabel('Class name').fill('Study class');
        await form.getByRole('radio', { name: /Tourism/ }).check();
        await same.getByRole('radio', { name: /AR without scaffolding/ }).check();
        await expect(paper.getByRole('radio', { checked: true })).toHaveCount(0);   // one condition for the class
        await form.getByRole('button', { name: 'Create class', exact: true }).click();
        await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText('Study class');
        expect(await page.evaluate(() => window.getConditionAssignments()['Study class'].condition)).toBe(WITHOUT);

        await page.evaluate(() => window.mcV2ShowTab('settings'));
        const settings = page.locator('#mc-sub-settings');
        const condition = settings.locator('#mc-settings-condition');
        await expect(condition).toHaveValue(WITHOUT);
        const groups = () => condition.evaluate((el) => [...el.querySelectorAll('optgroup')].map((g) => [g.label, [...g.children].map((o) => o.value)]));
        expect(await groups()).toEqual([
            ['AR vs paper', ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC']],
            ['Same tool', [WITH, WITHOUT]],
        ]);
        await expect(settings).toContainText('Same tool: Every class uses the same AR story');
        await expect(settings).not.toContainText('Compares two tools');

        // The other group of the same study.
        await condition.selectOption(WITH);
        const question = page.getByRole('dialog', { name: 'Change the class’s research condition?' });
        await expect(question).toContainText('The class will move to AR with scaffolding.');
        await question.getByRole('button', { name: 'Change the condition' }).click();
        await expect(page.locator('#mc-settings-condition-status')).toHaveText('Assigned to AR with scaffolding');
        expect(await page.evaluate(() => window.getConditionAssignments()['Study class'].condition)).toBe(WITH);
        if (isMobile) return;

        // The same in Greek.
        await page.locator('.mv-lang-opt[data-lang="el"]').first().click();
        await page.evaluate(() => window.mcV2ShowTab('settings'));
        await expect.poll(async () => (await groups()).map((g) => g[0])).toEqual(['AR ή χαρτί', 'Ίδιο εργαλείο']);
        await page.evaluate(() => window.mcV2OpenCreateClassModal());
        await expect(page.getByRole('group', { name: 'Ίδιο εργαλείο', exact: true }).getByRole('radio')).toHaveCount(2);
    });
});

test.describe('the student', () => {
    test.use({ fakeFirebase: { user: null } });

    /** The Recorder on the report of a story's first station, in a class of a condition. */
    async function report(page, condition, track, id) {
        await page.addInitScript((c) => {
            localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }));
            localStorage.setItem('mars-vet:tour-seen-v1', '1');
            localStorage.setItem('marsvet-condition', JSON.stringify({ condition: c, assignedAt: new Date().toISOString(), method: 'manual' }));
        }, condition);
        await page.goto('/index.html', { waitUntil: 'load' });
        await page.waitForFunction((t) => !!(window.app && window.ConditionSystem && window.SCENARIOS_DATA?.[t]?.scenarios?.length), track);
        await page.evaluate(([t, scenarioId]) => {
            const app = window.app;
            window.MARSVET_RecorderSeat = { enter() {}, leave() {}, state: () => ({ holder: 'recorder', reason: 'present' }) };
            app.currentSpecialization = t;
            app.currentScenario = app._normalizeScenarioShape(window.SCENARIOS_DATA[t].scenarios.find((s) => s.id === scenarioId));
            app.currentLocationIndex = 0;
            app.currentRole = 'recorder';
            app.teamId = 'team_e2e';
            app.teamCode = 'TEAM-E2E';
            app.studentId = 'S001';
            app._getEffectiveRoles = () => ['recorder'];
            app.showScreen('writing-screen');
            app.showWritingTask();
        }, [track, id]);
        await expect(page.locator('#writing-screen')).toHaveClass(/active/);
        return page.evaluate((formless) => {
            const task = window.app.currentScenario.locations[0].writingTask;
            return window.app.getText((formless && task.instructionWithoutForm) || task.instruction).trim();
        }, condition === WITHOUT);
    }

    for (const [track, id] of [['tourism', 'tourism-02'], ['hvac-refrigeration', 'hvac-refrigeration-01'], ['hvac-refrigeration', 'hvac-refrigeration-05']]) {
        test(`${id}: without scaffolding, the whole task and an empty box`, async ({ page }) => {
            const task = await report(page, WITHOUT, track, id);
            await expect(page.locator('#task-instruction')).toHaveText(task, { useInnerText: false });
            await expect(page.locator('#team-response')).toBeVisible();
            await expect(page.locator('#team-response')).toBeEditable();
            await expect(page.locator('#structured-response')).toBeHidden();
            await expect(page.locator('#scaffolding-section')).toBeHidden();
            await expect(page.locator('#writing-checklist')).toBeHidden();
            // The team writes and the text is its report.
            await page.locator('#team-response').fill('The guest in room 401 cannot use the air conditioning.');
            expect(await page.evaluate(() => window.app.collectWritingResponse())).toBe('The guest in room 401 cannot use the air conditioning.');
        });

        test(`${id}: with scaffolding, the form and "Help me write"`, async ({ page }) => {
            await report(page, WITH, track, id);
            const blanks = page.locator('#structured-response input.template-field');
            await expect(blanks.first()).toBeVisible();
            expect(await blanks.count()).toBeGreaterThan(9);
            await expect(page.locator('#team-response')).toBeHidden();
            await expect(page.locator('#scaffolding-section')).toBeVisible();
            await expect(page.locator('#writing-help-list')).toContainText('Hints');
            await blanks.nth(2).fill('+12 °C');
            expect(await page.evaluate(() => window.app.collectWritingResponse())).toContain('+12 °C');
        });
    }

    test('a class that is moved to the other group while a report is open keeps what it wrote', async ({ page }) => {
        await report(page, WITH, 'tourism', 'tourism-02');
        const blanks = page.locator('#structured-response input.template-field');
        await blanks.nth(1).fill('Room 401');
        await page.evaluate((c) => window.ConditionSystem.setCondition(c, { teamId: 'team_e2e' }), WITHOUT);
        await expect(page.locator('#scaffolding-section')).toBeHidden();
        await expect(blanks.nth(1)).toHaveValue('Room 401');
        // The next station opens as the new group's does.
        await page.evaluate(() => { window.app.currentLocationIndex = 1; window.app.showWritingTask(); });
        await expect(page.locator('#structured-response')).toBeHidden();
        await expect(page.locator('#team-response')).toBeVisible();
    });
});
