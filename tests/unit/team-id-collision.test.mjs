/**
 * TeamManager: cross-device team hydration and collision-safe T### ids.
 *
 * On a fresh browser the T### mint counter must not restart at 1: "Create Teams" would re-mint teams/T001 and syncToFirebase's set()
 * would silently OVERWRITE the original cloud team (team code churned MARS-UUKB -> MARS-7P5L -> MARS-R95V, rosters wiped), while
 * "Delete All" counted only the local cache.
 *
 * Pinned behaviour:
 *   - refreshClassTeamsFromCloud REPLACES the class's local cache with the cloud state (teams deleted elsewhere disappear) and advances
 *     the mint counter past every T### it saw;
 *   - syncTeamCounterFromCloud advances the counter past the GLOBAL max (team ids are global across classes). It does not read every team
 *     (firestore.rules let a teacher list only their own and legacy ones): it counts the T### registry, pseudonymised_ids/team_T###,
 *     plus the teacher's own teams, and the hydration reads are owner-scoped too;
 *   - createTeam never mints an id at/below any T### already in the local store, even without a cloud round-trip;
 *   - PseudonymisedIds.bumpTeamCounterTo is monotonic.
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
const JS = (f) => readFileSync(resolve(here, '..', '..', 'ar-app', 'js', f), 'utf8');
const pseudoCode = JS('pseudonymised-ids.js');
const teamCode = JS('team-manager.js');

/**
 * Minimal Firestore compat stub: chainable where() ('==', 'array-contains')
 * + doc get/set/delete. `cloud` is a live array of `teams` docs (doc id =
 * team.id); mutations via doc().set/delete are applied to it so assertions
 * can read "the cloud". Every other collection — the pseudonymised_ids T###
 * registry the mint writes and the census reads — is kept apart, seeded from
 * `registry` (T### numbers). A teams LIST must filter createdBy on the
 * signed-in uid or the legacy 'teacher' stamp, or it is refused with
 * permission-denied, as firestore.rules now refuse it.
 */
function makeDb(cloud, uid, registry = []) {
    const calls = { sets: [], deletes: [], queries: [] };
    const others = new Map([['pseudonymised_ids', new Map(registry.map((t) =>
        ['team_' + t, { entityType: 'team', internalId: t, pseudoId: t }]))]]);
    const col = (name) => (others.get(name) || others.set(name, new Map()).get(name));
    const rows = (name) => (name === 'teams' ? cloud.map((t) => [t.id, t]) : [...col(name)]);
    const hit = (doc, [f, op, v]) => (op === 'array-contains'
        ? Array.isArray(doc[f]) && doc[f].includes(v) : doc[f] === v);
    const ownerScoped = (filters) => filters.some(([f, op, v]) =>
        f === 'createdBy' && op === '==' && !!uid && (v === uid || v === 'teacher'));
    const makeQuery = (name, filters) => ({
        where: (field, op, value) => makeQuery(name, filters.concat([[field, op, value]])),
        limit: () => makeQuery(name, filters),
        get: async () => {
            calls.queries.push({ name, filters });
            if (name === 'teams' && !ownerScoped(filters)) {
                throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
            }
            const docs = rows(name)
                .filter(([, t]) => filters.every((c) => hit(t, c)))
                .map(([id, t]) => ({ id, data: () => JSON.parse(JSON.stringify(t)) }));
            return { docs, empty: docs.length === 0, forEach: (fn) => docs.forEach(fn) };
        },
    });
    const otherDoc = (name, id) => ({
        get: async () => ({ id, exists: col(name).has(id), data: () => col(name).get(id) }),
        set: async (data, opts) => {
            calls.sets.push({ name, id, data });
            col(name).set(id, opts && opts.merge && col(name).has(id) ? { ...col(name).get(id), ...data } : { ...data });
        },
        update: async (data) => {
            if (!col(name).has(id)) throw Object.assign(new Error('No document to update'), { code: 'not-found' });
            col(name).set(id, { ...col(name).get(id), ...data });
        },
        delete: async () => { calls.deletes.push(name + '/' + id); col(name).delete(id); },
    });
    const db = {
        runTransaction: async f => f({ get: r => r.get(), set: (r, data) => r.set(data) }),
        collection: (name) => ({
            ...makeQuery(name, []),
            doc: (id) => (name !== 'teams' ? otherDoc(name, id) : {
                get: async () => {
                    const t = cloud.find((c) => c.id === id);
                    return { id, exists: !!t, data: () => (t ? JSON.parse(JSON.stringify(t)) : undefined) };
                },
                set: async (data) => {
                    calls.sets.push({ name, id, data });
                    const i = cloud.findIndex((t) => t.id === id);
                    if (i === -1) cloud.push(JSON.parse(JSON.stringify(data)));
                    else cloud[i] = Object.assign({}, cloud[i], data);
                },
                update: async () => {},
                delete: async () => {
                    calls.deletes.push(id);
                    const i = cloud.findIndex((t) => t.id === id);
                    if (i !== -1) cloud.splice(i, 1);
                },
            }),
        }),
    };
    return { db, calls };
}

