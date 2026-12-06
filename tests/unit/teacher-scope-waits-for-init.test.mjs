/**
 * The LA Dashboard's first research reads ran before the teacher's scope
 * was known, unscoped, and the rules denied them.
 *
 * Signed in on ar-vet-px as an activated non-admin teacher, the hub's console
 * showed "Missing or insufficient permissions" from
 * FirebaseService.subscribeToAllSessions and getAllSessionsWithEvents, then
 * "[LA Dashboard] realtime listener error, falling back to poll"; a few
 * seconds later, in the same page, resolveTeacherScope() returned
 * {uid, isAdmin: false} and a scoped sessions read succeeded.
 *
 * The order of events, reproduced below with the real firebase-service.js:
 *   1. the dashboard iframe loads firebase-service.js, whose constructor
 *      starts init(); init() sets this.db and then awaits enablePersistence,
 *      which takes seconds on a cold IndexedDB;
 *   2. at DOMContentLoaded the dashboard calls getAllSessionsWithEvents (its
 *      first loadData) and subscribeToAllSessions;
 *   3. both resolve the read scope, and resolveTeacherScope returned null at
 *      once because this.auth is only assigned after the persistence await —
 *      so _scopedCollection added no teacherUid filter and both queries went
 *      out unscoped, which the rules deny to a non-admin (rules are not
 *      filters). The realtime listener died on that error and was never
 *      re-attached for the life of the page;
 *   4. init() finished, and any later read resolved the real scope.
 * Nothing was cached wrongly (the early null returned before the cache), so
 * the second instance in the iframe was not the cause either: it was the
 * window between construction and init()'s auth assignment.
 *
 * FIXED in resolveTeacherScope: it waits for init() (the constructor keeps
 * its promise) before it decides, so a teacher's read is never issued before
 * the scope is known, and a null is only ever the answer for a page that has
 * finished initialising. A null that was right at the time (signed out) is
 * still dropped on the next auth change.
 *
 * NOT changed: what each scope means (an admin still reads unscoped, a
 * student or demo visitor still resolves none), and every reader still goes
 * through _scopedCollection.
 *
 * Fails against the unmodified tree: 2 of 4 (cases 1 and 2; cases 3 and 4
 * pin behaviour that already held and must not regress).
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

const UID = 'teacher-px01';

/**
 * The page as the iframe builds it: erasure-filter.js, then
 * firebase-service.js creating window.FirebaseService with Firebase
 * configured, over a fake SDK whose enablePersistence the test releases by
 * hand and whose `sessions`/`events` list queries follow the rules: a
 * non-admin may list only with where('teacherUid', '==', <own uid>).
 */
function boot({ admin = false } = {}) {
    let releasePersistence;
    const persistence = new Promise((r) => { releasePersistence = r; });
    const listeners = [];
    const auth = {
        currentUser: null,
        onAuthStateChanged(cb) {
            listeners.push(cb);
            return () => { const i = listeners.indexOf(cb); if (i !== -1) listeners.splice(i, 1); };
        },
    };
    const issued = [];
    const denied = [];
    const rule = (name, st) => {
        issued.push({ name, where: st.where });
        const own = st.where.some(([f, op, v]) =>
            f === 'teacherUid' && op === '==' && auth.currentUser && v === auth.currentUser.uid);
        if (!admin && !own) {
            denied.push(name);
            const e = new Error('Missing or insufficient permissions.');
            e.code = 'permission-denied';
            throw e;
        }
    };
    const query = (name, st = { where: [] }) => ({
        where: (f, op, v) => query(name, { ...st, where: [...st.where, [f, op, v]] }),
        orderBy: () => query(name, st),
        limit: () => query(name, st),
        doc: (id) => ({
            get: async () => ({
                exists: name === 'teachers' && auth.currentUser && id === auth.currentUser.uid,
                data: () => ({ activated: true, isAdmin: admin }),
            }),
        }),
        get: async () => { rule(name, st); return { docs: [] }; },
        onSnapshot: (next, onErr) => {
            try {
                rule(name, st);
                setTimeout(() => next({ docs: [], docChanges: () => [] }), 0);
            } catch (e) {
                setTimeout(() => onErr(e), 0);
            }
            return () => {};
        },
    });
    const db = { enablePersistence: () => persistence, collection: (name) => query(name) };
    const firestore = () => db;
    firestore.FieldValue = { serverTimestamp: () => 'ts', arrayUnion: (...a) => a };

    const storage = () => ({ getItem: () => null, setItem() {}, removeItem() {} });
    const ctx = {
        window: { IS_FIREBASE_CONFIGURED: true, addEventListener() {} },
        firebase: { apps: [{}], initializeApp() {}, firestore, auth: () => auth },
        localStorage: storage(),
        sessionStorage: storage(),
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise, JSON, Date, Map, Set, Array, Object, String, TypeError,
    };
    ctx.window.localStorage = ctx.localStorage;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(read('ar-app/analytics/firebase-service.js'), ctx);
    // The listener's debounce, shortened so a pass lands inside settle().
    ctx.window.FirebaseService._sessionsDebounceMs = 1;

    return {
        svc: ctx.window.FirebaseService,
        issued, denied,
        releasePersistence: () => releasePersistence(),
        /** Firebase Auth restores (or changes) the signed-in user. */
        authState(user) { auth.currentUser = user; listeners.slice().forEach((cb) => cb(user)); },
    };
}

