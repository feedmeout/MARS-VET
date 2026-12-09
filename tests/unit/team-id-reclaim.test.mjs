/**
 * Setup churn silently pushed teams out of the research pipeline.
 *
 * The T### mint counter is device-local and strictly monotonic:
 * bumpTeamCounterTo only ever RAISES it, and deleteTeam never touched it. So
 * every "Create 6 teams → Delete All" cycle BURNED six counter values that
 * nothing was using. After MAX_TEAMS = 150 total mints on one device — about
 * 25 cycles of the setup churn a QA pass does — mintTeamId returned null and
 * createTeam fell through to
 *
 *     teamId = 'team_' + Date.now() + '_' + Math.random()...
 *
 * That team works perfectly in the app. It is INVISIBLE to the research
 * pipeline: _maxSpecTeamNum stops recognising it (so the collision guard
 * degrades too), and every export keyed on T### loses the team entirely. The
 * teacher was told "Created 6 teams!" either way.
 *
 * Two halves:
 *
 *   RECLAIM — syncTeamCounterFromCloud reads every number in use, so
 *   together with the local store it is a complete census. Numbers above that
 *   max are genuinely free, and the counter may now come back down to meet it.
 *   That is what makes exhaustion practically unreachable. (It read the WHOLE
 *   teams collection; firestore.rules now let a teacher list only their own
 *   and legacy teams, so it counts the T### registry — pseudonymised_ids/
 *   team_T###, which a delete prunes unless the id is retired — plus the
 *   teacher's own teams.)
 *
 *   REFUSE — if it happens anyway, createTeam returns null instead of minting
 *   a legacy id. A team the analysis cannot see is worse than a team that was
 *   not created, and the teacher is now told which happened.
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
const TMUI = read('ar-app/js/team-manager-ui.js');
const I18N = read('ar-app/js/login-i18n.js');

// Code only — the fix quotes the old monotonic rule in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * PseudonymisedIds + TeamManager in one realm over a Map-backed localStorage,
 * signed in as `uid`, with a fake Firestore standing in for the cloud: docs
 * per collection, chainable where() ('==' and 'array-contains'), doc
 * get / set (merge) / update / delete. Writes land when they are made, so the
 * mint's registry doc and the team doc are there as soon as createTeam
 * returns. A teams LIST must filter createdBy on the signed-in uid or the
 * legacy 'teacher' stamp, or it is refused with permission-denied, as
 * firestore.rules now refuse it. `cloud.put` seeds a doc another device
 * wrote; while `cloud.offline` is set every call fails, as with no
 * connection.
 */
function realm({ uid = 'teacher-A' } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const cols = new Map();
    const col = (name) => cols.get(name) || cols.set(name, new Map()).get(name);
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const err = (code, message) => Object.assign(new Error(message), { code });
    const cloud = {
        offline: false,
        put: (name, id, data) => { col(name).set(id, clone(data)); },
        ids: (name) => [...col(name).keys()].sort().join(','),
    };
    const reach = () => { if (cloud.offline) throw err('unavailable', 'offline'); };
    const hit = (d, [f, op, v]) => (op === 'array-contains' ? Array.isArray(d[f]) && d[f].includes(v) : d[f] === v);
    const ref = (name, id) => ({
        id,
        get: async () => {
            reach();
            const d = col(name).get(id);
            return { id, exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)) };
        },
        set: async (data, opts) => {
            reach();
            const cur = col(name).get(id);
            col(name).set(id, opts && opts.merge && cur ? { ...cur, ...clone(data) } : clone(data));
        },
        update: async (data) => {
            reach();
            const cur = col(name).get(id);
            if (cur === undefined) throw err('not-found', 'No document to update');
            col(name).set(id, { ...cur, ...clone(data) });
        },
        delete: async () => { reach(); col(name).delete(id); },
    });
    const query = (name, filters) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        get: async () => {
            reach();
            if (name === 'teams' && !filters.some(([f, op, v]) =>
                f === 'createdBy' && op === '==' && !!uid && (v === uid || v === 'teacher'))) {
                throw err('permission-denied', 'Missing or insufficient permissions.');
            }
            const docs = [...col(name)].filter(([, d]) => filters.every((c) => hit(d, c)))
                .map(([id, d]) => ({ id, ref: ref(name, id), data: () => clone(d) }));
            return { docs, empty: docs.length === 0, size: docs.length, forEach: (fn) => docs.forEach(fn) };
        },
    });
    const db = { collection: (name) => ({ ...query(name, []), doc: (id) => ref(name, id) }) };
    // firebase.auth().currentUser is where TeamManager finds the signed-in teacher.
    const firebase = { apps: [{}], auth: () => ({ currentUser: uid ? { uid } : null }), firestore: () => db };
    const win = { localStorage, db, firebase };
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
    return { P: win.PseudonymisedIds, TM: TeamManager, store, cloud, ctx };
}

