/**
 * Paper-arm access control — the class pin must reach every team doc.
 *
 * Pins the fix for the field-reported access-control breach: a class pinned
 * to PAPER_ASYMMETRIC still carried its sandbox "Test Team" with the
 * hardcoded AR_ASYMMETRIC seed condition, and the rostered student — whose
 * app trusts team.condition as its ONLY authority (students cannot read the
 * teacher-scoped conditionAssignments pin) — was walked straight into the AR
 * experience instead of the paper-class notice.
 *
 * Pinned behaviour:
 *   - ensureSandboxTeam seeds with the class pin when one is supplied, and
 *     falls back to the legacy AR_ASYMMETRIC test default only without one;
 *   - ensureSandboxTeam HEALS an existing sandbox team whose condition
 *     contradicts the supplied pin (and syncs the fix to the cloud);
 *   - setClassCondition restamps teams hydrated from the cloud and pushes
 *     the corrected condition back to the cloud doc;
 *   - ConditionSystem accepts PAPER_* and reports paper authoritatively from
 *     both the in-memory value and the persisted blob.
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
const conditionCode = JS('condition-system.js');

/**
 * Minimal Firestore compat stub (see team-id-collision.test.mjs). `cloud` is
 * the live `teams` collection (doc id = team.id); every other collection
 * (the pseudonymised_ids registry the mint writes) is kept apart. where()
 * chains, with '==' and 'array-contains'. A teams LIST must filter createdBy
 * on the signed-in uid or the legacy 'teacher' stamp, or it is refused with
 * permission-denied, as firestore.rules now refuse it.
 */
function makeDb(cloud, uid) {
    const calls = { sets: [], queries: [] };
    const others = new Map();
    const rows = (name) => (name === 'teams'
        ? cloud.map((t) => [t.id, t])
        : [...(others.get(name) || new Map())]);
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
    const otherDoc = (name, id) => {
        if (!others.has(name)) others.set(name, new Map());
        const col = others.get(name);
        return {
            get: async () => ({ id, exists: col.has(id), data: () => col.get(id) }),
            set: async (data, opts) => {
                calls.sets.push({ name, id, data });
                col.set(id, opts && opts.merge && col.has(id) ? { ...col.get(id), ...data } : { ...data });
            },
            update: async (data) => {
                if (!col.has(id)) throw Object.assign(new Error('No document to update'), { code: 'not-found' });
                col.set(id, { ...col.get(id), ...data });
            },
            delete: async () => { col.delete(id); },
        };
    };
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
                // The fake update was `async () => {}`, a no-op. It was harmless
                // while setClassCondition wrote through set(), but that write
                // also carried the teacher's stale members[] over students who
                // had joined, so the teacher path now uses a field-scoped
                // update(). Against a no-op fake the condition restamp below
                // silently vanished and the test failed for a harness reason,
                // not a product one. Apply the fields, as Firestore does.
                update: async (data) => {
                    calls.updates = calls.updates || [];
                    calls.updates.push({ id, data });
                    const i = cloud.findIndex((t) => t.id === id);
                    if (i === -1) throw new Error('No document to update');
                    cloud[i] = Object.assign({}, cloud[i], data);
                },
                delete: async () => {},
            }),
        }),
    };
    return { db, calls };
}

const TEACHER = 'teacher-A';