const settle = () => new Promise((r) => setTimeout(r, 20));
// The scope is built inside the VM; compare it as data, not by realm.
const plain = (v) => JSON.parse(JSON.stringify(v));
const teacher = { uid: UID, isAnonymous: false, email: 'px01@example.test' };

test('case 1: the dashboard\'s first poll and realtime listener wait for the scope', async () => {
    const page = boot();
    // DOMContentLoaded: init() is still awaiting enablePersistence.
    const poll = page.svc.getAllSessionsWithEvents(500);
    const realtime = [];
    page.svc.subscribeToAllSessions((data, err) => realtime.push(err || null), 500);
    await settle();
    page.releasePersistence();
    await settle();
    page.authState(teacher);
    await poll;
    await settle();

    assert.deepEqual(page.denied, [], 'no research read was denied');
    const research = page.issued.filter((q) => q.name === 'sessions' || q.name === 'events');
    assert.ok(research.length >= 2, 'the poll and the listener both reached Firestore');
    for (const q of research) {
        assert.ok(q.where.some(([f, op, v]) => f === 'teacherUid' && op === '==' && v === UID),
            `a ${q.name} read went out without the teacher's own teacherUid filter`);
    }
    assert.ok(realtime.length >= 1 && realtime.every((e) => e === null),
        'the realtime listener attached and reported no error');
});

test('case 2: a scope asked for before init settles is the teacher\'s', async () => {
    const page = boot();
    const early = page.svc.resolveTeacherScope();
    await settle();
    page.releasePersistence();
    await settle();
    page.authState(teacher);
    assert.deepEqual(plain(await early), { uid: UID, isAdmin: false });
    assert.deepEqual(plain(await page.svc.resolveTeacherScope()), { uid: UID, isAdmin: false },
        'and the next call agrees');
});

test('case 3: an admin still reads the whole window unscoped', async () => {
    const page = boot({ admin: true });
    const poll = page.svc.getAllSessionsWithEvents(500);
    await settle();
    page.releasePersistence();
    await settle();
    page.authState(teacher);
    await poll;
    const sessions = page.issued.filter((q) => q.name === 'sessions');
    assert.equal(sessions.length, 1);
    assert.ok(!sessions[0].where.some(([f]) => f === 'teacherUid'), 'the admin waiver is unchanged');
});

test('case 4: a null scope from a signed-out first tick is dropped when the teacher signs in', async () => {
    const page = boot();
    page.releasePersistence();
    await settle();
    page.authState(null);
    assert.equal(await page.svc.resolveTeacherScope(), null, 'signed out: no scope');
    page.authState(teacher);
    assert.deepEqual(plain(await page.svc.resolveTeacherScope()), { uid: UID, isAdmin: false },
        'the null was not kept past the auth change');
});
