/**
 * A signed-in student of a paper class withdraws like every other student.
 *
 * The app sends them to their profile before Team Setup is drawn, and the
 * button that withdraws consent stood only on Team Setup. Their profile now
 * has it, and the app opens on the notice of a paper class with the same
 * buttons, the same question and the same request.
 */
import { test, expect } from '../fixtures.mjs';

const STUDENT = { uid: 'student-uid-1', email: 'student1@example.org', isAnonymous: false };
test.use({ fakeFirebase: { user: STUDENT } });

const TEAM = { id: 'T001', name: 'Team Atlas', code: 'MARS-7001', classId: 'C01', condition: 'PAPER_SYMMETRIC',
    isActive: true, isConfigured: true, maxSize: 3, roster: [STUDENT.email], members: [], ownerUid: 'teacher-1' };

test.beforeEach(async ({ page }) => {
    await page.addInitScript((team) => {
        if (localStorage.getItem('test-seeded')) return;
        localStorage.setItem('test-seeded', '1');
        localStorage.setItem('__fakefs', JSON.stringify({ teams: { [team.id]: team } }));
        localStorage.setItem('marsvet-condition', JSON.stringify({ condition: team.condition, teamId: team.id, teamName: team.name }));
        localStorage.setItem('marsvet-participant-id', 'S014');
        localStorage.setItem('marsvet_language', 'en');
    }, TEAM);
    await page.goto('/student-progress.html?tab=research&paper=1');
});

const requests = (page) => page.evaluate(() =>
    Object.values(JSON.parse(localStorage.getItem('__fakefs') || '{}').deletionRequests || {}));

test('from the profile to the request, with the words of Team Setup, and back in again', async ({ page }) => {
    await expect(page.locator('#paper-consent-status')).toHaveText('Data collection is active.');
    await page.locator('#paper-consent-link', { hasText: 'Withdraw Consent' }).click();
    await page.waitForURL(/\/index\.html\?consent=1$/);

    const notice = page.locator('#paper-condition-notice');
    await expect(notice.locator('#consent-status-text')).toHaveText('Data collection is active.');
    await expect(page.locator('#replay-tour-btn')).toBeHidden();
    await notice.locator('#revoke-consent-btn').click();
    await expect(page.locator('body')).toContainText('Do you also want to DELETE all previously collected data?');
    await page.getByRole('button', { name: 'Delete my data' }).click();
    await expect(page.locator('body')).toContainText('Your consent has been withdrawn.');
    const filed = await requests(page);
    expect(filed.map((r) => [r.pseudonym, r.authUid, r.status])).toEqual([['S014', STUDENT.uid, 'pending']]);
    await page.getByRole('button', { name: 'OK' }).click();

    // The page loads again and the class puts the student back on its notice.
    await expect(notice.locator('#consent-status-text')).toContainText('You are not taking part in the research.');
    await expect(notice.locator('#revoke-consent-btn')).toBeHidden();
    await notice.getByRole('link', { name: 'Open my profile' }).click();
    await expect(page.locator('#paper-consent-status')).toContainText('You are not taking part in the research.');

    // Giving consent opens the form, and the form does not stay under the notice.
    await page.locator('#paper-consent-link', { hasText: 'Give Consent' }).click();
    await notice.locator('#grant-consent-btn').click();
    await expect(notice).toHaveCount(0);
    await page.locator('label', { has: page.locator('#consent-data-collection') }).click();
    await page.locator('label', { has: page.locator('#consent-anonymized-publication') }).click();
    await page.locator('#consent-accept-btn').click();
    await expect(notice.locator('#consent-status-text')).toHaveText('Data collection is active.');
    await expect(notice.locator('#revoke-consent-btn')).toBeVisible();
    await expect(page.locator('#paper-consent')).toHaveCount(0);
});

test('without the question, the app still sends the student to their profile', async ({ page }) => {
    await page.goto('/index.html');
    await page.waitForURL(/\/student-progress\.html\?tab=research&paper=1$/);
    await expect(page.locator('#paper-consent')).toBeVisible();
});

test('the Greek page has the Greek words, and a device with nobody signed in has no button', async ({ page, browser }) => {
    await page.evaluate(() => localStorage.setItem('marsvet_language', 'el'));
    await page.reload();
    await expect(page.locator('#paper-consent-link')).toHaveText('Ανάκληση Συγκατάθεσης');
    await expect(page.locator('#paper-consent')).toContainText('κοινόχρηστο υπολογιστή');
    await page.addInitScript(() => { window.__FAKE_FIREBASE_USER = null; });
    await page.reload();
    await expect(page.locator('#research-wave-links')).toBeVisible();
    await expect(page.locator('#paper-consent')).toBeHidden();
});
