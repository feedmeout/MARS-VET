/**
 * The research events the station page fires, recorded on main as a golden
 * log, so the station page can be rebuilt without changing what the study
 * records (pre-scene plan, section 5.6; PR-A "tools and guards").
 *
 * What is recorded, and where. The page is driven as a student drives it and
 * every call into the research API is written down at the API, never at the
 * DOM:
 *   - every LA.logEvent(type, data) call, and whether LA kept the event;
 *   - CASES.trackExclusiveInfoViewed / CASES.trackInfoSharing and
 *     RashomonNarrative.markPerspectiveShared calls, with their arguments and
 *     nesting depth (so a guest's calls, which LA drops, are still seen);
 *   - the document's perspective-shared events;
 *   - after each step: the screen, the share control's state (by its id,
 *     share-info-btn-<n>, which the rebuilt page keeps) and the teamShares
 *     record the share wrote (the fake backend, tests/e2e/fixtures/fake-firebase.js).
 * The hooks are installed before any page script runs, by accessors on
 * window.LA, window.CASES and window.RashomonNarrative, so the boot of the
 * return from the AR view is recorded too. The page is driven through the
 * controls the plan keeps (share-info-btn-<n>, .vocab-item[data-vocab-idx],
 * the scene doorway) and the app's own functions (startScenario,
 * navigateLocation, setLanguage).
 *
 * The cases: one role in a team of four (arrival, a word tapped, the share,
 * the AR view and the way back), the EN/EL repaint, a revisit, a team of
 * three (two roles held), the symmetric arm, the Week 0 training mission in an
 * asymmetric class, and a guest playing alone.
 *
 * So that the log survives the rewrite of the texts (PR-B) and of the page
 * (PR-C):
 *   - authored text in a payload is replaced by the field it came from
 *     («loc0.navigator.keyDetail.en»), read from ar-app/scenarios-data.js;
 *   - times, ids and durations are replaced by placeholders;
 *   - the station's own events are compared with their data; the session's
 *     other events (session_start, cefr level, timer…) by type only;
 *   - station_content_delivered may carry the two fields PR-C adds
 *     (brief: 'v3', text: 2), and reading: 'cut4' from the reading-load
 *     cuts (seams READING-LOAD, 'cut1', SAID-ONCE, 'cut2', GENERIC-JOBS-GONE,
 *     'cut3', and ONE-LAYER, 'cut4'), and nothing else new.
 * Besides the golden comparison, each case checks the rules of section 5.6
 * directly (one station_content_delivered per arrival, none on a repaint, one
 * cases_exclusive_info_viewed per held role and arrival, asymmetric only).
 *
 * A defect of main that the golden leaves out on purpose. js/briefing-v2.js
 * repaints the briefing for about 4 s after the app appears (its install
 * poll) and on DOM changes (its observer) by calling showRoleActions() again,
 * and showRoleActions() logs station_content_delivered on every call. On the
 * way back from the AR view the station is drawn during the boot, before v2
 * is installed, so v2 repaints it: main logs station_content_delivered and
 * cases_exclusive_info_viewed TWICE on every return from the AR view; a
 * shared brief drawn inside the 4 s window is logged twice as well. The rule
 * of section 5.6 is once per arrival, and the rebuilt page (PR-C) deletes v2.
 * So every call that comes from v2's repaint (its call to showRoleActions,
 * found on the call stack) is left out of the golden logs, listed in the
 * test's annotations, and compared with a list pinned per case and step
 * (V2_LEFT_OUT), these and no others: the three calls of the way back from
 * the AR view (asymmetric-single) and the shared brief's
 * station_content_delivered on arrival (symmetric-arm, week0-practice).
 * Leaving the calls out of the logs must not hide a new repaint: one that
 * doubles the events of another step fails the pinned list. When the page
 * does not load js/briefing-v2.js (after PR-C), the list must be empty.
 * Checked with a mutation of js/briefing-v2.js whose observer
 * repaints a briefing even when the new card is already drawn: the spec as it
 * was, without the pinned list, passed all 7 cases; with it the 4 asymmetric
 * cases fail.
 *
 * Regenerate the golden logs (only for a change the study has agreed to), from
 * tests/, against a local server with the Firebase key blanked:
 *   GOLDEN_UPDATE=1 BASE_URL=http://127.0.0.1:<port> npx playwright test e2e/prescene-events-golden.spec.mjs --project=chromium
 * They live in tests/e2e/fixtures/prescene-events-golden/<case>.json; review
 * their diff like code.
 */
