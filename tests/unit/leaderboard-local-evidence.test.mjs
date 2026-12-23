/**
 * LeaderboardSystem local completed-session evidence tests.
 *
 * The student progress page has no Firestore access, so its Standings tab,
 * header KPIs and Growth bars all derive from the SAME local evidence: the
 * analytics session logs recorded on the device, restricted to sessions that
 * contain a scenario_completion event. The tests pin:
 *   - completed sessions surface in getAllTeams()/hasTeamData() (the
 *     "Standings always empty" bug: the store was never written by the app);
 *   - per-session metrics derive from the actual submitted work
 *     (writing_submission word counts, cases_info_integration_validation
 *     scores) so a gibberish run floors near zero;
 *   - the user-content word fallback from marsvet-responses covers sessions
 *     whose final writing_submission never landed (30s pending window);
 *   - hasUntrackedCompletions() distinguishes "completed but untracked"
 *     (guest mode) from "nothing completed".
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

function loadLeaderboardWithStore(seed = {}) {
    const code = readFileSync(SRC, 'utf8');
    const win = {};
    const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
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

function loadLeaderboard(seed = {}) {
    return loadLeaderboardWithStore(seed).LB;
}

const TEAM = 'Test Team (MARS-1234)';

/** A completed session blob in the exact shape la-module.js persists. */
function sessionBlob({ sessionId, scenarioId, words = 0, integration = null, completed = true }) {
    const events = [];
    if (words > 0) {
        events.push({ eventType: 'writing_submission', data: { wordCount: words, professionalVocabRatio: 0.2 } });
    }
    if (integration !== null) {
        events.push({ eventType: 'cases_info_integration_validation', data: { score: integration } });
    }
    events.push({ eventType: 'location_consensus', data: { consensus_reached: true } });
    if (completed) {
        events.push({ eventType: 'scenario_completion', data: { scenarioId } });
    }
    return {
        session: { sessionId, scenarioId, teamName: TEAM, startTime: '2026-06-29T10:00:00Z' },
        events,
    };
}

test('a completed local session surfaces in hasTeamData + getAllTeams (empty store)', async () => {
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'hvac-refrigeration-01', words: 42, integration: 0.8 }),
    });
    assert.equal(LB.hasTeamData(TEAM), true);
    const teams = await LB.getAllTeams();
    assert.equal(teams.length, 1);
    assert.equal(teams[0].teamName, TEAM);
    assert.equal(teams[0].sessionCount, 1);
    assert.ok(teams[0].compositeScore > 0);
});

test('a session without scenario_completion does NOT count as evidence', async () => {
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'hvac-refrigeration-01', words: 42, completed: false }),
    });
    assert.equal(LB.hasTeamData(TEAM), false);
    const teams = await LB.getAllTeams();
    assert.equal(teams.length, 0);
});

test('Undo after the completion screen takes the story and its draft words out of Progress', () => {
    const story = 'hvac-refrigeration-01';
    const { LB, store } = loadLeaderboardWithStore({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: story, words: 4 }),
        'marsvet-responses': { [story]: { [story + '-loc1']: 'two more' } },
        'marsvet-completed-scenarios': [story]
    });
    assert.equal(LB.getLocalSessionMetrics(TEAM).length, 1);
    // The Recorder can be away for Undo. Only the local completion list changes on return.
    store.set('marsvet-completed-scenarios', '[]');
    assert.equal(LB.getLocalSessionMetrics(TEAM).length, 0);
    assert.equal(LB.hasTeamData(TEAM), false);
    store.set('marsvet-completed-scenarios', JSON.stringify([story]));
    assert.equal(LB.getLocalSessionMetrics(TEAM).length, 1);
});

test('per-session metrics read the persisted submission evidence', () => {
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'tourism-01', words: 95, integration: 0.75 }),
    });
    const recs = LB.getLocalSessionMetrics(TEAM);
    assert.equal(recs.length, 1);
    assert.equal(recs[0].scenarioId, 'tourism-01');
    assert.equal(recs[0].wordCount, 95);
    assert.equal(recs[0].integrationScore, 75); // 0–1 event score → 0–100
    assert.equal(recs[0].consensusReached, true);
});

test('gibberish run: zero integration score floors quality evidence near zero', () => {
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'hvac-refrigeration-01', words: 30, integration: 0 }),
    });
    const recs = LB.getLocalSessionMetrics(TEAM);
    assert.equal(recs[0].integrationScore, 0);
    // Words are still reported truthfully (they WERE typed) …
    assert.equal(recs[0].wordCount, 30);
    // … but the words component of the composite is tiny (normalize 30 in
    // the 20–150 band at 35% weight ≈ 2–3 points; consensus bonus aside).
    assert.ok(recs[0].compositeScore <= 25, `composite ${recs[0].compositeScore} should be low`);
});

