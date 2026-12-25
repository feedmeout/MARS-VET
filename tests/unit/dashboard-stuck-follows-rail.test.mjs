/**
 * The live dashboard's "stuck" alert follows the attention rail's own rule.
 *
 * The attention rail ("Needs attention", on the dashboard and in the hub) names a
 * team stuck only when it has had no new location for 10 minutes AND no hotspot
 * activity in the last 5 (attention-queue.js evalTeamStuck). The live dashboard
 * must not raise its own "<team> has been at the same station for N minutes" from a
 * five-minute timer (alertThresholds.stuckDuration, timed from when the page first
 * saw the team): teams spend far longer than five minutes at a station by design
 * (the demo's teams move on every eight minutes, a station in class runs about
 * twenty), so five minutes after the page opened EVERY team would carry a red banner
 * and a "!" on its card while the rail named the one that had stalled. Two surfaces
 * that disagree cause alarm fatigue; the banner must also clear when the team moves
 * on, and a dismissal silences only that stall, not the team's next one.
 *
 * The rail (ar-app/teacher-dashboard/) exposes its rule's reading
 * (AttentionQueue.stuckTeams), and the dashboard's alert, card marker and KPI use it.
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
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const AQ_SRC = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH_SRC = read('ar-app/teacher-dashboard/dashboard.js');
const TREND_SRC = read('ar-app/js/collab-trend.js');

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
    vm.runInContext(TREND_SRC, ctx);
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
    return { AQ, D, doc, ev, beat, open, at: (ms) => { now = ms; }, now: () => now };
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

// Fails against the unmodified tree: the "collaboration dropping" banner had no
// clearing rule, so a team whose quiet role came back kept its banner and its
// "needs help" mark for the rest of the lesson while the rail's card had gone.
test('case 5: "collaboration dropping" clears when the quiet role is back, and a later drop is raised again', () => {
    const p = loadPage();
    let n = 0;
    const turn = (role, atMs) => p.D._recordTeamEvent({ eventId: 'turn' + (++n), teamName: 'Team A',
        eventType: 'cases_collaborative_contribution', timestamp: iso(atMs), data: { role } });
    const drops = () => p.D.alerts.filter((a) => a.type === 'collaboration_dropping' && !a.resolved).length;
    p.beat('A');
    turn('critic', T0);
    for (let m = 1; m <= 11; m += 2) turn('recorder', T0 + m * MIN);
    p.at(T0 + 11 * MIN);
    p.D.checkAlerts();
    assert.equal(drops(), 1, 'precondition: the Critic has been silent for 11 minutes');
    turn('critic', T0 + 12 * MIN);
    p.at(T0 + 12 * MIN);
    assert.deepEqual([...p.D.checkAlerts()], ['Team A'], 'the card is redrawn without its mark');
    assert.equal(drops(), 0);
    for (let m = 13; m <= 23; m += 2) turn('recorder', T0 + m * MIN);
    p.at(T0 + 23 * MIN);
    p.D.checkAlerts();
    assert.equal(drops(), 1, 'silent again for 11 minutes: a new fact');
});

// Fails against the unmodified tree: nothing marked a team as finished, so its
// card stayed "active", then "needs help", and the Completed filter was empty.
test('case 9: a team that has finished its story reads "completed", in no alert and under its filter', () => {
    const p = loadPage();
    const shown = (filter) => { p.D.groupFilter = filter; return Object.keys(p.D.groups).filter((id) => p.D._groupMatchesFilter(id)); };
    p.ev('A', 'location_visit', T0 - 12 * MIN);
    p.ev('C', 'location_visit', T0 - 12 * MIN);
    p.beat('A');
    p.beat('C');
    p.D.checkAlerts();
    assert.equal(p.open('Team A').length, 1, 'precondition: nothing from the team for 12 minutes');
    p.ev('A', 'scenario_completion', T0 - 11 * MIN);
    p.D.checkAlerts();
    assert.deepEqual(p.open('Team A'), [], 'its banner goes');
    assert.equal(p.open('Team C').length, 1, 'the other team is still stuck');
    assert.equal(p.D._groupStatusClass(p.D.groups['Team A']), 'completed');
    assert.equal(p.D._groupStatusClass(p.D.groups['Team C']), 'active');
    assert.deepEqual(shown('completed'), ['Team A']);
    assert.deepEqual(shown('active'), ['Team C']);
});

// Fails against the unmodified tree: the page counted the shares in its own
// feed, the last few minutes of the class, so a team whose Recorder was writing
// read "Recorder 100%", with a turn balance of 0%, after everyone had shared
// and voted.
test('case 10: the shares per role count the lesson, and an event in both feeds once', () => {
    const p = loadPage();
    p.beat('A');
    p.beat('C');
    const heard = (n, letter, role, atMs) => p.AQ._caches.recentEvents.push({ eventId: 'e' + n,
        teamId: teamId(letter), eventType: 'cases_info_sharing', role, timestamp: iso(atMs) });
    heard(1, 'A', 'navigator', T0 - 30 * MIN);      // before the lesson began
    ['navigator', 'narrator', 'recorder', 'critic'].forEach((role, i) => heard(2 + i, 'A', role, T0 - (15 - i) * MIN));
    heard(6, 'C', 'critic', T0 - 14 * MIN);
    const own = (n, role) => p.D._recordTeamEvent({ eventId: 'e' + n, teamName: 'Team A', sessionId: 'sess_A1',
        eventType: 'cases_info_sharing', timestamp: iso(T0 - 12 * MIN), data: { role } });
    own(4, 'recorder');                             // the rail has it as well
    own(7, 'recorder');                             // only this page has it yet
    const counts = (id) => ({ ...p.D._teamTurnCounts(id) });
    assert.deepEqual(counts('Team A'), { navigator: 1, narrator: 1, recorder: 2, critic: 1 });
    assert.deepEqual(counts('Team C'), { navigator: 0, narrator: 0, recorder: 0, critic: 1 });
});

// Fails against the unmodified tree: "Last active" was read from this page's
// last 500 events, seven minutes of a full class. After those the time of the
// last heartbeat stood in, and the card said "now" beside "needs help".
test('case 11: a team silent for twelve minutes reads 12m in a class that has logged 600 events since', () => {
    const p = loadPage();
    p.beat('A');
    p.beat('C');
    p.at(T0 + 12 * MIN);
    p.ev('C', 'hotspot_tap', T0);
    p.D._recordTeamEvent({ eventId: 'tap', sessionId: 'sess_C1', eventType: 'hotspot_tap', timestamp: iso(T0), data: {} });
    for (let n = 0; n < 600; n++) {
        p.D._recordTeamEvent({ eventId: 'a' + n, sessionId: 'sess_A1', eventType: 'hotspot_tap', timestamp: iso(T0 + n * 1200), data: {} });
    }
    p.beat('A');
    p.beat('C');                                    // its phones are on, and nobody does anything
    p.D.checkAlerts();
    assert.equal(p.open('Team C').length, 1, 'precondition: the rule names the team');
    assert.equal(p.D.getTimeSinceActivity(p.D._teamLastActivityMs(p.D.groups['Team C'])), '12m');
    assert.equal(p.D.getTimeSinceActivity(p.D._teamLastActivityMs(p.D.groups['Team A'])), 'now');
});

// Fails against the unmodified tree: the panel read "active" beside a card that
// read "needs help".
test('case 10: the chosen team\'s panel shows the same status word as its card', () => {
    const p = loadPage();
    const head = { textContent: '', className: '' };
    p.doc.getElementById = (id) => (id === 'team-panel-status' ? head : null);
    p.D._escapeHtml = (v) => String(v);                // MV.html is not loaded here
    const card = (name) => p.D.createGroupCardHTML(name).match(/class="group-status (\w+)"/)[1];
    const panel = (name) => {
        p.D.selectedGroupId = name;
        p.D._renderTeamPanelHead();
        return head.className.replace('group-status ', '');
    };
    p.ev('A', 'location_visit', T0 - 2 * MIN);
    p.ev('C', 'location_visit', T0 - 12 * MIN);
    p.beat('A');
    p.beat('C');
    p.D.checkAlerts();
    assert.equal(p.open('Team C').length, 1, 'precondition: Team C is stuck');
    assert.deepEqual([card('Team C'), panel('Team C')], ['stuck', 'stuck']);
    assert.deepEqual([card('Team A'), panel('Team A')], ['active', 'active']);
    p.ev('C', 'location_visit', T0);
    p.D.checkAlerts();
    assert.deepEqual([card('Team C'), panel('Team C')], ['active', 'active'], 'moved on: both say so');
});
