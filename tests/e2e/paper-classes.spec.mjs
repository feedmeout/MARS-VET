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

test('station survey: a class where everybody holds the same pages is asked two questions, and the page says so', async ({ page, context }) => {
    await device(context, { local: teacherDevice() });
    await page.goto('/paper-survey.html');
    const words = async (n, lang) => {
        await expect(page.locator('#start-btn')).toHaveText(lang === 'el' ? `Απάντησε στις ${n} ερωτήσεις` : `Answer the ${n} questions`);
        await expect(page.locator('.note', { hasText: lang === 'el' ? 'Μετά από κάθε σταθμό' : 'After each station' })).toContainText(lang === 'el' ? `στις ${n} ερωτήσεις` : `the ${n} questions`);
    };
    await words(3, 'en');
    await page.selectOption('#class-name', 'Β2 Τουρισμός');
    await words(2, 'en');
    await page.click('.mv-lang-opt[data-lang="el"]');
    await words(2, 'el');
    await expect(page.locator('#setup-echo')).toHaveText('Τάξη Β2 Τουρισμός · Εβδομάδα 1 · Σταθμός 1');
    await page.reload();
    await words(2, 'el');

    const dialog = page.getByRole('dialog');
    const survey = async (name, answers) => {
        await page.fill('#student-name', name);
        await page.click('#start-btn');
        await expect(dialog).toContainText(`Απάντησε σε αυτές τις ${answers.length} γρήγορες ερωτήσεις`);
        await expect(dialog.getByRole('group')).toHaveCount(answers.length);
        for (const [question, answer] of answers) await page.check(`input[name="${question}"][value="${answer}"]`);
        await page.click('.survey-submit-btn');
        await expect(dialog).toBeHidden();
    };
    const two = [['speakingAmount', '2'], ['teamDiscussed', 'true']];
    await survey('Maria', two);
    await page.selectOption('#class-name', 'Γ1 Ψυκτικοί');
    await words(3, 'el');
    await survey('Nikos', [['selfSharedInfo', 'false'], ...two]);

    const rows = await cloud(page, 'paper_micro_surveys');
    expect(rows.map((r) => r.stationId)).toEqual(['paper_Β2_Τουρισμός_W1_S1', 'paper_Γ1_Ψυκτικοί_W1_S1']);
    expect('selfSharedInfo' in rows[0], 'not asked, so not there').toBe(false);
    expect(rows[1].selfSharedInfo).toBe(false);
    expect(rows.map((r) => [r.speakingAmount, r.teamDiscussed])).toEqual([[2, true], [2, true]]);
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

// ── A student used the app on the teacher's computer before, and their code is still there ──

/** That computer: S012's code, and more of theirs in `left`. */
const leftCode = (left = {}) => ({
    ...teacherDevice(), 'marsvet-participant-id': 'S012', 'marsvet-owner-uid': STUDENT.uid, ...left,
});
const form = (page) => page.locator('#form-host');
const answer = (page, value, count = 1) => page.evaluate(([v, n]) => {
    const all = [...document.querySelectorAll('#form-host fieldset')].slice(0, n || undefined);
    all.forEach((f) => { f.querySelector(`input[value="${v}"]`).click(); });
}, [String(value), count]);
const ticked = (page) => page.locator('#form-host input:checked').evaluateAll((all) => all.map((i) => i.name + '=' + i.value));
/** Class and name as a student gives them: the field is left before anything else is touched. */
async function says(page, cls, name) {
    if (cls) await page.selectOption('#class-name', cls);
    await page.fill('#student-name', name);
    await page.locator('#student-name').blur();
}
const draft = (owner, wave, a) => ({ wave, owner, a });
async function leaveDraft(context, value) {
    await context.addInitScript((d) => {
        if (sessionStorage.getItem('test-draft')) return;
        sessionStorage.setItem('test-draft', '1');
        sessionStorage.setItem('marsvet_questionnaire_draft', JSON.stringify(d));
    }, value);
}
const waiting = (studentId, wave) => ({ id: `q_${wave}_none_${studentId}`, timepoint: wave, studentId, sflcas_1: 2, timestamp: '2027-03-01T08:00:00.000Z' });
const DECLINED = { marsvet_guest_mode: 'true', marsvet_research_consent: { dataCollection: false, declined: true } };

test('a code left on the teacher’s computer: each student says who they are, and nobody answers as the one before', async ({ page, context }) => {
    await device(context, { local: leftCode({ marsvet_questionnaire_done: { T2: '2027-03-01T08:00:00.000Z' }, marsvet_questionnaire_queue: [waiting('S012', 'T1')] }) });
    await leaveDraft(context, draft('id:S012', 'T2', { sflcas_1: '5' }));
    await page.goto('/research-questionnaire.html?t=2');
    await expect(page.locator('#auto-identity')).toBeHidden();
    await expect(page.locator('#class-name')).toBeVisible();
    await expect(form(page)).not.toContainText('already submitted');
    expect(await ticked(page), 'the draft of S012 is not on the page').toEqual([]);
    await expect(page.locator('#draft-resume')).toBeHidden();
    await expect.poll(async () => (await cloud(page, 'questionnaires')).map((r) => r.studentId), 'what S012 had waiting is sent as theirs').toEqual(['S012']);

    for (const [name, value] of [['Maria', 2], ['Nikos', 3]]) {
        await says(page, 'Γ1 Ψυκτικοί', name);
        await answer(page, value, 0);
        await page.click('#submit-btn');
        await page.click('#done-next-btn');
    }
    const rows = (await cloud(page, 'questionnaires')).slice(1);
    expect(rows.map((r) => [r.studentId, r.sflcas_1, r.teacherUid])).toEqual([
        [await codeOf(page, 'Γ1 Ψυκτικοί', 'Maria'), 2, TEACHER], [await codeOf(page, 'Γ1 Ψυκτικοί', 'Nikos'), 3, TEACHER]]);
    const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem('marsvet_questionnaire_draft')).kept);
    expect(kept, 'and S012 finds their own draft again').toEqual({ 'id:S012': { wave: 'T2', a: { sflcas_1: '5' } } });
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('marsvet_questionnaire_done'))))).toEqual(['T2', 'T1']);
});