import { test, expect } from '../fixtures.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseScenariosData } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');
const GOLDEN_DIR = resolve(here, 'fixtures', 'prescene-events-golden');
const UPDATE = process.env.GOLDEN_UPDATE === '1';
const DATA = parseScenariosData(readFileSync(resolve(here, '..', '..', 'ar-app', 'scenarios-data.js'), 'utf8'));
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

/** The station page's own events: compared with their data. */
const STATION_EVENTS = new Set([
    'location_visit', 'location_duration', 'phase_enter', 'phase_complete', 'location_phase_summary',
    'navigation', 'station_content_delivered', 'cases_exclusive_info_viewed', 'cases_info_sharing',
    'rashomon_sharing', 'ar_view_opened', 'vocabulary_interaction', 'language_changed',
]);
/** What PR-C may add to station_content_delivered (plan 5.6), and the
 *  reading-load cuts (seams READING-LOAD, SAID-ONCE,
 *  GENERIC-JOBS-GONE and ONE-LAYER). */
const ALLOWED_NEW_FIELDS = { station_content_delivered: { brief: 'v3', reading: 'cut4', text: 2 } };

test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one run is enough: the events do not depend on the device profile');
});

test.use({ viewport: { width: 390, height: 844 } });

// ── recording ──────────────────────────────────────────────────────────────

