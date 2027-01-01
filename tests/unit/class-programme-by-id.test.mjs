/**
 * A class's standings count its whole programme, and nobody else's.
 *
 * The teacher's board read the sessions with the class's name of today, so a
 * renamed class showed only the lessons since. The standings that students
 * read were made from the newest 500 sessions of the whole account: a class of
 * 28 makes 28 a lesson, so with three classes the first weeks fell out after
 * six (one team showed 3 of its 6 runs), and a new class with a deleted
 * class's name was published with the old one's teams in it.
 *
 * A session carries the id of its team's class. The id survives a rename and
 * no later class of the teacher gets it, though every teacher's first class is
 * C01. The board reads the class by its id. The publisher adds, for a class
 * with something new since this device last published it, the class's sessions
 * from before the 500 (FirebaseService.getEarlierSessions).
 *
 * Both files run here as they ship, over a Firestore that filters, orders,
 * limits and counts what it hands out.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';
import { school, threeClasses, firestoreOf } from './school.mjs';

/** A teacher's page over that school. `device` is what the browser keeps. */
function page(s, { uid = 'me', isAdmin = false, device = new Map(), fail = null } = {}) {
    const { db, reads, writes } = firestoreOf(s, { fail });
    const storage = { getItem: (k) => (device.has(k) ? device.get(k) : null), setItem: (k, v) => device.set(k, v), removeItem: (k) => device.delete(k) };
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout, clearTimeout, addEventListener() {},
        localStorage: storage, sessionStorage: { getItem: () => null }, IS_FIREBASE_CONFIGURED: false,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, querySelector: () => null },
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid, isAnonymous: false } }) },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const file of ['analytics/erasure-filter.js', 'analytics/firebase-service.js', 'js/leaderboard-system.js']) {
        vm.runInContext(repoSource('ar-app/' + file), ctx);
    }
    vm.runInContext('this.__S = FirebaseService; window.LeaderboardSystem = LeaderboardSystem;', ctx);
    const svc = ctx.FirebaseService = new ctx.__S();
    svc.db = db;
    svc.resolveTeacherScope = async () => ({ uid, isAdmin });
    const LB = ctx.LeaderboardSystem;
    LB.primeTeamSubmissionTruth = async () => {};
    return {
        reads, writes, device, svc, LB,
        /** The hub's Team Leaderboard of a class. */
        board: async (specId, className) => {
            LB.init({ classId: specId, className });
            return runs(await LB.getAllTeams());
        },
        /** Opening the analytics page: the newest 500, and what it publishes from them. */
        open: async () => LB.publishClassSnapshots(await svc.getAllSessionsWithEvents(500)),
    };
}
const runs = (teams) => Object.fromEntries(Array.from(teams, (t) => [t.teamName, t.sessionCount]));
const published = (s, id) => runs(s.docs.classLeaderboards.get(id).teams);
const all = (prefix, n, teams = 7) => Object.fromEntries(Array.from({ length: teams }, (_, i) => [`${prefix} Team ${i + 1}`, n]));

test('the teacher\'s board of a renamed class counts the lessons before the rename', async () => {
    const s = school();
    s.classes('me', ['C01', '3A morning'], ['C02', '3A']);
    for (const w of [1, 2, 3]) s.lesson(w, 'C01', '3A');
    for (const w of [4, 5]) s.lesson(w, 'C01', '3A morning');
    s.lesson(5, 'C02', '3A');          // a newer class took the old name
    const p = page(s);
    assert.deepEqual(await p.board('C01', '3A morning'), all('C01', 5));
    assert.deepEqual(await p.board('C02', '3A'), all('C02', 1), 'and the newer class has its own lesson only');
});

test('a new class with a deleted class\'s name starts empty, on the teacher\'s board and in the published standings', async () => {
    const s = school();
    s.classes('me', ['C02', '3A']);    // C01, also "3A", was deleted
    for (const w of [1, 2, 3]) s.lesson(w, 'C01', '3A');
    const p = page(s);
    assert.deepEqual(await p.board('C02', '3A'), {});
    s.lesson(4, 'C02', '3A');
    assert.deepEqual(await p.board('C02', '3A'), all('C02', 1));
    await p.open();
    assert.deepEqual(published(s, 'me__3A'), all('C02', 1));
});

