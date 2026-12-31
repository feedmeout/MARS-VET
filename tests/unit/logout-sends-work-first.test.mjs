/**
 * Log out sends what the student wrote before it deletes it.
 *
 * Signing out clears the student's drafts from localStorage and Firestore's
 * offline queue from IndexedDB, so the next student on a shared phone finds
 * neither. It did so at once: a report sent, or an answer typed, while the
 * connection was slow or gone was still in that queue, and went with it. The
 * team and the teacher never received it, and nothing told the student.
 *
 * Now the draft goes out and the queue is waited for first. When it does not
 * empty, the student is asked, and Cancel keeps them signed in with their work.
 * The analytics session also ends before the sign-out: the rules refuse its end
 * from the next student on the phone.
 *
 * Fails against the unmodified tree: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const PANEL = repoSource('ar-app/js/pages/index/me-panel.js');

/** The real me-panel.js on a page whose Firestore queue empties when `queue` settles. */
function panel({ queue, answer, limit = false }) {
    const calls = [], asked = [];
    const auth = { currentUser: { uid: 'u1' }, signOut: async () => { calls.push('signOut'); } };
    const db = { waitForPendingWrites: () => { calls.push('wait'); return queue(); } };
    const window = {
        app: {
            currentLanguage: 'en',
            _flushDraftAutosave: () => calls.push('save'),
            _flushDraftPublish: () => calls.push('publish'),
        },
        LA: { isActive: true, endSession: () => { calls.push('endSession'); window.LA.isActive = false; } },
        MARSVET_clearStudentState: () => calls.push('sweep'),
        MARSVET_clearFirestoreCache: async () => { calls.push('clearCache'); },
        mvConfirm: async (message) => { calls.push('ask'); asked.push(message); assert.match(message, /has not been sent/); return answer; },
        OfflineManager: { limit },
        location: { replace: (url) => calls.push(url) },
        MV: { html: { escape: String } },
    };
    const firebase = { apps: [{}], auth: () => auth, firestore: () => db };
    window.firebase = firebase;
    const store = { getItem: () => null, setItem() {}, removeItem() {} };
    const document = { addEventListener() {}, querySelector: () => null, getElementById: () => null };
    // The waits run at a hundredth of their length.
    const soon = (f, ms) => setTimeout(f, ms / 100);
    vm.runInNewContext(PANEL, { window, document, firebase, localStorage: store, sessionStorage: store, setTimeout: soon, Promise, JSON, console, MV: window.MV });
    return { window, calls, asked };
}

test('the draft and the queued writes go out before anything is deleted', async () => {
    let arrived = false;
    const { window, calls } = panel({
        queue: () => new Promise((r) => setTimeout(() => { arrived = true; r(); }, 10)),
    });
    await window.logoutStudent();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(arrived, true);
    assert.deepEqual(calls, ['save', 'publish', 'wait', 'endSession', 'wait',
        'signOut', 'clearCache', 'sweep', 'student-login.html']);
});

test('with no connection the student is asked, and Cancel keeps the work and the account', async () => {
    const { window, calls } = panel({ queue: () => new Promise(() => {}), answer: false });
    await window.logoutStudent();
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(calls, ['save', 'publish', 'wait', 'ask']);
    // And the button works again.
    await window.logoutStudent();
    assert.equal(calls.filter((c) => c === 'ask').length, 2);
});

test('with no connection the student can still leave the phone to the next one', async () => {
    const { window, calls } = panel({ queue: () => new Promise(() => {}), answer: true });
    await window.logoutStudent();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(calls.slice(3), ['ask', 'endSession', 'signOut', 'clearCache', 'sweep', 'student-login.html']);
});

// Fails without the words for the limit: "Check your connection first" sent a
// student whose connection was fine to log out and lose the work.
test('at the database\'s limit for the day the question says to stay logged in, and until when', async () => {
    const held = () => new Promise(() => {});
    const offline = panel({ queue: held, answer: false });
    await offline.window.logoutStudent();
    assert.match(offline.asked[0], /Check your connection first\.$/);
    const { window, asked } = panel({ queue: held, answer: false, limit: true });
    await window.logoutStudent();
    assert.match(asked[0], /If you log out now, it is lost\. Do not log out: open the app here in the morning, after 10:00\.$/);
});