/** Installed in every page before its scripts run. */
function recorder() {
    if (window.top !== window) return;
    const G = { log: [], depth: 0 };
    window.__golden = G;
    try { G.log = JSON.parse(sessionStorage.getItem('__golden_log') || '[]'); } catch (e) { G.log = []; }
    const save = () => { try { sessionStorage.setItem('__golden_log', JSON.stringify(G.log)); } catch (e) { /* the log stays in memory */ } };
    const clone = (v) => { try { return JSON.parse(JSON.stringify(v === undefined ? null : v)); } catch (e) { return String(v); } };
    // Did this call come from js/briefing-v2.js repainting the briefing, i.e.
    // is the caller of showRoleActions() a frame of briefing-v2.js?
    const fromV2Repaint = () => {
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 60;
        const frames = String(new Error().stack).split('\n');
        Error.stackTraceLimit = limit;
        const at = frames.findIndex((f) => /\.showRoleActions \(/.test(f));
        return at >= 0 && at + 1 < frames.length && /briefing-v2\.js/.test(frames[at + 1]);
    };
    const wrapCall = (obj, name, label) => {
        const orig = obj[name];
        if (typeof orig !== 'function' || orig.__golden) return;
        const w = function (...args) {
            G.log.push({ kind: 'call', fn: label, depth: G.depth, args: clone(args), v2repaint: fromV2Repaint() });
            save();
            G.depth++;
            try { return orig.apply(this, args); } finally { G.depth--; }
        };
        w.__golden = true;
        obj[name] = w;
    };
    const wrapLog = (la) => {
        const orig = la.logEvent;
        if (typeof orig !== 'function' || orig.__golden) return;
        const w = function (type, data) {
            const list = () => (Array.isArray(this.events) ? this.events : []);
            const lastBefore = list()[list().length - 1];
            const v2repaint = fromV2Repaint();
            const r = orig.apply(this, arguments);
            const last = list()[list().length - 1];
            G.log.push({ kind: 'event', type, logged: !!last && last !== lastBefore && last.eventType === type, data: clone(data), v2repaint });
            save();
            return r;
        };
        w.__golden = true;
        la.logEvent = w;
    };
    const hook = (name, onSet) => {
        let val;
        Object.defineProperty(window, name, {
            configurable: true, enumerable: true,
            get() { return val; },
            set(v) { val = v; try { if (v) onSet(v); } catch (e) { /* recording must never break the page */ } },
        });
    };
    hook('LA', wrapLog);
    hook('CASES', (c) => { wrapCall(c, 'trackExclusiveInfoViewed', 'CASES.trackExclusiveInfoViewed'); wrapCall(c, 'trackInfoSharing', 'CASES.trackInfoSharing'); });
    hook('RashomonNarrative', (rn) => wrapCall(rn, 'markPerspectiveShared', 'RashomonNarrative.markPerspectiveShared'));
    document.addEventListener('perspective-shared', (e) => {
        G.log.push({ kind: 'dom', type: 'perspective-shared', detail: clone(e.detail), v2repaint: false });
        save();
    });
}

/** Let the page finish what a step started (timers, the fake backend's snapshots). */
async function settle(page) {
    await page.evaluate(() => new Promise((ok) => {
        let n = 0;
        const tick = () => (++n >= 4 ? ok() : setTimeout(tick, 60));
        requestAnimationFrame(() => setTimeout(tick, 0));
    }));
}

/** The log since the last step, and the page's state now; the log restarts. */
async function takeStep(page) {
    await settle(page);
    return page.evaluate(() => {
        const G = window.__golden || { log: [] };
        const log = G.log;
        G.log = [];
        try { sessionStorage.removeItem('__golden_log'); } catch (e) { /* no storage */ }
        const app = window.app;
        const idx = app && typeof app.currentLocationIndex === 'number' ? app.currentLocationIndex : null;
        const btn = idx === null ? null : document.getElementById('share-info-btn-' + idx);
        let teamShares = null;
        try {
            const store = JSON.parse(localStorage.getItem('__fakefs') || '{}').teamShares || {};
            const sid = app && app.currentScenario && app.currentScenario.id;
            // A story played outside its own week has its week in the record's name.
            const id = (app && app.teamId) + '__' + sid + '__loc' + idx;
            const doc = store[Object.keys(store).find((k) => k === id || k.startsWith(id + '_w'))];
            if (doc && doc.shares) {
                teamShares = Object.keys(doc.shares).sort().map((r) => r + ':' + doc.shares[r].method);
            }
        } catch (e) { teamShares = null; }
        const screen = document.querySelector('.screen.active');
        return {
            log,
            state: {
                screen: screen ? screen.id : null,
                location: idx,
                language: app ? app.currentLanguage : null,
                share: !btn ? 'absent' : (btn.disabled ? 'shared' : 'ready'),
                teamShares,
            },
            // Not part of the golden: whether the page runs js/briefing-v2.js.
            v2Loaded: [...document.scripts].some((s) => /(^|\/)briefing-v2\.js(\?|$)/.test(s.getAttribute('src') || '')),
        };
    });
}

// ── normalisation ──────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const TIME_KEYS = new Set(['timestamp', 'sharing_timestamp', 'assignedAt', 'at', 'updatedAt', 'enteredAt', 'exitedAt', 'startedAt']);
const COUNT_KEYS = new Set(['actualSec', 'deltaSec', 'totalElapsedSec', 'durationSeconds']);

function scenarioById(id) {
    for (const sector of Object.keys(DATA)) {
        const s = (DATA[sector].scenarios || []).find((x) => x.id === id);
        if (s) return s;
    }
    throw new Error('no scenario ' + id);
}

/** Authored text of a scenario -> the field it comes from. */
function proseMap(scenarioId) {
    const map = new Map();
    const put = (text, ref) => { if (typeof text === 'string' && text.trim() && !map.has(text)) map.set(text, `«${ref}»`); };
    const bi = (v, ref) => {
        if (v && typeof v === 'object') { put(v.en, ref + '.en'); put(v.el, ref + '.el'); } else put(v, ref);
    };
    const sc = scenarioById(scenarioId);
    (sc.locations || []).forEach((loc, li) => {
        const c = loc.content || {};
        bi(loc.name, `loc${li}.name`);
        bi(c.scenario, `loc${li}.station`);
        for (const r of ROLES) {
            const p = (c.narrativePerspectives || {})[r] || {};
            for (const f of ['timeframe', 'witness', 'scene', 'keyDetail']) bi(p[f], `loc${li}.${r}.${f}`);
            bi((c.roleExclusiveInfo || {})[r], `loc${li}.${r}.clue`);
        }
        (c.vocabulary || loc.vocabulary || []).forEach((v, i) => bi(v.term, `loc${li}.vocabulary[${i}].term`));
    });
    return map;
}

function normaliseValue(v, key, prose) {
    if (typeof v === 'string') {
        if (TIME_KEYS.has(key) || ISO.test(v)) return '<time>';
        return prose.has(v) ? prose.get(v) : v;
    }
    if (typeof v === 'number') {
        if (TIME_KEYS.has(key) || v > 1e9) return '<time>';
        if (COUNT_KEYS.has(key)) return '<n>';
        return v;
    }
    if (Array.isArray(v)) return v.map((x) => normaliseValue(x, key, prose));
    if (v && typeof v === 'object') {
        const out = {};
        for (const k of Object.keys(v).sort()) out[k] = normaliseValue(v[k], k, prose);
        return out;
    }
    return v;
}

function normaliseStep(step, prose) {
    const log = step.log.map((e) => {
        if (e.kind === 'event') {
            if (!STATION_EVENTS.has(e.type)) return { kind: 'event', type: e.type, logged: e.logged };
            const data = normaliseValue(e.data, '', prose);
            const allowed = ALLOWED_NEW_FIELDS[e.type];
            if (allowed && data && typeof data === 'object') {
                for (const [k, want] of Object.entries(allowed)) {
                    if (k in data && data[k] === want) delete data[k];
                }
            }
            return { kind: 'event', type: e.type, logged: e.logged, data };
        }
        if (e.kind === 'call') return { kind: 'call', fn: e.fn, depth: e.depth, args: normaliseValue(e.args, '', prose) };
        return { kind: e.kind, type: e.type, detail: normaliseValue(e.detail, '', prose) };
    });
    return { log, state: step.state };
}

/**
 * The step without the calls js/briefing-v2.js's repaint made (see the
 * header); those are returned apart, for the report.
 */
function splitV2(step) {
    return {
        kept: { log: step.log.filter((e) => !e.v2repaint), state: step.state },
        v2: step.log.filter((e) => e.v2repaint),
    };
}

// ── the rules of section 5.6, checked directly ─────────────────────────────

const events = (step, type) => step.log.filter((e) => e.kind === 'event' && e.type === type && e.logged);

function expectArrival(step, { roles, contentType, exclusive }) {
    expect(events(step, 'station_content_delivered'), 'one station_content_delivered per arrival').toHaveLength(1);
    expect(events(step, 'station_content_delivered')[0].data.contentType).toBe(contentType);
    const viewed = events(step, 'cases_exclusive_info_viewed').map((e) => e.data.role);
    expect(viewed, 'one cases_exclusive_info_viewed per held role, asymmetric card only').toEqual(exclusive ? roles : []);
    expect(events(step, 'location_visit'), 'one location_visit per arrival').toHaveLength(1);
}

function expectRepaint(step, to) {
    const logged = step.log.filter((e) => e.kind === 'event' && e.logged);
    expect(logged.map((e) => e.type), 'a language repaint logs language_changed and nothing else').toEqual(['language_changed']);
    expect(logged[0].data.to).toBe(to);
    expect(step.log.filter((e) => e.kind === 'call'), 'and calls no research function').toEqual([]);
}

// ── the golden files ───────────────────────────────────────────────────────

/**
 * The calls js/briefing-v2.js's repaint makes on main, per case and step, in
 * the order they come: left out of the golden logs, and pinned here, these
 * and no others (see the header; the same in 84 runs of the review). With no
 * briefing-v2.js on the page (the rebuilt page, PR-C) there are none.
 */
const V2_LEFT_OUT = {
    'asymmetric-single': {
        'back from the AR view': ['CASES.trackExclusiveInfoViewed', 'cases_exclusive_info_viewed', 'station_content_delivered'],
    },
    'symmetric-arm': { 'arrive at station 1': ['station_content_delivered'] },
    'week0-practice': { 'arrive at station 1': ['station_content_delivered'] },
};

/**
 * Record (GOLDEN_UPDATE=1) or compare a case's steps. The calls of v2's
 * repaint are left out of the logs, compared with V2_LEFT_OUT and listed in
 * the annotations.
 */
function compareGolden(name, steps, scenarioId) {
    const prose = proseMap(scenarioId);
    const leftOut = {};
    const actual = {
        case: name,
        scenario: scenarioId,
        steps: steps.map(([label, s]) => {
            const { kept, v2 } = splitV2(s);
            if (v2.length) leftOut[label] = v2.map((e) => (e.kind === 'event' ? e.type : e.fn));
            return { step: label, ...normaliseStep(kept, prose) };
        }),
    };
    if (Object.keys(leftOut).length) {
        test.info().annotations.push({
            type: 'briefing-v2 repaint (left out of the golden)',
            description: Object.entries(leftOut).flatMap(([label, calls]) => calls.map((c) => `${label}: ${c}`)).join('; '),
        });
    }
    const v2Loaded = steps.some(([, s]) => s.v2Loaded);
    expect(leftOut, `${name}: the calls left out as briefing-v2 repaints, these and no others`
        + (v2Loaded ? '' : ' (the page does not load js/briefing-v2.js, so none)')).toEqual(v2Loaded ? (V2_LEFT_OUT[name] || {}) : {});
    const file = resolve(GOLDEN_DIR, name + '.json');
    if (UPDATE) {
        mkdirSync(GOLDEN_DIR, { recursive: true });
        writeFileSync(file, JSON.stringify(actual, null, 2) + '\n');
        return;
    }
    expect(existsSync(file), `golden log ${file} is missing; see the header to generate it`).toBe(true);
    const golden = JSON.parse(readFileSync(file, 'utf8'));
    expect(actual.steps.map((s) => s.step), `the steps of ${name}`).toEqual(golden.steps.map((s) => s.step));
    for (let i = 0; i < golden.steps.length; i++) {
        expect(actual.steps[i], `step ${i + 1} (${golden.steps[i].step}) of ${name}`).toEqual(golden.steps[i]);
    }
}

// ── driving the page ───────────────────────────────────────────────────────

const STUDENT_ID = 'S901';

/**
 * A student device: consent given (with the participant id the consent step
 * mints), the tour seen, English, week 1, the team record the shell keeps
 * (localStorage 'marsvet-team') and the team's own document in the fake
 * backend (the app leaves a team whose document is missing), the class's arm.
 * The Firebase SDK is the in-page fake, the AR view a stub page.
 */
async function openDevice(context, page, { condition = 'AR_ASYMMETRIC', teamSize = 4, role = 'navigator', guest = false, specialization = 'hvac-refrigeration' } = {}) {
    await context.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_FIREBASE }));
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await context.route('**/scene-viewer.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>AR view (stub)</title><p>AR view</p>' }));
    await context.addInitScript(recorder);
    await context.addInitScript((o) => {
        // A guest has no account: "Continue as Guest" on the login page
        // signs out, and only such a guest practises solo (app.js
        // _isGuestSolo). The fake otherwise starts signed in.
        if (o.guest) window.__FAKE_FIREBASE_USER = null;
        if (sessionStorage.getItem('__golden_seeded')) return;
        sessionStorage.setItem('__golden_seeded', '1');
        localStorage.setItem('marsvet_language', 'en');
        localStorage.setItem('mars-vet:tour-seen-v1', '1');
        localStorage.setItem('marsvet-current-week', '1');
        if (o.guest) {
            localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: false, declined: true, timestamp: new Date().toISOString(), version: '1.0' }));
            localStorage.setItem('marsvet_guest_mode', 'true');
            return;
        }
        localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true, timestamp: new Date().toISOString(), version: '1.0' }));
        localStorage.setItem('marsvet-participant-id', o.studentId);
        localStorage.setItem('marsvet-student-id', o.studentId);
        if (o.condition) {
            localStorage.setItem('marsvet-condition', JSON.stringify({ condition: o.condition, setAt: new Date().toISOString(), setBy: 'teacher' }));
        }
        const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        store.teams = { T001: { name: 'E2E Team', maxSize: o.teamSize, ...(o.condition ? { condition: o.condition } : {}) } };
        localStorage.setItem('__fakefs', JSON.stringify(store));
        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: 'E2E Team', teamCode: 'E2E-0001', teamId: 'T001', teamVerified: true, isCaptain: false,
            teamMembers: [], teamMaxSize: o.teamSize, role: o.role, roleWeek: 1, specialization: o.specialization,
        }));
    }, { condition, teamSize, role, guest, specialization, studentId: STUDENT_ID });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.app && window.SCENARIOS_DATA && window.LA && window.CASES && window.RashomonNarrative
        && window.SCENARIOS_DATA['hvac-refrigeration'] && window.SCENARIOS_DATA.tourism));
}

