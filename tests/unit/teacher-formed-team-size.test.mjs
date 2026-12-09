/**
 * A team the teacher formed no longer asks its first student for a team size
 * (the demo review, decision 12, every class).
 *
 * What was wrong: "Form teams of 4" in the hub's Teams tab made new teams with
 * no size (maxSize null, captainId null). The first student of each one to
 * open the app was then asked "Choose a team size" (2 Students (Dyad), 3
 * Students, 4 Students (Standard)), although the teacher had just chosen it,
 * and a teenager tapping the first option set the team's size for the study.
 *
 * How it was seen: the review of the demo fix (the demo review, decision 12)
 * and the code: hub.html formTeams called TeamManager.createMultipleTeams
 * without the sizes it had just worked out, and app.js offers the size
 * question to the first member of any team whose `captainId` is empty (the
 * roster auto-place path and the code path both test `!team.captainId`).
 *
 * The fix: createTeam takes a `size` (createMultipleTeams a `sizes` list, one
 * per team), stores it as the team's maxSize, marks it configured and puts
 * TeamManager.FORMED_BY_TEACHER in the captain slot, so the app's own first
 * member check and the join transaction take the plain member path with the
 * teacher's size. The hub's Form teams passes the sizes. A team made without
 * a size ("+ Add Teams") still asks, as before. The mark is no student's
 * trace when a team is deleted, and a team the teacher formed keeps its size
 * when its last student leaves.
 *
 * Fails against the unmodified tree: 5 of 7 (the premise check of the app and
 * the "+ Add Teams" check pass there, as they should).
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

/** A Firestore stand-in: set/update on docs, and a transaction over them. */
function fakeFirestore() {
    const docs = {};
    const updates = [];
    const ref = (col, id) => ({
        col, id,
        set: async (data, opts) => { docs[`${col}/${id}`] = (opts && opts.merge) ? { ...(docs[`${col}/${id}`] || {}), ...data } : { ...data }; },
        update: async (data) => {
            if (!docs[`${col}/${id}`]) throw new Error('No document to update');
            updates.push({ col, id, data });
            docs[`${col}/${id}`] = { ...docs[`${col}/${id}`], ...data };
        },
        get: async () => ({ exists: !!docs[`${col}/${id}`], data: () => docs[`${col}/${id}`] }),
    });
    return {
        docs, updates,
        collection: (col) => ({ doc: (id) => ref(col, id) }),
        async runTransaction(fn) {
            return fn({
                get: async (r) => ({ exists: !!docs[`${r.col}/${r.id}`], data: () => JSON.parse(JSON.stringify(docs[`${r.col}/${r.id}`])) }),
                update: (r, data) => {
                    updates.push({ col: r.col, id: r.id, data });
                    docs[`${r.col}/${r.id}`] = { ...docs[`${r.col}/${r.id}`], ...data };
                },
            });
        },
    };
}

