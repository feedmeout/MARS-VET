/**
 * onSnapshot in the demonstration stand-in (ar-app/js/demo-mode.js) is live.
 *
 * It used to deliver one snapshot and never another. A hub tab therefore
 * showed the store as it was when each listener attached: a write from a
 * student tab, or from the walkthrough's simulated teams, never reached it,
 * and the attention rail aged its one snapshot until every team read as
 * stalled. Firestore fires again whenever a listener's result changes, and
 * only then; so does the stand-in now, for writes in the same tab and for
 * another demo tab's write (the 'storage' event on the store key).
 *
 * The stand-in runs here in a VM over a Map-backed localStorage, on a window
 * that is an EventTarget, as tests/unit/demo-standin-write-semantics.test.mjs
 * runs it.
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
const SRC = readFileSync(resolve(repo, 'ar-app/js/demo-mode.js'), 'utf8');
const marker = SRC.indexOf('---- Demonstration-mode bootstrap');
assert.notEqual(marker, -1, 'the bootstrap section must still be identifiable');
const STANDIN = SRC.slice(0, SRC.lastIndexOf('/**', marker));

function boot() {
    const cells = new Map();
    const localStorage = {
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => cells.set(k, String(v)),
        removeItem: (k) => cells.delete(k),
    };
    const win = new EventTarget();
    win.localStorage = localStorage;
    const sandbox = {
        localStorage, window: win,
        document: { addEventListener() {}, readyState: 'complete' },
        setTimeout, clearTimeout, console, JSON, Date, Promise, Object, Array, Math, String, Number,
    };
    vm.createContext(sandbox);
    vm.runInContext(STANDIN, sandbox);
    return { db: win.firebase.firestore(), win, cells, demoDb: win.MARSVET_DEMO_DB };
}

const settle = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const plain = (x) => JSON.parse(JSON.stringify(x));

test('a query listener fires at once, then again with what changed, and only then', async () => {
    const { db } = boot();
    await db.collection('teams').doc('a').set({ classId: 'C90', name: 'Team A' });
    await db.collection('teams').doc('b').set({ classId: 'C90', name: 'Team B' });
    await db.collection('teams').doc('x').set({ classId: 'C01', name: 'Other' });
    const deliveries = [];
    db.collection('teams').where('classId', '==', 'C90').onSnapshot((snap) => {
        deliveries.push({ ids: snap.docs.map((d) => d.id), changes: snap.docChanges().map((c) => [c.type, c.doc.id]) });
    });
    await settle();
    assert.deepEqual(plain(deliveries), [{ ids: ['a', 'b'], changes: [['added', 'a'], ['added', 'b']] }]);

    await db.collection('teams').doc('x').set({ classId: 'C01', name: 'Other, renamed' });
    await db.collection('students').doc('s').set({ name: 'Student A1' });
    await settle();
    assert.equal(deliveries.length, 1, 'a write outside the result does not fire the listener');

    await db.collection('teams').doc('b').update({ name: 'Team B, renamed' });
    await db.collection('teams').doc('c').set({ classId: 'C90', name: 'Team C' });
    await db.collection('teams').doc('a').delete();
    await settle();
    assert.equal(deliveries.length, 2, 'writes in one turn arrive as one snapshot');
    assert.deepEqual(plain(deliveries[1]), {
        ids: ['b', 'c'],
        changes: [['modified', 'b'], ['added', 'c'], ['removed', 'a']],
    });
});

test('a document listener follows its document, deletion included', async () => {
    const { db } = boot();
    const seen = [];
    db.collection('classSessions').doc('s1').onSnapshot((snap) => seen.push(snap.exists ? snap.data().state : 'gone'));
    await settle();
    await db.collection('classSessions').doc('s1').set({ state: 'active' });
    await settle();
    await db.collection('classSessions').doc('other').set({ state: 'active' });
    await settle();
    await db.collection('classSessions').doc('s1').update({ state: 'ended' });
    await settle();
    await db.collection('classSessions').doc('s1').delete();
    await settle();
    assert.deepEqual(seen, ['gone', 'active', 'ended', 'gone']);
});

test('onSnapshot(options, next) and observers still work, and unsubscribing stops deliveries', async () => {
    const { db } = boot();
    let viaOptions = 0;
    let viaObserver = 0;
    const stop = db.collection('teacherConditions').doc('t').onSnapshot({ includeMetadataChanges: true }, () => { viaOptions++; });
    db.collection('teacherConditions').doc('t').onSnapshot({ next: () => { viaObserver++; } });
    await settle();
    assert.deepEqual([viaOptions, viaObserver], [1, 1]);
    stop();
    await db.collection('teacherConditions').doc('t').set({ assignments: {} });
    await settle();
    assert.deepEqual([viaOptions, viaObserver], [1, 2]);
});

test('another demo tab’s write reaches this tab’s listeners', async () => {
    const { db, win, cells } = boot();
    await db.collection('hints').doc('h0').set({ teamId: 'demo-team-A' });
    const seen = [];
    db.collection('hints').onSnapshot((snap) => seen.push(snap.size));
    await settle();
    // The other tab rewrote the store; the listening tab hears of it through 'storage'.
    const store = JSON.parse(cells.get('__fakefs'));
    store.hints.h1 = { teamId: 'demo-team-C' };
    cells.set('__fakefs', JSON.stringify(store));
    win.dispatchEvent(Object.assign(new Event('storage'), { key: '__fakefs' }));
    await settle();
    assert.deepEqual(seen, [1, 2]);
});

test('snapshots say they are neither cached nor waiting on a server', async () => {
    const { db } = boot();
    await db.collection('teams').doc('a').set({ n: 1 });
    const q = await db.collection('teams').get();
    const d = await db.collection('teams').doc('a').get();
    assert.deepEqual(plain(q.metadata), { fromCache: false, hasPendingWrites: false });
    assert.deepEqual(plain(d.metadata), { fromCache: false, hasPendingWrites: false });
});

test('a batch of writes through MARSVET_DEMO_DB lands in one store write and one round of updates', async () => {
    const { db, demoDb } = boot();
    let deliveries = 0;
    db.collection('events').onSnapshot(() => { deliveries++; });
    await settle();
    demoDb.mutate((store) => {
        store.events = store.events || {};
        for (let i = 0; i < 20; i++) store.events['e' + i] = { teamId: 'demo-team-B', n: i };
    });
    await settle();
    assert.equal(deliveries, 2);
    assert.equal((await db.collection('events').get()).size, 20);
});

test('a page that writes on every snapshot of its own result is slowed down, not left to spin', async () => {
    const { db } = boot();
    let n = 0;
    const stop = db.collection('counters').doc('c').onSnapshot(() => {
        n++;
        db.collection('counters').doc('c').set({ n });
    });
    await settle(2200);
    stop();
    // Firestore would loop too, but with a network round trip per turn; here
    // each turn is a timer tick: ~2000 turns in 2.2 s with no brake, and ~90
    // with a brake that let go each time its one-second window drained. Held
    // until the loop goes quiet, it allows forty turns, then two a second.
    assert.ok(n >= 40 && n < 50, `ran ${n} times in 2.2 s`);
});
