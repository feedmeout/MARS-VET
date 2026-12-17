/**
 * The core class flows on the REAL Firebase SDK (the compat build the pages
 * load from vendor/firebase/), against the local Auth and Firestore emulators
 * and the repository's own firestore.rules.
 *
 * No other browser test runs that SDK against a backend: the e2e-smoke job
 * blanks the API key, and the specs that need data stub the SDK or use
 * e2e/fixtures/fake-firebase.js. This spec is the safety net for changes
 * under the pages' Firebase code (a new SDK, a merged initialisation):
 *
 *   1. A lesson. A teacher signs in with e-mail and password, creates a class
 *      and one team, places two students on it and starts a session. Each
 *      student signs in, gives consent, is placed on the team by the roster
 *      listener (onSnapshot), joins it (a transaction) and claims a role (the
 *      role-claim transaction). The Recorder's live draft reaches the other
 *      student's form through onSnapshot, and the Recorder sends the report.
 *      The hub lists it on the Grading tab, the teacher grades it (a batch
 *      over the team's submissions) and ends the session. The owner (the
 *      account with the `admin` custom claim) exports the research data as
 *      JSON and finds the lesson in it.
 *   2. A teacher's own settings: the school (a set-merge with
 *      FieldValue.delete, and the school code's transaction) and a class's
 *      research condition, whose save sets and deletes keys inside nested
 *      maps (saveConditionAssignments in hub.html).
 *   3. The owner's research archive: a table opens, its integrity check
 *      passes, the CSV downloads byte for byte, and Arrange studies saves the
 *      layout (a batch).
 *   4. The questionnaire kiosk: an anonymous sign-in (js/kiosk-auth.js) and
 *      the answers filed under the kiosk pseudonym.
 *
 * The students of the lesson are e-mail accounts, not anonymous ones:
 * firestore.rules reads and joins a team only for a verified e-mail on its
 * roster, so an anonymous session cannot be on a team. Anonymous sign-in is
 * the kiosk's, in test 4.
 *
 * The emulators are seeded over their REST APIs (e2e/fixtures/emulator-rest.mjs)
 * only where the app has no page for it: accounts, an activated teacher, the
 * students the teacher can place, the owner's claim, and the archive, which
 * only an import script writes. Everything else goes through the pages.
 *
 * The pages never reach a real project. firebase-config.js is served with its
 * real apiKey; each page is opted into the emulators (window.MARSVET_USE_EMULATOR,
 * honoured on a loopback host only), which makes it demo-ar-vet-px, a project
 * no Firebase backend serves. Every request to a host other than loopback is
 * aborted (the SDK is served from loopback with the rest of the site), and a
 * test fails if a page tried a Google API host at all.
 *
 * Runs only under `npm run test:flows` (tests/flows-rig.mjs), which boots the
 * emulators and sets FLOWS_EMULATOR=1. Everywhere else it skips, and it never
 * runs against a URL that is not loopback.
 */

import { test, expect, prepareContext } from '../fixtures.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as emu from './fixtures/emulator-rest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const lib = await import(pathToFileURL(resolve(here, '..', '..', 'scripts', 'research-archive-lib.mjs')).href);
const ON = process.env.FLOWS_EMULATOR === '1';
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/;

test.skip(({ baseURL }) => !LOOPBACK.test(baseURL || ''), 'the emulator flows run only against a loopback server');
test.skip(!ON, 'emulator flows rig only: npm run test:flows');
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'the flows run on desktop chromium');
// One emulator for every test: in order, one at a time (each starts by
// emptying it), and a failure does not skip the others.
test.describe.configure({ mode: 'default' });

// ─── Accounts (fictional; example.test is reserved and never delivers) ─────

const TEACHER = { uid: 'flow-teacher', email: 'teacher@example.test', password: 'teacher-pass-1', name: 'Flow Teacher' };
const OWNER = { uid: 'flow-owner', email: 'owner@example.test', password: 'owner-pass-1', name: 'Flow Owner' };
const STUDENTS = [1, 2].map((i) => ({
    uid: `flow-student-${i}`, email: `student${i}@example.test`, password: `student-pass-${i}`, name: `Student ${i}`,
}));

// ─── The emulators, and the guard that keeps the pages on them ──────────────

