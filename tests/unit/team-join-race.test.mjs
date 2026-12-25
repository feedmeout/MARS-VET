/**
 * Four phones of one team that join in the same second all get in.
 *
 * "Form teams" places everyone who is waiting at once, so the four phones of
 * a team read the team's record and send their join together. The first join
 * lands. firestore.rules then judge the others' member lists, made from the
 * older copy, against the new one and refuse them (`permission-denied`)
 * before the version check that a transaction retries. Without another try a
 * student read "Could not join just now — please try again." for eight
 * seconds, and a student on paper, who is placed without a word and sent on
 * to the progress page, was left out of the team's members.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './source.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEAM = {
    id: 'T001', code: 'MARS-AB12', name: 'Team Nova', classId: 'C01', condition: 'AR_ASYMMETRIC',
    roster: [1, 2, 3, 4].map((n) => `s${n}@school.gr`), members: [],
    captainId: 'teacher', maxSize: 4, isConfigured: true, isFull: false, isActive: true, createdBy: 'teacher-1',
};
const student = (n) => ({ id: 'S00' + n, name: 'Student ' + n, email: `s${n}@school.gr` });
const copy = (o) => JSON.parse(JSON.stringify(o));
const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

/** One team record in the cloud. A commit made from an older copy is refused, as the rules refuse it. */
function cloud({ refuse = false } = {}) {
    const c = { doc: copy(TEAM), version: 1, commits: 0, refused: 0 };
    c.db = {
        collection: () => ({ doc: (id) => ({ id }) }),
        async runTransaction(body) {
            const read = c.version;
            const snap = copy(c.doc);
            let write = null;
            const out = await body({
                get: async () => ({ exists: true, data: () => snap }),
                update: (_ref, data) => { write = data; },
            });
            await new Promise((done) => setImmediate(done));
            if (write && (refuse || read !== c.version)) { c.refused++; throw denied(); }
            if (write) { Object.assign(c.doc, copy(write)); c.version++; c.commits++; }
            return out;
        },
    };
    return c;
}

/** A phone: its own TeamManager on the shared cloud. Waits run at once and are kept in `waits`. */
function phone(c) {
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: [copy(TEAM)] })]]);
    const waits = [];
    const firebase = { apps: [{}], auth: () => ({ currentUser: { uid: 'u' } }), firestore: () => c.db };
    const win = { db: c.db, firebase };
    const ctx = {
        window: win, firebase,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
        },
        document: { addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: (f, ms) => { waits.push(ms); return setImmediate(f); }, clearTimeout: () => {},
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(readSource(resolve(repo, 'ar-app/js/team-manager.js'), 'utf8'), ctx);
    return { TM: win.TeamManager || ctx.TeamManager, waits };
}

test('four phones that join together are all in the team, and none is told to try again', async () => {
    const c = cloud();
    const phones = [1, 2, 3, 4].map(() => phone(c));
    const results = await Promise.all(phones.map((p, i) => p.TM.joinTeamTransactional(TEAM.code, student(i + 1))));
    assert.ok(c.refused > 0, 'the premise: some joins came from an older copy and were refused');
    assert.deepEqual(results.map((r) => r.success), [true, true, true, true], results.map((r) => r.message).join(' | '));
    assert.deepEqual(c.doc.members.map((m) => m.id).sort(), ['S001', 'S002', 'S003', 'S004']);
    assert.equal(c.doc.isFull, true);
    assert.equal(c.commits, 4, 'one write per phone');
});

test('the phones wait different times before they try again', async () => {
    const c = cloud();
    const phones = [1, 2, 3, 4].map(() => phone(c));
    await Promise.all(phones.map((p, i) => p.TM.joinTeamTransactional(TEAM.code, student(i + 1))));
    const waits = phones.flatMap((p) => p.waits);
    assert.ok(waits.length > 1);
    assert.equal(new Set(waits).size, waits.length, 'the same wait on two phones sends them together again');
});

test('a join the rules never accept stops after a few tries and says so', async () => {
    const c = cloud({ refuse: true });
    const p = phone(c);
    const res = await p.TM.joinTeamTransactional(TEAM.code, student(1));
    assert.equal(res.success, false);
    assert.equal(res.message, 'Could not join just now — please try again.');
    assert.ok(c.refused > 1 && c.refused <= 6, `tried ${c.refused} times`);
    // A student on paper is sent on to the progress page after six seconds at most.
    assert.ok(p.waits.reduce((a, b) => a + b, 0) < 5000, 'the tries fit in the time the page waits for them');
    assert.deepEqual(c.doc.members, []);
});