const counterOf = (P) => P.getAllMappings().nextTeamNum;

/** Delete All as the hub's confirm runs it: every delete awaited before anything else. */
const deleteAll = (r, teams) => Promise.all(teams.map((t) => r.TM.deleteTeam(t.id)));

// ---------------------------------------------------------------------------
// RECLAIM.
// ---------------------------------------------------------------------------

test('deleting every team frees the numbers again', async () => {
    // The finding, driven end to end: create, delete all, re-sync, create.
    const r = realm();
    const made = r.TM.createMultipleTeams(6, { classId: 'C01' });
    // .join over deepEqual: arrays built inside the VM realm have a different
    // Array.prototype, so deepEqual fails on identity for equal contents.
    assert.equal(made.map(t => t.id).join(','), 'T001,T002,T003,T004,T005,T006');
    assert.equal(r.cloud.ids('pseudonymised_ids'), 'team_T001,team_T002,team_T003,team_T004,team_T005,team_T006',
        'every mint registers its number');

    await deleteAll(r, made);
    assert.equal(r.TM.getAllTeams().length, 0);
    assert.equal(r.cloud.ids('teams'), '', 'and the cloud docs went with them');
    assert.equal(r.cloud.ids('pseudonymised_ids'), '',
        'and so did their registry ids, which the census counts: nobody ever sat on these teams');

    await r.TM.syncTeamCounterFromCloud();
    const again = r.TM.createMultipleTeams(6, { classId: 'C01' });
    assert.equal(again.map(t => t.id).join(','), 'T001,T002,T003,T004,T005,T006',
        'the same six numbers, not T007–T012');
});

test('the OLD counter really did only climb — demonstrated', () => {
    // bumpTeamCounterTo in full. Six mints, six deletions, counter still 7.
    const r = realm();
    const made = r.TM.createMultipleTeams(6, { classId: 'C01' });
    assert.equal(counterOf(r.P), 7);
    made.forEach(t => r.TM.deleteTeam(t.id));
    r.P.bumpTeamCounterTo(1);                  // what a "reset" used to be able to do
    assert.equal(counterOf(r.P), 7, 'monotonic: the numbers stayed burned');
});

test('25 create/delete-all cycles no longer exhaust the range', async () => {
    // ~150 mints was the whole budget. The loop below is the scenario the finding
    // describes as the QA owner's normal working day.
    const r = realm();
    for (let cycle = 0; cycle < 30; cycle++) {
        const made = r.TM.createMultipleTeams(6, { classId: 'C01' });
        assert.equal(made.length, 6, 'cycle ' + cycle + ' created only ' + made.length);
        made.forEach(t => assert.match(t.id, /^T\d{3}$/,
            'cycle ' + cycle + ' minted a legacy id: ' + t.id));
        await deleteAll(r, made);
        await r.TM.syncTeamCounterFromCloud();
    }
});

test('LIVE teams are never reclaimed out from under themselves', async () => {
    // The collision the monotonic bump existed to prevent: re-minting a live
    // id makes syncToFirebase's set() silently overwrite that team.
    const r = realm();
    const made = r.TM.createMultipleTeams(4, { classId: 'C01' });
    await r.TM.deleteTeam(made[3].id);         // only the last one goes
    await r.TM.syncTeamCounterFromCloud();
    assert.ok(counterOf(r.P) >= 4, 'T001–T003 are still in use: ' + counterOf(r.P));
});

