/**
 * A student's published standings are not matched by team NAME across every
 * teacher's classLeaderboards doc.
 *
 * fetchPublishedClassTeams (STUDENT context: init({teamId})) must not take the first doc whose
 * teams array holds a team named like ours, scanning docs from ALL teachers. TeamManager names
 * teams `Team N` by default, so two teachers who each published a class holding a 'Team 1' is
 * the ordinary case, and whichever doc sorted first by id ({uid}__{class}) would serve BOTH
 * classes' students: rank, score, the ±1 "Your Standing" window and the weekly snapshot cache
 * would all come from a stranger's class, and that class's standings would be disclosed to them.
 *
 * So the class link (marsvet-active-class-session, carrying teacherUid/className) is read FIRST
 * and the candidate docs are narrowed to the linked teacher's (publishedBy), or, when the link
 * carries no uid (e.g. a legacy 'unknown' teacherId), to the linked class name; only then is the
 * team name matched. The test runs the module in node:vm with two published docs (uid-A__A1:
 * Team 1 = 91 %/rank 1; uid-B__B2: Team 1 = 33 %/rank 2) and a class link {teacherUid:'uid-B',
 * className:'B2'}: the student gets uid-B's doc. A student with no class link at all keeps the
 * unscoped scan (single-class pilot). The lone-doc fallback (whose comment explains why an
 * unscoped guess leaks another teacher's board) is unchanged, and the name match does not fire
 * BEFORE its guard (case 7).
 *
 * student-progress.html calls LeaderboardSystem.init({ teamId }) with no class fields (pinned in
 * tests/unit/dead-surfaces-and-station-nav.test.mjs), so the scoping lives in the reader, not the
 * caller.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withFb } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'leaderboard-system.js');
const CODE = readFileSync(SRC, 'utf8');

/**
 * The real module against a fake Firestore holding `docs`, a fake
 * localStorage holding `link` as the class linkage, and init(initOpts).
 */
function fetchWith(docs, link, initOpts) {
    const win = {};
    const store = new Map();
    if (link) store.set('marsvet-active-class-session', JSON.stringify(link));
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const firebase = {
        apps: [{}],
        firestore: () => ({
            // What firestore.rules allow a client: a doc by id, or one
            // teacher's docs (where publishedBy == uid). The whole collection
            // is refused, as it is in production now.
            collection: () => ({
                doc: (id) => ({
                    get: async () => {
                        const d = docs.find((x) => x.id === id);
                        return { exists: !!d, data: () => d };
                    },
                }),
                where: (field, _op, value) => ({
                    get: async () => ({ docs: docs.filter((d) => d[field] === value)
                        .map((d) => ({ id: d.id, data: () => d })) }),
                }),
                get: async () => { throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }); },
            }),
        }),
        auth: () => ({ currentUser: null }),
    };
    win.MarsErasure = { keep: (x) => x };
    const ctx = {
        window: win, localStorage, firebase,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise,
    };
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    // mv-core.js and fb-init.js, as the page loads them: the fetch takes the
    // Firestore through MV.fb.ensure.
    withFb(ctx);
    vm.runInContext(CODE, ctx);
    const LS = win.LeaderboardSystem;
    LS.init(initOpts);
    return LS.fetchPublishedClassTeams();
}

// Two teachers, each with a default-named 'Team 1'. uid-A sorts first.
const A1 = {
    id: 'uid-A__A1', publishedBy: 'uid-A', className: 'A1', updatedAt: 'pub-A',
    teams: [{ teamName: 'Team 1', compositeScore: 91, rank: 1 },
            { teamName: 'Team 2', compositeScore: 50, rank: 2 }],
};
const B2 = {
    id: 'uid-B__B2', publishedBy: 'uid-B', className: 'B2', updatedAt: 'pub-B',
    teams: [{ teamName: 'Team 3', compositeScore: 60, rank: 1 },
            { teamName: 'Team 1', compositeScore: 33, rank: 2 }],
};
// The same teacher's second class, also holding a 'Team 1'.
const B9 = {
    id: 'uid-B__B9', publishedBy: 'uid-B', className: 'B9', updatedAt: 'pub-B9',
    teams: [{ teamName: 'Team 1', compositeScore: 77, rank: 1 }],
};

test('case 1: the linked teacher\'s doc wins over another teacher\'s "Team 1"', async () => {
    const r = await fetchWith([A1, B2], { teacherUid: 'uid-B', className: 'B2' }, { teamId: 'Team 1' });
    assert.ok(r, 'our own class IS published — this must not be empty');
    assert.equal(r.updatedAt, 'pub-B',
        'uid-A\'s doc sorted first and used to be served to uid-B\'s student');
    const me = r.teams.find(t => t.teamName === 'Team 1');
    assert.equal(me.compositeScore, 33);
    assert.equal(me.rank, 2);
});

test('case 2: a link to a teacher who has NOT published yields null, not a stranger\'s board', async () => {
    const r = await fetchWith([A1, B2], { teacherUid: 'uid-C', className: 'C3' }, { teamId: 'Team 1' });
    assert.equal(r, null,
        'with several docs and none ours, guessing discloses another class');
});

test('case 3: a link with no teacher yields null — a class name alone matched across teachers', async () => {
    // The collection is not listable as a whole, and a class name is
    // not unique across teachers: there is nothing safe to scope on.
    const r = await fetchWith([A1, B2], { teacherUid: null, className: 'B2' }, { teamId: 'Team 1' });
    assert.equal(r, null);
});

test('case 4: one teacher, two classes both holding "Team 1" — the linked class wins', async () => {
    const r = await fetchWith([A1, B2, B9], { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' });
    assert.ok(r);
    assert.equal(r.updatedAt, 'pub-B9');
    // And the other way round, to show the link deciding, not doc order.
    const r2 = await fetchWith([A1, B2, B9], { teacherUid: 'uid-B', className: 'B2' }, { teamId: 'Team 1' });
    assert.equal(r2.updatedAt, 'pub-B');
});

test('case 5: no class link at all shows no class standings', async () => {
    // The unscoped team-name match is gone with the open list: 'Team 1' is
    // in nearly every class, so it served a stranger's standings.
    const r = await fetchWith([A1, B2], null, { teamId: 'Team 1' });
    assert.equal(r, null);
});

test('case 6 (unchanged): the lone-doc fallback still accepts a matching link when our team is absent', async () => {
    const r = await fetchWith([A1], { teacherUid: 'uid-A', className: 'A1' }, { teamId: 'Team 9' });
    assert.ok(r);
    assert.equal(r.updatedAt, 'pub-A');
});

test('case 7: a lone doc from ANOTHER teacher is rejected even when it holds our team name', async () => {
    // The lone-doc guard already rejected the A1 doc — but only after the
    // name match had already served it.
    const r = await fetchWith([A1], { teacherUid: 'uid-B', className: 'B2' }, { teamId: 'Team 1' });
    assert.equal(r, null);
});
