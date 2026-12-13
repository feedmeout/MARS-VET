/**
 * The teacher side in Greek has no English left on it.
 *
 * The teacher hub is in Greek too. A half-translated hub would show
 * a blend of the two languages, and this spec is what keeps the blend out: it opens the open demo as a teacher with a Greek browser (a first
 * visit follows the browser's language), walks the hub's main tabs, each
 * class's tabs, the Content Library's sections, the live dashboard and the
 * analytics dashboard, and fails on any visible English: text, options,
 * placeholders, tooltips, aria-labels and the tab title.
 *
 * Not English, on purpose (tests/e2e/fixtures/english-left.mjs): English
 * content marked lang="en" (a team's report, an answer key), codes and names
 * marked translate="no", the demo's own data as it was typed (class, team and
 * student names, read from the demo's store), and a short list of names that
 * stay in Latin letters in Greek (MARS-VET, CEFR, QR, AR, HVAC, …).
 *
 * The English side is unchanged and stays the default of an English browser:
 * every other spec runs at Chromium's default locale (en-US), and the PX rig
 * pins en-US (tests/e2e/px-tasks.spec.mjs).
 */
import { test, expect, installFakeFirebase } from '../fixtures.mjs';
import { englishLeft, demoDataPhrases } from './fixtures/english-left.mjs';

test.use({ locale: 'el-GR' });

