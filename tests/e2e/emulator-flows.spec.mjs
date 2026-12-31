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
import vm from 'node:vm';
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
        const url = new URL(u);
        // The Firestore SDK's own connectivity probe while a context is
        // offline (setOffline, the offline flows): a 1x1 image, no data,
        // and blocked here like everything else that is not loopback.
        if (url.hostname === 'www.google.com' && url.pathname === '/images/cleardot.gif') return false;
        return GOOGLE_API.test(url.hostname) && url.hostname !== FONTS;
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

/** A story in the teacher's Scenario editor: a ready-made one that they changed, under its own id or a new one. */
async function seedStory(from, change, id = from) {
    const box = vm.createContext({ window: {} });
    vm.runInContext(readFileSync(resolve(here, '..', '..', 'ar-app', 'scenarios-data.js'), 'utf8') + '\n;this.all = JSON.stringify(SCENARIOS_DATA);', box);
    const [subject, { scenarios }] = Object.entries(JSON.parse(box.all)).find(([, s]) => s.scenarios.some((one) => one.id === from));
    const story = scenarios.find((one) => one.id === from);
    change(story);
    await emu.setDoc(`customScenarios/${TEACHER.uid}__${id}`, { ...story, id, specialization: subject, ownerUid: TEACHER.uid });
}

