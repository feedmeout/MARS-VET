/**
 * A team never gets a fifth student from a second device.
 *
 * The limit of four was checked on the list the hub had in memory. Two devices of
 * a teacher that read the same team of three each put a student in its last seat,
 * and the fifth student's phone then found no place. The seats are counted on the
 * server's own copy now, in the write that adds the student
 * (TeamManager._writeSeats), and a move takes the old place away in that same
 * write, so a refusal costs the student nothing.
 *
 * BEHAVIOURAL: the real TeamManager of two browsers on one fake cloud whose
 * transactions check the version of what they read, as Firestore's do.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const copy = (o) => JSON.parse(JSON.stringify(o));
const mail = (l) => `s${l}@school.gr`;
const team = (id, letters, over = {}) => ({
    id, code: 'CODE-' + id, name: 'Team ' + id, classId: 'C01', condition: 'AR_ASYMMETRIC', createdBy: 'teacher-1',
    roster: letters.split('').map(mail), members: [], captainId: null, maxSize: null, isConfigured: false, isActive: true, ...over,
});
const FieldValue = {
    arrayUnion: (...v) => ({ union: v }),
    arrayRemove: (...v) => ({ remove: v }),
};

/** One cloud. `offline` fails every write, `loseAnswer` commits the next transaction and loses its answer once. */
function makeCloud(teams) {
    const docs = new Map(teams.map((t) => [t.id, { v: 1, data: copy(t) }]));
    const c = { docs, offline: false, loseAnswer: false, transactions: 0, roster: (id) => docs.get(id).data.roster };
    const offline = () => { if (c.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
    const put = (id, patch) => {
        const d = docs.get(id);
        if (!d) throw Object.assign(new Error('No document to update'), { code: 'not-found' });
        for (const [k, v] of Object.entries(patch)) {
            const now = d.data[k] || [];
            d.data[k] = v && v.union ? now.concat(v.union.filter((x) => !now.includes(x)))
                : v && v.remove ? now.filter((x) => !v.remove.includes(x)) : copy(v);
        }
        d.v++;
    };
    const snap = (id) => { const d = docs.get(id); const data = d && copy(d.data); return { exists: !!d, id, data: () => data }; };
    const tick = () => new Promise((done) => setImmediate(done));
    c.db = {
        collection: (name) => ({
            doc: (id) => ({ id, get: async () => { await tick(); return snap(id); }, update: async (patch) => { await tick(); offline(); put(id, patch); } }),
            where: () => ({ get: async () => ({ docs: [] }) }),
        }),
        async runTransaction(body) {
            for (;;) {
                const read = new Map();
                const writes = [];
                const out = await body({
                    get: async (ref) => { offline(); await tick(); read.set(ref.id, (docs.get(ref.id) || {}).v); return snap(ref.id); },
                    update: (ref, patch) => { writes.push([ref.id, patch]); },
                });
                await tick();
                offline();
                if ([...read].some(([id, v]) => (docs.get(id) || {}).v !== v)) continue;   // read again, as the SDK does
                writes.forEach(([id, patch]) => put(id, patch));
                c.transactions++;
                if (c.loseAnswer) { c.loseAnswer = false; continue; }
                return out;
            }
        },
    };
    return c;
}

/** A browser of the teacher, which read the teams before anybody wrote. */
function browser(cloud) {
    const teams = [...cloud.docs.values()].map((d) => copy(d.data));
    const store = new Map([['marsvet_teams', JSON.stringify({ teams })]]);
    const firestore = Object.assign(() => cloud.db, { FieldValue });
    const firebase = { apps: [{}], auth: () => ({ currentUser: { uid: 'teacher-1' } }), firestore };
    const win = { db: cloud.db, firebase, currentTeacher: { uid: 'teacher-1' } };
    const ctx = {
        window: win, firebase,
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        document: { addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout, clearTimeout,
    };
    vm.runInNewContext(repoSource('ar-app/js/team-manager.js'), ctx);
    const TM = win.TeamManager || ctx.TeamManager;
    return { TM, roster: (id) => copy(TM.getAllTeams().find((t) => t.id === id).roster) };
}

test('two devices that fill the last seat together: one student gets it, the other device says why', async () => {
    const cloud = makeCloud([team('T1', 'abc')]);
    const [desk, tablet] = [browser(cloud), browser(cloud)];
    const [one, two] = [desk.TM.addToRoster('CODE-T1', mail('d')), tablet.TM.addToRoster('CODE-T1', mail('e'))];
    const saved = [await one.synced, await two.synced];
    assert.equal(cloud.roster('T1').length, 4, 'four seats, whoever asked');
    assert.deepEqual(saved.sort(), [false, true]);
    const [refused, device] = one.reason ? [one, desk] : [two, tablet];
    assert.equal(refused.reason, 'full');
    assert.deepEqual(device.roster('T1'), cloud.roster('T1'), 'and that device lists the four who sit there');
});

test('a student who joined from a phone holds a seat too', async () => {
    const cloud = makeCloud([team('T1', 'ab')]);
    const desk = browser(cloud);
    cloud.docs.get('T1').data.members = ['a', 'c', 'd'].map((l) => ({ id: 'S-' + l, email: mail(l).toUpperCase() }));
    const res = desk.TM.addToRoster('CODE-T1', mail('e'));
    assert.equal(await res.synced, false);
    assert.equal(res.reason, 'full');
    assert.deepEqual(cloud.roster('T1'), [mail('a'), mail('b')]);
});

test('a move to a team that filled up meanwhile leaves the student where they were', async () => {
    const cloud = makeCloud([team('T1', 'abc'), team('T2', 'ef')]);
    const [desk, tablet] = [browser(cloud), browser(cloud)];
    await tablet.TM.addToRoster('CODE-T1', mail('d')).synced;
    const res = desk.TM.addToRoster('CODE-T1', mail('e'), 'CODE-T2');
    assert.equal(await res.synced, false);
    assert.equal(res.reason, 'full');
    assert.deepEqual(cloud.roster('T2'), [mail('e'), mail('f')]);
    assert.deepEqual(desk.roster('T2').sort(), [mail('e'), mail('f')]);
    // With a seat free the move is one write for the two teams.
    const back = tablet.TM.addToRoster('CODE-T2', mail('d'), 'CODE-T1');
    assert.equal(await back.synced, true);
    assert.deepEqual([cloud.roster('T1').length, cloud.roster('T2').length], [3, 3]);
});

test('a student who has joined keeps the seat and the role when the new team is full or gone', async () => {
    const joined = [{ id: 'S-e', email: mail('e') }];
    const cloud = makeCloud([team('T1', 'abcd'), team('T2', 'e', { members: joined }), team('T3', '')]);
    const { TM } = browser(cloud);
    assert.equal((await TM.stripMemberFromTeamCloud('T2', mail('e'), 'T1')).reason, 'full');
    assert.equal((await TM.stripMemberFromTeamCloud('T2', mail('e'), 'T9')).reason, 'gone');
    assert.deepEqual(cloud.docs.get('T2').data.members, joined);
    assert.equal((await TM.stripMemberFromTeamCloud('T2', mail('e'), 'T3')).success, true);
    assert.deepEqual([cloud.docs.get('T2').data.members, cloud.roster('T2'), cloud.roster('T3')], [[], [], [mail('e')]]);
});

test('without a line nothing is changed, here or online, and a deleted team says so', async () => {
    const cloud = makeCloud([team('T1', 'ab'), team('T2', 'e')]);
    const desk = browser(cloud);
    cloud.offline = true;
    const res = desk.TM.addToRoster('CODE-T1', mail('e'), 'CODE-T2');
    assert.equal(await res.synced, false);
    assert.equal(res.error.code, 'unavailable');
    cloud.offline = false;
    assert.deepEqual([desk.roster('T1'), desk.roster('T2')], [[mail('a'), mail('b')], [mail('e')]], 'the list shows where the student is');
    assert.deepEqual([cloud.roster('T1').length, cloud.roster('T2').length], [2, 1]);
    assert.equal(await desk.TM.addToRoster('CODE-T1', mail('e'), 'CODE-T2').synced, true, 'the next try lands');

    cloud.docs.delete('T2');
    const gone = desk.TM.addToRoster('CODE-T2', mail('f'));
    assert.equal(await gone.synced, false);
    assert.equal(gone.reason, 'gone');
});

// Fails without the change: "No document to update", and nobody in the write was placed.
test('an old team that another device deleted stops neither the move nor the students placed with it', async () => {
    const cloud = makeCloud([team('T1', 'a'), team('T2', 'ef')]);
    const desk = browser(cloud);
    cloud.docs.delete('T2');
    const moved = [desk.TM.addToRoster('CODE-T1', mail('e'), 'CODE-T2'), desk.TM.addToRoster('CODE-T1', mail('b'))];
    assert.deepEqual(await Promise.all(moved.map((res) => res.synced)), [true, true]);
    assert.deepEqual(cloud.roster('T1'), ['a', 'e', 'b'].map(mail));
    assert.deepEqual(desk.roster('T1'), ['a', 'e', 'b'].map(mail));
    assert.equal(cloud.docs.has('T2'), false, 'the deleted team does not come back');
});

test('a write whose answer was lost is not refused by its own student', async () => {
    const cloud = makeCloud([team('T1', 'abc')]);
    cloud.loseAnswer = true;
    assert.equal(await browser(cloud).TM.addToRoster('CODE-T1', mail('d')).synced, true);
    assert.deepEqual(cloud.roster('T1'), ['a', 'b', 'c', 'd'].map(mail));
});

test('students placed together go in one write, and a second choice lands after the first', async () => {
    const cloud = makeCloud([team('T1', ''), team('T2', '')]);
    const { TM } = browser(cloud);
    const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l, i) => TM.addToRoster(i < 4 ? 'CODE-T1' : 'CODE-T2', mail(l)).synced);
    assert.ok((await Promise.all(all)).every(Boolean));
    assert.deepEqual([cloud.roster('T1').length, cloud.roster('T2').length, cloud.transactions], [4, 4, 1]);

    const slow = makeCloud([team('T1', ''), team('T2', '')]);
    const desk = browser(slow);
    const first = desk.TM.addToRoster('CODE-T1', mail('a'));
    await Promise.resolve();
    const second = desk.TM.addToRoster('CODE-T2', mail('a'), 'CODE-T1');
    assert.deepEqual([await first.synced, await second.synced], [true, true]);
    assert.deepEqual([slow.roster('T1'), slow.roster('T2')], [[], [mail('a')]], 'on one team, the last one chosen');
});
