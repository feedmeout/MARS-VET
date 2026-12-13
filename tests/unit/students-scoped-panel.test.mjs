/**
 * The client half. The rule is scoped; the All Students panel has to
 * live with it.
 *
 * `hub.html` must not make a collection-wide read of `students` — neither the
 * All Students live listener nor the roster-by-email load — which an
 * `allow list: if isTeacher()` rule would allow. Every teacher would hold a
 * subscription to every student in the study, in the one collection carrying
 * real names and email addresses.
 *
 * Firestore refuses a list whose results could include a document the rule
 * denies, so a scoped rule forces the client to ask two questions:
 *
 *     where('teacherUids', 'array-contains', <me>)   students I own
 *     where('teacherUids', '==', [])                 nobody owns yet
 *
 * There is no single Firestore query for "mine OR unowned", so both panels go
 * through one chokepoint, `window.MCStudentQuery`.
 *
 * THE SECOND QUERY IS THE POINT. Teachers build teams BEFORE students join a
 * class, and joining is what stamps the owner — so at team-building time a
 * student has an empty `teacherUids`. Drop that query and the panel feeding
 * team-building by email goes blank exactly when it is needed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Lift `window.MCStudentQuery = { … };` out of the page. */
function loadQuery({ uid = 'T1', erasure = true } = {}) {
    const at = HUB.indexOf('window.MCStudentQuery = {');
    assert.notEqual(at, -1, 'the chokepoint must still exist');
    const end = HUB.indexOf('\n        };', at);
    assert.notEqual(end, -1);
    const src = HUB.slice(at, end + 11);

    const calls = [];
    const ctx = {
        console: { warn() {}, log() {}, error() {} },
        Object, Promise, Error, Array, String,
    };
    ctx.window = ctx;
    ctx.currentTeacher = uid ? { uid } : null;
    if (erasure) {
        // The real predicate, not a stub that always keeps: a stub would hide
        // exactly the leak the erasure guard exists to stop.
        ctx.MarsErasure = {
            keep: (docs) => (Array.isArray(docs) ? docs : [])
                .filter(d => !(d && typeof d.get === 'function'
                    ? d.get('_erasurePending') === true
                    : d && d._erasurePending === true)),
        };
    }
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return { q: ctx.MCStudentQuery, calls, ctx };
}

/**
 * A Firestore double that records the queries it was asked for: each by its
 * first filter, with any filter chained after it in `more`.
 */
function firestoreDouble(resultsByFilter, { failOn = null } = {}) {
    const asked = [];
    const listeners = [];
    const more = {};
    const query = (key) => {
        const docs = resultsByFilter[key] || [];
        return {
            where: (field, op, value) => {
                (more[key] = more[key] || []).push({ field, op, value });
                return query(key);
            },
            get: () => (failOn === key
                ? Promise.reject(Object.assign(new Error('denied'), { code: 'permission-denied' }))
                : Promise.resolve({ docs })),
            onSnapshot: (onNext, onErr) => {
                listeners.push({ key, onNext, onErr, docs });
                return () => { listeners.find(l => l.key === key).stopped = true; };
            },
        };
    };
    const db = {
        collection: () => ({
            where: (field, op, value) => {
                const key = `${field}|${op}|${JSON.stringify(value)}`;
                asked.push(key);
                return query(key);
            },
        }),
    };
    return { db, asked, listeners, more };
}

const doc = (id, over = {}) => ({ id, data: () => ({ email: id + '@s.gr', ...over }), ...over });

const MINE = 'teacherUids|array-contains|"T1"';
const UNCLAIMED = 'teacherUids|==|[]';

// ---------------------------------------------------------------------------
// Two queries, and only two.
// ---------------------------------------------------------------------------

test('the panel asks exactly the two scoped questions', async () => {
    const { q } = loadQuery();
    const { db, asked } = firestoreDouble({ [MINE]: [doc('a')], [UNCLAIMED]: [doc('b')] });
    await q.fetch(db);
    assert.deepEqual(asked.sort(), [MINE, UNCLAIMED].sort());
});

test('unclaimed students are included — team-building depends on it', async () => {
    // The whole reason the fetch is two queries. A teacher builds teams before the
    // students have joined a class, so nobody owns them yet.
    const { q } = loadQuery();
    const { db } = firestoreDouble({ [MINE]: [doc('mine')], [UNCLAIMED]: [doc('nobody')] });
    const snap = await q.fetch(db);
    // join(), not deepEqual: the id arrays are built inside the VM realm, and
    // deepStrictEqual compares prototypes as well as contents.
    assert.equal(snap.docs.map(d => d.id).sort().join(','), 'mine,nobody');
});

test('unclaimed students are asked for only while recently seen', async () => {
    // firestore.rules list an unclaimed student for 30 days after their last
    // sign-in (studentSeenRecently). The panel asks for 14, so a list it keeps
    // open stays inside the window; its own students it asks for whenever seen.
    const { q } = loadQuery();
    const { db, more } = firestoreDouble({});
    const before = Date.now();
    await q.fetch(db);
    assert.equal(more[MINE], undefined);
    assert.equal(more[UNCLAIMED].length, 1);
    const [f] = more[UNCLAIMED];
    assert.equal(f.field, 'lastSeen');
    assert.equal(f.op, '>=');
    const days = (before - f.value.getTime()) / 864e5;
    assert.ok(days > 13.99 && days < 14.01, `the last 14 days, not ${days}`);
});

