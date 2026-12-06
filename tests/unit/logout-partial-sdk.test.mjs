/**
 * handleLogout still threw in the third state in which the gate
 * reveals the page: app-compat loaded, auth-compat not.
 *
 * The fix made Logout work with no SDK at all and with the SDK loaded but no
 * app. It probed the way MCAllStudents._db does:
 *
 *     typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length
 *
 * The gate reveals the page behind the "Cannot reach the sign-in service"
 * banner whenever its own SDK_READY probe is false, and that probe
 * spells out a partial load: app-compat arrived, auth-compat did not. In
 * that state the TEACHER CONTROLS init — which checks only
 * `typeof firebase !== 'undefined'` — still calls firebase.initializeApp,
 * so firebase.apps.length is 1 while firebase.auth is undefined. The earlier
 * probe passed, `firebase.auth().signOut()` threw TypeError, and the
 * navigation below it never ran: the same "button does nothing, promise
 * rejects unhandled" outcome the earlier fix set out to remove.
 *
 * OBSERVED by lifting `async function handleLogout()` into node:vm with
 * `firebase = { apps: [{}], firestore: () => ({}) }` and no `auth`:
 * "THREW: TypeError firebase.auth is not a function", trace empty — no
 * `replace teacher-login.html`.
 *
 * FIXED: the probe also requires `typeof firebase.auth === 'function'`, the
 * surface the function actually calls, matching the gate's SDK_READY.
 *
 * DELIBERATELY NOT CHANGED: the healthy path (sweep, signOut, cache clear,
 * navigate — case 3) and the two earlier states, which logout-without-sdk
 * still pins.
 *
 * Fails against the unmodified tree: 2 of 3.
 * (Cases 1 and 2. Case 3 is the healthy-path preservation check.)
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
