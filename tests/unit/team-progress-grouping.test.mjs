/**
 * Team Progress listed one row per session.
 *
 * The reported symptom: "Test Team" three times, a leftover `e2e-team` row,
 * and a header reading "1 Active Team / 1 teams online" above 3 rows.
 *
 * By the time the finding was worked, the row builder already grouped — but by
 * `teamName::scenarioId`, so a team that played three scenarios still rendered
 * as three rows. And the two numbers came from DIFFERENT sets: the KPI counted
 * distinct LIVE teams while the table listed every team+scenario pair
 * regardless of liveness, so the header could never be relied on to match the
 * rows. Neither side excluded fixtures.
 *
 * The functions are extracted from the dashboard's inline <script> and run
 * against fixtures — the file is a 3k-line HTML page, so it cannot be loaded
 * whole in a VM the way dashboard.js can.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'analytics', 'teacher-dashboard.html'), 'utf8');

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
    for (const fn of ['sessionLastActivityMs', 'isSessionLive', 'isFixtureTeam',
                      'realSessions', 'groupByTeam']) {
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
    // The finding: "Test Team" appearing three times.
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
        // "Test Team" is the REAL team in the finding's reproduction, and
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
    // the finding is about.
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
