/**
 * The live dashboard's activity feed (decisions 32-34 of the demo review, kept
 * by the maintainer).
 *
 * 32. Rows name the team (the students' events carry their session id and team
 *     id, which the dashboard maps to the team) and the station by its title;
 *     five event types get plain names instead of their raw names ("vocabulary
 *     interaction", "decision made", "content interaction", "rashomon sharing",
 *     "session end").
 * 33. Rows are ordered by the events' own times, but an event stamped more than a
 *     minute after it arrived takes its arrival time, so a fast device clock
 *     cannot pin it on top.
 * 34. "Team X joined the session" rows carry the team's session start time.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const JS = readFileSync(resolve(here, '..', '..', 'ar-app/teacher-dashboard/dashboard.js'), 'utf8');

/** A method of the Dashboard object literal, as `name(args) { … }`. */
function lift(sig) {
    const start = JS.indexOf(sig);
    assert.notEqual(start, -1, sig + ' not found');
    const open = JS.indexOf('{', start + sig.length - 1);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < JS.length; i++) {
        const c = JS[i], n = JS[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return JS.slice(start, i + 1).trim();
}

const SCENARIO = { id: 'tourism-01', locations: [
    { order: 1, name: { en: 'Front Desk and Reservations Handover' } },
    { order: 2, name: { en: 'Housekeeping and Maintenance' } },
] };

/** The feed's methods over a fake page; the dashboard knows one session and one team id. */
function dashboard() {
    const feed = { innerHTML: '' };
    const document = { getElementById: (id) => (id === 'activity-feed' ? feed : null) };
    const methods = ['renderActivityFeed() {', '_groupActivity(items) {', '_activityMs(ts) {',
        '_normalizeActivityEvent(event) {', '_activityMatchesFilter(normalized) {', '_activityItemHtml(normalized) {',
        '_escapeHtml(s) {'].map((s) => lift('    ' + s)).join(',\n');
    const D = new Function('document', 'MV', `const Dashboard = ({ activityLog: [], activityFilter: 'all',
        _sessionTeam: { sess1: 'Team Phoenix' }, _teamIdName: { T007: 'Team Odyssey' },
        _findScenario: (id) => (id === 'tourism-01' ? ${JSON.stringify(SCENARIO)} : null),
        _activeScenarioId: () => 'tourism-01',
        ${methods} }); return Dashboard;`)(document, loadMV());
    return { D, feed };
}
const rowsOf = (html) => [...html.matchAll(/class="activity-title">([^<]*?)\s*(?:<span class="activity-count">[^<]*<\/span>)?<\/div>\s*<div class="activity-meta">([\s\S]*?)<\/div>/g)]
    .map((m) => [m[1].trim(), [...m[2].matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((s) => s[1]).slice(0, -1)]);

test('a row names its team from the session id or the team id', () => {
    const { D } = dashboard();
    assert.equal(D._normalizeActivityEvent({ eventType: 'hotspot_tap', sessionId: 'sess1', data: {} }).groupId, 'Team Phoenix');
    assert.equal(D._normalizeActivityEvent({ eventType: 'hotspot_tap', teamId: 'T007', data: {} }).groupId, 'Team Odyssey');
    assert.equal(D._normalizeActivityEvent({ eventType: 'hotspot_tap', teamName: 'Team A', data: {} }).groupId,
        'Team A', 'an event that only names its team keeps that name');
    assert.equal(D._normalizeActivityEvent({ eventType: 'hotspot_tap', teamName: 'Team A', sessionId: 'sess1', data: {} }).groupId,
        'Team Phoenix', 'the session comes first: two teams can have one name');
});

test('the station by its title, beside the team, once', () => {
    const { D, feed } = dashboard();
    const t = Date.parse('2026-12-02T09:00:00Z');
    D.activityLog = [
        { eventType: 'writing_submission', sessionId: 'sess1', data: { locationIndex: 1, wordCount: 90 }, timestamp: t },
        { eventType: 'location_duration', teamId: 'T007', data: { locationIndex: 0, durationSeconds: 75 }, timestamp: t - 1000 },
        { eventType: 'station_content_delivered', teamId: 'T007', data: { locationIndex: 5 }, timestamp: t - 2000 },
    ];
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML), [
        ['Submitted report (90 words)', ['Team Phoenix', 'Housekeeping and Maintenance']],
        ['Spent 1 min 15 s at Front Desk and Reservations Handover', ['Team Odyssey']],
        ['Opened the content of Station 6', ['Team Odyssey']],
    ]);
});

