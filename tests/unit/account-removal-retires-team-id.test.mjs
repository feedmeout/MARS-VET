/**
 * Removing a student account from the Students tab retires the T### of every
 * team whose seat it frees.
 *
 * MCAllStudents.remove (hub.html) strips the departing student from every
 * team's roster and members[] with its own writes, apart from
 * TeamManager.stripMemberFromTeamCloud, which retires the id whenever it
 * frees a seat (team-id-retired-on-delete.test.mjs, case 11). The account path
 * must not rely on the captainId it leaves behind: if the captaincy were
 * cleared too, the census could mint the departed device's T### onto a new
 * group while its events, sessions and drafts still carry it. So the account
 * path retires the id of every team whose seat it freed, after the strip and
 * best effort; a team that only had the student on its roster (never joined)
 * is left reclaimable, as the strip leaves it.
 *
 * A student who also has another teacher is only taken off this teacher's list,
 * and leaves this teacher's teams with it: the entry used to stay, so the phone
 * of a student who had moved to the other teacher said "on the roster for more
 * than one class" and joined neither. That test fails without the fix (the
 * others hold either way).
 *
 * The captaincy goes to the next member, as the strip hands it on. firestore.rules (studentMembershipOk) refuse a join by
 * the student whom the record names as captain: a captain removed by mistake, restored and placed in the team again read
 * "Could not join just now" for good (run in the emulator with the real functions, 2026-12-25). Without the hand-over
 * the last test fails; the others hold either way.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource } from './source.mjs';

const HUB = hubSource();

/** The remove() method of window.MCAllStudents, brace-matched, strings and comments aware. */
function liftRemove() {
    const sig = 'async remove(docId, email) {';
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'MCAllStudents.remove must still exist');
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], n = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'remove() braces did not balance');
    return HUB.slice(at, i + 1);
}

/** A Firestore stand-in holding `teams` docs, recording updates. */
function fakeDb(teams, teacherUids) {
    const updates = [];
    const docRef = (col, id) => ({
        id,
        update: async (u) => { updates.push({ col, id, u }); },
    });
    const snapOf = (col, rows) => ({ docs: rows.map(([id, data]) => ({ id, data: () => data, ref: docRef(col, id) })) });
    const db = {
        runTransaction: async f => f({ get: async () => ({ data: () => ({ teacherUids }) }), set() {}, delete() {},
            update: (ref, u) => updates.push({ col: 'students', id: ref.id, u }) }),
        collection: (col) => ({
            doc: (id) => docRef(col, id),
            get: async () => snapOf(col, col === 'teams' ? Object.entries(teams) : []),
            where: (field, op, value) => ({
                get: async () => snapOf(col, col === 'teams'
                    ? Object.entries(teams).filter(([, t]) => op === 'array-contains' && (t[field] || []).includes(value))
                    : []),
            }),
        }),
    };
    return { db, updates };
}

function run(teams, retireTeamId, teacherUids = ['teacher1'], hubWithTimeout = p => p) {
    const { db, updates } = fakeDb(teams, teacherUids);
    const alerts = [], toasts = [];
    const retired = [];
    const PseudonymisedIds = {
        retireTeamId: async (id) => { retired.push(id); if (retireTeamId) return retireTeamId(id); return true; },
    };
    // The hub reads teams through TeamManager._ownedTeamDocs now: a teacher
    // may list only their own teams and legacy ones (firestore.rules).
    const TeamManager = {
        _ownedTeamDocs: async (dbArg) => (await dbArg.collection('teams').get()).docs
            .filter((d) => ['teacher1', 'teacher'].includes((d.data() || {}).createdBy)),
    };
    const window = { PseudonymisedIds, TeamManager };
    const firebase = {
        firestore: { FieldValue: { serverTimestamp: () => 'ts', arrayRemove: (v) => ({ arrayRemove: v }) } },
        auth: () => ({ currentUser: { uid: 'teacher1' } }),
    };
    // eslint-disable-next-line no-new-func
    const make = new Function('window', 'PseudonymisedIds', 'firebase', 'mvConfirm', 'mvAlert', 'hubT', 'console', 'TeamManager', 'hubWithTimeout', 'mvToast',
        `const HUB_SAVE_TIMEOUT_MS = 10000, hubErrorText = (e) => e.message; return ({ _db() { return this.db; }, _students: [], ${liftRemove()} });`);
    const obj = make(window, PseudonymisedIds, firebase, async () => true, (m) => alerts.push(m), (_k, fb) => fb,
        { warn() {}, log() {}, error() {} }, TeamManager, hubWithTimeout, (m) => toasts.push(m));
    obj.db = db;
    return { obj, retired, alerts, updates, toasts };
}

