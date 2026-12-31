/**
 * A teacher roster edit does not wipe students who joined from their phones.
 *
 * The teacher's hub hydrates teams once and latches it (window.__mcTeamsHydrated). Students then join from their own
 * devices, writing `members[]` and `captainId` straight to the cloud doc. When the teacher next adds a roster email
 * or changes the class condition, writing the WHOLE local team object with
 *
 *     set(data, { merge: true })
 *
 * would be wrong, because Firestore merges MAPS but REPLACES ARRAY fields: the teacher's stale `members: []` would
 * overwrite the students who had joined in between, and `captainId` with them.
 *
 * The student side avoids the mirror-image bug: syncMembershipToFirebase uses a field-scoped update() carrying only
 * membership. The teacher side has the reciprocal guard, syncTeacherFieldsToFirebase.
 *
 * The tests MODEL Firestore's write semantics (merge-set replaces top-level fields including arrays; update touches
 * only named fields) instead of running the emulator, because team-manager.js speaks the compat SDK while the
 * emulator suite is modular. The model is the mechanism under test, so it is stated explicitly instead of hidden in a
 * helper.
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

// A Firestore stand-in that reproduces the two write semantics that matter.
function fakeFirestore(seedDocs = {}) {
    const docs = JSON.parse(JSON.stringify(seedDocs));
    const writes = [];
    return {
        docs, writes,
        collection: (col) => ({
            doc: (id) => ({
                // merge:true merges MAPS but REPLACES arrays and scalars —
                // exactly the behaviour that lost the students.
                set: async (data, opts) => {
                    writes.push({ op: 'set', col, id, data, opts });
                    const key = `${col}/${id}`;
                    docs[key] = (opts && opts.merge)
                        ? { ...(docs[key] || {}), ...data }
                        : { ...data };
                },
                // update() rejects when the doc does not exist, and touches
                // only the fields named in the payload.
                update: async (data) => {
                    writes.push({ op: 'update', col, id, data });
                    const key = `${col}/${id}`;
                    if (!docs[key]) throw new Error('No document to update');
                    docs[key] = { ...docs[key], ...data };
                },
            }),
        }),
    };
}

function loadTeamManager({ cloud = {}, localTeams = [] } = {}) {
    const db = fakeFirestore(cloud);
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: localTeams })]]);
    const win = { db };
    const ctx = {
        window: win,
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

// The teacher's LOCAL copy: hydrated before the students joined, so it still
// believes the team is empty.
const staleLocalTeam = (over = {}) => ({
    id: 'T001', code: 'MARS-AAAA', name: 'Team Atlas', classId: 'C01',
    condition: 'AR_ASYMMETRIC', roster: ['a@school.gr'],
    members: [], captainId: null, maxSize: 4, isFull: false, isActive: true,
    ...over,
});

// The CLOUD doc: two students have joined since.
const cloudDocWithStudents = () => ({
    'teams/T001': {
        id: 'T001', code: 'MARS-AAAA', name: 'Team Atlas', classId: 'C01',
        condition: 'AR_ASYMMETRIC', roster: ['a@school.gr'],
        members: [{ studentId: 's1', name: 'Maria' }, { studentId: 's2', name: 'Nikos' }],
        captainId: 's1', maxSize: 4, isFull: false, isActive: true,
    },
});

const cloudMembers = (db) => db.docs['teams/T001'].members;

test('adding a roster email keeps the students who joined', () => {
    // End to end.
    const { TM, db } = loadTeamManager({
        cloud: cloudDocWithStudents(),
        localTeams: [staleLocalTeam()],
    });
    const res = TM.addToRoster('MARS-AAAA', 'b@school.gr');
    assert.equal(res.success, true);
    return res.synced.then(() => {
        assert.equal(cloudMembers(db).length, 2,
            'both students must survive the teacher edit');
        assert.equal(db.docs['teams/T001'].captainId, 's1', 'and the captain');
        assert.ok(db.docs['teams/T001'].roster.includes('b@school.gr'),
            'while the roster addition still lands');
    });
});

test('removing a roster email keeps them too', () => {
    const { TM, db } = loadTeamManager({
        cloud: cloudDocWithStudents(),
        localTeams: [staleLocalTeam()],
    });
    const res = TM.removeFromRoster('MARS-AAAA', 'a@school.gr');
    return res.synced.then(() => {
        assert.equal(cloudMembers(db).length, 2, 'membership is not this edit\'s business');
        assert.equal(db.docs['teams/T001'].roster.length, 0, 'the removal still lands');
    });
});

test('a class condition change does not wipe membership across the class', () => {
    // The worst case: one action, every team in the class.
    const cloud = {
        'teams/T001': { ...cloudDocWithStudents()['teams/T001'] },
        'teams/T002': {
            id: 'T002', classId: 'C01', condition: 'AR_ASYMMETRIC', roster: [],
            members: [{ studentId: 's3' }], captainId: 's3', isActive: true,
        },
    };
    const { TM, db } = loadTeamManager({
        cloud,
        localTeams: [
            staleLocalTeam(),
            staleLocalTeam({ id: 'T002', code: 'MARS-BBBB', members: [], captainId: null }),
        ],
    });
    const res = TM.setClassCondition('C01', 'PAPER_SYMMETRIC');
    assert.equal(res.changed, 2);
    return res.synced.then(() => {
        assert.equal(db.docs['teams/T001'].members.length, 2, 'team 1 keeps its students');
        assert.equal(db.docs['teams/T002'].members.length, 1, 'team 2 keeps its student');
        assert.equal(db.docs['teams/T001'].condition, 'PAPER_SYMMETRIC', 'and the edit lands');
        assert.equal(db.docs['teams/T002'].condition, 'PAPER_SYMMETRIC');
    });
});

test('the teacher payload never NAMES the membership fields', () => {
    // Stronger than checking the result: even if a future Firestore semantic
    // changed, the write must not carry the membership fields at all.
    const { TM, db } = loadTeamManager({
        cloud: cloudDocWithStudents(),
        localTeams: [staleLocalTeam()],
    });
    return TM.addToRoster('MARS-AAAA', 'b@school.gr').synced.then(() => {
        const w = db.writes.find(w => w.op === 'update');
        assert.ok(w, 'the teacher edit must use update(), not set()');
        for (const forbidden of ['members', 'captainId', 'maxSize', 'isFull']) {
            assert.equal(w.data[forbidden], undefined,
                `the payload must not carry ${forbidden}`);
        }
        assert.ok(Array.isArray(w.data.roster), 'it carries the roster it owns');
    });
});

test('a roster edit does not null out the class condition', () => {
    // The trap in a field-scoped payload: sending `condition: undefined` is
    // rejected by Firestore, and sending null would erase the class pin.
    const { TM, db } = loadTeamManager({
        cloud: cloudDocWithStudents(),
        localTeams: [staleLocalTeam({ condition: undefined })],
    });
    return TM.addToRoster('MARS-AAAA', 'b@school.gr').synced.then(() => {
        const w = db.writes.find(w => w.op === 'update');
        assert.ok(!('condition' in w.data),
            'an absent condition must be omitted, never sent as null');
        assert.equal(db.docs['teams/T001'].condition, 'AR_ASYMMETRIC',
            'so the cloud condition survives');
    });
});

test('the STUDENT membership path still writes membership', () => {
    // The reciprocal guard must stay reciprocal — the student path is the
    // write the fix is modelled on, and it must keep working.
    const { TM, db } = loadTeamManager({
        cloud: cloudDocWithStudents(),
        localTeams: [staleLocalTeam()],
    });
    return TM.syncMembershipToFirebase({
        id: 'T001',
        members: [{ studentId: 's1' }, { studentId: 's2' }, { studentId: 's3' }],
        captainId: 's1',
    }).then(() => {
        assert.equal(cloudMembers(db).length, 3, 'a legitimate join still lands');
        assert.equal(db.docs['teams/T001'].captainId, 's1',
            'and a captain election still writes captainId');
    });
});

test('only team CREATION still uses the full set()', () => {
    // syncToFirebase itself is deliberately unchanged — it creates docs.
    // Its caller set is exactly the one that NEEDS creation:
    // createTeam. The two heal paths in ensureSandboxTeam go through the
    // field-scoped heal sync, which updates classId/condition only and can never
    // create or resurrect a team (a whole-document merge set() would carry the
    // browser's cached members and roster over the cloud copy).
    const src = read('ar-app/js/team-manager.js');
    const fullSync = (src.match(/this\.syncToFirebase\(/g) || []).length;
    const scoped = (src.match(/this\.syncTeacherFieldsToFirebase\(/g) || []).length;
    const removal = (src.match(/this\.syncRosterRemovalToFirebase\(/g) || []).length;
    const seat = (src.match(/this\._seatInCloud\(/g) || []).length;
    const heal = (src.match(/this\.syncHealFieldsToFirebase\(/g) || []).length;
    assert.equal(fullSync, 1, 'createTeam alone keeps the full set()');
    // Two of the three teacher edits moved to a STRICTER write again.
    // Field-scoping stopped a stale members[] clobbering the cloud; the roster
    // array itself was still sent whole, which could resurrect an address the
    // erasure cascade had removed server-side. Those two now send a single
    // arrayUnion/arrayRemove entry. What remains on the field-scoped path is
    // the condition restamp (line ~585) plus the fallback of each of the two.
    assert.equal(removal, 1, 'removeFromRoster sends one entry, not the array');
    assert.equal(seat, 1, 'and so does addToRoster, in the transaction that counts the seats');
    assert.equal(scoped, 3, 'the condition restamp, and the two delta paths\' fallback');
    assert.equal(heal, 2, 'both ensureSandboxTeam heals use the heal-scoped update()');
    assert.match(src, /await db\.collection\('teams'\)\.doc\(team\.id\)\.set\(data, \{ merge: true \}\)/,
        'syncToFirebase itself must be untouched');
    // The heal sync must be an update() that never touches members/roster.
    // Bounded by the heal function's OWN end, not by the name of
    // whichever method happened to follow it. The old slice ran to
    // `async syncTeacherFieldsToFirebase` and silently swallowed any method
    // inserted between the two, so adding one made the row assert about
    // code it was never meant to see.
    const healStart = src.indexOf('async syncHealFieldsToFirebase');
    assert.notEqual(healStart, -1, 'syncHealFieldsToFirebase must still exist');
    const afterHeal = src.indexOf('\n    async ', healStart + 10);
    const healBody = src.slice(healStart, afterHeal === -1 ? undefined : afterHeal);
    assert.match(healBody, /\.update\(payload\)/, 'heal sync is an update, not a set');
    assert.ok(!/members|roster/.test(healBody.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')),
        'the heal payload must never carry members or roster');
});
