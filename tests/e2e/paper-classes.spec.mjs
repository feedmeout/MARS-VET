/**
 * The two paper pages on a teacher's device and on a paper student's phone:
 * which class the answers are filed under, and what a class is asked.
 *
 * The class is half of a paper student's code, so it is the class's own name
 * from the teacher's list and nobody's typing of it (js/paper-classes.js).
 */
import { test, expect, installFakeFirebase } from '../fixtures.mjs';

const TEACHER = 'fake-teacher-uid';
const CLASSES = [
    { name: 'Β2 Τουρισμός', specId: 'C01', ownerUid: TEACHER },
    { name: 'Γ1 Ψυκτικοί', specId: 'C02', ownerUid: TEACHER },
    { name: 'A1 App', specId: 'C03', ownerUid: TEACHER },
    { name: 'Not yet placed', specId: 'C04', ownerUid: TEACHER },
    { name: 'A colleague’s', specId: 'C01', ownerUid: 'another-teacher' },
];
const ARMS = {
    'Β2 Τουρισμός': { condition: 'PAPER_SYMMETRIC' },
    'Γ1 Ψυκτικοί': { condition: 'PAPER_ASYMMETRIC' },
    'A1 App': { condition: 'AR_ASYMMETRIC' },
    'A colleague’s': { condition: 'PAPER_ASYMMETRIC' },
};

