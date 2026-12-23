/**
 * A deleted team's T### is not minted again onto a new group.
 *
 * syncTeamCounterFromCloud lowers the mint counter to one past the highest team that exists, the reclaim that keeps setup churn from using
 * up MAX_TEAMS. But deleteFromFirebase removes only the team doc: the team's events, sessions and drafts stay in Firestore, keyed on its
 * T###. If the deployment's highest-numbered team was deleted after it had played and its id were reused, an export keyed on team id would
 * merge two groups.
 *
 * So deleteTeam marks `pseudonymised_ids/team_T###` `retired: true` (an update, which firestore.rules allows a teacher; pinned in
 * tests/firestore-rules/team-id-retire.test.mjs) when the team had members, and the census folds the highest RETIRED number in, so the
 * counter never goes below it. "Had members" is read from the team record: a joined seat (members[]), a captain, or a roster entry; the
 * cloud copy is read when the local one shows nobody, because students join from their own phones. The hub's member removal
 * (stripMemberFromTeamCloud) takes all three at once, so a team emptied that way would look unused by the time it was deleted: the strip
 * retires the id itself whenever it frees a seat.
 *
 * Also pinned: a team that never had anyone on it is still reclaimed, even above a live team the strip marked; and a failed retire never
 * blocks the delete.
 *
 * The census does not read the teams collection (firestore.rules let a teacher list only their own and legacy teams, and a team holds its
 * students' names and e-mails). It counts the registry's team_T### docs, which hold no names, plus the teacher's own teams. Every mint
 * writes a registry doc, so deleteFromFirebase removes a deleted team's doc unless it is retired: the registry holds the live and retired
 * numbers only, and a never-played id is still reclaimed (cases 5 and 6). An unreadable registry fails the census outright (case 8).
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
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const TM = read('ar-app/js/team-manager.js');

const clone = (o) => JSON.parse(JSON.stringify(o));

/**
 * One Firestore deployment, shared by every browser built on it: chainable
 * where() ('==' and 'array-contains'), doc get / set (merge) / update /
 * delete, transactions, and a log of the writes and queries so a test can say
 * HOW something was written. update() rejects a missing doc with code
 * 'not-found', as the SDK does. Each browser reaches it as its signed-in
 * teacher (`dbAs(uid)`): a teams LIST must filter createdBy on that uid or
 * the legacy 'teacher' stamp, or it is refused with permission-denied, as
 * firestore.rules now refuse it. `fail.registryRead` refuses every
 * pseudonymised_ids list, `fail.retiredRead` only the retired-floor one.
 */
function makeCloud() {
    const cols = new Map();
    const col = (name) => {
        if (!cols.has(name)) cols.set(name, new Map());
        return cols.get(name);
    };
    const log = [];
    const fail = { registryRead: null, retiredRead: null, update: null };
    const snapOf = (name, id) => {
        const d = col(name).get(id);
        return { id, exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)) };
    };
    const hit = (d, [f, op, v]) => (op === 'array-contains' ? Array.isArray(d[f]) && d[f].includes(v) : d[f] === v);
    const docRef = (name, id) => ({
        id,
        get: async () => snapOf(name, id),
        set: async (data, opts) => {
            log.push({ op: 'set', name, id, data: clone(data) });
            const cur = col(name).get(id);
            col(name).set(id, opts && opts.merge && cur ? { ...cur, ...clone(data) } : clone(data));
        },
        update: async (data) => {
            log.push({ op: 'update', name, id, data: clone(data) });
            if (fail.update) throw Object.assign(new Error(fail.update), { code: fail.update });
            const cur = col(name).get(id);
            if (cur === undefined) {
                throw Object.assign(new Error('No document to update'), { code: 'not-found' });
            }
            col(name).set(id, { ...cur, ...clone(data) });
        },
        delete: async () => {
            log.push({ op: 'delete', name, id });
            col(name).delete(id);
        },
    });
    const dbAs = (uid) => {
        const query = (name, filters) => ({
            where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
            get: async () => {
                log.push({ op: 'query', name, filters: clone(filters) });
                if (name === 'pseudonymised_ids' && (fail.registryRead
                    || (fail.retiredRead && filters.some(([f]) => f === 'retired')))) {
                    throw Object.assign(new Error('denied'), { code: fail.registryRead || fail.retiredRead });
                }
                if (name === 'teams' && !filters.some(([f, op, v]) =>
                    f === 'createdBy' && op === '==' && !!uid && (v === uid || v === 'teacher'))) {
                    throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
                }
                const docs = [...col(name).keys()]
                    .filter((id) => filters.every((c) => hit(col(name).get(id), c)))
                    .map((id) => ({ ...snapOf(name, id), ref: docRef(name, id) }));
                return { docs, empty: docs.length === 0, size: docs.length, forEach: (fn) => docs.forEach(fn) };
            },
        });
        return {
            // Writes apply when the callback resolves, as the SDK's do.
            runTransaction: async (fn) => {
                const writes = [];
                const out = await fn({
                    get: (ref) => ref.get(),
                    update: (ref, data) => { writes.push(() => ref.update(data)); },
                    set: (ref, data) => { writes.push(() => ref.set(data)); },
                });
                for (const write of writes) await write();
                return out;
            },
            collection: (name) => ({
                ...query(name, []),
                doc: (id) => docRef(name, id),
            }),
        };
    };
    return { dbAs, col, log, fail };
}

