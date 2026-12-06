/**
 * The hub's Logout button threw in exactly the states where the gate
 * deliberately reveals the page without a session.
 *
 * The auth gate reveals the console in two degraded states: the Firebase SDK
 * never arrived (behind the "Cannot reach the sign-in service" banner) and
 * Firebase is not configured (local development). In both, the header's
 * Logout button is rendered and enabled. handleLogout guarded nothing:
 *
 *     if (firebase.auth()) { await firebase.auth().signOut(); … replace(…) }
 *
 * With the SDK absent `firebase` is undeclared — ReferenceError. With the SDK
 * loaded but no app initialised, compat `firebase.auth()` throws "No Firebase
 * App [DEFAULT] has been created". The localStorage sweep before it ran, but
 * the navigation to teacher-login.html sat INSIDE the branch that threw, so
 * the button visibly did nothing and the promise rejected unhandled.
 *
 * OBSERVED by lifting `async function handleLogout()` out of hub.html into
 * node:vm: with no `firebase` global it threw ReferenceError; with
 * `firebase.auth()` throwing the compat no-app error it rethrew that; in both
 * runs the sweep had completed and `location.replace` was never called.
 *
 * FIXED: the SDK is probed the way the same script's MCAllStudents._db does
 * (`typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length`),
 * signOut and the Firestore-cache clear run only when there is an app, and the
 * navigation now follows unconditionally — with nothing to sign out of, the
 * sweep and the navigation are all a logout can mean.
 *
 * DELIBERATELY NOT CHANGED: the healthy path is byte-for-byte the same
 * sequence — sweep, signOut, MARSVET_clearFirestoreCache, replace — and the
 * C2 constraint (the cache clear terminates Firestore, so it must be
 * immediately followed by the navigation) still holds; case 3 pins the order.
 *
 * Fails against the unmodified tree: 3 of 4.
 * (Cases 1 and 2 directly; case 4 too, because it requires the sweep to be
 *  followed by the navigation in every state and before the fix the degraded
 *  states never navigated. Case 3 is the healthy-path preservation check and
 *  passes either way.)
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** `async function handleLogout() {…}`, brace-matched. */
function handleLogoutSource() {
    const sig = 'async function handleLogout() {';
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'handleLogout must still exist');
    const open = at + sig.length - 1;
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') {
            depth--;
            if (depth === 0) return HUB.slice(at, i + 1);
        }
    }
    throw new Error('unbalanced braces in handleLogout');
}

/**
 * Run the real function against a stub environment; returns the call trace.
 * `firebase` may be a function of the trace, so a stub can record into it.
 */
async function logout(firebaseOrFactory) {
    const trace = [];
    const firebase = (typeof firebaseOrFactory === 'function') ? firebaseOrFactory(trace) : firebaseOrFactory;
    const ctx = {
        window: {
            location: { replace: (u) => trace.push('replace ' + u) },
            MARSVET_clearFirestoreCache: async () => trace.push('clearCache'),
        },
        localStorage: { removeItem: (k) => trace.push('rm ' + k) },
        sessionStorage: { removeItem: (k) => trace.push('srm ' + k) },
        console, Promise, setTimeout, clearTimeout,
    };
    if (firebase !== undefined) ctx.firebase = firebase;
    vm.createContext(ctx);
    vm.runInContext(handleLogoutSource() + '\nglobalThis.__logout = handleLogout;', ctx);
    let error = null;
    try { await ctx.__logout(); } catch (e) { error = e; }
    return { trace, error };
}

test('case 1: with no SDK at all, logout navigates instead of throwing', async () => {
    // The SDK-missing reveal: the banner is up, `firebase` is undeclared.
    const { trace, error } = await logout(undefined);
    assert.equal(error, null, 'must not throw: ' + (error && error.message));
    assert.ok(trace.includes('replace teacher-login.html'),
        'the one control the banner state leaves the teacher must still leave the page');
});

test('case 2: with the SDK loaded but no app, logout navigates instead of throwing', async () => {
    // The not-configured reveal (local development): compat firebase.auth()
    // throws "No Firebase App [DEFAULT] has been created".
    let authCalls = 0;
    const { trace, error } = await logout({
        apps: [],
        auth: () => { authCalls++; throw new Error('No Firebase App [DEFAULT] has been created'); },
    });
    assert.equal(error, null, 'must not throw: ' + (error && error.message));
    assert.equal(authCalls, 0, 'firebase.auth() must not be called when there is no app');
    assert.ok(trace.includes('replace teacher-login.html'));
    assert.ok(!trace.includes('clearCache'),
        'nothing to terminate: the Firestore cache clear is for a live app only');
});

test('case 3: the healthy path is unchanged — sweep, signOut, cache clear, THEN navigate', async () => {
    const { trace, error } = await logout((t) => ({
        apps: [{}],
        auth: () => ({ signOut: async () => t.push('signOut') }),
    }));
    assert.equal(error, null);
    const tail = trace.slice(-3);
    assert.deepEqual(tail, ['signOut', 'clearCache', 'replace teacher-login.html'],
        'C2: the cache clear terminates Firestore, so it runs after signOut and immediately before leaving');
});

test('case 4: the shared-browser sweep still runs first in every state', async () => {
    const SWEEP = ['rm marsvet-admin', 'srm marsvet-teacher-entered', 'rm marsvet-classes',
        'rm marsvet-classes-owner-uid', 'rm marsvet-selected-class', 'rm marsvet-condition-assignments'];
    for (const fb of [undefined, { apps: [] }, { apps: [{}], auth: () => ({ signOut: async () => {} }) }]) {
        const { trace } = await logout(fb);
        for (const key of SWEEP) {
            assert.ok(trace.includes(key), key + ' must be swept (' + JSON.stringify(fb) + ')');
        }
        const lastSweep = Math.max(...SWEEP.map((k) => trace.indexOf(k)));
        assert.ok(lastSweep < trace.indexOf('replace teacher-login.html'),
            'the sweep must complete before the navigation');
    }
});
