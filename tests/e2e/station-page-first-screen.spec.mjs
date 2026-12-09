/**
 * The first screen of a station on a phone: the student's clue and key
 * detail are in view before any scrolling (pre-scene plan, section 5.3, the
 * first-screen rule; Fable's correction 1 measured it against the fixed
 * phone bar, which the owner's request of 7 Dec 2026 took away, so the
 * screen's own foot is the line now).
 *
 * A class view at 390 x 844 (a role-divided class in the asymmetric arm, a
 * team of four, default text size, the page scrolled to the top), for every
 * role of every station of the built-in catalogue: the clue list ends within
 * the screen, and the key detail at least starts within it. The boxes are
 * read from the page, so the header, the station line and the card's own
 * lines all count.
 *
 * The rule is for the rewritten texts (at most 90 words a role and station
 * before the scene): the texts of before ran to about 340 and could not meet
 * it. So the cases skip, saying so, on a tree without the content change,
 * which the seam it adds (PRESCENE-TEXT-V2 in
 * ar-app/analytics/export-seams.js) marks. FIRST_SCREEN_ALWAYS=1 runs them
 * anyway, to measure a candidate text before it lands, e.g. a scratch copy
 * with a scenario's patch applied (the Thalassa pilot met the rule there on
 * 3 Dec 2026, all four roles; the texts of before failed it).
 *
 * The stations are read from ar-app/scenarios-data.js (every scenario and
 * location, Week 0 once), as the plan asks once every station's texts have
 * landed (9 Dec 2026). Its acceptance stands: the rule for at least 90 % of
 * role-stations, the rest named in EXCEPT below with the reason.
 *
 * Served locally only through a server that blanks the Firebase key; the
 * backend is the in-page fake (tests/e2e/fixtures/fake-firebase.js).
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const SEAMS = readFileSync(resolve(here, '..', '..', 'ar-app', 'analytics', 'export-seams.js'), 'utf8');
const TEXTS_LANDED = /id: 'PRESCENE-TEXT-V2'/.test(SEAMS);
const ALWAYS = process.env.FIRST_SCREEN_ALWAYS === '1';

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

/** Every station of the built-in catalogue: scenario id, location index, and a name for the report. */
function catalogueStations() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(resolve(here, '..', '..', 'ar-app', 'scenarios-data.js'), 'utf8')
        + '\n;this.__D = SCENARIOS_DATA;', ctx);
    const seen = new Set();
    const out = [];
    for (const bucket of Object.values(ctx.__D)) {
        for (const s of bucket.scenarios || []) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
            (s.locations || []).forEach((l, i) => out.push({ scenario: s.id, loc: i, name: `${s.id}, station ${i + 1}` }));
        }
    }
    return out;
}
const STATIONS = catalogueStations();

/**
 * Role-stations that may miss the rule, keyed "<scenario>#<location index>
 * <role>", each with its reason. The plan allows up to 10 % of them.
 */
const WEEK0 = 'Week 0 shows every class the team brief with all four pieces, under its fixed "how the session works" box, '
    + 'and no role card: the rule reads a role card';
const EXCEPT = Object.fromEntries([0, 1].flatMap((loc) => ROLES.map((r) => [`week0-ministry-01#${loc} ${r}`, WEEK0])));

test('the first-screen rule covers the whole catalogue, with at most 10 % named exceptions', () => {
    expect(STATIONS.length, 'every built-in station').toBeGreaterThanOrEqual(30);
    const keys = new Set(STATIONS.flatMap((st) => ROLES.map((r) => `${st.scenario}#${st.loc} ${r}`)));
    for (const k of Object.keys(EXCEPT)) expect(keys.has(k), `${k} names a role-station`).toBe(true);
    expect(Object.keys(EXCEPT).length).toBeLessThanOrEqual(Math.floor(keys.size / 10));
});

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one run is enough: the viewport is set here');
});

