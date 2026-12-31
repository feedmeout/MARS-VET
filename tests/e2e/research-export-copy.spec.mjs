/**
 * The research exports and the copy of the events they keep on the device
 * (ar-app/analytics/events-copy.js), on the real Firebase SDK, the browser's
 * own IndexedDB and the shipped database rules, against the emulators.
 *
 * A file that lacks rows and looks complete is the failure this guards
 * against, so every check compares files byte by byte: those of a computer
 * that has kept the events since an earlier export, and those of a new one
 * that reads everything. An administrator exports from the hub (Admin, Export
 * JSON) and from the analytics dashboard (Download all tables):
 *
 *   1. twice in a row; then after a new lesson; then with one student tagged for
 *      erasure, and another's data deleted between two exports; then with an
 *      event put back under its old time, which only the server's count shows.
 *      The later exports read what is new, and nothing of a student who left
 *      stays in the browser's store. The files hold every teacher's paper logs,
 *      and no account id or address;
 *   2. with the day's reads used up in the middle: no file, the words on the
 *      page, and the next try reads only the rest;
 *   3. with the line cut: no file, though a plain get() of the questionnaires
 *      and the teams then answers from the Firestore cache, with nothing;
 *   4. signing out takes the copy off the computer.
 *
 * Runs only under `npm run test:flows` (tests/flows-rig.mjs), beside
 * emulator-flows.spec.mjs, and with the same fence: every request off loopback
 * is aborted, and a test fails if a page tried a Google API host.
 */

import { test, expect, prepareContext } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import * as emu from './fixtures/emulator-rest.mjs';

const ON = process.env.FLOWS_EMULATOR === '1';
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/;

test.skip(({ baseURL }) => !LOOPBACK.test(baseURL || ''), 'the export checks run only against a loopback server');
test.skip(!ON, 'emulator flows rig only: npm run test:flows');
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'the export checks run on desktop chromium');
// The seed and the exports of a term: minutes on a busy computer.
test.describe.configure({ mode: 'default', timeout: 1_200_000 });

const OWNER = { uid: 'flow-owner', email: 'owner@example.test', password: 'owner-pass-1', name: 'Flow Owner' };
const TEACHERS = ['flow-teacher-a', 'flow-teacher-b'];

const hostPort = (v, fallback) => Number(String(v || '').split(':').pop()) || fallback;
const PAGE_PORTS = {
    fsPort: hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8180),
    authPort: hostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9199),
};
const GOOGLE_API = /(^|\.)(googleapis\.com|firebaseio\.com|firebaseapp\.com|web\.app|cloudfunctions\.net|run\.app|google\.com)$/;
const isLoopback = (url) => url.protocol === 'data:' || url.protocol === 'blob:'
    || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const attempts = [];
const contexts = [];

test.beforeEach(async () => {
    attempts.length = 0;
    await emu.clearFirestore();
    await emu.clearAuth();
    await seed();
});

test.afterEach(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
    expect(attempts.filter((u) => {
        const url = new URL(u);
        // The stylesheet of the fonts, and the SDK's own connectivity probe while a context is offline.
        if (url.hostname === 'fonts.googleapis.com' || url.pathname === '/images/cleardot.gif') return false;
        return GOOGLE_API.test(url.hostname);
    }), 'no page may reach a Google API or Firebase host; only the emulators').toEqual([]);
});

// ─── A term of two teachers' classes ────────────────────────────────────────

const DAY = 24 * 60 * 60 * 1000;
const START = Date.now() - 40 * DAY;
const student = (n) => `S${String(n).padStart(3, '0')}`;
/** Document ids that sort at random and are the same on every run. */
function idMaker(state) {
    return () => {
        let id = '';
        for (let i = 0; i < 20; i++) {
            state = (state + 0x6D2B79F5) | 0;   // mulberry32
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            id += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[((t ^ (t >>> 14)) >>> 0) % 62];
        }
        return id;
    };
}
const STUDENTS = 24;
const LESSONS = 3;
const PER_SESSION = 64;