/** Into a scenario at its first station, as the scenario picker does. */
async function startScenario(page, scenarioId, { role = 'navigator', guest = false, specialization = 'hvac-refrigeration' } = {}) {
    // js/briefing-v2.js puts its card in place on a 100 ms timer once window.app
    // exists. A student never starts a scenario that soon, but the test can, and
    // on GitHub's faster runners it did. The station was drawn
    // with the old card, v2 repainted it, and the arrival's calls came out as a
    // v2 repaint (language-repaint and guest-solo on every run, asymmetric-single
    // and merged-roles-team-of-3 now and then). Start once v2 is in place, as it
    // always is by the time a student taps. A page without v2 starts at once.
    await page.waitForFunction(() => {
        const v2 = [...document.scripts].some((s) => /(^|\/)briefing-v2\.js(\?|$)/.test(s.getAttribute('src') || ''));
        return !v2 || !!(window.app && window.app.__bv2InstancePatched);
    });
    await page.evaluate(({ id, role, guest, specialization }) => {
        const app = window.app;
        app.currentRole = role;
        app.currentSpecialization = specialization;
        if (guest) {
            app.teamId = null; app.teamVerified = false; app.teamCode = null; app.teamName = '';
        } else {
            app.teamId = 'T001'; app.teamVerified = true; app.teamName = 'E2E Team'; app.teamCode = 'E2E-0001';
        }
        let scenario = null;
        for (const k of Object.keys(window.SCENARIOS_DATA)) {
            scenario = scenario || (window.SCENARIOS_DATA[k].scenarios || []).find((s) => s.id === id);
        }
        window.__golden.log = [];
        app.startScenario(scenario);
    }, { id: scenarioId, role, guest, specialization });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
}

