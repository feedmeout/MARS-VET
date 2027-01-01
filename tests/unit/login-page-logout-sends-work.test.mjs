/**
 * "Sign out" on the student login page does not throw work away in silence.
 *
 * A Recorder wrote a report without a connection and the phone went to the
 * next student. The login page greeted the first one and offered "Sign out",
 * which deleted Firestore's offline queue with the report in it. The app's own
 * Log out waits and asks first; the login page did neither, and it could not
 * send the queue, because it opened Firestore without the offline cache.
 *
 * Now the page opens with the cache, so the queue goes out as soon as there is
 * a connection, and Sign out waits for it and asks when it cannot be sent. The
 * page's own write (the student's last visit) does not count as work.
 *
 * Fails against the unmodified tree: 4 of 4.
 *
 * At the database's limit for the day the connection is fine, and the question
 * sent the student to check it. The last two tests fail on that code.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const LOGIN = repoSource('ar-app/js/pages/student-login/login.js');

/** The real login page with a student signed in; `queue()` settles when their earlier writes are sent. */
async function page({ queue, answer, read = async () => ({}), commit = async () => {} }) {
    const calls = [], asked = [];
    let reads = 0;
    let observe, options;
    const el = () => ({ classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {}, querySelector: () => null, style: {} });
    const user = { uid: 'a', email: 'a@example.invalid', displayName: 'Student A', emailVerified: true, metadata: {}, providerData: [] };
    const auth = { currentUser: user, onAuthStateChanged: (f) => { observe = f; }, signOut: async () => { calls.push('signOut'); } };
    const db = {
        waitForPendingWrites: () => { calls.push('wait'); return queue(); },
        collection: () => ({ doc: () => ({ get: async () => ({ exists: false }), set: async () => { calls.push('own write'); } }) }),
        doc: (path) => path,
        runTransaction: async (work) => { reads++; await work({ get: (ref) => { assert.equal(ref, 'students/a'); return read(); } }); await commit(); },
    };
    const window = {
        IS_FIREBASE_CONFIGURED: true,
        MARSVET_isDesignatedAdmin: async () => false,
        MARSVET_claimDeviceFor: () => calls.push('claim'),
        MARSVET_clearStudentState: () => calls.push('sweep'),
        MARSVET_clearFirestoreCache: async () => { calls.push('clearCache'); },
        location: { reload: () => calls.push('reload') },
    };
    const firebase = { apps: [{}], auth() {}, firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 0 } }) };
    const ctx = {
        window, location: window.location, firebase, navigator: {}, console: { warn() {}, error() {}, log() {} },
        MV: { fb: { ensure: (o) => { options = o; return { auth, db, persistence: Promise.resolve() }; } } },
        document: { addEventListener() {}, getElementById: el, querySelector: el, querySelectorAll: () => [] },
        requestAnimationFrame() {}, Promise, Date, Map,
        mvConfirm: async (message) => { calls.push('ask'); asked.push(message); assert.match(message, /has not been sent/); return answer; },
        // The waits run at a hundredth of their length.
        setTimeout: (f, ms) => setTimeout(f, ms / 100), clearTimeout,
    };
    vm.runInNewContext(LOGIN, ctx);
    await observe(user);
    return { calls, asked, options, reads: () => reads, logout: () => ctx.handleLogout() };
}
const never = () => new Promise(() => {});

test('the page opens with the offline cache, and asks for the earlier work before its own write', async () => {
    const p = await page({ queue: async () => {} });
    assert.equal(p.options.persistence, 'multiTab');
    assert.deepEqual(p.calls, ['claim', 'wait', 'own write']);
});

test('work that has gone out is no reason to ask', async () => {
    const p = await page({ queue: async () => {} });
    await p.logout();
    assert.deepEqual(p.calls.slice(3), ['signOut', 'sweep', 'clearCache', 'reload']);
});

test('unsent work: Cancel keeps the account and the queue, and a second press asks again', async () => {
    const p = await page({ queue: never, answer: false });
    await p.logout(); await p.logout();
    assert.deepEqual(p.calls.slice(3), ['ask', 'ask']);
});

const refuses = (code) => async () => { throw Object.assign(new Error(code), { code }); };

test('at the limit for the day the question names the morning, not the connection', async () => {
    // The limit for reads refuses the read; the limit for writes lets it through and refuses the end.
    for (const limit of [{ read: refuses('resource-exhausted') }, { commit: refuses('resource-exhausted') }]) {
        const p = await page({ queue: never, answer: false, ...limit });
        await p.logout();
        assert.equal(p.asked.length, 1);
        assert.match(p.asked[0], /Do not log out: open the app here in the morning, after 10:00\./);
    }
});

test('with no connection the question names it, and work that has gone out costs no read', async () => {
    for (const cut of [{ read: refuses('unavailable') }, { read: never }, {}]) {
        const p = await page({ queue: never, answer: false, ...cut });
        await p.logout();
        assert.match(p.asked[0], /Check your connection first\./);
        assert.equal(p.reads(), 1);
    }
    const sent = await page({ queue: async () => {} });
    await sent.logout();
    assert.equal(sent.reads(), 0);
});

test('unsent work: the phone can still go to the next student', async () => {
    const p = await page({ queue: never, answer: true });
    await p.logout();
    assert.deepEqual(p.calls.slice(3), ['ask', 'signOut', 'sweep', 'clearCache', 'reload']);
});