/** One student's part of a lesson: the session document and its events, as la-module.js and firebase-service.js write them. */
function lesson(n, week, at, newId) {
    const teacherUid = TEACHERS[n <= STUDENTS / 2 ? 0 : 1];
    const team = Math.ceil(n / 4);
    const sessionId = `sess_${student(n)}_w${week}`;
    const role = ['navigator', 'analyst', 'recorder', 'communicator'][n % 4];
    const common = { sessionId, participantId: student(n), teacherUid, classSessionId: `live_${team}_${week}`, teamId: `T00${team}` };
    const docs = [[`sessions/${sessionId}`, {
        ...common, teamName: `Team ${team}`, role, scenarioId: `hvac-refrigeration-0${week}`, classId: teacherUid === TEACHERS[0] ? 'C01' : 'C02',
        condition: team % 2 ? 'AR_ASYMMETRIC' : 'AR_SYMMETRIC', weekNumber: week, userId: `uid-${n}`, attended: true,
        startTime: new Date(at).toISOString(), endTime: new Date(at + 40 * 60000).toISOString(), lastActivityAt: new Date(at + 40 * 60000).toISOString(),
        savedAt: new Date(at + 40 * 60000),
    }]];
    for (let i = 0; i < PER_SESSION; i++) {
        const t = at + i * 35000 + n * 137;
        const locationIndex = i < PER_SESSION / 2 ? 0 : 1;
        const step = i % (PER_SESSION / 2);
        const [eventType, data] = step === 0 ? ['location_visit', { locationIndex }]
            : step === 1 ? ['time_to_first_input', { locationIndex, timeToFirstInputMs: 4000 + n * 10 }]
            : step === 30 ? ['writing_submission', { locationIndex, wordCount: 20 + n, professionalVocabRatio: 0.25, recorderStudentId: student(Math.ceil(n / 4) * 4 - 2),
                pendingSubmissionId: `T00${team}__hvac-refrigeration-0${week}__loc${locationIndex}`, responseText: `Έλεγξα τη μονάδα ${week}. "The coil is iced", said ${role}.` }]
            : step === 31 ? ['location_duration', { locationIndex, durationSeconds: 900 + n }]
            : step % 7 === 0 ? ['decision_made', { locationIndex, consensusReached: step % 2 === 0 }]
            : step % 5 === 0 ? ['hint_usage', { locationIndex }]
            : ['cases_info_sharing', { locationIndex, role, infoId: `clue-${step}`, words: ['cold', 'εξατμιστής'], at: { x: step, y: n / 3 } }];
        docs.push([`events/${newId()}`, { ...common, eventId: `ev_${sessionId}_${i}`, eventType, timestamp: new Date(t).toISOString(), data,
            userId: `uid-${n}`, savedAt: new Date(t + 400) }]);
    }
    return docs;
}

