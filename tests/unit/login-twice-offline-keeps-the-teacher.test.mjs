/**
 * Opening the login page twice without a connection leaves the student with
 * their teacher.
 *
 * The page writes the student's last visit, and gives a record that has none
 * an empty list of teachers. It reads the record first; when that failed it
 * left the list alone. Since the page keeps Firestore's offline cache, the
 * first visit's own write waits there, and on the second visit the read
 * answered with it: a record without a list. So the page queued an empty list,
 * and once the phone was online it took the student off their teacher: every
 * teacher's hub listed them as nobody's, until their next lesson.
 *
 * Runs the real page over the answers the SDK gives (checked with firebase
 * 12.14 on a closed port: the first get() throws `unavailable`, the second
 * resolves with the pending write, `fromCache: true`).
 *
 * Fails against the unmodified tree: 1 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const LOGIN = repoSource('ar-app/js/pages/student-login/login.js');

/** What the real login page writes to the student's own record, for one answer of the read before it. */
async function visit(answer) {
    let observe;
    const writes = [];
    const el = () => ({ classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {}, querySelector: () => null, style: {} });
    const user = { uid: 'a', email: 'a@example.invalid', displayName: 'Student A', emailVerified: true, metadata: {}, providerData: [] };
    const db = {
        collection: (name) => ({ doc: () => ({
            get: async () => { if (name !== 'students') return { exists: false }; return answer(); },
            set: async (data) => { writes.push(data); },
        }) }),
    };
    const window = { IS_FIREBASE_CONFIGURED: true, MARSVET_isDesignatedAdmin: async () => false, location: {} };
    const firebase = { apps: [{}], auth() {}, firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 0 } }) };
    vm.runInNewContext(LOGIN, {
        window, location: window.location, firebase, navigator: {}, console: { warn() {}, error() {}, log() {} },
        MV: { fb: { ensure: () => ({ auth: { currentUser: user, onAuthStateChanged: (f) => { observe = f; } }, db, persistence: Promise.resolve() }) } },
        document: { addEventListener() {}, getElementById: el, querySelector: el, querySelectorAll: () => [] },
        requestAnimationFrame() {}, Promise, Date, Map, setTimeout, clearTimeout,
    });
    await observe(user);
    assert.equal(writes.length, 1);
    return writes[0];
}

test('the page\'s own write, still waiting in the cache, is no record without a teacher', async () => {
    const wrote = await visit(() => ({
        exists: true, metadata: { fromCache: true, hasPendingWrites: true },
        data: () => ({ uid: 'a', email: 'a@example.invalid', role: 'student', lastSeen: null }),
    }));
    assert.equal('teacherUids' in wrote, false);
});

test('a record that the server gives without a list still gets one', async () => {
    const wrote = await visit(() => ({ exists: true, metadata: { fromCache: false }, data: () => ({ uid: 'a' }) }));
    assert.equal(JSON.stringify(wrote.teacherUids), '[]');
});

test('a read that fails still leaves the list alone', async () => {
    const wrote = await visit(() => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); });
    assert.equal('teacherUids' in wrote, false);
});
