/**
 * Mock "Team Alpha" leaked into a real session.
 *
 * ⚠ MOST OF THE FINDING WAS ALREADY FIXED before the test existed. Verified
 * while working it, so the record is accurate rather than optimistic:
 *
 *   part 1 (gate the mock generator behind demo mode) — ALREADY DONE. All
 *     three loadMockData() call sites in leaderboard-ui.js are inside a demo
 *     branch: the student render's `if (demoModeEnabled)`, enableDemoMode(),
 *     and refreshMockData().
 *   part 2 (clear leaderboard keys on sign-out) — ALREADY DONE by an earlier fix's
 *     MARSVET_clearStudentState, whose `marsvet_` prefix sweep removes
 *     `marsvet_leaderboard` and whose PRESERVE list does not spare it.
 *   part 3 (dashboard.js hardcoded roster) — its loadDemoData() runs only on
 *     the "Firebase not configured" path, where no real session can exist.
 *
 * What SURVIVED is the stale-mock cleanup guard:
 *
 *     if (mockLike.length > 0 && mockLike.length === teamIds.length)
 *
 * It only purged when EVERY stored team was a mock — which is exactly what the
 * reported case is not. A database wipe clears the server but NOT localStorage,
 * so the next real session has one real team beside the leftover mocks: the
 * counts differ, the guard fails, and "Team Alpha" renders next to the real
 * team and inflates "Your Standing (Teams 1-2 of 2)".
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
const SRC = resolve(repo, 'ar-app', 'js', 'leaderboard-system.js');

function loadLeaderboard(seed = {}) {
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
    };
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    vm.runInNewContext(readFileSync(SRC, 'utf8'), ctx);
    return { LB: win.LeaderboardSystem, store };
}

// localStorage as a device looks after a demo session: eight `team_<n>` mocks.
const mockTeams = () => {
    const teams = {}, achievements = {};
    for (let i = 1; i <= 8; i++) {
        teams[`team_${i}`] = { teamName: `Team ${i}`, latestScore: 90 - i, sessions: [] };
        achievements[`team_${i}`] = [{ id: 'first_session' }];
    }
    return { teams, achievements };
};

// A real team id as the app actually mints them — long, not `team_<digit>`.
const REAL_ID = 'tm_1753440000000_x9f2a';

const seedWith = (teams, achievements = {}) => ({
    marsvet_leaderboard: JSON.stringify({ teams, achievements }),
});

const storedTeams = (store) =>
    Object.keys(JSON.parse(store.get('marsvet_leaderboard')).teams || {});

test('mocks are purged even when a REAL team sits alongside them', () => {
    // The finding. The fixture is the post-database-wipe state: localStorage
    // kept the mocks, and the real session added one genuine team.
    const mixed = mockTeams();
    mixed.teams[REAL_ID] = { teamName: 'Real Test Team', latestScore: 42, sessions: [] };

    const { LB, store } = loadLeaderboard(seedWith(mixed.teams, mixed.achievements));
    LB.init({ classId: 'c1' });

    const remaining = storedTeams(store);
    assert.deepEqual(remaining, [REAL_ID],
        'every mock must go and the real team must stay');
});

test('the real team\'s own data is untouched by the purge', () => {
    const mixed = mockTeams();
    mixed.teams[REAL_ID] = { teamName: 'Real Test Team', latestScore: 42, sessions: [{ id: 's1' }] };
    mixed.achievements[REAL_ID] = [{ id: 'first_session' }];

    const { LB, store } = loadLeaderboard(seedWith(mixed.teams, mixed.achievements));
    LB.init({ classId: 'c1' });

    const data = JSON.parse(store.get('marsvet_leaderboard'));
    assert.equal(data.teams[REAL_ID].latestScore, 42);
    assert.equal(data.teams[REAL_ID].sessions.length, 1);
    assert.ok(data.achievements[REAL_ID], 'its achievements must survive too');
    assert.equal(data.achievements.team_1, undefined, 'the mocks\' achievements must not');
});

test('the all-mock case still purges (unchanged)', () => {
    // The one case the old guard did handle.
    const m = mockTeams();
    const { LB, store } = loadLeaderboard(seedWith(m.teams, m.achievements));
    LB.init({ classId: 'c1' });
    assert.deepEqual(storedTeams(store), [], 'a device with only mocks ends empty');
});

test('a real-teams-only device is left completely alone', () => {
    // The risk a per-team purge introduces: deleting something real.
    const teams = {
        [REAL_ID]: { teamName: 'Rovers', latestScore: 50, sessions: [] },
        'tm_1753440000001_bb31c': { teamName: 'Falcons', latestScore: 60, sessions: [] },
    };
    const { LB, store } = loadLeaderboard(seedWith(teams));
    LB.init({ classId: 'c1' });
    assert.equal(storedTeams(store).length, 2, 'no real team may be purged');
});

test('demo mode keeps its mock teams', () => {
    // The regression to guard against: the purge must never fire while the
    // teacher is deliberately in demo mode.
    const m = mockTeams();
    const seed = seedWith(m.teams, m.achievements);
    seed.marsvet_demo_mode = 'true';

    const { LB, store } = loadLeaderboard(seed);
    LB.init({ classId: 'c1' });
    assert.equal(storedTeams(store).length, 8, 'demo mode still shows the mock teams');
});

test('the mock signature cannot match a real minted id', () => {
    // Why keying on the id is safe: real ids are long. `team_12` is two digits
    // and must NOT be treated as a mock either — the generator only makes 1-8.
    const teams = {
        team_12: { teamName: 'Not a mock', latestScore: 10, sessions: [] },
        [REAL_ID]: { teamName: 'Rovers', latestScore: 50, sessions: [] },
    };
    const { LB, store } = loadLeaderboard(seedWith(teams));
    LB.init({ classId: 'c1' });
    assert.equal(storedTeams(store).length, 2,
        'only the single-digit team_<n> signature is a mock');
});

test('the mock generator is reachable only from demo paths', () => {
    // The first half of the fix, already in place — pinned so it stays that way.
    const ui = readFileSync(resolve(repo, 'ar-app', 'js', 'leaderboard-ui.js'), 'utf8');
    const calls = ui.split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => line.includes('loadMockData('));
    assert.ok(calls.length >= 3, 'expected the known call sites');
    for (const { i } of calls) {
        const before = ui.split('\n').slice(Math.max(0, i - 12), i + 1).join('\n');
        assert.match(before, /demoMode|DemoMode/,
            `loadMockData at line ${i + 1} must sit under a demo-mode branch`);
    }
});

test('sign-out clears the leaderboard store (the logout sweep covers it)', () => {
    // Part 2, already in place via an earlier fix's helper rather than a second sweep.
    const cfg = readFileSync(resolve(repo, 'ar-app', 'firebase-config.js'), 'utf8');
    const fn = cfg.slice(cfg.indexOf('window.MARSVET_clearStudentState'));
    assert.match(fn, /key\.indexOf\('marsvet_'\) === 0/,
        'the sweep must cover the marsvet_ prefix that marsvet_leaderboard uses');
    const preserve = fn.slice(fn.indexOf('var PRESERVE'), fn.indexOf('opts && opts.preserve'));
    assert.ok(!preserve.includes('marsvet_leaderboard'),
        'and must not spare the leaderboard store');
});
