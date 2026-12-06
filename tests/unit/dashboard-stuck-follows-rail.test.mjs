/**
 * The live dashboard's "stuck" alert follows the attention rail's own rule.
 *
 * WHAT WAS WRONG. The live dashboard raised "<team> has been at the same
 * station for N minutes" once a team had sat five minutes at one station
 * (alertThresholds.stuckDuration), timed from when the page first saw the
 * team. Teams spend far longer than five minutes at a station by design (the
 * demo's teams move on every eight minutes, a station in class runs about
 * twenty), so five minutes after the page opened EVERY team had a red banner
 * and a "!" on its card. The attention rail beside it ("Needs attention", on
 * the dashboard and in the hub) names a team stuck only when it has had no new
 * location for 10 minutes AND no hotspot activity in the last 5
 * (attention-queue.js evalTeamStuck), so it named the one team that had
 * really stalled. The two surfaces disagreed, and in a real lesson the
 * dashboard would have flagged the whole class: alarm fatigue. The banner
 * also never cleared when the team moved on, and a dismissal silenced the
 * team's next stall for fifteen minutes.
 *
 * HOW IT WAS OBSERVED. Building the teacher demo story (PR #1054): the open
 * demo's Demo · Tourism & Hospitality lesson with the live dashboard open six
 * minutes showed banners for Teams A, B, C and D; the hub's rail named Team C
 * alone, the team the demo stalls.
 *
 * THE FIX (ar-app/teacher-dashboard/). The rail exposes its rule's reading,
 * AttentionQueue.stuckTeams(): the teams evalTeamStuck names now, over the
 * rail's own events of the last hour, or null while it has no reading (the
 * rail not mounted, or its events listener not yet delivered). The dashboard's
 * checkGroupAlerts raises the stuck alert for exactly those teams (matched by
 * team id), in the rail's words, and clears it when the rule stops naming the
 * team; a cleared episode ends a dismissal's cooldown, so the next stall is
 * raised at once, as the rail raises it. The five-minute threshold and the
 * station timer behind it are gone. The rail, for its part, no longer reads an
 * events cache that has not arrived: between mount and the first snapshot an
 * empty cache read as "no team has moved" and every full team came up stuck.
 * Alert ids carry a counter: two teams raised in one pass shared the id
 * `alert_<ms>`, and Dismiss on one banner dismissed the other team's.
 * Display and alerting only: nothing that is recorded changes.
 *
 * Behavioural: attention-queue.js and dashboard.js run together in one realm
 * with a movable clock, as the dashboard page loads them.
 *
 * Fails against the unmodified tree: 7 of 8.
 * (Case 6 pins the rail's rule itself, which the fix leaves alone, and passes
 *  either way.)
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
const AQ_SRC = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH_SRC = read('ar-app/teacher-dashboard/dashboard.js');

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 2, 9, 0, 0);          // the page opens
const CLASS = 'Demo · Tourism & Hospitality';
const iso = (ms) => new Date(ms).toISOString();

const SESSION = {
    sessionId: 'session_t', className: CLASS, classCode: 'MARS-TEST', classId: 'C90',
    scenarioId: 'tourism-04', startTime: iso(T0 - 20 * MIN), durationMs: 90 * MIN,
    endTime: null, state: 'active',
};
const teamId = (letter) => 'demo-team-' + letter;
const team = (letter, over = {}) => ({
    id: teamId(letter), name: 'Team ' + letter, code: 'MARS-' + letter + 'DM9', classId: 'C90',
    maxSize: 4, condition: null, isConfigured: true,
    members: [1, 2, 3, 4].map((i) => ({ id: `S9${letter}${i}` })), ...over,
});

/**
 * The dashboard page: the rail (mounted, its events delivered unless `rail`
 * says otherwise) and the dashboard, sharing one window and one clock.
 * Rendering is off; the alerts are kept.
 */