/** Click a control the page keeps by id or class, as a tap does. */
async function tap(page, selector) {
    const found = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        el.click();
        return true;
    }, selector);
    expect(found, `${selector} is on the page`).toBe(true);
}

/** Time at the station: location_duration is logged for stays over 2 s. */
const stay = (page) => page.waitForTimeout(2600);

// ── the cases ──────────────────────────────────────────────────────────────

test('one role in a team of four: arrival, a word, the share, the AR view and the way back', async ({ page, context }) => {
    test.setTimeout(90_000);
    const SC = 'hvac-refrigeration-05';
    await openDevice(context, page, { condition: 'AR_ASYMMETRIC', teamSize: 4, role: 'navigator' });
    const steps = [];
    await startScenario(page, SC, { role: 'navigator' });
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: ['navigator'], contentType: 'role-specific', exclusive: true });
    expect(steps[0][1].state.share).toBe('ready');

    await tap(page, '#ar-screen .vocab-item[data-vocab-idx="0"]');
    steps.push(['tap the first word', await takeStep(page)]);
    expect(events(steps[1][1], 'vocabulary_interaction')).toHaveLength(1);

    await tap(page, '#share-info-btn-0');
    steps.push(['mark shared', await takeStep(page)]);
    expect(events(steps[2][1], 'cases_info_sharing')).toHaveLength(1);
    expect(events(steps[2][1], 'rashomon_sharing')).toHaveLength(1);
    expect(steps[2][1].state.share).toBe('shared');
    expect(steps[2][1].state.teamShares).toEqual(['navigator:described_it']);

    await stay(page);
    // The scene doorway: the page's one AR View button. It
    // calls openARCameraView() as the old bar's AR View did.
    await tap(page, '#scene-doorway .bv3-door');
    await page.waitForURL(/\/scene-viewer\.html/);
    steps.push(['open the AR view', await takeStep(page)]);
    expect(events(steps[3][1], 'ar_view_opened')).toHaveLength(1);

    // The AR view's way back (scene-viewer.html returns to index.html?…&resume=ar).
    await page.goto(`/index.html?scenario=${SC}&location=0&resume=ar`, { waitUntil: 'load' });
    await expect(page.locator('#ar-screen')).toHaveClass(/active/);
    await expect(page.locator('#share-info-btn-0'), 'the share is still shown as done').toBeDisabled();
    steps.push(['back from the AR view', await takeStep(page)]);
    expectArrival(splitV2(steps[4][1]).kept, { roles: ['navigator'], contentType: 'role-specific', exclusive: true });

    compareGolden('asymmetric-single', steps, SC);
});

