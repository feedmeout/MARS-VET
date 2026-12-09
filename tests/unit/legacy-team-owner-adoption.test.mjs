/**
 * Teams stop being created with the legacy owner 'teacher', and the ones
 * already written can be given to their teacher.
 *
 * A team whose createdBy is missing or 'teacher' is every activated
 * teacher's (firestore.rules /teams and teacherOwnsTeam keep that escape),
 * with its students' names and e-mails in `members`, and its drafts,
 * reports, decisions and shares. team-manager.js wrote 'teacher' whenever
 * a team was created before the teacher's sign-in had restored, and its
 * cloud refresh stamped 'teacher' on unowned teams it found. Pinned:
 *   1. the push gives an unowned team to the signed-in, non-anonymous
 *      account (cache too), and never overwrites a real owner;
 *   2. the refresh gives a found unowned team to the signed-in teacher, and
 *      falls back to 'teacher' only without one;
 *   3. scripts/adopt-legacy-teams.mjs decides an owner only when the team's
 *      sessions name exactly one activated teacher, and applies it only to a
 *      team still unowned when it is re-read;
 *   4. the script names its project, is a dry run unless --confirm=<project>
 *      repeats it, and writes nothing in a dry run;
 *   5. createTeam makes a team only with the signed-in teacher's uid as its
 *      owner (the rules refuse one without it), and mints no id otherwise.
 *
 * Fails against the unmodified tree: 4 of 4 (no claim, a 'teacher' stamp,
 * and no script).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TM = read('ar-app/js/team-manager.js');
const SCRIPT = resolve(repo, 'scripts/adopt-legacy-teams.mjs');

function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let depth = 0, i = start + signature.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
}

test('the push gives an unowned team to the signed-in teacher, never over a real owner', () => {
    const claim = lift(TM, '_claimUnownedTeam(team) {');
    const run = (user, team, cached) => {
        const store = { teams: cached };
        const window = { firebase: true };
        const firebase = { auth: () => ({ currentUser: user }), apps: [{}] };
        // eslint-disable-next-line no-new-func
        const tm = new Function('window', 'firebase', 'store', `return { ${claim},
            getStoredData() { return store; }, setStoredData(s) { store.saved = true; } };`)(window, firebase, store);
        return { ok: tm._claimUnownedTeam(team), team, store };
    };
    const t1 = { id: 'T001', createdBy: 'teacher' };
    const r1 = run({ uid: 't-1', isAnonymous: false }, t1, [{ id: 'T001', createdBy: 'teacher' }]);
    assert.equal(r1.ok, true);
    assert.equal(t1.createdBy, 't-1');
    assert.equal(r1.store.teams[0].createdBy, 't-1', 'the cache too');
    const t2 = { id: 'T002' };
    run({ uid: 't-1', isAnonymous: false }, t2, []);
    assert.equal(t2.createdBy, 't-1', 'a team with no owner field at all');
    const t3 = { id: 'T003', createdBy: 'teacher' };
    assert.equal(run({ uid: 'anon-1', isAnonymous: true }, t3, []).ok, false);
    assert.equal(t3.createdBy, 'teacher', 'never an anonymous session');
    const t4 = { id: 'T004', createdBy: 't-2' };
    assert.equal(run({ uid: 't-1', isAnonymous: false }, t4, []).ok, false);
    assert.equal(t4.createdBy, 't-2', 'a real owner stays');
    const push = lift(TM, 'async syncToFirebase(team) {');
    assert.ok(push.indexOf('this._claimUnownedTeam(team);') < push.indexOf("db.collection('teams').doc(team.id).set(data"),
        'claimed before the write');
});

test('a team is made only with its owner, and no id is minted for one that is not', () => {
    // firestore.rules refuse a new team without the creator's uid, so a team
    // made before the sign-in restores would stay on the device, unowned.
    const run = (user) => {
        const store = new Map();
        let mints = 0;
        const localStorage = {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        };
        const firebase = { apps: [{}], auth: () => ({ currentUser: user }) };
        const win = {
            localStorage, firebase,
            PseudonymisedIds: { isSpecFormat: () => true, mintTeamId: () => { mints++; return 'T001'; } },
        };
        const ctx = { window: win, localStorage, firebase, console: { log() {}, warn() {}, error() {} },
            Date, Math, JSON, Object, Array, String, Number, parseInt, isFinite };
        ctx.globalThis = ctx;
        vm.createContext(ctx);
        vm.runInContext(TM, ctx);
        const T = win.TeamManager || ctx.TeamManager;
        T.syncToFirebase = async () => true;
        return { team: T.createTeam({ classId: 'C01' }), mints, cached: store.size };
    };
    const none = run(null);
    assert.equal(none.team, null, 'no team without a signed-in teacher');
    assert.equal(none.mints, 0, 'and no T### burned for it');
    assert.equal(none.cached, 0, 'nor a cached copy');
    const made = run({ uid: 't-1', isAnonymous: false });
    assert.equal(made.team.createdBy, 't-1');
    assert.equal(made.mints, 1);
    assert.doesNotMatch(TM, /createdBy: [^\n]*'teacher'/, 'the legacy stamp is never written on a new team');
});

test('the refresh gives a found unowned team to the signed-in teacher', () => {
    const refresh = lift(TM, 'async refreshClassTeamsFromCloud(');
    assert.match(refresh, /const owner = \(_uid && !\(firebase\.auth\(\)\.currentUser \|\| \{\}\)\.isAnonymous\) \? _uid : 'teacher';/);
    assert.match(refresh, /await ref\.update\(\{ createdBy: owner \}\)/);
    assert.doesNotMatch(refresh, /update\(\{ createdBy: 'teacher' \}\)/);
});

// A fake Admin SDK surface: teams, teachers, sessions with count().
function fakeDb(seed) {
    const docs = new Map(Object.entries(seed));
    const writes = [];
    const query = (coll, filters = []) => ({
        where: (f, op, v) => query(coll, [...filters, [f, v]]),
        count: () => ({ get: async () => ({ data: () => ({ count: rows(coll, filters).length }) }) }),
        get: async () => ({ docs: rows(coll, filters).map(([p, d]) => ({ id: p.split('/')[1], data: () => d })) }),
        doc: (id) => ({ path: `${coll}/${id}` }),
    });
    const rows = (coll, filters) => [...docs.entries()].filter(([p, d]) =>
        p.startsWith(coll + '/') && filters.every(([f, v]) => d[f] === v));
    return {
        writes, docs,
        collection: (c) => query(c),
        runTransaction: async (fn) => fn({
            get: async (ref) => ({ exists: docs.has(ref.path), data: () => docs.get(ref.path) }),
            update: (ref, patch) => { writes.push([ref.path, patch]); docs.set(ref.path, { ...docs.get(ref.path), ...patch }); },
        }),
    };
}
const seed = () => ({
    'teams/T001': { createdBy: 'teacher', name: 'A' },
    'teams/T002': { name: 'B' },
    'teams/T003': { createdBy: 'teacher', name: 'C' },
    'teams/T004': { createdBy: 'teacher', name: 'D' },
    'teams/T005': { createdBy: 'tB', name: 'E' },
    'teachers/tA': { activated: true }, 'teachers/tB': { activated: true }, 'teachers/tX': { activated: false },
    'sessions/s1': { teamId: 'T001', teacherUid: 'tA' }, 'sessions/s2': { teamId: 'T001', teacherUid: 'tA' },
    'sessions/s3': { teamId: 'T002', teacherUid: 'tB' },
    'sessions/s4': { teamId: 'T003', teacherUid: 'tA' }, 'sessions/s5': { teamId: 'T003', teacherUid: 'tB' },
});

test('the script decides an owner only from one teacher\'s sessions, and applies it only to a team still unowned', async () => {
    assert.ok(existsSync(SCRIPT), 'scripts/adopt-legacy-teams.mjs');
    const S = await import(pathToFileURL(SCRIPT).href);
    const db = fakeDb(seed());
    const plan = await S.planAdoptions(db);
    const by = Object.fromEntries(plan.map((p) => [p.teamId, p.owner]));
    assert.deepEqual(by, { T001: 'tA', T002: 'tB', T003: null, T004: null }, 'two teachers or none: kept; a real owner is not listed');
    db.docs.set('teams/T002', { createdBy: 'tB-meanwhile', name: 'B' });
    const r = await S.applyAdoptions(db, plan);
    assert.deepEqual(r, { written: 1, skipped: 1, failed: 0 });
    assert.equal(db.docs.get('teams/T001').createdBy, 'tA');
    assert.equal(db.docs.get('teams/T002').createdBy, 'tB-meanwhile', 'changed meanwhile: left alone');
    assert.equal(db.docs.get('teams/T003').createdBy, 'teacher');
});

test('the script names its project and is a dry run unless --confirm repeats it', async () => {
    assert.ok(existsSync(SCRIPT), 'scripts/adopt-legacy-teams.mjs');
    const S = await import(pathToFileURL(SCRIPT).href);
    const quiet = async (fn) => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };
    await assert.rejects(S.main([], {}, { db: fakeDb(seed()) }), /Name the project/);
    const dry = fakeDb(seed());
    assert.equal(await quiet(() => S.main(['--project', 'ar-vet'], {}, { db: dry })), 0);
    assert.deepEqual(dry.writes, [], 'a dry run writes nothing');
    await assert.rejects(S.main(['--project', 'ar-vet', '--confirm'], {}, { db: fakeDb(seed()) }), /confirm it by name/);
    const live = fakeDb(seed());
    assert.equal(await quiet(() => S.main(['--project', 'ar-vet', '--confirm=ar-vet'], {}, { db: live })), 0);
    assert.equal(live.writes.length, 2);
    assert.ok(!/console\.log\([^)]*\b(members|email|roster|name)\b/.test(read('scripts/adopt-legacy-teams.mjs')),
        'the output never prints a student\'s name or e-mail');
});