// Found 25 Dec 2026: "Entered Εσωτερικό Θαλάμου Ψύξης" on the English page, because
// the student's phone was in Greek. Fails without the change.
test('the English page names the station in English for a student whose phone is in Greek', () => {
    const { D } = dashboard();
    const say = (data) => D._normalizeActivityEvent({ eventType: 'location_visit', data }).message;
    assert.equal(say({ locationIndex: 1, locationName: 'Καθαριότητα και συντήρηση' }), 'Entered Housekeeping and Maintenance');
    assert.equal(say({ locationIndex: 7, locationName: 'Αποθήκη' }), 'Entered Αποθήκη', 'a station the scenario does not know keeps its name');
});

// After a lesson, on a browser that did not run it, the page has no lesson and
// the feed lists every lesson's events: a report of the Tourism story read
// "Walk-in Cooler Interior", a station of the chosen HVAC class. Fails without
// the change.
test('with no lesson on screen an event that names no story gets no station of the chosen class', () => {
    const { D } = dashboard();
    const say = (data, extra) => D._normalizeActivityEvent({ eventType: 'location_visit', data, ...extra }).message;
    D.classSession = null;
    assert.equal(say({ locationIndex: 1 }), 'Entered Station 2');
    assert.equal(say({ locationIndex: 1, locationName: 'The Ballroom' }), 'Entered The Ballroom');
    assert.equal(say({ locationIndex: 1, scenarioId: 'tourism-01' }), 'Entered Housekeeping and Maintenance');
    D.classSession = { sessionId: 's1' };
    assert.equal(say({ locationIndex: 1 }), 'Entered Housekeeping and Maintenance');
});

test('plain names for the five raw event types', () => {
    const { D } = dashboard();
    const say = (eventType, data = {}) => D._normalizeActivityEvent({ eventType, data }).message;
    assert.equal(say('vocabulary_interaction', { term: 'thermostat', action: 'tap' }), 'Looked up the word "thermostat"');
    assert.equal(say('vocabulary_interaction'), 'Looked up a word');
    assert.equal(say('decision_made', { decisionId: 'd1' }), 'Made a team decision');
    assert.equal(say('content_interaction', { contentType: 'vocabulary', action: 'expand' }), 'Opened the vocabulary list');
    assert.equal(say('content_interaction', { contentType: 'info_overlay', action: 'collapse' }), 'Folded the station information');
    assert.equal(say('rashomon_sharing', { role_shared: 'critic', location_index: 0 }), 'Critic\'s perspective added to Team pieces');
    assert.equal(say('session_end', { totalEvents: 40 }), 'Student ended a session');
    for (const raw of ['vocabulary interaction', 'decision made', 'content interaction', 'rashomon sharing', 'session end']) {
        assert.ok(!JSON.stringify(['vocabulary_interaction', 'decision_made', 'content_interaction', 'rashomon_sharing', 'session_end']
            .map((e) => say(e))).includes(raw), raw);
    }
});

// The student app logs session_end and session_resume each time it changes page,
// so a visit to the AR view and back read "Student ended a session ×2" with
// nobody finished (fails against the unmodified tree).
test('a change of page is not reported as a student who ended a session', () => {
    const { D, feed } = dashboard();
    const t = Date.now();
    D.activityLog = ['session_end', 'session_resume', 'hotspot_tap', 'session_end', 'session_resume', 'scenario_completion', 'session_end']
        .map((eventType, i) => ({ eventType, sessionId: 'sess1', teamId: 'T007', data: {}, timestamp: t - 60000 + i * 1000 }));
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML).map((r) => r[0]), ['Finished the scenario', 'Tapped a clue in the AR view']);
});

// In a played lesson two rows in three read "phase warning ×2", "role action",
// "cases info integration validation", or «Άλλη δραστηριότητα» on a Greek page.
test('the marks of the research log are left out of the feed; votes, answers and an Undo have words', () => {
    const { D, feed } = dashboard();
    const t = Date.now() - 60000;
    const log = [['phase_warning'], ['role_action', { role: 'recorder' }], ['guide_line'], ['cases_info_integration_validation'],
        ['time_to_first_input'], ['decision_vote', { role: 'critic' }], ['finding_attempt', { correct: true }], ['ar_overlay_hotspot_tap'],
        ['writing_submission_undone', { locationIndex: 1 }], ['location_phase_summary']];
    D.activityLog = log.map(([eventType, data], i) => ({ eventType, teamId: 'T007', data: data || {}, timestamp: t + i * 1000 }));
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML), [
        ['Took the report back to change it', ['Team Odyssey', 'Housekeeping and Maintenance']],
        ['Answered a question about a clue', ['Team Odyssey']],
        ['Critic voted on the team decision', ['Team Odyssey']],
    ]);
    assert.equal(D.activityLog.length, 10, 'the export keeps them all');

    D.activityLog = [{ eventType: 'phase_warning', teamId: 'T007', data: {}, timestamp: t }];
    D.renderActivityFeed();
    assert.match(feed.innerHTML, /No matching events yet/);
});

