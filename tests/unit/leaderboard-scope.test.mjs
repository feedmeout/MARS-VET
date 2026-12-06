/**
 * LeaderboardSystem class-scoping tests.
 *
 * The real-mode session feed (FirebaseService.getAllSessionsWithEvents) is
 * scoped to the TEACHER, not to a single class — so a teacher with several
 * classes would otherwise see every class's teams pooled into one board.
 * Sessions are stamped with a `className`, and the leaderboard now filters its
 * aggregation by the selected class. The tests pin that behaviour.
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

const sessions = [
    { session: { teamName: 'Team A', className: 'Class X', startTime: '2026-01-01T10:00:00Z' }, events: [] },
    { session: { teamName: 'Team B', className: 'Class X', startTime: '2026-01-01T11:00:00Z' }, events: [] },
    { session: { teamName: 'Team C', className: 'Class Y', startTime: '2026-01-01T12:00:00Z' }, events: [] },
    { session: { teamName: 'Team D', className: null, startTime: '2026-01-01T13:00:00Z' }, events: [] },
];

const names = (teams) => teams.map((t) => t.teamName).sort().join(',');

test('no class selected → all teams aggregate (unchanged behaviour)', () => {
    const LB = loadLeaderboard();
    LB.className = null;
    const teams = LB._aggregateTeamsFromSessions(sessions);
    assert.equal(teams.length, 4);
    assert.equal(names(teams), 'Team A,Team B,Team C,Team D');
});

test('a selected class scopes the board to that class only', () => {
    const LB = loadLeaderboard();
    LB.className = 'Class X';
    const teams = LB._aggregateTeamsFromSessions(sessions);
    assert.equal(names(teams), 'Team A,Team B');
    // other classes (and unstamped legacy sessions) are excluded
    assert.ok(!teams.some((t) => t.teamName === 'Team C'));
    assert.ok(!teams.some((t) => t.teamName === 'Team D'));
});

test('init() stores the className passed by the hub', () => {
    const LB = loadLeaderboard();
    LB.init({ classId: 'C01', className: 'Class X' });
    assert.equal(LB.className, 'Class X');
    LB.init({ classId: 'default-class' });
    assert.equal(LB.className, null);
});