/** The signed-in teacher of every browser below. */
const TEACHER = 'teacher-A';

/**
 * One teacher browser: the real PseudonymisedIds + TeamManager, a fresh
 * localStorage, signed in as `uid` (TeamManager reads firebase.auth()).
 */
function browser(cloud, uid = TEACHER) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    // Only what _currentTeacherUid reads (no firestore(): window.db is the db).
    const firebase = { apps: [{}], auth: () => ({ currentUser: uid ? { uid } : null }) };
    const win = { localStorage, db: cloud.dbAs(uid), firebase };
    const ctx = {
        window: win, localStorage, firebase,
        console: { log() {}, warn() {}, error() {} },
        Date, Math, JSON, Object, Array, String, Number, parseInt, isFinite,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(TM, ctx);
    const TeamManager = win.TeamManager || ctx.TeamManager;
    assert.ok(TeamManager, 'TeamManager must be exposed');
    return { P: win.PseudonymisedIds, TM: TeamManager };
}

/** A student joining from their own phone: the cloud doc changes, the local browser's copy does not. */
function joinFromPhone(cloud, teamId, id = 'S001', email = 's1@school.gr') {
    const t = cloud.col('teams').get(teamId);
    t.members = (t.members || []).concat([{ id, email, joinedAt: '2026-10-30T09:00:00Z' }]);
    if (!t.captainId) { t.captainId = id; t.isConfigured = true; t.maxSize = 4; }
}

async function createTeams(TM, count) {
    const teams = TM.createMultipleTeams(count, { classId: 'C01' });
    assert.ok((await Promise.all(teams.map(t => t.synced))).every(Boolean));
    return teams;
}

const ids = (teams) => teams.map((t) => t.id).join(',');
const registry = (cloud, teamId) => cloud.col('pseudonymised_ids').get('team_' + teamId);

test('a team that played keeps its number after it is deleted', async () => {
    const cloud = makeCloud();
    const a = browser(cloud);
    assert.equal(ids(await createTeams(a.TM, 4)), 'T001,T002,T003,T004');
    joinFromPhone(cloud, 'T004');
    assert.equal(await a.TM.deleteTeam('T004'), true);
    assert.equal(cloud.col('teams').has('T004'), false, 'the team doc is gone');

    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T005',
        'T004 still names the deleted group in events, sessions and drafts');
});

test('a fresh browser does not hand the retired number out either', async () => {
    // The counter is device-local; the mark has to live in the cloud.
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 3);
    joinFromPhone(cloud, 'T003');
    await a.TM.deleteTeam('T003');

    const b = browser(cloud);
    await b.TM.syncTeamCounterFromCloud();
    assert.equal(b.TM.createTeam({ classId: 'C02' }).id, 'T004');
});

test('the registry doc is marked by an update and keeps its identity fields', async () => {
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 2);
    joinFromPhone(cloud, 'T002');
    await a.TM.deleteTeam('T002');

    const doc = registry(cloud, 'T002');
    assert.equal(doc.retired, true);
    assert.equal(typeof doc.retiredAt, 'string');
    assert.equal([doc.entityType, doc.internalId, doc.pseudoId].join(','), 'team,T002,T002');
    const writes = cloud.log.filter((w) => w.name === 'pseudonymised_ids' && w.id === 'team_T002' && w.data && w.data.retired);
    assert.equal(writes.map((w) => w.op).join(','), 'update',
        'the create rule allowlists the mint keys only, so the mark must be an update');
    // Retired BEFORE the team doc goes, so a delete that lands is never left unmarked.
    const at = (pred) => cloud.log.findIndex(pred);
    assert.ok(at((w) => w.op === 'update' && w.id === 'team_T002') <
              at((w) => w.op === 'delete' && w.name === 'teams' && w.id === 'T002'));
});

