/**
 * Firestore rules: `events`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    collection,
    addDoc,
    writeBatch,
    query,
    where,
    orderBy,
    serverTimestamp,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    designatedAdmin,
    TEACHER_A,
    TEACHER_B,
    seedTeacher,
    seedIsolationFixtures,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-events');

// =====================================================================
// sessions / events — research data, anonymous-friendly create, auth read
// =====================================================================

test('events: a signed-in session posts an event-shaped doc; anything else is refused', async () => {
    // The hub's condition_assigned event carries a server timestamp; the
    // student stream an ISO string. Both stay valid.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'scenario_started', timestamp: serverTimestamp(), userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventId: 'evt_1_abc', sessionId: 'sess_1', participantId: 'S001', teacherUid: null,
        classSessionId: null, teamId: 'T001', eventType: 'location_visit',
        timestamp: '2026-11-19T09:00:00.000Z', data: { locationIndex: 2 }, userId: 'stu-1',
        savedAt: serverTimestamp(),
    }));
    // No sign-in; no event type; script in the event type (the dashboard
    // rendered it); a foreign userId; an over-long id.
    await assertFails(addDoc(collection(unauth(), 'events'), { eventType: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'), { type: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: '<img src=x onerror=alert(1)>' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', userId: 'someone-else' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', participantId: 'S'.repeat(200) }));
});

test('events: unauth read denied', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `events/${id}`)));
});

// =====================================================================
// sessions / events — SERVER-SIDE PER-TEACHER ISOLATION.
// Every session/event is stamped with the owning teacher's uid
// (`teacherUid`, resolved from the classSessions doc at class-join time).
// A teacher reads only their own stamp; admins read everything; legacy
// docs without the stamp are admin-only. Anonymous students keep full
// create ability but gain NO read access — not to their own class's
// data, and especially not to other classes'.
// =====================================================================

test('events isolation: teacher A CAN read own event, CANNOT read teacher B\'s', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-b')));
});

test('events isolation: a revoked teacher cannot get or list their own stamped events', async () => {
    await seedIsolationFixtures();
    await seedTeacher(TEACHER_A, { activated: false });
    const db = authed(TEACHER_A);
    await assertFails(getDoc(doc(db, 'events/evt-a')));
    await assertFails(getDocs(query(collection(db, 'events'), where('teacherUid', '==', TEACHER_A))));
});

test('events isolation: anonymous-authed student CANNOT read events', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
});

test('events isolation: admin CAN read all; legacy event is admin-only', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-b')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-legacy')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
});

test('events isolation: teacher\'s scoped per-session LIST query succeeds', async () => {
    await seedIsolationFixtures();
    // The exact getEventsForSession shape for non-admins.
    const snap = await assertSucceeds(getDocs(query(
        collection(authed(TEACHER_A), 'events'),
        where('teacherUid', '==', TEACHER_A),
        where('sessionId', '==', 'sess-a'),
        orderBy('timestamp', 'asc')
    )));
    assert.equal(snap.size, 1);
});

test('events isolation: UNSCOPED events list by non-admin teacher is denied; admin OK', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(collection(authed(TEACHER_A), 'events')));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'events')));
});

test('events isolation: anonymous create still allowed (stamped and unstamped)', async () => {
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: TEACHER_A,
        timestamp: '2026-06-02T09:05:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: null,
        timestamp: '2026-06-02T09:06:00Z',
        userId: 'stu-1',
    }));
});

test('events isolation: the event log stays immutable — updates denied for everyone', async () => {
    await seedIsolationFixtures();
    await assertFails(updateDoc(doc(unauth(), 'events/evt-a'), { eventType: 'tampered' }));
    await assertFails(updateDoc(doc(authed(TEACHER_A), 'events/evt-a'), { teacherUid: TEACHER_B }));
    await assertFails(updateDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'tampered' }));
});

// The event stream is APPEND-ONLY for every client: "The behavioural
// telemetry is held as an immutable event stream ... an append-only stream
// can be audited and replayed." No client deletes an event, admins
// included (the LA Dashboard has no Clear Data). The right to erasure runs through the Admin SDK
// processor, which rules do not govern.
test('events: append-only — no client deletes an event, the admins included', async () => {
    await seedIsolationFixtures();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        // The designated admin, signed in with the admin claim, isAdmin set.
        await setDoc(doc(ctx.firestore(), 'teachers/designated-admin'), { activated: true, isAdmin: true });
    });
    await assertFails(deleteDoc(doc(unauth(), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
    // The owning teacher.
    await assertFails(deleteDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    // An admin teacher (isAdmin), on a stamped and on an unstamped event.
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
    // The designated admin (the claim).
    await assertFails(deleteDoc(doc(designatedAdmin('designated-admin'), 'events/evt-b')));
    // A batch is no way round it.
    const db = authed('admin-uid');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'events/evt-a'));
    batch.delete(doc(db, 'events/evt-b'));
    await assertFails(batch.commit());
    // The stream still takes new events, and the admin still reads them all.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'hint_usage', sessionId: 'sess-x', teacherUid: TEACHER_A, timestamp: '2026-06-02T09:07:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-a')));
    // Overwriting an event with set() is an update: denied too.
    await assertFails(setDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'replaced' }));
});

test('events: unauth client CANNOT delete', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(unauth(), `events/${id}`)));
});

test('events: authed non-admin teacher CANNOT delete (admin gate)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/regular-uid'),
            { isAdmin: false });
    });
    await assertFails(deleteDoc(doc(authed('regular-uid'), `events/${id}`)));
});

// Was "admin teacher CAN delete (Clear Data path)". The manuscript's
// append-only stream replaces it: no client deletes an event, admins included
// (see "events: append-only" above).
test('events: admin teacher CANNOT delete either (append-only)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertFails(deleteDoc(doc(authed('admin-uid'), `events/${id}`)));
});
