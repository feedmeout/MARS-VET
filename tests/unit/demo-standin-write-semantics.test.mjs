/**
 * The demo is not a toy: js/demo-mode.js is shipped production code, it is the
 * first thing a prospective user is shown, and it runs the real student and
 * teacher journeys against a localStorage-backed stand-in for Firestore.
 *
 * Three of the four FieldValue sentinels the app actually uses were resolved as
 * if the field being written had been empty, because materialize() never saw
 * the value it was modifying:
 *
 *   arrayUnion   REPLACED the array with just the added elements. In the demo
 *                that means a student joining a team wipes every teammate
 *                already in it — the exact data loss the real app was audited
 *                for, reproduced inside the shopfront.
 *   increment    SET the counter to the delta, so anything meant to accumulate
 *                reset on every write.
 *   arrayRemove  was not handled at all: it fell through to the generic object
 *                branch and stored the raw sentinel object into the document,
 *                replacing the array with {__op:'arrayRemove', elements:[…]}.
 *   FieldValue.delete() dropped out of the patch, and Object.assign leaves an
 *                absent key untouched — so "delete the field" kept it.
 *
 * And querySnapshot had no docChanges(), so every listener reading the delta
 * threw on its first callback and abandoned the rest of its handler.
 *
 * The stand-in is written against a browser global (localStorage) with no
 * exports, so it is evaluated here in a VM with a localStorage fake — the same
 * approach the service-worker tests take.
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

// Only the Firebase stand-in (the first IIFE) is under test. The demonstration
// bootstrap after it paints a ribbon and seeds a sandbox, which needs a DOM.
// Cut at the start of the doc comment that introduces the bootstrap, not at
// the marker inside it — slicing mid-comment leaves it unterminated.
const marker = SRC.indexOf('---- Demonstration-mode bootstrap');
assert.notEqual(marker, -1, 'the bootstrap section must still be identifiable');
const STANDIN = SRC.slice(0, SRC.lastIndexOf('/**', marker));

function boot() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const sandbox = {
        localStorage,
        window: {},
        document: { addEventListener() {}, readyState: 'complete' },
        setTimeout, clearTimeout, console, JSON, Date, Promise, Object, Array, Math, String, Number,
    };
    sandbox.window.localStorage = localStorage;
    sandbox.self = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(STANDIN, sandbox);
    const fb = sandbox.window.firebase;
    assert.ok(fb && typeof fb.firestore === 'function', 'the stand-in must expose firebase.firestore');
    return { db: fb.firestore(), FieldValue: fb.firestore.FieldValue };
}

test('arrayUnion APPENDS — a teammate joining does not wipe the others', async () => {
    // The finding, in the terms the demo shows it: three students are already
    // on the team and a fourth joins.
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana', 'bo', 'cy'] });
    await db.collection('teams').doc('t1').update({ members: FieldValue.arrayUnion('dee') });
    const snap = await db.collection('teams').doc('t1').get();
    assert.deepEqual(snap.data().members, ['ana', 'bo', 'cy', 'dee']);
});

test('arrayUnion does not duplicate a member who is already there', async () => {
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana', 'bo'] });
    await db.collection('teams').doc('t1').update({ members: FieldValue.arrayUnion('ana') });
    const snap = await db.collection('teams').doc('t1').get();
    assert.deepEqual(snap.data().members, ['ana', 'bo']);
});

test('arrayUnion compares objects BY VALUE, as Firestore does', async () => {
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ roster: [{ uid: 'u1', role: 'navigator' }] });
    await db.collection('teams').doc('t1')
        .update({ roster: FieldValue.arrayUnion({ uid: 'u1', role: 'navigator' }) });
    const snap = await db.collection('teams').doc('t1').get();
    assert.equal(snap.data().roster.length, 1, 'an identical entry must not be added twice');
});

test('arrayRemove removes, instead of storing a raw sentinel object', async () => {
    // Previously the document ended up holding {__op:'arrayRemove', …} in place
    // of the array, so every later read of that field was nonsense.
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana', 'bo', 'cy'] });
    await db.collection('teams').doc('t1').update({ members: FieldValue.arrayRemove('bo') });
    const snap = await db.collection('teams').doc('t1').get();
    assert.deepEqual(snap.data().members, ['ana', 'cy']);
});

test('increment ADDS to what is there', async () => {
    const { db, FieldValue } = boot();
    await db.collection('stats').doc('s1').set({ visits: 5 });
    await db.collection('stats').doc('s1').update({ visits: FieldValue.increment(3) });
    let snap = await db.collection('stats').doc('s1').get();
    assert.equal(snap.data().visits, 8);
    await db.collection('stats').doc('s1').update({ visits: FieldValue.increment(-2) });
    snap = await db.collection('stats').doc('s1').get();
    assert.equal(snap.data().visits, 6, 'a negative delta must count down, not overwrite');
});

test('increment on a missing field starts from zero', async () => {
    const { db, FieldValue } = boot();
    await db.collection('stats').doc('s1').set({ other: 1 });
    await db.collection('stats').doc('s1').update({ visits: FieldValue.increment(2) });
    const snap = await db.collection('stats').doc('s1').get();
    assert.equal(snap.data().visits, 2);
});

test('FieldValue.delete() actually removes the field', async () => {
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana'], pending: 'bo' });
    await db.collection('teams').doc('t1').update({ pending: FieldValue.delete() });
    const data = (await db.collection('teams').doc('t1').get()).data();
    assert.equal('pending' in data, false, 'the key must be gone, not merely blanked');
    assert.deepEqual(data.members, ['ana'], 'the rest of the document survives');
});

test('a merging set resolves sentinels against the stored value too', async () => {
    // set({merge:true}) is the same partial-write shape as update() and must
    // not quietly take the "overwrite everything" path.
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana'], week: 1 });
    await db.collection('teams').doc('t1')
        .set({ members: FieldValue.arrayUnion('bo') }, { merge: true });
    const data = (await db.collection('teams').doc('t1').get()).data();
    assert.deepEqual(data.members, ['ana', 'bo']);
    assert.equal(data.week, 1, 'merge must not drop untouched fields');
});

test('a set WITHOUT merge still overwrites the whole document', async () => {
    // The behaviour that was already correct, pinned so the fix did not turn
    // every set into a merge.
    const { db } = boot();
    await db.collection('teams').doc('t1').set({ members: ['ana'], week: 1 });
    await db.collection('teams').doc('t1').set({ members: ['zoe'] });
    const data = (await db.collection('teams').doc('t1').get()).data();
    assert.deepEqual(data, { members: ['zoe'] });
});

test('serverTimestamp still materialises to a concrete value', async () => {
    const { db, FieldValue } = boot();
    await db.collection('teams').doc('t1').set({ at: FieldValue.serverTimestamp() });
    const at = (await db.collection('teams').doc('t1').get()).data().at;
    assert.equal(typeof at, 'string');
    assert.ok(!Number.isNaN(Date.parse(at)), 'must be a real timestamp');
});

test('a query snapshot exposes docChanges()', async () => {
    // Four boot-path listeners read the delta; without docChanges() their first
    // callback threw and the rest of the handler never ran.
    const { db } = boot();
    await db.collection('teams').doc('t1').set({ name: 'A' });
    await db.collection('teams').doc('t2').set({ name: 'B' });
    const snap = await db.collection('teams').get();
    assert.equal(typeof snap.docChanges, 'function');
    const changes = snap.docChanges();
    assert.equal(changes.length, 2);
    assert.equal(changes[0].type, 'added', 'a first snapshot reports every document as added');
    assert.ok(changes[0].doc && typeof changes[0].doc.data === 'function');
});

// The hub writes a teacher's class→arm pins one class at a time, as
// set({assignments: {<class>: pin}, cleared: {<class>: …}}, {merge: true}),
// and listens with onSnapshot({includeMetadataChanges: true}, next). The
// stand-in replaced a nested map whole on a merge, stored a nested
// FieldValue.delete() as {__op:'delete'}, and read the options object as the
// observer, so no snapshot ever reached the callback. The three cases below
// fail against the unmodified tree.

test('a merging set merges a nested map key by key, as Firestore does', async () => {
    const { db } = boot();
    const ref = db.collection('teacherConditions').doc('u1');
    await ref.set({ assignments: { 'A.1': { condition: 'AR_ASYMMETRIC' } }, ownerUid: 'u1' }, { merge: true });
    await ref.set({ assignments: { Beta: { condition: 'PAPER_SYMMETRIC' } } }, { merge: true });
    const data = (await ref.get()).data();
    assert.deepEqual(Object.keys(data.assignments).sort(), ['A.1', 'Beta'],
        'pinning one class dropped the others from the document');
    assert.equal(data.ownerUid, 'u1');
});

test('FieldValue.delete() nested in a merging set removes just that key, on a missing doc too', async () => {
    const { db, FieldValue } = boot();
    const ref = db.collection('teacherConditions').doc('u1');
    await ref.set({ assignments: { 'A.1': { condition: 'AR_ASYMMETRIC' }, Beta: { condition: 'PAPER_SYMMETRIC' } } });
    await ref.set({ assignments: { 'A.1': FieldValue.delete() }, cleared: { 'A.1': 'when' } }, { merge: true });
    const data = (await ref.get()).data();
    assert.deepEqual(data.assignments, { Beta: { condition: 'PAPER_SYMMETRIC' } });
    assert.deepEqual(data.cleared, { 'A.1': 'when' });
    const fresh = db.collection('teacherConditions').doc('u2');
    await fresh.set({ assignments: { Gamma: FieldValue.delete() }, cleared: { Gamma: 'when' } }, { merge: true });
    assert.equal(JSON.stringify((await fresh.get()).data()).includes('__op'), false,
        'a delete sentinel was stored in the document');
    assert.deepEqual((await fresh.get()).data().cleared, { Gamma: 'when' });
});

test('onSnapshot(options, next) delivers to next', async () => {
    const { db } = boot();
    const ref = db.collection('teacherConditions').doc('u1');
    await ref.set({ assignments: {} });
    const snap = await new Promise((resolve, reject) => {
        ref.onSnapshot({ includeMetadataChanges: true }, resolve, reject);
        setTimeout(() => reject(new Error('no snapshot reached the callback')), 500);
    });
    assert.equal(snap.exists, true);
});