/** A student of a team of four in an asymmetric class, the backend faked. */
async function openClass(context, page, role) {
    await context.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await context.addInitScript((o) => {
        if (sessionStorage.getItem('__fs_seeded')) return;
        sessionStorage.setItem('__fs_seeded', '1');
        localStorage.setItem('marsvet_language', 'en');
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-current-week', '1');
        localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }));
        localStorage.setItem('marsvet-participant-id', 'S902');
        localStorage.setItem('marsvet-student-id', 'S902');
        localStorage.setItem('marsvet-condition', JSON.stringify({ condition: 'AR_ASYMMETRIC', setAt: new Date().toISOString(), setBy: 'teacher' }));
        const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        store.teams = { T001: { name: 'E2E Team', maxSize: 4, condition: 'AR_ASYMMETRIC' } };
        localStorage.setItem('__fakefs', JSON.stringify(store));
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: 'E2E Team', teamCode: 'E2E-0001', teamId: 'T001', teamVerified: true, isCaptain: false,
            teamMembers: [], teamMaxSize: 4, role: o.role, roleWeek: 1, specialization: 'hvac-refrigeration',
        }));
    }, { role });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA && window.MarsBriefingV3
        && window.SCENARIOS_DATA['hvac-refrigeration'] && window.SCENARIOS_DATA.tourism));
}

/** Into the scenario at the station, as the picker and the Next button take a student there. */
async function openStation(page, { scenario, loc }, role) {
    await page.evaluate(({ id, loc, role }) => {
        const app = window.app;
        app.currentRole = role;
        app.teamId = 'T001'; app.teamVerified = true; app.teamName = 'E2E Team'; app.teamCode = 'E2E-0001';
        let sc = null;
        for (const k of Object.keys(window.SCENARIOS_DATA)) {
            sc = sc || (window.SCENARIOS_DATA[k].scenarios || []).find((s) => s.id === id);
        }
        app.startScenario(sc);
        if (loc) { app.currentLocationIndex = loc; app.renderCurrentLocation(); }
    }, { id: scenario, loc, role });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await expect(page.locator('#ar-content .bv3-card')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
}

/** The boxes the rule reads, in viewport coordinates. */
function measure(page) {
    return page.evaluate(() => {
        const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
        const card = document.querySelector('#ar-content .bv3-card');
        const clue = card && card.querySelector('.bv3-clue-box');
        return {
            scrollY: window.scrollY,
            screen: window.innerHeight,
            card: box(card),
            clue: box(clue),
            key: box(card && card.querySelector('.bv3-key')),
            bar: document.querySelectorAll('#ar-screen .bv3-bar').length,
            textSize: getComputedStyle(document.documentElement).fontSize,
        };
    });
}

for (const station of STATIONS) {
    for (const role of ROLES) {
        if (EXCEPT[`${station.scenario}#${station.loc} ${role}`]) continue;
        test(`${station.name}, ${role}: the clue ends within the first screen and the key detail starts within it`, async ({ page, context }) => {
            test.skip(!TEXTS_LANDED && !ALWAYS,
                `${station.name} still has the texts from before the rewrite: the first-screen rule applies from the `
                + 'content branch (the prescene-texts branch, seam PRESCENE-TEXT-V2). FIRST_SCREEN_ALWAYS=1 measures a candidate.');
            await openClass(context, page, role);
            await openStation(page, station, role);
            const m = await measure(page);
            expect(m.scrollY, 'the page is at its top').toBe(0);
            expect(m.screen, 'an 844 px screen').toBe(844);
            expect(m.bar, 'no bar at the foot of the screen (7 Dec 2026)').toBe(0);
            expect(m.clue, 'the card has its clue').not.toBeNull();
            expect(m.key, 'the card has its key detail').not.toBeNull();
            expect(m.clue.bottom, `the clue list ends within the screen (${Math.round(m.clue.bottom)} vs ${m.screen})`)
                .toBeLessThanOrEqual(m.screen);
            expect(m.key.top, `the key detail starts within the screen (${Math.round(m.key.top)} vs ${m.screen})`)
                .toBeLessThan(m.screen);
            test.info().annotations.push({ type: 'first screen', description: `${role}: clue ends ${Math.round(m.clue.bottom)}, key detail ${Math.round(m.key.top)}-${Math.round(m.key.bottom)}, screen ${m.screen}` });
        });
    }
}