/** Students the teacher's Teams tab lists: signed up, verified, claimed by the teacher. */
async function seedStudents(list = STUDENTS) {
    const now = new Date();
    for (const s of list) {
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

async function newClass(page, name, { subject = /HVAC & Refrigeration/, track = 'hvac' } = {}) {
    await page.getByRole('button', { name: '+ New class', exact: true }).click();
    const modal = page.getByRole('form', { name: 'New class' });
    await modal.getByLabel('Class name').fill(name);
    await modal.getByRole('radio', { name: subject }).check();
    await modal.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(page.locator('#mc-new-class-status')).toHaveText(`Created "${name}"`);
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText(name);
    await expect.poll(async () => ((await emu.readDoc(`teacherClasses/${TEACHER.uid}`)) || {}).classes || [], { timeout: 15_000 })
        .toContainEqual(expect.objectContaining({ name, track, week: 1 }));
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
        await expect(roster).toContainText('Students: 2 · In teams: 0 · Waiting: 2', { timeout: 20_000 });
        const first = roster.getByLabel(`Team for ${STUDENTS[0].name} (${STUDENTS[0].email})`);
        const teamNames = (await first.locator('option').allTextContents()).filter((t) => t !== '— Unassigned —');
        expect(teamNames).toHaveLength(1);
        await first.selectOption({ label: teamNames[0] });
        await expect(roster).toContainText('Students: 2 · In teams: 1 · Waiting: 1', { timeout: 15_000 });
        await roster.getByLabel(`Team for ${STUDENTS[1].name} (${STUDENTS[1].email})`).selectOption({ label: teamNames[0] });
        await expect(roster).toContainText('Students: 2 · In teams: 2 · Waiting: 0', { timeout: 15_000 });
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
        await expect(owner.getByRole('dialog')).toContainText(/The research bundle has been exported\. Sessions: [1-9]\d*\./);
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

// ─── 1b. The lesson's end with the Recorder in the AR view ──────────────────
//
// Codex QA on 81b3c3d: the Recorder filled the station's report, went Back,
// opened the AR view and stayed there at the teacher's End. All answers stayed
// in the draft: no writing_submission, no submitted flag, no grading card;
// the page said "All your work has been automatically saved". Back from AR
// before End graded once but left the team draft's submitted flag unset.

/** Start the lesson of the open class. */
async function startLesson(hub) {
    await hub.getByRole('button', { name: /Start Session/ }).click();
    await expect(hub.locator('#mc-session-message')).toHaveText('Session started — students join automatically.', { timeout: 20_000 });
}

/** A class of one team (Recorder, Navigator), the lesson started, both on Station 1. */
async function lessonOnStation(browser, className, { subject, track, scenario, recorderInit } = {}) {
    await seedTeacher(TEACHER);
    await seedStudents();
    const hubContext = await emulatorContext(browser, { viewport: { width: 1380, height: 1000 } });
    const hub = await teacherSignIn(hubContext, TEACHER);
    await newClass(hub, className, subject ? { subject, track } : undefined);
    await classTab(hub, 'Teams').click();
    const teamsPane = hub.locator('#mc-sub-teams');
    await expect(teamsPane.getByRole('button', { name: 'Create Teams' })).toBeVisible({ timeout: 20_000 });
    await hub.waitForFunction(() => !!window.__mcTeamsHydrated && window.__mcTeamsHydrating === null, null, { timeout: 20_000 });
    await teamsPane.locator('#tm-team-count').fill('1');
    await teamsPane.getByRole('button', { name: 'Create Teams' }).click();
    await hub.getByRole('dialog').filter({ hasText: 'Created 1 team.' }).getByRole('button', { name: 'OK', exact: true }).click();
    const roster = hub.locator('#mc-student-roster-container');
    await expect(roster).toContainText('Students: 2 · In teams: 0 · Waiting: 2', { timeout: 20_000 });
    const first = roster.getByLabel(`Team for ${STUDENTS[0].name} (${STUDENTS[0].email})`);
    const teamName = (await first.locator('option').allTextContents()).filter((t) => t !== '— Unassigned —')[0];
    await first.selectOption({ label: teamName });
    await expect(roster).toContainText('Students: 2 · In teams: 1 · Waiting: 1', { timeout: 15_000 });
    await roster.getByLabel(`Team for ${STUDENTS[1].name} (${STUDENTS[1].email})`).selectOption({ label: teamName });
    await expect(roster).toContainText('Students: 2 · In teams: 2 · Waiting: 0', { timeout: 15_000 });
    const team = (await emu.listDocs('teams'))[0];
    await classTab(hub, 'Session').click();
    if (scenario) await hub.locator('#mc-session-scenario-select').selectOption(scenario);
    await startLesson(hub);

    const phone = { viewport: { width: 412, height: 915 } };
    const recorderContext = await emulatorContext(browser, phone);
    if (recorderInit) await recorderContext.addInitScript(recorderInit);
    const recorder = await studentSignIn(recorderContext, STUDENTS[0]);
    await expect(recorder.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
    await recorder.locator('#size-options').getByText('2 Students (Dyad)').click();
    await recorder.getByRole('button', { name: 'Create Team & Join as Captain' }).click();
    await expect.poll(() => recorder.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await recorder.locator('#role-select').selectOption('recorder');
    await expect(recorder.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
    const navigator = await studentSignIn(await emulatorContext(browser, phone), STUDENTS[1]);
    await expect(navigator.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
    await expect.poll(() => navigator.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await expect(navigator.locator('#role-select option[value="recorder"]')).toBeDisabled({ timeout: 20_000 });
    await navigator.locator('#role-select').selectOption('navigator');
    await expect(navigator.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
    for (const page of [recorder, navigator]) {
        await page.locator('#start-btn').click();
        await expect(page.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    }
    return { hub, recorder, navigator, team };
}

/** The Recorder opens Station 1's report and fills two blanks; the draft is saved on the phone. */
async function writeDraft(recorder, { all = false } = {}) {
    await recorder.locator('#writing-task-btn').click();
    await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
    const fields = recorder.locator('#structured-response input.template-field');
    if (all) {
        const n = await fields.count();
        for (let i = 0; i < n; i++) await fields.nth(i).fill(i === 5 ? 'worn and torn' : `answer ${i + 1}`);
    } else {
        await fields.nth(2).fill('6');
        await fields.nth(5).fill('worn and torn');
    }
    await fields.nth(5).blur();
    await expect.poll(() => recorder.evaluate(() => /worn and torn/.test(localStorage.getItem('marsvet-responses') || '')),
        { timeout: 15_000, message: 'the draft is saved on the phone' }).toBe(true);
}

/** ...and goes Back to the station. */
async function draftAndBack(recorder) {
    await writeDraft(recorder);
    // Its accessible name is "Back to location screen".
    await recorder.locator('#writing-screen .back-btn').click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
}

/** The team's shared draft for Station 1 holds the answers. */
async function teamDraftHasAnswers(team, scen = 'hvac-refrigeration-01') {
    await expect.poll(async () => {
        const d = await emu.readDoc(`teamDrafts/${team.id}__${scen}__loc0`);
        return !!d && /worn and torn/.test(String(d.text || ''));
    }, { timeout: 20_000, message: 'the team draft holds the answers' }).toBe(true);
}

async function intoAR(recorder) {
    await recorder.evaluate(() => { openARCameraView(); });
    await recorder.waitForURL(/scene-viewer\.html/, { timeout: 30_000 });
    await recorder.waitForFunction(() => !!(window.AROverlay && window.AROverlay._state), null, { timeout: 30_000 });
}

async function teacherEnds(hub) {
    await hub.getByRole('button', { name: /End Session/ }).click();
    await hub.getByRole('dialog', { name: 'End the session?' }).getByRole('button', { name: 'End session', exact: true }).click();
    await expect(hub.locator('#mc-session-message')).toContainText('Session ended.', { timeout: 20_000 });
}

/** The running lesson's time is up in `seconds`, as if it had begun earlier; `phones`, in the app, have heard. */
async function timeIsUpIn(hub, seconds, phones) {
    const { id, durationMs } = (await emu.listDocs('classSessions')).find((d) => d.state === 'active');
    const ends = Date.now() + seconds * 1000;
    await hub.evaluate(([lesson, liveStartTimeMs]) => firebase.firestore().collection('classSessions').doc(lesson).update({ liveStartTimeMs }),
        [id, ends - durationMs]);
    for (const page of phones) {
        await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null') || {}).endMs),
            { timeout: 15_000 }).toBe(ends);
    }
    return ends;
}

/** The class's next lesson, with the same scenario: the phones go into it by themselves. */
async function startNextLesson(hub, phones) {
    await classTab(hub, 'Session').click();
    await startLesson(hub);
    for (const page of phones) {
        await expect(page.locator('#session-expired-modal')).toHaveCount(0, { timeout: 30_000 });
        await expect(page.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    }
}

async function lessonSeat(page, team, scen) {
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem('marsvet-active-class-session')).sessionId);
    const path = `teamSeats/${team.id}__${scen}__${id}`;
    await expect.poll(() => emu.readDoc(path)).toBeTruthy();
    return path;
}

/** The team's report for Station 1 reached the team draft, the events and Grading, once (or once a lesson: `times`). */
async function reportHandedIn(hub, team, scen = 'hvac-refrigeration-01', times = 1) {
    await expect.poll(async () => {
        const d = await emu.readDoc(`teamDrafts/${team.id}__${scen}__loc0`);
        return d && { submitted: d.submitted === true, text: /worn and torn/.test(String(d.text || '')) };
    }, { timeout: 45_000, message: 'the team draft is marked submitted' }).toEqual({ submitted: true, text: true });
    await expect.poll(async () => (await emu.listDocs('events'))
        .filter((e) => e.eventType === 'writing_submission' && (e.data || {}).locationIndex === 0).length,
    { timeout: 45_000, message: 'one writing_submission a lesson' }).toBe(times);
    await classTab(hub, 'Grading').click();
    const card = hub.locator('#mc-pending-submissions > div', { hasText: team.name });
    await expect(async () => {
        await hub.locator('#mc-sub-grading').getByRole('button', { name: 'Refresh' }).click();
        await expect(card).toHaveCount(1, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expect(card.locator('.mc-grading-report')).toContainText('worn and torn');
}

test('the lesson ends with the Recorder in the AR view: the drafted report is handed in once', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1b');
    await draftAndBack(recorder);
    await intoAR(recorder);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
});

test('the same in a story that the teacher wrote, which reaches the phone after the class\'s record', async ({ browser }) => {
    test.setTimeout(300_000);
    const story = 'custom-our-own-kitchen';
    await seedStory('hvac-refrigeration-01', (s) => { s.name.en = 'Our own kitchen'; }, story);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1b4', { scenario: story });
    await draftAndBack(recorder);
    await recorder.evaluate(() => { openARCameraView(); });
    await recorder.waitForURL(/scene-viewer\.html/, { timeout: 30_000 });
    await expect(recorder.locator('#back-btn')).toBeVisible({ timeout: 30_000 });
    await teacherEnds(hub);
    await reportHandedIn(hub, team, story);
    // Grading and the student's own page name the story, not its id.
    await expect(hub.locator('#mc-pending-submissions')).toContainText('Our own kitchen');
    await recorder.goto(`/student-progress.html?scenario=${story}`);
    await expect(recorder.locator('#chapter-list')).toContainText('Our own kitchen', { timeout: 30_000 });
});

test('a ready-made story that the teacher changed: from the class\'s first lesson the phones and the live page have their words', async ({ browser }) => {
    test.setTimeout(300_000);
    const place = 'The cooler of our own kitchen';
    await seedStory('hvac-refrigeration-01', (s) => {
        s.locations[0].name.en = place;
        const help = s.locations[0].writingTask.scaffolding.high;
        help.template = 'OUR OWN REPORT\n\n' + help.template;
    });
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 1b5');
    for (const page of [recorder, navigator]) await expect(page.locator('#location-name')).toHaveText(place);
    await writeDraft(recorder);
    await expect(recorder.locator('#structured-response')).toContainText('OUR OWN REPORT');
    await teamDraftHasAnswers(team);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect(recorder.locator('#location-name')).toHaveText(place);
    await hub.getByRole('button', { name: /Open live lesson/ }).click();
    await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
    await expect(hub.locator('#spatial-markers')).toContainText(place, { timeout: 45_000 });
});

test('the lesson\'s time runs out with the Recorder in the AR view: the phone goes back to the app and hands the drafted report in, once', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1b2');
    await draftAndBack(recorder);
    const ends = await timeIsUpIn(hub, 40, [recorder]);
    await intoAR(recorder);
    expect(Date.now(), 'the AR view opened in the lesson').toBeLessThan(ends);
    await hub.waitForTimeout(ends - Date.now());
    await hub.evaluate(() => lockClassSession({ silent: true }));   // as the hub's own timer does
    await recorder.waitForURL(/index\.html/, { timeout: 15_000 });
    await expect(recorder.locator('#session-expired-modal')).toBeVisible({ timeout: 20_000 });
    await reportHandedIn(hub, team);
});

test('browser Back from the AR view to Team Setup, then the end without Continue: the report is handed in once and stays submitted', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1c');
    await draftAndBack(recorder);
    await intoAR(recorder);
    await recorder.evaluate(() => { window.history.back(); });
    await recorder.waitForURL(/index\.html/, { timeout: 30_000 });
    // The student is back on Team Setup, offered "Continue where you left off", and does not press it.
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect(recorder.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 20_000 });
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    // A stray live-draft broadcast arrives seconds after the submit; the flag must outlast it.
    await recorder.waitForTimeout(6_000);
    expect((await emu.readDoc(`teamDrafts/${team.id}__hvac-refrigeration-01__loc0`)).submitted).toBe(true);
});

test('a reload of the writing page, then the end without Continue: the report is handed in once', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1d');
    await writeDraft(recorder);
    await teamDraftHasAnswers(team);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect(recorder.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 20_000 });
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
});

test('a reload, Continue and the Writing Task reopened with no edits: the answers stay, the team draft keeps them, and the end hands them in', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1e');
    await writeDraft(recorder);
    await teamDraftHasAnswers(team);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.locator('#writing-task-btn').click();
    await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
    const fields = recorder.locator('#structured-response input.template-field');
    await expect(fields.nth(2)).toHaveValue('6', { timeout: 15_000 });
    await expect(fields.nth(5)).toHaveValue('worn and torn');
    // Reopening alone sends nothing that could overwrite the saved work.
    await recorder.waitForTimeout(6_000);
    await teamDraftHasAnswers(team);
    expect(await recorder.evaluate(() => /worn and torn/.test(localStorage.getItem('marsvet-responses') || ''))).toBe(true);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
});

test('Tourism week 2: all 17 blanks, a reload, Continue and the report reopened with no edits keep every answer, and the end hands them in', async ({ browser }) => {
    test.setTimeout(300_000);
    const scen = 'tourism-02';
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1f',
        { subject: /Tourism & Hospitality/, track: 'tourism', scenario: scen });
    await writeDraft(recorder, { all: true });
    const fields = recorder.locator('#structured-response input.template-field');
    await expect(fields).toHaveCount(17);
    await teamDraftHasAnswers(team, scen);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.locator('#writing-task-btn').click();
    await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
    await expect(fields.nth(0)).toHaveValue('answer 1', { timeout: 15_000 });
    await expect(fields.nth(16)).toHaveValue('answer 17');
    await recorder.waitForTimeout(6_000);
    await teamDraftHasAnswers(team, scen);
    await teacherEnds(hub);
    await reportHandedIn(hub, team, scen);
});

// Four learners, as in Codex's classroom runs: Recorder, Navigator, Narrator,
// Critic, each on their own phone, all on Station 1 of the lesson.
const FOUR = [1, 2, 3, 4].map((i) => ({
    uid: `flow-student-${i}`, email: `student${i}@example.test`, password: `student-pass-${i}`, name: `Student ${i}`,
}));
const FOUR_ROLES = ['recorder', 'navigator', 'narrator', 'critic'];

async function lessonOfFour(browser, className, scenario) {
    const { hub, pages, team } = await setupOfFour(browser, className, scenario);
    for (const page of pages) {
        await page.locator('#start-btn').click();
        await expect(page.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    }
    return { hub, pages, team };
}

/** The lesson started and the four on Team Setup, each holding their own role. */
async function setupOfFour(browser, className, scenario = 'tourism-02') {
    await seedTeacher(TEACHER);
    await seedStudents(FOUR);
    const hub = await teacherSignIn(await emulatorContext(browser, { viewport: { width: 1380, height: 1000 } }), TEACHER);
    await newClass(hub, className, { subject: /Tourism & Hospitality/, track: 'tourism' });
    await classTab(hub, 'Teams').click();
    const teamsPane = hub.locator('#mc-sub-teams');
    await expect(teamsPane.getByRole('button', { name: 'Create Teams' })).toBeVisible({ timeout: 20_000 });
    await hub.waitForFunction(() => !!window.__mcTeamsHydrated && window.__mcTeamsHydrating === null, null, { timeout: 20_000 });
    await teamsPane.locator('#tm-team-count').fill('1');
    await teamsPane.getByRole('button', { name: 'Create Teams' }).click();
    await hub.getByRole('dialog').filter({ hasText: 'Created 1 team.' }).getByRole('button', { name: 'OK', exact: true }).click();
    const roster = hub.locator('#mc-student-roster-container');
    await expect(roster).toContainText('Students: 4 · In teams: 0 · Waiting: 4', { timeout: 20_000 });
    const first = roster.getByLabel(`Team for ${FOUR[0].name} (${FOUR[0].email})`);
    const teamName = (await first.locator('option').allTextContents()).filter((t) => t !== '— Unassigned —')[0];
    for (let i = 0; i < FOUR.length; i++) {
        await roster.getByLabel(`Team for ${FOUR[i].name} (${FOUR[i].email})`).selectOption({ label: teamName });
        await expect(roster).toContainText(`Students: 4 · In teams: ${i + 1}`, { timeout: 15_000 });
    }
    const team = (await emu.listDocs('teams'))[0];
    await classTab(hub, 'Session').click();
    await hub.locator('#mc-session-scenario-select').selectOption(scenario);
    await hub.getByRole('button', { name: /Start Session/ }).click();
    await expect(hub.locator('#mc-session-message')).toHaveText('Session started — students join automatically.', { timeout: 20_000 });

    const phone = { viewport: { width: 412, height: 915 } };
    const pages = [];
    for (let i = 0; i < FOUR.length; i++) {
        const page = await studentSignIn(await emulatorContext(browser, phone), FOUR[i]);
        await expect(page.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
        if (i === 0) {
            await page.locator('#size-options').getByText('4 Students (Standard)').click();
            await page.getByRole('button', { name: 'Create Team & Join as Captain' }).click();
        }
        await expect.poll(() => page.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
        await page.locator('#role-select').selectOption(FOUR_ROLES[i]);
        await expect(page.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
        pages.push(page);
    }
    const ids = [];
    for (const page of pages) ids.push(await page.evaluate(() => app.studentId));
    await expect.poll(async () => claimsOf(team), { timeout: 20_000 })
        .toEqual(Object.fromEntries(FOUR_ROLES.map((r, i) => [r, ids[i]]).sort()));
    return { hub, pages, team, ids };
}

/** This week's role claims of the team: role → S###. */
async function claimsOf(team) {
    const docs = (await emu.listDocs('roleRotationHistory')).filter((d) => String(d.id || '').startsWith(team.id + '_w'));
    const roles = {};
    for (const d of docs) Object.assign(roles, d.roles || {});
    return Object.fromEntries(Object.entries(roles).filter(([, v]) => !!v).sort());
}

/** The team record's members: S### → role (null for none). */
async function memberRolesOf(team) {
    const t = await emu.readDoc(`teams/${team.id}`);
    return Object.fromEntries(((t && t.members) || []).map((m) => [m.id, m.role || null]).sort());
}

/** What a page shows: its picker's value, and whether Start is on. */
async function shown(page) {
    return {
        role: await page.locator('#role-select').inputValue(),
        start: await page.locator('#start-btn').isEnabled(),
    };
}

test('four learners, Tourism week 2: the Recorder reloads the full report, presses Continue and reopens it with no edits; no answer is lost or overwritten, and the end hands them in', async ({ browser }) => {
    test.setTimeout(420_000);
    const scen = 'tourism-02';
    const { hub, pages, team } = await lessonOfFour(browser, 'Flow 1g', scen);
    const [recorder, ...peers] = pages;
    for (const peer of peers) {
        await peer.locator('#writing-task-btn').click();
        await expect(peer.locator('#writing-screen')).toHaveClass(/active/);
    }
    await writeDraft(recorder, { all: true });
    const fields = recorder.locator('#structured-response input.template-field');
    await expect(fields).toHaveCount(17);
    await teamDraftHasAnswers(team, scen);
    for (const peer of peers) {
        await expect(peer.locator('#structured-response input.template-field').nth(16)).toHaveValue('answer 17', { timeout: 20_000 });
    }
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.locator('#writing-task-btn').click();
    await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
    await expect(fields.nth(0)).toHaveValue('answer 1', { timeout: 15_000 });
    await expect(fields.nth(16)).toHaveValue('answer 17');
    await recorder.waitForTimeout(6_000);
    await teamDraftHasAnswers(team, scen);
    await teacherEnds(hub);
    await reportHandedIn(hub, team, scen);
});

test('a reload of the writing page and Continue, then the end with the Recorder on the station: the report is handed in once', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 1h');
    await writeDraft(recorder);
    await teamDraftHasAnswers(team);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
});

for (const [label, ownCopy] of [
    ['lost', () => localStorage.removeItem('marsvet-responses')],
    ['saved blank', () => {
        const all = JSON.parse(localStorage.getItem('marsvet-responses') || '{}');
        const scen = all['hvac-refrigeration-01'] || {};
        const st = scen['hvac-refrigeration-01-loc0__structured'];
        scen['hvac-refrigeration-01-loc0__structured'] = { ...st, fields: st.fields.map(() => ''), checks: st.checks.map(() => false) };
        scen['hvac-refrigeration-01-loc0'] = '';
        localStorage.setItem('marsvet-responses', JSON.stringify(all));
    }],
]) {
    test(`the Recorder's own copy of the report ${label} before a reload: reopening puts the team's answers back, sends nothing blank, and the end hands them in`, async ({ browser }) => {
        test.setTimeout(300_000);
        const { hub, recorder, team } = await lessonOnStation(browser, `Flow 1i ${label}`);
        await writeDraft(recorder);
        await teamDraftHasAnswers(team);
        // Back to the station first, so nothing queued on the writing page
        // saves over the change below.
        await recorder.locator('#writing-screen .back-btn').click();
        await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
        await recorder.evaluate(ownCopy);
        await recorder.reload();
        await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
        await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
        await recorder.locator('#writing-task-btn').click();
        await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
        const fields = recorder.locator('#structured-response input.template-field');
        await expect(fields.nth(5)).toHaveValue('worn and torn', { timeout: 15_000 });
        await expect(fields.nth(2)).toHaveValue('6');
        await recorder.waitForTimeout(6_000);
        await teamDraftHasAnswers(team);
        await teacherEnds(hub);
        await reportHandedIn(hub, team);
    });

    test(`the Recorder's own copy of the report ${label} before a reload: Continue, then the end without reopening the report, hands in the team's answers`, async ({ browser }) => {
        test.setTimeout(300_000);
        const { hub, recorder, team } = await lessonOnStation(browser, `Flow 1j ${label}`);
        await writeDraft(recorder);
        await teamDraftHasAnswers(team);
        await recorder.locator('#writing-screen .back-btn').click();
        await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
        await recorder.evaluate(ownCopy);
        await recorder.reload();
        await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
        await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
        await expect.poll(() => recorder.evaluate(() => /worn and torn/.test(localStorage.getItem('marsvet-responses') || '')),
            { timeout: 15_000, message: 'the team\'s answers are back on the phone' }).toBe(true);
        await teacherEnds(hub);
        await reportHandedIn(hub, team);
    });
}

// ─── 1c. Role claims on Team Setup (Codex QA on 81b3c3d) ────────────────────

test('a contested seat: the Navigator lets it go, two teammates pick it at once; one gets it, the other keeps their own role on screen with Start on', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow R1');
    const [rec, nav, nar] = pages;
    await nav.locator('#role-select').selectOption('');
    await expect.poll(async () => (await claimsOf(team)).navigator || null, { timeout: 20_000 }).toBe(null);
    await Promise.all([rec.locator('#role-select').selectOption('navigator'), nar.locator('#role-select').selectOption('navigator')]);
    await expect.poll(async () => {
        const c = await claimsOf(team);
        return c.navigator === ids[0] || c.navigator === ids[2];
    }, { timeout: 20_000 }).toBe(true);
    const claims = await claimsOf(team);
    const winner = claims.navigator === ids[0] ? 0 : 2;
    const loser = winner === 0 ? 2 : 0;
    const loserRole = loser === 0 ? 'recorder' : 'narrator';
    expect(claims[loserRole]).toBe(ids[loser]);
    await expect.poll(() => shown(pages[loser]), { timeout: 10_000 }).toEqual({ role: loserRole, start: true });
    await expect.poll(() => shown(pages[winner]), { timeout: 10_000 }).toEqual({ role: 'navigator', start: true });
    await expect.poll(() => memberRolesOf(team), { timeout: 15_000 }).toMatchObject({
        [ids[winner]]: 'navigator', [ids[loser]]: loserRole,
    });
});

test('all four clear and pick their roles again fast: each Start is on only with a claim, and the team entry follows the claims', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow R2');
    await Promise.all(pages.map(async (p, i) => {
        await p.locator('#role-select').selectOption('');
        await p.waitForTimeout(70);
        await p.locator('#role-select').selectOption(FOUR_ROLES[i]);
    }));
    const want = Object.fromEntries(FOUR_ROLES.map((r, i) => [r, ids[i]]).sort());
    await expect.poll(() => claimsOf(team), { timeout: 20_000 }).toEqual(want);
    for (let i = 0; i < 4; i++) await expect.poll(() => shown(pages[i]), { timeout: 15_000 }).toEqual({ role: FOUR_ROLES[i], start: true });
    await expect.poll(() => memberRolesOf(team), { timeout: 15_000 })
        .toEqual(Object.fromEntries(ids.map((id, i) => [id, FOUR_ROLES[i]]).sort()));

    // Clear only: no claims, no Start, no roles in the team entry.
    for (const p of pages) await p.locator('#role-select').selectOption('');
    await expect.poll(() => claimsOf(team), { timeout: 20_000 }).toEqual({});
    await pages[0].waitForTimeout(3_000);
    for (const p of pages) await expect.poll(() => shown(p), { timeout: 15_000 }).toEqual({ role: '', start: false });
    await expect.poll(() => memberRolesOf(team), { timeout: 15_000 })
        .toEqual(Object.fromEntries(ids.map((id) => [id, null]).sort()));

    // The fourth takes the Recorder: one Recorder, in the claims and the team entry.
    await pages[3].locator('#role-select').selectOption('recorder');
    await expect.poll(() => claimsOf(team), { timeout: 20_000 }).toEqual({ recorder: ids[3] });
    await expect.poll(() => memberRolesOf(team), { timeout: 15_000 })
        .toEqual(Object.fromEntries(ids.map((id, i) => [id, i === 3 ? 'recorder' : null]).sort()));
    await expect.poll(() => shown(pages[0]), { timeout: 10_000 }).toEqual({ role: '', start: false });
});

test('one student in two tabs: a role changed in one tab is the role in the other; Start in both enters one role, never two', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow R3');
    const [tab1, nav] = pages;
    const tab2 = await tab1.context().newPage();
    await tab2.goto('/index.html');
    await expect(tab2.locator('#verified-team-name')).toHaveText(team.name, { timeout: 30_000 });
    await expect.poll(() => tab2.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await nav.locator('#role-select').selectOption('');
    await expect.poll(async () => (await claimsOf(team)).navigator || null, { timeout: 20_000 }).toBe(null);
    await tab2.locator('#role-select').selectOption('navigator');
    await expect.poll(() => claimsOf(team), { timeout: 20_000 })
        .toEqual({ critic: ids[3], narrator: ids[2], navigator: ids[0] });
    // The stale tab follows the record: no Recorder with Start on.
    await expect.poll(() => shown(tab1), { timeout: 15_000 }).toEqual({ role: 'navigator', start: true });
    for (const tab of [tab1, tab2]) {
        await tab.locator('#start-btn').click();
        await expect(tab.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    }
    expect(await tab1.evaluate(() => app.currentRole)).toBe('navigator');
    expect(await tab2.evaluate(() => app.currentRole)).toBe('navigator');
    await expect.poll(async () => (await emu.listDocs('events'))
        .filter((e) => e.eventType === 'session_start' && e.studentId === ids[0])
        .map((e) => (e.data || {}).role || e.role).filter(Boolean)
        .every((r) => r === 'navigator'), { timeout: 15_000 }).toBe(true);
    expect((await claimsOf(team)).recorder || null).toBe(null);
});

// ─── 1d. Codex QA on 9a5aa64 ─────────────────────────────────────────────────

const TOURISM = { subject: /Tourism & Hospitality/, track: 'tourism', scenario: 'tourism-02' };
const hasLocal = (page, text) => page.evaluate((t) => (localStorage.getItem('marsvet-responses') || '').includes(t), text);
const draftText = async (team, scen) => String(((await emu.readDoc(`teamDrafts/${team.id}__${scen}__loc0`)) || {}).text || '');
const eventsAt = async (type, loc = 0) => (await emu.listDocs('events'))
    .filter((e) => e.eventType === type && (e.data || {}).locationIndex === loc);

/** All of Station 1's blanks, answered at once, with no wait for the phone's own save. */
async function fillAllNow(recorder) {
    await recorder.locator('#writing-task-btn').click();
    await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
    const fields = recorder.locator('#structured-response input.template-field');
    const n = await fields.count();
    for (let i = 0; i < n; i++) await fields.nth(i).fill(i === 5 ? 'worn and torn' : `answer ${i + 1}`);
    await fields.nth(n - 1).blur();
    return fields;
}

/** The Grading card holds the exact answers. */
async function gradedWith(hub, team, present, absent = []) {
    const card = hub.locator('#mc-pending-submissions > div', { hasText: team.name });
    for (const t of present) await expect(card.locator('.mc-grading-report')).toContainText(t);
    for (const t of absent) await expect(card.locator('.mc-grading-report')).not.toContainText(t);
}

test('finding 1: a reload right after the last answer, then the end on Team Setup without Continue: the phone kept its copy and the report is handed in', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2a', TOURISM);
    await fillAllNow(recorder);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect(recorder.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 20_000 });
    expect(await hasLocal(recorder, 'answer 17'), 'the phone saved its copy as the page went').toBe(true);
    await teacherEnds(hub);
    await reportHandedIn(hub, team, 'tourism-02');
    await gradedWith(hub, team, ['answer 17']);
});

test('finding 1: the phone has no copy at all on Team Setup: the end without Continue hands in the team\'s draft', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2b', TOURISM);
    await writeDraft(recorder, { all: true });
    await teamDraftHasAnswers(team, 'tourism-02');
    await recorder.locator('#writing-screen .back-btn').click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
    await recorder.evaluate(() => localStorage.removeItem('marsvet-responses'));
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect.poll(() => hasLocal(recorder, 'answer 17'), { timeout: 15_000, message: 'the team\'s draft is back on the phone' }).toBe(true);
    await teacherEnds(hub);
    await reportHandedIn(hub, team, 'tourism-02');
    await gradedWith(hub, team, ['answer 17']);
});

for (const where of ['Team Setup', 'the station page', 'the reopened report']) {
    test(`finding 2: an edit after the phone's last save, and a reload before its next, then the end from ${where}: the newer answer is handed in`, async ({ browser }) => {
        test.setTimeout(300_000);
        const scen = 'tourism-02';
        const { hub, recorder, team } = await lessonOnStation(browser, `Flow 2c ${where}`, TOURISM);
        const fields = await (async () => { await writeDraft(recorder, { all: true }); return recorder.locator('#structured-response input.template-field'); })();
        await fields.nth(16).fill('Revised register');
        await fields.nth(16).blur();
        await expect.poll(() => draftText(team, scen), { timeout: 20_000 }).toContain('Revised register');
        // As a reload inside the second before the phone's next save: that save never runs.
        await recorder.evaluate(() => { clearTimeout(app._structuredAutosaveTimer); app._structuredAutosaveTimer = null; });
        expect(await hasLocal(recorder, 'Revised register'), 'the phone holds the version before the edit').toBe(false);
        await recorder.reload();
        await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
        if (where !== 'Team Setup') {
            await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
            await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
        }
        if (where === 'the reopened report') {
            await recorder.locator('#writing-task-btn').click();
            await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
            await expect(fields.nth(16)).toHaveValue('Revised register', { timeout: 15_000 });
            await recorder.waitForTimeout(6_000);
            expect(await draftText(team, scen), 'reopening sent nothing older').toContain('Revised register');
        }
        await expect.poll(() => hasLocal(recorder, 'Revised register'), { timeout: 15_000 }).toBe(true);
        await teacherEnds(hub);
        await reportHandedIn(hub, team, scen);
        await gradedWith(hub, team, ['Revised register'], ['answer 17']);
    });
}

for (const [what, clear, kept] of [
    ['every answer', (n) => [...Array(n).keys()], []],
    ['the last answer', (n) => [n - 1], ['worn and torn', 'answer 16']],
]) {
    test(`finding 2: ${what} taken out after the phone's last save, and a reload before its next: the deletion is what stands at the end`, async ({ browser }) => {
        test.setTimeout(300_000);
        const scen = 'tourism-02';
        const { hub, recorder, team } = await lessonOnStation(browser, `Flow 2k ${what}`, TOURISM);
        await writeDraft(recorder, { all: true });
        const fields = recorder.locator('#structured-response input.template-field');
        const n = await fields.count();
        for (const i of clear(n)) await fields.nth(i).fill('');
        await fields.nth(n - 1).blur();
        await expect.poll(async () => ((await emu.readDoc(`teamDrafts/${team.id}__${scen}__loc0`)) || {}).fields?.[n - 1] ?? null,
            { timeout: 20_000 }).toBe('');
        await recorder.evaluate(() => { clearTimeout(app._structuredAutosaveTimer); app._structuredAutosaveTimer = null; });
        expect(await hasLocal(recorder, 'answer 17'), 'the phone holds the version before the deletion').toBe(true);
        await recorder.reload();
        await recorder.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 30_000 });
        await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
        await recorder.locator('#writing-task-btn').click();
        await expect(recorder.locator('#writing-screen')).toHaveClass(/active/);
        await expect(fields.nth(n - 1)).toHaveValue('', { timeout: 15_000 });
        await recorder.waitForTimeout(6_000);
        expect(await draftText(team, scen), 'reopening sent nothing older').not.toContain('answer 17');
        await teacherEnds(hub);
        if (kept.length) {
            await reportHandedIn(hub, team, scen);
            await gradedWith(hub, team, kept, ['answer 17']);
        } else {
            const recorderId = await recorder.evaluate(() => (window.LA && LA.participantId) || null);
            await expect.poll(async () => (await eventsAt('session_expired_no_submission')).filter((e) => e.participantId === recorderId).length,
                { timeout: 30_000 }).toBe(1);
            expect((await eventsAt('writing_submission')).length).toBe(0);
        }
    });
}

