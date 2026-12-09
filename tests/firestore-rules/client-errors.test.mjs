/**
 * Error reports: who files them, and who reads them.
 *
 * js/error-reporting.js files one client_errors doc per uncaught error. It
 * holds the message, the stack, the userAgent and the LA session id, so it
 * is read only by the admin and by the teacher it names: teacherUid, the
 * teacher whose class session the reporting device joined (the
 * marsvet-active-class-session link). The attention rail
 * (teacher-dashboard/attention-queue.js) asks for its own teacher's reports;
 * an unstamped report is the admin's alone. The page address is sent without
 * its query string and fragment, where scene-viewer.html carries the role and
 * the study arm.
 *
 * Pinned here, with the payload buildPayload() writes:
 *   - a signed-in device files a report, with or without the stamp; a stamp
 *     must be a uid-sized string, and no other key is taken;
 *   - the named teacher reads it, through the rail's own query; another
 *     teacher, a student and an unscoped list read nothing;
 *   - the admin (promoted, or the designated admin's claim) reads them all,
 *     unstamped ones included;
 *   - below the banner, the shape every report is held to: a signed-in
 *     caller, the fixed key set, per-field caps, and no update or delete.
 *
 * tests/unit/error-report-page-address.test.mjs pins the browser side: no
 * query string or fragment, and the class teacher's stamp.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    getDoc,
    getDocs,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    collection,
    query,
    where,
    serverTimestamp,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous } from './helpers.mjs';

const MINUTE = 60 * 1000;
const START = new Date(Date.now() - 30 * MINUTE).toISOString();

useRulesTestEnv('demo-client-errors');

// After the shared hook has cleared the database.
beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teachers/t1'), { activated: true });
        await setDoc(doc(db, 'teachers/t2'), { activated: true });
        await setDoc(doc(db, 'teachers/promoted'), { activated: true, isAdmin: true });
        const at = new Date(Date.now() - 5 * MINUTE).toISOString();
        await setDoc(doc(db, 'client_errors/mine'), report({ teacherUid: 't1', timestamp: at }));
        await setDoc(doc(db, 'client_errors/theirs'), report({ teacherUid: 't2', timestamp: at }));
        await setDoc(doc(db, 'client_errors/unstamped'), without(report({ timestamp: at }), 'teacherUid'));
    });
});

/** What js/error-reporting.js buildPayload() sends, a null field dropped. */
function report(over = {}) {
    return {
        errorType: 'unhandledrejection',
        message: 'NotAllowedError: Permission denied',
        stack: 'NotAllowedError: Permission denied\n    at startCamera (scene-viewer.html:1)',
        url: 'https://ar-vet.web.app/scene-viewer.html',
        userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0',
        timestamp: new Date().toISOString(),
        sessionId: 'la_1767000000000_abc123',
        teacherUid: 't1',
        language: 'el',
        appVersion: 'abc1234',
        ...over,
    };
}
const without = (o, k) => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));

const student = () => testEnv.authenticatedContext('stu-1', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const teacher = (uid) => testEnv.authenticatedContext(uid, { email: `${uid}@school.gr`, email_verified: true }).firestore();
const designated = () => testEnv.authenticatedContext('owner', { email: 'owner@example.org', email_verified: true, admin: true }).firestore();

// teacher-dashboard/attention-queue.js subscribeAll.
const railQuery = (db, uid) => query(collection(db, 'client_errors'),
    where('teacherUid', '==', uid), where('timestamp', '>=', START));

test('a signed-in device files a report, stamped or not', async () => {
    await assertSucceeds(addDoc(collection(student(), 'client_errors'), report()));
    await assertSucceeds(addDoc(collection(student(), 'client_errors'), without(report(), 'teacherUid')));
    await assertFails(addDoc(collection(testEnv.unauthenticatedContext().firestore(), 'client_errors'), report()));
});

test('the stamp is a uid-sized string, and no other key is taken', async () => {
    for (const teacherUid of ['', 7, ['t1'], 'x'.repeat(129)]) {
        await assertFails(addDoc(collection(student(), 'client_errors'), report({ teacherUid })), String(teacherUid));
    }
    await assertSucceeds(addDoc(collection(student(), 'client_errors'), report({ teacherUid: 'x'.repeat(128) })));
    await assertFails(addDoc(collection(student(), 'client_errors'), report({ teamId: 'T001' })));
});

test('the named teacher reads their reports through the rail\'s query', async () => {
    const db = teacher('t1');
    const snap = await assertSucceeds(getDocs(railQuery(db, 't1')));
    assert.deepEqual(snap.docs.map((d) => d.id), ['mine']);
    await assertSucceeds(getDoc(doc(db, 'client_errors/mine')));
});

test('another teacher\'s reports, an unstamped one and an unscoped list are refused to a teacher', async () => {
    const db = teacher('t1');
    await assertFails(getDoc(doc(db, 'client_errors/theirs')));
    await assertFails(getDoc(doc(db, 'client_errors/unstamped')));
    await assertFails(getDocs(railQuery(db, 't2')));
    await assertFails(getDocs(query(collection(db, 'client_errors'), where('timestamp', '>=', START))));
    await assertFails(getDocs(collection(db, 'client_errors')));
});

test('a student reads no report, not even one naming their own uid', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'client_errors/self'), report({ teacherUid: 'stu-1' })));
    const db = student();
    await assertFails(getDoc(doc(db, 'client_errors/self')));
    await assertFails(getDocs(railQuery(db, 'stu-1')));
    await assertFails(getDocs(collection(db, 'client_errors')));
});