/**
 * Fresh isolated realm: pseudonymised-ids + team-manager (+ condition-system),
 * signed in as `opts.uid` (TEACHER by default; null for signed out), which
 * TeamManager reads from firebase.auth().currentUser.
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
    if (opts.storeSeed) {
        for (const [k, v] of Object.entries(opts.storeSeed)) store.set(k, v);
    }
    const cloud = opts.cloud || [];
    const uid = opts.uid === undefined ? TEACHER : opts.uid;
    const { db, calls } = makeDb(cloud, uid);
    // Only what _currentTeacherUid reads: no firestore() here, so every path
    // that probes window.firebase.firestore behaves as it did without one.
    const firebase = { apps: [{}], auth: () => ({ currentUser: uid ? { uid } : null }) };
    const win = {
        localStorage,
        db,
        firebase,
        addEventListener() {},
        dispatchEvent() {},
    };
    const ctx = {
        window: win,
        localStorage,
        firebase,
        document: { addEventListener() {} },
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(pseudoCode, ctx);
    vm.runInNewContext(teamCode, ctx);
    if (opts.withConditionSystem) vm.runInNewContext(conditionCode, ctx);
    return {
        TeamManager: win.TeamManager,
        ConditionSystem: win.ConditionSystem,
        cloud, calls, store,
    };
}

const tick = () => new Promise((r) => setImmediate(r));

test('ensureSandboxTeam seeds with the class pin — a PAPER-pinned class never mints an AR team', async () => {
    const { TeamManager, cloud } = loadFresh({});
    const t = TeamManager.ensureSandboxTeam('C00', 'PAPER_ASYMMETRIC');
    assert.equal(t.condition, 'PAPER_ASYMMETRIC',
        'the pin outranks the hardcoded AR_ASYMMETRIC test default');
    assert.equal(await t.synced, true);
    const cloudDoc = cloud.find((c) => c.id === t.id);
    assert.equal(cloudDoc && cloudDoc.condition, 'PAPER_ASYMMETRIC',
        'the seeded condition must reach the cloud doc the student app reads');
});

test('ensureSandboxTeam heals an existing sandbox team that contradicts the pin', async () => {
    const { TeamManager, cloud } = loadFresh({
        localTeams: [{
            id: 'T001', name: 'Test Team', code: 'MARS-1234', classId: 'C00',
            condition: 'AR_ASYMMETRIC', isActive: true, members: [], roster: ['student.one@example.org'],
        }],
        cloud: [{
            id: 'T001', name: 'Test Team', code: 'MARS-1234', classId: 'C00',
            condition: 'AR_ASYMMETRIC', isActive: true, members: [], roster: ['student.one@example.org'],
        }],
    });
    const t = TeamManager.ensureSandboxTeam('C00', 'PAPER_ASYMMETRIC');
    assert.equal(t.condition, 'PAPER_ASYMMETRIC', 'existing sandbox team is restamped to the pin');
    await tick();
    assert.equal(cloud.find((c) => c.id === 'T001').condition, 'PAPER_ASYMMETRIC',
        'the healed condition must sync to the cloud');
    assert.equal(t.roster.join(','), 'student.one@example.org', 'the roster survives the heal');
});

test('ensureSandboxTeam without a pin keeps the legacy AR_ASYMMETRIC default', () => {
    const { TeamManager } = loadFresh({});
    assert.equal(TeamManager.ensureSandboxTeam('C00').condition, 'AR_ASYMMETRIC');
});

test('ensureSandboxTeam ignores a garbage pin value', () => {
    const { TeamManager } = loadFresh({});
    assert.equal(TeamManager.ensureSandboxTeam('C00', 'GARBAGE').condition, 'AR_ASYMMETRIC');
});

test('setClassCondition restamps cloud-hydrated teams and pushes the fix back to the cloud', async () => {
    // The pin was set while the LOCAL device's cache was empty (the exact
    // gap that left the cloud team AR_ASYMMETRIC): hydrate first, then reconcile.
    // Hydration reads the teams the signed-in teacher may list — their own
    // and legacy ('teacher') ones — so the cloud docs carry those owners. A
    // colleague's team on the colliding C01 is neither hydrated nor restamped.
    const { TeamManager, cloud } = loadFresh({
        cloud: [
            { id: 'T001', name: 'Test Team', code: 'MARS-1234', classId: 'C01', condition: 'AR_ASYMMETRIC', isActive: true, members: [], roster: ['student.one@example.org'], createdBy: TEACHER },
            { id: 'T002', name: 'Team Atlas', code: 'MARS-ZZAA', classId: 'C01', condition: null, isActive: true, members: [], roster: [], createdBy: 'teacher' },
            { id: 'T003', name: 'Team Vega', code: 'MARS-YYBB', classId: 'C01', condition: 'AR_ASYMMETRIC', isActive: true, members: [], roster: [], createdBy: 'teacher-B' },
        ],
    });
    const hydrated = await TeamManager.refreshClassTeamsFromCloud('C01');
    assert.equal(hydrated.ok, true, 'the owner-scoped reads landed');
    const res = TeamManager.setClassCondition('C01', 'PAPER_ASYMMETRIC');
    assert.equal(res.changed, 2, 'both the AR-stamped and the null-condition team must be restamped');
    assert.equal(await res.synced, true, 'every cloud write landed');
    assert.equal(cloud.find((c) => c.id === 'T001').condition, 'PAPER_ASYMMETRIC');
    assert.equal(cloud.find((c) => c.id === 'T002').condition, 'PAPER_ASYMMETRIC');
    assert.equal(cloud.find((c) => c.id === 'T003').condition, 'AR_ASYMMETRIC', 'a colleague\'s team is not this teacher\'s to restamp');
});

test('setClassCondition reports a failed cloud sync so the hub can warn the teacher', async () => {
    const { TeamManager } = loadFresh({
        localTeams: [
            { id: 'T001', name: 'Test Team', code: 'MARS-1234', classId: 'C01', condition: 'AR_ASYMMETRIC', isActive: true, members: [], roster: [] },
        ],
    });
    // Cloud write fails (offline blip): the local restamp still happens, but
    // synced must resolve false — the cloud copy is the one students read,
    // and a silent local-only restamp leaves them on the old arm.
    TeamManager._getDb = () => ({ collection: () => { throw new Error('offline'); } });
    const res = TeamManager.setClassCondition('C01', 'PAPER_ASYMMETRIC');
    assert.equal(res.changed, 1, 'the local copy is still healed');
    assert.equal(await res.synced, false, 'the dead cloud sync must be reported, not swallowed');
});

test('ConditionSystem accepts PAPER_* and reports paper authoritatively', () => {
    const { ConditionSystem, store } = loadFresh({ withConditionSystem: true });
    assert.equal(ConditionSystem.setCondition('PAPER_ASYMMETRIC', { setBy: 'test' }), true,
        'PAPER_* must be storable — rejecting it left a stale AR arm on the device');
    assert.equal(ConditionSystem.isPaper(), true);
    assert.equal(ConditionSystem.isPaperAuthoritative(), true);
    assert.ok(String(store.get('marsvet-condition')).includes('PAPER_ASYMMETRIC'),
        'the arm must persist for the boot-time gate');
});

test('ConditionSystem.isPaperAuthoritative holds from the persisted blob alone (cold boot)', () => {
    const { ConditionSystem } = loadFresh({
        withConditionSystem: true,
        storeSeed: {
            'marsvet-condition': JSON.stringify({ condition: 'PAPER_SYMMETRIC', setBy: 'roster_autoplace' }),
        },
    });
    // init() has not run — currentCondition is still null (script-order edge).
    assert.equal(ConditionSystem.isPaper(), false, 'precondition: in-memory value not hydrated yet');
    assert.equal(ConditionSystem.isPaperAuthoritative(), true,
        'the hard gate must catch a paper student before hydration');
});
