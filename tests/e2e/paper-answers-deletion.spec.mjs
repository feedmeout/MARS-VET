/**
 * A teacher deletes the answers that a student of a paper class gave at the
 * shared computer. The student types the class and a name there, and signs in
 * to nothing, so nobody could ask for these answers to be deleted. The form in
 * the paper class's Grading tab makes the same code from the same words, says
 * how many answers stand under it and files the request. Runs in the
 * demonstration (demo.html, "Enter as a teacher"), so it needs no account.
 */
import { test, expect } from '../fixtures.mjs';

const ANSWERS = [
    // Greek capitals carry no accents, and spaces and marks in the class do not count.
    ['paper_micro_surveys', 'Β2 Τουρισμός', 'Μαρία', {}],
    ['paper_micro_surveys', 'β2-τουρισμος', 'ΜΑΡΙΑ', {}],
    ['questionnaires', 'Β2 Τουρισμός', 'μαρια ', {}],
    ['questionnaires', 'Β2 Τουρισμός', 'Μαρία', { _erasurePending: true }],
    ['paper_micro_surveys', 'Β2 Τουρισμός', 'Μαρίνα', {}],
    ['paper_micro_surveys', 'Β3', 'Μαρία', {}],
    ['paper_micro_surveys', 'Β2 Τουρισμός', 'Μαρία', { teacherUid: 'another-teacher' }],
];

test.beforeEach(async ({ page, context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.tab-nav .tab-btn', { hasText: 'My Classes' }).click();
    await expect(page.locator('.mc-class-btn')).toHaveCount(2);
    await page.evaluate(async (answers) => {
        const pins = getConditionAssignments();
        pins[getClasses()[0].name] = { condition: 'PAPER_ASYMMETRIC' };
        localStorage.setItem('marsvet-condition-assignments', JSON.stringify(pins));
        const uid = firebase.auth().currentUser.uid;
        // The code as the survey page makes it, on a computer of its own.
        const kiosk = (cls, name) => 'P_' + PseudonymisedIds.opaqueLocalKey(PseudonymisedIds.freeTextIdentityKey(cls, name)).slice(2);
        for (const [collection, cls, name, over] of answers) {
            await db.collection(collection).add({ studentId: kiosk(cls, name), teacherUid: uid, ...over });
        }
    }, ANSWERS);
    await page.locator('.mc-class-btn').first().click();
    await page.locator('.mc-class-tab', { hasText: 'Grading' }).click();
    await expect(page.locator('#ppd')).toBeVisible();
});

const requests = (page) => page.evaluate(async () =>
    (await db.collection('deletionRequests').get()).docs.map((d) => d.data()));
const ask = async (page, typed, name) => {
    await page.fill('#ppd-typed', typed);
    await page.fill('#ppd-name', name);
    await page.click('#ppd-find');
};
const question = (page) => page.getByRole('alertdialog').or(page.getByRole('dialog'));

test('the form finds the answers of a name, says how many, and asks for them to be deleted', async ({ page }) => {
    const before = (await requests(page)).length;
    // Only the paper class is on the list, and its name is filled in.
    await expect(page.locator('#ppd-class option')).toHaveCount(1);
    await expect(page.locator('#ppd-typed')).toHaveValue(await page.locator('#ppd-class').inputValue());

    await page.click('#ppd-find');
    await expect(page.locator('#ppd-status')).toHaveText('Write the class and the student’s name or number.');
    await ask(page, 'Β2 Τουρισμός', 'Μάριος');
    await expect(page.locator('#ppd-status')).toContainText('Nothing was found under the name in the class you wrote.');
    await expect(question(page)).toHaveCount(0);

    await ask(page, 'Β2 Τουρισμός', 'Μαρία');
    await expect(question(page)).toContainText('found for “Μαρία” in class “Β2 Τουρισμός”: 3.');
    await expect(question(page)).toContainText('everybody who wrote exactly the same name in the same class');
    await question(page).getByRole('button', { name: 'Cancel' }).click();
    expect((await requests(page)).length, 'nothing is asked without a yes').toBe(before);

    await page.click('#ppd-find');
    await question(page).getByRole('button', { name: 'Delete the answers' }).click();
    await expect(page.locator('#ppd-status')).toContainText('The request was sent.');
    await expect(page.locator('#ppd-name')).toHaveValue('');
    const filed = (await requests(page)).slice(before);
    expect(filed.length).toBe(1);
    const { requestedAt, requestedAtIso, ...rest } = filed[0];
    expect(requestedAt && Date.parse(requestedAtIso)).toBeTruthy();
    expect(rest).toEqual({
        pseudonym: expect.stringMatching(/^P_[0-9a-f]{8}$/), authUid: null, status: 'pending', source: 'hub-paper-answers',
        teacherUid: await page.evaluate(() => firebase.auth().currentUser.uid),
    });
    // The typed name is on no record and in no storage of the browser.
    // (__fakefs is the demonstration's own database, which holds the code.)
    const kept = await page.evaluate(() => [localStorage, sessionStorage].flatMap((store) =>
        Object.entries({ ...store })).map(([key, value]) => ({ key, value })));
    expect(JSON.stringify([kept, filed])).not.toMatch(/Μαρία/);
    expect(JSON.stringify(kept.filter((k) => k.key !== '__fakefs'))).not.toContain(rest.pseudonym);
});

test('no request is claimed when the server did not take it', async ({ page }) => {
    await page.evaluate(() => {
        const batch = db.batch.bind(db);
        db.batch = () => Object.assign(batch(), { commit: () => Promise.reject(Object.assign(new Error('no'), { code: 'unavailable' })) });
    });
    await ask(page, 'Β2 Τουρισμός', 'Μαρία');
    await question(page).getByRole('button', { name: 'Delete the answers' }).click();
    await expect(page.locator('#ppd-status')).toHaveText('The request was not confirmed. Check your connection and try again.');
    await expect(page.locator('#ppd-name')).toHaveValue('Μαρία');
    await expect(page.locator('#ppd-find')).toBeEnabled();
});
