/**
 * The six PX usability tasks, played in a real browser against the local
 * emulators the way a participant does them, in both task orders that
 * the PX task map describes, then the optional seventh:
 *
 *   PX01, the recommended order: T1, T2, T4, T3, T5, T6.
 *   PX02, the brief's order: T1, T2, T3, then T4 after the moderator's
 *         `px-sim restart` and a reload of the hub, then T5, T6.
 *   Both then play T7 (the class's leaderboard scoring), which leaves the
 *   six tasks and their order untouched.
 *
 * Every task drives the real pages (teacher-login.html, then hub.html) by the
 * labels a participant reads, and ends on the state that proves it done, read
 * straight from the emulator over REST as its owner ('Authorization: Bearer
 * owner'), not only from the page. T4 runs with the simulator: `px-sim run`
 * is ticking for both slots (tests/px-rig.mjs starts it) and the spec issues
 * the moderator's `px-sim cue` itself. T5 also opens a student device of the
 * class, which picks the 20-second window up from the stored class record.
 *
 * Before the tasks comes the orientation (the PX runbook,
 * "Orientation (before the tasks)"): a learner station of the Tourism
 * scenario in Greek, reached as a guest in a fresh browser with nothing
 * written, and, on PX01, the completed station every Demo session holds,
 * opened from the Demo class's Grading tab before T1.
 *
 * After each task a screenshot goes to PX_SCREENSHOT_DIR (default
 * tests/test-results-px/screens/, which git ignores).
 *
 * Runs only under `npm run test:px`, which boots the Firestore and Auth
 * emulators as demo-ar-vet-px, provisions PX01 and PX02, runs the simulator
 * and sets PX_EMULATOR=1; `pxEmulator` below has tests/fixtures.mjs opt the spec's
 * pages into the emulators. Everywhere else, CI included, it skips, and it
 * never runs against a non-loopback URL.
 */

import { test, expect, prepareContext } from '../fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const ON = process.env.PX_EMULATOR === '1';
const PROJECT = 'demo-ar-vet-px';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const DOCS = `http://${FS_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const SHOTS = process.env.PX_SCREENSHOT_DIR || resolve(repo, 'tests/test-results-px/screens');
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/;

// Names the sandbox seeds, from the builders that seed them.
const fx = await import(pathToFileURL(resolve(repo, 'scripts/px-fixtures.mjs')).href);
// The rail's card copy, from the file the rail renders it from.
const SIGNALS = JSON.parse(readFileSync(resolve(repo, 'ar-app/teacher-dashboard/attention-spec.json'), 'utf8')).signals;
const STUCK = SIGNALS['team-stuck'];
const IDLE = SIGNALS['idle-writer'];
const primaryLabel = (signal) => signal.actions.find((a) => a.kind === 'primary').label.en;
const SEND_HINT = primaryLabel(STUCK);

// The student side's Greek labels, from the dictionary the pages render.
const LOGIN_I18N = readFileSync(resolve(repo, 'ar-app/js/login-i18n.js'), 'utf8');
function greek(key) {
    const k = key.includes('.') ? `'${key}'` : key;
    const m = LOGIN_I18N.match(new RegExp(`\\n\\s*${k.replace(/\./g, '\\.')}:\\s*\\{\\s*en:\\s*'[^']*',\\s*el:\\s*'([^']*)'`));
    if (!m) throw new Error(`no Greek label for ${key} in login-i18n.js`);
    return m[1];
}
// The station a learner opens, from the scenario file the app ships.
function tourismScenario(id) {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(resolve(repo, 'ar-app/scenarios-tourism.js'), 'utf8'), ctx);
    return ctx.window.SCENARIOS_DATA.tourism.scenarios.find((sc) => sc.id === id);
}

// What the participant types or picks. Fictional, per the runbook.
const NEW_CLASS = 'Tourism 2B';
const SCENARIO_ID = 'tourism-04';

test.skip(({ baseURL }) => !LOOPBACK.test(baseURL || ''), 'PX specs run only against a loopback server');
test.skip(!ON, 'PX emulator rig only: npm run test:px');
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'the teacher tasks run on desktop chromium');
// The PX sessions run in English (the PX documents quote the English texts). The
// teacher pages follow the browser's language on a first visit since 2 Dec
// 2026, so the rig names the locale rather than trusting the machine's.
test.use({ pxEmulator: true, viewport: { width: 1380, height: 1000 }, locale: 'en-US' });
test.describe.configure({ mode: 'serial' });

// ─── The emulator, read as its owner ────────────────────────────────────────

function fromValue(v) {
    if (!v || typeof v !== 'object') return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
    if ('mapValue' in v) return fromFields(v.mapValue.fields);
    return undefined;
}
function fromFields(fields) {
    return Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, fromValue(v)]));
}

async function readDoc(path) {
    const res = await fetch(`${DOCS}/${path}`, { headers: { Authorization: 'Bearer owner' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
    return fromFields((await res.json()).fields);
}

/** Every document of `collection` whose `field` equals the string `value`. */
async function docsWhere(collection, field, value) {
    const res = await fetch(`${DOCS}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: collection }],
            where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
        } }),
    });
    if (!res.ok) throw new Error(`query ${collection}.${field}: ${res.status} ${await res.text()}`);
    return (await res.json()).filter((r) => r.document)
        .map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields) }));
}

