/**
 * Firestore rules: `sessions`.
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
    TEACHER_A,
    TEACHER_B,
    seedTeacher,
    seedIsolationFixtures,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-sessions');

// =====================================================================
// sessions / events — research data, anonymous-friendly create, auth read
// =====================================================================

test('sessions: a signed-in session creates one; no sign-in, or a foreign userId, is refused', async () => {
    // The student app writes behind its sign-in gate, and a write refused
    // before sign-in is queued and replayed (firebase-service.js), so
    // requiring auth loses nothing. The old `create: if true` took any shape
    // from anyone.
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-001'),
        { teamId: 'team-1', startTime: '2026-11-20T09:00:00.000Z', savedAt: serverTimestamp(), userId: 'stu-1' }));
    await assertFails(setDoc(doc(unauth(), 'sessions/sess-002'),
        { teamId: 'team-1', startTime: '2026-11-20T09:00:00.000Z' }));
    // userId names the writer: it cannot be someone else.
    await assertFails(setDoc(doc(anonymous('stu-1'), 'sessions/sess-003'),
        { teamId: 'team-1', userId: 'someone-else' }));
    // Field sizes are held.
    await assertFails(setDoc(doc(anonymous('stu-1'), 'sessions/sess-004'),
        { teamId: 'team-1', teamName: 'x'.repeat(5000) }));
});

test('sessions: unauth read denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-001'),
            { teamId: 'team-1' });
    });
    await assertFails(getDoc(doc(unauth(), 'sessions/sess-001')));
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

test('sessions isolation: teacher A CAN read their own stamped session', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed(TEACHER_A), 'sessions/sess-a')));
});

test('sessions isolation: a revoked teacher cannot get or list their own stamped sessions', async () => {
    await seedIsolationFixtures();
    await seedTeacher(TEACHER_A, { activated: false });
    const db = authed(TEACHER_A);
    await assertFails(getDoc(doc(db, 'sessions/sess-a')));
    await assertFails(getDocs(query(collection(db, 'sessions'), where('teacherUid', '==', TEACHER_A))));
});

test('sessions isolation: teacher A CANNOT read teacher B\'s session', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed(TEACHER_A), 'sessions/sess-b')));
});

test('sessions isolation: anonymous-authed student CANNOT read any session (even own class\'s)', async () => {
    await seedIsolationFixtures();
    // Students sign in anonymously, so `request.auth != null` holds for them —
    // the owner check is what keeps them out.
    await assertFails(getDoc(doc(authed('anon-student-uid'), 'sessions/sess-a')));
});

test('sessions isolation: admin CAN read any teacher\'s session', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-a')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-b')));
});

test('sessions isolation: legacy doc without teacherUid is ADMIN-ONLY', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed(TEACHER_A), 'sessions/sess-legacy')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-legacy')));
});

test('sessions isolation: teacher\'s scoped LIST query (where teacherUid==self) succeeds', async () => {
    await seedIsolationFixtures();
    // The exact query shape the LA dashboard / hub run for non-admins.
    const snap = await assertSucceeds(getDocs(query(
        collection(authed(TEACHER_A), 'sessions'),
        where('teacherUid', '==', TEACHER_A),
        orderBy('startTime', 'desc')
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'sess-a');
});

test('sessions isolation: UNSCOPED list query by a non-admin teacher is denied', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(collection(authed(TEACHER_A), 'sessions')));
});

test('sessions isolation: student cannot list-query ANOTHER teacher\'s stamp', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(query(
        collection(authed('anon-student-uid'), 'sessions'),
        where('teacherUid', '==', TEACHER_A)
    )));
});

test('sessions isolation: admin CAN run the unscoped list query', async () => {
    await seedIsolationFixtures();
    const snap = await assertSucceeds(getDocs(collection(authed('admin-uid'), 'sessions')));
    assert.equal(snap.size, 3);
});

test('sessions isolation: anonymous student CAN still create a stamped session', async () => {
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-new'), {
        teamName: 'Team Gamma',
        teacherUid: TEACHER_A,
        startTime: '2026-06-02T09:00:00Z',
        userId: 'stu-1',
    }));
});

test('sessions isolation: anonymous student CAN still create an UNstamped session (teacherUid null)', async () => {
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-solo'), {
        teamName: 'Solo Practice',
        teacherUid: null,
        startTime: '2026-06-02T09:00:00Z',
        userId: 'stu-1',
    }));
});

test('sessions isolation: update keeping the same stamp is allowed (saveSession overwrite)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-a'), {
        teamName: 'Team Alpha',
        teacherUid: TEACHER_A,
        startTime: '2026-06-01T10:00:00Z',
        endTime: '2026-06-01T10:40:00Z',
    }));
});

test('sessions isolation: update CHANGING the stamp is denied (no re-stamping another class\'s data)', async () => {
    await seedIsolationFixtures();
    await assertFails(updateDoc(doc(authed(TEACHER_B), 'sessions/sess-a'),
        { teacherUid: TEACHER_B }));
});

test('sessions isolation: a missing stamp may be backfilled once (legacy doc claimed by later saves)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(updateDoc(doc(anonymous('stu-1'), 'sessions/sess-legacy'),
        { teacherUid: TEACHER_A }));
});

test('sessions isolation: merge update NOT touching the stamp is allowed (condition sync path)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-a'),
        { condition: 'AR_ASYMMETRIC' }, { merge: true }));
    // Signed out, it is refused; condition-system.js signs in first.
    await assertFails(setDoc(doc(unauth(), 'sessions/sess-a'),
        { condition: 'AR_ASYMMETRIC' }, { merge: true }));
});

// No client deletes a session, admins included (the owner's decision). A rule
// of `request.auth != null` would let any authenticated user delete every
// document in sessions or events, and letting admins delete is closed too.
// The right to erasure runs on the Admin SDK, outside the rules. (events
// allows no client delete either: see "events: append-only".)

test('sessions: unauth client CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
    });
    await assertFails(deleteDoc(doc(unauth(), 'sessions/sess-del')));
});

test('sessions: authed non-admin teacher CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
        // teacher exists but is NOT admin
        await setDoc(doc(ctx.firestore(), 'teachers/regular-uid'),
            { isAdmin: false });
    });
    await assertFails(deleteDoc(doc(authed('regular-uid'), 'sessions/sess-del')));
});

test('sessions: authed user with NO teachers doc CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
    });
    await assertFails(deleteDoc(doc(authed('orphan-uid'), 'sessions/sess-del')));
});

test('sessions: admin teacher CANNOT delete either', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'sessions/sess-del')));
});

test('sessions: a batch delete by the admin is denied as a whole', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-b1'), { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'sessions/sess-b2'), { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { isAdmin: true });
    });
    const db = authed('admin-uid');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sessions/sess-b1'));
    batch.delete(doc(db, 'sessions/sess-b2'));
    await assertFails(batch.commit());
});