test('finding 3: one Recorder on the writing page in two tabs: the end hands the report in once, one writing_submission and one location_consensus', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2d');
    await writeDraft(recorder);
    const tabB = await recorder.context().newPage();
    await tabB.goto('/index.html');
    await tabB.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 30_000 });
    await expect(tabB.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await tabB.locator('#writing-task-btn').click();
    await expect(tabB.locator('#writing-screen')).toHaveClass(/active/);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    await recorder.waitForTimeout(4_000);
    expect((await eventsAt('writing_submission')).length).toBe(1);
    expect((await eventsAt('location_consensus')).length).toBe(1);
});

test('finding 3: one tab on the report\'s review, one on Team Setup: the end logs one submission and no no-submission for the station', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2e');
    await writeDraft(recorder);
    const tabB = await recorder.context().newPage();
    await tabB.goto('/index.html');
    await expect(tabB.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 30_000 });
    await recorder.bringToFront();
    // Submit's review, as the Recorder's Submit opens it (the button waits on
    // the station's observations, which the test does not walk).
    await recorder.evaluate(() => { window.app.submitWritingTask(); });
    await expect(recorder.locator('.ms-submit-review')).toBeVisible({ timeout: 15_000 });
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    await recorder.waitForTimeout(4_000);
    expect((await eventsAt('writing_submission')).length).toBe(1);
    // The Navigator's phone logs its own no-submission, as every non-writing phone does;
    // none comes from the Recorder, whose report was handed in.
    const recorderId = await recorder.evaluate(() => (window.LA && LA.participantId) || null);
    expect((await eventsAt('session_expired_no_submission')).filter((e) => e.participantId === recorderId).length).toBe(0);
});

