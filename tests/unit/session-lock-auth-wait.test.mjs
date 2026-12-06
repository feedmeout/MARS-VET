/**
 * SessionLock.setupSessionListener parked an untracked auth wait, so an
 * adoptSession() before the first auth tick stacked a second classSessions
 * listener that nothing could ever detach.
 *
 * The listener needs an auth user (classSessions reads require
 * request.auth != null), and init() runs at DOMContentLoaded — usually before
 * sign-in — so setupSessionListener registers an onAuthStateChanged callback
 * that will subscribe later. Neither that callback's unsubscriber nor the
 * fact that a subscribe was pending was stored. app.js's admission path
 * calls adoptSession(newId) → setupSessionListener() again; before the first
 * auth tick that parked a SECOND wait. Both fired on the same tick, each
 * called subscribe(), and the later assignment to this.unsubscriber
 * overwrote the earlier without calling it: one orphaned onSnapshot on the
 * OLD session's doc for the life of the page, and every later adoptSession
 * detaching only the tracked one.
 *
 * Observed by loading the real module in a vm with an auth whose currentUser
 * is null: setupSessionListener() then adoptSession('new') registered two
 * auth waits; firing the tick attached two doc listeners while
 * this.unsubscriber tracked one.
 *
 * FIX: the auth unsubscriber is kept on the module (_authUnsub) and cancelled
 * at the top of setupSessionListener alongside the doc unsubscriber, so a
 * superseded wait never subscribes. Deliberately NOT changed: the module
 * still never signs in from here (see the anonymous sign-in note in the last test) and still never attaches
 * when no user ever appears.
 *
 * Fails against the unmodified tree: 3 of 5.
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
const SRC = read('ar-app/js/session-lock.js');

/**
 * The real module over a fake auth (no user yet) and a fake Firestore that
 * counts live doc listeners by the session id they follow.
 */
function realm({ currentUser = null } = {}) {
    const waits = new Set();
    const live = new Map();                 // sessionId -> live listener count
    const auth = {
        currentUser,
        onAuthStateChanged: (cb) => {
            waits.add(cb);
            return () => { waits.delete(cb); };
        },
    };
    const db = {
        collection: () => ({
            doc: (id) => ({
                onSnapshot: () => {
                    live.set(id, (live.get(id) || 0) + 1);
                    return () => { live.set(id, live.get(id) - 1); };
                },
            }),
        }),
    };
    const firebase = { auth: () => auth };
    const ctx = {
        window: { firebase },
        firebase,
        document: { addEventListener() {} },
        localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
        console: { log() {}, warn() {}, error() {} },
        JSON, Date, Object, String, Promise,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const SL = ctx.window.SessionLock;
    assert.ok(SL, 'the module must export SessionLock');
    SL.db = db;
    const tick = (user = { uid: 'u1' }) => { [...waits].forEach((cb) => cb(user)); };
    const total = () => [...live.values()].reduce((a, b) => a + b, 0);
    return { SL, auth, waits, live, tick, total };
}

// ── the finding ──────────────────────────────────────────────────────────────

test('an adoptSession before the first auth tick cancels the earlier wait', () => {
    const r = realm();
    r.SL.currentSessionId = 'old-session';
    r.SL.setupSessionListener();              // init()'s call, parked on auth
    r.SL.adoptSession('new-session');         // admission, still before the tick
    assert.equal(r.waits.size, 1, 'one pending auth wait, not two');
});

test('so the tick attaches ONE doc listener, on the adopted session', () => {
    const r = realm();
    r.SL.currentSessionId = 'old-session';
    r.SL.setupSessionListener();
    r.SL.adoptSession('new-session');
    r.tick();
    assert.equal(r.total(), 1, 'a duplicate listener would be one nothing can detach');
    assert.equal(r.live.get('new-session'), 1);
    assert.ok(!r.live.get('old-session'), 'the superseded session must not be followed');
});

test('and a later adoptSession leaves nothing behind', () => {
    const r = realm();
    r.SL.currentSessionId = 'old-session';
    r.SL.setupSessionListener();
    r.SL.adoptSession('new-session');
    r.tick();
    r.SL.adoptSession('third-session');       // user now present → attaches directly? no:
    // auth.currentUser is still null in the vm realm, so adoptSession parks a new wait;
    // the point is that the PREVIOUS doc listener was detached.
    assert.equal(r.total(), 0, 'the tracked listener came down and no orphan stayed up');
    r.tick();
    assert.equal(r.total(), 1);
    assert.equal(r.live.get('third-session'), 1);
});

// ── what must NOT change ─────────────────────────────────────────────────────

test('with a user already present it subscribes at once, as before', () => {
    const r = realm({ currentUser: { uid: 'u1' } });
    r.SL.currentSessionId = 's1';
    r.SL.setupSessionListener();
    assert.equal(r.total(), 1);
    assert.equal(r.waits.size, 0, 'no auth wait is parked when none is needed');
});

test('it still never signs in and never attaches without a user', () => {
    // An anonymous sign-in at boot could downgrade a real
    // session. The module waits; it does not act.
    const r = realm();
    r.SL.currentSessionId = 's1';
    r.SL.setupSessionListener();
    assert.equal(r.total(), 0);
    assert.ok(!/signInAnonymously/.test(SRC), 'session-lock must not sign anyone in');
    r.tick(null);                            // a signed-out tick
    assert.equal(r.total(), 0, 'a null user attaches nothing');
});