test('each trace of a student counts: a seat, a captain, a roster entry', async () => {
    const cases = {
        // Joined from a phone after the local browser hydrated: only the cloud copy shows it.
        seat: (cloud, a, id) => joinFromPhone(cloud, id),
        // The first joiner's captaincy, on a copy whose members[] lags.
        captain: (cloud, a, id) => { cloud.col('teams').get(id).captainId = 'S007'; },
        // Placed by the teacher: the local copy and the cloud both carry it.
        roster: (cloud, a, id) => {
            const t = a.TM.getTeamById(id);
            assert.equal(a.TM.addToRoster(t.code, 'p1@school.gr').success, true);
        },
    };
    for (const [trace, place] of Object.entries(cases)) {
        const cloud = makeCloud();
        const a = browser(cloud);
        await createTeams(a.TM, 2);
        place(cloud, a, 'T002');
        await a.TM.deleteTeam('T002');
        assert.equal((registry(cloud, 'T002') || {}).retired, true, trace + ' did not retire the id');
        await a.TM.syncTeamCounterFromCloud();
        assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T003', trace + ': T002 was minted again');
    }
});

test('a team nobody was ever placed on is still reclaimed', async () => {
    // Setup churn, the case the reclaim exists for. Its registry doc goes
    // with it, unmarked: the census counts the registry, so a doc left behind
    // would hold the number for good.
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 4);
    await a.TM.deleteTeam('T004');
    assert.equal(registry(cloud, 'T004'), undefined, 'not retired, and out of the registry');
    assert.ok(registry(cloud, 'T003'), 'the live teams keep theirs');
    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T004');
});

test('a never-played delete frees its registry doc, so a full registry does not use up the range', async () => {
    // Every number ever minted gets a registry doc, and the census counts
    // the registry. Left in place, those docs would pin the counter at 151
    // after 150 never-played mints; each such delete removes its doc again.
    const cloud = makeCloud();
    const a = browser(cloud);
    const made = await createTeams(a.TM, 150);
    assert.equal(made.length, 150);
    assert.equal(cloud.col('pseudonymised_ids').size, 150, 'every mint registered its number');
    await Promise.all(made.map((t) => a.TM.deleteTeam(t.id)));
    assert.equal(cloud.col('pseudonymised_ids').size, 0, 'and every never-played delete took it back');

    const from = cloud.log.length;
    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T001');
    // The census's reads: the registry's team ids and its retired floor, and
    // the teams this teacher may list (own and legacy) — never every team.
    const reads = cloud.log.slice(from).filter((q) => q.op === 'query');
    const shape = (name) => reads.filter((q) => q.name === name).map((q) => JSON.stringify(q.filters)).sort().join(' ');
    assert.equal(shape('pseudonymised_ids'),
        [[['entityType', '==', 'team']], [['retired', '==', true]]].map((f) => JSON.stringify(f)).sort().join(' '),
        'two registry reads per census, neither a team\'s contents');
    assert.equal(shape('teams'),
        [[['createdBy', '==', 'teacher']], [['createdBy', '==', TEACHER]]].map((f) => JSON.stringify(f)).sort().join(' '),
        'teams only by owner, as the rules allow a teacher');
});

test('a retired number below a live one changes nothing', async () => {
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 5);
    joinFromPhone(cloud, 'T002');
    await a.TM.deleteTeam('T002');
    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T006');
});

