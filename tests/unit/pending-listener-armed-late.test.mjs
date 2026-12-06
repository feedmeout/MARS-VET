/**
 * The pendingSubmissions listener was never armed after a reload or a return
 * from AR View (review/REPORT.md, decision 2).
 *
 * app.js boots at readyState 'interactive' (bootWhenParsed), which comes
 * BEFORE DOMContentLoaded, where SessionLock.init() gets its database. So the
 * returning student's loadSavedData -> _initPendingSubmissionsListener reached
 * SessionLock.initPendingSubmissionsListener while SessionLock.db was still
 * null, and the guard `if (!this.db ...) return false` dropped the request for
 * good: no teammate undo strip, the Submit button stayed grey, and a report
 * stayed 'pending' instead of turning final after 30 s.
 *
 * Confirmed on main (4aad9f7) against the local Firestore and Auth emulators:
 * a signed-in, rostered student reloads index.html; SessionLock.db is set and
 * the team is restored, but _pendingListenerUnsub is null; a teammate's
 * pending doc written then raised no strip and was still 'pending' 37 s later.
 *
 * FIX: the request is kept and init() arms it once it has the database; the
 * query also waits for the restored user (list on pendingSubmissions is for
 * the team's roster, and Firestore cancels a refused listener for good).
 * Unchanged: no database at all (local mode) arms nothing; the module never
 * signs anyone in; a re-arm tears down its predecessor.
 *
 * Fails against the unmodified tree: 3 of 6.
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
const SRC = readFileSync(resolve(here, '..', '..', 'ar-app/js/session-lock.js'), 'utf8');

/**
 * The real module over a fake Firebase: `configured` says whether init()
 * finds a database, `user` whether auth has restored a user yet. Live
 * pendingSubmissions listeners are counted by the team they follow.
 */
function realm({ configured = true, user = { uid: 'u1' } } = {}) {
    const waits = new Set();
    const live = new Map();
    const auth = {
        currentUser: user,
        onAuthStateChanged: (cb) => { waits.add(cb); return () => { waits.delete(cb); }; },
    };
    const db = {
        collection: (name) => ({
            where: (field, op, value) => ({
                onSnapshot: () => {
                    assert.equal(name, 'pendingSubmissions');
                    live.set(value, (live.get(value) || 0) + 1);
                    return () => { live.set(value, live.get(value) - 1); };
                },
            }),
            doc: () => ({ onSnapshot: () => () => {} }),
        }),
    };
    const firebase = { apps: [{}], auth: () => auth, firestore: () => db, initializeApp() {} };
    const window = { firebase, IS_FIREBASE_CONFIGURED: configured, FIREBASE_CONFIG: {} };
    const ctx = {
        window, firebase,
        document: { addEventListener() {} },
        localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
        JSON, Date, Object, String, Promise,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const SL = ctx.window.SessionLock;
    const tick = (u = { uid: 'u1' }) => { auth.currentUser = u; [...waits].forEach((cb) => cb(u)); };
    const total = () => [...live.values()].reduce((a, b) => a + b, 0);
    return { SL, live, waits, tick, total };
}

const ARM = { teamId: 'T101', studentId: 'S001', callbacks: {} };

// ── the finding ──────────────────────────────────────────────────────────────

test('a request made before init() (the reload path) is armed once init() has the database', async () => {
    const r = realm();
    r.SL.initPendingSubmissionsListener(ARM);      // app.js, at readyState 'interactive'
    assert.equal(r.total(), 0, 'no database yet, so nothing can be attached');
    await r.SL.init();                             // DOMContentLoaded
    assert.equal(r.live.get('T101'), 1, 'the team listener must be armed, not dropped');
});

test('the listener waits for the restored user instead of being refused', () => {
    const r = realm({ user: null });
    r.SL.init();
    r.SL.initPendingSubmissionsListener(ARM);
    assert.equal(r.total(), 0, 'a query before the user would be refused and cancelled for good');
    r.tick();
    assert.equal(r.live.get('T101'), 1);
    assert.equal(r.waits.size, 0, 'the auth wait is released once it has armed');
});

test('a team change before init() arms only the newer team', async () => {
    const r = realm();
    r.SL.initPendingSubmissionsListener({ teamId: 'T_old' });
    r.SL.initPendingSubmissionsListener({ teamId: 'T_new' });
    await r.SL.init();
    assert.equal(r.total(), 1);
    assert.equal(r.live.get('T_new'), 1);
    assert.ok(!r.live.get('T_old'));
});

test('a teardown while waiting for the user arms nothing later', () => {
    const r = realm({ user: null });
    r.SL.init();
    r.SL.initPendingSubmissionsListener(ARM);
    r.SL.teardownPendingListener();
    r.tick();
    assert.equal(r.total(), 0);
});

// ── what must NOT change ─────────────────────────────────────────────────────

test('with the database and a user present it attaches at once, once', () => {
    const r = realm();
    r.SL.init();
    assert.equal(r.SL.initPendingSubmissionsListener(ARM), true);
    assert.equal(r.SL.initPendingSubmissionsListener(ARM), true);
    assert.equal(r.total(), 1, 'a re-arm replaces its predecessor');
});

test('local mode (no database) arms nothing and never signs in', () => {
    const r = realm({ configured: false });
    r.SL.initPendingSubmissionsListener(ARM);
    r.SL.init();
    assert.equal(r.total(), 0);
    assert.equal(r.SL.initPendingSubmissionsListener(ARM), false);
    assert.ok(!/signInAnonymously|signInWith/.test(SRC), 'session-lock must not sign anyone in');
});
