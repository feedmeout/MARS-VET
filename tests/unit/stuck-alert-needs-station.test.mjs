/**
 * The "stuck" alert follows the attention rail's rule, and a team that has not reported a
 * station raises none.
 *
 * The alert reads "has been at the same station for N minutes" and must not fire for a team whose card says "Station -". A client
 * that has not reported a position has hasProgress=false (the card and detail panel render "-" / "Not reported yet"), and a
 * confident zero for its location would never move on any heartbeat.
 *
 * The alert follows the rail's own rule (AttentionQueue.stuckTeams: no new location for 10 minutes and no hotspot activity in the
 * last 5), which reads the team's events and does not depend on the dashboard knowing its station. A fixed five-minute timer would
 * put a banner on every team five minutes after the page opened, while the rail names the one that has stalled. So the rule, not the
 * time at a station, raises the alert (cases 2 and 3), and a team with no reported station raises none (case 1).
 * tests/unit/dashboard-stuck-follows-rail.test.mjs runs the rail and the dashboard together. The low-collaboration alert is untouched,
 * and dashboard-alerts.test.mjs's hand-built groups, which carry no hasProgress flag, are treated as before.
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
const DASH = readFileSync(resolve(repo, 'ar-app', 'teacher-dashboard', 'dashboard.js'), 'utf8');

const MIN = 60 * 1000;

/** The dashboard in a realm with a movable clock; alerts are captured, not rendered. */
function loadDashboard() {
    let now = 1_800_000_000_000;
    const RealDate = Date;
    const FakeDate = class extends RealDate {
        static now() { return now; }
        constructor(...a) { super(...(a.length ? a : [now])); }
    };
    const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        addEventListener() {}, MarsErasure: { isErasing: () => false } };
    const ctx = {
        window: win, localStorage: win.localStorage,
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        console: { log() {}, info() {}, warn() {}, error() {} },
        Date: FakeDate, JSON, Math, Number, Object, Array, String, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 0,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    const captured = [];
    D.createAlert = (a) => captured.push(a);
    D.renderGroupCard = () => {};
    D.updateKPIs = () => {};
    D.updateSpatialVisualization = () => {};
    D.addActivityItem = () => {};
    return { D, captured, win, advance: (ms) => { now += ms; } };
}

const heartbeat = (D, over = {}) => D.updateGroup(Object.assign(
    { id: 's1', teamName: 'Team Nova', startTime: '2026-03-01T09:00:00.000Z', role: 'recorder' }, over), true);

// ---------------------------------------------------------------------------

test('case 1: a team that has never reported a station raises nothing in six minutes', () => {
    // With no rule naming the team, nothing is raised; there is no
    // timer-based alert (see the header).
    const { D, captured, advance } = loadDashboard();
    heartbeat(D);
    advance(6 * MIN);
    heartbeat(D);
    assert.equal(D.groups['Team Nova'].hasProgress, false, 'precondition: the card reads "Station —"');
    assert.deepEqual(captured.filter((a) => a.type === 'stuck_group'), [],
        'six minutes of heartbeats are not a stall');
});

test("case 2: a team at a REPORTED station alerts when the rail's rule names it, not for the time there", () => {
    const { D, captured, advance, win } = loadDashboard();
    let named = [];
    win.AttentionQueue = { stuckTeams: () => named };
    heartbeat(D, { currentLocationIndex: 1, teamId: 'team-nova' });
    advance(6 * MIN);
    heartbeat(D, { currentLocationIndex: 1, teamId: 'team-nova' });
    assert.deepEqual(captured.filter((a) => a.type === 'stuck_group'), [],
        'six minutes at a station is ordinary work, and the rule names nobody');
    named = [{ teamId: 'team-nova', who: 'Team Nova', minutes: 11 }];
    heartbeat(D, { currentLocationIndex: 1, teamId: 'team-nova' });
    assert.match(captured.find((a) => a.type === 'stuck_group').message,
        /^Team Nova may be stuck: nothing from the team for 11 minutes/, 'the alert still does its job');
});

test('case 3: a hand-built group with no hasProgress flag follows the rule too', () => {
    // dashboard-alerts.test.mjs builds groups by hand without the flag.
    const { D, captured, win } = loadDashboard();
    D.groups = { G1: { id: 'G1', teamData: { id: 'team-1' } } };
    win.AttentionQueue = { stuckTeams: () => [] };
    D.checkGroupAlerts({ id: 'G1', lastLocationChangeAt: Date.now() - 6 * MIN, lastActivity: Date.now(), collaborationScore: 0 });
    assert.ok(!captured.some((a) => a.type === 'stuck_group'), 'time at a station alone raises nothing');
    win.AttentionQueue = { stuckTeams: () => [{ teamId: 'team-1', who: 'G1', minutes: 10 }] };
    D.checkGroupAlerts({ id: 'G1', lastActivity: Date.now(), collaborationScore: 0 });
    assert.ok(captured.some((a) => a.type === 'stuck_group'));
});
