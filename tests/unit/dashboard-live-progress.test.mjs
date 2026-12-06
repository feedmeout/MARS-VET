/**
 * Every group card on the orchestration dashboard read "Station 1/2",
 * 50% and Collab Score 0, for the whole lesson, for every team.
 *
 *     group.currentLocation = sessionData.currentLocationIndex || 0;
 *     group.progress = sessionData.progressPercentage ||
 *         Math.round(((group.currentLocation + 1) / this.STATIONS_PER_SESSION) * 100);
 *     if (sessionData.collaborationMetrics) { ... }
 *
 * NOTHING wrote those three keys onto a session doc. la-module's sessionData
 * does not carry them and nothing mutates them on afterwards. So
 * currentLocationIndex was always undefined -> 0 -> "Station 1/2";
 * progressPercentage was always undefined -> round((0+1)/2*100) = 50% forever;
 * collaborationMetrics was absent -> 0 forever. updateKPIs then averaged those
 * constants into "Avg Progress 50%" and "Avg Collaboration 0" for the class.
 *
 * The dashboard's core purpose — see where each group is and how far along —
 * did not work. And loadDemoData hardcodes all three fields, so it looked
 * correct in every demo: the "told it's fixed, then broken in testing" trap.
 *
 * Two halves to the fix:
 *   1. la-module._persistSessionDoc stamps the live values on each heartbeat.
 *   2. the dashboard renders "—" where a client has not reported, instead of
 *      inventing station 1 / 50% / 0.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LA_SRC = read('ar-app/analytics/la-module.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');

// Code only — the fix quotes the broken lines in its own comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ── The writer half ─────────────────────────────────────────────────────────

/** la-module in a realm, with the page globals the stamp reads. */
function laRealm({ app = undefined, framework = undefined, config = undefined } = {}) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        setInterval: () => 0, clearInterval: () => {},
        setTimeout: () => 0, clearTimeout: () => {},
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: { addEventListener() {}, dispatchEvent() {} },
        navigator: { userAgent: 'test', onLine: true },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.window.dispatchEvent = () => true;
    vm.createContext(ctx);
    vm.runInContext(LA_SRC, ctx);
    if (app !== undefined) ctx.window.app = app;
    if (framework !== undefined) ctx.window.MARSVET = framework;
    if (config !== undefined) ctx.window.ResearchConfig = config;
    return ctx;
}

const fakeFramework = (score, sharing = []) => ({
    calculateInterdependenceScore: () => score,
    infoSharing: { infoSharingEvents: sharing },
});

test('la-module never wrote these keys — the premise', () => {
    // If sessionData ever starts carrying them at start(), the heartbeat
    // stamp is redundant and the row is worth re-reading.
    const at = LA_SRC.indexOf('this.sessionData = {');
    assert.notEqual(at, -1);
    const body = LA_SRC.slice(at, LA_SRC.indexOf('this.isActive = true;', at));
    for (const key of ['currentLocationIndex', 'progressPercentage', 'collaborationMetrics']) {
        assert.ok(!new RegExp(`\\b${key}\\s*:`).test(body),
            `sessionData must still not carry ${key} at start`);
    }
});

test('the heartbeat now stamps position, progress and collaboration', () => {
    const ctx = laRealm({
        app: { currentLocationIndex: 1, currentScenario: { locations: [{}, {}] } },
        framework: fakeFramework(72, [{}, {}, {}]),
    });
    const out = ctx.window.LA._liveProgressFields();
    assert.equal(out.currentLocationIndex, 1);
    assert.equal(out.progressPercentage, 100, 'station 2 of 2');
    assert.equal(out.collaborationMetrics.interdependenceScore, 72);
    assert.equal(out.collaborationMetrics.infoSharingEvents, 3);
});

test('progress uses the scenario\'s OWN location count', () => {
    // The finding is a hardcoded 3 locations when all 14 scenarios ship 2. Taking the
    // number from the scenario cannot drift from what the student is running.
    const ctx = laRealm({
        app: { currentLocationIndex: 1, currentScenario: { locations: [{}, {}, {}, {}] } },
    });
    assert.equal(ctx.window.LA._liveProgressFields().progressPercentage, 50, '2 of 4');
});

test('with no scenario it falls back to the shared constant, not a literal', () => {
    const ctx = laRealm({
        app: { currentLocationIndex: 0 },
        config: { STATIONS_PER_SESSION: 2 },
    });
    assert.equal(ctx.window.LA._liveProgressFields().progressPercentage, 50);
});

test('an unresolvable field is left ABSENT, not written as 0', () => {
    // A 0 would be the same fabricated number in a new place — and the
    // dashboard could not tell it from a real reading.
    const ctx = laRealm({});                    // no app, no framework
    const out = ctx.window.LA._liveProgressFields();
    assert.ok(!('currentLocationIndex' in out));
    assert.ok(!('progressPercentage' in out));
    assert.ok(!('collaborationMetrics' in out));
});