const hostPort = (v, fallback) => Number(String(v || '').split(':').pop()) || fallback;
const PAGE_PORTS = {
    fsPort: hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8180),
    authPort: hostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9199),
};
// The SDK version the pages load (ar-app/vendor/firebase/<version>/).
const VENDOR = resolve(here, '..', '..', 'ar-app', 'vendor', 'firebase');
const SDK_VERSION = readdirSync(VENDOR).find((n) => /^\d+\.\d+\.\d+$/.test(n));
// A Google API or Firebase host: a page that even tries one has left the
// emulators. Google Fonts' stylesheet host is the one Google API host a page
// asks for with no Firebase in it; it is aborted with the rest.
const GOOGLE_API = /(^|\.)(googleapis\.com|firebaseio\.com|firebaseapp\.com|web\.app|cloudfunctions\.net|run\.app|google\.com)$/;
const FONTS = 'fonts.googleapis.com';

const isLoopback = (url) => url.protocol === 'data:' || url.protocol === 'blob:'
    || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);

/** Every off-loopback request any page of the test made, aborted. */
const attempts = [];
/** The contexts a test opened, closed after it so no page outlives it. */
const contexts = [];

async function clearEmulators() {
    await emu.clearFirestore();
    await emu.clearAuth();
}

/** A browser context as the fixture prepares one, opted into the emulators and fenced in. */
async function emulatorContext(browser, options = {}) {
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', ...options });
    contexts.push(context);
    await prepareContext(context);
    await context.addInitScript((ports) => { window.MARSVET_USE_EMULATOR = ports; }, PAGE_PORTS);
    await context.route((url) => !isLoopback(url), (route) => {
        attempts.push(route.request().url());
        return route.abort('blockedbyclient');
    });
    return context;
}

/**
 * The page initialised the real SDK as the emulator project, with both
 * services wired by firebase-config.js. The one place the spec reads the
 * compat globals: a move to the modular SDK changes this check, not the flows.
 */
async function expectOnEmulator(page) {
    await expect.poll(() => page.evaluate(() => ({
        projectId: window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId,
        configured: window.IS_FIREBASE_CONFIGURED,
        wired: window.__MARSVET_EMULATOR_WIRED === true,
        apps: (window.firebase && firebase.apps) ? firebase.apps.length : 0,
        // The real build carries its version; the fakes and the demo stub do not.
        sdk: (window.firebase && firebase.SDK_VERSION) || null,
    })), { timeout: 20_000, message: 'the page must run the real SDK on the emulator project' })
        .toEqual({ projectId: emu.PROJECT, configured: true, wired: true, apps: 1, sdk: SDK_VERSION });
}

test.beforeEach(async () => {
    attempts.length = 0;
    await clearEmulators();
});

test.afterEach(async () => {
    // Closed first: a page left running would keep writing into the next
    // test's emulator, and its requests belong to this test's check.
    await Promise.all(contexts.splice(0).map((c) => c.close()));
    const googleApi = attempts.filter((u) => {
        const host = new URL(u).hostname;
        return GOOGLE_API.test(host) && host !== FONTS;
    });
    expect(googleApi, 'no page may reach a Google API or Firebase host; only the emulators').toEqual([]);
});

// ─── Seeds ──────────────────────────────────────────────────────────────────

/** An activated teacher, as an admin approval leaves one (hub.html, teachers/{uid}). */
async function seedTeacher(t, extra = {}, claims = undefined) {
    const now = new Date();
    await emu.createAccount({ uid: t.uid, email: t.email, password: t.password, displayName: t.name, claims });
    await emu.setDoc(`teachers/${t.uid}`, {
        uid: t.uid, name: t.name, email: t.email, role: 'teacher', activated: true, activatedAt: now, createdAt: now, ...extra,
    });
    // An existing pins doc stops the hub importing the legacy global map.
    await emu.setDoc(`teacherConditions/${t.uid}`, { assignments: {}, ownerUid: t.uid, updatedAt: now.toISOString() });
}

/** Students the teacher's Teams tab lists: signed up, verified, claimed by the teacher. */
async function seedStudents() {
    const now = new Date();
    for (const s of STUDENTS) {
        await emu.createAccount({ uid: s.uid, email: s.email, password: s.password, displayName: s.name });
        await emu.setDoc(`students/${s.uid}`, {
            uid: s.uid, name: s.name, email: s.email, role: 'student', teacherUids: [TEACHER.uid], createdAt: now, lastSeen: now,
        });
    }
}

// ─── The teacher's pages ────────────────────────────────────────────────────