function loadTeamManager() {
    const db = fakeFirestore();
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: [] })]]);
    // The signed-in teacher: createTeam makes no team without an owner.
    const firebase = { apps: [{}], auth: () => ({ currentUser: { uid: 'teacher-1' } }), firestore: () => db };
    const win = { db, firebase };
    const ctx = {
        window: win,
        firebase,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: { addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(read('ar-app/js/team-manager.js'), ctx);
    return { TM: win.TeamManager || ctx.TeamManager, db };
}

const student = (n) => ({ id: 'S00' + n, name: 'Student ' + n, email: `s${n}@school.gr` });
const settle = () => new Promise((r) => setTimeout(r, 0));

test('Form teams\' sizes become the teams\' sizes, set by the teacher', () => {
    const { TM } = loadTeamManager();
    const made = TM.createMultipleTeams(3, { classId: 'C01', sizes: [4, 4, 3] });
    assert.equal(made.length, 3);
    assert.deepEqual(Array.from(made, (t) => t.maxSize), [4, 4, 3]);
    assert.ok(made.every((t) => t.isConfigured === true), 'configured, so nobody is asked');
    assert.ok(made.every((t) => t.captainId === TM.FORMED_BY_TEACHER), 'the captain slot holds the teacher\'s mark');
    assert.ok(made.every((t) => !('size' in t) && !('sizes' in t)), 'the option is not stored on the team');
});

test('a team made without a size still waits for its first student\'s answer', () => {
    const { TM } = loadTeamManager();
    const [team] = TM.createMultipleTeams(1, { classId: 'C01' });
    assert.equal(team.maxSize, null);
    assert.equal(team.isConfigured, false);
    assert.equal(team.captainId, null);
    const res = TM.joinTeam(team.code, student(1));
    assert.equal(res.needsSize, true, '"+ Add Teams" keeps the size question');
});

test('the first student of a team the teacher formed joins unasked, at the teacher\'s size', async () => {
    const { TM, db } = loadTeamManager();
    const [team] = TM.createMultipleTeams(1, { classId: 'C01', sizes: [3] });
    TM.addToRoster(team.code, 's1@school.gr');
    await settle();
    // The cloud copy the student's device reads, as the teacher wrote it.
    assert.equal(db.docs[`teams/${team.id}`].captainId, TM.FORMED_BY_TEACHER);
    assert.equal(db.docs[`teams/${team.id}`].maxSize, 3);

    const res = await TM.joinTeamTransactional(team.code, student(1));
    assert.equal(res.needsSize, undefined, 'no size question');
    assert.equal(res.success, true);
    assert.equal(res.isCaptain, false, 'no student is the captain of a team the teacher formed');
    const doc = db.docs[`teams/${team.id}`];
    assert.equal(doc.maxSize, 3, 'the teacher\'s size stands');
    assert.equal(doc.members.length, 1);
    // The student's write stays within the membership keys firestore.rules allow.
    const write = db.updates.at(-1).data;
    assert.deepEqual(Object.keys(write).sort(), ['captainId', 'isConfigured', 'isFull', 'maxSize', 'members', 'updatedAt']);
    assert.equal(write.captainId, TM.FORMED_BY_TEACHER, 'the mark is written back unchanged');
});

test('the device-local join takes the same path', () => {
    const { TM } = loadTeamManager();
    const [team] = TM.createMultipleTeams(1, { classId: 'C01', sizes: [2] });
    const res = TM.joinTeam(team.code, student(1));
    assert.equal(res.needsSize, undefined);
    assert.equal(res.success, true);
    assert.equal(TM.getTeamByCode(team.code).maxSize, 2);
});

test('the student app offers the size question only to a team with no captain', () => {
    // The premise of the mark: both places that open the size question read
    // `captainId`, so a team carrying the teacher's mark never reaches it.
    const app = read('ar-app/app.js');
    const gates = app.match(/if \(\(?team\.members(?: \|\| \[\]\))?\)?\.length === 0 && !team\.captainId\) \{\s*(?:\/\/[^\n]*\n\s*)*this\.showTeamSizeSelector\(team\)/g) || [];
    assert.equal(gates.length, 2, 'the roster auto-place path and the code path');
    assert.equal((app.match(/this\.showTeamSizeSelector\(/g) || []).length, 3,
        'and the join\'s own needsSize answer, which a formed team never gives');
});

test('the hub\'s Form teams passes each team\'s size', () => {
    const hub = read('ar-app/hub.html');
    assert.match(hub, /TeamManager\.createMultipleTeams\(sizes\.length, \{ classId: pre\.specId, condition, sizes \}\)/);
});

test('the mark is no student\'s trace, and the teacher\'s size outlives the last student leaving', () => {
    const { TM } = loadTeamManager();
    const [formed] = TM.createMultipleTeams(1, { classId: 'C01', sizes: [4] });
    assert.equal(TM._teamHadMembers(formed), false, 'never joined, never rostered: its id may be reclaimed');
    TM.joinTeam(formed.code, student(1));
    TM.leaveTeam(formed.id, 'S001');
    const after = TM.getTeamById(formed.id);
    assert.equal(after.members.length, 0);
    assert.equal(after.maxSize, 4, 'the teacher\'s size stays');
    assert.equal(after.captainId, TM.FORMED_BY_TEACHER, 'so the next first student is not asked either');

    const [plain] = TM.createMultipleTeams(1, { classId: 'C01' });
    TM.joinTeam(plain.code, student(2), 3);
    TM.leaveTeam(plain.id, 'S002');
    const reset = TM.getTeamById(plain.id);
    assert.equal(reset.maxSize, null, 'a team its first student sized resets as before');
    assert.equal(reset.captainId, null);
});
