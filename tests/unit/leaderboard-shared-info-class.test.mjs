/**
 * A class on Shared information is not scored for a share button it never had.
 *
 * A class with no research arm can be set to "Shared information" in the
 * hub (classes[i].infoMode). Its students then see the shared brief, which
 * has no "Mark shared with my team" button, so no cases_info_sharing event
 * can be recorded. The leaderboard dropped the sharing weight only when the
 * run's arm was AR_SYMMETRIC (_deriveSessionMetrics, normalizeMetrics).
 * Those sessions say not_assigned, so a perfect run scored the 25-point
 * sharing component as 0 and could not pass 75: measured below, 72 where the
 * same run in the symmetric arm scores 96. The health check also called the
 * team Critical for "almost no information sharing".
 *
 * The weight is now dropped wherever the button was absent. The run's own
 * station_content_delivered events say which briefing each station showed
 * (contentType 'shared' or 'role-specific', and visibility 'shared' or
 * 'role'). Every delivery shared means no button anywhere; one role-divided
 * delivery means a button was on someone's screen, and sharing stays
 * measured. A run with no delivery events keeps the arm test alone.
 *
 * Run for real: leaderboard-system.js in node:vm, through the hub's pooled
 * path, the progress page's local path and the LA-summary path.
 *
 * Fails against the unmodified tree: cases 1, 2, 5, 6 and 7 (5 of 8). Cases 3,
 * 4 and 8 pin what must not move.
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
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'leaderboard-system.js');

function loadLeaderboard() {
    const code = readFileSync(SRC, 'utf8');
    const win = {};
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = {
        window: win,
        localStorage,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    vm.runInNewContext(code, ctx);
    return { LB: win.LeaderboardSystem, store };
}

/**
 * A team that did everything right — four roles contributing evenly,
 * consensus, a 140-word report, the completion event — whose stations were
 * delivered as `deliveries` ('shared', 'role-specific', or none).
 */
function goodRun(condition, { deliveries = null, sessionId = 's1', shares = 0, visibilityOnly = false } = {}) {
    const events = [
        { eventId: sessionId + '-w', eventType: 'writing_submission',
          data: { wordCount: 140, professionalVocabRatio: 0.3, locationIndex: 0, pendingSubmissionId: 'p1' } },
        { eventId: sessionId + '-d', eventType: 'decision_made', data: { locationIndex: 0, consensusReached: true } },
        { eventId: sessionId + '-c', eventType: 'scenario_completion', data: { scenarioId: 'hvac-refrigeration-01' } },
    ];
    let n = 0;
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
        for (let i = 0; i < 3; i++) {
            events.push({ eventId: sessionId + '-t' + (n++), eventType: 'cases_collaborative_contribution', data: { role } });
        }
    }
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    for (let i = 0; i < shares; i++) {
        events.push({ eventId: sessionId + '-s' + i, eventType: 'cases_info_sharing',
                      data: { role: ROLES[i % ROLES.length], locationIndex: 0 } });
    }
    if (deliveries) {
        // What la-module trackStationContentDelivery logs, one per station.
        for (let loc = 0; loc < 3; loc++) {
            const data = visibilityOnly
                ? { locationIndex: loc, visibility: deliveries === 'shared' ? 'shared' : 'role' }
                : { locationIndex: loc, contentType: deliveries, condition: condition || 'not_assigned',
                    visibility: deliveries === 'shared' ? 'shared' : 'role', role: 'navigator' };
            events.push({ eventId: sessionId + '-cd' + loc, eventType: 'station_content_delivered', data });
        }
    }
    return {
        session: { sessionId, condition, teamName: 'Team Alpha', scenarioId: 'hvac-refrigeration-01',
                   startTime: '2026-03-02T10:00:00.000Z' },
        events,
    };
}

/** The teacher hub's path: pool, process, read the entry and its health. */
function viaHub(LB, runs) {
    const teams = LB.processTeamsForLeaderboard(LB._aggregateTeamsFromSessions(runs, null));
    assert.equal(teams.length, 1, 'fixture must aggregate to exactly one team');
    const team = teams[0];
    const health = LB.assessTeamHealth(team);
    return {
        measurable: team.breakdown.infoSharingMeasurable,
        composite: team.compositeScore,
        health,
        alerts: LB.getAlertMetrics(team).map((m) => m.key),
        recommendation: LB.getRecommendation(team, health).key,
    };
}

test('case 1: a Shared-information class is scored like the symmetric arm on the hub', () => {
    const { LB } = loadLeaderboard();
    const cls = viaHub(LB, [goodRun('not_assigned', { deliveries: 'shared' })]);
    const sym = viaHub(loadLeaderboard().LB, [goodRun('AR_SYMMETRIC', { deliveries: 'shared' })]);
    assert.equal(cls.measurable, false, 'the share button was never on screen');
    assert.ok(cls.composite > 75, 'the 75 ceiling is gone (got ' + cls.composite + ')');
    assert.equal(cls.composite, sym.composite, 'the same run scores the same as in the symmetric arm');
});