function loadPage({ teams = [team('A'), team('C')], rail = 'delivered' } = {}) {
    let now = T0;
    const RealDate = Date;
    class FakeDate extends RealDate {
        static now() { return now; }
        constructor(...a) { super(...(a.length ? a : [now])); }
    }
    const store = { 'marsvet-active-session': JSON.stringify(SESSION) };
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    const win = {
        localStorage,
        TeamManager: { getAllTeams: (classId) => (classId === 'C90' ? teams : []) },
        AppState: { getClassSpecId: (name) => (name === CLASS ? 'C90' : null) },
        MarsErasure: { isErasing: () => false, keep: (docs) => docs },
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
        location: { pathname: '/teacher-dashboard/index.html', href: '' },
    };
    const doc = {
        addEventListener() {}, removeEventListener() {},
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
        body: { appendChild() {} }, currentScript: null,
    };
    const ctx = {
        window: win, document: doc, localStorage, navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        Date: FakeDate,
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: false }),
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(AQ_SRC, ctx);
    vm.runInContext(DASH_SRC, ctx);

    const AQ = win.AttentionQueue;
    if (rail !== 'absent') {
        AQ._state.mountEl = { innerHTML: '' };
        // 'delivered': the events listener's first snapshot has landed;
        // 'waiting': the listener is armed and nothing has arrived yet.
        AQ._state.eventsLoaded = rail === 'delivered';
    } else {
        delete win.AttentionQueue;
    }

    const D = win.Dashboard;
    D.classSession = SESSION;
    for (const name of ['updateAlertBar', 'updateKPIs', 'renderGroupCard', 'renderGroups',
        'addActivityItem', 'updateSpatialVisualization', 'closeModal']) D[name] = () => {};

    const ev = (letter, eventType, atMs) =>
        AQ._caches.recentEvents.push({ teamId: teamId(letter), eventType, timestamp: iso(atMs) });
    // A member's session doc, as la-module re-saves it every minute.
    const beat = (letter, station = 1) => D.updateGroup({
        id: `sess_${letter}1`, teamName: 'Team ' + letter, teamId: teamId(letter), classId: 'C90',
        classCode: 'MARS-TEST', startTime: SESSION.startTime, endTime: null,
        currentLocationIndex: station, role: 'navigator',
    }, true);
    const open = (name) => [...D.alerts.filter((a) => a.type === 'stuck_group' && a.groupId === name && !a.resolved)];
    return { AQ, D, ev, beat, open, at: (ms) => { now = ms; }, now: () => now };
}

/**
 * Ten minutes of the page: Team A at work at one station (arrived two minutes
 * before the page opened, taps a hotspot every two minutes), Team C stalled
 * (arrived a minute before, last tap three minutes in). Heartbeats every minute.
 */
function tenMinutes(p) {
    p.ev('A', 'location_visit', T0 - 2 * MIN);
    p.ev('C', 'location_visit', T0 - 1 * MIN);
    p.ev('C', 'hotspot_tap', T0 + 3 * MIN);
    for (let m = 0; m <= 10; m++) {
        p.at(T0 + m * MIN);
        if (m % 2 === 1 || m === 0) p.ev('A', 'hotspot_tap', T0 + m * MIN - (m === 0 ? MIN : 0));
        p.beat('A');
        p.beat('C');
        p.D.checkAlerts();
    }
}

// ---------------------------------------------------------------------------

test('case 1: a team at work at one station for 12 minutes is not flagged; the stalled one is', () => {
    // The finding.
    const p = loadPage();
    tenMinutes(p);
    assert.equal(p.D.groups['Team A'].currentLocation, 1, 'precondition: both teams sat at one station all along');
    assert.deepEqual(p.open('Team A'), [], 'Team A taps hotspots every two minutes: it is at work, not stuck');
    assert.equal(p.open('Team C').length, 1, 'nothing from Team C for 7 minutes');
    // Raised when the rule first named it, five minutes after its last tap.
    assert.match(p.open('Team C')[0].message, /^Team C may be stuck: nothing from the team for 5 minutes$/);
    // The card's "!" is the open alert.
    assert.equal(p.D.alerts.filter((a) => !a.resolved).map((a) => a.groupId).join(), 'Team C');
});

test('case 2: the rail and the dashboard name the same teams', () => {
    const p = loadPage();
    tenMinutes(p);
    const rail = p.AQ.stuckTeams();
    assert.deepEqual(JSON.parse(JSON.stringify(rail)), [{ teamId: teamId('C'), who: 'Team C', minutes: 7 }]);
    const dash = [...new Set(p.D.alerts.filter((a) => a.type === 'stuck_group' && !a.resolved).map((a) => a.groupId))];
    assert.deepEqual(dash, [...rail.map((t) => t.who)]);
});

