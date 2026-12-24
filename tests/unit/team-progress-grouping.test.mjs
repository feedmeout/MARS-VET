/**
 * Team Progress lists one row per team, and its header counts the rows.
 *
 * A team that plays three scenarios renders as one row (not one per `teamName::scenarioId` pair), a leftover fixture such as `e2e-team`
 * is not listed, and the "N Active Team / N teams online" header comes from the same set as the table. The KPI counts distinct LIVE
 * teams, so the table lists the same live teams, and neither side includes fixtures. A capped list says so.
 *
 * The functions are extracted from the dashboard's inline <script> and run against fixtures: the file is a 3k-line HTML page, so it
 * cannot be loaded whole in a VM the way dashboard.js can.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app', 'analytics', 'teacher-dashboard.html'), 'utf8');

// Pull a top-level `function name(...) {...}` out of the page by brace-matching,
// skipping strings, template literals and comments.
function extractFunction(src, name) {
    const start = src.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `function ${name} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `function ${name} braces did not balance`);
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 40, `extracted ${name} is suspiciously short`);
    return body;
}

const ACTIVE_WINDOW_MS = 10 * 60 * 1000;

function loadGrouping({ demoMode = false } = {}) {
    const ctx = { console: { log() {}, warn() {} }, Date, Math, JSON, Array, Object,
                  String, Number, Set, Map, ACTIVE_WINDOW_MS,
                  // isFixtureTeam consults LA demo mode: demo_ sessions
                  // are fixtures only in a REAL class view — in demo mode
                  // they ARE the data. Stubbed here; the real function reads
                  // localStorage, which the vm context does not model.
                  isLADemoModeEnabled: () => demoMode };
    vm.createContext(ctx);
    // sessionLastActivityMs/isSessionLive are needed by the liveness split.
    for (const fn of ['sessionLastActivityMs', 'sessionLeft', 'isSessionLive', 'isFixtureTeam',
                      'realSessions', 'dashboardTeamKey', 'teamCodeWhereNeeded', 'groupByTeam']) {
        vm.runInContext(extractFunction(SRC, fn), ctx);
    }
    return ctx;
}

const now = 1753440000000;
const ago = (min) => new Date(now - min * 60000).toISOString();

const sess = (over = {}) => ({
    session: {
        teamName: 'Test Team', scenarioId: 'hvac-1', sessionId: 's1',
        startTime: ago(30), lastActivityAt: ago(1), ...over,
    },
    events: [],
});

test('three sessions from one team collapse to ONE row', () => {
    // "Test Team" appearing three times.
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ sessionId: 's1', startTime: ago(30) }),
        sess({ sessionId: 's2', startTime: ago(20) }),
        sess({ sessionId: 's3', startTime: ago(10) }),
    ]);
    assert.equal(rows.length, 1, 'one team is one row');
    assert.equal(rows[0].sessionCount, 3, 'and it remembers how many sessions it merged');
});

test('several SCENARIOS by one team are still one row', () => {
    // The previous grouping keyed team+scenario, so three scenarios still produced three
    // rows under a header reading "1 Active Team".
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ scenarioId: 'hvac-1' }),
        sess({ scenarioId: 'tourism-3' }),
        sess({ scenarioId: 'hvac-2' }),
    ]);
    assert.equal(rows.length, 1, 'still one team, still one row');
    assert.equal(rows[0].scenarios.size, 3, 'its scenarios are summarised, not split');
});

test('two real teams are two rows', () => {
    // The under-count risk of grouping: collapsing distinct teams together.
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ teamName: 'Rovers' }),
        sess({ teamName: 'Falcons' }),
        sess({ teamName: 'Rovers', sessionId: 's9' }),
    ]);
    assert.equal(rows.length, 2);
    // Joined rather than deepEqual: the rows are built inside the VM, so
    // their Array has a different realm's prototype and strict deepEqual
    // rejects structurally identical values.
    assert.equal(rows.map(r => r.session.teamName).sort().join(','), 'Falcons,Rovers');
});

test('leftover e2e / test / mock fixtures are excluded', () => {
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ teamName: 'Rovers' }),
        sess({ teamName: 'e2e-team' }),
        sess({ teamName: 'Mocks', teamId: 'team_3' }),        // mock id signature
        sess({ teamName: 'smoke-team' }),
        sess({ sessionId: 'demo_abc', teamName: 'Demo Team' }),
    ]);
    assert.equal(rows.map(r => r.session.teamName).join(','), 'Rovers',
        'only the real team survives');
});

test('in LA demo mode the demo_ sessions ARE the teams', () => {
    // The demo seeds 16 demo_ sessions and then rendered Active Teams = 0
    // over a headers-only table, because the fixture filter classified the
    // demo's own data out. Demo mode keeps demo_ rows; the e2e/mock
    // signatures stay excluded even there.
    const ctx = loadGrouping({ demoMode: true });
    const rows = ctx.groupByTeam([
        sess({ sessionId: 'demo_abc', teamName: 'Demo Alpha' }),
        sess({ sessionId: 'demo_def', teamName: 'Demo Beta' }),
        sess({ teamName: 'e2e-team' }),
    ]);
    assert.equal(rows.map(r => r.session.teamName).sort().join(','),
        'Demo Alpha,Demo Beta');
});

test('a real team is never mistaken for a fixture', () => {
    // The deletion-risk equivalent for a filter: hiding real data.
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        // "Test Team" is a REAL team name here, and
        // team-manager mints it as an ordinary name — excluding it by name
        // would hide a live class.
        sess({ teamName: 'Test Team' }),
        sess({ teamName: 'Protest Team' }),                  // "test" as a substring
        sess({ teamName: 'Team Atlas', teamId: 'team_12' }), // 2 digits, not a mock
    ]);
    assert.equal(rows.length, 3, 'none of these are fixtures');
});

test('the header count and the rows come from the SAME set', () => {
    // The reported contradiction: "1 teams online" above 3 rows. Both numbers
    // are now derived from groupByTeam, so live <= rows always holds and the
    // rows themselves are fixture-free.
    const ctx = loadGrouping();
    const data = [
        sess({ teamName: 'Rovers', lastActivityAt: ago(1) }),      // live
        sess({ teamName: 'Falcons', lastActivityAt: ago(120) }),   // idle
        sess({ teamName: 'e2e-team', lastActivityAt: ago(1) }),    // fixture
    ];
    const rows = ctx.groupByTeam(data);
    const live = rows.filter(r => ctx.isSessionLive(r, now));

    assert.equal(rows.length, 2, 'the fixture is out of the table');
    assert.equal(live.length, 1, 'and out of the online count');
    assert.ok(live.length <= rows.length,
        'the header can never claim more online teams than rows shown');
});

// A session the student left: a clean end, then only the end's own event.
const leftSession = (over = {}) => {
    const d = sess({ endTime: ago(0.1), lastActivityAt: ago(0.2), ...over });
    d.events = [{ eventType: 'session_end', timestamp: ago(0.09) }];
    return d;
};

test('a team whose students have all left is not online; one still in keeps it online', () => {
    // The demo's teacher side read "Active Teams 5" next to four running
    // teams: the visitor's own student session had ended seconds before,
    // and its clean end counted as activity for ten more minutes, under a
    // live feed whose newest row said "Session ended".
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ teamName: 'Rovers', sessionId: 'r1' }),
        leftSession({ teamName: 'Gone', sessionId: 'g1' }),
        // The newest member left; an older member is still in.
        leftSession({ teamName: 'Mixed', sessionId: 'm1', startTime: ago(5) }),
        sess({ teamName: 'Mixed', sessionId: 'm2', startTime: ago(20) }),
    ]);
    const live = rows.filter(r => ctx.isSessionLive(r, now)).map(r => r.session.teamName).sort().join(',');
    assert.equal(live, 'Mixed,Rovers', 'the team that left is not counted online');
    assert.equal(ctx.isSessionLive(leftSession(), now), false, 'nor is a single session that was left');
});

test('a page change ends the session and the next page resumes it: still online', () => {
    // la-module.js ends the page's session on every page change, and the
    // next page clears endTime when it resumes. An event after the end
    // means the student is back.
    const ctx = loadGrouping();
    const d = sess({ endTime: ago(1) });
    d.events = [{ eventType: 'session_end', timestamp: ago(1) }, { eventType: 'location_visit', timestamp: ago(0.5) }];
    assert.equal(ctx.isSessionLive(d, now), true);
    assert.equal(ctx.groupByTeam([d]).filter(r => ctx.isSessionLive(r, now)).length, 1);
});

test('the live feed dates an event from an earlier day', () => {
    // The open demo's sample class has events from the day before: the feed
    // showed them by the clock alone ("Session ended · Team Demo · 12:32"
    // at 12:22), which read as a time still to come.
    const feed = { innerHTML: '' };
    const ctx = { console, Date, Math, JSON, Array, Object, String, Number, Set, Map, window: {},
        TD_LANG: 'en', document: { getElementById: () => feed }, tdT: (k) => k, escapeHtml: (s) => String(s),
        ACTIVITY_FEED_ALLOWED_EVENTS: new Set(['session_end', 'location_visit']) };
    vm.createContext(ctx);
    for (const fn of ['tdLocale', 'tdTime', 'tdDateTime', 'sessionLeft', 'updateActivityFeed']) {
        vm.runInContext(extractFunction(SRC, fn), ctx);
    }
    // Both times are fixed to the local calendar, not to "now minus some
    // hours": 23 hours before a time after 23:00 is still the same day, so
    // the test failed for an hour each night whatever the code did.
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const today = Math.max(Date.now() - 60000, startOfToday.getTime());
    const yesterday = startOfToday.getTime() - 3600000;
    ctx.updateActivityFeed([
        { session: { teamName: 'Rovers' }, events: [{ eventType: 'location_visit', timestamp: new Date(today).toISOString(), data: {} }] },
        { session: { teamName: 'Falcons', endTime: new Date(yesterday).toISOString() }, events: [{ eventType: 'session_end', timestamp: new Date(yesterday).toISOString(), data: {} }] },
    ]);
    const rows = feed.innerHTML.split('activity-item').slice(1);
    const meta = (team) => rows.find((r) => r.includes(team)).match(/activity-meta">([^<]*)</)[1];
    assert.ok(meta('Falcons').includes(new Date(yesterday).toLocaleDateString()), `no date on the older event: ${meta('Falcons')}`);
    assert.ok(!meta('Rovers').includes(new Date(today).toLocaleDateString()), `today's event needs no date: ${meta('Rovers')}`);
});

test('the live feed names an end only for a student who left, not for each change of page', () => {
    // la-module.js logs a session_end on every page change: one visit to the
    // AR view and one to the report read "Session ended" twice for a student
    // who was still at work (fails against the unmodified tree).
    const feed = { innerHTML: '' };
    const ctx = { console, Date, Math, JSON, Array, Object, String, Number, Set, Map, window: {},
        TD_LANG: 'en', document: { getElementById: () => feed }, tdT: (k) => k, escapeHtml: (s) => String(s),
        ACTIVITY_FEED_ALLOWED_EVENTS: new Set(['session_end', 'location_visit']) };
    vm.createContext(ctx);
    for (const fn of ['tdLocale', 'tdTime', 'tdDateTime', 'sessionLeft', 'updateActivityFeed']) {
        vm.runInContext(extractFunction(SRC, fn), ctx);
    }
    const run = (teamName, endTime) => ({ session: { teamName, endTime }, events: [
        { eventType: 'location_visit', timestamp: ago(9), data: {} },
        { eventType: 'session_end', timestamp: ago(6), data: {} },
        { eventType: 'location_visit', timestamp: ago(5), data: {} },
        { eventType: 'session_end', timestamp: ago(2), data: {} }] });
    const ends = (d) => {
        ctx.updateActivityFeed([d]);
        return (feed.innerHTML.match(/td\.activity\.sessionEnded/g) || []).length;
    };
    assert.equal(ends(run('At work', null)), 0, 'the next page picked the session up again');
    assert.equal(ends(run('Left', ago(2))), 1, 'the end that stayed, and only that one');
});

test('the newest session supplies the row metadata', () => {
    const ctx = loadGrouping();
    const rows = ctx.groupByTeam([
        sess({ sessionId: 'old', startTime: ago(90), role: 'navigator' }),
        sess({ sessionId: 'new', startTime: ago(5), role: 'recorder' }),
    ]);
    assert.equal(rows[0].session.role, 'recorder', 'the latest session wins');
});

test('the row cap is surfaced, not silent', () => {
    // A capped list under a header counting every team is the same confusion
    // as a header that disagrees with its rows.
    assert.match(SRC, /hiddenCount/, 'the builder must track what it dropped');
    assert.match(SRC, /td\.team\.moreNotShown/, 'and tell the teacher');
    for (const lang of ["'td.team.moreNotShown': 'more teams not shown'",
                        "'td.team.moreNotShown': 'ακόμη ομάδες δεν εμφανίζονται'"]) {
        assert.ok(SRC.includes(lang), `missing copy: ${lang}`);
    }
});

test('the new badge copy exists in both languages', () => {
    assert.ok(SRC.includes("'td.team.ofTeamsOnline': 'of'"), 'EN missing');
    assert.ok(SRC.includes("'td.team.ofTeamsOnline': 'από'"), 'EL missing');
});

test('a row names a role only when the whole row is one role’s work', () => {
    const ctx = loadGrouping();
    const tbody = { innerHTML: '' };
    Object.assign(ctx, {
        document: { getElementById: () => tbody },
        escapeHtml: (s) => String(s), stationsPerScenario: () => 2,
        tdT: (k) => k.split('.').pop(), tdRoleName: (r) => r, tdStoriesHtml: () => '',
    });
    vm.runInContext(extractFunction(SRC, 'updateTeamTable'), ctx);
    const of = (team, role, n) => ({
        session: { sessionId: `${team}-${role}-${n}`, teamName: team, role, scenarioId: 's1', startTime: ago(20 - n) },
        events: [],
    });
    // It read "critic · 4 sessions" for a team of four: the role of whoever came last.
    ctx.updateTeamTable([of('Four', 'navigator', 1), of('Four', 'narrator', 2), of('Four', 'recorder', 3), of('Four', 'critic', 4),
        of('Solo', 'recorder', 1), of('Again', 'recorder', 1), of('Again', 'recorder', 2)]);
    const label = (team) => tbody.innerHTML.split(`<strong>${team}</strong>`)[1].match(/<small[^>]*>([^<]*)<\/small>/)[1];
    assert.equal(label('Four'), '4 sessions');
    assert.equal(label('Solo'), 'recorder');
    assert.equal(label('Again'), 'recorder · 2 sessions');
});

test('a row shows a team\u2019s code only where two teams of one class share its name', () => {
    const ctx = loadGrouping();
    const tbody = { innerHTML: '' };
    Object.assign(ctx, {
        document: { getElementById: () => tbody },
        escapeHtml: (s) => String(s), stationsPerScenario: () => 2,
        tdT: (k) => k.split('.').pop(), tdRoleName: (r) => r, tdStoriesHtml: () => '',
    });
    vm.runInContext(extractFunction(SRC, 'updateTeamTable'), ctx);
    const of = (teamId, teamName, className) => ({
        session: { sessionId: teamId, teamId, teamName, className, role: 'critic', scenarioId: 's1', startTime: ago(20) },
        events: [],
    });
    ctx.updateTeamTable([of('T001', 'Olive', 'A1'), of('T002', 'Olive', 'A1'), of('T003', 'Olive', 'B2'), of('T004', 'Pine', 'A1')]);
    const labels = [...tbody.innerHTML.matchAll(/<strong>([^<]*)<\/strong><br>\s*<small[^>]*>([^<]*)<\/small>/g)].map((m) => m[1] + ': ' + m[2]).sort();
    assert.deepEqual(labels, ['Olive: A1 · T001 · critic', 'Olive: A1 · T002 · critic', 'Olive: B2 · critic', 'Pine: A1 · critic']);
});

test('a team that opened the scene or a point is exploring; one that only entered is not', () => {
    const ctx = loadGrouping();
    const tbody = { innerHTML: '' };
    Object.assign(ctx, {
        document: { getElementById: () => tbody },
        escapeHtml: (s) => String(s), stationsPerScenario: () => 2,
        tdT: (k) => k.split('.').pop(), tdRoleName: (r) => r, tdStoriesHtml: () => '',
    });
    vm.runInContext(extractFunction(SRC, 'isStudentAction') + '\n' + extractFunction(SRC, 'updateTeamTable'), ctx);
    // The table asks the real clock who is live.
    const just = new Date(Date.now() - 60000).toISOString();
    const of = (team, ...types) => ({
        session: { sessionId: team, teamName: team, role: 'critic', scenarioId: 's1', startTime: just },
        events: types.map((eventType) => ({ eventType, timestamp: just, data: { locationIndex: 0 } })),
    });
    // Every one but Words read "Just Entered" for as long as it had written nothing.
    ctx.updateTeamTable([of('Entered', 'location_visit'), of('Scene', 'location_visit', 'ar_view_opened'), of('Points', 'location_visit', 'hotspot_tap'),
        of('Shared', 'cases_info_sharing'), of('Votes', 'decision_vote'), of('Words', 'vocabulary_interaction'), of('Writes', 'hotspot_tap', 'writing_event')]);
    const state = (team) => tbody.innerHTML.split(`<strong>${team}</strong>`)[1].match(/<span class="badge [^"]*">([^<]*)<\/span>/)[1];
    assert.equal(state('Entered'), 'justEntered');
    for (const team of ['Scene', 'Points', 'Shared', 'Votes', 'Words']) assert.equal(state(team), 'exploring', team);
    assert.equal(state('Writes'), 'writing');
});