/** What the device holds before its first page, and who is signed in. */
async function device(context, { local = {}, user = { uid: TEACHER, isAnonymous: false, email: 'teacher@test.local' }, cloud = {} } = {}) {
    await installFakeFirebase(context, { user });
    await context.addInitScript(({ local, cloud }) => {
        if (localStorage.getItem('test-device')) return;
        localStorage.setItem('test-device', '1');
        localStorage.setItem('marsvet_language', 'en');
        localStorage.setItem('__fakefs', JSON.stringify(cloud));
        for (const [key, value] of Object.entries(local)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    }, { local, cloud });
}
const teacherDevice = (classes = CLASSES, arms = ARMS) => ({
    'marsvet-classes-owner-uid': TEACHER, 'marsvet-classes': classes, 'marsvet-condition-assignments': arms,
});
const offered = (page) => page.locator('#class-name option').evaluateAll((all) => all.map((o) => o.value).filter(Boolean));
const cloud = (page, collection) => page.evaluate((c) => Object.values((JSON.parse(localStorage.getItem('__fakefs')) || {})[c] || {}), collection);
const codeOf = (page, cls, name) => page.evaluate(([c, n]) => window.PseudonymisedIds.resolveFreeTextStudentId(c, n), [cls, name]);

test('station survey: the teacher chooses one of their paper classes, and the choice survives a reload', async ({ page, context }) => {
    await device(context, { local: teacherDevice() });
    await page.goto('/paper-survey.html');
    expect(await offered(page), 'no class of the app, none without an arm, none of a colleague').toEqual(['Β2 Τουρισμός', 'Γ1 Ψυκτικοί']);
    await expect(page.locator('#class-name option').first()).toHaveText('Choose the class');
    await expect(page.getByLabel('Class', { exact: true })).toHaveValue('');
    await page.fill('#student-name', 'Maria');
    await page.click('#start-btn');
    await expect(page.locator('#status')).toContainText('Enter the class first');

    await page.selectOption('#class-name', 'Γ1 Ψυκτικοί');
    await page.selectOption('#station-select', '2');
    await expect(page.locator('#setup-echo')).toHaveText('Class Γ1 Ψυκτικοί · Week 1 · Station 2');
    await page.reload();
    await expect(page.locator('#class-name')).toHaveValue('Γ1 Ψυκτικοί');
    await expect(page.locator('#station-select')).toHaveValue('2');

    await page.fill('#student-name', 'Maria');
    await page.click('#start-btn');
    for (const [question, answer] of [['selfSharedInfo', 'true'], ['speakingAmount', '4'], ['teamDiscussed', 'false']]) await page.check(`input[name="${question}"][value="${answer}"]`);
    await page.click('.survey-submit-btn');
    await expect.poll(async () => (await cloud(page, 'paper_micro_surveys')).length).toBe(1);
    const [row] = await cloud(page, 'paper_micro_surveys');
    expect(row.stationId).toBe('paper_Γ1_Ψυκτικοί_W1_S2');
    expect(row.studentId).toBe(await codeOf(page, 'Γ1 Ψυκτικοί', 'Maria'));
});

test('station survey: one paper class is chosen already, and the list follows the hub in another tab', async ({ page, context }) => {
    await device(context, { local: teacherDevice(CLASSES.slice(1, 4)) });
    await page.goto('/paper-survey.html');
    await expect(page.locator('#class-name')).toHaveValue('Γ1 Ψυκτικοί');
    await expect(page.locator('#setup-echo')).toHaveText('Class Γ1 Ψυκτικοί · Week 1 · Station 1');

    const hub = await context.newPage();
    await hub.goto('/version.json');
    await hub.evaluate((arms) => localStorage.setItem('marsvet-condition-assignments', arms),
        JSON.stringify({ ...ARMS, 'Not yet placed': { condition: 'PAPER_ASYMMETRIC' } }));
    await expect.poll(() => offered(page)).toEqual(['Γ1 Ψυκτικοί', 'Not yet placed']);
    await expect(page.locator('#class-name'), 'the choice stays').toHaveValue('Γ1 Ψυκτικοί');
    // Log-out takes the mark away: no list, and no survey either.
    await hub.evaluate(() => localStorage.removeItem('marsvet-classes-owner-uid'));
    await expect(page.locator('input#class-name')).toBeVisible();
    await expect(page.locator('#owner-none')).toBeVisible();
});

test('station survey: with no paper class on the device the class is typed, but never one that uses the app', async ({ page, context }) => {
    await device(context, { local: teacherDevice([CLASSES[2]]) });
    await page.goto('/paper-survey.html');
    await page.fill('input#class-name', 'a1 APP');
    await page.fill('#student-name', 'Maria');
    await page.click('#start-btn');
    await expect(page.locator('#status')).toHaveText('Class a1 APP uses the app. The survey is for paper classes.');
    await expect(page.locator('#paper-micro-survey-modal')).toBeHidden();
    await page.fill('input#class-name', 'P 7');
    await page.click('#start-btn');
    await expect(page.locator('#paper-micro-survey-modal')).toBeVisible();
});

test('questionnaire on the teacher’s device: the class is chosen, and joins the station surveys', async ({ page, context }) => {
    await device(context, { local: teacherDevice() });
    await page.goto('/research-questionnaire.html?t=2');
    expect(await offered(page)).toEqual(['Β2 Τουρισμός', 'Γ1 Ψυκτικοί']);
    await expect(page.locator('#paper-bridge-hint')).toContainText('Type your name exactly the same way every time');
    await expect(page.locator('#paper-bridge-hint')).not.toContainText('Type your class and your name', { useInnerText: true });
    await page.selectOption('#class-name', 'Β2 Τουρισμός');
    await page.fill('#student-name', 'Maria');
    for (const option of await page.locator('fieldset.item input[value="3"]').all()) await option.check();
    await page.click('#submit-btn');
    await expect(page.locator('#done-msg-sent')).toBeVisible();
    const [row] = await cloud(page, 'questionnaires');
    expect(row.classId).toBe('Β2 Τουρισμός');
    expect(row.studentId).toBe(await codeOf(page, 'Β2 Τουρισμός', 'Maria'));
    await page.click('#done-next-btn');
    await expect(page.locator('#class-name'), 'the class stays for the next student').toHaveValue('Β2 Τουρισμός');
});

const STUDENT = { uid: 'student-uid', isAnonymous: false, email: 'student@test.local' };
const paperPhone = {
    'marsvet-student-id': 'S012', 'marsvet-participant-id': 'S012',
    'marsvet-condition': { condition: 'PAPER_ASYMMETRIC', teamId: 'team_1', teamName: 'Team 1' },
    marsvet_teams: { teams: [{ id: 'team_1', classId: 'C02', createdBy: TEACHER, members: [] }] },
};

test('a paper student on their own phone: the bridge code is made from the class their account holds', async ({ page, context }) => {
    await device(context, { local: paperPhone, user: STUDENT, cloud: { teacherClasses: { [TEACHER]: { classes: CLASSES.slice(0, 4) } } } });
    await page.goto('/research-questionnaire.html?t=2');
    const box = page.locator('#class-name');
    await expect(box).toHaveValue('Γ1 Ψυκτικοί');
    await expect(box).not.toBeEditable();
    await page.fill('#student-name', 'Maria');
    for (const option of await page.locator('fieldset.item input[value="3"]').all()) await option.check();
    await page.click('#submit-btn');
    await expect(page.locator('#done-msg-sent')).toBeVisible();
    const [row] = await cloud(page, 'questionnaires');
    expect(row.studentId).toBe('S012');
    expect(row.paperStudentId).toBe(await codeOf(page, 'Γ1 Ψυκτικοί', 'Maria'));
});

test('a paper student whose class cannot be read types it, as before', async ({ page, context }) => {
    await device(context, { local: paperPhone, user: STUDENT });
    await page.goto('/research-questionnaire.html?t=2');
    await page.fill('#class-name', 'Γ1');
    await expect(page.locator('#paper-bridge-hint')).toContainText('Type your class and your name exactly the same way', { useInnerText: true });
});
