/**
 * Every AR_SYMMETRIC team sat permanently at "Critical: Almost no
 * information sharing" on the teacher's leaderboard.
 *
 * The "Mark shared with my team" button is built only by
 * renderAsymmetricConditionContent. app.js routes the symmetric arm to
 * renderSymmetricConditionContent, which has no share control, and
 * markPerspectiveShared is gated on isAsymmetric() — so a `cases_info_sharing`
 * event can NEVER be recorded in AR_SYMMETRIC. cases-framework.js already makes
 * the identical point in its own comment, and the fix corrected the same root cause inside
 * calculateInterdependenceScore.
 *
 * The leaderboard still read that architectural zero as evidence:
 *
 *     breakdown.infoSharing < this.normalize(critical.infoSharingEvents, 0, 8)
 *
 * normalize(1, 0, 8) is 12.5 and breakdown.infoSharing is always 0 for the
 * symmetric arm, so the branch was unconditionally taken. Three consequences,
 * all of them visible to a real teacher on every render of the hub's team
 * leaderboard:
 *
 *   1. the Health badge read "Critical" for half the study's classes, from
 *      week 1, however well those teams actually worked;
 *   2. the detail row explained it with an alert about a behaviour the app
 *      never gave those students a way to perform;
 *   3. the one recommendation their teacher ever saw was rec.sharing, which
 *      displaced the recommendation matching their real problem.
 *
 * And compositeScore — the number teams are RANKED by — was capped at 75 for
 * the symmetric arm against 100 for the asymmetric one, an arm-correlated gap
 * on exactly the contrast the symmetry factor exists to test.
 *
 * The gate is taken from the SESSION's own stamped condition, never from
 * ConditionSystem: on the teacher hub that reflects the teacher's device,
 * which has no assignment.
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
 * A team that did everything right: four roles contributing evenly, consensus
 * reached, a full-length report. The ONLY thing it cannot do is press a share
 * button that its arm does not render.
 */
function goodRun(condition, { shares = 0 } = {}) {
    const events = [
        { eventType: 'writing_submission',
          data: { wordCount: 140, professionalVocabRatio: 0.3, locationIndex: 0, pendingSubmissionId: 'p1' } },
        { eventType: 'decision_made', data: { locationIndex: 0, consensusReached: true } },
        { eventType: 'scenario_completion', data: { scenarioId: 'hvac-refrigeration-01' } },
    ];
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
        for (let i = 0; i < 3; i++) {
            events.push({ eventType: 'cases_collaborative_contribution', data: { role } });
        }
    }
    // Spread across roles on purpose: cases_info_sharing is ALSO one of the
    // contribution types the turn-balance Gini is computed from, so piling
    // every share on one role would change turn balance too and stop the two
    // arms being comparable on anything but sharing.
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    for (let i = 0; i < shares; i++) {
        events.push({ eventType: 'cases_info_sharing',
                      data: { role: ROLES[i % ROLES.length], locationIndex: 0 } });
    }
    return { session: { sessionId: 's1', condition, teamName: 'Team Alpha' }, events };
}

/** Derive → breakdown → health, the path the hub actually walks. */
function assess(LB, run) {
    const raw = LB._deriveSessionMetrics(run.session, run.events);
    const breakdown = LB.calculateScoreBreakdown(raw);
    const team = { breakdown, progressDelta: 0, sessionCount: 1 };
    return {
        raw,
        breakdown,
        health: LB.assessTeamHealth(team),
        alerts: LB.getAlertMetrics(team).map((m) => m.key),
        recommendation: LB.getRecommendation(team, LB.assessTeamHealth(team)).key,
        composite: LB.calculateCompositeScore(raw),
    };
}

test('a symmetric team that worked well is not flagged Critical', () => {
    // The finding, in one assertion.
    const LB = loadLeaderboard();
    const r = assess(LB, goodRun('AR_SYMMETRIC'));
    assert.equal(r.health, 'healthy',
        'a symmetric team cannot be Critical for a button its arm never shows');
    assert.ok(!r.alerts.some((k) => k.startsWith('leaderboard.alert.infoSharing')),
        'and it must not be told about information sharing at all: ' + JSON.stringify(r.alerts));
});

test('its teacher gets a recommendation about something it can act on', () => {
    const LB = loadLeaderboard();
    const r = assess(LB, goodRun('AR_SYMMETRIC'));
    assert.notEqual(r.recommendation, 'leaderboard.rec.sharing',
        'rec.sharing displaced every other recommendation for the whole arm');
});

test('the asymmetric arm is still held to it — the gate must not silence a real failure', () => {
    // The risk in any "skip what we cannot measure" fix: skipping too much.
    // An asymmetric team that genuinely shared nothing MUST still be flagged.
    const LB = loadLeaderboard();
    const r = assess(LB, goodRun('AR_ASYMMETRIC', { shares: 0 }));
    assert.equal(r.health, 'critical');
    assert.ok(r.alerts.includes('leaderboard.alert.infoSharing.critical'),
        'a real asymmetric failure still has to reach the teacher');
});

