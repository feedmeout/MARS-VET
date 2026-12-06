/**
 * Teacher LA-dashboard alert logic.
 *
 * The "stuck at the same location" alert used to measure time since the last
 * session-doc update (group.lastActivity, reset on every update) instead of how
 * long the group had actually sat at one location — so a group that had just
 * moved but whose telemetry went quiet was falsely reported as stuck. It now
 * keys off group.lastLocationChangeAt.
 *
 * LATER (Paper 3: the dashboard "raises alerts when a team stalls or its
 * collaboration deteriorates"): the low-collaboration alert compared the
 * collaboration score with 30%, and the score is a running MAXIMUM, so it
 * could not report a decline. It is replaced by the collaboration-dropping
 * alert (js/collab-trend.js); the two tests that pinned the old alert and its
 * threshold now pin the replacement. tests/unit/dashboard-team-indicators.test.mjs
 * covers the rule itself.
 *
 * LATER (2 Dec 2026): the stuck alert's five-minute station timer went. Teams
 * spend far longer than five minutes at a station, so five minutes after the
 * page opened every team had a banner while the attention rail named the one
 * that had stalled. The alert now follows the rail's own rule, read through
 * AttentionQueue.stuckTeams (no new location for 10 minutes and no hotspot
 * activity in the last 5). The two tests that pinned the timer and its
 * threshold now pin that; tests/unit/dashboard-stuck-follows-rail.test.mjs
 * runs the rail and the dashboard together.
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
const SRC = resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'dashboard.js');
const JS = (f) => readFileSync(resolve(here, '..', '..', 'ar-app', 'js', f), 'utf8');

function loadDashboard() {
    const code = readFileSync(SRC, 'utf8');
    const win = {};
    const ctx = {
        window: win,
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    // The turn canon and the collaboration rule, as the page loads them.
    vm.runInContext(JS('contribution-types.js'), ctx);
    vm.runInContext(JS('collab-trend.js'), ctx);
    vm.runInContext(code, ctx);
    const Dashboard = win.Dashboard;
    // isolate checkGroupAlerts: capture alerts instead of rendering them
    const captured = [];
    Dashboard.createAlert = (a) => captured.push(a);
    Dashboard._captured = captured;
    Dashboard._win = win;
    return Dashboard;
}

const MIN = 60 * 1000;

test("the stuck alert follows the rail's rule, not time at a location or since the last update", () => {
    const D = loadDashboard();
    // The rail on the page names the teams its rule finds stuck, by team id.
    let named = [];
    D.groups = { G1: { id: 'G1', teamData: { id: 'team-1' } }, G2: { id: 'G2', teamData: { id: 'team-2' } } };
    D._win.AttentionQueue = { stuckTeams: () => named };

    // Six minutes at one station, the rail naming nobody → not stuck (the
    // old timer flagged every team here)
    D._captured.length = 0;
    D.checkGroupAlerts({ id: 'G1', lastLocationChangeAt: Date.now() - 6 * MIN, lastActivity: Date.now() - 10 * 1000, collaborationScore: 0 });
    assert.ok(!D._captured.some((a) => a.type === 'stuck_group'), 'time at a station alone is not stuck');

    // The rail names G2's team → stuck, in the rail's words and minutes
    named = [{ teamId: 'team-2', who: 'G2', minutes: 12 }];
    D._captured.length = 0;
    D.checkGroupAlerts({ id: 'G2', lastLocationChangeAt: Date.now() - 1 * MIN, lastActivity: Date.now(), collaborationScore: 0 });
    const a = D._captured.find((x) => x.type === 'stuck_group');
    assert.ok(a, 'the team the rule names is flagged');
    assert.match(a.message, /^G2 may be stuck: nothing from the team for 12 minutes$/);
    D._captured.length = 0;
    D.checkGroupAlerts({ id: 'G1', lastLocationChangeAt: Date.now() - 6 * MIN, lastActivity: Date.now(), collaborationScore: 0 });
    assert.ok(!D._captured.some((x) => x.type === 'stuck_group'), 'and only that team');
});

test('a low score alone no longer raises a collaboration alert — the score cannot fall', () => {
    const D = loadDashboard();
    D._captured.length = 0;
    D.checkGroupAlerts({ id: 'G3', lastLocationChangeAt: Date.now(), lastActivity: Date.now(), collaborationScore: 25 });
    assert.ok(!D._captured.some((a) => a.type === 'low_collaboration'), 'the running-maximum alert is gone');
    assert.ok(!D._captured.some((a) => a.type === 'collaboration_dropping'), 'and no activity means no reading');
});

test('collaboration dropping fires from recent activity', () => {
    const D = loadDashboard();
    const now = Date.now();
    D.classSession = { state: 'active', startTime: new Date(now - 25 * MIN).toISOString() };
    const ev = (role, eventType, ago) => ({ teamName: 'G4', role, eventType, tsMs: now - ago * MIN });
    D._teamEvents = [
        ev('critic', 'cases_info_sharing', 16),            // took part, then went quiet
        ev('recorder', 'cases_collaborative_contribution', 6),
        ev('recorder', 'cases_collaborative_contribution', 4),
        ev('navigator', 'decision_vote', 3),
    ];
    D._captured.length = 0;
    D.checkGroupAlerts({ id: 'G4', lastLocationChangeAt: now, lastActivity: now, collaborationScore: 90 });
    const a = D._captured.find((x) => x.type === 'collaboration_dropping');
    assert.ok(a, 'a high running score does not hide a role that dropped out');
    assert.match(a.message, /Critic logged nothing in the last 16 minutes/);
    assert.equal(a.severity, 'warning');
});

test('dead inactivity / turn-balance / low-collaboration / stuck thresholds were removed (no unwired config)', () => {
    const D = loadDashboard();
    assert.equal(D.alertThresholds, undefined,
        "no threshold of its own: the stuck alert reads the rail's rule, the collaboration alert js/collab-trend.js");
});