async function teacherSignIn(context, who) {
    const page = await context.newPage();
    await page.goto('/teacher-login.html');
    await expectOnEmulator(page);
    // The served config keeps the real key: the emulator opt-in, not a blanked
    // key, is what keeps this page off the real project.
    expect(await page.evaluate(() => firebaseConfig.apiKey)).not.toBe('YOUR_API_KEY');
    const form = page.locator('#login-screen');
    await form.getByLabel('Email Address').fill(who.email);
    await form.getByLabel('Password').fill(who.password);
    await form.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(/\/hub\.html/, { timeout: 30_000 });
    await expect(page.locator('#teacher-name')).toHaveText(who.name, { timeout: 20_000 });
    await expectOnEmulator(page);
    return page;
}

const classTab = (page, name) => page.locator('#mc-class-tabs').getByRole('tab', { name, exact: true });

async function newClass(page, name) {
    await page.getByRole('button', { name: '+ New class', exact: true }).click();
    const modal = page.getByRole('form', { name: 'New class' });
    await modal.getByLabel('Class name').fill(name);
    await modal.getByRole('radio', { name: /HVAC & Refrigeration/ }).check();
    await modal.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(page.locator('#mc-new-class-status')).toHaveText(`Created "${name}"`);
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText(name);
    await expect.poll(async () => ((await emu.readDoc(`teacherClasses/${TEACHER.uid}`)) || {}).classes || [], { timeout: 15_000 })
        .toContainEqual(expect.objectContaining({ name, track: 'hvac', week: 1 }));
}

// ─── The student's pages ────────────────────────────────────────────────────

/** student-login.html → index.html, consent given; returns the page on Team Setup. */
async function studentSignIn(context, s) {
    const page = await context.newPage();
    await page.goto('/student-login.html');
    await expectOnEmulator(page);
    await page.locator('#login-email').fill(s.email);
    await page.locator('#login-password').fill(s.password);
    await page.locator('#login-btn').click();
    await page.getByRole('button', { name: 'Start Learning' }).click();
    await page.waitForURL(/\/index\.html/, { timeout: 30_000 });
    await expectOnEmulator(page);
    await page.locator('#consent-data-collection').check();
    await page.locator('#consent-anonymized-publication').check();
    await page.locator('#consent-accept-btn').click();
    // The first-run tour opens over Team Setup on a fresh device.
    const skip = page.getByRole('button', { name: 'Skip tour' });
    await expect(skip).toBeVisible({ timeout: 15_000 });
    await skip.click();
    return page;
}

// ─── 1. A lesson ────────────────────────────────────────────────────────────

const CLASS_A = 'Flow Class A';

