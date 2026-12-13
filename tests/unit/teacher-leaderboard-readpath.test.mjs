/**
 * The teacher leaderboard read empty while the student one showed
 * real data.
 *
 * Not a rendering bug, and not a data bug. LeaderboardSystem.getAllTeams()
 * aggregates real standings through FirebaseService.getAllSessionsWithEvents()
 * — and hub.html, which hosts the teacher leaderboard, never loaded that
 * script. With window.FirebaseService undefined, getAllTeams skipped its real
 * branch entirely and fell back to:
 *
 *   localStorage            — a teacher's device holds no student sessions
 *   published class snapshot — absent until someone opens the LA dashboard
 *
 * So the teacher saw "No session data", while a student — whose own device
 * DOES hold local evidence of their sessions — saw standings. Same function,
 * different surface, opposite outcome.
 *
 * The fix is the script include, which is the read path: the analytics
 * dashboard has always loaded it. Deliberately NOT a fallback that fabricates
 * data — that is a recorded project decision, and the tests below pin that an absent
 * or empty service still yields an honest empty result.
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

function loadLeaderboard({ sessions = null, seed = {}, throws = false } = {}) {
    const win = {};
    const store = new Map(Object.entries(seed));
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
        setTimeout, clearTimeout, Promise,
    };
    // `sessions === null` models the surface WITHOUT the service — the hub
    // before the fix, and the student progress page still.
    if (throws) {
        win.FirebaseService = {
            getAllSessionsWithEvents: async () => { throw new Error('offline'); },
        };
    } else if (sessions !== null) {
        win.FirebaseService = { getAllSessionsWithEvents: async () => sessions };
    }
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    vm.runInNewContext(read('ar-app/js/leaderboard-system.js'), ctx);
    const LB = win.LeaderboardSystem;
    // Network-touching helpers the aggregation path calls opportunistically.
    LB.primeTeamSubmissionTruth = async () => ({});
    LB.fetchPublishedClassTeams = async () => [];
    return LB;
}

const sess = (teamName, over = {}) => ({
    session: {
        teamName, className: 'Class X', scenarioId: 'hvac-1',
        startTime: '2026-07-25T10:00:00Z', ...over,
    },
    events: [{ eventType: 'writing_submission', data: { locationIndex: 0, wordCount: 90 } }],
});

test('with the service present the teacher gets the real teams', () => {
    // What hub.html could not do before: aggregate the class from sessions.
    const LB = loadLeaderboard({ sessions: [sess('Rovers'), sess('Falcons')] });
    return LB.getAllTeams().then((teams) => {
        assert.ok(teams.length >= 2, `expected the real teams, got ${teams.length}`);
        const names = teams.map(t => t.teamName || t.id).join(',');
        assert.match(names, /Rovers/);
        assert.match(names, /Falcons/);
    });
});

test('without the service it falls back — and stays EMPTY, not invented', () => {
    // The bug's state. The point of pinning it: the fix must come from
    // loading the service, never from a fallback that fabricates standings.
    const LB = loadLeaderboard({ sessions: null });
    return LB.getAllTeams().then((teams) => {
        assert.equal(teams.length, 0,
            'no service and no local evidence must yield an honest empty result');
    });
});

test('an empty class still reports empty with the service present', () => {
    // The negative case: adding the service must not conjure
    // teams where there are none.
    const LB = loadLeaderboard({ sessions: [] });
    return LB.getAllTeams().then((teams) => {
        assert.equal(teams.length, 0, 'an empty session set is an empty leaderboard');
    });
});

test('a failing service degrades to empty rather than throwing', () => {
    // A teacher on a flaky connection must see an empty state, not a crash —
    // renderTeacherDashboard would otherwise land in its .catch and show
    // "Failed to load leaderboard" for what is really just no data yet.
    const LB = loadLeaderboard({ throws: true });
    return LB.getAllTeams().then((teams) => {
        assert.ok(Array.isArray(teams), 'always an array, never a rejection');
        assert.equal(teams.length, 0, 'and empty rather than invented');
    });
});

test('demo mode is untouched by the service being present', () => {
    // Demo must stay strictly localStorage-backed, or Exit Demo looks broken
    // as Firebase-sourced teams keep rendering (the reason for that guard).
    const teams = {};
    for (let i = 1; i <= 3; i++) {
        teams[`team_${i}`] = { teamName: `Mock ${i}`, latestScore: 80, sessions: [] };
    }
    const LB = loadLeaderboard({
        sessions: [sess('Real Team')],
        seed: {
            marsvet_demo_mode: 'true',
            marsvet_leaderboard: JSON.stringify({ teams, achievements: {} }),
        },
    });
    return LB.getAllTeams().then((out) => {
        const names = out.map(t => t.teamName || t.id).join(',');
        assert.ok(!/Real Team/.test(names),
            'real Firebase teams must not leak into the demo display');
        assert.equal(out.length, 3, 'demo shows exactly its mock teams');
    });
});

test('hub.html loads the service BEFORE the leaderboard system', () => {
    // Order matters — leaderboard-system.js reads window.FirebaseService.
    const hub = read('ar-app/hub.html');
    const svc = hub.indexOf('analytics/firebase-service.js');
    const sys = hub.indexOf('js/leaderboard-system.js');
    assert.notEqual(svc, -1, 'the hub must load firebase-service.js');
    assert.notEqual(sys, -1, 'and the leaderboard system');
    assert.ok(svc < sys, 'the service must be loaded first');
});

test('the student progress page still does NOT load the service', () => {
    // Students are denied sessions/events by firestore.rules — they read the
    // teacher-published class snapshot instead. Loading the service there
    // would only add a query that is denied by design.
    const sp = read('ar-app/student-progress.html');
    assert.ok(!sp.includes('firebase-service.js'),
        'the student surface keeps the published-snapshot path');
});
