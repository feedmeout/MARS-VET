/**
 * The first screen of a station on a phone: the student's clue and key
 * detail are in view before any scrolling (pre-scene plan, section 5.3, the
 * first-screen rule; Fable's correction 1: re-measured with the fixed
 * phone bar).
 *
 * A class view at 390 x 844 (a role-divided class in the asymmetric arm, a
 * team of four, default text size, the page scrolled to the top), for every
 * role of every station in ALLOW below: the clue list ends above the top of
 * the fixed phone bar (AR View + Writing Task, briefing-v3.css .bv3-bar),
 * and the key detail at least starts above it. The boxes are read from the
 * page, so the header, the station line and the card's own lines all count.
 *
 * The rule is for the rewritten texts (claude/prescene-texts, about 130
 * words a role and station): the texts of before run to about 540 words and
 * cannot meet it. So the cases skip, saying so, until the content branch
 * lands, which the seam it adds (PRESCENE-TEXT-V2 in
 * ar-app/analytics/export-seams.js) marks. FIRST_SCREEN_ALWAYS=1 runs them
 * anyway, to measure a candidate text before it lands, e.g. a scratch copy
 * with a scenario's patch applied (the Thalassa pilot met the rule there on
 * 3 Dec 2026, all four roles; the texts of before failed it).
 *
 * How the list grows to all stations: add each scenario's stations to ALLOW
 * when its rewritten texts land and pass here (run the spec with
 * FIRST_SCREEN_ALWAYS=1 on the integrator's tree before the content PR
 * opens). When every built-in station is listed, replace ALLOW with the
 * whole catalogue (every scenario and location of SCENARIOS_DATA, read in
 * the page) and keep the plan's acceptance: the rule for at least 90 % of
 * role-stations, the rest named here with the reason.
 *
 * Served locally only through a server that blanks the Firebase key; the
 * backend is the in-page fake (tests/e2e/fixtures/fake-firebase.js).
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const SEAMS = readFileSync(resolve(here, '..', '..', 'ar-app', 'analytics', 'export-seams.js'), 'utf8');
const TEXTS_LANDED = /id: 'PRESCENE-TEXT-V2'/.test(SEAMS);
const ALWAYS = process.env.FIRST_SCREEN_ALWAYS === '1';

/** The stations held to the rule: scenario id, location index, and a name for the report. */
const ALLOW = [
    { scenario: 'hvac-refrigeration-05', loc: 0, name: 'Thalassa, station 1 (walk-in cooler)' },
];
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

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
        const bar = document.querySelector('#ar-screen .bv3-bar');
        return {
            scrollY: window.scrollY,
            card: box(card),
            clue: box(clue),
            key: box(card && card.querySelector('.bv3-key')),
            bar: box(bar),
            barFixed: !!bar && getComputedStyle(bar).position === 'fixed',
            textSize: getComputedStyle(document.documentElement).fontSize,
        };
    });
}

for (const station of ALLOW) {
    for (const role of ROLES) {
        test(`${station.name}, ${role}: the clue ends above the phone bar and the key detail starts above it`, async ({ page, context }) => {
            test.skip(!TEXTS_LANDED && !ALWAYS,
                `${station.name} still has the texts from before the rewrite: the first-screen rule applies from the `
                + 'content branch (claude/prescene-texts, seam PRESCENE-TEXT-V2). FIRST_SCREEN_ALWAYS=1 measures a candidate.');
            await openClass(context, page, role);
            await openStation(page, station, role);
            const m = await measure(page);
            expect(m.scrollY, 'the page is at its top').toBe(0);
            expect(m.barFixed, 'the phone bar is fixed to the foot of the screen').toBe(true);
            expect(m.bar.top, 'the bar sits at the foot of an 844 px screen').toBeGreaterThan(844 - 120);
            expect(m.clue, 'the card has its clue').not.toBeNull();
            expect(m.key, 'the card has its key detail').not.toBeNull();
            expect(m.clue.bottom, `the clue list ends above the phone bar (${Math.round(m.clue.bottom)} vs ${Math.round(m.bar.top)})`)
                .toBeLessThanOrEqual(m.bar.top);
            expect(m.key.top, `the key detail starts above the phone bar (${Math.round(m.key.top)} vs ${Math.round(m.bar.top)})`)
                .toBeLessThan(m.bar.top);
            test.info().annotations.push({ type: 'first screen', description: `${role}: clue ends ${Math.round(m.clue.bottom)}, key detail ${Math.round(m.key.top)}-${Math.round(m.key.bottom)}, bar ${Math.round(m.bar.top)}` });
        });
    }
}