test('word fallback: no writing_submission event → user-content words from the responses store', () => {
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'hvac-refrigeration-01', words: 0 }),
        'marsvet-responses': {
            'hvac-refrigeration-01': {
                // Structured template: only field values are user content.
                'hvac-refrigeration-01-loc0': 'RECOMMENDED: alpha beta CHAIN OF EVENTS: gamma',
                'hvac-refrigeration-01-loc0__structured': { fields: ['alpha beta', 'gamma delta'], checks: [true] },
                // Plain textarea location: all of it is user content.
                'hvac-refrigeration-01-loc1': 'five words typed right here',
            },
        },
    });
    const recs = LB.getLocalSessionMetrics(TEAM);
    // 4 structured user words + 5 textarea words
    assert.equal(recs[0].wordCount, 9);
});

test('info sharing counts cases_info_sharing events, not generic role actions', () => {
    const blob = sessionBlob({ sessionId: 's1', scenarioId: 'tourism-01', words: 50 });
    blob.events.push(
        { eventType: 'cases_info_sharing', data: { role: 'navigator' } },
        { eventType: 'cases_info_sharing', data: { role: 'critic' } },
        { eventType: 'collaborative_action', data: { role: 'narrator' } },
    );
    const LB = loadLeaderboard({ la_sessions: ['s1'], la_session_s1: blob });
    const recs = LB.getLocalSessionMetrics(TEAM);
    assert.equal(recs[0].infoSharingEvents, 2);
});

test('hasUntrackedCompletions: done markers without analytics evidence', () => {
    const untracked = loadLeaderboard({ 'marsvet-completed-scenarios': ['hvac-refrigeration-01'] });
    assert.equal(untracked.hasUntrackedCompletions(), true);

    const tracked = loadLeaderboard({
        'marsvet-completed-scenarios': ['hvac-refrigeration-01'],
        la_sessions: ['s1'],
        la_session_s1: sessionBlob({ sessionId: 's1', scenarioId: 'hvac-refrigeration-01', words: 40 }),
    });
    assert.equal(tracked.hasUntrackedCompletions(), false);

    const nothing = loadLeaderboard({});
    assert.equal(nothing.hasUntrackedCompletions(), false);
});

test('local sessions merge into stored teams without duplicating the same session key', async () => {
    const blob = sessionBlob({ sessionId: 's1', scenarioId: 'tourism-01', words: 60 });
    // Sessions are pooled per team RUN (scenarioId) on both sides now —
    // _aggregateTeamsFromSessions keys one entry per scenario so the
    // team-level metrics (turn balance across roles, teammates' info
    // sharing) can be derived from the whole team's pooled events instead
    // of one device's page-session.
    const key = blob.session.scenarioId;
    const LB = loadLeaderboard({
        la_sessions: ['s1'],
        la_session_s1: blob,
        marsvet_leaderboard: {
            teams: {
                [TEAM]: {
                    teamName: TEAM,
                    sessions: { [key]: { sessionId: key, compositeScore: 50, breakdown: {}, timestamp: key } },
                },
            },
            achievements: {}, preferences: {},
        },
    });
    const teams = await LB.getAllTeams();
    assert.equal(teams.length, 1);
    assert.equal(teams[0].sessionCount, 1); // deduped, not 2
});

test('weekly snapshot never caches (or serves) an empty result', async () => {
    const { LB, store } = loadLeaderboardWithStore({});
    LB.init({});
    const empty = await LB.getWeeklySnapshot(TEAM);
    assert.equal(empty.leaderboardData.currentTeam, null);
    // Now the team completes a session IN THE SAME storage → the next
    // snapshot must see it (the empty result above must not have been
    // pinned for the rest of the ISO week).
    const blob = sessionBlob({ sessionId: 's1', scenarioId: 'tourism-01', words: 80, integration: 0.9 });
    store.set('la_sessions', JSON.stringify(['s1']));
    store.set('la_session_s1', JSON.stringify(blob));
    const snap = await LB.getWeeklySnapshot(TEAM);
    assert.ok(snap.leaderboardData.currentTeam, 'completed session must appear in the snapshot');
    assert.equal(snap.leaderboardData.currentTeam.sessionCount, 1);
});
