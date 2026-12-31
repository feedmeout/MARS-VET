/**
 * The dashboard's teams listener attaches only the teacher's own teams, so no hint,
 * nudge, broadcast or scaffolding change goes to a colleague's students.
 *
 * _armTeamsListener narrows to `where('classId','==',classId)` and the handler
 * drops the rest. Class pseudo-ids are allocated device-locally (every teacher's
 * first class is C01, every sandbox C00), and firestore.rules lets a teacher read
 * any team, so the snapshot carries other teachers' teams with the same classId.
 * Matching purely on the display name (`this.groups[data.name]`, where names come
 * from a shared random list) would let `_realTeamId` prefer `teamData.id` over the
 * id stamped on the teacher's own session docs: feeding the handler
 * {id:'T007-colleague', name:'Team Alpha', classId:'C01', createdBy:'teacher-B'}
 * must not make _realTeamId('Team Alpha') return 'T007-colleague', the id every
 * send path writes as `teamId`.
 *
 * The handler drops docs whose createdBy is set, is not the legacy 'teacher'
 * stamp, and is not the signed-in teacher's uid, the predicate team-manager.js
 * refreshClassTeamsFromCloud and leaderboard-system.js apply to the same classId
 * query. The classId clause stays.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const TM = read('ar-app/js/team-manager.js');

/**
 * The whole dashboard in a realm. Each teams listener records its query, its
 * handler and whether it is still subscribed. `uid` is the resolved teacher
 * scope; `authUid` the signed-in user firebase.auth() reports (the fallback
 * when the scope is not resolved yet).
 */
function armed({ uid = 'teacher-A', classId = 'C01', authUid = null } = {}) {
    const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        addEventListener() {}, MarsErasure: { isErasing: () => false } };
    const ctx = {
        window: win, localStorage: win.localStorage,
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        console: { log() {}, warn() {}, error() {} },
        firebase: { auth: () => ({ currentUser: authUid ? { uid: authUid } : null }) },
        Date, JSON, Math, Object, Array, String, Number, Set, Map, Promise, setTimeout, clearTimeout,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.teacherScope = uid ? { uid, isAdmin: false } : null;
    D.classSession = classId ? { classId, state: 'active', sessionId: 's1' } : null;
    D.groups['Team Alpha'] = { id: 'Team Alpha', sessions: [{ id: 'sess-1', teamId: 'T001-mine' }] };
    D.renderGroupCard = () => {};
    const listeners = [];
    const query = (clauses) => ({
        where: (...a) => query(clauses.concat([a])),
        onSnapshot: (cb, onError) => {
            const l = { clauses, cb, onError, live: true };
            listeners.push(l);
            return () => { l.live = false; };
        },
    });
    D.db = { collection: (col) => ({ ...query([[col]]) }) };
    D._armTeamsListener();
    // Every listener shares one handler (case 5), so feeding the first is
    // feeding the handler.
    const feed = (docs) => listeners[0].cb({
        docChanges: () => docs.map((d) => ({ type: 'added', doc: { id: d.id, data: () => { const { id, ...rest } = d; return rest; } } })),
    });
    return { D, listeners, queries: listeners.map((l) => l.clauses), feed };
}

/** The teams query for one owner value, as the rules require it. */
const ownerQuery = (owner, classId = 'C01') =>
    [['teams']].concat(classId ? [['classId', '==', classId]] : [], [['createdBy', '==', owner]]);

// ---------------------------------------------------------------------------

test('case 1: a colleague\'s same-named team does not attach', () => {
    const { D, feed } = armed();
    feed([{ id: 'T007-colleague', name: 'Team Alpha', classId: 'C01', createdBy: 'teacher-B' }]);
    assert.equal(D.groups['Team Alpha'].teamData, undefined, 'a foreign doc must not become teamData');
    assert.equal(D._realTeamId('Team Alpha'), 'T001-mine',
        'messages must keep routing to the teacher\'s own team');
});

test('case 2: the teacher\'s own team still attaches and wins', () => {
    const { D, feed } = armed();
    feed([{ id: 'T001-mine', name: 'Team Alpha', classId: 'C01', createdBy: 'teacher-A' }]);
    assert.equal(D.groups['Team Alpha'].teamData.id, 'T001-mine');
    assert.equal(D._realTeamId('Team Alpha'), 'T001-mine');
});