test('when the registry cannot be read, the census only raises the counter', async () => {
    // Without the floor it cannot know which numbers are free. The registry
    // is now the census's own read, so an unreadable registry fails the pass
    // outright and the counter stays where it was.
    const cloud = makeCloud();
    const a = browser(cloud);
    const made = await createTeams(a.TM, 9);
    joinFromPhone(cloud, 'T009');
    await Promise.all(made.map((t) => a.TM.deleteTeam(t.id)));
    cloud.fail.registryRead = 'permission-denied';
    assert.equal(await a.TM.syncTeamCounterFromCloud(), false, 'the census could not count, and says so');
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T010');

    // The retired floor alone unreadable (highestRetiredTeamNum null): the id
    // reads land, and the pass may still only raise. Nine never-played teams
    // above every live one, all deleted, so a lowering pass would mint T001.
    const cloud2 = makeCloud();
    const b = browser(cloud2);
    const made2 = await createTeams(b.TM, 9);
    await Promise.all(made2.map((t) => b.TM.deleteTeam(t.id)));
    cloud2.fail.retiredRead = 'unavailable';
    assert.equal(await b.TM.syncTeamCounterFromCloud(), true, 'the registry and teams reads landed');
    assert.equal(b.TM.createTeam({ classId: 'C01' }).id, 'T010', 'not lowered without the floor');
});

test('a T### whose mint-time registry write never landed is registered, then marked', async () => {
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 2);
    cloud.col('pseudonymised_ids').delete('team_T002');
    joinFromPhone(cloud, 'T002');
    await a.TM.deleteTeam('T002');
    const doc = registry(cloud, 'T002');
    assert.ok(doc, 'the registry doc exists again');
    assert.equal([doc.entityType, doc.internalId, doc.pseudoId, doc.retired].join(','), 'team,T002,T002,true');
});

test('a retire that fails never blocks the delete', async () => {
    // Refusing a delete over a bookkeeping write would strand a team the
    // teacher cannot remove.
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 2);
    joinFromPhone(cloud, 'T002');
    cloud.fail.update = 'permission-denied';
    assert.equal(await a.TM.deleteTeam('T002'), true);
    assert.equal(cloud.col('teams').has('T002'), false);
});

test('a team emptied through the hub keeps its number after it is deleted', async () => {
    // The teacher withdraws the one student (TeamManagerUI.removeMember: the
    // cloud strip, then the cache), then deletes the now-empty team. The
    // strip took the roster entry, the seat and the captaincy, so the record
    // the delete reads shows nobody; the student's data still carries T004.
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 4);
    const t = a.TM.getTeamById('T004');
    assert.equal(await a.TM.addToRoster(t.code, 's1@school.gr').synced, true);
    joinFromPhone(cloud, 'T004');

    const res = await a.TM.stripMemberFromTeamCloud('T004', 's1@school.gr');
    assert.equal(res.changed, true);
    a.TM.removeFromRoster(t.code, 's1@school.gr');
    a.TM.removeMemberByEmail(t.code, 's1@school.gr');
    const left = cloud.col('teams').get('T004');
    assert.equal([left.members.length, left.captainId, left.roster.length].join(','), '0,,0',
        'no trace of the student is left on the team record');

    assert.equal(await a.TM.deleteTeam('T004'), true);
    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T005');
    assert.equal(registry(cloud, 'T004').retired, true, 'marked by the strip, before the delete');
});

test('a removal whose reply got lost still counts as one', async () => {
    const cloud = makeCloud();
    const db = cloud.dbAs(TEACHER), run = db.runTransaction;
    cloud.dbAs = () => db;
    const a = browser(cloud);
    await createTeams(a.TM, 2);
    joinFromPhone(cloud, 'T002');
    db.runTransaction = async (fn) => { await run(fn); return run(fn); };   // Firestore asks again
    const res = await a.TM.stripMemberFromTeamCloud('T002', 's1@school.gr');
    assert.equal(res.changed, true);
    assert.equal(registry(cloud, 'T002').retired, true);
    assert.equal((await a.TM.stripMemberFromTeamCloud('T002', 's1@school.gr')).changed, false, 'nobody left to take off');
});

test("a removal from a team that stays costs no other team's number", async () => {
    // The strip's mark sits on a live team, below the never-played teams
    // deleted above it, so those are still reclaimed.
    const cloud = makeCloud();
    const a = browser(cloud);
    await createTeams(a.TM, 5);
    joinFromPhone(cloud, 'T003');
    await a.TM.stripMemberFromTeamCloud('T003', 's1@school.gr');
    await a.TM.deleteTeam('T004');
    await a.TM.deleteTeam('T005');
    await a.TM.syncTeamCounterFromCloud();
    assert.equal(a.TM.createTeam({ classId: 'C01' }).id, 'T004');
});