/** The signed-in teacher of every realm below, unless a test says otherwise. */
const TEACHER = 'teacher-A';

/**
 * Load pseudonymised-ids.js + team-manager.js in one isolated realm with a
 * fresh (empty) localStorage — i.e. a brand-new browser/device.
 * @param {Object} opts  cloud — cloud team docs;  registry — T### numbers
 *   with a pseudonymised_ids registry doc;  localTeams — pre-seeded
 *   marsvet_teams store;  appStateSpecId — map passed-classId → resolved id;
 *   uid — the signed-in teacher (TEACHER by default, null for signed out),
 *   which TeamManager reads from firebase.auth().currentUser.
 */
function loadFresh(opts = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    if (opts.localTeams) {
        store.set('marsvet_teams', JSON.stringify({ teams: opts.localTeams }));
    }
    const cloud = opts.cloud || [];
    const uid = opts.uid === undefined ? TEACHER : opts.uid;
    const { db, calls } = makeDb(cloud, uid, opts.registry);
    // Only what _currentTeacherUid reads (no firestore(): window.db is the db).
    const firebase = { apps: [{}], auth: () => ({ currentUser: uid ? { uid } : null }) };
    const win = { localStorage, db, firebase };
    if (opts.appStateSpecId) {
        win.AppState = { getClassSpecId: (c) => opts.appStateSpecId[c] || null };
    }
    const ctx = {
        window: win,
        localStorage,
        firebase,
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(pseudoCode, ctx);
    vm.runInNewContext(teamCode, ctx);
    return { TeamManager: win.TeamManager, PseudonymisedIds: win.PseudonymisedIds, cloud, calls, store, win };
}

test('fresh device: hydrate then create — existing cloud teams are never overwritten', async () => {
    // Browser A created T001/T002 for class C01; the test runs as browser B
    // (empty), the same teacher signed in — the owner the hydration lists.
    const { TeamManager, cloud, calls } = loadFresh({
        cloud: [
            { id: 'T001', name: 'Team Phoenix', code: 'MARS-UUKB', classId: 'C01', isActive: true, members: [], roster: ['maria@example.com'], createdBy: TEACHER },
            { id: 'T002', name: 'Team Atlas', code: 'MARS-ZZAA', classId: 'C01', isActive: true, members: [], roster: [], createdBy: TEACHER },
        ],
    });

    const res = await TeamManager.refreshClassTeamsFromCloud('C01');
    assert.equal(res.ok, true);
    assert.equal(TeamManager.getAllTeams('C01').map((t) => t.id).sort().join(','), 'T001,T002');

    const created = TeamManager.createTeam({ classId: 'C01' });
    assert.equal(created.id, 'T003', 'fresh device must mint PAST the hydrated cloud ids, not restart at T001');
    assert.equal(await created.synced, true);
    assert.ok(calls.sets.every((s) => s.id !== 'T001' && s.id !== 'T002'),
        'no write may touch the pre-existing cloud teams');
    const t001 = cloud.find((t) => t.id === 'T001');
    assert.equal(t001.code, 'MARS-UUKB', 'original team code must survive');
    assert.equal(Array.prototype.join.call(t001.roster, ','), 'maria@example.com', 'original roster must survive');
});

test('createTeam bumps the mint counter from the local store even offline', () => {
    // Hydrated store contains T005 but the pseudonym counter is fresh (=1).
    const { TeamManager } = loadFresh({
        localTeams: [{ id: 'T005', name: 'Team Nova', code: 'MARS-AAAA', classId: 'C01', isActive: true, members: [] }],
    });
    const created = TeamManager.createTeam({ classId: 'C01' });
    assert.equal(created.id, 'T006');
});

test('createTeam resolves the class id via AppState.getClassSpecId (synced truth)', () => {
    const { TeamManager } = loadFresh({
        appStateSpecId: { 'HVAC QA A': 'C01' },
    });
    const created = TeamManager.createTeam({ classId: 'HVAC QA A' });
    assert.equal(created.classId, 'C01',
        'the synced specId must win — never a freshly allocated per-device C##');
});

test('refreshClassTeamsFromCloud replaces the class cache (cross-device deletes propagate) and scopes by class', async () => {
    const { TeamManager, calls } = loadFresh({
        localTeams: [
            { id: 'T001', name: 'A', code: 'MARS-AAAA', classId: 'C01', isActive: true, members: [] },
            { id: 'T002', name: 'B', code: 'MARS-BBBB', classId: 'C01', isActive: true, members: [] },
            { id: 'T009', name: 'Other', code: 'MARS-CCCC', classId: 'C02', isActive: true, members: [] },
        ],
        // Another device deleted T001; the cloud now has only T002 for C01.
        cloud: [{ id: 'T002', name: 'B', code: 'MARS-BBBB', classId: 'C01', isActive: true, members: [], createdBy: TEACHER }],
    });
    const res = await TeamManager.refreshClassTeamsFromCloud('C01');
    assert.equal(res.ok, true);
    assert.equal(TeamManager.getAllTeams('C01').map((t) => t.id).join(','), 'T002',
        'a team deleted on another device must disappear here');
    assert.equal(TeamManager.getAllTeams('C02').map((t) => t.id).join(','), 'T009',
        'other classes are untouched');
    // The class scope is still in the query, beside the owner filter the
    // rules require: one read per owner value (the uid, the legacy stamp).
    const reads = calls.queries.filter((q) => q.name === 'teams');
    assert.equal(reads.map((q) => q.filters.find(([f]) => f === 'createdBy')[2]).sort().join(','), 'teacher,' + TEACHER);
    assert.ok(reads.every((q) => q.filters.some(([f, op, v]) => f === 'classId' && op === '==' && v === 'C01')),
        'every read keeps the classId clause');
});

test('refresh failure keeps the local cache (offline-safe)', async () => {
    // Signed in, so the refresh really reads the cloud (signed out there is
    // nothing a teacher may read).
    const { TeamManager } = loadFresh({
        localTeams: [{ id: 'T001', name: 'A', code: 'MARS-AAAA', classId: 'C01', isActive: true, members: [] }],
    });
    // break the db
    TeamManager._getDb = () => ({ collection: () => { throw new Error('offline'); } });
    const res = await TeamManager.refreshClassTeamsFromCloud('C01');
    assert.equal(res.ok, false);
    assert.equal(TeamManager.getAllTeams('C01').map((t) => t.id).join(','), 'T001');
});

test('Start cannot count an empty offline query as a class with no teams', async () => {
    const { TeamManager } = loadFresh({
        localTeams: [{ id: 'T001', classId: 'C01', createdBy: TEACHER, isActive: true, members: [] }],
    });
    const query = {
        where() { return this; },
        async get(opts) {
            if (opts && opts.source === 'server') throw new Error('unavailable');
            return { docs: [], metadata: { fromCache: true } };
        },
    };
    TeamManager._getDb = () => ({ collection: () => query });
    const res = await TeamManager.refreshClassTeamsFromCloud('C01');
    assert.equal(res.ok, false, 'Start cannot tell how many teams there are');
    assert.equal(TeamManager.getAllTeams('C01').map((t) => t.id).join(','), 'T001');
});

test('syncTeamCounterFromCloud advances past the GLOBAL max across classes', async () => {
    // T007 is a colleague's team in another class: its doc is not this
    // teacher's to list, but every mint registers its T### in
    // pseudonymised_ids, and the census counts that registry.
    const { TeamManager } = loadFresh({
        cloud: [{ id: 'T007', name: 'Elsewhere', code: 'MARS-DDDD', classId: 'C02', isActive: true, members: [], createdBy: 'teacher-B' }],
        registry: ['T007'],
    });
    assert.equal(await TeamManager.syncTeamCounterFromCloud(), true);
    // Creating for a DIFFERENT class must still not collide with C02's T007.
    const created = TeamManager.createTeam({ classId: 'C01' });
    assert.equal(created.id, 'T008');
});

test('PseudonymisedIds.bumpTeamCounterTo is monotonic', () => {
    const { PseudonymisedIds } = loadFresh({});
    PseudonymisedIds.bumpTeamCounterTo(6);
    PseudonymisedIds.bumpTeamCounterTo(3);        // must not lower it
    PseudonymisedIds.bumpTeamCounterTo('nope');   // garbage ignored
    assert.equal(PseudonymisedIds.mintTeamId('C01'), 'T006');
});

test('a new team whose reply got lost is saved once, under its first number', async () => {
    const r = loadFresh();
    const run = r.win.db.runTransaction;
    r.win.db.runTransaction = async (f) => { await run(f); return run(f); };   // Firestore asks again
    const made = r.TeamManager.createTeam({ classId: 'C01' });
    assert.equal(await made.synced, true);
    assert.deepEqual(r.cloud.map((t) => t.id), ['T001']);
    assert.equal(r.TeamManager.getTeamByCode(made.code).id, 'T001');
});
