/**
 * A student who joins while the line is down is on the team's record once it is back.
 *
 * When the join's transaction cannot reach the database, TeamManager joins on the phone's own copy of the team and
 * Firestore sends the write when the line returns. A student's phone keeps no teammate's e-mail address
 * (setStoredData), so that copy's list of members is not the record's, and the "teams" rule refuses a join that
 * changes another member's entry (firestore.rules studentMembershipOk). The phone said "Successfully joined" and the
 * record never had the student. The write now adds the student's own entry with arrayUnion.
 *
 * The same rule lets only the first student set the captain and the size. A student who picked the size while the line
 * was down, and was not the first after all, now joins as a member (last test).
 *
 * The record below refuses what that rule refuses: a list that is not the stored one plus the student, and another
 * captain on a team that has members.
 * Run against the rules in the emulator with the real functions as well, on 2026-12-25: refused before, recorded now.
 *
 * Old code: 3 of 4 fail (all but the first student of a new team). New code: 4 pass.
 *
 * Run via:  cd tests && node --test unit/join-on-a-weak-line.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../ar-app/js/team-manager.js', import.meta.url), 'utf8');

const mate = (n) => ({ id: `S00${n}`, name: `Student ${n}`, email: `s${n}@school.example`, joinedAt: `t${n}`, role: null });
const team = (over) => ({
    id: 'T001', code: 'MARS-AAAA', name: 'Team 1', classId: 'C01', isActive: true, condition: 'AR_ASYMMETRIC',
    roster: [1, 2, 3].map((n) => mate(n).email), members: [], captainId: 'teacher', maxSize: 3,
    isConfigured: true, isFull: false, ...over,
});

/** Student 3 joins on a phone that read `read`; the record is `record` when the line is back. */
async function joinOffline(read, record = read, size = null) {
    const cloud = structuredClone(record);
    const refused = [];
    const offline = Object.assign(new Error('the client is offline'), { code: 'unavailable' });
    const db = {
        runTransaction: async () => { throw offline; },
        collection: () => ({ doc: () => ({
            update: async (data) => {
                const own = data.members && data.members.union;
                const after = own ? [...cloud.members, own] : data.members;
                const n = cloud.members.length;
                const settings = 'captainId' in data && data.captainId !== cloud.captainId && n > 0;
                if (settings || after.length !== n + 1 || JSON.stringify(after.slice(0, n)) !== JSON.stringify(cloud.members)) {
                    refused.push(data);
                    throw Object.assign(new Error('refused'), { code: 'permission-denied' });
                }
                Object.assign(cloud, data, { members: after });
            },
        }) }),
    };
    const store = new Map();
    const firebase = { apps: [], firestore: { FieldValue: { arrayUnion: (union) => ({ union }), arrayRemove: () => ({}) } } };
    const win = { db, firebase };
    new Function('window', 'firebase', 'navigator', 'localStorage', 'document', 'console', source)(
        win, firebase, { onLine: true },
        { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        { addEventListener() {}, getElementById: () => null },
        { log() {}, info() {}, warn() {}, error() {} });
    const TM = win.TeamManager;
    TM.setStoredData({ teams: [structuredClone(read)] });   // as app.js _onRosterSnapshot does before the join
    const { id, name, email } = mate(3);
    const result = await TM.joinTeamTransactional(read.code, { id, name, email }, size);
    await new Promise((done) => setTimeout(done, 0));
    return { result, cloud, refused };
}

test('the third student is on the record, and the teammates keep their entries', async () => {
    const { result, cloud, refused } = await joinOffline(team({ members: [mate(1), mate(2)] }));
    assert.equal(result.success, true);
    assert.equal(refused.length, 0);
    assert.deepEqual(cloud.members.map((m) => m.email), [1, 2, 3].map((n) => mate(n).email));
    assert.equal(cloud.captainId, 'teacher');
});

test('a teammate who joined meanwhile stays, and so does the student', async () => {
    const { cloud, refused } = await joinOffline(team({ members: [mate(1)] }), team({ members: [mate(1), mate(2)] }));
    assert.equal(refused.length, 0);
    assert.deepEqual(cloud.members.map((m) => m.id), ['S001', 'S002', 'S003']);
});

test('the first student of a new team still sets its size', async () => {
    const { cloud } = await joinOffline(team({ captainId: null, maxSize: null, isConfigured: false }), undefined, 3);
    assert.deepEqual(cloud.members.map((m) => m.id), ['S003']);
    assert.deepEqual([cloud.captainId, cloud.maxSize, cloud.isConfigured], ['S003', 3, true]);
});

test('a student who picked the size and was not the first after all joins as a member', async () => {
    const fresh = team({ captainId: null, maxSize: null, isConfigured: false });
    const { cloud, refused } = await joinOffline(fresh, team({ members: [mate(1)], captainId: 'S001', maxSize: 4 }), 3);
    assert.equal(refused.length, 1);
    assert.deepEqual(cloud.members.map((m) => m.id), ['S001', 'S003']);
    assert.deepEqual([cloud.captainId, cloud.maxSize], ['S001', 4]);
});