test('finding 4: one student in the lesson as the Recorder takes the Navigator in a second tab: the first tab leaves the lesson', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow 2f');
    const [tab1, nav, nar] = pages;
    const tab2 = await tab1.context().newPage();
    await tab2.goto('/index.html');
    await expect.poll(() => tab2.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await tab1.locator('#start-btn').click();
    await expect(tab1.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await nav.locator('#role-select').selectOption('');
    await expect.poll(async () => (await claimsOf(team)).navigator || null, { timeout: 20_000 }).toBe(null);
    await tab2.locator('#role-select').selectOption('navigator');
    await expect.poll(async () => (await claimsOf(team)).navigator, { timeout: 20_000 }).toBe(ids[0]);
    await expect(tab1.locator('#landing-screen')).toHaveClass(/active/, { timeout: 15_000 });
    await expect(tab1.getByRole('dialog').filter({ hasText: 'Role changed' })).toBeVisible();
    expect(await tab1.evaluate(() => app.currentRole)).toBe('navigator');
    await tab2.locator('#start-btn').click();
    await expect(tab2.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    // Another learner takes the Recorder: the first tab stays out of the lesson.
    await nar.locator('#role-select').selectOption('recorder');
    await expect.poll(async () => (await claimsOf(team)).recorder, { timeout: 20_000 }).toBe(ids[2]);
    await expect(tab1.locator('#ar-screen')).not.toHaveClass(/active/);
});

// The first reservation of the Recorder's id waits 12.8 s, as Codex's slowId did:
// the join goes on with a provisional id, and the final one arrives later.
const SLOW_FIRST_RESERVATION = () => {
    let wrapped = false;
    let held;
    Object.defineProperty(window, 'PseudonymisedIds', {
        configurable: true,
        get() { return held; },
        set(v) {
            held = v;
            if (wrapped || !v || typeof v.reserveStudentId !== 'function') return;
            wrapped = true;
            const reserved = () => { try { return !!JSON.parse(localStorage.getItem('marsvet_pseudonymised_ids') || '{}').reservedStudentId; } catch (e) { return false; } };
            if (reserved()) return;
            // Both the join and the background upgrade reserve through it.
            const orig = v.reserveStudentId.bind(v);
            let first = true;
            v.reserveStudentId = (...a) => {
                if (!first) return orig(...a);
                first = false;
                return new Promise((r) => setTimeout(r, 12800)).then(() => orig(...a));
            };
        },
    });
};

test('finding 5: a Recorder whose final id is reserved after the join keeps the seat through a reload, and Continue enters the lesson', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2g', { recorderInit: SLOW_FIRST_RESERVATION });
    const published = await recorder.evaluate(() => app.studentId);
    expect(published, 'the join went on with a provisional id').toMatch(/-/);
    await writeDraft(recorder);
    await expect.poll(() => recorder.evaluate(() => localStorage.getItem('marsvet-student-id')), { timeout: 30_000 })
        .toMatch(/^S\d{3}$/);
    await recorder.reload();
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect.poll(() => recorder.evaluate(() => app.studentId), { timeout: 20_000 }).toBe(published);
    await expect.poll(() => shown(recorder), { timeout: 20_000 }).toEqual({ role: 'recorder', start: true });
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    expect((await claimsOf(team)).recorder).toBe(published);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
});

test('finding 7: a reload during the teacher\'s pause keeps the pause screen; Unlock goes on, and End is the end', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, navigator } = await lessonOnStation(browser, 'Flow 2h');
    await writeDraft(recorder);
    await hub.getByRole('button', { name: /Open live lesson/ }).click();
    await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
    await expect(hub.locator('#lock-session-btn')).toBeVisible({ timeout: 30_000 });
    await hub.locator('#lock-session-btn').click();
    await hub.getByRole('dialog', { name: 'Lock the session?' }).getByRole('button', { name: 'Lock', exact: true }).click();
    const paused = (p) => p.locator('#session-expired-modal[data-kind="paused"]');
    await expect(paused(navigator)).toBeVisible({ timeout: 20_000 });
    await navigator.reload();
    await expect(paused(navigator)).toBeVisible({ timeout: 20_000 });
    await expect(navigator.getByText('Session Complete')).toHaveCount(0);
    await expect(navigator.getByText('See my work')).toHaveCount(0);
    await expect(hub.locator('#unlock-session-btn')).toBeVisible({ timeout: 20_000 });
    await hub.locator('#unlock-session-btn').click();
    await expect(paused(navigator)).toHaveCount(0, { timeout: 30_000 });
    await hub.locator('#end-session-btn').click();
    await hub.getByRole('dialog', { name: 'End the session?' }).getByRole('button', { name: 'End session', exact: true }).click();
    await expect(hub.locator('#end-summary')).toBeVisible({ timeout: 20_000 });
    await expect(navigator.locator('#session-expired-modal')).toBeVisible({ timeout: 30_000 });
    await navigator.reload();
    await expect(navigator.locator('#session-expired-modal')).toBeVisible({ timeout: 20_000 });
    await expect(paused(navigator)).toHaveCount(0);
});