test('the EN/EL toggle repaints the station without a lifecycle or view event', async ({ page, context }) => {
    const SC = 'hvac-refrigeration-05';
    await openDevice(context, page, { condition: 'AR_ASYMMETRIC', teamSize: 4, role: 'critic' });
    const steps = [];
    await startScenario(page, SC, { role: 'critic' });
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: ['critic'], contentType: 'role-specific', exclusive: true });

    await page.evaluate(() => window.app.setLanguage('el'));
    steps.push(['switch to Greek', await takeStep(page)]);
    expectRepaint(steps[1][1], 'el');

    await tap(page, '#share-info-btn-0');
    steps.push(['mark shared in Greek', await takeStep(page)]);
    expect(steps[2][1].state.share).toBe('shared');

    await page.evaluate(() => window.app.setLanguage('en'));
    steps.push(['switch back to English', await takeStep(page)]);
    expectRepaint(steps[3][1], 'en');
    expect(steps[3][1].state.share, 'the repaint keeps the share').toBe('shared');

    compareGolden('language-repaint', steps, SC);
});

test('a revisit: the next station and back, the share restored', async ({ page, context }) => {
    test.setTimeout(60_000);
    const SC = 'tourism-01';
    await openDevice(context, page, { condition: 'AR_ASYMMETRIC', teamSize: 4, role: 'recorder', specialization: 'tourism' });
    const steps = [];
    await startScenario(page, SC, { role: 'recorder', specialization: 'tourism' });
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: ['recorder'], contentType: 'role-specific', exclusive: true });

    await tap(page, '#share-info-btn-0');
    steps.push(['mark shared', await takeStep(page)]);

    // Next and Previous call navigateLocation; Next waits for the report, which
    // is not what the test is about, so the step is taken through the function.
    await stay(page);
    await page.evaluate(() => window.app.navigateLocation(1));
    steps.push(['go to station 2', await takeStep(page)]);
    expectArrival(splitV2(steps[2][1]).kept, { roles: ['recorder'], contentType: 'role-specific', exclusive: true });
    expect(events(steps[2][1], 'location_duration'), 'the stay at station 1 is closed').toHaveLength(1);
    expect(steps[2][1].state.share).toBe('ready');

    await stay(page);
    await page.evaluate(() => window.app.navigateLocation(-1));
    await expect(page.locator('#share-info-btn-0'), 'the earlier share is restored').toBeDisabled();
    steps.push(['back to station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[3][1]).kept, { roles: ['recorder'], contentType: 'role-specific', exclusive: true });
    expect(steps[3][1].log.filter((e) => e.kind === 'event' && /sharing/.test(e.type)), 'and not logged again').toEqual([]);

    compareGolden('revisit', steps, SC);
});