test('a team that exists ONLY in the cloud still holds its number', async () => {
    // Another device created T001–T005; the local browser has never seen them.
    // Reclaiming from the local store alone would re-mint straight over them.
    // The census sees such a team two ways, and each is enough on its own.
    const FIVE = ['T001', 'T002', 'T003', 'T004', 'T005'];

    // A colleague's: the team docs are not this teacher's to list, but every
    // mint registered its number in pseudonymised_ids, which holds no names.
    const viaRegistry = realm();
    for (const id of FIVE) {
        viaRegistry.cloud.put('teams', id, { id, classId: 'C01', createdBy: 'teacher-B' });
        viaRegistry.cloud.put('pseudonymised_ids', 'team_' + id, { entityType: 'team', internalId: id, pseudoId: id });
    }
    assert.equal(await viaRegistry.TM.syncTeamCounterFromCloud(), true);
    assert.equal(counterOf(viaRegistry.P), 6);
    assert.equal(viaRegistry.TM.createTeam({ classId: 'C01' }).id, 'T006');

    // The teacher's own, from their other browser, whose registry writes
    // never landed: their own team docs, which they may list, hold the numbers.
    const viaOwnTeams = realm();
    for (const id of FIVE) {
        viaOwnTeams.cloud.put('teams', id, { id, classId: 'C01', createdBy: 'teacher-A' });
    }
    assert.equal(await viaOwnTeams.TM.syncTeamCounterFromCloud(), true);
    assert.equal(counterOf(viaOwnTeams.P), 6);
    assert.equal(viaOwnTeams.TM.createTeam({ classId: 'C01' }).id, 'T006');
});

test('a team that exists ONLY locally (created offline) also holds its number', async () => {
    // The mirror case: no cloud doc yet, so the cloud census alone would
    // reclaim a live id. Both sides have to be counted.
    const r = realm();
    r.cloud.offline = true;                    // neither the team doc nor its registry doc lands
    const offline = r.TM.createTeam({ classId: 'C01' });
    r.cloud.offline = false;
    assert.equal(offline.id, 'T001');
    assert.equal(r.cloud.ids('teams') + r.cloud.ids('pseudonymised_ids'), '', 'no cloud trace of it');
    await r.TM.syncTeamCounterFromCloud();
    assert.equal(counterOf(r.P), 2, 'not reclaimed back to 1');
    assert.equal(r.TM.createTeam({ classId: 'C01' }).id, 'T002');
});

test('an empty deployment rests at 1, never below', () => {
    const r = realm();
    r.P.setTeamCounterFromLiveSet(1);
    assert.equal(counterOf(r.P), 1);
    for (const bad of [0, -3, NaN, null, undefined, 'five']) {
        r.P.setTeamCounterFromLiveSet(bad);
        assert.equal(counterOf(r.P), 1, 'a miscount must not move the counter: ' + String(bad));
    }
});

test('the reclaim is the ONLY way down, and it is a separate method', () => {
    // bumpTeamCounterTo stays monotonic. Every caller that is not a complete
    // census keeps the old, safe behaviour.
    const r = realm();
    r.P.bumpTeamCounterTo(50);
    assert.equal(counterOf(r.P), 50);
    r.P.bumpTeamCounterTo(10);
    assert.equal(counterOf(r.P), 50, 'bump still refuses to lower');
    r.P.setTeamCounterFromLiveSet(10);
    assert.equal(counterOf(r.P), 10, 'the census may');
});

