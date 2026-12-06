/**
 * Two in-flight subscribes leaked a classSessions listener for good.
 *
 * `_subscribeLiveSession` tears down the previous listener SYNCHRONOUSLY, then
 * awaits `_ensureAuth()` — a real gap, since that waits on Firebase auth
 * rehydration — and only assigns `this._liveSessionUnsub` afterwards. So every
 * `if (this._liveSessionUnsub) return;` check in the callers is blind to a
 * call that is still in flight.
 *
 * The file already documents exactly the leak, on the one caller it guarded:
 * "Two in-flight calls would leak the first listener, which would then
 * double-deliver every snapshot." But `_lockoutFollowArmed` protects
 * `_followClassAfterLockout` against itself only. `enterAfterTeamSetup` (the
 * Start button and the resume banner) and `_rearmLiveFollowAfterNavigation`
 * still raced each other: a lockout boot subscribes while auth rehydrates, the
 * student taps the resume banner inside that window, the second call's
 * teardown is a no-op because nothing is registered yet, and both awaits then
 * resolve and both register.
 *
 * `this._liveSessionUnsub` keeps only the second handle. The first is
 * unreachable for the rest of the page's life: sign-out, membership-lost and
 * re-entry all tear down the tracked one, while the orphan keeps delivering
 * `_onLiveSessionSnapshot` for the old class.
 *
 * The guard is the generation counter `_initRoleCoordination` already uses in
 * app.js, placed so it covers every caller instead of one.
 *
 * The test is BEHAVIOURAL: the real method is lifted out and the race is
 * actually run, with the second call started while the first is parked inside
 * _ensureAuth.
 *
 * Fails against the unmodified tree: 3 of 5
 * (cases 4 and 5 hold the normal paths and pass either way)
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

/** Lift `async _subscribeLiveSession(...) { … }` by brace matching. */
function subscribeSource() {
    const at = APP.indexOf('async _subscribeLiveSession(classId, db) {');
    assert.notEqual(at, -1, '_subscribeLiveSession must still exist');
    const open = APP.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < APP.length; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}') { depth--; if (depth === 0) return APP.slice(at, i + 1); }
    }
    throw new Error('unbalanced braces in _subscribeLiveSession');
}

/**
 * A minimal app carrying the REAL method. Every _ensureAuth call parks until
 * flush() releases it, which is how a test holds calls inside the async gap
 * and starts another one on top of them.
 */
function makeApp() {
    const gates = [];
    const registered = [];      // every onSnapshot ever created
    // Chainable: the subscription adds the teacher scope as a second where().
    const query = {
        where: () => query,
        onSnapshot: (next, err) => {
            const h = { live: true, id: registered.length };
            registered.push(h);
            return () => { h.live = false; };
        },
    };
    const db = { collection: () => query };
    const ctx = { console: { log() {}, warn() {}, error() {} }, Date, JSON, Object };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext('globalThis.mk = (impl) => ({ ' + subscribeSource() + ', ...impl });', ctx);

    const app = ctx.mk({
        _inLiveScenario: true,
        _liveSessionUnsub: null,
        teamName: 'T', teamId: 't1',
        _teardownLiveSession() {
            if (this._liveSessionUnsub) { this._liveSessionUnsub(); this._liveSessionUnsub = null; }
        },
        _ensureAuth: () => new Promise((r) => gates.push(r)),
        _isSandboxTeam: () => false,
        _liveSessionOwner: () => 'teacher-1',
        _renderWaitingRoom() {}, showScreen() {}, _renderWaitingDiag() {},
        _onLiveSessionSnapshot() {},
    });
    const flush = () => { while (gates.length) gates.shift()(); };
    return { app, db, registered, flush };
}

test('case 1: a second subscribe started mid-auth does not leave an orphan', async () => {
    const { app, db, registered, flush } = makeApp();

    const first = app._subscribeLiveSession('classA', db);   // parks inside _ensureAuth
    const second = app._subscribeLiveSession('classB', db);  // teardown is a no-op: nothing registered yet
    flush();
    await Promise.all([first, second]);

    const live = registered.filter((h) => h.live);
    assert.equal(live.length, 1,
        `expected one live listener, found ${live.length} — the extra one is unreachable forever`);
});

test('case 2: the surviving listener is the one the app still tracks', async () => {
    const { app, db, registered, flush } = makeApp();
    const a = app._subscribeLiveSession('classA', db);
    const b = app._subscribeLiveSession('classB', db);
    flush();
    await Promise.all([a, b]);

    app._teardownLiveSession();
    assert.deepEqual(registered.filter((h) => h.live), [],
        'after teardown nothing may still be delivering snapshots for the old class');
});

test('case 3: three racing entry points still leave exactly one', async () => {
    const { app, db, registered, flush } = makeApp();
    const all = [
        app._subscribeLiveSession('a', db),
        app._subscribeLiveSession('b', db),
        app._subscribeLiveSession('c', db),
    ];
    flush();
    await Promise.all(all);
    assert.equal(registered.filter((h) => h.live).length, 1);
});

test('case 4: an ordinary single subscribe still registers', async () => {
    const { app, db, registered, flush } = makeApp();
    const p = app._subscribeLiveSession('classA', db);
    flush();
    await p;
    assert.equal(registered.length, 1, 'the guard must not block the normal path');
    assert.equal(registered.filter((h) => h.live).length, 1);
    assert.ok(app._liveSessionUnsub, 'and the handle must be tracked');
});

test('case 5: sequential re-subscribes replace rather than accumulate', async () => {
    const { app, db, registered, flush } = makeApp();
    const p1 = app._subscribeLiveSession('classA', db); flush(); await p1;
    const p2 = app._subscribeLiveSession('classB', db); flush(); await p2;
    assert.equal(registered.length, 2, 'both ran');
    assert.equal(registered.filter((h) => h.live).length, 1, 'but only the latest is live');
});