test('a throwing page global cannot stop the heartbeat', () => {
    // _persistSessionDoc is the only thing keeping the session doc fresh; an
    // exception here would silently freeze it for the rest of the lesson.
    const ctx = laRealm({
        app: { get currentLocationIndex() { throw new Error('boom'); } },
        framework: { calculateInterdependenceScore() { throw new Error('boom'); } },
    });
    const out = ctx.window.LA._liveProgressFields();
    assert.deepEqual(Object.keys(out).sort().join(','), '');
});

test('station 0 is stamped — it is a real position, not a falsy one', () => {
    // The exact class of bug being fixed: `|| 0` and truthiness checks are
    // what made index 0 indistinguishable from "no data".
    const ctx = laRealm({
        app: { currentLocationIndex: 0, currentScenario: { locations: [{}, {}] } },
    });
    const out = ctx.window.LA._liveProgressFields();
    assert.equal(out.currentLocationIndex, 0);
    assert.equal(out.progressPercentage, 50);
});

test('the stamp is actually wired into the heartbeat', () => {
    // Computing the fields is useless if _persistSessionDoc does not merge
    // them onto the doc it saves.
    const body = code(LA_SRC);
    const at = body.indexOf('_persistSessionDoc() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 500);
    assert.match(fn, /Object\.assign\(this\.sessionData, this\._liveProgressFields\(\)\);/);
    assert.match(fn, /saveSession\(this\.sessionData\)/);
    // The heartbeat now writes only when the doc would change or the
    // keepalive is due (tests/unit/session-writes-and-replay-settle.test.mjs), but it
    // must still run, and still write through _persistSessionDoc.
    assert.match(body, /setInterval\(\(\) => this\._sessionHeartbeatTick\(\), LA_SESSION_HEARTBEAT_MS\)/,
        'and the heartbeat must still run');
    const tick = body.slice(body.indexOf('_sessionHeartbeatTick() {'));
    assert.match(tick.slice(0, 600), /this\._persistSessionDoc\(\);/,
        'and it must still write the doc through _persistSessionDoc');
});

// ── The reader half ─────────────────────────────────────────────────────────

/**
 * Dashboard.updateGroup's position/progress/collaboration block, lifted from
 * source so the test cannot drift from what ships.
 */
function derive(sessionData) {
    const start = DASH.indexOf('const reportedLocation = sessionData.currentLocationIndex;');
    assert.notEqual(start, -1, 'the derivation must still exist');
    const end = DASH.indexOf('// Check for alerts', start);
    assert.notEqual(end, -1);
    const body = DASH.slice(start, end);
    assert.ok(body.length > 400, 'the extracted block must not be truncated');
    const group = { lastLocationChangeAt: null };
    // eslint-disable-next-line no-new-func
    new Function('sessionData', 'group', 'prevLocation', 'self', 'Date', 'Math', 'isFinite',
        body.replace(/this\./g, 'self.'))(
        sessionData, group, 0, { STATIONS_PER_SESSION: 2 }, Date, Math, isFinite);
    return group;
}

test('a session doc with no reported position no longer reads 50%', () => {
    // The finding. The fixture is exactly what every real session doc looked like.
    const g = derive({ startTime: '2026-03-01T09:00:00.000Z' });
    assert.equal(g.hasProgress, false);
    assert.equal(g.progress, null);
    assert.equal(g.collaborationScore, undefined, 'nothing reported, nothing set');
});

test('the OLD derivation really did produce 50% — demonstrated', () => {
    const sessionData = {};
    const currentLocation = sessionData.currentLocationIndex || 0;
    const progress = sessionData.progressPercentage ||
        Math.round(((currentLocation + 1) / 2) * 100);
    assert.equal(currentLocation, 0, 'undefined became station 1');
    assert.equal(progress, 50, 'and 50% for the whole lesson');
});

test('a reported position is used', () => {
    const g = derive({ currentLocationIndex: 1, progressPercentage: 100,
                       collaborationMetrics: { interdependenceScore: 72 } });
    assert.equal(g.hasProgress, true);
    assert.equal(g.currentLocation, 1);
    assert.equal(g.progress, 100);
    assert.equal(g.collaborationScore, 72);
});

test('station 0 reported is progress, not absence', () => {
    const g = derive({ currentLocationIndex: 0 });
    assert.equal(g.hasProgress, true);
    assert.equal(g.progress, 50, 'derived from the reported station');
});

test('a genuine 0% is kept, not replaced by the derived value', () => {
    // `??` not `||`. A team that has finished nothing is a real reading.
    const g = derive({ currentLocationIndex: 0, progressPercentage: 0 });
    assert.equal(g.progress, 0);
});

test('a reported progress that is not a finite number is never rendered', () => {
    // Any signed-in session, an anonymous one included, may create a sessions
    // doc, and the card writes group.progress into innerHTML and a style
    // attribute: a string there ran as script in the teacher's (or, through
    // the unscoped listeners, any admin's) dashboard.
    const g = derive({ currentLocationIndex: 0, progressPercentage: '<img src=x onerror=alert(1)>' });
    assert.equal(g.progress, 50, 'derived from the reported station instead');
    assert.equal(derive({ currentLocationIndex: 1, progressPercentage: '75' }).progress, 100,
        'a numeric string is not a number either');
    assert.equal(derive({ currentLocationIndex: 1, progressPercentage: 1e9 }).progress, 100, 'clamped');
    assert.equal(derive({ currentLocationIndex: 1, progressPercentage: -5 }).progress, 0, 'clamped');
    assert.equal(derive({ currentLocationIndex: 1, progressPercentage: 42.6 }).progress, 43, 'rounded');
});

test('a collaboration score of 0 is kept as a reading', () => {
    const g = derive({ currentLocationIndex: 0,
                       collaborationMetrics: { interdependenceScore: 0 } });
    assert.equal(g.collaborationScore, 0);
});

test('the card renders a dash instead of a fabricated station and score', () => {
    const body = code(DASH);
    // Through the page's language layer (dashT, aliased T): same English.
    assert.match(body, /group\.hasProgress\s*\?\s*(?:T\('dash\.card\.station',\s*)?`Station \$\{group\.currentLocation \+ 1\}/,
        'the station line must be conditional');
    assert.match(body, /'Station —'/, 'and say so when nothing was reported');
    assert.match(body, /\$\{group\.hasProgress \? `\$\{group\.progress\}%` : '—'\}/);
    // The Collab Score tile shows a measured score or nothing at all, never a
    // made-up one (2 Dec 2026: "COLLAB SCORE —" on every card told the
    // user-test teachers nothing, so the dash went and the tile waits for a
    // reading).
    assert.match(body, /\(typeof group\.collaborationScore === 'number' && isFinite\(group\.collaborationScore\)\) \? `[\s\S]{0,200}\$\{group\.collaborationScore\}[\s\S]{0,120}Collab Score/);
});

test('the KPI row averages only groups that reported', () => {
    // Averaging null-as-0 would drag the class KPI toward zero and read as
    // "the class is behind"; the old fallbacks pinned it at exactly 50%/0.
    const body = code(DASH);
    const at = body.indexOf('updateKPIs() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('_attentionCount()', at));
    assert.match(fn, /\.filter\(v => typeof v === 'number' && isFinite\(v\)\)/);
    assert.match(fn, /progresses\.length > 0 \? `\$\{mean\(progresses\)\}%` : '—'/);
    assert.match(fn, /collabs\.length > 0 \? String\(mean\(collabs\)\) : '—'/);
});

test('a new group starts as unreported, not as 0%', () => {
    const body = code(DASH);
    const at = body.indexOf('id: groupId,');
    const init = body.slice(at, at + 400);
    assert.match(init, /hasProgress: false,/);
    assert.match(init, /progress: null,/);
    assert.match(init, /collaborationScore: null,/);
});

test('the hardcoded fallbacks are gone from the reader', () => {
    // Scanned over code only — the fix quotes the old lines to explain them.
    const body = code(DASH);
    assert.ok(!/sessionData\.currentLocationIndex \|\| 0/.test(body));
    assert.ok(!/sessionData\.progressPercentage \|\| Math\.round/.test(body));
    assert.ok(!/group\.collaborationScore \|\| 0/.test(body));
});

test('demo mode still supplies the fields — that is why it looked fine', () => {
    // Pinned deliberately. The demo is not the bug; the demo MASKING the bug
    // was. Now both paths produce the same shape, so a demo that works is
    // evidence about the real path rather than a substitute for it.
    const at = DASH.indexOf('loadDemoData() {');
    assert.notEqual(at, -1);
    const body = DASH.slice(at, at + 1800);
    assert.match(body, /currentLocationIndex: 0,/);
    assert.match(body, /progressPercentage: 50,/);
    assert.match(body, /collaborationMetrics: \{ interdependenceScore: 72 \}/);
});

test('this also supplies the writer the session-log fix was waiting for', () => {
    // The fix populated four of five blank session_log columns from the events and
    // left collaboration_score to the row's stamp. The key names must match
    // what data-export reads, or the column stays blank.
    const DE = read('ar-app/analytics/data-export.js');
    assert.match(DE, /session\.collaborationMetrics\?\.interdependenceScore \?\? ''/,
        'the export reads this exact path');
    const ctx = laRealm({ framework: fakeFramework(64, [{}]) });
    const out = ctx.window.LA._liveProgressFields();
    assert.equal(out.collaborationMetrics.interdependenceScore, 64);
    assert.equal(out.collaborationMetrics.infoSharingEvents, 1,
        'and infoSharingEvents, the other column that read this object');
});