test('a student in both buckets appears once', async () => {
    const { q } = loadQuery();
    const { db } = firestoreDouble({ [MINE]: [doc('x'), doc('y')], [UNCLAIMED]: [doc('x')] });
    const snap = await q.fetch(db);
    assert.equal(snap.docs.map(d => d.id).join(','), 'x,y');
    assert.equal(snap.size, 2);
});

// ---------------------------------------------------------------------------
// The guard sits in the chokepoint, not in the consumers.
// ---------------------------------------------------------------------------

test('a withdrawn learner is dropped before any consumer sees them', async () => {
    // `students` is erasure-tagged and holds the real name and email. Guarding
    // the consumers is what left the hole in firebase-service, so the
    // filter lives where the snapshot stops being a snapshot.
    const { q } = loadQuery();
    const { db } = firestoreDouble({
        [MINE]: [doc('here'), doc('withdrawn', { _erasurePending: true })],
        [UNCLAIMED]: [],
    });
    const snap = await q.fetch(db);
    assert.equal(snap.docs.map(d => d.id).join(','), 'here');
});

test('no erasure filter means an EMPTY panel, never an unfiltered one', () => {
    const { q } = loadQuery({ erasure: false });
    const { db } = firestoreDouble({ [MINE]: [doc('a')], [UNCLAIMED]: [] });
    // Fails closed: the merge throws rather than handing back unfiltered docs.
    return q.fetch(db).then(
        () => assert.fail('an absent erasure filter must not produce a list'),
        () => {},
    );
});

// ---------------------------------------------------------------------------
// Partial answers are refused, not shown.
// ---------------------------------------------------------------------------

test('if one query fails the whole read fails', async () => {
    // A list silently missing exactly the unclaimed students is worse than one
    // that says it could not load: the teacher cannot tell it is incomplete,
    // and the missing rows are the ones they are looking for.
    const { q } = loadQuery();
    const { db } = firestoreDouble({ [MINE]: [doc('a')], [UNCLAIMED]: [doc('b')] },
        { failOn: UNCLAIMED });
    await assert.rejects(() => q.fetch(db), /denied/);
});

test('the live listener waits for BOTH queries before painting', () => {
    const { q } = loadQuery();
    const { db, listeners } = firestoreDouble({ [MINE]: [], [UNCLAIMED]: [] });
    const painted = [];
    q.subscribe(db, (snap) => painted.push(snap.docs.map(d => d.id)), () => {});
    assert.equal(listeners.length, 2);

    listeners[0].onNext({ docs: [doc('a')] });
    assert.equal(painted.length, 0, 'one answer is not a list — it is half a list');

    listeners[1].onNext({ docs: [doc('b')] });
    assert.equal(painted.length, 1);
    assert.equal(painted[0].join(','), 'a,b');
});

test('unsubscribing tears down both listeners', () => {
    const { q } = loadQuery();
    const { db, listeners } = firestoreDouble({ [MINE]: [], [UNCLAIMED]: [] });
    const off = q.subscribe(db, () => {}, () => {});
    off();
    assert.equal(listeners.filter(l => l.stopped).length, 2,
        'a half-torn-down subscription keeps reading students after the panel closes');
});

// ---------------------------------------------------------------------------
// No teacher, no list.
// ---------------------------------------------------------------------------

test('with no signed-in teacher it refuses rather than asking unscoped', () => {
    const { q } = loadQuery({ uid: null });
    const { db, asked } = firestoreDouble({});
    assert.throws(() => q.subscribe(db, () => {}, () => {}), /no signed-in teacher/);
    assert.equal(asked.length, 0, 'and it must not have issued a query first');
});

test('it throws rather than resolving empty, so the panel can retry', () => {
    // Swallowing the throw would leave nothing subscribed AND no error, so the
    // panel would sit empty for ever instead of retrying on the next render.
    const { q } = loadQuery({ uid: null });
    let code = null;
    try { q.subscribe({}, () => {}, () => {}); } catch (e) { code = e.code; }
    assert.equal(code, 'permission-denied');
});

// ---------------------------------------------------------------------------
// Both panels go through it.
// ---------------------------------------------------------------------------

test('neither panel queries the collection itself any more', () => {
    const hub = code(HUB);
    const sites = [];
    for (let i = hub.indexOf("collection('students')"); i !== -1;
         i = hub.indexOf("collection('students')", i + 1)) {
        if (hub.startsWith("collection('students').doc", i)) continue;
        sites.push(i);
    }
    assert.equal(sites.length, 2, 'only the chokepoint may query students collection-wide');
    const qAt = hub.indexOf('_queries(db, uid) {');
    const qEnd = hub.indexOf('\n            },', qAt);
    for (const at of sites) assert.ok(at > qAt && at < qEnd);
    // And both panels reach it.
    assert.match(hub, /MCStudentQuery\.subscribe\(db,/, 'the live All Students panel');
    assert.match(hub, /await window\.MCStudentQuery\.fetch\(db\)/, 'the roster-by-email load');
});
