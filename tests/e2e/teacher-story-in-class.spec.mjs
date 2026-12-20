/**
 * A teacher's own two-station story, played by a student of the class from the
 * first station to Scenario Complete: the team's count moves, the way back from
 * the AR view finds the story, the station without a report offers none, and the
 * report is received without a percentage, since the story has no answer key.
 * A ready-made story the teacher edited keeps the teacher's words on the way back too.
 * Runs in the demonstration on documents of the shapes the hub writes
 * (tests/e2e/new-subject-path.spec.mjs writes them through the hub). The rules
 * are run in tests/unit/teacher-story-in-class.test.mjs.
 */
import { test, expect } from '../fixtures.mjs';

const SUBJECT = 'subj-laboratory-assistant', STORY = 'custom-unattended-burner', TEACHER = 'fake-teacher-uid';

test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** The teacher's subject, story, scene and class in the demo's store, and the student in the teacher's lesson. */
async function seed(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible();
    await page.evaluate(({ SUBJECT, STORY, TEACHER }) => {
        const pair = (en, el = '') => ({ en, el });
        const store = JSON.parse(localStorage.getItem('__fakefs'));
        store.subjects = { ...store.subjects, [SUBJECT]: { id: SUBJECT, name: pair('Laboratory Assistant', 'Βοηθός Εργαστηρίου'), shortCode: 'LA', trackColor: '#1F7A4D', createdBy: TEACHER, active: true, builtin: false } };
        const roles = { navigator: pair('The gas tap is on the bench.'), narrator: pair('The next class comes in ten minutes.'), recorder: pair('The last entry is from 08:40.'), critic: pair('Nobody leaves a lit burner.') };
        const station = (n, name, happens, more) => ({ id: `loc_${n}`, order: n, name: pair(name), characterId: 'eleni', content: { introduction: pair('You arrive.'), scenario: pair(happens), vocabulary: [], roleExclusiveInfo: roles, ...more }, arObjects: [], writingTask: null });
        const sceneId = `cs__${TEACHER}__${STORY}__loc_1`;
        const first = station(1, 'Chemistry bench', 'The gas burner is lit and nobody is at the bench.', { hotspots: [{ id: `${sceneId}__h1`, x: 31, y: 40, label: pair('Lit burner', 'Αναμμένος λύχνος'), observation: pair('The flame is on.', 'Η φλόγα είναι αναμμένη.') }] });
        first.customSceneId = sceneId;
        const last = station(2, 'Science lab', 'Agree on a rule.');
        last.writingTask = { type: 'incident_report', instruction: pair('Write a short incident report.'), scaffolding: { high: { template: 'INCIDENT REPORT\n\nPlace: ___\nWe found that ___.', hints: ['Use the past tense'] }, low: { hints: [] } } };
        store.customScenarios = { ...store.customScenarios, [`${TEACHER}__${STORY}`]: { id: STORY, specialization: SUBJECT, week: 1, ownerUid: TEACHER, name: pair('The unattended burner'), description: pair('A lit burner'), characters: [{ id: 'eleni', name: 'Eleni Markou', role: 'Supervisor', description: '' }], decisionPoints: [], locations: [first, last] } };
        store.customScenes = { ...store.customScenes, [sceneId]: { id: sceneId, ownerUid: TEACHER, createdBy: TEACHER, scenarioId: STORY, locationId: 'loc_1', image: 'assets/scene-library/marsvet-stem/chemistry-bench.svg', imageW: 1200, imageH: 800, hotspots: [{ n: 1, x: 31, y: 40, label: pair('Lit burner', 'Αναμμένος λύχνος'), observation: pair('The flame is on.', 'Η φλόγα είναι αναμμένη.') }] } };
        for (const doc of Object.values(store.teacherClasses)) for (const c of doc.classes || []) if (c.specId === 'C00' || c.id === 'C00') c.track = SUBJECT;
        localStorage.setItem('__fakefs', JSON.stringify(store));
        localStorage.setItem('marsvet-active-class-session', JSON.stringify({ teacherUid: TEACHER, classCode: 'MARS-1234', className: 'Demo · HVAC & Refrigeration' }));
    }, { SUBJECT, STORY, TEACHER });
}

