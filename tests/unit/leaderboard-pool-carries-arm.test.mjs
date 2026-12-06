/**
 * An earlier fix's symmetric-arm fix never reached the teacher's actual hub.
 *
 * The fix stopped the AR_SYMMETRIC arm being punished for a share button its
 * students are never shown: `_deriveSessionMetrics` reads the SESSION's own
 * stamped arm and marks info sharing unmeasurable, so the composite is
 * renormalised and the health thresholds skip the component.
 *
 * But every real teacher surface reaches that function through
 * `_aggregateTeamsFromSessions`, which pools one team-run's device sessions
 * and then scores the pool through a SYNTHETIC session:
 *
 *     const sessionLike = { scenarioId: pool.scenarioId, startTime: ... };
 *     const rawMetrics = this._deriveSessionMetrics(sessionLike, pool.events);
 *
 * `condition` was never copied onto the pool, so the gate saw `undefined`,
 * `undefined !== 'AR_SYMMETRIC'` was true, and the arm was scored as if
 * sharing had been measured and found absent. An earlier fix's pin test called
 * `_deriveSessionMetrics` directly and so never saw it: on the wrapper the
 * hub, `generateHealthAlerts` and the world-readable `publishClassSnapshots`
 * standings all walk, a perfect symmetric run came out compositeScore 72,
 * health 'critical', alert 'leaderboard.alert.infoSharing.critical' and
 * recommendation 'leaderboard.rec.sharing' — the exact three consequences the arm-aware pool
 * exists to remove — against 97 and 'healthy' for the asymmetric arm.
 *
 * `normalizeMetrics` had the mirror of the same gap: it reads
 * `laData.infoSharingMeasurable`, a field `LA.getSessionSummary()` never
 * emits (it emits `condition`), so the LA-summary entry point behind
 * `getTeamMetrics` — the hub's team-comparison panel — defaulted every
 * symmetric team back to measurable too.
 *
 * The arm now travels with the pool. Only a RESOLVED arm counts (la-module
 * stamps 'not_assigned' when there is none) and only a unanimous one, so a
 * pool whose devices disagree stays measurable — an earlier fix's rule that an
 * unresolved arm behaves exactly as it did, and that a genuine asymmetric
 * failure still reaches the teacher.
 *
 * Fails against the unmodified tree: cases 1, 2, 3, 6 and 8 (5 of 9).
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
    return win.LeaderboardSystem;
}

/**
 * An earlier fix's own fixture, as a Firestore feed entry: a team that did everything
 * right — four roles contributing evenly, consensus reached, a 140-word
 * report — plus the completion event the pool's completed-session gate requires. `sessionId`
 * distinguishes the DEVICES of one team-run; they pool on scenarioId.
 */
function goodRun(condition, { shares = 0, sessionId = 's1' } = {}) {
    const events = [
        { eventId: sessionId + '-w', eventType: 'writing_submission',
          data: { wordCount: 140, professionalVocabRatio: 0.3, locationIndex: 0, pendingSubmissionId: 'p1' } },
        { eventId: sessionId + '-d', eventType: 'decision_made',
          data: { locationIndex: 0, consensusReached: true } },
        { eventId: sessionId + '-c', eventType: 'scenario_completion',
          data: { scenarioId: 'hvac-refrigeration-01' } },
    ];
    let n = 0;
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
        for (let i = 0; i < 3; i++) {
            events.push({ eventId: sessionId + '-t' + (n++),
                          eventType: 'cases_collaborative_contribution', data: { role } });
        }
    }
    // Spread across roles on purpose: cases_info_sharing is also
    // a turn-balance contribution, so piling shares on one role would move
    // turn balance too and stop the two arms being comparable on sharing.
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    for (let i = 0; i < shares; i++) {
        events.push({ eventId: sessionId + '-s' + i, eventType: 'cases_info_sharing',
                      data: { role: ROLES[i % ROLES.length], locationIndex: 0 } });
    }
    return {
        session: {
            sessionId, condition, teamName: 'Team Alpha',
            scenarioId: 'hvac-refrigeration-01',
            startTime: '2026-03-02T10:00:00.000Z'
        },
        events
    };
}

/**
 * The path the teacher hub really walks: pool the class's session feed,
 * process it into leaderboard entries, then read health off the entry.
 * `classNameOverride: null` is publishClassSnapshots' call shape; getAllTeams
 * omits it and the module's className defaults to null, so both are unscoped.
 */