test.beforeEach(async ({ context }) => {
    // The demonstration needs no third-party script (the stand-in replaces
    // the Firebase SDK, the hub has its own copy of the icon set).
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

const settle = (page, ms = 700) => page.waitForTimeout(ms);

/** Fail with the list, so a failure says what to translate and where. */
async function expectNoEnglish(target, where, phrases) {
    const left = await englishLeft(target, phrases);
    const report = left.map((x) => `  [${x.kind}] "${x.text}" {${x.words.join(', ')}} @ ${x.where}`).join('\n');
    expect(left, `${where}: English on a Greek page\n${report}`).toEqual([]);
    // Greek times are on a 24-hour clock: no «π.μ.» / «μ.μ.» (a time the
    // browser formatted by itself, outside the layer).
    const twelve = await target.evaluate(() => (document.body.innerText.match(/\d{1,2}:\d{2}(:\d{2})?\s*[πμ]\.μ\./g) || []));
    expect(twelve, `${where}: a 12-hour time on a Greek page`).toEqual([]);
}

async function enterAsTeacher(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible();
    await settle(page, 1500);
}

async function showTab(page, id) {
    await page.locator(`.tab-nav .tab-btn[onclick*="'${id}'"]`).click();
    await settle(page);
}

test('the teacher hub, both dashboards and the switch, in Greek with no English left', async ({ page, isMobile }) => {
    test.skip(isMobile, 'one walk is enough; the phone is played by the user-test driver');
    test.setTimeout(240000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await enterAsTeacher(page);
    // A first visit follows the Greek browser, and the switch says so.
    await expect(page.locator('html')).toHaveAttribute('lang', 'el');
    await expect(page.locator('.main-header .mv-lang-opt[data-lang="el"]')).toHaveAttribute('aria-pressed', 'true');
    const phrases = await demoDataPhrases(page);

    await expectNoEnglish(page, 'My Classes', phrases);

    // Each class, each of its tabs.
    const classes = page.locator('.mc-class-btn');
    const count = await classes.count();
    for (let c = 0; c < count; c++) {
        await classes.nth(c).click();
        await settle(page, 1000);
        const tabs = page.locator('#mc-class-tabs [role="tab"]');
        const n = await tabs.count();
        expect(n).toBeGreaterThan(0);
        for (let i = 0; i < n; i++) {
            await tabs.nth(i).click();
            await settle(page, 900);
            await expectNoEnglish(page, `class ${c + 1}, tab ${i + 1}`, phrases);
        }
    }

    // The dialogs of a lesson: starting one (it would end the other class's
    // lesson), and grading a team's report.
    await page.locator('.mc-class-btn', { hasText: 'HVAC' }).click();
    await page.locator(`#mc-class-tabs [role="tab"][onclick*="'session'"]`).click();
    await page.locator('#mc-start-session-btn').click();
    const startDialog = page.getByRole('dialog');
    await expect(startDialog).toBeVisible();
    await expectNoEnglish(page, 'Start lesson: the question', phrases);
    await startDialog.locator('[data-act="cancel"]').click();
    await settle(page);
    await expectNoEnglish(page, 'Start lesson: cancelled', phrases);
    await page.locator(`#mc-class-tabs [role="tab"][onclick*="'grading'"]`).click();
    await settle(page, 900);
    await page.locator('#mc-sub-grading button[onclick^="gradeTeamReport"]').first().click();
    const gradeDialog = page.getByRole('dialog');
    await expect(gradeDialog).toBeVisible();
    await expectNoEnglish(page, 'Grading: the grade question', phrases);
    await gradeDialog.locator('[data-act="cancel"]').click();
    await settle(page);

    await showTab(page, 'students');
    await expectNoEnglish(page, 'Students', phrases);

    await showTab(page, 'content-library');
    for (const sub of ['subjects-manager', 'content-editor', 'scene-builder', 'instructional-materials']) {
        await page.locator(`.cl-subtabs [data-cl-tab="${sub}"]`).click();
        await settle(page);
        await expectNoEnglish(page, `Content Library: ${sub}`, phrases);
        if (sub === 'content-editor') {
            for (const mode of ['templates', 'create', 'edit']) {
                await page.locator(`button[onclick="showStoryMode('${mode}')"]`).first().click();
                await settle(page);
                await expectNoEnglish(page, `Content Library: scenarios, ${mode}`, phrases);
            }
        }
        if (sub === 'instructional-materials') {
            await page.locator('#qr-section button[onclick="generateQRs()"]').click();
            await settle(page);
            await expectNoEnglish(page, 'Print materials: QR code', phrases);
            await page.locator('.materials-sub-tab[onclick*="cards-section"]').click();
            await settle(page);
            await expectNoEnglish(page, 'Print materials: station kits', phrases);
        }
    }

    await showTab(page, 'help');
    await expectNoEnglish(page, 'Help', phrases);

    await showTab(page, 'analytics-hub');
    await page.locator('#analytics-hub [data-ah-tab="leaderboard"]').click();
    await settle(page, 1500);
    await expectNoEnglish(page, 'Analytics: leaderboard', phrases);
    await page.locator('#analytics-hub [data-ah-tab="analytics"]').click();
    await settle(page, 2500);
    await expectNoEnglish(page, 'Analytics', phrases);
    const frame = page.frames().find((f) => /analytics\/teacher-dashboard/.test(f.url()));
    expect(frame, 'the analytics dashboard is in the Analytics tab').toBeTruthy();
    await expect(frame.locator('html')).toHaveAttribute('lang', 'el');
    const tdTabs = frame.locator('.tab-navigation .tab-btn');
    const tdCount = await tdTabs.count();
    for (let i = 0; i < tdCount; i++) {
        await tdTabs.nth(i).click();
        await settle(page);
        await expectNoEnglish(frame, `Analytics dashboard, tab ${i + 1}`, phrases);
    }

    // The live dashboard of the running lesson.
    await page.locator('.tab-nav .tab-btn[onclick*="\'my-classes\'"]').click();
    await page.locator('.mc-class-btn', { hasText: 'Tourism' }).click();
    await page.locator('#mc-class-tabs [role="tab"]').nth(1).click();
    await page.locator('#mc-open-live-dashboard-btn').click();
    await page.waitForURL(/teacher-dashboard\/index\.html/);
    await expect(page.locator('#groups-grid .group-card').first()).toBeVisible({ timeout: 20000 });
    await settle(page, 1500);
    await expectNoEnglish(page, 'Live dashboard', phrases);
    await page.locator('#groups-grid .group-card').first().click();
    await settle(page);
    await expectNoEnglish(page, 'Live dashboard, a team chosen', phrases);

    // The switch: English everywhere, and the choice is kept.
    await page.locator('.mv-lang-opt[data-lang="en"]').first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.dashboard-header h1')).toHaveText('Live dashboard');
    await page.goto('/hub.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.tab-nav .tab-btn').first()).toContainText('My Classes');
    expect(await page.evaluate(() => localStorage.getItem('marsvet_language'))).toBe('en');

    expect(errors, 'no page errors').toEqual([]);
});

test('research mode: the study controls are in Greek too', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same texts at any width');
    test.setTimeout(180000);
    await enterAsTeacher(page);
    const phrases = await demoDataPhrases(page);
    await showTab(page, 'help');
    await page.locator('#help-research-mode-toggle').check();
    await settle(page);
    await expectNoEnglish(page, 'Help, research mode', phrases);

    const classes = page.locator('.mc-class-btn');
    for (let c = 0; c < await classes.count(); c++) {
        await showTab(page, 'my-classes');
        await classes.nth(c).click();
        await settle(page, 1000);
        const tabs = page.locator('#mc-class-tabs [role="tab"]');
        for (let i = 0; i < await tabs.count(); i++) {
            await tabs.nth(i).click();
            await settle(page, 900);
            await expectNoEnglish(page, `research mode: class ${c + 1}, tab ${i + 1}`, phrases);
        }
    }
    await showTab(page, 'analytics-hub');
    await page.locator('#analytics-hub [data-ah-tab="data"]').click();
    await settle(page, 1500);
    await expectNoEnglish(page, 'research mode: Analytics, data collection', phrases);
    await showTab(page, 'content-library');
    await page.locator('.cl-subtabs [data-cl-tab="instructional-materials"]').click();
    await settle(page);
    await expectNoEnglish(page, 'research mode: print materials', phrases);
    await page.locator('.materials-sub-tab[onclick*="cards-section"]').click();
    await settle(page);
    await expectNoEnglish(page, 'research mode: station kits', phrases);
    await page.goto('/teacher-dashboard/index.html');
    await expect(page.locator('#groups-grid .group-card').first()).toBeVisible({ timeout: 20000 });
    await settle(page, 1500);
    await expectNoEnglish(page, 'research mode: live dashboard', phrases);
});

test('the teacher sign-in page follows a Greek browser too, with no English left', async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'the same texts at any width');
    // Not a demo tab: the backend is the in-page fake, with nobody signed in.
    await installFakeFirebase(context, { user: null });
    await page.goto('/teacher-login.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'el');
    await expect(page.locator('.mv-lang-opt[data-lang="el"]')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1500);
    await expectNoEnglish(page, 'Teacher sign-in page', []);
    // Nothing was stored by the visit: the student app on this browser
    // still opens in English.
    expect(await page.evaluate(() => localStorage.getItem('marsvet_language'))).toBeNull();
});