test('the published standings of a deleted class go, and do not come back for the next class with its name', async () => {
    const s = school();
    s.classes('me', ['C01', '3A'], ['C02', '3B']);
    s.docs.paperProgress.set('me__C09', { teacherUid: 'me', classId: 'C09', className: 'Paper', weeks: { W1: { x: { att: true } } } });
    s.docs.teams.set('p1', { classId: 'C09', createdBy: 'me', teamName: 'Paper Team', condition: 'PAPER_SYMMETRIC', students: [{ id: 'x' }] });
    for (const w of [1, 2]) { s.lesson(w, 'C01', '3A'); s.lesson(w, 'C02', '3B'); }
    const p = page(s);
    await p.open();
    assert.ok(s.docs.classLeaderboards.has('me__3A'));
    s.classes('me', ['C02', '3B']);                       // the hub deletes 3A
    await p.LB.retireClassSnapshot('3A');
    assert.deepEqual([...s.docs.classLeaderboards.keys()], ['me__3B']);
    p.LB._lastPublishedAt = 0;                            // its runs are still among the newest 500
    await p.open();
    assert.deepEqual([...s.docs.classLeaderboards.keys()], ['me__3B']);
});

test('a renamed class takes its published standings along, and leaves none under the old name', async () => {
    const s = school();
    s.classes('me', ['C01', '3A']);
    s.lesson(1, 'C01', '3A');
    const p = page(s);
    await p.open();
    await p.LB.retireClassSnapshot('3A', '3A morning');
    assert.deepEqual([...s.docs.classLeaderboards.keys()], ['me__3A morning']);
    assert.equal(s.docs.classLeaderboards.get('me__3A morning').className, '3A morning');
    // Its students' phones still have the old name, and find it by the class's id.
    assert.equal(s.docs.classLeaderboards.get('me__3A morning').classId, 'C01');
    assert.deepEqual(published(s, 'me__3A morning'), all('C01', 1));
    // One doc for 'A/B' and 'A_B': the other class's standings stay.
    s.docs.classLeaderboards.set('me__A_B', { className: 'A_B', teams: [] });
    await p.LB.retireClassSnapshot('A/B');
    assert.ok(s.docs.classLeaderboards.has('me__A_B'));
    // Two spellings with one doc id: it keeps the new name, and is not deleted.
    await p.LB.retireClassSnapshot('A_B', 'A/B');
    assert.equal(s.docs.classLeaderboards.get('me__A_B').className, 'A/B');
});

test('the published standings count every week of each class, past the newest 500 sessions', async () => {
    const s = threeClasses();
    assert.equal(s.docs.sessions.size, 672);
    assert.equal(await page(s).open(), true);
    assert.deepEqual(['3A', '3B', '3C'].map((c) => published(s, 'me__' + c)), [all('C01', 8), all('C02', 8), all('C03', 8)]);
});

test('an administrator\'s and a colleague\'s classes stay apart, though each has a C01 called 3A', async () => {
    const s = school();
    s.classes('me', ['C01', '3A']);
    s.classes('other', ['C01', '3A']);
    for (let w = 1; w <= 8; w++) {
        s.lesson(w, 'C01', '3A', { prefix: 'Mine' });
        s.lesson(w, 'C01', '3A', { uid: 'other', teams: 14, prefix: 'Theirs' });
    }
    const p = page(s, { isAdmin: true });       // reads every teacher's: 672, so the 500 are full
    assert.deepEqual(await p.board('C01', '3A'), all('Mine', 8));
    await p.open();
    assert.deepEqual([...s.docs.classLeaderboards.keys()], ['me__3A']);
    assert.deepEqual(published(s, 'me__3A'), all('Mine', 8));
});

test('an administrator whose account could not be looked up gets no colleague\'s class', async () => {
    const s = school();
    s.classes('me', ['C01', '3A']);
    s.lesson(1, 'C01', '3A', { prefix: 'Mine' });
    s.lesson(1, 'C01', '5B', { uid: 'other', prefix: 'Theirs' });
    const p = page(s, { isAdmin: true });
    p.svc.resolveTeacherScope = async () => null;      // the read failed
    assert.deepEqual(await p.board('C01', '3A'), all('Mine', 1));
});