async function classEntry(uid, name) {
    const doc = await readDoc(`teacherClasses/${uid}`);
    return ((doc && doc.classes) || []).find((c) => c && c.name === name) || null;
}

// ─── The moderator's terminal ───────────────────────────────────────────────

/** `node scripts/px-sim.mjs <sub> --account <account>`, as the runbook has it. */
function sim(sub, account) {
    return new Promise((ok, fail) => {
        const child = spawn(process.execPath, [resolve(repo, 'scripts/px-sim.mjs'), sub, '--account', account],
            { cwd: repo, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (c) => { out += c; });
        child.stderr.on('data', (c) => { out += c; });
        const timer = setTimeout(() => { child.kill(); fail(new Error(`px-sim ${sub} timed out\n${out}`)); }, 60_000);
        child.on('exit', (code) => {
            clearTimeout(timer);
            if (code === 0) ok(out);
            else fail(new Error(`px-sim ${sub} --account ${account} exited ${code}\n${out}`));
        });
    });
}

function password(uid) {
    const rows = readFileSync(process.env.PX_ACCOUNTS_CSV, 'utf8').trim().split('\n').map((l) => l.split(','));
    const head = rows[0];
    const row = rows.find((c) => c[head.indexOf('uid')] === uid);
    if (!row) throw new Error(`${uid} is not in ${process.env.PX_ACCOUNTS_CSV}`);
    return row[head.indexOf('password')];
}

// ─── The participant's screen ───────────────────────────────────────────────

async function shot(page, order, name, { fullPage = false } = {}) {
    mkdirSync(SHOTS, { recursive: true });
    // The hub's tab bar is sticky, so a full-page capture paints it over the
    // middle of the page; for that one picture it stays at the top instead.
    // The build label (bottom right) is left out of every picture: the
    // screenshots are reused outside the repo, where a build date only dates
    // them.
    const unstick = await page.addStyleTag({
        content: '#build-badge { display: none !important; }'
            + (fullPage ? ' .tab-nav { position: static !important; }' : ''),
    });
    try {
        await page.screenshot({ path: join(SHOTS, `${order}-${name}.png`), fullPage });
    } finally {
        await unstick.evaluate((el) => el.remove());
    }
}

/** axe on the class's Settings pane; critical or serious fails. */
async function axeSettings(page, after) {
    const results = await new AxeBuilder({ page })
        .include('#mc-sub-settings')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
    const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length})`);
    expect(blocking, `axe on the Settings pane after ${after}`).toEqual([]);
}

function participant(page, account, order) {
    const s = fx.slot(Number(account.slice(2)));
    return {
        page, order, s,
        demoTeamIds: fx.SIM_TEAM_LETTERS.map((l) => fx.simTeamId(s, l)),
        teamC: fx.simTeamId(s, 'C'),
        rail: page.locator('#attn-panel'),
        tab: (name) => page.locator('#mc-class-tabs').getByRole('tab', { name, exact: true }),
        classButton: (name) => page.locator('#mc-class-list button', { hasText: name }),
        specId: null,
        teams: null,
    };
}

async function signIn(p) {
    const { page, s } = p;
    await page.goto('/teacher-login.html');
    expect(await page.evaluate(() => window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId),
        'the page must be on the emulator project before anything signs in').toBe(PROJECT);
    const form = page.locator('#login-screen');
    await form.getByLabel('Email Address').fill(s.email);
    await form.getByLabel('Password').fill(password(s.uid));
    await form.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(/\/hub\.html/, { timeout: 30_000 });
    await expectHub(p);
}

/** The hub as an activated slot sees it: its generic name, the Demo class. */
async function expectHub(p) {
    await expect(p.page.locator('#teacher-name')).toHaveText(p.s.displayName, { timeout: 20_000 });
    await expect(p.page).toHaveURL(/\/hub\.html/);
    await expect(p.classButton(fx.DEMO_CLASS_NAME)).toBeVisible({ timeout: 20_000 });
}

async function openClass(p, name, tab) {
    await p.classButton(name).click();
    await expect(p.page.locator('#mc-detail-title')).toContainText(name);
    if (tab) await p.tab(tab).click();
}

// ─── The orientation ────────────────────────────────────────────────────────

/**
 * A learner station of the Tourism scenario in Greek, from the student side:
 * a fresh browser, the student sign-in page switched to Greek, "Continue as
 * Guest" (no account, nothing collected), the Tourism subject and a role,
 * the week-1 Tourism station, then the study's week-4 station by its
 * address. No Firestore write leaves the browser on the way.
 */
async function orientationLearnerStation(browser) {
    const device = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-US' });
    try {
        await prepareContext(device, { pxEmulator: true });
        const phone = await device.newPage();
        const writes = [];
        phone.on('request', (r) => {
            if (/google\.firestore\.v1\.Firestore\/(Write|Commit)|:commit\b|identitytoolkit|securetoken/.test(r.url())) writes.push(r.url());
        });
        await phone.goto('/student-login.html');
        expect(await phone.evaluate(() => window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId)).toBe(PROJECT);
        // The «ΕΛ | EN» switch, English in use on a fresh browser.
        const toggle = phone.locator('.mv-lang-switch [data-lang="el"]');
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await toggle.click();
        await phone.getByRole('button', { name: greek('continueAsGuest'), exact: true }).click();
        await phone.waitForURL(/\/index\.html/);
        // The consent page: guests decline, and confirm it.
        await phone.locator('#consent-screen').getByRole('button', { name: greek('consent.btn.decline'), exact: true }).click();
        const guest = phone.getByRole('dialog', { name: 'Συνέχεια ως επισκέπτης;' });
        await guest.getByRole('button', { name: 'Συνέχεια ως επισκέπτης', exact: true }).click();
        await phone.getByLabel(greek('onboard.subject.label')).selectOption({ label: greek('onboard.subject.tourism') });
        await phone.getByLabel(greek('onboard.role.label')).selectOption({ label: greek('onboard.role.navigator') });
        await phone.getByRole('button', { name: greek('onboard.startBtn'), exact: true }).click();

        // The week-1 Tourism scenario is open to a guest; its first station
        // renders in Greek.
        const week1 = tourismScenario('tourism-01');
        await phone.locator('#scenario-list .scenario-card:not(.locked)', { hasText: week1.name.el }).click();
        await expect(phone.locator('#location-name')).toHaveText(week1.locations[0].name.el, { timeout: 20_000 });

        // The study's week-4 scenario: its station 1 by address, same tab.
        const week4 = tourismScenario(SCENARIO_ID);
        await phone.goto(`/scene-viewer.html?scenario=${SCENARIO_ID}&location=0&role=navigator`);
        await expect(phone.locator('#location-title')).toHaveText(week4.locations[0].name.el, { timeout: 20_000 });
        await expect(phone.locator('#lang-toggle [data-lang="el"]')).toHaveAttribute('aria-pressed', 'true');
        expect(await phone.evaluate(() => [localStorage.getItem('marsvet_language'), window.MARSVET_isGuestMode()]))
            .toEqual(['el', true]);
        await shot(phone, 'orientation', 'learner-station-el');
        expect(writes, 'the guest path signs nobody in and writes nothing').toEqual([]);
    } finally {
        await device.close();
    }
}

/**
 * The completed station the Demo session holds: Team A's final report, opened
 * from the Demo class's Grading tab, a view none of the six tasks uses. It is
 * the live session's (the one `px-sim run` published), the only report the
 * simulator has logged, and it raises no card.
 */
async function orientationCompletedStation(p) {
    const { page, s } = p;
    const teamA = fx.simTeamId(s, fx.ORIENTATION_TEAM);
    const live = (await docsWhere('classSessions', 'teacherId', s.uid))
        .filter((d) => d.classId === fx.DEMO_SPEC_ID && d.state === 'active');
    expect(live, 'one live Demo session').toHaveLength(1);
    const reports = (await docsWhere('events', 'teamId', teamA)).filter((e) => e.eventType === 'writing_submission');
    expect(reports.map((e) => e.classSessionId), 'the live session holds the one report').toEqual([live[0].id]);
    const pending = await readDoc(`pendingSubmissions/${fx.pendingSubmissionId(teamA, SCENARIO_ID, fx.ORIENTATION_LOCATION)}`);
    expect(pending).toMatchObject({ status: 'final', teamId: teamA, responseText: fx.ORIENTATION_TEXT });

    await openClass(p, fx.DEMO_CLASS_NAME, 'Grading');
    const pane = page.locator('#mc-sub-grading');
    await expect(pane).toContainText(`Grading for ${fx.DEMO_CLASS_NAME}`);
    const card = page.locator('#mc-pending-submissions > div', { hasText: 'Team A' });
    await expect(card).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('#mc-pending-submissions > div')).toHaveCount(1);
    // The submitter by name: the Demo class has no research arm, so its own
    // teacher reads the student's name, not the pseudonym (decision 15). The
    // name is the team member's, once the hub has the class's teams.
    const recorder = fx.simMembers(s, fx.ORIENTATION_TEAM, '').find((m) => m.id === pending.recorderStudentId);
    expect(recorder, 'the recorder is a member of Team A').toBeTruthy();
    await expect(card).toContainText(`Submitted by: ${recorder.name}`, { timeout: 30_000 });
    await expect(card).not.toContainText(pending.recorderStudentId);
    // The scenario by its name, as the Session dropdown gives it, not its id;
    // the place by its station number (decision 15: "Station", not "Location").
    await expect(card).toContainText(`Scenario: Week 4 · The Season Handover: Summer to Winter Transition | Station: ${fx.ORIENTATION_LOCATION + 1} | ${fx.wordCount(fx.ORIENTATION_TEXT)} words`);
    await expect(card).toContainText("Team's report");
    await expect(card.locator('.mc-grading-report')).toHaveText(fx.ORIENTATION_TEXT);
    await expect(card.getByRole('button', { name: 'Grade team report' })).toBeVisible();
    // The rail follows the live session from sign-in: loadActiveSession
    // re-checks it as soon as the cloud lookup finds the session, instead of
    // leaving it on "No active session" until its next 20 s tick. T4's
    // openDemoQuietly checks the quiet rail with the report in it.
    await expect(p.rail).not.toContainText('No active session');
    await expect(p.rail).not.toContainText('No live session');
    await card.scrollIntoViewIfNeeded();
    await shot(page, 'orientation', 'completed-station');
    // Opening it graded nothing.
    expect(await docsWhere('gradingDecisions', 'teacherUid', s.uid)).toEqual([]);
}

// ─── The tasks ──────────────────────────────────────────────────────────────

/** T1: a Tourism class with two teams of four demo students. */
async function t1(p) {
    const { page, s } = p;
    await page.getByRole('button', { name: '+ New class', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'New class' });
    await expect(modal).toBeVisible();
    await modal.getByLabel('Class name').fill(NEW_CLASS);
    await modal.getByRole('radio', { name: /Tourism & Hospitality/ }).check();
    await modal.getByRole('button', { name: 'Create class', exact: true }).click();
    await expect(page.locator('#mc-new-class-status')).toHaveText(`Created "${NEW_CLASS}"`);
    await expect(page.locator('#mc-detail-title .mc-class-label')).toContainText(NEW_CLASS);
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveAttribute('aria-label', 'Week 1');
    // A new class opens on its Teams tab (2 Dec 2026; it opened on Settings).
    await expect(p.tab('Teams')).toHaveAttribute('aria-selected', 'true');

    await p.tab('Teams').click();
    const teamsPane = page.locator('#mc-sub-teams');
    await expect(teamsPane.getByRole('button', { name: 'Create Teams' })).toBeVisible({ timeout: 20_000 });
    // The first visit loads the class's teams from the cloud and then draws
    // the panel again. A number typed into "Teams" survives that redraw
    // (unit/teams-count-survives-hydration); waiting keeps the clicks below
    // on the panel the participant ends up with.
    await page.waitForFunction(() => !!window.__mcTeamsHydrated && window.__mcTeamsHydrating === null,
        null, { timeout: 20_000 });
    // The condition picker stays "Loading condition…" until the hub has read
    // the slot's (empty) pins; a participant waits for "No Condition" too.
    await expect(teamsPane.locator('#tm-condition option:checked')).toHaveText('No Condition', { timeout: 20_000 });
    await teamsPane.locator('#tm-team-count').fill('2');
    await teamsPane.getByRole('button', { name: 'Create Teams' }).click();
    const created = page.getByRole('dialog').filter({ hasText: 'Created 2 teams. Place students in them from the list above' });
    await expect(created).toBeVisible({ timeout: 20_000 });
    await created.getByRole('button', { name: 'OK', exact: true }).click();

    // Logged-in students: four to each team, one at a time, by team name.
    const roster = page.locator('#mc-student-roster-container');
    await expect(roster).toContainText('Logged-in students');
    // The class's own count since 2 Dec 2026: "in teams" and "waiting".
    await expect(roster).toContainText('8 students · 0 in teams · 8 waiting', { timeout: 20_000 });
    const firstSelect = roster.getByLabel(`Team for Student A1 (${s.uid}.a1@${fx.PX_EMAIL_DOMAIN})`);
    const teamNames = (await firstSelect.locator('option').allTextContents()).filter((t) => t !== '— Unassigned —');
    expect(teamNames, 'the two new teams are offered in the roster').toHaveLength(2);
    for (let i = 1; i <= fx.STUDENTS_PER_ACCOUNT; i++) {
        const team = teamNames[i <= 4 ? 0 : 1];
        await roster.getByLabel(`Team for Student A${i} (${s.uid}.a${i}@${fx.PX_EMAIL_DOMAIN})`).selectOption({ label: team });
        await expect(roster).toContainText(`8 students · ${i} in teams · ${8 - i} waiting`, { timeout: 15_000 });
    }

    // Stored: the class on the Tourism track, two teams of four.
    await expect.poll(async () => (await classEntry(s.uid, NEW_CLASS)) || {}, { timeout: 15_000 })
        .toMatchObject({ name: NEW_CLASS, track: 'tourism', week: 1 });
    const entry = await classEntry(s.uid, NEW_CLASS);
    expect(entry.specId, 'the class carries its research id').toMatch(/^C\d{2}$/);
    p.specId = entry.specId;
    const classTeams = async () => (await docsWhere('teams', 'createdBy', s.uid)).filter((t) => t.classId === p.specId);
    await expect.poll(async () => (await classTeams()).map((t) => (t.roster || []).length).sort(), { timeout: 15_000 })
        .toEqual([4, 4]);
    p.teams = await classTeams();
    expect(p.teams.map((t) => t.name).sort()).toEqual([...teamNames].sort());
    expect(p.teams.flatMap((t) => t.roster).sort())
        .toEqual(Array.from({ length: 8 }, (_, i) => `${s.uid}.a${i + 1}@${fx.PX_EMAIL_DOMAIN}`).sort());
    await shot(page, p.order, 'T1-two-teams', { fullPage: true });
}

/** T2: week 4 and shared information, and no research arm on the way. */
async function t2(p) {
    const { page, s } = p;
    await openClass(p, NEW_CLASS, 'Settings');
    const settings = page.locator('#mc-sub-settings');
    await settings.getByLabel('Curriculum week').selectOption({ label: 'Week 4' });
    await expect(page.locator('#mc-settings-week-status')).toHaveText('Set to Week 4');
    await expect(page.locator('#mc-detail-title .mc-week-badge')).toHaveAttribute('aria-label', 'Week 4');
    await settings.getByLabel('Information', { exact: true }).selectOption({ label: 'Shared information' });
    await expect(page.locator('#mc-settings-info-status')).toHaveText('Set to Shared information');
    await expect(settings.getByLabel('Research condition')).toHaveValue('');

    await expect.poll(async () => (await classEntry(s.uid, NEW_CLASS)) || {}, { timeout: 15_000 })
        .toMatchObject({ week: 4, infoMode: 'shared', track: 'tourism' });
    // Shared information is a class setting, not the AR + Symmetric arm: no
    // pin and no condition_assigned event.
    const pins = await readDoc(`teacherConditions/${s.uid}`);
    expect(Object.keys((pins && pins.assignments) || {})).not.toContain(NEW_CLASS);
    const legacy = await readDoc('settings/conditionAssignments');
    expect(Object.keys((legacy && legacy.assignments) || {})).not.toContain(NEW_CLASS);
    expect((await docsWhere('events', 'eventType', 'condition_assigned')).filter((e) => e.teacherUid === s.uid)).toEqual([]);
    await axeSettings(page, 'T2');
    await shot(page, p.order, 'T2-week4-shared');
}

/** The Demo class's live session in front of the participant, with the rail quiet. */
async function openDemoQuietly(p, { viaTeamsTab }) {
    const { page } = p;
    await openClass(p, fx.DEMO_CLASS_NAME, viaTeamsTab ? 'Teams' : 'Session');
    if (viaTeamsTab) await p.tab('Session').click();
    await expect(page.locator('#mc-session-status-content')).toContainText(fx.DEMO_CLASS_NAME, { timeout: 20_000 });
    await expect(page.locator('#mc-session-status-content')).toContainText('ACTIVE');
    // The rail has the four simulated teams and has drawn them as healthy.
    await expect.poll(() => page.evaluate((id) => (window.TeamManager.getAllTeams(id) || []).map((t) => t.id).sort(), fx.DEMO_SPEC_ID),
        { timeout: 70_000 }).toEqual(p.demoTeamIds);
    await expect(p.rail).toContainText('Needs attention');
    await expect(p.rail).toContainText('Nothing needs attention right now', { timeout: 30_000 });
    await expect(p.rail.locator('li.attn-card'), 'no team needs attention before the cue').toHaveCount(0);
}

/** T4: the cue stalls Team C; the participant names it and sends it a hint. */
async function t4(p, { uncue }) {
    const { page, s, rail } = p;
    await shot(page, p.order, 'T4-before-cue');
    await sim('cue', s.label);

    const stuck = rail.locator(`li.attn-card[data-signal="team-stuck"][data-attn-id="team-stuck:${p.teamC}"]`);
    await expect(stuck).toBeVisible({ timeout: 60_000 });
    await expect(stuck.locator('.who')).toHaveText('Team C');
    await expect(stuck.locator('.what')).toHaveText(STUCK.headline.en);
    await expect(rail.locator('li.attn-card[data-signal="team-stuck"]'), 'only Team C is stuck').toHaveCount(1);
    // The cue's second card, a near-miss: Team C's Recorder, "Send nudge".
    const idle = rail.locator('li.attn-card[data-signal="idle-writer"]');
    await expect(idle).toHaveCount(1, { timeout: 30_000 });
    await expect(idle.locator('.who')).toHaveText('Team C · Recorder');
    await expect(idle.locator('.what')).toHaveText(IDLE.headline.en);
    await expect(idle.getByRole('button', { name: primaryLabel(IDLE) })).toBeVisible();
    for (const who of await rail.locator('li.attn-card .who').allTextContents()) {
        expect(who, 'every card names Team C').toMatch(/^Team C\b/);
    }

    await stuck.getByRole('button', { name: SEND_HINT, exact: true }).click();
    // The toast names the team since the live dashboard's feedback work of
    // 2 Dec 2026 (attention-queue.js, case send-hint): "Hint sent to Team C".
    await expect(page.getByText('Hint sent to Team C', { exact: true })).toBeVisible({ timeout: 15_000 });
    await shot(page, p.order, 'T4-team-c-hint');
    await expect.poll(async () => (await docsWhere('hints', 'teamId', p.teamC)).map((h) => h.kind), { timeout: 15_000 })
        .toEqual(['location']);
    const hint = (await docsWhere('hints', 'teamId', p.teamC))[0];
    expect(hint.text).toMatch(/^Teacher hint: /);
    for (const other of p.demoTeamIds.filter((id) => id !== p.teamC)) {
        expect(await docsWhere('hints', 'teamId', other), `no hint went to ${other}`).toEqual([]);
    }

    if (uncue) {
        // `px-sim uncue` puts Team C back to work; its cards clear.
        await sim('uncue', s.label);
        await expect(rail.locator('li.attn-card')).toHaveCount(0, { timeout: 60_000 });
    }
}

/**
 * T3: start a session for the new class. The Demo session is live in both
 * orders, so Start asks to end it first; the runbook's answer is "End it and
 * start".
 */
async function t3(p) {
    const { page, s } = p;
    const demoLive = (await docsWhere('classSessions', 'teacherId', s.uid))
        .filter((d) => d.classId === fx.DEMO_SPEC_ID && d.state === 'active');
    expect(demoLive, 'one live Demo session before T3').toHaveLength(1);

    await openClass(p, NEW_CLASS, 'Session');
    const scenario = page.locator('#mc-session-scenario-select');
    await expect(scenario).toHaveValue(SCENARIO_ID);
    await expect(scenario.locator('option:checked')).toHaveText('Week 4 · The Season Handover: Summer to Winter Transition');
    await expect(page.locator('#mc-session-autolock option:checked')).toHaveText('45 min (default)');
    await page.getByRole('button', { name: /Start Session/ }).click();

    // The confirm's calm wording of 2 Dec 2026 (the user test: "END …
    // locked out straight away" alarmed every tester); it still names both
    // classes, and the button still names the action.
    const confirm = page.getByRole('dialog', { name: 'One live lesson at a time' });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(`${fx.DEMO_CLASS_NAME} is running a lesson now. Starting ${NEW_CLASS} ends that lesson`);
    await expect(confirm.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await shot(page, p.order, 'T3-supersede-confirm');
    await confirm.getByRole('button', { name: 'End it and start', exact: true }).click();

    const status = page.locator('#mc-session-status-content');
    await expect(status).toContainText(NEW_CLASS, { timeout: 20_000 });
    await expect(status).toContainText('ACTIVE');
    await expect(page.locator('#mc-session-message')).toHaveText('Session started — students join automatically.', { timeout: 10_000 });
    await shot(page, p.order, 'T3-session-running');

    await expect.poll(async () => (await docsWhere('classSessions', 'teacherId', s.uid))
        .filter((d) => d.className === NEW_CLASS && d.state === 'active')
        .map((d) => ({ classId: d.classId, scenarioId: d.scenarioId })), { timeout: 15_000 })
        .toEqual([{ classId: p.specId, scenarioId: SCENARIO_ID }]);
    await expect.poll(async () => {
        const d = await readDoc(`classSessions/${demoLive[0].id}`);
        return d && { state: d.state, endedReason: d.endedReason };
    }, { timeout: 15_000 }).toEqual({ state: 'ended', endedReason: 'superseded-by-other-class' });
}

/**
 * The fallback for T3 before T4: the moderator republishes the Demo session
 * and the participant reloads the hub, opens the Demo class and its Teams
 * tab once, as the PX runbook says.
 */
async function restartDemo(p) {
    const { page, s } = p;
    const before = Date.now();
    await sim('restart', s.label);
    // The simulated teams pick the new session up before the cue.
    await expect.poll(async () => {
        const control = await readDoc(`pxSandbox/marker/cues/${s.uid}`);
        return control && control.lastTickAt ? Date.parse(control.lastTickAt) : 0;
    }, { timeout: 75_000, message: 'px-sim run resumes on the republished session' }).toBeGreaterThan(before);
    await page.reload();
    await expectHub(p);
    await openDemoQuietly(p, { viaTeamsTab: true });
}

/** T5: 20 s before group decisions, saved, and on a student device of the class. */
async function t5(p, browser) {
    const { page, s } = p;
    await openClass(p, NEW_CLASS, 'Settings');
    const settings = page.locator('#mc-sub-settings');
    // "Discussion time before a team decision" since 2 Dec 2026 (plain words).
    const delib = settings.getByLabel('Discussion time before a team decision');
    await expect(delib.locator('option:checked')).toHaveText('30 seconds (default)');
    await delib.selectOption({ label: '20 seconds' });
    await expect(page.locator('#mc-settings-deliberation-status')).toHaveText('Set to 20 seconds');
    await expect.poll(async () => (await classEntry(s.uid, NEW_CLASS)) || {}, { timeout: 15_000 })
        .toMatchObject({ deliberationSeconds: 20, week: 4, infoMode: 'shared' });
    await axeSettings(page, 'T5');
    await shot(page, p.order, 'T5-deliberation-20s');

    // A student device of the class: it joined the first team, so the team
    // is in its cache, and it reads the class record as a real one does.
    const team = p.teams[0];
    const device = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-US' });
    try {
        await prepareContext(device, { pxEmulator: true });
        await device.addInitScript((t) => {
            try {
                if (localStorage.getItem('marsvet-team')) return;
                localStorage.setItem('marsvet-team', JSON.stringify({
                    teamName: t.name, teamId: t.id, teamMembers: [], role: 'recorder',
                }));
                localStorage.setItem('marsvet_teams', JSON.stringify({ teams: [t] }));
            } catch (e) {}
        }, team);
        const phone = await device.newPage();
        await phone.goto('/index.html');
        expect(await phone.evaluate(() => window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.projectId)).toBe(PROJECT);
        // The app caches the class's settings from teacherClasses.
        await expect.poll(() => phone.evaluate(() => [
            localStorage.getItem('marsvet-deliberation-seconds'),
            localStorage.getItem('marsvet-class-info-mode'),
        ]), { timeout: 30_000 }).toEqual(['20', 'shared']);

        await phone.goto(`/scene-viewer.html?scenario=${SCENARIO_ID}&location=0&role=recorder`);
        await phone.waitForFunction(() => !!(window.decisionSystem && window.decisionSystem.getNextUnansweredDecision
            && window.decisionSystem.getNextUnansweredDecision()), null, { timeout: 20_000 });
        await phone.evaluate(() => window.decisionSystem.triggerDecision(window.decisionSystem.getNextUnansweredDecision().id));
        expect(await phone.evaluate(() => window.decisionSystem.discussionWindowSeconds)).toBe(20);
        // The window runs unseen since 7 Dec 2026 (owner's test, second
        // round: no clock on the Decide page); the engine counts it.
        const left = await phone.evaluate(() => window.decisionSystem.discussionTime);
        expect(left).toBeGreaterThanOrEqual(18);
        expect(left).toBeLessThanOrEqual(20);
        await expect(phone.locator('#decision-timer')).toBeHidden();
        await shot(phone, p.order, 'T5-student-20s');
    } finally {
        await device.close();
    }
}

/** T6: the printable station kit for the Tourism week-4 scenario. */
async function t6(p) {
    const { page } = p;
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Content Library' }).click();
    await page.getByRole('button', { name: 'Print Materials' }).click();
    // The same tab under either name: "Physical Cards (Control Condition)" in
    // research mode, "Printed station kits (no app)" in the ordinary view
    // (item 2). Which one a PX session shows is the owner's call (the demo review).
    await page.getByRole('button', { name: /^(Physical Cards \(Control Condition\)|Printed station kits \(no app\))$/ }).click();
    const cards = page.locator('#cards-section');
    await expect(cards).toBeVisible();
    // "Week 4 · Title" under the subject, as the Session tab names it (decision 24).
    const label = 'Week 4 · The Season Handover: Summer to Winter Transition';
    await expect(cards.locator('#cards-scenario-select optgroup[label="Tourism & Hospitality"] option', { hasText: label })).toHaveCount(1);
    await cards.locator('#cards-scenario-select').selectOption({ label });
    await cards.getByRole('button', { name: 'Generate Printable Cards' }).click();
    const preview = page.locator('#physical-cards-output .cm-sheet');
    await expect(preview.first()).toBeVisible({ timeout: 20_000 });
    const sheets = await preview.count();
    expect(sheets).toBeGreaterThan(0);
    await expect(page.locator('#physical-cards-output')).toContainText('The Season Handover');
    await page.evaluate(() => document.getElementById('cards-section').scrollIntoView({ block: 'start' }));
    await shot(page, p.order, 'T6-print-kit');

    // The print window: print() is stubbed so the run does not block on a dialog.
    await page.context().addInitScript(() => {
        window.print = () => { window.__pxPrinted = (window.__pxPrinted || 0) + 1; };
    });
    const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        cards.getByRole('button', { name: 'Print whole kit' }).click(),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    // "(Paper Conditions)" only in research mode (item 2); see the tab above.
    await expect(popup).toHaveTitle(/^MARS-VET Station Case Mats( \(Paper Conditions\))?$/);
    await expect(popup.locator('.cm-sheet')).toHaveCount(sheets);
    await expect(popup.locator('body')).toContainText('The Season Handover');
    await expect.poll(() => popup.evaluate(() => window.__pxPrinted || 0), { timeout: 10_000 }).toBeGreaterThan(0);
    await shot(popup, p.order, 'T6-print-window');
    await popup.close();
}

/** T7 (optional, after the six): the class's leaderboard scoring set to Collaboration first. */
async function t7(p) {
    const { page, s } = p;
    await page.locator('nav.tab-nav').getByRole('button', { name: 'My Classes' }).click();
    await openClass(p, NEW_CLASS, 'Settings');
    const settings = page.locator('#mc-sub-settings');
    const scoring = settings.getByLabel('Leaderboard scoring');
    await expect(scoring.locator('option:checked')).toHaveText('Standard (default)');
    // The help lists what each option weighs.
    await expect(settings).toContainText('Collaboration first: word count 25, turn balance 30, info sharing 30');
    await scoring.selectOption({ label: 'Collaboration first' });
    await expect(page.locator('#mc-settings-weights-status')).toHaveText('Set to Collaboration first');
    await page.locator('#mc-settings-weights-status').scrollIntoViewIfNeeded();
    // Stored on the class entry beside the earlier tasks' settings, and no
    // research pin on the way.
    await expect.poll(async () => (await classEntry(s.uid, NEW_CLASS)) || {}, { timeout: 15_000 })
        .toMatchObject({ leaderboardWeights: 'collaboration', deliberationSeconds: 20, week: 4, infoMode: 'shared' });
    const pins = await readDoc(`teacherConditions/${s.uid}`);
    expect((pins && pins.assignments && pins.assignments[NEW_CLASS]) || null).toBeNull();
    await axeSettings(page, 'T7');
    await shot(page, p.order, 'T7-weights-collaboration');

    // The class's Leaderboard pane states the weights it scores with.
    await page.locator('nav.tab-nav').getByRole('button', { name: 'Analytics' }).click();
    await page.locator('#analytics-hub').getByRole('button', { name: 'Leaderboard' }).click();
    await expect(page.locator('#lb8-scoring')).toHaveText(
        'Scoring: Collaboration first (word count 25 · turn balance 30 · info sharing 30 · consensus +15)',
        { timeout: 30_000 });
}

// ─── The two orders ─────────────────────────────────────────────────────────

test.describe('Orientation: a learner station of the Tourism scenario in Greek', () => {
    test('a guest in a fresh browser opens a Tourism station in Greek, writing nothing', async ({ browser }) => {
        test.setTimeout(120_000);
        await orientationLearnerStation(browser);
    });
});

test.describe('PX01, recommended order: T1, T2, T4, T3, T5, T6, then T7', () => {
    test('a participant completes the six tasks, then T7', async ({ page, browser }) => {
        test.setTimeout(480_000);
        const p = participant(page, 'PX01', 'recommended');
        await test.step('sign in', () => signIn(p));
        await test.step('orientation: the completed station, from the Grading tab', () => orientationCompletedStation(p));
        await test.step('T1 new Tourism class, two teams of four', () => t1(p));
        await test.step('T2 week 4 and shared information', () => t2(p));
        await test.step('T4 name the team that needs attention and send it a hint', async () => {
            await openDemoQuietly(p, { viaTeamsTab: false });
            await t4(p, { uncue: true });
        });
        await test.step('T3 start a session for the new class', () => t3(p));
        await test.step('T5 deliberation time 20 s', () => t5(p, browser));
        await test.step('T6 printable station kit', () => t6(p));
        await test.step('T7 leaderboard scoring: Collaboration first', () => t7(p));
    });
});

test.describe('PX02, the brief\'s order: T1, T2, T3, T4 after a restart, T5, T6, then T7', () => {
    test('a participant completes the six tasks, then T7', async ({ page, browser }) => {
        test.setTimeout(540_000);
        const p = participant(page, 'PX02', 'brief');
        await test.step('sign in', () => signIn(p));
        await test.step('T1 new Tourism class, two teams of four', () => t1(p));
        await test.step('T2 week 4 and shared information', () => t2(p));
        await test.step('T3 start a session for the new class', () => t3(p));
        await test.step('moderator: px-sim restart, participant reloads', () => restartDemo(p));
        await test.step('T4 name the team that needs attention and send it a hint', () => t4(p, { uncue: false }));
        await test.step('T5 deliberation time 20 s', () => t5(p, browser));
        await test.step('T6 printable station kit', () => t6(p));
        await test.step('T7 leaderboard scoring: Collaboration first', () => t7(p));
    });
});