async function seed() {
    const now = new Date();
    await emu.createAccount({ uid: OWNER.uid, email: OWNER.email, password: OWNER.password, displayName: OWNER.name, claims: { admin: true } });
    const docs = [[`teachers/${OWNER.uid}`, { uid: OWNER.uid, name: OWNER.name, email: OWNER.email, role: 'teacher', activated: true, isAdmin: true, activatedAt: now, createdAt: now, pseudonymousTeacherId: 'TCH1' }],
        [`teacherConditions/${OWNER.uid}`, { assignments: {}, ownerUid: OWNER.uid, updatedAt: now.toISOString() }]];
    TEACHERS.forEach((uid, i) => {
        docs.push([`teachers/${uid}`, { uid, name: `Teacher ${i}`, email: `${uid}@example.test`, role: 'teacher', activated: true, createdAt: now, pseudonymousTeacherId: `TCH${i + 2}`, pseudonymousSchoolId: 'SCH1' }],
            [`teacherClasses/${uid}`, { ownerUid: uid, classes: [{ name: `Class ${i}`, specId: `C0${i + 1}`, track: 'hvac', week: 3 }] }],
            // As the hub logs an arm: no savedAt, and a server time in `timestamp`.
            [`events/arm${i}`, { eventType: 'condition_assigned', className: `Class ${i}`, condition: 'AR_ASYMMETRIC', assignedBy: uid, teacherUid: uid, userId: uid, timestamp: new Date(START - DAY) }]);
    });
    for (let t = 1; t <= STUDENTS / 4; t++) {
        const teacherUid = TEACHERS[t <= STUDENTS / 8 ? 0 : 1];
        docs.push([`teams/T00${t}`, { id: `T00${t}`, name: `Team ${t}`, createdBy: teacherUid, classId: teacherUid === TEACHERS[0] ? 'C01' : 'C02', condition: t % 2 ? 'AR_ASYMMETRIC' : 'AR_SYMMETRIC',
            maxSize: 4, isActive: true, members: [1, 2, 3, 4].map((k) => ({ id: student((t - 1) * 4 + k), role: '' })), roster: [], createdAt: now }]);
    }
    for (let n = 1; n <= STUDENTS; n++) {
        const items = Object.fromEntries([...Array(8)].map((_, i) => [`sflcas_${i + 1}`, 1 + ((n + i) % 5)]));
        for (const timepoint of ['T1', 'T2']) {
            docs.push([`questionnaires/q_${timepoint}_${TEACHERS[n <= STUDENTS / 2 ? 0 : 1]}_${student(n)}`, { timepoint, studentId: student(n), teacherUid: TEACHERS[n <= STUDENTS / 2 ? 0 : 1], classId: n <= STUDENTS / 2 ? 'C01' : 'C02',
                age: 16, gender: 'f', l1: 'Greek', ...items, timestamp: new Date(START + n * 1000).toISOString(), savedAt: new Date(START + n * 1000) }]);
        }
    }
    TEACHERS.forEach((uid, i) => docs.push([`paperProgress/${uid}__C01`, { teacherUid: uid, classId: 'C01', students: [`P_0000000${i}`],
        weeks: { 1: { [`P_0000000${i}`]: { att: true, s1: true, s2: false, grade: '15', note: `seen by ${uid}` } } }, updatedAt: now.toISOString() }]));
    const newId = idMaker(7);
    for (let week = 1; week <= LESSONS; week++) {
        for (let n = 1; n <= STUDENTS; n++) docs.push(...lesson(n, week, START + week * 7 * DAY, newId));
    }
    await emu.setDocs(docs);
}
/** The documents of one student in a collection, by path. */
const of = async (collection, who) => (await emu.listDocs(collection)).filter((d) => d.participantId === who).map((d) => [`${collection}/${d.id}`, d]);

// ─── A computer that exports ────────────────────────────────────────────────