test('case 3: legacy and unowned docs still attach — the siblings\' predicate', () => {
    // team-manager.js stamps 'teacher' when no uid is known; older docs have
    // no createdBy at all. Neither is evidence of another owner.
    for (const createdBy of ['teacher', undefined, null]) {
        const { D, feed } = armed();
        feed([{ id: 'T-legacy', name: 'Team Alpha', classId: 'C01', createdBy }]);
        assert.equal(D.groups['Team Alpha'].teamData.id, 'T-legacy', String(createdBy));
    }
    assert.match(TM, /return !owner \|\| owner === 'teacher' \|\| owner === _uid;/,
        'the predicate this mirrors must still be the one team-manager.js uses');
});

test('case 4: with no resolved uid nothing is read', () => {
    // Signed out there is nothing a teacher may list: the rules accept a
    // teams list only when it filters createdBy on the caller's uid or
    // 'teacher', and with no uid there is no owner to filter on — the choice
    // team-manager.js _ownedTeamDocs makes. No listener is attached, rather
    // than an unscoped one the rules would refuse. Rules, not the client
    // filter, are the boundary.
    const { D, listeners } = armed({ uid: null });
    assert.equal(listeners.length, 0, 'no listener without an owner to scope it to');
    assert.equal(typeof D._teamsUnsub, 'function', 'the teardown is still installed');
    assert.doesNotThrow(() => D._teamsUnsub(), 'and tearing down nothing is harmless');
    assert.equal(D.groups['Team Alpha'].teamData, undefined, 'nothing attached');
    // An unresolved scope is not the same as signed out: the signed-in user's
    // uid stands in for it.
    const { queries } = armed({ uid: null, authUid: 'teacher-A' });
    assert.deepEqual(queries, [ownerQuery('teacher-A'), ownerQuery('teacher')]);
});

test('case 5: the classId clause is still in the query, beside the owner filter', () => {
    // The class scope stays; the owner filter is in the query as well as the
    // handler, one listener per owner value (the teacher's uid, the legacy
    // 'teacher'), because the rules refuse a teacher's teams list that does
    // not filter on createdBy.
    const { D, listeners, queries } = armed();
    assert.deepEqual(queries, [ownerQuery('teacher-A'), ownerQuery('teacher')]);
    assert.equal(listeners[0].cb, listeners[1].cb, 'both listeners share one handler');
    D._teamsUnsub();
    assert.deepEqual(listeners.map((l) => l.live), [false, false], '_teamsUnsub drops both listeners');
    const { queries: unscoped } = armed({ classId: null });
    assert.deepEqual(unscoped, [ownerQuery('teacher-A', null), ownerQuery('teacher', null)],
        'and stays class-unscoped with no class, as the class-scope pin says — still owner-scoped');
});

test('case 6: teams that are read before their students\' sessions keep their size', () => {
    // Found 25 Dec 2026: on the first opening of the live page in a lesson the
    // teams came first and attached to nothing, so a team of three counted as
    // four and its Narrator's place stood empty. Fails without the change.
    const { D, feed } = armed();
    for (const m of ['addActivityItem', 'checkGroupAlerts', '_claimTeamEvents']) D[m] = () => {};
    feed([{ id: 'T002', name: 'Team Beta', maxSize: 3, createdBy: 'teacher-A' }]);
    D.updateGroup({ id: 's-2', teamName: 'Team Beta', teamId: 'T002', role: 'navigator' });
    assert.equal(D._teamSizeForGroup(D.groups['Team Beta']), 3);
    assert.equal(D._realTeamId('Team Beta'), 'T002');

    // By the id: another class can have a team of the same name.
    D.groups = {};
    D._teamWho = {};
    D.updateGroup({ id: 's-3', teamName: 'Team Beta', teamId: 'T009', role: 'navigator' });
    assert.equal(D.groups['Team Beta'].teamData, undefined);
    assert.equal(D._realTeamId('Team Beta'), 'T009');
});
