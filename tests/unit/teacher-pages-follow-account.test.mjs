/**
 * The live page and Analytics end with the teacher's sign-in.
 *
 * A student logged in on the teacher's PC, in another tab. The hub went to the
 * teacher login, but the live page stayed "Connected" with its numbers frozen,
 * and Analytics, reloaded in the tab the teacher had used, showed the class's
 * lessons from the cache: the tab's own marker skipped the check.
 *
 * Now both watch the account: signed out, or somebody else, and the page goes
 * to the teacher login. The marker still saves the blank page while the check runs.
 *
 * Fails against the unmodified tree: 3 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const T = { uid: 't' }, S = { uid: 's' };

/** The real gate.js; `tick(user)` is one auth change, `teachers` the activated ones. */
function gate({ marker, offline } = {}) {
    let cb = null, ready = null;
    const went = [];
    const store = new Map(marker ? [['marsvet-teacher-entered', '1']] : []);
    const style = {};
    const auth = { onAuthStateChanged: (f) => { cb = f; } };
    const doc = (uid) => ({ get: async () => {
        if (offline) throw new Error('offline');
        return { exists: uid === 't', data: () => ({ activated: true }) };
    } });
    const window = { IS_FIREBASE_CONFIGURED: true, location: { search: '', replace: (u) => went.push(u) } };
    vm.runInNewContext(repoSource('ar-app/js/pages/analytics-dashboard/gate.js'), {
        window, URLSearchParams, console: { warn() {}, error() {} },
        MV: { fb: { ensure: () => ({ auth }) } },
        firebase: { firestore: () => ({ collection: () => ({ doc }) }) },
        sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
        document: { documentElement: { style }, addEventListener: (e, f) => { if (e === 'DOMContentLoaded') ready = f; } },
    });
    if (ready) ready();
    return {
        went, style, marked: () => store.has('marsvet-teacher-entered'),
        tick: async (u) => { if (cb) cb(u); await new Promise((r) => setTimeout(r, 0)); },
    };
}

test('Analytics opened in the teacher\'s tab by a student goes to the login', async () => {
    const g = gate({ marker: true });
    await g.tick(S);
    assert.deepEqual(g.went, ['../teacher-login.html']);
    assert.equal(g.marked(), false);
});

test('Analytics left open goes when somebody else signs in, or the teacher signs out', async () => {
    for (const next of [S, null, { uid: 'other-teacher' }]) {
        const g = gate({ marker: true });
        await g.tick(T);
        assert.deepEqual(g.went, []);
        await g.tick(next);
        assert.deepEqual(g.went, ['../teacher-login.html'], JSON.stringify(next));
        assert.equal(g.marked(), false);
    }
});

test('the teacher\'s own tab is shown at once, and stays without a connection', async () => {
    const g = gate({ marker: true, offline: true });
    assert.notEqual(g.style.visibility, 'hidden');
    await g.tick(T);
    assert.deepEqual(g.went, []);
    assert.equal(g.marked(), true);
});

test('a first visit is hidden until the teacher is known', async () => {
    const g = gate();
    assert.equal(g.style.visibility, 'hidden');
    await g.tick(T);
    assert.equal(g.style.visibility, 'visible');
    assert.deepEqual(g.went, []);
});

test('the live page leaves with the account it was opened by', () => {
    const src = repoSource('ar-app/teacher-dashboard/dashboard.js');
    const from = src.indexOf('window.MARSVET_TEACHER_SCOPE = this.teacherScope;');
    const block = src.slice(from, src.indexOf("this.updateConnectionStatus('online');", from));
    for (const [next, leaves] of [[T, false], [S, true], [null, true]]) {
        let cb = null;
        const went = [];
        const window = { location: { replace: (u) => went.push(u) } };
        new Function('window', 'user', block).call(
            { teacherScope: {}, auth: { onAuthStateChanged: (f) => { cb = f; } } }, window, T);
        assert.ok(cb, 'the page keeps watching the account');
        cb(T); cb(next);
        assert.deepEqual(went, leaves ? ['../teacher-login.html'] : []);
    }
});