/** A computer with nothing on it, the administrator signed in. */
async function computer(browser) {
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', viewport: { width: 1380, height: 1000 }, acceptDownloads: true });
    contexts.push(context);
    await prepareContext(context);
    await context.addInitScript((ports) => { window.MARSVET_USE_EMULATOR = ports; }, PAGE_PORTS);
    await context.route((url) => !isLoopback(url), (route) => {
        attempts.push(route.request().url());
        return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    await page.goto('/teacher-login.html');
    const form = page.locator('#login-screen');
    await form.getByLabel('Email Address').fill(OWNER.email);
    await form.getByLabel('Password').fill(OWNER.password);
    await form.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(/\/hub\.html/, { timeout: 30_000 });
    await expect(page.locator('#teacher-name')).toHaveText(OWNER.name, { timeout: 20_000 });
    return page;
}

/** Counts, on the page, the documents the server gives per collection; `left` is what is left of the day for events. */
async function meter(page, left = null) {
    await page.evaluate((most) => {
        window.__reads = {};
        window.__left = most;
        if (window.__metered) return;
        window.__metered = true;
        const { get } = firebase.firestore.Query.prototype;
        firebase.firestore.Query.prototype.get = async function (options) {
            const snap = await get.call(this, options);
            if (snap.metadata.fromCache || !snap.size) return snap;
            const name = snap.docs[0].ref.parent.id;
            // The dashboard fills its own lists meanwhile, one session at a time: not reads of the export.
            const one = snap.docs[0].get('sessionId');
            if (name === 'events' && snap.size > 1 && one && snap.docs.every((d) => d.get('sessionId') === one)) return snap;
            if (name === 'events' && window.__left !== null && (window.__reads.events || 0) + snap.size > window.__left) {
                throw Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' });
            }
            window.__reads[name] = (window.__reads[name] || 0) + snap.size;
            return snap;
        };
    }, left);
}

/** What the files hold, less the moment they were made. */
const plain = (text) => text.replace(/"(exportedAt|exportDate|generatedAt)": "[^"]*"/g, '"$1": ""');

/** Presses `button` and returns the files that come, up to the one `last` matches, with the events read. */
async function files(page, button, last, left) {
    await meter(page, left);
    const got = {};
    await new Promise((done, failed) => {
        const take = async (download) => {
            got[download.suggestedFilename()] = plain(readFileSync(await download.path(), 'utf8'));
            if (last.test(download.suggestedFilename())) { page.off('download', take); done(); }
        };
        page.on('download', take);
        button.click().catch(failed);
        // The dashboard reads its own lists from the emulator at the same time.
        setTimeout(() => failed(new Error(`no ${last} after four minutes; came: ${Object.keys(got)}`)), 240_000).unref();
    });
    return { files: got, events: await page.evaluate(() => window.__reads.events || 0) };
}
async function hubExport(page) {
    await page.goto('/hub.html');
    await expect(page.locator('#teacher-name')).toHaveText(OWNER.name, { timeout: 20_000 });
    await page.locator('#admin-tab-btn').click();
    return files(page, page.getByRole('button', { name: 'Export JSON' }), /^marsvet-research-export-/);
}
async function openDashboard(page) {
    await page.goto('/analytics/teacher-dashboard.html#research-export');
    await expect(page.locator('#research-download-all-btn')).toBeVisible({ timeout: 30_000 });
}
async function dashboardExport(page) {
    await openDashboard(page);
    return files(page, page.locator('#research-download-all-btn'), /discontinuities/);
}
/** Takes the kept events off the computer, so the next export there reads everything. */
const forget = (page) => page.evaluate(() => new Promise((resolve, reject) => {
    const del = indexedDB.deleteDatabase('marsvet-la-events');
    del.onsuccess = () => resolve();
    del.onerror = () => reject(del.error);
}));
/** Everything in the browser's own event store, as text. */
const stored = (page) => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('marsvet-la-events');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('meta')) { db.close(); resolve(''); return; }
        const all = db.transaction('meta').objectStore('meta').getAll();
        all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
    };
}));