test('only the census calls the reclaim, and it reads every registered number', () => {
    // The method carries an obligation the caller has to meet. A second
    // caller reading a partial set would re-mint a live id.
    const callers = ['ar-app/js/team-manager.js', 'ar-app/js/team-manager-ui.js',
                     'ar-app/app.js', 'ar-app/js/demo-mode.js']
        .map(read).map(code).join('\n');
    const uses = (callers.match(/setTeamCounterFromLiveSet\(/g) || []).length;
    assert.equal(uses, 1, 'exactly one caller');
    const tm = code(TM);
    const at = tm.indexOf('setTeamCounterFromLiveSet(');
    const fnAt = tm.lastIndexOf('async syncTeamCounterFromCloud()', at);
    assert.notEqual(fnAt, -1, 'and it is inside syncTeamCounterFromCloud');
    // What makes it a census now: the WHOLE T### registry (every entity-type
    // team doc, not a subset such as the retired ones) and every team the
    // teacher may list (own and legacy, with no class or other refinement).
    // It no longer reads every team: the rules refuse a teacher that read.
    const fn = tm.slice(fnAt, at);
    assert.match(fn, /db\.collection\('pseudonymised_ids'\)\.where\('entityType', '==', 'team'\)\.get\(\)/);
    assert.match(fn, /this\._ownedTeamDocs\(db\)/, 'own and legacy teams, unrefined');
    assert.equal((fn.match(/\.where\(/g) || []).length, 1,
        'the entity type is the only filter: a narrower read would not be a complete census');
    // No teams LIST, which the rules would refuse. The one teams read is a
    // get by id from the registry walk: a missing team is allowed and says
    // the entry is dead; a colleague's is refused and counts as live.
    assert.ok(!/db\.collection\('teams'\)\.(get|where)\(/.test(fn), 'no teams list');
    assert.match(fn, /db\.collection\('teams'\)\.doc\(doc\.id\.slice\('team_'\.length\)\)\.get\(\)/,
        'each registry entry above the own-team max is checked against its team doc');
});

// ---------------------------------------------------------------------------
// REFUSE.
// ---------------------------------------------------------------------------

test('an exhausted range refuses instead of minting a legacy id', () => {
    const r = realm();
    r.P.MAX_TEAMS = 2;
    assert.equal(r.TM.createTeam({ classId: 'C01' }).id, 'T001');
    assert.equal(r.TM.createTeam({ classId: 'C01' }).id, 'T002');
    assert.equal(r.TM.createTeam({ classId: 'C01' }), null, 'refused, not legacy');
});

test('the OLD fallback really did produce an export-invisible id — demonstrated', () => {
    const legacyId = 'team_' + 1699000000000 + '_' + 'ab12x';
    assert.ok(!/^T\d{3}$/.test(legacyId), 'no T### export column will ever match it');
    // _maxSpecTeamNum ignores it, so it does not even protect the next mint.
    const r = realm();
    assert.equal(r.TM._maxSpecTeamNum([{ id: legacyId }]), 0);
});

test('a refused team is not written anywhere', () => {
    // Half-creating it locally would be worse than either outcome.
    const r = realm();
    r.P.MAX_TEAMS = 1;
    r.TM.createTeam({ classId: 'C01' });
    const before = r.TM.getAllTeams().length;
    r.TM.createTeam({ classId: 'C01' });
    assert.equal(r.TM.getAllTeams().length, before);
});

test('createMultipleTeams reports what it actually made', () => {
    const r = realm();
    r.P.MAX_TEAMS = 4;
    const teams = r.TM.createMultipleTeams(6, { classId: 'C01' });
    assert.equal(teams.length, 4);
    assert.ok(teams.every(Boolean), 'no null holes for the caller to trip over');
    teams.forEach(t => assert.match(t.id, /^T\d{3}$/));
});

test('the teacher is TOLD when they got fewer teams than they asked for', () => {
    // The silent half of the finding: the UI said "Created N teams!" whatever
    // N was, so a short create looked identical to a full one.
    const body = code(TMUI);
    assert.match(body, /if \(teams\.length < count\) \{/);
    assert.match(body, /team\.createdPartial/);
});

test('and that message exists in Greek, not just English', () => {
    // A teacher-facing string is not shipped until it is sayable in the
    // language the teacher is using.
    const at = I18N.indexOf("'team.createdPartial':");
    assert.notEqual(at, -1, 'must be in the shared table, not only the fallback');
    const entry = I18N.slice(at, at + 500);
    assert.match(entry, /en: 'Created \{n\} of \{requested\} teams/);
    assert.match(entry, /el: 'Δημιουργήθηκαν \{n\} από \{requested\} ομάδες/);
});

test('the module-absent fallback is UNCHANGED', () => {
    // A dashboard loading without pseudonymised-ids.js has no T### space to
    // be out of. Refusing there would break a working path to fix a
    // different one.
    const body = code(TM);
    assert.match(body, /PseudonymisedIds unavailable/);
    assert.match(body, /teamId = 'team_' \+ Date\.now\(\)/);
    // And the refusal is inside the module-PRESENT branch.
    const refuseAt = body.indexOf('Team id space exhausted');
    const presentAt = body.indexOf('if (window.PseudonymisedIds) {');
    const legacyAt = body.indexOf("teamId = 'team_' + Date.now()");
    assert.ok(presentAt < refuseAt && refuseAt < legacyAt,
        'exhaustion refuses; absence still falls back');
});

test('a realm with no PseudonymisedIds still creates a team', () => {
    // Driven, not just read.
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage };
    const ctx = {
        window: win, localStorage, console: { log() {}, warn() {}, error() {} },
        Date, Math, JSON, Object, Array, String, Number, parseInt, isFinite,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(TM, ctx);
    const team = (win.TeamManager || ctx.TeamManager).createTeam({ classId: 'default', teacherId: 'teacher-1' });
    assert.ok(team, 'must not refuse');
    assert.match(team.id, /^team_\d+_/);
});

// ---------------------------------------------------------------------------
// The registry is older than its pruning.
// ---------------------------------------------------------------------------

const reg = (n, extra = {}) => ['pseudonymised_ids', 'team_T' + String(n).padStart(3, '0'),
    { entityType: 'team', internalId: 'T' + String(n).padStart(3, '0'), pseudoId: 'T' + String(n).padStart(3, '0'), ...extra }];

test('registry entries left by teams deleted before pruning existed are cleared, and their numbers come back', async () => {
    // Every id ever minted kept its registry doc until deletes pruned it.
    // Counted as-is, a deployment that churned up to T150 would pin the
    // counter at the cap, and Create Teams would refuse everything.
    const r = realm();
    for (let n = 1; n <= 150; n++) r.cloud.put(...reg(n));
    r.cloud.put('teams', 'T001', { id: 'T001', classId: 'C01', createdBy: 'teacher-A' });
    assert.equal(await r.TM.syncTeamCounterFromCloud(), true);
    assert.equal(counterOf(r.P), 2, 'only T001 is live');
    assert.equal(r.cloud.ids('pseudonymised_ids'), 'team_T001', 'the dead entries are pruned');
});

test('the walk stops at the first entry that is live, a colleague\'s included, or retired', async () => {
    const r = realm();
    for (let n = 1; n <= 12; n++) r.cloud.put(...reg(n, n === 5 ? { retired: true } : {}));
    r.cloud.put('teams', 'T001', { id: 'T001', classId: 'C01', createdBy: 'teacher-A' });
    // A colleague's live team: the rules refuse to show it, and it holds its number.
    r.cloud.put('teams', 'T009', { id: 'T009', classId: 'C01', createdBy: 'teacher-B' });
    await r.TM.syncTeamCounterFromCloud();
    assert.equal(counterOf(r.P), 10, 'past the colleague\'s T009');
    assert.ok(!/T01[0-2]/.test(r.cloud.ids('pseudonymised_ids')), 'the dead entries above it are pruned');
    // With the colleague's team gone, the retired T005 is the floor.
    const r2 = realm();
    for (let n = 1; n <= 12; n++) r2.cloud.put(...reg(n, n === 5 ? { retired: true } : {}));
    r2.cloud.put('teams', 'T001', { id: 'T001', classId: 'C01', createdBy: 'teacher-A' });
    await r2.TM.syncTeamCounterFromCloud();
    assert.equal(counterOf(r2.P), 6, 'a retired number is never handed out again');
});

test('a refresh signed out keeps the cache; a refresh signed in keeps an unowned legacy team and stamps it', async () => {
    const out = realm({ uid: null });
    out.TM.setStoredData({ teams: [{ id: 'T003', classId: 'C01', createdBy: 'teacher-A', name: 'Kept' }] });
    const res = await out.TM.refreshClassTeamsFromCloud('C01');
    assert.equal(res.ok, false, 'signed out a teacher may read nothing: not "no teams"');
    assert.deepEqual(out.TM.getStoredData().teams.map((t) => t.id), ['T003']);

    // A team written before owner stamping has no createdBy at all, so no
    // owner-scoped query finds it. The device that knows it keeps it, reads
    // it by id, and gives it to the signed-in teacher whose device made it
    // (it was stamped with the legacy 'teacher', which every teacher reads).
    const r = realm();
    r.cloud.put('teams', 'T007', { id: 'T007', classId: 'C01', name: 'Old team' });
    r.TM.setStoredData({ teams: [{ id: 'T007', classId: 'C01', name: 'Old team' }] });
    const got = await r.TM.refreshClassTeamsFromCloud('C01');
    assert.equal(got.ok, true);
    assert.deepEqual(Array.from(got.teams, (t) => t.id), ['T007']);
    const stamped = await r.ctx.window.db.collection('teams').doc('T007').get();
    assert.equal(stamped.data().createdBy, 'teacher-A');
});