test('a lesson paused and never unlocked: when its time is up, the report is handed in, once', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 2h2');
    await writeDraft(recorder);
    const ends = await timeIsUpIn(hub, 30, [recorder, navigator]);
    // The teacher's own Lock. The silent one is the lock at the end of the time, and before that end it is refused.
    const locked = hub.evaluate(() => lockClassSession());
    await hub.getByRole('dialog', { name: 'Lock the session now?' }).getByRole('button', { name: 'Lock', exact: true }).click();
    await locked;
    const paused = (p) => p.locator('#session-expired-modal[data-kind="paused"]');
    for (const p of [recorder, navigator]) await expect(paused(p)).toBeVisible({ timeout: 20_000 });
    expect((await emu.listDocs('events')).filter((e) => e.eventType === 'writing_submission'), 'a pause hands nothing in').toHaveLength(0);
    for (const p of [recorder, navigator]) await expect(paused(p)).toHaveCount(0, { timeout: 60_000 });
    expect(Date.now(), 'the pause lasted as long as the lesson').toBeGreaterThanOrEqual(ends);
    for (const p of [recorder, navigator]) await expect(p.locator('#session-expired-modal')).toBeVisible();
    await reportHandedIn(hub, team);
});

// A class of two hours: the end of the first lesson hands in what the Recorder
// had drafted, and the next lesson goes on with the same scenario. What was
// added there reached neither the teammates nor the teacher unless the Recorder
// pressed Submit.
test('a class goes on with the scenario in a second lesson, and a third on a phone opened anew: what the Recorder adds reaches the Navigator, and each end hands the whole report in', async ({ browser }) => {
    test.setTimeout(420_000);
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 2j');
    const fields = (page) => page.locator('#structured-response input.template-field');
    await writeDraft(recorder);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);

    await startNextLesson(hub, [recorder, navigator]);
    for (const page of [navigator, recorder]) {
        await page.locator('#writing-task-btn').click();
        await expect(page.locator('#writing-screen')).toHaveClass(/active/);
    }
    await expect(fields(recorder).nth(5)).toHaveValue('worn and torn');
    await fields(recorder).nth(3).fill('from the second lesson');
    await expect(fields(navigator).nth(3)).toHaveValue('from the second lesson', { timeout: 20_000 });
    await expect(fields(navigator).nth(5)).toHaveValue('worn and torn');
    await teacherEnds(hub);
    await reportHandedIn(hub, team, 'hvac-refrigeration-01', 2);
    await gradedWith(hub, team, ['from the second lesson']);

    await recorder.reload();
    await startNextLesson(hub, [recorder, navigator]);
    await recorder.locator('#writing-task-btn').click();
    await expect(fields(recorder).nth(3)).toHaveValue('from the second lesson');
    await fields(recorder).nth(4).fill('from the third lesson');
    await recorder.locator('#writing-screen .back-btn').click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
    await teacherEnds(hub);
    await reportHandedIn(hub, team, 'hvac-refrigeration-01', 3);
    await gradedWith(hub, team, ['from the second lesson', 'from the third lesson']);
});

// The same a week later, with the Recorder on another device (a school's
// tablets) and the last to come, and away in the third lesson, so that a teammate
// writes. The form came up blank, and the first answer typed there replaced the
// team's report; the pen passed to the teammate before the Recorder was in; and
// the end moved a teammate's phone on to the next station.
test('the second lesson on another tablet, and a third with the Recorder away: whoever writes finds the team\'s answers, and each end hands the whole report in', async ({ browser }) => {
    test.setTimeout(420_000);
    const scen = 'hvac-refrigeration-01';
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 2k');
    const fields = (page) => page.locator('#structured-response input.template-field');
    const openReport = async (page) => {
        await page.locator('#writing-task-btn').click();
        await expect(page.locator('#writing-screen')).toHaveClass(/active/);
        await expect(fields(page).nth(0)).toHaveValue('answer 1', { timeout: 20_000 });
        await expect(fields(page).nth(5)).toHaveValue('worn and torn');
    };
    await writeDraft(recorder, { all: true });
    const first = await lessonSeat(recorder, team, scen);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    await recorder.context().close();

    // The Navigator holds the seat at the end of the first lesson.
    const week = Date.now() - 7 * 24 * 3600 * 1000;
    await emu.setDoc(first, { teamId: team.id, scenarioId: scen, firstAt: new Date(week),
        beats: { navigator: new Date(week) }, seats: { 0: { role: 'navigator', reason: 'absent', at: new Date(week + 120000) } }, newSeat: '0' });
    await navigator.reload();
    const tablet = await studentSignIn(await emulatorContext(browser, { viewport: { width: 820, height: 1180 } }), STUDENTS[0]);
    await expect(tablet.locator('#role-select')).toHaveValue('recorder', { timeout: 30_000 });
    await startNextLesson(hub, [navigator]);
    await openReport(navigator);
    await expect(fields(navigator).first()).not.toBeEditable();
    await navigator.waitForTimeout(3_000);
    await expect(tablet.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
    await tablet.locator('#start-btn').click();
    await expect(tablet.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    // Its report is with the teacher: both can go on to Station 2.
    for (const page of [tablet, navigator]) await expect(page.locator('#next-location-btn')).toBeEnabled({ timeout: 20_000 });
    await openReport(tablet);
    await fields(tablet).nth(3).fill('from the second lesson');
    await expect(fields(navigator).nth(3)).toHaveValue('from the second lesson', { timeout: 20_000 });
    await expect(fields(navigator).nth(0)).toHaveValue('answer 1');
    await teacherEnds(hub);
    await reportHandedIn(hub, team, scen, 2);
    await gradedWith(hub, team, ['answer 1', 'from the second lesson']);

    await tablet.context().close();
    await startNextLesson(hub, [navigator]);
    // Shorten the wait on the phone and give this lesson 120 s of silence.
    const third = await lessonSeat(navigator, team, scen);
    const record = await emu.readDoc(third);
    expect(record.seats).toBeUndefined();
    await emu.setDoc(third, { ...record, firstAt: new Date(Date.now() - 120000) });
    await navigator.evaluate(() => { window.DecisionSystem = { RECORDER_QUIET_MS: 1_000 }; });
    await openReport(navigator);
    await expect(navigator.locator('#writing-seat-note')).toBeVisible({ timeout: 40_000 });
    await expect(fields(navigator).nth(3)).toHaveValue('from the second lesson');
    await fields(navigator).nth(4).fill('from the third lesson');
    await teacherEnds(hub);
    await reportHandedIn(hub, team, scen, 3);
    await gradedWith(hub, team, ['answer 1', 'from the second lesson', 'from the third lesson']);
});

// A report the team sent itself is final once its Undo has passed, and the
// server keeps it as it was. In a second lesson its page opened for typing all
// the same, which reached nobody, and the same student on another tablet
// recorded the report a second time.
test('a report the team sent itself is closed in a second lesson: there to read, on the phone and on another tablet, and recorded once', async ({ browser }) => {
    test.setTimeout(420_000);
    const scen = 'hvac-refrigeration-01';
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 2l');
    const readsTheReport = async (page) => {
        await page.locator('#writing-task-btn').click();
        await expect(page.locator('#writing-role-gate')).toHaveText('Your team has sent the report.', { timeout: 20_000 });
        const field = page.locator('#structured-response input.template-field').nth(3);
        await expect(field).toHaveValue('answer 4', { timeout: 20_000 });
        await expect(field).toHaveJSProperty('readOnly', true);
        await expect(page.locator('#submit-btn')).toHaveText(/Continue/);
    };
    await writeDraft(recorder, { all: true });
    await recorder.locator('#submit-btn').click();
    await recorder.locator('.ms-submit-review').getByRole('button', { name: 'Submit response', exact: true }).click();
    await expect.poll(async () => ((await emu.readDoc(`pendingSubmissions/${team.id}__${scen}__loc0`)) || {}).status,
        { timeout: 60_000 }).toBe('final');
    await teacherEnds(hub);
    await reportHandedIn(hub, team);

    await startNextLesson(hub, [recorder, navigator]);
    await recorder.reload();
    await recorder.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    for (const page of [recorder, navigator]) await readsTheReport(page);
    await recorder.locator('#submit-btn').click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/);
    expect(await recorder.evaluate(() => app.currentLocationIndex), 'on to Station 2').toBe(1);
    await recorder.context().close();

    const tablet = await studentSignIn(await emulatorContext(browser, { viewport: { width: 820, height: 1180 } }), STUDENTS[0]);
    await expect(tablet.locator('#role-select')).toHaveValue('recorder', { timeout: 30_000 });
    await expect(tablet.locator('#start-btn')).toBeEnabled({ timeout: 20_000 });
    await tablet.locator('#start-btn').click();
    await expect(tablet.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await readsTheReport(tablet);
    await teacherEnds(hub);
    await expect(tablet.locator('#session-expired-modal')).toBeVisible({ timeout: 30_000 });
    await tablet.waitForTimeout(3_000);
    await reportHandedIn(hub, team);
    expect(await draftText(team, scen), 'the team has it as it was sent').toMatch(/answer 4/);
    await gradedWith(hub, team, ['answer 4']);
});

/**
 * The Recorder has sent nothing for the whole wait: the seat passes to the teammate, who writes. The wait is
 * short on both phones, as each goes by it: the Recorder's knows that it was away long enough to lose the seat.
 */
async function seatPassesTo(teammate, recorder, team, scen) {
    const path = await lessonSeat(teammate, team, scen);
    for (const phone of [teammate, recorder]) {
        await phone.evaluate(() => { window.DecisionSystem = { ...(window.DecisionSystem || {}), RECORDER_QUIET_MS: 1000 }; });
    }
    const seat = await emu.readDoc(path);
    const earlier = (v) => new Date(Date.parse(v) - 130_000);
    await emu.setDoc(path, {
        ...seat, firstAt: earlier(seat.firstAt),
        beats: Object.fromEntries(Object.entries(seat.beats).map(([role, at]) => [role, role === 'recorder' ? earlier(at) : new Date(at)])),
    });
    await expect(teammate.locator('#submit-btn')).toHaveText(/Submit Response/, { timeout: 40_000 });
}

/** The Recorder sends the whole report but one blank with no connection; the teammate takes the seat and fills that one in. */
async function sentOffline(browser, name) {
    const scen = 'hvac-refrigeration-01';
    const lesson = await lessonOnStation(browser, name);
    const { recorder, navigator, team } = lesson;
    const blanks = (page) => page.locator('#structured-response input.template-field');
    await writeDraft(recorder);
    await teamDraftHasAnswers(team);
    await navigator.locator('#writing-task-btn').click();
    await expect(blanks(navigator).nth(2)).toHaveValue('6', { timeout: 20_000 });
    await recorder.context().setOffline(true);
    for (let i = 0; i < await blanks(recorder).count(); i++) if (![5, 7].includes(i)) await blanks(recorder).nth(i).fill(`answer ${i + 1}`);
    await recorder.locator('#submit-btn').click();
    await recorder.locator('.ms-submit-review button').filter({ hasText: /Submit response|Send anyway/ }).first().click();
    await seatPassesTo(navigator, recorder, team, scen);
    await blanks(navigator).nth(7).fill('seen by the teammate');
    await expect.poll(() => draftText(team, scen), { timeout: 20_000 }).toMatch(/seen by the teammate/);
    return { ...lesson, blanks, scen };
}

test('a report sent with no connection stays the team\'s though a teammate took the seat meanwhile; Undo keeps what the teammate wrote', async ({ browser }) => {
    test.setTimeout(420_000);
    const { hub, recorder, navigator, team, blanks, scen } = await sentOffline(browser, 'Flow 2m');
    await recorder.context().setOffline(false);
    await expect(navigator.locator('#writing-role-gate')).toHaveText('Your team has sent the report.', { timeout: 40_000 });
    await expect(blanks(navigator).nth(3)).toHaveValue('answer 4');
    await expect(blanks(navigator).nth(3)).toHaveJSProperty('readOnly', true);
    const own = navigator.locator('#writing-own-answers');
    await expect(own).toContainText('The Recorder had already sent the report.');
    await expect(own).toContainText('seen by the teammate');
    expect((await emu.readDoc(`pendingSubmissions/${team.id}__${scen}__loc0`)).status, 'the team has its time to undo').toBe('pending');

    await navigator.locator('.ms-review-undo button').click();
    await expect(navigator.locator('#submit-btn')).toHaveText(/Submit Response/, { timeout: 20_000 });
    await expect(blanks(navigator).nth(3)).toHaveValue('answer 4');
    await expect(blanks(navigator).nth(7)).toHaveValue('seen by the teammate');
    await expect(own).toHaveCount(0);
    await expect.poll(() => draftText(team, scen), { timeout: 20_000 }).toMatch(/answer 4[\s\S]*seen by the teammate/);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    // The Recorder's phone asks the server before it hands anything in, for 10 s at most: nothing of its own follows.
    await expect(recorder.locator('#session-expired-modal')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => recorder.evaluate(() => localStorage.getItem('marsvet-end-owed')), { timeout: 30_000 }).toBeNull();
    await reportHandedIn(hub, team);
    await gradedWith(hub, team, ['answer 4', 'seen by the teammate']);
});

test('the lesson ends before the phone that sent the report is back: the older draft is handed in, and the sent report takes its place', async ({ browser }) => {
    test.setTimeout(420_000);
    const { hub, recorder, team, scen } = await sentOffline(browser, 'Flow 2n');
    await recorder.waitForTimeout(25_000);
    await teacherEnds(hub);
    await reportHandedIn(hub, team);
    await recorder.context().setOffline(false);
    await expect.poll(async () => ((await emu.readDoc(`pendingSubmissions/${team.id}__${scen}__loc0`)) || {}).status,
        { timeout: 90_000 }).toBe('final');
    expect(await draftText(team, scen)).toMatch(/answer 4/);
    await expect.poll(async () => (await emu.listDocs('events')).filter((e) => e.eventType === 'writing_submission').length, { timeout: 30_000 }).toBe(2);
    await reportHandedIn(hub, team, scen, 2);
    await gradedWith(hub, team, ['answer 4']);
});

/** The database's free quota for the day is used up: it refuses every call of these phones, until the function returned is called. */
async function quotaUsedUp(...phones) {
    const isDb = (url) => url.port === String(PAGE_PORTS.fsPort);
    const refuse = (route) => route.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': route.request().headers().origin, 'access-control-allow-credentials': 'true' },
        json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.' } },
    });
    for (const phone of phones) await phone.context().route(isDb, refuse);
    return () => Promise.all(phones.map((phone) => phone.context().unroute(isDb, refuse)));
}