test('a team of three: one student holds two roles and shares both', async ({ page, context }) => {
    const SC = 'hvac-refrigeration-05';
    await openDevice(context, page, { condition: 'AR_ASYMMETRIC', teamSize: 3, role: 'navigator' });
    const steps = [];
    await startScenario(page, SC, { role: 'navigator' });
    const held = await page.evaluate(() => window.app._getEffectiveRoles());
    expect(held.length, 'the navigator of a trio holds two roles').toBe(2);
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: held, contentType: 'role-specific', exclusive: true });

    await tap(page, '#share-info-btn-0');
    steps.push(['mark shared', await takeStep(page)]);
    expect(events(steps[1][1], 'cases_info_sharing').map((e) => e.data.role)).toEqual(held);
    expect(events(steps[1][1], 'rashomon_sharing').map((e) => e.data.role_shared)).toEqual(held);
    expect(steps[1][1].state.teamShares).toEqual(held.slice().sort().map((r) => r + ':described_it'));

    compareGolden('merged-roles-team-of-3', steps, SC);
});

test('the symmetric arm: the shared brief, no exclusive view, no share control', async ({ page, context }) => {
    const SC = 'tourism-03';
    await openDevice(context, page, { condition: 'AR_SYMMETRIC', teamSize: 4, role: 'narrator', specialization: 'tourism' });
    const steps = [];
    await startScenario(page, SC, { role: 'narrator', specialization: 'tourism' });
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: ['narrator'], contentType: 'shared', exclusive: false });
    expect(events(steps[0][1], 'station_content_delivered')[0].data.condition).toBe('AR_SYMMETRIC');
    expect(steps[0][1].state.share).toBe('absent');

    await tap(page, '#ar-screen .vocab-item[data-vocab-idx="1"]');
    steps.push(['tap the second word', await takeStep(page)]);

    compareGolden('symmetric-arm', steps, SC);
});