test('case 3: the alert clears when the team carries on, and its next stall is raised at once', () => {
    const p = loadPage();
    tenMinutes(p);
    const first = p.open('Team C')[0];
    // The teacher dismisses the banner: it stays down while the stall lasts.
    p.D.currentAlertId = first.id;
    p.D.dismissAlert();
    p.at(T0 + 10.5 * MIN);
    p.D.checkAlerts();
    assert.deepEqual(p.open('Team C'), [], 'a dismissal holds for the stall it was made on');
    // Team C taps again: the rule stops naming it.
    p.at(T0 + 11 * MIN);
    p.ev('C', 'hotspot_tap', T0 + 11 * MIN);
    p.D.checkAlerts();
    assert.deepEqual([...p.AQ.stuckTeams()], []);
    assert.deepEqual(p.open('Team C'), []);
    // And stalls again five minutes later, inside the old 15-minute cooldown.
    p.at(T0 + 16 * MIN);
    p.D.checkAlerts();
    assert.equal(p.open('Team C').length, 1, 'a new stall is a new fact: raised as the rail raises it');
    // A team that moves on clears too.
    p.at(T0 + 17 * MIN);
    p.ev('C', 'location_visit', T0 + 17 * MIN);
    p.beat('C', 0);
    assert.deepEqual(p.open('Team C'), [], 'a heartbeat after the move clears the banner');
});

test('case 4: no reading of the rule, no alert', () => {
    // The rail armed but its events not yet arrived, and no rail at all: the
    // old five-minute timer flagged both teams here.
    for (const rail of ['waiting', 'absent']) {
        const p = loadPage({ rail });
        tenMinutes(p);
        assert.deepEqual([...p.D.alerts.filter((a) => a.type === 'stuck_group')], [], `rail ${rail}`);
        if (rail === 'waiting') assert.equal(p.AQ.stuckTeams(), null);
    }
});

test('case 5: the rail does not read an events feed that has not arrived', () => {
    // A full team in a lesson 20 minutes old, and no events cached yet.
    const p = loadPage({ rail: 'waiting' });
    p.AQ._test.computeSignals();
    assert.deepEqual([...p.AQ._state.signals.filter((s) => s.signal === 'team-stuck')], [],
        'an empty cache is not a class that stopped moving');
    // Once the feed is in, the rule reads it as before.
    p.AQ._state.eventsLoaded = true;
    p.AQ._test.computeSignals();
    assert.deepEqual([...p.AQ._state.signals.filter((s) => s.signal === 'team-stuck').map((s) => s.who)],
        ['Team A', 'Team C'], 'no arrival and no tap in 20 minutes is stuck, by the rule');
});

test('case 6: the rule is the rail\'s, unchanged: 10 minutes without a new location and 5 without a tap', () => {
    const p = loadPage();
    const session = SESSION;
    const teams = [team('C')];
    p.ev('C', 'location_visit', T0 - 10 * MIN);
    p.ev('C', 'hotspot_tap', T0 - 5 * MIN);
    const who = (cards) => [...cards.map((s) => s.who)];
    assert.deepEqual(who(p.AQ._test.evalTeamStuck(session, teams, T0)), ['Team C'], 'at both thresholds');
    assert.deepEqual(who(p.AQ._test.evalTeamStuck(session, teams, T0 - 1)), [], 'a moment before');
    assert.deepEqual(who(p.AQ._test.evalTeamStuck(session, [team('C', { condition: 'PAPER_ASYMMETRIC' })], T0)), [],
        'a paper-arm team is never stuck in the app');
});

test('case 7: the five-minute config and its station timer are gone', () => {
    const p = loadPage();
    p.beat('A');
    assert.equal(p.D.alertThresholds, undefined, 'no threshold of its own: the rule is the rail\'s');
    assert.equal(p.D.groups['Team A'].lastLocationChangeAt, undefined, 'nothing times the station any more');
});

test('case 8: two teams that stall together get banners of their own', () => {
    // One checkAlerts pass raises both in the same millisecond. The id was
    // `alert_<ms>` alone, so the two banners shared it and Dismiss on Team
    // D's banner dismissed Team C's.
    const p = loadPage({ teams: [team('C'), team('D')] });
    p.ev('C', 'location_visit', T0 - 12 * MIN);
    p.ev('D', 'location_visit', T0 - 12 * MIN);
    p.beat('C');
    p.beat('D');
    p.D.checkAlerts();
    const [c, d] = [p.open('Team C')[0], p.open('Team D')[0]];
    assert.ok(c && d, 'both teams are stuck by the rule');
    assert.notEqual(c.id, d.id);
    p.D.currentAlertId = d.id;
    p.D.dismissAlert();
    assert.equal(p.open('Team C').length, 1, 'Team C\'s banner stays');
    assert.deepEqual(p.open('Team D'), []);
});