test('a lesson: sign-ins, a team, role claims, the live draft, a report, its grade and the research export', async ({ browser }) => {
    test.setTimeout(300_000);
    await seedTeacher(TEACHER);
    await seedTeacher(OWNER, { isAdmin: true }, { admin: true });
    await seedStudents();

    const hubContext = await emulatorContext(browser, { viewport: { width: 1380, height: 1000 } });
    const hub = await teacherSignIn(hubContext, TEACHER);
    let team;

    await test.step('the teacher creates a class with one team of the two students and starts a session', async () => {
        await newClass(hub, CLASS_A);
        await classTab(hub, 'Teams').click();
        const teamsPane = hub.locator('#mc-sub-teams');
        await expect(teamsPane.getByRole('button', { name: 'Create Teams' })).toBeVisible({ timeout: 20_000 });
        // The first visit loads the class's teams from the cloud, then redraws.
        await hub.waitForFunction(() => !!window.__mcTeamsHydrated && window.__mcTeamsHydrating === null, null, { timeout: 20_000 });
        await expect(teamsPane.locator('#tm-condition option:checked')).toHaveText('No Condition', { timeout: 20_000 });
        await teamsPane.locator('#tm-team-count').fill('1');
        await teamsPane.getByRole('button', { name: 'Create Teams' }).click();
        const created = hub.getByRole('dialog').filter({ hasText: 'Created 1 team.' });
        await created.getByRole('button', { name: 'OK', exact: true }).click();

        const roster = hub.locator('#mc-student-roster-container');
        await expect(roster).toContainText('2 students · 0 in teams · 2 waiting', { timeout: 20_000 });
        const first = roster.getByLabel(`Team for ${STUDENTS[0].name} (${STUDENTS[0].email})`);
        const teamNames = (await first.locator('option').allTextContents()).filter((t) => t !== '— Unassigned —');
        expect(teamNames).toHaveLength(1);
        await first.selectOption({ label: teamNames[0] });
        await expect(roster).toContainText('2 students · 1 in teams · 1 waiting', { timeout: 15_000 });
        await roster.getByLabel(`Team for ${STUDENTS[1].name} (${STUDENTS[1].email})`).selectOption({ label: teamNames[0] });
        await expect(roster).toContainText('2 students · 2 in teams · 0 waiting', { timeout: 15_000 });
        await expect.poll(async () => (await emu.listDocs('teams')).map((t) => [t.name, [...(t.roster || [])].sort()]), { timeout: 15_000 })
            .toEqual([[teamNames[0], STUDENTS.map((s) => s.email).sort()]]);
        team = (await emu.listDocs('teams'))[0];
        expect(team.createdBy).toBe(TEACHER.uid);

        await classTab(hub, 'Session').click();
        await expect(hub.locator('#mc-session-scenario-select')).toHaveValue('hvac-refrigeration-01');
        await hub.getByRole('button', { name: /Start Session/ }).click();
        await expect(hub.locator('#mc-session-message')).toHaveText('Session started — students join automatically.', { timeout: 20_000 });
        await expect.poll(async () => (await emu.listDocs('classSessions'))
            .map((d) => ({ className: d.className, state: d.state, teacherId: d.teacherId })), { timeout: 15_000 })
            .toEqual([{ className: CLASS_A, state: 'active', teacherId: TEACHER.uid }]);
    });

    const phone = { viewport: { width: 412, height: 915 } };
    const recorder = await studentSignIn(await emulatorContext(browser, phone), STUDENTS[0]);
    let navigator;

    await test.step('the first student is placed on the team by the roster listener, joins it as captain and claims the Recorder', async () => {
        await expect(recorder.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
        await recorder.locator('#size-options').getByText('2 Students (Dyad)').click();
        await recorder.getByRole('button', { name: 'Create Team & Join as Captain' }).click();
        // The join transaction wrote the member onto the team doc.
        await expect.poll(async () => ((await emu.readDoc(`teams/${team.id}`)).members || []).map((m) => m.email), { timeout: 20_000 })
            .toEqual([STUDENTS[0].email]);
        // The class record (teacherClasses) sets the subject; the student does not pick it.
        await expect(recorder.locator('#specialization-select')).toHaveValue('hvac-refrigeration', { timeout: 20_000 });
        await expect(recorder.locator('#specialization-select')).toBeDisabled();
        await expect.poll(() => recorder.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
        await recorder.locator('#role-select').selectOption('recorder');
        await expect(recorder.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
    });

    await test.step('the second student joins the team and claims the Navigator; both claims stand in one claims doc', async () => {
        navigator = await studentSignIn(await emulatorContext(browser, phone), STUDENTS[1]);
        await expect(navigator.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
        // The class set the subject for the team; the student no longer picks it.
        await expect(navigator.locator('#specialization-select')).toHaveValue('hvac-refrigeration');
        await expect(navigator.locator('#team-members-info')).toHaveText('Members: 2/2', { timeout: 20_000 });
        await expect.poll(() => navigator.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
        // The Recorder is taken: the claims listener greyed it out.
        await expect(navigator.locator('#role-select option[value="recorder"]')).toBeDisabled({ timeout: 20_000 });
        await navigator.locator('#role-select').selectOption('navigator');
        await expect(navigator.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
        await expect.poll(async () => {
            const claims = await emu.readDoc(`roleRotationHistory/${team.id}_w1`);
            return claims && { roles: Object.keys(claims.roles || {}).sort(), teamId: claims.teamId };
        }, { timeout: 15_000 }).toEqual({ roles: ['navigator', 'recorder'], teamId: team.id });
        // Each claim is mirrored onto the student's member entry.
        await expect.poll(async () => ((await emu.readDoc(`teams/${team.id}`)).members || []).map((m) => [m.email, m.role]).sort(),
            { timeout: 15_000 }).toEqual([[STUDENTS[0].email, 'recorder'], [STUDENTS[1].email, 'navigator']]);
    });

    await test.step('both students enter the live lesson, with the SDK\'s offline cache on', async () => {
        for (const page of [recorder, navigator]) {
            await page.locator('#start-btn').click();
            await expect(page.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
            await expect(page.locator('#location-name')).toHaveText('Walk-in Cooler Interior');
            // enablePersistence({ synchronizeTabs: true }) took: IndexedDB persistence.
            expect(await page.evaluate(() => window.FirebaseService && window.FirebaseService.persistenceEnabled)).toBe(true);
            await page.locator('#writing-task-btn').click();
            await expect(page.locator('#writing-screen')).toHaveClass(/active/);
        }
    });

    const fields = (page) => page.locator('#structured-response input.template-field');
    await test.step('the Recorder\'s draft reaches the Navigator\'s read-only form through the live listener', async () => {
        await expect(fields(recorder).first()).toBeEditable();
        await expect.poll(() => fields(navigator).first().evaluate((el) => el.readOnly), { timeout: 20_000 }).toBe(true);
        await fields(recorder).nth(2).fill('6');
        await fields(recorder).nth(5).fill('worn and torn');
        await fields(recorder).nth(5).blur();
        await expect(fields(navigator).nth(2)).toHaveValue('6', { timeout: 20_000 });
        await expect(fields(navigator).nth(5)).toHaveValue('worn and torn', { timeout: 20_000 });
        const draft = await emu.readDoc(`teamDrafts/${team.id}__hvac-refrigeration-01__loc0`);
        expect(draft).toMatchObject({ teamId: team.id, writerUid: STUDENTS[0].uid, role: 'recorder' });
    });

    await test.step('the Recorder sends the report', async () => {
        await recorder.locator('#submit-btn').click();
        const review = recorder.locator('.ms-submit-review');
        await expect(review).toContainText('All 2 roles are taken in your team');
        await review.getByRole('button', { name: 'Send anyway', exact: true }).click();
        await expect.poll(async () => {
            const sub = await emu.readDoc(`pendingSubmissions/${team.id}__hvac-refrigeration-01__loc0`);
            return sub && { teamId: sub.teamId, submittedByRole: sub.submittedByRole };
        }, { timeout: 20_000 }).toEqual({ teamId: team.id, submittedByRole: 'recorder' });
        // The Navigator's undo window closes; the submission is final.
        await expect.poll(async () => (await emu.readDoc(`pendingSubmissions/${team.id}__hvac-refrigeration-01__loc0`)).status,
            { timeout: 60_000 }).toBe('final');
    });

    await test.step('the hub lists the report on the Grading tab, and the teacher grades it', async () => {
        await classTab(hub, 'Grading').click();
        const card = hub.locator('#mc-pending-submissions > div', { hasText: team.name });
        await expect(async () => {
            await hub.locator('#mc-sub-grading').getByRole('button', { name: 'Refresh' }).click();
            await expect(card).toHaveCount(1, { timeout: 5_000 });
        }).toPass({ timeout: 60_000 });
        await expect(card).toContainText("Team's report");
        // The report as sent, its blanks numbered and marked against the key.
        await expect(card.locator('.mc-grading-report')).toContainText('WALK-IN COOLER INSPECTION REPORT');
        await expect(card.locator('.mc-grading-report')).toContainText('worn and torn');
        await card.getByRole('button', { name: 'Grade team report' }).click();
        const dialog = card.getByRole('form', { name: /Grade team report/ });
        await dialog.locator('input').fill('17/20');
        await dialog.locator('textarea').fill('A clear start.');
        await dialog.getByRole('button', { name: 'Save grade', exact: true }).click();
        // One batch, one decision per submission in the team report.
        await expect.poll(async () => (await emu.listDocs('gradingDecisions'))
            .map((d) => ({ grade: d.grade, feedback: d.feedback, teacherUid: d.teacherUid, graded: d.graded })), { timeout: 20_000 })
            .toEqual([{ grade: '17/20', feedback: 'A clear start.', teacherUid: TEACHER.uid, graded: true }]);
        await expect(hub.locator('#mc-graded-submissions')).toContainText(team.name, { timeout: 20_000 });
    });

    await test.step('the teacher ends the session', async () => {
        await classTab(hub, 'Session').click();
        await hub.getByRole('button', { name: /End Session/ }).click();
        await hub.getByRole('dialog', { name: 'End the session?' }).getByRole('button', { name: 'End session', exact: true }).click();
        await expect(hub.locator('#mc-session-message')).toContainText('Session ended.', { timeout: 20_000 });
        await expect.poll(async () => (await emu.listDocs('classSessions')).map((d) => d.state), { timeout: 15_000 })
            .toEqual(['ended']);
    });

    await test.step('the owner exports the research data, and the lesson is in it', async () => {
        const ownerContext = await emulatorContext(browser, { viewport: { width: 1380, height: 1000 }, acceptDownloads: true });
        const owner = await teacherSignIn(ownerContext, OWNER);
        await expect(owner.locator('#admin-tab-btn')).toBeVisible({ timeout: 20_000 });
        await owner.locator('#admin-tab-btn').click();
        const [download] = await Promise.all([
            owner.waitForEvent('download'),
            owner.getByRole('button', { name: 'Export JSON' }).click(),
        ]);
        expect(download.suggestedFilename()).toMatch(/^marsvet-research-export-\d{4}-\d{2}-\d{2}\.json$/);
        const bundle = JSON.parse(readFileSync(await download.path(), 'utf8'));
        await expect(owner.getByRole('dialog')).toContainText(/Exported research bundle for [1-9]\d* sessions/);
        const text = JSON.stringify(bundle);
        // Pseudonymous: neither student's e-mail or name is in the export.
        for (const s of STUDENTS) {
            expect(text).not.toContain(s.email);
        }
        // The lesson's writing, by the team's id and the students' pseudonyms
        // (S###), from the sessions and events the student pages wrote.
        const rows = bundle.learning_analytics.filter((r) => r.team_id === team.id);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => /^S\d{3}$/.test(r.student_id))).toBe(true);
        expect(rows.some((r) => r.location_index === 0 && r.word_count > 0)).toBe(true);
        expect(bundle.session_log.filter((r) => rows.some((x) => x.student_id === r.student_id)).map((r) => r.attended))
            .toContain(true);
    });
});

// ─── 2. A teacher's own settings ────────────────────────────────────────────

// A dot in the name: the condition save keys its nested maps by class name,
// where a dot is part of the key, not a path.
const CLASS_B = 'Flow 2.B';

test('a teacher\'s settings: the school is saved and removed, and a research condition is set and cleared', async ({ browser }) => {
    test.setTimeout(180_000);
    await seedTeacher(TEACHER);
    const context = await emulatorContext(browser, { viewport: { width: 1380, height: 1000 } });
    const hub = await teacherSignIn(context, TEACHER);
    const dialog = hub.getByRole('dialog');

    await test.step('the school is saved with its code (a transaction on the shared registry)', async () => {
        await hub.locator('#teacher-school-btn').click();
        await expect(dialog).toContainText('Your school');
        await dialog.locator('.mv-dialog-input').fill('Example Test School');
        await dialog.getByRole('button', { name: 'OK', exact: true }).click();
        await expect(dialog).toContainText('School saved. Research exports carry it as SCH1, never by name.', { timeout: 20_000 });
        await dialog.getByRole('button', { name: 'OK', exact: true }).click();
        await expect.poll(async () => {
            const t = await emu.readDoc(`teachers/${TEACHER.uid}`);
            return { school: t.school, code: t.pseudonymousSchoolId };
        }, { timeout: 15_000 }).toEqual({ school: 'Example Test School', code: 'SCH1' });
        expect(await emu.readDoc('pseudonymised_ids/school_SCH1')).not.toBeNull();
    });

    await test.step('an empty school removes both fields (set-merge with FieldValue.delete)', async () => {
        await hub.locator('#teacher-school-btn').click();
        await expect(dialog.locator('.mv-dialog-input')).toHaveValue('Example Test School');
        await dialog.locator('.mv-dialog-input').fill('');
        await dialog.getByRole('button', { name: 'OK', exact: true }).click();
        await expect(dialog).toContainText('Your school was removed from your profile.', { timeout: 20_000 });
        await dialog.getByRole('button', { name: 'OK', exact: true }).click();
        await expect.poll(async () => {
            const t = await emu.readDoc(`teachers/${TEACHER.uid}`);
            return ['school', 'pseudonymousSchoolId'].filter((k) => k in t);
        }, { timeout: 15_000 }).toEqual([]);
        // The rest of the profile is untouched.
        expect(await emu.readDoc(`teachers/${TEACHER.uid}`)).toMatchObject({ activated: true, email: TEACHER.email });
    });

    const pins = async () => {
        const d = (await emu.readDoc(`teacherConditions/${TEACHER.uid}`)) || {};
        return { assignments: d.assignments || {}, cleared: d.cleared || {} };
    };

    await test.step('a research condition is set on a class (a nested key set, another deleted)', async () => {
        await newClass(hub, CLASS_B);
        await classTab(hub, 'Settings').click();
        const settings = hub.locator('#mc-sub-settings');
        await settings.locator('#mc-research-mode-toggle').check();
        const condition = settings.locator('#mc-settings-condition');
        await expect(condition).toBeVisible();
        await condition.selectOption('AR_ASYMMETRIC');
        await expect(hub.locator('#mc-settings-condition-status')).toHaveText('Assigned to AR + Asymmetric');
        await expect.poll(async () => {
            const p = await pins();
            return { condition: (p.assignments[CLASS_B] || {}).condition || null, cleared: CLASS_B in p.cleared };
        }, { timeout: 15_000 }).toEqual({ condition: 'AR_ASYMMETRIC', cleared: false });
    });

    await test.step('clearing it deletes the class\'s nested pin and records when', async () => {
        await hub.locator('#mc-sub-settings #mc-settings-condition').selectOption('');
        await expect(hub.locator('#mc-settings-condition-status')).toHaveText('Condition cleared');
        await expect.poll(async () => {
            const p = await pins();
            return { pinned: CLASS_B in p.assignments, cleared: typeof p.cleared[CLASS_B] };
        }, { timeout: 15_000 }).toEqual({ pinned: false, cleared: 'string' });
        expect(Date.parse((await pins()).cleared[CLASS_B])).not.toBeNaN();
        // The dot stayed inside the key: no "Flow 2" map was made.
        expect(Object.keys((await pins()).assignments)).not.toContain('Flow 2');
    });
});

// ─── 3. The owner's research archive ────────────────────────────────────────

// A synthetic study stored as scripts/import-research-archive.mjs stores one
// (codes TEST01 and TEST02, never study data), as e2e/research-archive.spec.mjs has it.
const sha = (text) => createHash('sha256').update(text).digest('hex');
const TABLES = {
    participants: {
        path: 'data/TEST_participants.csv', id: ['pid'], ints: ['ar_familiarity'],
        text: 'pid,session_date,order,teach_exp,ar_familiarity\nTEST01,2026-01-10,GP,1-3,3\nTEST02,2026-01-12,PG,,4\n',
    },
    tasks: {
        path: 'data/TEST_tasks.csv', id: ['pid', 'task'], ints: ['time_s', 'help_requests'],
        text: 'pid,task,code,time_s,help_requests,observer_notes\nTEST01,T1,C1,150,2,"looked ""here"", then\nthere"\nTEST01,T2,C0,60,0,ok\nTEST02,T1,NC,240,1,\n',
    },
    codebook: {
        path: 'data/TEST_codebook.csv', id: 'row', ints: [],
        text: 'tab,variable,label,values,notes\nall tabs,pid,Participant code,TEST01-TEST02,\nTasks,code,Task outcome,C0 = done; C1 = done with help; NC = not done,\n',
    },
};
function stored(spec) {
    const [header, ...records] = lib.parseCsv(spec.text);
    return records.map((r, k) => {
        const data = {};
        header.forEach((c, j) => { data[c] = r[j] === '' ? null : spec.ints.includes(c) ? Number(r[j]) : r[j]; });
        if (spec.id === 'row') data.row = k + 1;
        return { id: spec.id === 'row' ? String(k + 1).padStart(3, '0') : spec.id.map((c) => data[c]).join('_'), data };
    });
}

async function seedArchive() {
    const docs = Object.fromEntries(Object.entries(TABLES).map(([t, spec]) => [t, stored(spec)]));
    await emu.setDoc('researchArchive/TEST', {
        schemaVersion: 1, manifestVersion: 1, prepared: '2026-01-20',
        study: {
            id: 'TEST', title: 'A synthetic evaluation', venue: 'Test venue', researcher: 'Test researcher',
            participants: 2, participant_codes: 'TEST01-TEST02', sessions: { first: '2026-01-10', last: '2026-01-12' },
        },
        format: 'UTF-8, LF, RFC 4180', corrections: [], knownFlags: [], notIncluded: [], updates: [],
        files: Object.entries(TABLES).map(([table, spec]) => ({
            path: spec.path, table, subcollection: table, primaryKey: spec.id === 'row' ? ['tab', 'variable'] : spec.id,
            rows: docs[table].length, columns: lib.parseCsv(spec.text)[0], sha256: sha(spec.text),
        })),
        subcollections: Object.fromEntries(Object.keys(TABLES).map((t) => [t, { documents: docs[t].length, sha256: lib.collectionHash(docs[t]) }])),
        importedAt: '2026-01-21T09:00:00.000Z',
    });
    for (const [t, rows] of Object.entries(docs)) {
        for (const d of rows) await emu.setDoc(`researchArchive/TEST/${t}/${d.id}`, d.data);
    }
}

test('the owner\'s research archive: a table is verified and downloads byte for byte, and the layout saves', async ({ browser }) => {
    test.setTimeout(180_000);
    await seedTeacher(OWNER, { isAdmin: true }, { admin: true });
    await seedArchive();
    const context = await emulatorContext(browser, { viewport: { width: 1380, height: 1000 }, acceptDownloads: true });
    const hub = await teacherSignIn(context, OWNER);
    await hub.locator('#admin-tab-btn').click();
    const card = hub.locator('#ra-card');
    const stage = card.locator('.ra-stage[data-stage="TEST"]');

    await test.step('the table\'s rows, read from the server, match the import\'s record and the original file', async () => {
        await expect(stage.locator('.ra-stage-title')).toHaveText('A synthetic evaluation', { timeout: 20_000 });
        await stage.locator('.ra-table-btn[data-sub="tasks"]').click();
        const view = stage.locator('.ra-table-view');
        await expect(view.locator('.ra-check')).toHaveText('✓ Verified: the 3 rows match the original data file.', { timeout: 20_000 });
        await expect(view.locator('tbody tr')).toHaveCount(3);
        const [download] = await Promise.all([hub.waitForEvent('download'), view.locator('#ra-download').click()]);
        expect(download.suggestedFilename()).toBe('TEST_tasks.csv');
        expect(readFileSync(await download.path(), 'utf8')).toBe(TABLES.tasks.text);
    });

    await test.step('Arrange studies saves the layout in one batch', async () => {
        await card.locator('#ra-arrange').click();
        await card.locator('.ra-arrange-row[data-stage="TEST"] .ra-note-input').fill('Ran on a separate deployment.');
        await card.locator('#ra-save').click();
        await expect(card.locator('#ra-status')).toHaveText('Layout saved.', { timeout: 20_000 });
        await expect(stage.locator('.ra-note')).toHaveText('Ran on a separate deployment.');
        const stages = await emu.listDocs('researchStages');
        expect(stages.find((d) => d.id === 'TEST')).toMatchObject({ note: 'Ran on a separate deployment.', updatedBy: OWNER.uid });
        // The programme's other studies were written in the same batch.
        expect(stages.length).toBeGreaterThan(1);
        // Nothing on the page wrote to the archive.
        expect((await emu.listDocs('researchArchive')).map((d) => d.id)).toEqual(['TEST']);
    });
});

// ─── 4. An anonymous kiosk ──────────────────────────────────────────────────

test('the questionnaire kiosk signs in anonymously and files the answers', async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await emulatorContext(browser, { viewport: { width: 1000, height: 1000 } });
    const page = await context.newPage();
    await page.goto('/research-questionnaire.html');
    await expectOnEmulator(page);
    await page.locator('#lang-toggle [data-lang="en"]').click();
    await page.locator('#timepoint').selectOption('T3');
    await page.locator('#class-name').fill('B2');
    await page.locator('#student-name').fill('Kiosk Student');
    const form = page.locator('#form-host');
    await expect(form.locator('input[type="radio"]').first()).toBeVisible();
    // Every item answered: the first choice of each radio group.
    const groups = await form.locator('input[type="radio"]').evaluateAll((els) => [...new Set(els.map((e) => e.name))]);
    for (const name of groups) await form.locator(`input[type="radio"][name="${name}"]`).first().check();
    // No teacher on the device: nothing is sent, the page says so, and the
    // answers stay in the form (seam KIOSK-OWNER-REQUIRED).
    await page.locator('#submit-btn').click();
    await expect(page.locator('#owner-none')).toBeVisible();
    await expect(page.locator('#status')).toContainText('No teacher is signed in on this device');
    expect(await emu.listDocs('questionnaires')).toHaveLength(0);
    // The teacher signs in to the hub on the device; the same answers go.
    await page.evaluate(() => localStorage.setItem('marsvet-classes-owner-uid', 'kiosk-teacher-uid'));
    await page.locator('#submit-btn').click();
    await expect(page.locator('#done-msg-sent')).toBeVisible({ timeout: 20_000 });
    // One account, anonymous: no e-mail and no sign-in provider.
    const accounts = await emu.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].email).toBeUndefined();
    expect(accounts[0].providerUserInfo || []).toEqual([]);
    // One response, filed under the kiosk pseudonym, never the typed name.
    const responses = await emu.listDocs('questionnaires');
    expect(responses).toHaveLength(1);
    expect(responses[0]).toMatchObject({ timepoint: 'T3', classId: 'B2', teacherUid: 'kiosk-teacher-uid' });
    expect(responses[0].studentId).toMatch(/^P_[0-9a-f]{8}$/);
    expect(Object.keys(responses[0]).filter((k) => /^(sflcas|wtc|manip)_/.test(k))).toHaveLength(groups.length);
    expect(JSON.stringify(responses[0])).not.toContain('Kiosk Student');
});
