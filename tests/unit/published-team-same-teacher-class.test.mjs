/**
 * A student whose class link names one of the teacher's classes is served only
 * that class's board, even when a sibling class holds a same-named team.
 *
 * fetchPublishedClassTeams (STUDENT context) is scoped to the linked teacher's docs and
 * prefers the doc whose className equals the link's, and must not then fall through to ANY of
 * that teacher's docs holding a team named like ours (`|| own.find(hasMine)`). TeamManager
 * names teams `Team N` by default, so one teacher with two published classes is the ordinary
 * collision: a student of class B9 whose own team has not yet made it into B9's snapshot would
 * get class B2's 'Team 1' (rank, score, the ±1 "Your Standing" window), and the weekly snapshot
 * would cache it for the ISO week. The header of the module says "Never guess among several".
 *
 * The test runs the module in node:vm with docs [uid-A__A1, uid-B__B2 (Team 1), uid-B__B9
 * (Team 5 only)] and a link {teacherUid:'uid-B', className:'B9'}: init({teamId:'Team 1'}) must
 * not return the B2 doc. When the teacher HAS a doc under the linked class name, only that doc
 * may match; a miss there is null (or the lone-doc fallback), never a sibling class.
 *
 * When no doc carries the linked name, the class was renamed (mcSettingsRenameClass) after its
 * students joined, or deleted. A scan by team name could not tell the two apart: with one other
 * class left, a student of a deleted class saw its board. A doc carries its class's id now, which
 * a rename leaves alone, and the phone knows its own class's id (marsvet-team.classId): the doc
 * with that id is shown, or none (signed in, through a list of that one teacher's snapshots; the
 * rules do not let anyone list them all). The last three tests fail on the scan by name.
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

/** The real module against a fake Firestore, a fake localStorage and init(). */
function fetchWith(docs, link, initOpts, classId) {
    const win = {};
    const store = new Map();
    if (link) store.set('marsvet-active-class-session', JSON.stringify(link));
    if (classId) store.set('marsvet-team', JSON.stringify({ teamName: initOpts.teamId, classId }));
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

const A1 = {
    id: 'uid-A__A1', publishedBy: 'uid-A', className: 'A1', updatedAt: 'pub-A',
    teams: [{ teamName: 'Team 1', compositeScore: 91, rank: 1 }],
};
const B2 = {
    id: 'uid-B__B2', publishedBy: 'uid-B', className: 'B2', updatedAt: 'pub-B',
    teams: [{ teamName: 'Team 1', compositeScore: 33, rank: 2 }],
};
// The same teacher's other class, published without a 'Team 1' (yet).
const B9 = {
    id: 'uid-B__B9', publishedBy: 'uid-B', className: 'B9', updatedAt: 'pub-B9',
    teams: [{ teamName: 'Team 5', compositeScore: 77, rank: 1 }],
};

test('case 1: the linked class is published but lacks our team — a sibling class is NOT served', async () => {
    const r = await fetchWith([A1, B2, B9], { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' });
    assert.equal(r, null, 'B2\'s "Team 1" is a stranger to a B9 student');
});

test('case 2: the same with only the teacher\'s own two docs on the platform', async () => {
    const r = await fetchWith([B2, B9], { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' });
    assert.equal(r, null);
});

test('case 3 (unchanged): the linked class doc that holds our team is served', async () => {
    const B9mine = { ...B9, teams: B9.teams.concat([{ teamName: 'Team 1', compositeScore: 40, rank: 2 }]) };
    const r = await fetchWith([A1, B2, B9mine], { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' });
    assert.ok(r);
    assert.equal(r.updatedAt, 'pub-B9');
    assert.equal(r.teams.find(t => t.teamName === 'Team 1').compositeScore, 40);
});

test('case 4: no doc under the linked name — a renamed class is found by its id, beside any other', async () => {
    const renamed = { ...B2, classId: 'C02' };
    for (const docs of [[A1, renamed], [A1, renamed, { ...B9, className: 'B7', classId: 'C07', teams: B2.teams }]]) {
        const r = await fetchWith(docs, { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' }, 'C02');
        assert.equal(r?.updatedAt, 'pub-B');
    }
});

test('case 5 (unchanged): the lone-doc fallback still serves our own class without our team', async () => {
    const r = await fetchWith([B9], { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' });
    assert.ok(r);
    assert.equal(r.updatedAt, 'pub-B9');
});

test('a stale class name and two matching teams leave the standings unresolved', async () => {
    const other = { ...B9, teams: [{ teamName: 'Team 1', compositeScore: 40, rank: 1 }] };
    for (const docs of [[B2, other], [other, B2]]) {
        const r = await fetchWith(docs, { teacherUid: 'uid-B', className: 'B7' }, { teamId: 'Team 1' });
        assert.equal(r, null);
    }
});

test('a student of a deleted class sees no standings, though one other class is left', async () => {
    const link = { teacherUid: 'uid-B', className: 'B9' };
    for (const left of [{ ...B2, classId: 'C02' }, { ...B2, classId: 'C02', teams: B9.teams }, B2]) {
        for (const classId of ['C09', undefined]) {
            assert.equal(await fetchWith([A1, left], link, { teamId: 'Team 1' }, classId), null);
        }
    }
});

test('a new class with the name of a deleted one is a stranger to its students', async () => {
    const next = { ...B9, classId: 'C10', teams: B2.teams };
    const link = { teacherUid: 'uid-B', className: 'B9' };
    assert.equal(await fetchWith([next], link, { teamId: 'Team 1' }, 'C09'), null);
    assert.equal((await fetchWith([next], link, { teamId: 'Team 1' }, 'C10'))?.updatedAt, 'pub-B9');
});

test('our own class, known by its id, is shown before our team is in it, also beside another class', async () => {
    const docs = [{ ...B2, classId: 'C02' }, { ...B9, classId: 'C09' }];
    const r = await fetchWith(docs, { teacherUid: 'uid-B', className: 'B9' }, { teamId: 'Team 1' }, 'C09');
    assert.equal(r?.updatedAt, 'pub-B9');
});