test('case 2: and it is not Critical for sharing it could not do', () => {
    const { LB } = loadLeaderboard();
    const r = viaHub(LB, [goodRun('not_assigned', { deliveries: 'shared' })]);
    assert.equal(r.health, 'healthy');
    assert.ok(!r.alerts.some((k) => k.startsWith('leaderboard.alert.infoSharing')),
        'no information-sharing alert: ' + JSON.stringify(r.alerts));
    assert.notEqual(r.recommendation, 'leaderboard.rec.sharing');
});

test('case 3: a no-arm class on role-divided information keeps the weight and the alert', () => {
    // The default. The button is there, so sharing nothing is a real finding.
    const { LB } = loadLeaderboard();
    const r = viaHub(LB, [goodRun('not_assigned', { deliveries: 'role-specific' })]);
    assert.equal(r.measurable, true);
    assert.ok(r.composite <= 75, 'sharing nothing still costs the sharing component');
    assert.equal(r.health, 'critical');
    assert.ok(r.alerts.includes('leaderboard.alert.infoSharing.critical'));
    const shared = viaHub(loadLeaderboard().LB,
        [goodRun('not_assigned', { deliveries: 'role-specific', shares: 8 })]);
    assert.ok(shared.composite > 75, 'and sharing earns it');
});

test('case 4: one role-divided station anywhere in the run keeps sharing measured', () => {
    // Two devices of one team run: one saw the shared brief throughout, the
    // other a role-divided station (a device that had not read the class
    // record yet, say). A button was on screen, so a zero is evidence.
    const { LB } = loadLeaderboard();
    const r = viaHub(LB, [
        goodRun('not_assigned', { deliveries: 'shared', sessionId: 'device-a' }),
        goodRun('not_assigned', { deliveries: 'role-specific', sessionId: 'device-b' }),
    ]);
    assert.equal(r.measurable, true);
});

test('case 5: the visibility field alone is read too', () => {
    const { LB } = loadLeaderboard();
    assert.equal(viaHub(LB, [goodRun('not_assigned', { deliveries: 'shared', visibilityOnly: true })]).measurable, false);
    assert.equal(LB._shareButtonShown('not_assigned',
        [{ eventType: 'station_content_delivered', data: { contentType: 'shared' } }]), false,
        'and contentType alone, as clients before the visibility field logged it');
});

test('case 6: the student\'s progress page agrees with the hub', () => {
    // getLocalSessionMetrics scores the device's own completed runs.
    const { LB, store } = loadLeaderboard();
    const run = goodRun('not_assigned', { deliveries: 'shared', sessionId: 'sess_local_1' });
    store.set('la_sessions', JSON.stringify(['sess_local_1']));
    store.set('la_session_sess_local_1', JSON.stringify(run));
    const [rec] = LB.getLocalSessionMetrics('Team Alpha');
    assert.ok(rec, 'the local run is read');
    assert.equal(rec.infoSharingMeasurable, false);
    assert.ok(rec.compositeScore > 75, 'the progress page capped it at 75 too (got ' + rec.compositeScore + ')');
});

test('case 7: the LA-summary path reads the same events', () => {
    const { LB } = loadLeaderboard();
    const summary = { teamName: 'Team Alpha', condition: 'not_assigned',
        totalWordsWritten: 140, turnBalance: 1.0, consensusReached: true };
    const shared = goodRun('not_assigned', { deliveries: 'shared' }).events;
    const roleDivided = goodRun('not_assigned', { deliveries: 'role-specific' }).events;
    assert.equal(LB.normalizeMetrics(summary, 'team-alpha', 1, shared).infoSharingMeasurable, false);
    assert.equal(LB.normalizeMetrics(summary, 'team-alpha', 1, roleDivided).infoSharingMeasurable, true);
});

test('case 8: runs with no delivery events, and every arm, score as before', () => {
    const { LB } = loadLeaderboard();
    for (const condition of [undefined, 'not_assigned', 'AR_ASYMMETRIC']) {
        assert.equal(viaHub(loadLeaderboard().LB, [goodRun(condition)]).measurable, true,
            String(condition) + ' with no delivery events stays measurable');
    }
    assert.equal(viaHub(LB, [goodRun('AR_SYMMETRIC')]).measurable, false, 'the symmetric arm as before');
    assert.equal(viaHub(loadLeaderboard().LB, [goodRun('AR_ASYMMETRIC', { deliveries: 'role-specific' })]).measurable, true);
    // The base summary path, with no events handed in, is unchanged too.
    const base = { teamName: 'Team Alpha', totalWordsWritten: 140, turnBalance: 1.0, consensusReached: true };
    assert.equal(LB.normalizeMetrics({ ...base, condition: 'not_assigned' }, 'team-alpha', 1).infoSharingMeasurable, true);
    assert.equal(LB.normalizeMetrics({ ...base, condition: 'AR_SYMMETRIC' }, 'team-alpha', 1).infoSharingMeasurable, false);
});