test('the student whose code it is, signed in there themselves, is recognised as on their own phone', async ({ page, context }) => {
    await device(context, { local: leftCode({ marsvet_questionnaire_done: { T1: '2027-03-01T08:00:00.000Z' } }), user: STUDENT });
    await leaveDraft(context, draft('id:S012', 'T2', { sflcas_1: '5' }));
    await page.goto('/research-questionnaire.html?t=2');
    await expect(page.locator('#auto-identity-code')).toHaveText('S012');
    await expect(page.locator('#manual-identity')).toBeHidden();
    await expect.poll(() => ticked(page)).toEqual(['sflcas_1=5']);
    await page.goto('/research-questionnaire.html?t=1');
    await expect(form(page)).toContainText('already submitted');
});

test('a student who signed in again reads that a wave was sent before they start it, whoever’s lesson it was sent from', async ({ page, context }) => {
    const answered = (owner, wave) => ({ [`q_${wave}_${owner}_S012`]: { id: `q_${wave}_${owner}_S012`, timepoint: wave, studentId: 'S012', sflcas_1: 4 } });
    const sent = { ...answered(TEACHER, 'T1'), ...answered('none', 'T2'), ...{ q_T3_none_S013: { id: 'q_T3_none_S013', timepoint: 'T3', studentId: 'S013' } } };
    await device(context, { local: paperPhone, user: STUDENT, cloud: { questionnaires: sent } });
    for (const wave of [1, 2]) {
        await page.goto('/research-questionnaire.html?t=' + wave);
        await expect(form(page)).toContainText(`already submitted the questionnaire (T${wave})`);
        await expect(page.locator('#submit-btn')).toBeHidden();
    }
    await page.goto('/research-questionnaire.html?t=3');
    await page.waitForTimeout(300);
    await expect(form(page), 'a classmate’s answers are not theirs').toContainText('Part 1');
    await answer(page, 4);
    expect(await cloud(page, 'questionnaires'), 'asking changes nothing').toEqual(Object.values(sent));

    // The tick is back on the wave links, and claims no date that is not known.
    await page.goto('/student-progress.html');
    const badges = page.locator('#research-wave-links .qwave-badge');
    await expect(badges.nth(0)).toHaveText(/^✓ (Completed|Ολοκληρώθηκε)$/, { useInnerText: false });
    await expect(badges.nth(2)).toHaveText('');
});

test('a teacher signs in to the hub while the page is open under a student’s code: it asks who answers', async ({ page, context }) => {
    const { 'marsvet-classes-owner-uid': mark, ...phone } = leftCode();
    await device(context, { local: phone });
    await page.goto('/research-questionnaire.html?t=2');
    await expect(page.locator('#auto-identity-code')).toHaveText('S012');
    await answer(page, 4);
    const hub = await context.newPage();
    await hub.goto('/paper-survey.html');
    await hub.evaluate((uid) => localStorage.setItem('marsvet-classes-owner-uid', uid), mark);
    await expect(page.locator('#auto-identity')).toBeHidden();
    await expect(page.locator('#class-name')).toBeVisible();
    expect(await ticked(page)).toEqual([]);
    await expect(page.locator('#draft-resume')).toBeHidden();
    expect(await page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('marsvet_questionnaire_draft')).kept))).toEqual(['id:S012']);
});