test('a student plays it from the first station to the end', async ({ page }) => {
    test.setTimeout(120_000);
    await seed(page);
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await expect(page.locator('#role-select')).toBeVisible();
    await page.selectOption('#role-select', 'recorder');
    await expect(page.locator('#start-btn')).toBeEnabled();
    await page.click('#start-btn');
    await page.locator('#scenario-list .scenario-card', { hasText: 'The unattended burner' }).click();
    await expect(page.locator('#location-name')).toHaveText('Chemistry bench');

    // No report here, so no button for one; the way on is open.
    await expect(page.locator('#writing-task-btn')).toBeHidden();
    await expect(page.locator('#next-location-btn')).toBeEnabled();

    // The student's own piece counts at once.
    const team = page.locator('#rashomon-timeline-panel');
    await expect(team).toContainText('0 of 4 told');
    await page.locator('.bv3-share').filter({ visible: true }).first().click();
    await expect(team).toContainText('1 of 4 told');

    // Into the AR view and back: the same station, the count kept.
    await page.click('#scene-doorway .bv3-door');
    await page.waitForURL(/\/scene-viewer\.html/);
    await expect(page.locator('.scene-hotspot[data-hotspot-id]:visible')).toHaveCount(1);
    await page.click('#back-btn');
    await page.waitForURL(/\/index\.html\?/);
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await expect(page.locator('#location-name')).toHaveText('Chemistry bench');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(team).toContainText(/[1-4] of 4 told|All four told/);

    // The last station has the report.
    await page.click('#next-location-btn');
    await expect(page.locator('#location-name')).toHaveText('Science lab');
    await page.click('#writing-task-btn');
    const blanks = page.locator('#structured-response input.template-field');
    await expect(blanks).toHaveCount(2);
    // The teacher's hints wait behind "Help me write".
    const hint = page.locator('#writing-screen').getByText('Use the past tense');
    await expect(hint).toBeHidden();
    await page.locator('#writing-screen').getByText('Help me write').click();
    await expect(hint).toBeVisible();
    await blanks.nth(0).fill('Chemistry bench');
    await blanks.nth(1).fill('the burner was lit');
    await page.click('#submit-btn');
    await page.getByRole('button', { name: /^(Submit response|Send anyway)$/ }).click();
    const feedback = page.locator('#feedback-section');
    await expect(feedback).toContainText('Your teacher will assess how well your writing meets the task.');
    await expect(feedback).not.toContainText('%');
    await feedback.getByRole('button', { name: /Continue/ }).click();

    const done = page.locator('#completion-screen');
    await expect(done).toHaveClass(/active/);
    await expect(page.locator('#completion-message')).toHaveText('You completed "The unattended burner".');
    await expect(done).toContainText('Station 2: Science lab');
    await expect(done).not.toContainText('Not completed');
});

test('a reload in the AR view’s way back still finds the story, and one that is gone says so', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same code at any width');
    await seed(page);
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.selectOption('#role-select', 'navigator');
    await expect(page.locator('#start-btn')).toBeEnabled();
    await page.click('#start-btn');
    await expect(page.locator('#scenario-list .scenario-card', { hasText: 'The unattended burner' })).toBeVisible();
    const back = (id) => page.goto(`/index.html?resume=ar&scenario=${id}&location=1&lang=en&role=navigator`);
    await back(STORY);
    await expect(page.locator('#location-name')).toHaveText('Science lab');
    await page.reload();
    await expect(page.locator('#location-name')).toHaveText('Science lab');
    await back('custom-gone');
    await expect(page.getByRole('dialog')).toContainText('Scenario not found');
});

test('a ready-made story the teacher edited is the edited one after the AR view too', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same code at any width');
    await seed(page);
    const id = await page.evaluate((TEACHER) => {
        const store = JSON.parse(localStorage.getItem('__fakefs'));
        const ready = SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.week === 1);
        const copy = JSON.parse(JSON.stringify(ready));
        copy.ownerUid = TEACHER;
        copy.locations[0].name = { en: 'Our own cold room', el: 'Ο δικός μας ψυκτικός θάλαμος' };
        store.customScenarios[`${TEACHER}__${ready.id}`] = copy;
        for (const doc of Object.values(store.teacherClasses)) for (const c of doc.classes || []) c.track = 'hvac-refrigeration';
        localStorage.setItem('__fakefs', JSON.stringify(store));
        return ready.id;
    }, TEACHER);
    await page.goto('/demo.html');
    await page.locator('a.student').click();
    await page.selectOption('#role-select', 'recorder');
    await expect(page.locator('#start-btn')).toBeEnabled();
    await page.click('#start-btn');
    await expect(page.locator('#scenario-list .scenario-card').first()).toBeVisible();
    await page.evaluate((story) => window.app.loadScenarioById(story, 0), id);
    const station = page.locator('#location-name');
    await expect(station).toHaveText('Our own cold room');
    await page.goto(`/index.html?resume=ar&scenario=${id}&location=0&lang=en&role=recorder`);
    await expect(station).toHaveText('Our own cold room');
    await page.reload();
    await expect(station).toHaveText('Our own cold room');
});