function viaHub(LB, runs, classNameOverride = null) {
    const teams = LB.processTeamsForLeaderboard(
        LB._aggregateTeamsFromSessions(runs, classNameOverride));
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

test('case 1: the pooled run is scored with the arm it was run under', () => {
    // The finding, in one assertion: the synthetic session must carry the arm.
    const LB = loadLeaderboard();
    const r = viaHub(LB, [goodRun('AR_SYMMETRIC')]);
    assert.equal(r.measurable, false,
        'the hub path lost session.condition, so the symmetric arm was scored ' +
        'as if its unreachable share button had been measured and not pressed');
});

test('case 2: a symmetric team that worked well is not Critical on the hub', () => {
    const LB = loadLeaderboard();
    const r = viaHub(LB, [goodRun('AR_SYMMETRIC')]);
    assert.equal(r.health, 'healthy',
        'a symmetric team cannot be Critical for a button its arm never shows');
    assert.ok(!r.alerts.some((k) => k.startsWith('leaderboard.alert.infoSharing')),
        'and it must not be told about information sharing at all: ' + JSON.stringify(r.alerts));
    assert.notEqual(r.recommendation, 'leaderboard.rec.sharing',
        'rec.sharing displaced every other recommendation for the whole arm');
});

test('case 3: the two arms are not ranked on different ceilings on the hub', () => {
    // compositeScore is what teams are ORDERED by, and publishClassSnapshots
    // pushes that order to students. 72 vs 97 was the arm-correlated gap.
    const LB = loadLeaderboard();
    const sym = viaHub(LB, [goodRun('AR_SYMMETRIC')]);
    const asym = viaHub(LB, [goodRun('AR_ASYMMETRIC', { shares: 8 })]);
    assert.ok(Math.abs(sym.composite - asym.composite) <= 2,
        'the arms must be within rounding of each other, not 25 points apart: ' +
        sym.composite + ' vs ' + asym.composite);
    assert.ok(sym.composite > 75,
        'and the symmetric ceiling must be lifted off 75 (got ' + sym.composite + ')');
});

test('case 4: a real asymmetric failure still reaches the teacher', () => {
    // The risk in any "skip what we cannot measure" fix is skipping too much.
    const LB = loadLeaderboard();
    const r = viaHub(LB, [goodRun('AR_ASYMMETRIC', { shares: 0 })]);
    assert.equal(r.health, 'critical');
    assert.ok(r.alerts.includes('leaderboard.alert.infoSharing.critical'),
        'an asymmetric team that genuinely shared nothing must still be flagged');
});

test('case 5: an unresolved arm stays measurable, so nothing legacy moves', () => {
    // Sessions written before the arm was stamped, and la-module's explicit
    // 'not_assigned', must behave exactly as they did before the fix.
    const LB = loadLeaderboard();
    for (const condition of [undefined, 'not_assigned']) {
        const r = viaHub(LB, [goodRun(condition)]);
        assert.equal(r.measurable, true,
            'condition ' + String(condition) + ' must not be read as unmeasurable');
        assert.equal(r.health, 'critical',
            'and its alerts are unchanged: ' + JSON.stringify(r.alerts));
    }
});

test('case 6: one team-run pooled from several devices keeps the arm', () => {
    // A pool is every DEVICE session of one team-run. A teammate whose device
    // never resolved the arm must not drag the whole run back to measurable.
    const LB = loadLeaderboard();
    const r = viaHub(LB, [
        goodRun('AR_SYMMETRIC', { sessionId: 'device-a' }),
        goodRun('not_assigned', { sessionId: 'device-b' }),
    ]);
    assert.equal(r.measurable, false);
    assert.equal(r.health, 'healthy');
});

test('case 7: devices that disagree on a RESOLVED arm stay measurable', () => {
    // Unanimity, not first-wins: if any device of the run really was
    // asymmetric, sharing was possible for someone, so the pre-fix default
    // (measurable) holds rather than silencing the alert for the whole run.
    const LB = loadLeaderboard();
    const r = viaHub(LB, [
        goodRun('AR_SYMMETRIC', { sessionId: 'device-a' }),
        goodRun('AR_ASYMMETRIC', { sessionId: 'device-b' }),
    ]);
    assert.equal(r.measurable, true);
});

test('case 8: the LA-summary entry point reads the arm too', () => {
    // getTeamMetrics → normalizeMetrics is fed LA.getSessionSummary(), which
    // emits `condition` and never `infoSharingMeasurable`.
    const LB = loadLeaderboard();
    const summary = {
        teamName: 'Team Alpha', condition: 'AR_SYMMETRIC',
        totalWordsWritten: 140, turnBalance: 1.0, consensusReached: true,
    };
    const m = LB.normalizeMetrics(summary, 'team-alpha', 1);
    assert.equal(m.infoSharingMeasurable, false);
    assert.equal(LB.assessTeamHealth({ breakdown: m.breakdown, progressDelta: 0, sessionCount: 1 }),
        'healthy', 'the comparison panel showed the same false Critical the arm-aware pool removed');
});

test('case 9: normalizeMetrics leaves every other arm exactly as it was', () => {
    const LB = loadLeaderboard();
    const base = { teamName: 'Team Alpha', totalWordsWritten: 140, turnBalance: 1.0, consensusReached: true };
    for (const condition of ['AR_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned', undefined]) {
        const m = LB.normalizeMetrics({ ...base, condition }, 'team-alpha', 1);
        assert.equal(m.infoSharingMeasurable, true,
            'condition ' + String(condition) + ' must stay measurable');
    }
    // An explicit false from a caller still wins, as it did before.
    assert.equal(
        LB.normalizeMetrics({ ...base, infoSharingMeasurable: false }, 'team-alpha', 1)
            .infoSharingMeasurable, false);
});