test('a seat the removal frees retires that team\'s id; a roster-only team stays reclaimable', async () => {
    const teams = {
        T004: { createdBy: 'teacher1', roster: ['ann@example.org'], members: [{ id: 'uid-ann', email: 'ann@example.org' }], captainId: 'uid-ann', maxSize: 4 },
        T005: { createdBy: 'teacher1', roster: ['ann@example.org'], members: [] },
        T006: { createdBy: 'teacher1', roster: ['bob@example.org'], members: [{ id: 'uid-bob', email: 'bob@example.org' }] },
    };
    const r = run(teams);
    await r.obj.remove('uid-ann', 'Ann@Example.org');
    assert.deepEqual(r.retired, ['T004'], 'only the team whose seat was freed is retired');
    assert.ok(r.updates.some((x) => x.id === 'T004' && Array.isArray(x.u.members) && x.u.members.length === 0),
        'the seat is freed as before');
    assert.deepEqual(r.alerts, []);
});

test('a retire that fails neither throws nor alerts: the seat is still freed', async () => {
    const teams = { T004: { createdBy: 'teacher1', roster: [], members: [{ id: 'uid-ann', email: 'ann@example.org' }] } };
    const r = run(teams, async () => { throw new Error('offline'); });
    await r.obj.remove('uid-ann', 'ann@example.org');
    assert.deepEqual(r.retired, ['T004']);
    assert.deepEqual(r.alerts, []);
    assert.ok(r.updates.some((x) => x.id === 'T004' && Array.isArray(x.u.members)));
});

test('a student who also has another teacher leaves this teacher\'s teams, and no one else\'s', async () => {
    const ann = { roster: ['ann@example.org'], members: [{ id: 'uid-ann', email: 'ann@example.org' }] };
    const r = run({ T004: { createdBy: 'teacher1', ...ann }, T009: { createdBy: 'teacher', ...ann }, T010: { createdBy: 'teacher2', ...ann } },
        null, ['teacher1', 'teacher2']);
    await r.obj.remove('uid-ann', 'ann@example.org');
    assert.deepEqual(r.updates.filter((x) => x.col === 'students').map((x) => x.u), [{ teacherUids: { arrayRemove: 'teacher1' } }],
        'the account is unlinked, not removed');
    const team = r.updates.filter((x) => x.col === 'teams');
    assert.deepEqual([...new Set(team.map((x) => x.id))], ['T004']);
    assert.ok(team.some((x) => x.u.roster && x.u.roster.arrayRemove === 'ann@example.org'), 'off the roster');
    assert.ok(team.some((x) => Array.isArray(x.u.members) && !x.u.members.length), 'and out of the seat');
    assert.deepEqual([r.retired, r.alerts], [['T004'], []]);
});

// On a slow line the wait ran out, the page said "Could not remove the student", and
// the removal landed a moment later: off the list, with the seat still taken and
// nothing left to press. Found 25 Dec 2026; fails without the change.
test('a removal that outlasts the wait still frees the seat, and is not called a failure', async () => {
    const teams = () => ({ T004: { createdBy: 'teacher1', roster: ['ann@example.org'], members: [{ id: 'uid-ann', email: 'ann@example.org' }] } });
    const slow = async () => { throw new Error('timeout'); };
    const r = run(teams(), null, ['teacher1'], slow);
    await r.obj.remove('uid-ann', 'ann@example.org');
    assert.deepEqual(r.alerts, []);
    assert.match(r.toasts.join(), /^Still removing the student/);
    assert.ok(r.updates.some((x) => x.id === 'T004' && Array.isArray(x.u.members) && !x.u.members.length), 'out of the seat');

    // One that does fail after the wait says so, and leaves the team alone.
    const lost = run(teams(), null, ['teacher1'], slow);
    lost.obj.db.runTransaction = async () => { throw new Error('unavailable'); };
    await lost.obj.remove('uid-ann', 'ann@example.org');
    assert.match(lost.alerts.join(), /^Could not remove the student record/);
    assert.deepEqual(lost.updates, []);
});

test('the captaincy of a removed captain goes to the next member, and an emptied team starts anew', async () => {
    const ann = { id: 'S001', email: 'ann@example.org' };
    const bob = { id: 'S002', email: 'bob@example.org' };
    const cat = { id: 'S003', email: 'cat@example.org' };
    const team = (over) => ({ createdBy: 'teacher1', roster: [], isConfigured: true, maxSize: 3, ...over });
    const r = run({
        T001: team({ members: [ann, bob, cat], captainId: 'S001', isFull: true }),
        T002: team({ members: [ann], captainId: 'S001' }),
        T003: team({ members: [bob, ann], captainId: 'S002' }),
        T004: team({ members: [ann, bob], captainId: 'teacher' }),
    });
    await r.obj.remove('uid-ann', 'ann@example.org');
    const written = (id) => {
        const { updatedAt, ...u } = r.updates.find((x) => x.id === id && x.u.members).u;
        assert.ok(updatedAt);
        return u;
    };
    assert.deepEqual(written('T001'), { members: [bob, cat], isFull: false, captainId: 'S002' });
    assert.deepEqual(written('T002'), { members: [], captainId: null, isConfigured: false, maxSize: null });
    assert.deepEqual(written('T003'), { members: [bob] }, 'another captain stays');
    assert.deepEqual(written('T004'), { members: [bob] }, 'a team the teacher formed keeps its mark and size');
});