test('opening the page reads no more than before while the 500 hold everything, or nothing is new', async () => {
    const two = school();
    two.classes('me', ['C01', '3A'], ['C02', '3B']);
    for (let w = 1; w <= 8; w++) { two.lesson(w, 'C01', '3A'); two.lesson(w, 'C02', '3B'); }
    const p2 = page(two);
    await p2.open();
    assert.deepEqual([p2.reads.sessions, p2.reads.history], [448, 0], 'two classes, eight weeks');

    const s = threeClasses();
    const device = new Map();
    const first = page(s, { device });
    await first.open();
    assert.ok(first.reads.history <= 672 - 500 + 3, `what the 500 leave out, once: ${first.reads.history}`);
    const again = page(s, { device });
    await again.open();
    assert.equal(again.reads.history, 0, 'the same page opened again has nothing new to publish');
    assert.deepEqual(published(s, 'me__3A'), all('C01', 8), 'and the standings stay');
    // A lesson of 3A: its board is made again, from its own earlier lessons.
    s.lesson(9, 'C01', '3A');
    const later = page(s, { device });
    await later.open();
    assert.ok(later.reads.history > 0 && later.reads.history <= 9 * 28 / 3 + 1, `3A's own only: ${later.reads.history}`);
    assert.deepEqual(later.writes, ['me__3A']);
    assert.deepEqual(published(s, 'me__3A'), all('C01', 9));
});

test('a page that stays open reads a class\'s earlier lessons once', async () => {
    const s = threeClasses();
    const p = page(s);
    await p.open();
    const read = p.reads.history;
    s.lesson(9, 'C02', '3B');       // pushes 28 sessions out of the 500
    p.LB._lastPublishedAt = 0;                     // five minutes later
    await p.open();
    assert.deepEqual(published(s, 'me__3B'), all('C02', 9));
    assert.ok(p.reads.history - read <= 28 + 2, `only what left the 500 since: ${p.reads.history - read}`);
});

test('another teacher who signs in on the same page starts from nothing, and has their own earlier lessons', async () => {
    const s = threeClasses();
    s.classes('other', ['C01', '5A'], ['C02', '5B'], ['C03', '5C']);
    for (let w = 1; w <= 8; w++) for (const [id, name] of [['C01', '5A'], ['C02', '5B'], ['C03', '5C']]) s.lesson(w, id, name, { uid: 'other', prefix: 'Other ' + id });
    const p = page(s);
    const owners = (list) => [...new Set(Array.from(list, (e) => e.session.teacherUid))];
    await p.svc.getAllSessionsWithEvents(500);
    assert.deepEqual(owners(await p.svc.getEarlierSessions()), ['me']);
    p.svc.resolveTeacherScope = async () => ({ uid: 'other', isAdmin: false });
    // Before the new account's window is read there is none to be before.
    assert.deepEqual(owners(await p.svc.getEarlierSessions()), []);
    assert.equal(p.svc.windowIsFull, false);
    assert.deepEqual(owners(await p.svc.getAllSessionsWithEvents(500)), ['other']);
    assert.equal(p.svc.windowIsFull, true, 'the new account\'s own window is kept');
    const earlier = await p.svc.getEarlierSessions();
    assert.deepEqual(owners(earlier), ['other']);
    assert.ok(earlier.length >= 672 - 500);
    // And straight from one full window to the other.
    p.svc.resolveTeacherScope = async () => ({ uid: 'me', isAdmin: false });
    await p.svc.getAllSessionsWithEvents(500);
    assert.equal(p.svc.windowIsFull, true);
    assert.deepEqual(owners(await p.svc.getEarlierSessions()), ['me']);
});

test('while the index is being built the page works as before, and the standings are made again after', async () => {
    const s = threeClasses();
    const device = new Map();
    const p = page(s, { device, fail: 'failed-precondition' });
    assert.deepEqual(await p.board('C01', '3A'), all('C01', 8), 'the board reads by name');
    assert.equal(await p.open(), true);
    assert.ok(published(s, 'me__3A')['C01 Team 1'] < 8, 'from the 500, as today');
    await page(s, { device }).open();
    assert.deepEqual(published(s, 'me__3A'), all('C01', 8));
});

test('earlier lessons that could not be read leave the last standings in place', async () => {
    const s = threeClasses();
    const p = page(s, { fail: 'unavailable' });
    assert.equal(await p.open(), false);
    assert.deepEqual(p.writes, []);
});

test('the events of a class are not read twice when a page holds more than it keeps in memory', async () => {
    const s = threeClasses();
    const p = page(s);
    const kept = new Map();                        // the device store, in memory
    p.svc._storeGet = async (keys) => new Map(keys.filter((k) => kept.has(k)).map((k) => [k, kept.get(k)]));
    p.svc._storeWrite = async (keep) => { keep.forEach((v, k) => kept.set(k, v)); };
    await p.open();
    assert.equal(p.reads.events, 672, 'each session once');
    p.LB._lastPublishedAt = 0;
    await p.open();
    assert.equal(p.reads.events, 672);
});