test('the day\'s free quota is used up while the report is written: the phone says that it is safe, and the next morning\'s visit sends it', async ({ browser }) => {
    test.setTimeout(420_000);
    const { hub, recorder, navigator, team } = await lessonOnStation(browser, 'Flow 2o');
    const pendingReport = () => emu.readDoc(`pendingSubmissions/${team.id}__hvac-refrigeration-01__loc0`);
    await writeDraft(recorder);
    await teamDraftHasAnswers(team);
    const quotaIsBack = await quotaUsedUp(recorder, navigator);
    await recorder.locator('#structured-response input.template-field').nth(3).fill('written at the limit');
    await expect(recorder.locator('#offline-indicator')).toContainText(/The app has reached its limit .* Your work is safe on the device\. To send it, open the app on the same device .*after 10:00\./, { timeout: 90_000 });
    await recorder.locator('#submit-btn').click();
    await recorder.locator('.ms-submit-review button').filter({ hasText: /Submit response|Send anyway/ }).first().click();
    await expect(recorder.locator('#writing-limit-note')).toBeVisible();
    await recorder.waitForTimeout(40_000);
    expect(await pendingReport(), 'nothing reached the database').toBeFalsy();
    const context = recorder.context();
    await recorder.close();

    // The lesson is long over by its clock when the phone opens the app again.
    await timeIsUpIn(hub, -3600, []);
    await quotaIsBack();
    const morning = await context.newPage();
    await morning.goto('/index.html');
    await expect.poll(async () => ((await pendingReport()) || {}).status, { timeout: 90_000 }).toBe('final');
    await expect(morning.locator('#offline-indicator')).toBeHidden();
    expect(await draftText(team, 'hvac-refrigeration-01')).toMatch(/written at the limit/);
    // One report, though its event can come twice: from the queue and from the phone's own journal.
    await expect.poll(async () => new Set((await emu.listDocs('events'))
        .filter((e) => e.eventType === 'writing_submission').map((e) => e.eventId)).size, { timeout: 45_000 }).toBe(1);
    await classTab(hub, 'Grading').click();
    await expect(async () => {
        await hub.locator('#mc-sub-grading').getByRole('button', { name: 'Refresh' }).click();
        await expect(hub.locator('#mc-pending-submissions > div', { hasText: team.name })).toHaveCount(1, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await gradedWith(hub, team, ['written at the limit']);
});

test('findings 8 and 9: End from the live dashboard counts the team that played, and Open grading shows its report', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub, recorder, team } = await lessonOnStation(browser, 'Flow 2i');
    await writeDraft(recorder);
    await hub.getByRole('button', { name: /Open live lesson/ }).click();
    await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
    await expect.poll(() => hub.evaluate(() => Object.keys((window.Dashboard && Dashboard.groups) || {}).length), { timeout: 45_000 }).toBe(1);
    await hub.locator('#end-session-btn').click();
    await hub.getByRole('dialog', { name: 'End the session?' }).getByRole('button', { name: 'End session', exact: true }).click();
    await expect(hub.locator('#end-summary-facts')).toContainText('1 team took part', { timeout: 20_000 });
    await hub.waitForTimeout(3_000);
    await expect(hub.locator('#end-summary-facts')).not.toContainText('no team joined');
    await expect.poll(async () => ((await emu.readDoc(`teamDrafts/${team.id}__hvac-refrigeration-01__loc0`)) || {}).submitted === true,
        { timeout: 45_000 }).toBe(true);
    await hub.locator('#end-open-grading').click();
    await hub.waitForURL(/hub\.html#class-grading/, { timeout: 30_000 });
    const card = hub.locator('#mc-pending-submissions > div', { hasText: team.name });
    await expect(async () => {
        await hub.locator('#mc-sub-grading').getByRole('button', { name: 'Refresh' }).click();
        await expect(card).toHaveCount(1, { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expect(hub.getByText('Submissions could not be loaded')).toHaveCount(0);
    await expect(card.locator('.mc-grading-report')).toContainText('worn and torn');
});

test('the live page says that the connection is gone when the network lets the site through and holds back the live updates, and recovers by itself', async ({ browser }) => {
    test.setTimeout(300_000);
    const { hub } = await lessonOnStation(browser, 'Flow 2j');
    await hub.getByRole('button', { name: /Open live lesson/ }).click();
    await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
    await expect.poll(() => hub.evaluate(() => Object.keys((window.Dashboard && Dashboard.groups) || {}).length), { timeout: 45_000 }).toBe(1);
    const light = hub.locator('#connection-status');
    await expect(light).toContainText('Connected', { timeout: 20_000 });

    // The open channel is cut; from then on the site answers and the database does not.
    const ctx = hub.context();
    const db = (url) => url.port === String(PAGE_PORTS.fsPort);
    await ctx.setOffline(true);
    await ctx.route(db, (route) => route.abort());
    await ctx.setOffline(false);
    await expect.poll(() => hub.evaluate(() => fetch('/version.json?' + Date.now(), { cache: 'no-store' }).then((r) => r.status, () => 0)),
        { timeout: 20_000, message: 'the site itself answers' }).toBeGreaterThan(0);
    await hub.waitForTimeout(25_000);
    await expect(light).toContainText('No connection', { timeout: 60_000 });
    await expect(light).toHaveClass(/connection-lost/);
    await expect(hub.locator('#attn-panel')).toContainText('No connection since');

    await ctx.unroute(db);
    await expect(light).toContainText('Connected', { timeout: 120_000 });
    await expect(light).not.toHaveClass(/connection-lost/);
});

// ─── 1e. Codex QA on cbcdaba ─────────────────────────────────────────────────

/** A page on the AR view of the station, its decision system ready. */
async function arReady(page) {
    await page.waitForFunction(() => !!(window.decisionSystem && window.decisionSystem.decisionPoints
        && Object.keys(window.decisionSystem.decisionPoints).length
        && window.AROverlay && window.AROverlay._state && window.AROverlay._state.active), null, { timeout: 30_000 });
}

/** Open the station's decision with Decide. */
async function openDecide(page) {
    await page.click('#decide-btn');
    await expect(page.locator('#decision-container')).toHaveClass(/active/, { timeout: 15_000 });
}

for (const [label, opts, offline] of [
    ['Tourism week 2', TOURISM, false],
    ['HVAC week 2', { scenario: 'hvac-refrigeration-02' }, false],
    ['Tourism week 2, the connection lost during Confirm', TOURISM, true],
]) {
    test(`finding 6 (${label}): one Recorder in two AR tabs confirms two answers at the same moment: one decision_made, and both tabs show the team's answer`, async ({ browser }) => {
        test.setTimeout(300_000);
        const { recorder, navigator } = await lessonOnStation(browser, `Flow 3a ${label}`, opts);
        await intoAR(recorder);
        await arReady(recorder);
        const tabB = await recorder.context().newPage();
        await tabB.goto(recorder.url());
        await arReady(tabB);
        await intoAR(navigator);
        await arReady(navigator);
        await openDecide(recorder);
        await openDecide(tabB);
        await openDecide(navigator);
        const decisionId = await recorder.evaluate(() => window.decisionSystem.currentDecision.id);
        await navigator.locator('#decision-options .decision-option').first().click();
        for (const p of [recorder, tabB]) {
            await expect(p.locator('#decision-options .decision-option').nth(1)).toBeEnabled({ timeout: 45_000 });
        }
        await recorder.locator('#decision-options .decision-option').nth(0).click();
        await tabB.locator('#decision-options .decision-option').nth(1).click();
        await expect(recorder.locator('.decision-confirm-ok')).toBeVisible();
        await expect(tabB.locator('.decision-confirm-ok')).toBeVisible();
        if (offline) {
            // Codex's steps: offline, 1.4 s, both Confirm, 9.9 s, back online.
            await recorder.context().setOffline(true);
            await recorder.waitForTimeout(1_400);
        }
        await Promise.all([recorder.locator('.decision-confirm-ok').click(), tabB.locator('.decision-confirm-ok').click()]);
        if (offline) {
            await recorder.waitForTimeout(9_900);
            expect((await emu.listDocs('teamDecisions')).filter((d) => d.decisionId === decisionId && d.optionId).length,
                'no team decision while disconnected').toBe(0);
            await recorder.context().setOffline(false);
            await recorder.waitForTimeout(13_500);
        } else {
            await recorder.waitForTimeout(8_000);
        }
        const made = (await emu.listDocs('events')).filter((e) => e.eventType === 'decision_made' && (e.data || {}).decisionId === decisionId);
        expect(made.length, 'one decision_made').toBe(1);
        const team = (await emu.listDocs('teamDecisions')).find((d) => d.decisionId === decisionId);
        expect(made[0].data.selectedOption).toBe(team.optionId);
        for (const p of [recorder, tabB]) {
            await expect.poll(() => p.evaluate((id) => {
                const h = (window.decisionSystem.decisionHistory || []).filter((x) => x.decisionId === id).pop();
                return h ? h.selectedOption : null;
            }, decisionId), { timeout: 15_000 }).toBe(team.optionId);
        }
    });
}

test('finding 6 (a reload while the answer waits): the answer confirmed offline is sent once after the reload, in the running lesson', async ({ browser }) => {
    test.setTimeout(300_000);
    const { recorder, navigator } = await lessonOnStation(browser, 'Flow 3e', TOURISM);
    await intoAR(recorder);
    await arReady(recorder);
    await intoAR(navigator);
    await arReady(navigator);
    await openDecide(recorder);
    await openDecide(navigator);
    const decisionId = await recorder.evaluate(() => window.decisionSystem.currentDecision.id);
    await navigator.locator('#decision-options .decision-option').first().click();
    await expect(recorder.locator('#decision-options .decision-option').nth(0)).toBeEnabled({ timeout: 45_000 });
    const picked = await recorder.evaluate(() => window.decisionSystem.currentDecision.options[0].id);
    await recorder.locator('#decision-options .decision-option').nth(0).click();
    await expect(recorder.locator('.decision-confirm-ok')).toBeVisible();
    const ctx = recorder.context();
    await ctx.setOffline(true);
    await recorder.locator('.decision-confirm-ok').click();
    await recorder.waitForTimeout(9_900);
    expect((await emu.listDocs('teamDecisions')).filter((d) => d.decisionId === decisionId && d.optionId).length).toBe(0);
    // Codex's steps: the page back, the database still out for 3.3 s after the reload.
    const db = (url) => url.port === String(PAGE_PORTS.fsPort);
    await ctx.route(db, (route) => route.abort());
    await ctx.setOffline(false);
    await recorder.reload();
    await arReady(recorder);
    await recorder.waitForTimeout(3_300);
    await ctx.unroute(db);
    await expect.poll(async () => ((await emu.listDocs('teamDecisions')).find((d) => d.decisionId === decisionId) || {}).optionId || null,
        { timeout: 30_000 }).toBe(picked);
    await recorder.waitForTimeout(5_000);
    const made = (await emu.listDocs('events')).filter((e) => e.eventType === 'decision_made' && (e.data || {}).decisionId === decisionId);
    expect(made.length, 'one decision_made').toBe(1);
    expect(made[0].data.selectedOption).toBe(picked);
    expect(made[0].data.timeToDecideSeconds, 'timed at the Confirm, not the reload').toBeLessThan(60);
    expect(await recorder.evaluate(() => localStorage.getItem('marsvet-pending-team-answer'))).toBe(null);
});

for (const order of ['confirmed during the Lock', 'confirmed before the Lock']) {
    test(`finding 7 (a whole pause missed offline, ${order}): Unlock before the Recorder is back online; nothing is sent`, async ({ browser }) => {
        test.setTimeout(300_000);
        const { hub, recorder, navigator } = await lessonOnStation(browser, `Flow 3f ${order}`, TOURISM);
        await intoAR(recorder);
        await arReady(recorder);
        await intoAR(navigator);
        await arReady(navigator);
        await openDecide(recorder);
        await openDecide(navigator);
        const decisionId = await recorder.evaluate(() => window.decisionSystem.currentDecision.id);
        await navigator.locator('#decision-options .decision-option').first().click();
        await expect(recorder.locator('#decision-options .decision-option').nth(0)).toBeEnabled({ timeout: 45_000 });
        await recorder.locator('#decision-options .decision-option').nth(0).click();
        await expect(recorder.locator('.decision-confirm-ok')).toBeVisible();
        await hub.getByRole('button', { name: /Open live lesson/ }).click();
        await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
        await expect(hub.locator('#lock-session-btn')).toBeVisible({ timeout: 30_000 });
        await recorder.context().setOffline(true);
        if (order === 'confirmed before the Lock') await recorder.locator('.decision-confirm-ok').click();
        await hub.locator('#lock-session-btn').click();
        await hub.getByRole('dialog', { name: 'Lock the session?' }).getByRole('button', { name: 'Lock', exact: true }).click();
        await expect.poll(async () => (await emu.listDocs('classSessions'))[0].state, { timeout: 20_000 }).toBe('locked');
        if (order === 'confirmed during the Lock') await recorder.locator('.decision-confirm-ok').click();
        await recorder.waitForTimeout(9_900);
        await expect(hub.locator('#unlock-session-btn')).toBeVisible({ timeout: 20_000 });
        await hub.locator('#unlock-session-btn').click();
        await expect.poll(async () => (await emu.listDocs('classSessions'))[0].state, { timeout: 20_000 }).toBe('active');
        await recorder.waitForTimeout(7_000);
        await recorder.context().setOffline(false);
        await recorder.waitForTimeout(15_000);
        expect((await emu.listDocs('teamDecisions')).filter((d) => d.decisionId === decisionId && d.optionId).length, 'no team decision').toBe(0);
        expect((await emu.listDocs('events')).filter((e) => e.eventType === 'decision_made').length, 'no decision_made').toBe(0);
        // The Recorder reads why, with the class going on (Codex QA on 44e6407).
        await expect(recorder.locator('#decision-gate-note')).toContainText('was paused while your answer was waiting');
        await expect(recorder.locator('#decision-options .decision-option').nth(0)).toBeEnabled();
    });
}

for (const how of ['Lock', 'End', 'End, the page opened again']) {
    test(`finding 7 (${how} while the Recorder is offline): an answer confirmed offline after the teacher's ${how} is not sent when the connection comes back`, async ({ browser }) => {
        test.setTimeout(300_000);
        const { hub, recorder, navigator } = await lessonOnStation(browser, `Flow 3c ${how}`, TOURISM);
        await intoAR(recorder);
        await arReady(recorder);
        await intoAR(navigator);
        await arReady(navigator);
        await openDecide(recorder);
        await openDecide(navigator);
        const decisionId = await recorder.evaluate(() => window.decisionSystem.currentDecision.id);
        await navigator.locator('#decision-options .decision-option').first().click();
        await expect(recorder.locator('#decision-options .decision-option').nth(1)).toBeEnabled({ timeout: 45_000 });
        await recorder.locator('#decision-options .decision-option').nth(0).click();
        await expect(recorder.locator('.decision-confirm-ok')).toBeVisible();
        await recorder.context().setOffline(true);
        await hub.getByRole('button', { name: /Open live lesson/ }).click();
        await hub.waitForURL(/teacher-dashboard/, { timeout: 30_000 });
        if (how === 'Lock') {
            await expect(hub.locator('#lock-session-btn')).toBeVisible({ timeout: 30_000 });
            await hub.locator('#lock-session-btn').click();
            await hub.getByRole('dialog', { name: 'Lock the session?' }).getByRole('button', { name: 'Lock', exact: true }).click();
        } else {
            await expect(hub.locator('#end-session-btn')).toBeVisible({ timeout: 30_000 });
            await hub.locator('#end-session-btn').click();
            await hub.getByRole('dialog', { name: 'End the session?' }).getByRole('button', { name: 'End session', exact: true }).click();
        }
        const want = how === 'Lock' ? 'locked' : 'ended';
        await expect.poll(async () => (await emu.listDocs('classSessions'))[0].state, { timeout: 20_000 }).toBe(want);
        await recorder.locator('.decision-confirm-ok').click();
        await recorder.waitForTimeout(9_900);
        if (how.includes('opened again')) {
            // Codex's route on 44e6407: the app opened again (Back and
            // Forward) with the database still out, then the connection back.
            const db = (url) => url.port === String(PAGE_PORTS.fsPort);
            await recorder.context().route(db, (route) => route.abort());
            await recorder.context().setOffline(false);
            expect(await recorder.evaluate(() => localStorage.getItem('marsvet-pending-team-answer')), 'kept while it waits').not.toBe(null);
            await recorder.goto('/index.html');
            await recorder.waitForTimeout(3_300);
            await recorder.context().unroute(db);
        } else {
            await recorder.context().setOffline(false);
        }
        await recorder.waitForTimeout(13_500);
        expect((await emu.listDocs('teamDecisions')).filter((d) => d.decisionId === decisionId && d.optionId).length, 'no team decision').toBe(0);
        expect((await emu.listDocs('events')).filter((e) => e.eventType === 'decision_made').length, 'no decision_made').toBe(0);
        await expect.poll(() => recorder.evaluate(() => localStorage.getItem('marsvet-pending-team-answer')),
            { timeout: 20_000, message: 'the stopped answer does not stay on the device' }).toBe(null);
    });
}

test('finding 4 (the AR view, a Confirm already open): Enter on the old tab after the roles changed sends nothing', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow 3d');
    const [tab1, nav] = pages;
    const tab2 = await tab1.context().newPage();
    await tab2.goto('/index.html');
    await expect.poll(() => tab2.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await tab1.locator('#start-btn').click();
    await expect(tab1.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await intoAR(tab1);
    await arReady(tab1);
    await openDecide(tab1);
    // The teammates' suggestions are in (the hold lifts as when all three have suggested).
    await tab1.evaluate(() => { const ds = window.decisionSystem; ds.stopTimer(); ds._liftDiscussHold(); });
    await tab1.locator('#decision-options .decision-option').nth(0).click();
    await expect(tab1.locator('.decision-confirm-ok')).toBeVisible();
    await nav.locator('#role-select').selectOption('');
    await expect.poll(async () => (await claimsOf(team)).navigator || null, { timeout: 20_000 }).toBe(null);
    await tab2.locator('#role-select').selectOption('navigator');
    await expect.poll(async () => (await claimsOf(team)).navigator, { timeout: 20_000 }).toBe(ids[0]);
    await nav.locator('#role-select').selectOption('recorder');
    await expect.poll(async () => (await claimsOf(team)).recorder, { timeout: 20_000 }).toBe(ids[1]);
    // Enter on the prompt left open: the button activated from the page (the
    // overlay covers it), if the prompt is still there.
    await tab1.evaluate(() => { const b = document.querySelector('.decision-confirm-ok'); if (b) { b.focus(); b.click(); } });
    await tab1.waitForTimeout(5_000);
    expect((await emu.listDocs('teamDecisions')).filter((d) => d.optionId).length, 'nothing saved').toBe(0);
    expect((await emu.listDocs('events')).filter((e) => e.eventType === 'decision_made').length).toBe(0);
    await expect(tab1.locator('#ar-session-over-overlay')).toBeVisible({ timeout: 20_000 });
});

test('finding 4 (the AR view): a tab left in the AR view as the Recorder closes for work when the student takes the Navigator in a second tab and a teammate takes the Recorder', async ({ browser }) => {
    test.setTimeout(300_000);
    const { pages, team, ids } = await setupOfFour(browser, 'Flow 3b');
    const [tab1, nav] = pages;
    const tab2 = await tab1.context().newPage();
    await tab2.goto('/index.html');
    await expect.poll(() => tab2.evaluate(() => !!(window.app && app._roleCoordRef)), { timeout: 20_000 }).toBe(true);
    await tab1.locator('#start-btn').click();
    await expect(tab1.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await intoAR(tab1);
    await arReady(tab1);
    await nav.locator('#role-select').selectOption('');
    await expect.poll(async () => (await claimsOf(team)).navigator || null, { timeout: 20_000 }).toBe(null);
    await tab2.locator('#role-select').selectOption('navigator');
    await expect.poll(async () => (await claimsOf(team)).navigator, { timeout: 20_000 }).toBe(ids[0]);
    await nav.locator('#role-select').selectOption('recorder');
    await expect.poll(async () => (await claimsOf(team)).recorder, { timeout: 20_000 }).toBe(ids[1]);
    const overlay = tab1.locator('#ar-session-over-overlay');
    await expect(overlay).toBeVisible({ timeout: 20_000 });
    await expect(overlay).toContainText('Your role changed');
    expect(await tab1.evaluate(() => [window.MARSVET_ROLE_MOVED, window.MARSVET_SESSION_OVER])).toEqual([true, true]);
    // Nothing more goes out from the page: an answer tried under the overlay writes and logs nothing.
    // Writes made before the overlay land first, so they are not counted as after it.
    await tab1.waitForTimeout(3_000);
    const fromStudent = async () => (await emu.listDocs('events')).filter((e) => e.participantId === ids[0]);
    const before = (await fromStudent()).length;
    const wrote = await tab1.evaluate(async () => {
        const ds = window.decisionSystem;
        const id = Object.keys(ds.decisionPoints)[0];
        ds.currentDecision = ds.decisionPoints[id];
        ds._styledConfirm = async () => true;
        await ds.selectOption(ds.currentDecision.options[0], document.createElement('button'));
        return !!ds.answerSelected;
    });
    expect(wrote).toBe(false);
    await tab1.waitForTimeout(3_000);
    expect((await emu.listDocs('events')).filter((e) => e.participantId === ids[0] && e.eventType === 'decision_made').length).toBe(0);
    expect((await fromStudent()).length, 'nothing more from the closed page').toBe(before);
    expect((await emu.listDocs('teamDecisions')).filter((d) => d.optionId).length).toBe(0);
});

// ─── 2. A teacher's own settings ────────────────────────────────────────────

// A dot in the name: the condition save keys its nested maps by class name,
// where a dot is part of the key, not a path.
const CLASS_B = 'Flow 2.B';

test('the week not verified (Back and Forward with the database out): the picker waits, a tap writes nothing, and the seats come back with the connection', async ({ browser }) => {
    test.setTimeout(300_000);
    const { recorder, team } = await lessonOnStation(browser, 'Flow 4a');
    const recordsBefore = (await emu.listDocs('roleRotationHistory')).map((d) => d.id).sort();
    const record = recordsBefore.find((id) => /_w\d+$/.test(id));
    const claimsBefore = await claimsOf(team);
    const membersBefore = await memberRolesOf(team);
    expect(claimsBefore.recorder && claimsBefore.navigator, 'both seats held').toBeTruthy();
    const ctx = recorder.context();
    const db = (url) => url.port === String(PAGE_PORTS.fsPort);
    await ctx.route(db, (route) => route.abort());
    await recorder.goto('/index.html');
    await expect(recorder.locator('#landing-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect.poll(() => recorder.evaluate(() => !!(window.app && app._roleCoordWaiting)), { timeout: 30_000 }).toBe(true);
    await expect(recorder.locator('#role-select')).toHaveValue('recorder');
    await expect(recorder.locator('#role-select option[value="navigator"]')).toBeDisabled();
    // A tap that came in all the same, before the picker waited: the occupied Navigator.
    await recorder.evaluate(() => { const s = document.getElementById('role-select'); s.value = 'navigator'; s.dispatchEvent(new Event('change')); });
    await recorder.waitForTimeout(1_350);
    await ctx.unroute(db);
    await expect.poll(() => recorder.evaluate(() => (window.app && app._roleCoordRef && app._roleCoordRef.id) || null), { timeout: 45_000 }).toBe(record);
    await expect(recorder.locator('#role-select')).toHaveValue('recorder', { timeout: 20_000 });
    await recorder.waitForTimeout(4_500);
    expect((await emu.listDocs('roleRotationHistory')).map((d) => d.id).sort(), 'no second record').toEqual(recordsBefore);
    expect(await claimsOf(team)).toEqual(claimsBefore);
    expect(await memberRolesOf(team), 'the team entry unchanged').toEqual(membersBefore);
    expect(await recorder.evaluate(() => JSON.parse(localStorage.getItem('marsvet-role-claim') || '{}').docId)).toBe(record);
    // Continue takes the student back in as the Recorder, with no "role changed" notice.
    await recorder.locator('#landing-resume-banner button').click();
    await expect(recorder.locator('#ar-screen')).toHaveClass(/active/, { timeout: 30_000 });
    await expect(recorder.getByText('Role changed')).toHaveCount(0);
});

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
        await expect(view.locator('.ra-check')).toHaveText('✓ Rows verified against the original file: 3.', { timeout: 20_000 });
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

// ─── The owner is admin from either door ───────────────────────────────────

/** The owner's account (the `admin` claim) with a students record and no teacher profile, as after a wipe. */
async function seedOwnerAsStudent() {
    const now = new Date();
    await emu.createAccount({ uid: OWNER.uid, email: OWNER.email, password: OWNER.password, displayName: OWNER.name, claims: { admin: true } });
    await emu.setDoc(`students/${OWNER.uid}`, {
        uid: OWNER.uid, name: OWNER.name, email: OWNER.email, role: 'student', teacherUids: [], createdAt: now, lastSeen: now,
    });
}

test('the owner is admin from either door: a students record does not stop the teacher login, and a sign-in on the student page opens the hub', async ({ browser }) => {
    // The teacher login: once refused as "already registered as a student".
    await seedOwnerAsStudent();
    const viaTeacher = await teacherSignIn(await emulatorContext(browser), OWNER);
    await expect.poll(() => emu.readDoc(`students/${OWNER.uid}`), { timeout: 15_000 }).toBeNull();
    expect(await emu.readDoc(`teachers/${OWNER.uid}`)).toEqual(expect.objectContaining({ activated: true, email: OWNER.email }));
    await expect.poll(async () => ((await emu.readDoc(`teachers/${OWNER.uid}`)) || {}).isAdmin, { timeout: 15_000 }).toBe(true);
    await viaTeacher.close();

    // The student login: no students record, and on to the hub with no PIN.
    await clearEmulators();
    await emu.createAccount({ uid: OWNER.uid, email: OWNER.email, password: OWNER.password, displayName: OWNER.name, claims: { admin: true } });
    const page = await (await emulatorContext(browser)).newPage();
    await page.goto('/student-login.html');
    await expectOnEmulator(page);
    await page.locator('#login-email').fill(OWNER.email);
    await page.locator('#login-password').fill(OWNER.password);
    await page.locator('#login-btn').click();
    await page.waitForURL(/\/hub\.html/, { timeout: 30_000 });
    await expect(page.locator('#teacher-name')).toHaveText(OWNER.name, { timeout: 20_000 });
    expect(await emu.readDoc(`students/${OWNER.uid}`)).toBeNull();
    expect(await emu.readDoc(`teachers/${OWNER.uid}`)).toEqual(expect.objectContaining({ activated: true }));
});

test('an ordinary account with a students record is still refused at the teacher login', async ({ browser }) => {
    const now = new Date();
    await emu.createAccount({ uid: TEACHER.uid, email: TEACHER.email, password: TEACHER.password, displayName: TEACHER.name });
    await emu.setDoc(`students/${TEACHER.uid}`, {
        uid: TEACHER.uid, name: TEACHER.name, email: TEACHER.email, role: 'student', teacherUids: [], createdAt: now, lastSeen: now,
    });
    const page = await (await emulatorContext(browser)).newPage();
    await page.goto('/teacher-login.html');
    await expectOnEmulator(page);
    const form = page.locator('#login-screen');
    await form.getByLabel('Email Address').fill(TEACHER.email);
    await form.getByLabel('Password').fill(TEACHER.password);
    await form.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.locator('#teacher-pin')).toBeVisible({ timeout: 20_000 });
    await page.locator('#teacher-pin').fill('123456');
    await page.locator('#pin-btn').click();
    await expect(page.locator('#alert')).toContainText('already registered as a student', { timeout: 15_000 });
    expect(await emu.readDoc(`students/${TEACHER.uid}`)).not.toBeNull();
    expect(await emu.readDoc(`teachers/${TEACHER.uid}`)).toBeNull();
});

test('the student list waits for the signed-in teacher: a reload with the class already selected lists, and is not refused', async ({ browser }) => {
    // The class list is restored from the device before sign-in resolves, so
    // the Teams tab drew the student list before the hub knew the teacher, and
    // the list said "your account isn't allowed to see it" until Refresh.
    test.setTimeout(120_000);
    await emu.createAccount({ uid: OWNER.uid, email: OWNER.email, password: OWNER.password, displayName: OWNER.name, claims: { admin: true } });
    const hub = await teacherSignIn(await emulatorContext(browser), OWNER);
    await hub.getByRole('button', { name: /Default Class/ }).first().click();
    const roster = hub.locator('#mc-student-roster-container');
    await expect(roster).toContainText('No students have signed in yet', { timeout: 20_000 });
    await hub.reload();
    await expect(roster).toContainText('No students have signed in yet', { timeout: 20_000 });
    await expect(roster).not.toContainText('Couldn’t read the student list');
});