test('an asymmetric team that did share is healthy, as before', () => {
    const LB = loadLeaderboard();
    const r = assess(LB, goodRun('AR_ASYMMETRIC', { shares: 4 }));
    assert.equal(r.health, 'healthy');
    assert.ok(!r.alerts.some((k) => k.startsWith('leaderboard.alert.infoSharing')));
});

test('the two arms are no longer ranked on different ceilings', () => {
    // compositeScore is what teams are ordered by. The symmetric arm topped
    // out at 75 because 25 of its points were unreachable by construction.
    // Matched metrics, so the ONLY difference is the unreachable component.
    const LB = loadLeaderboard();
    const perfect = { wordCount: 150, turnBalance: 1.0, consensusReached: true };
    const sym = LB.calculateCompositeScore(
        { ...perfect, infoSharingEvents: 0, infoSharingMeasurable: false });
    const asym = LB.calculateCompositeScore(
        { ...perfect, infoSharingEvents: 8, infoSharingMeasurable: true });
    assert.equal(sym, asym,
        'a perfect run must score the same in both arms: ' + sym + ' vs ' + asym);
    assert.equal(sym, 100, 'and a perfect run is 100, not 75');
});

test('the OLD ceiling really was 75 — demonstrated', () => {
    // What the arms looked like before, so the gap is on the record rather
    // than asserted. Scoring the unreachable component as a measured 0 is the
    // pre-fix behaviour, and that is what infoSharingMeasurable:true does to
    // a symmetric team's zero.
    const LB = loadLeaderboard();
    const asIfMeasured = LB.calculateCompositeScore({
        wordCount: 150, turnBalance: 1.0, consensusReached: true,
        infoSharingEvents: 0, infoSharingMeasurable: true,
    });
    assert.equal(asIfMeasured, 75);
});

test('end to end through the event pipeline, the arms are comparable', () => {
    // The same claim via _deriveSessionMetrics, the path the hub actually
    // walks, with shares spread across roles so turn balance matches too.
    //
    // NOT exact equality here, and the difference is not a leak. The runs
    // write 140 of a possible 150 words, so the asymmetric team scores 100%
    // on a component the symmetric team does not have and 92% on words, while
    // the symmetric team's score is 92%-of-words scaled up. "Percentage of
    // what the arm could achieve" genuinely differs by about a point when
    // the components differ. What must NOT survive is the 25-point structural
    // cap, so pin the size of the gap rather than pretending it is zero. The
    // exact-equality case is the perfect run above, where both reach 100.
    const LB = loadLeaderboard();
    const sym = assess(LB, goodRun('AR_SYMMETRIC'));
    const asym = assess(LB, goodRun('AR_ASYMMETRIC', { shares: 8 }));
    assert.ok(Math.abs(sym.composite - asym.composite) <= 2,
        'the arms must be within rounding of each other, not 25 points apart: ' +
        sym.composite + ' vs ' + asym.composite);
    assert.ok(sym.composite > 75,
        'and the symmetric ceiling must be lifted off 75 (got ' + sym.composite + ')');
});

test('renormalising does not move an asymmetric or paper score', () => {
    // With all three components applicable the weighting is the identity, so
    // nothing that scored before is rescaled by the change.
    const LB = loadLeaderboard();
    const metrics = { wordCount: 100, turnBalance: 0.8, infoSharingEvents: 4, consensusReached: true };
    assert.equal(LB.calculateCompositeScore(metrics),
                 LB.calculateCompositeScore({ ...metrics, infoSharingMeasurable: true }));
});

test('an unresolved arm stays measurable, so nothing legacy changes', () => {
    // Sessions written before the arm was stamped, and 'not_assigned' runs,
    // must behave exactly as they did.
    const LB = loadLeaderboard();
    for (const condition of ['not_assigned', undefined, 'PAPER_SYMMETRIC']) {
        const raw = LB._deriveSessionMetrics({ sessionId: 's', condition }, []);
        assert.equal(raw.infoSharingMeasurable, true,
            'condition ' + String(condition) + ' must not be treated as unmeasurable');
    }
});

test('the arm test is exact, not a substring match', () => {
    // 'AR_ASYMMETRIC' CONTAINS 'SYMMETRIC'. The sibling exporter records the
    // exact trap; an includes() here would silence the asymmetric arm too.
    const LB = loadLeaderboard();
    const asym = LB._deriveSessionMetrics({ sessionId: 's', condition: 'AR_ASYMMETRIC' }, []);
    assert.equal(asym.infoSharingMeasurable, true);
    const sym = LB._deriveSessionMetrics({ sessionId: 's', condition: 'AR_SYMMETRIC' }, []);
    assert.equal(sym.infoSharingMeasurable, false);
});

test('a cached breakdown from before this change behaves as it did', () => {
    // Published snapshots hold breakdowns with no infoSharingMeasurable key.
    // Absent must mean measurable, or an old snapshot would silently lose its
    // alerts.
    const LB = loadLeaderboard();
    const team = { breakdown: { turnBalanceRaw: 0.9, infoSharing: 0, consensusReached: true },
                   progressDelta: 0, sessionCount: 1 };
    assert.equal(LB.assessTeamHealth(team), 'critical');
    assert.ok(LB.getAlertMetrics(team).some((m) => m.key === 'leaderboard.alert.infoSharing.critical'));
});