test('the admin reads them all, unstamped ones included', async () => {
    for (const db of [teacher('promoted'), designated()]) {
        const snap = await assertSucceeds(getDocs(collection(db, 'client_errors')));
        assert.deepEqual(snap.docs.map((d) => d.id).sort(), ['mine', 'theirs', 'unstamped']);
    }
});

test('reports stay immutable', async () => {
    await assertFails(setDoc(doc(teacher('t1'), 'client_errors/mine'), report({ message: 'changed' })));
    await assertFails(setDoc(doc(teacher('promoted'), 'client_errors/mine'), report({ message: 'changed' })));
});

// =====================================================================
// client_errors — write-only for triage, immutable, size-capped
// =====================================================================

test('client_errors: a signed-in (anonymous) client CAN create a small valid error doc; no sign-in is refused', async () => {
    const report = {
        message: 'TypeError: x is null',
        stack: '...',
        url: 'https://ar-vet.web.app/scene-viewer.html',
        userAgent: 'Mozilla/5.0',
        timestamp: serverTimestamp(),
        sessionId: 'abc123',
        language: 'en',
        errorType: 'unhandled-error',
        appVersion: '5a7ca59',
    };
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'), report));
    // js/error-reporting.js buffers a report until its page has a user.
    await assertFails(addDoc(collection(unauth(), 'client_errors'), report));
    // The timestamp is a server time or a short ISO string, nothing else.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: '2026-11-20T10:00:00.000Z' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: 'x'.repeat(5000) }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: { padding: 'x'.repeat(5000) } }));
});

test('client_errors: unauth client CANNOT include extra/unexpected fields', async () => {
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'Trying to inject',
        evilField: 'pwn',
    }));
});

test('client_errors: unauth client CANNOT read other clients\' errors', async () => {
    let errId;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'client_errors'),
            { message: 'seeded' });
        errId = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `client_errors/${errId}`)));
});

test('client_errors: error log is immutable — no updates or deletes', async () => {
    let errId;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'client_errors'),
            { message: 'seeded' });
        errId = ref.id;
    });
    await assertFails(updateDoc(
        doc(authed('researcher'), `client_errors/${errId}`),
        { message: 'redacted' }
    ));
    await assertFails(deleteDoc(
        doc(authed('researcher'), `client_errors/${errId}`)
    ));
});

test('client_errors: oversized stack (>8KB) is rejected', async () => {
    const huge = 'A'.repeat(9000);
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'small',
        stack: huge,
    }));
});

test('client_errors: oversized message (>2KB) is rejected', async () => {
    const huge = 'A'.repeat(3000);
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: huge,
    }));
});

// The four largest client_errors fields were capped and the remaining
// short identifiers were not. Not a plausible attack on their own, but
// "the big ones are capped" is not a bound on the document.
test('client_errors: the short identifier fields are capped', async () => {
    for (const [field, value] of [
        ['sessionId', 's'.repeat(128)],
        ['language', 'e'.repeat(16)],
        ['errorType', 'e'.repeat(64)],
        ['appVersion', 'v'.repeat(64)],
    ]) {
        await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
            message: 'TypeError', stack: '...', url: 'https://x/y', userAgent: 'UA',
            timestamp: '2026-05-27T10:00:00Z',
            sessionId: 'abc', language: 'en', errorType: 'unhandled-error', appVersion: '1',
            [field]: value,
        }));
    }
});

test('client_errors: a serverTimestamp is still accepted', async () => {
    // The cap that was NOT added, and why. .size() on a Timestamp is an
    // evaluation error, so capping `timestamp` denies the write outright — an
    // earlier version of the rule did exactly that and broke every report
    // using serverTimestamp. Pinned so it is not "completed" later.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'TypeError', stack: '...', url: 'https://x/y', userAgent: 'UA',
        timestamp: serverTimestamp(),
        sessionId: 'abc', language: 'en', errorType: 'unhandled-error', appVersion: '1',
    }));
});
