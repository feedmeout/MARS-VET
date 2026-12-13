/**
 * handleLogout works in the third state in which the gate reveals the page:
 * app-compat loaded, auth-compat not.
 *
 * The gate reveals the page behind the "Cannot reach the sign-in service" banner
 * whenever its own SDK_READY probe is false, which includes a partial load. In
 * that state the TEACHER CONTROLS init (which checks only
 * `typeof firebase !== 'undefined'`) still calls firebase.initializeApp, so
 * firebase.apps.length is 1 while firebase.auth is undefined. A probe of
 * `typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length`
 * (as MCAllStudents._db uses) would pass, `firebase.auth().signOut()` would throw
 * TypeError, and the navigation below it would never run. So the probe also
 * requires `typeof firebase.auth === 'function'`, the surface the function calls,
 * matching the gate's SDK_READY.
 *
 * The healthy path (sweep, signOut, cache clear, navigate; case 3) and the two
 * other states, which logout-without-sdk pins, are unchanged.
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
const HUB = readSource(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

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

/** Run the real function against a stub environment; returns the call trace. */
async function logout(firebase) {
    const trace = [];
    const ctx = {
        window: {
            location: { replace: (u) => trace.push('replace ' + u) },
            MARSVET_clearFirestoreCache: async () => trace.push('clearCache'),
        },
        localStorage: { removeItem: (k) => trace.push('rm ' + k) },
        sessionStorage: { removeItem: (k) => trace.push('srm ' + k) },
        console, Promise, setTimeout, clearTimeout,
        firebase,
    };
    vm.createContext(ctx);
    vm.runInContext(handleLogoutSource() + '\nglobalThis.__logout = handleLogout;', ctx);
    let error = null;
    try { await ctx.__logout(); } catch (e) { error = e; }
    return { trace, error };
}

test('case 1: app-compat loaded, auth-compat absent — logout navigates instead of throwing', async () => {
    // The shape the page has after the TEACHER CONTROLS init ran in the
    // partial-load reveal: an app exists, firebase.auth does not.
    const { trace, error } = await logout({ apps: [{}], firestore: () => ({}) });
    assert.equal(error, null, 'must not throw: ' + (error && error.message));
    assert.ok(trace.includes('replace teacher-login.html'),
        'the one control the banner state leaves the teacher must still leave the page');
    assert.ok(!trace.includes('clearCache'),
        'nothing was signed out of, so the Firestore cache clear does not run');
    assert.ok(trace.includes('rm marsvet-classes'), 'the shared-browser sweep still ran first');
});

test('case 2: the probe checks the surface it calls, as the gate\'s SDK_READY does', () => {
    const src = handleLogoutSource();
    assert.match(src, /typeof firebase\.auth === 'function'/,
        'an apps-only probe passes in the partial-load state and reaches firebase.auth()');
    // Still an apps check too: with the SDK loaded but no app, compat
    // firebase.auth() throws "No Firebase App".
    assert.match(src, /firebase\.apps && firebase\.apps\.length/);
});

test('case 3 (preserved): the healthy path is unchanged — sweep, signOut, cache clear, THEN navigate', async () => {
    const trace = [];
    const firebase = { apps: [{}], auth: () => ({ signOut: async () => trace.push('signOut') }) };
    const ctx = {
        window: {
            location: { replace: (u) => trace.push('replace ' + u) },
            MARSVET_clearFirestoreCache: async () => trace.push('clearCache'),
        },
        localStorage: { removeItem: (k) => trace.push('rm ' + k) },
        sessionStorage: { removeItem: (k) => trace.push('srm ' + k) },
        console, Promise, setTimeout, clearTimeout, firebase,
    };
    vm.createContext(ctx);
    vm.runInContext(handleLogoutSource() + '\nglobalThis.__logout = handleLogout;', ctx);
    await ctx.__logout();
    assert.deepEqual(trace.slice(-3), ['signOut', 'clearCache', 'replace teacher-login.html'],
        'C2: the cache clear terminates Firestore, so it runs after signOut and immediately before leaving');
});
