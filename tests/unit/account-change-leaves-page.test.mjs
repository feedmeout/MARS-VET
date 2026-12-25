/**
 * A student page does not go on under another account.
 *
 * Firebase shares the sign-in between the tabs of a browser. When a second
 * student logged in in another tab, the first one's station stayed open with
 * nothing saved from it any more. When the teacher signed in on the same PC,
 * the student page ran as the teacher: it said "Your teacher changed your
 * team", and saved the student's research consent with the teacher's account.
 *
 * Now the page goes to the login page as soon as the account is another one,
 * is signed out, or is not the device's owner when the page opens.
 *
 * Fails against the unmodified tree: 6 of 6.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const CONFIG = repoSource('ar-app/firebase-config.js');

function storage(seed = {}) {
    const map = new Map(Object.entries(seed));
    return {
        get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null,
        getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k),
    };
}

/** A student page with the real firebase-config.js; `tick(user)` is one auth change. */
function page({ owner, demo } = {}) {
    let tick = null;
    const went = [];
    const win = { location: { replace: (u) => went.push(u) } };
    const localStorage = storage(owner ? { 'marsvet-owner-uid': owner, 'marsvet-responses': 'typed' } : {});
    const sessionStorage = storage({ 'marsvet-entered': '1', 'marsvet-phase-timer': '{}', ...(demo ? { 'marsvet-demo-mode': '1' } : {}) });
    const ctx = {
        window: win, localStorage, sessionStorage, navigator: {}, console: { log() {}, warn() {}, error() {} },
        document: { write() {}, currentScript: null }, location: { hostname: 'ar-vet.web.app' },
        firebase: { auth: () => ({ onAuthStateChanged: (cb) => { tick = cb; } }) },
    };
    vm.runInNewContext(CONFIG, ctx);
    win.MARSVET_leaveOnAccountChange();
    return { win, went, localStorage, sessionStorage, tick: (u) => tick(u), armed: () => !!tick };
}
const A = { uid: 'a' }, B = { uid: 'b' }, anon = { uid: 'x', isAnonymous: true };

test('another student or the teacher signs in in another tab', () => {
    const p = page({ owner: 'a' });
    p.tick(A);
    assert.deepEqual(p.went, []);
    p.tick(B);
    assert.deepEqual(p.went, ['student-login.html']);
    assert.equal(p.sessionStorage.getItem('marsvet-entered'), null, 'the page asks for a login again');
    assert.equal(p.sessionStorage.getItem('marsvet-phase-timer'), null, 'the lesson\'s clock does not go to the next student');
    assert.equal(p.localStorage.getItem('marsvet-responses'), 'typed', 'saved work stays on the device for its owner');
});

test('a page opened while the teacher is signed in does not run as the teacher', () => {
    const p = page({ owner: 'a' });
    p.tick(B);
    assert.deepEqual(p.went, ['student-login.html']);
});

test('a sign-in that was withdrawn, or signed out in another tab, asks for a login', () => {
    const p = page({ owner: 'a' });
    p.tick(A); p.tick(null);
    assert.deepEqual(p.went, ['student-login.html']);
});

test('a guest\'s page goes when a student logs in in another tab, and not for its own anonymous sign-in', () => {
    const p = page();
    p.tick(null); p.tick(anon);
    assert.deepEqual(p.went, []);
    p.tick(B);
    assert.deepEqual(p.went, ['student-login.html']);
});

test('Log out finishes its own sweep first, and the demo is left alone', () => {
    const p = page({ owner: 'a' });
    p.tick(A);
    p.win.MARSVET_SIGNING_OUT = true;
    p.tick(null);
    assert.deepEqual(p.went, []);
    assert.equal(page({ owner: 'a', demo: true }).armed(), false);
});

test('the app, the AR page and Log out use it', () => {
    for (const f of ['ar-app/app.js', 'ar-app/js/pages/scene-viewer/controller.js']) {
        assert.match(repoSource(f), /window\.MARSVET_leaveOnAccountChange\(\)/, f);
    }
    const panel = repoSource('ar-app/js/pages/index/me-panel.js');
    const flag = panel.indexOf('window.MARSVET_SIGNING_OUT = true');
    assert.ok(flag > 0 && flag < panel.indexOf('firebase.auth().signOut()'), 'said before the sign-out');
});