test('Week 0 in an asymmetric class: the training mission is a shared brief', async ({ page, context }) => {
    const SC = 'week0-ministry-01';
    await openDevice(context, page, { condition: 'AR_ASYMMETRIC', teamSize: 4, role: 'critic' });
    const steps = [];
    await startScenario(page, SC, { role: 'critic' });
    steps.push(['arrive at station 1', await takeStep(page)]);
    expectArrival(splitV2(steps[0][1]).kept, { roles: ['critic'], contentType: 'shared', exclusive: false });
    expect(events(steps[0][1], 'station_content_delivered')[0].data.condition).toBe('AR_ASYMMETRIC');

    compareGolden('week0-practice', steps, SC);
});

test('a guest alone: the card without a share control, and nothing logged', async ({ page, context }) => {
    const SC = 'hvac-refrigeration-01';
    await openDevice(context, page, { guest: true, condition: null, role: 'narrator' });
    const steps = [];
    await startScenario(page, SC, { role: 'narrator', guest: true });
    expect(await page.evaluate(() => window.app._isGuestSolo())).toBe(true);
    steps.push(['arrive at station 1', await takeStep(page)]);
    expect(steps[0][1].log.filter((e) => e.kind === 'event' && e.logged), 'no research event is kept for a guest').toEqual([]);
    expect(steps[0][1].state.share).toBe('absent');

    await tap(page, '#ar-screen .vocab-item[data-vocab-idx="0"]');
    steps.push(['tap the first word', await takeStep(page)]);
    expect(steps[1][1].log.filter((e) => e.kind === 'event' && e.logged)).toEqual([]);

    compareGolden('guest-solo', steps, SC);
});