test('every later export gives the files of a computer that reads everything, and nothing of a student who left stays', async ({ browser }) => {
    let total = STUDENTS * LESSONS * PER_SESSION + TEACHERS.length;
    const kept = await computer(browser);
    const said = [];
    kept.on('console', (m) => { if (m.text().includes('[events-copy]')) said.push(m.text()); });
    /** The exports on the computer that keeps the events and on one that has none of them: the same files. Returns the events the first read. */
    const same = async (why, runs = [hubExport, dashboardExport]) => {
        expect((await emu.listDocs('events')).length, `${why}: the database holds the events the test counts on`).toBe(total);
        const other = await computer(browser);
        let read = 0;
        for (const run of runs) {
            const mine = await run(kept);
            await forget(other);
            const theirs = await run(other);
            expect(theirs.events, `${why}: the other computer reads every event`).toBeGreaterThanOrEqual(total);
            expect(Object.keys(mine.files), why).toEqual(Object.keys(theirs.files));
            for (const [name, text] of Object.entries(theirs.files)) {
                expect(mine.files[name] === text, `${why}: ${name}`).toBe(true);
                expect(/flow-|uid-|example\.test/.exec(text), `${name}: an account id or an address`).toBeNull();
            }
            read += mine.events;
        }
        await other.context().close();
        return read;
    };

    const first = await hubExport(kept);
    expect(first.events, 'the first reads every event, and the newest to know where to go on from').toBe(total + 1);
    const bundle = JSON.parse(Object.values(first.files)[0]);
    expect(bundle.session_log.length).toBe(STUDENTS * LESSONS);
    expect(bundle.learning_analytics.length).toBeGreaterThan(0);
    // The two teachers' paper classes, which are both a C01.
    expect(bundle.paper_progress.map((row) => [row.student_id, row.teacher_id])).toEqual([['P_00000000', 'TCH2'], ['P_00000001', 'TCH3']]);

    const again = await hubExport(kept);
    expect(again.files).toEqual(first.files);
    expect(again.events, 'the last minute, and the events without a session').toBeLessThan(200);

    const lessonNow = STUDENTS * PER_SESSION;
    const newId = idMaker(99);
    await emu.setDocs(Array.from({ length: STUDENTS }, (_, i) => lesson(i + 1, 4, Date.now() - 50 * 60000, newId)).flat());
    total += lessonNow;
    const next = await same('a new lesson');
    expect(next).toBeGreaterThanOrEqual(lessonNow);
    expect(next, 'the new lesson once, and little more').toBeLessThan(lessonNow + 600);

    // S005 leaves the study: the daily job tags the data, and deletes it a week later.
    // S007's is deleted before any export sees the tag.
    const tagged = [...await of('events', 'S005'), ...await of('sessions', 'S005')].map(([path]) => path);
    const deleted = [...await of('events', 'S007'), ...await of('sessions', 'S007')].map(([path]) => path);
    expect(tagged.length).toBe((LESSONS + 1) * (PER_SESSION + 1));
    expect(await stored(kept)).toContain('"participantId":"S005"');
    await emu.patchDocs(tagged, { _erasurePending: true });
    await same('a student tagged for erasure');
    // A teammate's report still names the student who wrote it, as the server's does, until the job redacts it.
    expect(await stored(kept)).not.toContain('"participantId":"S005"');
    expect(await stored(kept)).toContain('"participantId":"S007"');
    await emu.deleteDocs(deleted);
    total -= (LESSONS + 1) * PER_SESSION;
    await same('a student deleted between two exports');
    expect(await stored(kept)).not.toContain('"participantId":"S007"');

    // Put back from a backup with the time it was first saved, older than the copy's newest.
    expect(said, 'the server counted, and the copy had its number each time').toEqual([]);
    const [[path, event]] = lesson(6, 1, START + 7 * DAY, idMaker(5)).slice(3);
    await emu.setDocs([[path, event]]);
    total += 1;
    await same('an event put back', [hubExport]);
    expect(said).toEqual([expect.stringMatching(/the copy has \d+ events and the server \d+: read again/)]);

    await kept.goto('/hub.html');
    await expect(kept.locator('#teacher-name')).toHaveText(OWNER.name, { timeout: 20_000 });
    // Not awaited in the page: it leaves for the login page, and an answer still on its way then fails the test.
    await kept.evaluate(() => { handleLogout(); });
    await kept.waitForURL(/teacher-login\.html/, { timeout: 30_000 });
    expect(await kept.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('marsvet-la-events');
});

test('the day\'s reads used up, or the line cut, in the middle: no file, the reason, and the next try reads the rest', async ({ browser }) => {
    const total = STUDENTS * LESSONS * PER_SESSION + TEACHERS.length;
    const page = await computer(browser);
    const downloads = [];
    page.on('download', (d) => downloads.push(d.suggestedFilename()));
    await page.locator('#admin-tab-btn').click();
    const dialog = page.getByRole('dialog');

    await meter(page, 3000);
    await page.getByRole('button', { name: 'Export JSON' }).click();
    await expect(dialog).toContainText('Export stopped. No file was saved. Could not read events.', { timeout: 60_000 });
    await expect(dialog).toContainText('The app has reached its limit for today. It works again at 10:00 in the morning (Greek time).');
    await expect(dialog).toContainText('The events read so far are kept on your device. The next export goes on from there.');
    await page.screenshot({ path: 'test-results-flows/export-limit.png' });
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();

    // The other page, the line cut before it starts.
    await openDashboard(page);
    await page.context().setOffline(true);
    await page.locator('#research-download-all-btn').click();
    await expect(dialog).toContainText('Export stopped. No file was saved. Could not read ', { timeout: 240_000 });
    for (const name of ['events', 'questionnaires', 'paper_micro_surveys', 'teams']) await expect(dialog).toContainText(name);
    await expect(dialog).toContainText('Check the connection.');
    await page.context().setOffline(false);
    expect(downloads, 'no file came').toEqual([]);

    const rest = await hubExport(page);
    expect(rest.events, 'the pages that were kept are not read again').toBeLessThan(total - 2000 + 400);
    const other = await computer(browser);
    const whole = await hubExport(other);
    expect(Object.values(rest.files)[0] === Object.values(whole.files)[0], 'the file of a whole read').toBe(true);
});