test('an event stamped ahead of its arrival is placed at its arrival time', () => {
    const { D, feed } = dashboard();
    const now = Date.now();
    const fast = { eventType: 'decision_made', teamId: 'T007', data: {}, timestamp: new Date(now + 10 * 60000).toISOString() };
    const fresh = { eventType: 'scenario_completion', sessionId: 'sess1', data: {}, timestamp: new Date(now - 30000).toISOString() };
    D._activityArrivals = new WeakMap([[fast, now - 5 * 60000], [fresh, now - 30000]]);
    D.activityLog = [fast, fresh];
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML).map((r) => r[0]), ['Finished the scenario', 'Made a team decision'],
        'a device clock ten minutes fast no longer pins its row on top');
});

test('unchanged: an event at most a minute ahead keeps its own time', () => {
    const { D, feed } = dashboard();
    const now = Date.now();
    const a = { eventType: 'decision_made', teamId: 'T007', data: {}, timestamp: now + 50000 };
    const b = { eventType: 'scenario_completion', sessionId: 'sess1', data: {}, timestamp: now };
    D._activityArrivals = new WeakMap([[a, now], [b, now]]);
    D.activityLog = [b, a];
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML).map((r) => r[0]), ['Made a team decision', 'Finished the scenario']);
});

test('a team\'s "joined the session" row carries its session start time', () => {
    const body = lift('    updateGroup(sessionData, isLiveChange = false) {');
    assert.match(body, /const startedMs = this\._activityMs\(sessionData\.startTime\)\s*\|\| this\._activityMs\(this\.classSession && this\.classSession\.startTime\);/);
    // The English goes through the page's language layer (dashT, aliased T).
    assert.match(body, /message: (?:T\('dash\.feed\.joined', )?`\$\{groupId\} joined the session`(?:, \{ team: groupId \}\))?,\s*timestamp: startedMs \|\| Date\.now\(\)/);
    assert.match(lift('    addActivityItem(event) {'), /this\._activityArrivals\.set\(event, Date\.now\(\)\);/, 'arrivals are recorded');
});

// Found 25 Dec 2026: "Team reached consensus" stood beside every report sent,
// also for a team that had split on its decision and for a half-written report
// the lesson's end handed in. The app logs location_consensus with each report,
// whatever the team decided. Both checks fail without the change.
test('no feed says that a team agreed because its report was sent', () => {
    const { D, feed } = dashboard();
    const t = Date.parse('2026-12-02T09:00:00Z');
    D.activityLog = [
        { eventType: 'writing_submission', sessionId: 'sess1', data: { locationIndex: 1, wordCount: 5 }, timestamp: t },
        { eventType: 'location_consensus', sessionId: 'sess1', data: { locationIndex: 1, consensus_reached: true }, timestamp: t },
    ];
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML), [['Submitted report (5 words)', ['Team Phoenix', 'Housekeeping and Maintenance']]]);

    const analytics = readFileSync(resolve(here, '..', '..', 'ar-app/js/pages/analytics-dashboard/controller.js'), 'utf8');
    const allowed = analytics.match(/ACTIVITY_FEED_ALLOWED_EVENTS = (new Set\(\[[^\]]*\]\))/);
    assert.ok(allowed, 'the Analytics feed has its list of events');
    const events = new Function(`return ${allowed[1]};`)();
    assert.equal(events.has('writing_submission'), true);
    assert.equal(events.has('location_consensus'), false);
});

// session-lock.js logs it, for every Undo while the connection is up; the feed
// knew only the one of a phone that was offline, and left it out as a mark of
// the research log (fails against the unmodified tree).
test('an Undo by any teammate is a line in the feed too', () => {
    const { D, feed } = dashboard();
    D.activityLog = [{ eventType: 'writing_submission_undone_by_team', teamId: 'T007', timestamp: Date.now() - 60000,
        data: { undoneByRole: 'critic', locationIndex: 1, scenarioId: null } }];
    D.renderActivityFeed();
    assert.deepEqual(rowsOf(feed.innerHTML), [['Took the report back to change it', ['Team Odyssey', 'Housekeeping and Maintenance']]]);
});
