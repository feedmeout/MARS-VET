/**
 * The dashboard's teams listener attached a COLLEAGUE's team doc, and
 * every hint, nudge, broadcast and scaffolding change then went to that
 * colleague's students.
 *
 * The fix narrowed _armTeamsListener to `where('classId','==',classId)` and
 * stopped there. Class pseudo-ids are allocated device-locally (every
 * teacher's first class is C01, every sandbox C00 — the premise), and
 * firestore.rules lets a teacher read any team, so the snapshot carried other
 * teachers' teams with the same classId. The handler matched purely on the
 * display name (`this.groups[data.name]`) — names come from a shared random
 * list — and `_realTeamId` prefers `teamData.id` over the id stamped on the
 * teacher's own session docs.
 *
 * Observed in node:vm: groups {'Team Alpha': sessions [{teamId:'T001-mine'}]}
 * with teacherScope uid 'teacher-A'; feeding the handler
 * {id:'T007-colleague', name:'Team Alpha', classId:'C01', createdBy:'teacher-B'}
 * made _realTeamId('Team Alpha') return 'T007-colleague' — the id every send
 * path writes as `teamId`.
 *
 * Fixed by dropping, in the handler, docs whose createdBy is set, is not the
 * legacy 'teacher' stamp, and is not the signed-in teacher's uid — the predicate
 * team-manager.js refreshClassTeamsFromCloud and leaderboard-system.js already
 * apply to the same classId query. The classId clause is kept.
 *
 * Deliberately NOT changed: legacy/unowned docs still attach; with no uid
 * (scope unresolved) nothing is filtered, as in the siblings.
 *
 * Since then the owner scope is in the QUERY too: firestore.rules let a
 * teacher list only teams whose createdBy is their uid or the legacy
 * 'teacher' stamp (a team holds its students' names and e-mails), so the
 * listener is one onSnapshot per owner value on the classId query, sharing
 * the handler and one teardown. With no uid (neither the scope nor the
 * signed-in user) there is nothing a teacher may list and no listener is
 * attached. Cases 4 and 5 pin that; the handler filter stays (cases 1-3).
 *
 * Fails against the unmodified tree: 1 of 5.
 * (Cases 2-5 pin what the fix had to leave alone — own, legacy and unowned
 *  docs, the no-uid path, and the query — and pass either way.)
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
    // The finding.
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