test('answers begun at the kiosk stay with the name they were given under', async ({ page, context }) => {
    await device(context, { local: teacherDevice() });
    await page.goto('/research-questionnaire.html?t=2');
    await says(page, 'Γ1 Ψυκτικοί', 'Μαρία');
    await answer(page, 4, 3);
    const hers = await ticked(page);
    expect(hers).toHaveLength(3);

    // A reload shows nothing of it to whoever comes, and gives it back to Maria.
    await page.reload();
    await expect(page.locator('#draft-resume')).toBeHidden();
    expect(await ticked(page)).toEqual([]);
    await says(page, 'Γ1 Ψυκτικοί', 'μαρια');
    expect(await ticked(page)).toEqual(hers);

    // She is called away, and the next student only changes the name.
    await says(page, null, 'Nikos');
    expect(await ticked(page)).toEqual([]);
    await expect(page.locator('#draft-resume')).toContainText('Are they yours?');
    await page.click('#draft-resume-no');
    await answer(page, 1, 2);
    await says(page, null, 'Μαρία');
    expect(await ticked(page)).toEqual(hers);

    // A slip in the name put right: the answers are the same student's.
    await says(page, null, 'Μαρία Π');
    await page.click('#draft-resume-yes');
    expect(await ticked(page)).toEqual(hers);
    await says(page, null, 'Nikos');
    expect(await ticked(page)).toEqual(['sflcas_1=1', 'sflcas_2=1']);
    await says(page, null, 'Μαρία Π');
    expect(await ticked(page)).toEqual(hers);
});

test('answers begun before a name was typed are still offered after a reload, the name typed first or not', async ({ page, context }) => {
    await device(context, { local: teacherDevice([CLASSES[1]]) });
    await page.goto('/research-questionnaire.html?t=2');
    await expect(page.locator('#class-name')).toHaveValue('Γ1 Ψυκτικοί');
    await answer(page, 4, 3);
    await page.reload();
    expect(await ticked(page), 'a class that is chosen for everybody names nobody').toEqual([]);
    await expect(page.locator('#draft-resume')).toBeVisible();
    await says(page, null, 'Maria');
    await page.click('#draft-resume-yes');
    expect(await ticked(page)).toHaveLength(3);
});

test('a refusal left with the code closes the questionnaire to the student who gave it, and to nobody else', async ({ page, context }) => {
    const teams = { teams: [{ id: 'T001', classId: 'C02', createdBy: TEACHER, members: [{ id: 'S012', name: 'Άννα Δ' }, { id: 'S013', name: 'Maria' }] }] };
    await device(context, { local: leftCode({ ...DECLINED, marsvet_teams: teams, marsvet_questionnaire_queue: [waiting('S012', 'T1'), waiting('S007', 'T1')] }) });
    await page.goto('/research-questionnaire.html?t=2');
    const ask = page.locator('#refusal-ask'), said = page.locator('#refusal-said'), submit = page.locator('#submit-btn');
    await expect(ask).toContainText('did you choose “Continue without the research”');
    await expect(form(page)).toBeHidden();
    await expect(submit).toBeHidden();
    await expect.poll(async () => (await cloud(page, 'questionnaires')).map((r) => r.studentId), 'another student’s waiting answers go, theirs stay').toEqual(['S007']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('marsvet_questionnaire_queue')).map((d) => d.studentId))).toEqual(['S012']);

    await page.click('#refusal-yes');
    await expect(said).toContainText('You are not taking part in the research');
    await expect(form(page)).toBeHidden();
    await page.click('.mv-lang-opt[data-lang="el"]');
    await expect(said).toContainText('Δεν συμμετέχεις στην έρευνα');
    await expect(form(page)).toBeHidden();
    await page.click('.mv-lang-opt[data-lang="en"]');
    await said.getByRole('button').click();

    // The next student did not refuse.
    await expect(ask).toBeVisible();
    await page.click('#refusal-no');
    await expect(form(page)).toBeVisible();
    await says(page, 'Γ1 Ψυκτικοί', 'Maria');
    await expect(form(page)).toBeVisible();
    await answer(page, 2, 0);
    await page.click('#submit-btn');
    await page.click('#done-next-btn');

    // The student who refused, who the hub's team knows, answers No by mistake.
    await page.click('#refusal-no');
    await says(page, 'Γ1 Ψυκτικοί', 'Αννα δ');
    await expect(said).toBeVisible();
    await expect(submit).toBeHidden();
    // Another student of that name, in another class.
    await page.selectOption('#class-name', 'Β2 Τουρισμός');
    await expect(ask).toBeVisible();
    expect((await cloud(page, 'questionnaires')).map((r) => r.studentId)).toEqual(['S007', await codeOf(page, 'Γ1 Ψυκτικοί', 'Maria')]);

    // The station survey keeps to the same.
    await page.goto('/paper-survey.html');
    await page.selectOption('#class-name', 'Γ1 Ψυκτικοί');
    await page.fill('#student-name', 'Άννα Δ');
    await page.click('#start-btn');
    await expect(page.locator('#status')).toContainText('A withdrawal from the study is recorded on the device');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.fill('#student-name', 'Maria');
    await page.click('#start-btn');
    await expect(page.getByRole('dialog')).toBeVisible();
});
