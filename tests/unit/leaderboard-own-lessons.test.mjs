/**
 * A class's standings hold the teams of that class's teacher only.
 *
 * An admin reads every teacher's lessons (firestore.rules), and the hub's
 * Team Leaderboard and the standings published to students grouped them by
 * class name. Two teachers can both have a "Tourism B2" with a "Team Apollo"
 * (the team names come from one short list), so an admin who teaches saw the
 * other teacher's teams and scores in their own class, and their students
 * read them. _ownLessons now keeps the signed-in teacher's lessons, and those
 * with no teacher stamp.
 *
 * Without the fix cases 1 and 2 fail.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LBS = readSource(resolve(here, '..', '..', 'ar-app/js/leaderboard-system.js'), 'utf8');

const run = (teacherUid, teamName, wordCount) => ({
    session: { sessionId: `${teacherUid}-${teamName}`, teamName, teamId: 'T001', className: 'Tourism B2', teacherUid,
        scenarioId: 'tourism-02', startTime: '2026-12-01T09:00:00Z', condition: 'AR_ASYMMETRIC' },
    events: [{ eventId: `e-${teacherUid}-${teamName}`, eventType: 'writing_submission', timestamp: '2026-12-01T09:20:00Z',
        data: { locationIndex: 0, wordCount } }],
});
const FEED = [run('admin', 'Team Apollo', 150), run('other', 'Team Apollo', 20), run('other', 'Team Titan', 20),
    run(null, 'Team Orion', 150)];

/** The real engine, signed in as an admin; `writes` collects what it publishes. */
function engine() {
    const writes = [];
    const empty = { exists: false, empty: true, docs: [], data: () => ({}) };
    const ref = (path) => ({
        get: async () => empty, set: async (d) => { writes.push([path, d]); },
        where: () => ref(path), doc: (id) => ref(`${path}/${id}`),
    });
    const ls = { getItem: () => null, setItem() {}, removeItem() {} };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, addEventListener() {}, localStorage: ls,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, querySelector: () => null },
        sessionStorage: ls, setTimeout, clearTimeout,
        firebase: { apps: [{}], firestore: () => ({ collection: (n) => ref(n) }),
            auth: () => ({ currentUser: { uid: 'admin', isAnonymous: false } }) },
        FirebaseService: { getAllSessionsWithEvents: async () => FEED },
        MarsErasure: { keep: (d) => d },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(LBS + '\n;window.LeaderboardSystem = LeaderboardSystem;', ctx);
    const LB = ctx.window.LeaderboardSystem;
    LB.primeTeamSubmissionTruth = async () => {};
    return { LB, writes };
}
const words = (teams) => Object.fromEntries(Array.from(teams, (t) => [t.teamName, t.breakdown.wordCount]));

test('case 1: the hub shows an admin the teams of their own class', async () => {
    const { LB } = engine();
    LB.className = 'Tourism B2';
    assert.deepEqual(words(await LB.getAllTeams()), { 'Team Apollo': 100, 'Team Orion': 100 });
});

test('case 2: the standings an admin publishes hold their own class only', async () => {
    const { LB, writes } = engine();
    assert.equal(await LB.publishClassSnapshots(FEED), true);
    const boards = writes.filter(([path]) => path.startsWith('classLeaderboards/'));
    assert.deepEqual(boards.map(([path]) => path), ['classLeaderboards/admin__Tourism B2']);
    assert.deepEqual(words(boards[0][1].teams), { 'Team Apollo': 100, 'Team Orion': 100 });
});

test('case 3: with no class chosen every lesson read still counts', async () => {
    const { LB } = engine();
    assert.ok('Team Titan' in words(await LB.getAllTeams()));
});
