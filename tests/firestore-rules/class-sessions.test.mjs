/**
 * Firestore rules: `classSessions`.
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
    query,
    where,
    limit,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher, TEACHER_A } from './helpers.mjs';

useRulesTestEnv('demo-rules-class-sessions');

// The student join path (session-join.js) and the MARS-1234 verification
// sandbox depend on anonymous-authed students querying classSessions by
// classCode and watching the doc by id (session-resume.js). The isolation
// change must NOT break either path.

test('classSessions: anonymous-authed student CAN still resolve a class code (sandbox MARS-1234 join preserved)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classSessions/session_123'), {
            classCode: 'MARS-1234',
            className: 'Default Class',
            teacherId: TEACHER_A,
            state: 'active',
        });
    });
    const snap = await assertSucceeds(getDocs(query(
        collection(authed('anon-student-uid'), 'classSessions'),
        where('classCode', '==', 'MARS-1234')
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].data().teacherId, TEACHER_A);
    // session-resume.js watches the doc by id after joining.
    await assertSucceeds(getDoc(doc(authed('anon-student-uid'), 'classSessions/session_123')));
});

// =====================================================================
// classSessions — class-level scenario/timer/lock state. Written ONLY by
// the authenticated teacher console; students only read. Gated to real
// teachers so an anonymous student can't rewrite a class's session state.
// =====================================================================

test('classSessions: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'classSessions/sess-1'),
        { classCode: 'MARS-ABCD', locked: true }));
});

test('classSessions: real teacher CAN write, any authed client CAN read', async () => {
    await seedTeacher('teacher-1', { activated: true });
    // The doc must now claim its author. The hub has always written
    // teacherId; the fixture simply did not, and the rule that stops one
    // teacher ending another's live class requires it.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-1'),
        { classCode: 'MARS-ABCD', locked: false, teacherId: 'teacher-1' }));
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'classSessions/sess-1')));
});

// A LIST must name what it is looking for: it returned every teacher's class
// sessions, join codes included, to any signed-in (anonymous) account.
async function seedClassSessions() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'classSessions/a1'), { classCode: 'MARS-AAAA', classId: 'C01', className: 'HVAC 1', teacherId: 'teacher-a', state: 'active' });
        await setDoc(doc(db, 'classSessions/b1'), { classCode: 'MARS-BBBB', classId: 'C01', className: 'Tourism', teacherId: 'teacher-b', state: 'active' });
        await setDoc(doc(db, 'classSessions/a0'), { classCode: 'MARS-AAA0', classId: 'C00', className: 'Default Class', teacherId: 'teacher-a', state: 'active' });
    });
}

test('classSessions: a student cannot list every class session', async () => {
    await seedClassSessions();
    await assertFails(getDocs(collection(authed('student-uid'), 'classSessions')));
    // Class ids are C01, C02, ... on every teacher's device: by id alone is everyone's.
    await assertFails(getDocs(query(collection(authed('student-uid'), 'classSessions'), where('classId', '==', 'C01'))));
    // Nor every teacher's sandbox.
    await assertFails(getDocs(query(collection(authed('student-uid'), 'classSessions'), where('className', '==', 'Default Class'))));
    // Nor signed out.
    await assertFails(getDocs(query(collection(unauth(), 'classSessions'), where('classCode', '==', 'MARS-AAAA'))));
});

test('classSessions: the student app\'s three queries still work', async () => {
    await seedClassSessions();
    const db = authed('student-uid');
    // Joining by the code the teacher hands out (session-join.js).
    const byCode = await assertSucceeds(getDocs(query(collection(db, 'classSessions'), where('classCode', '==', 'MARS-AAAA'), limit(1))));
    assert.equal(byCode.size, 1);
    // Following the live session of the team's teacher (app.js _subscribeLiveSession).
    const byClass = await assertSucceeds(getDocs(query(collection(db, 'classSessions'),
        where('classId', '==', 'C01'), where('teacherId', '==', 'teacher-a'))));
    assert.deepEqual(byClass.docs.map((d) => d.id), ['a1']);
    const sandbox = await assertSucceeds(getDocs(query(collection(db, 'classSessions'),
        where('className', '==', 'Default Class'), where('teacherId', '==', 'teacher-a'))));
    assert.deepEqual(sandbox.docs.map((d) => d.id), ['a0']);
});

test('classSessions: a teacher lists their own sessions; an admin lists any', async () => {
    await seedClassSessions();
    await seedTeacher('teacher-a');
    await assertSucceeds(getDocs(query(collection(authed('teacher-a'), 'classSessions'),
        where('teacherId', '==', 'teacher-a'), where('state', 'in', ['active', 'locked']))));
    await assertFails(getDocs(query(collection(authed('teacher-a'), 'classSessions'),
        where('teacherId', '==', 'teacher-b'), where('state', 'in', ['active', 'locked']))));
    await assertFails(getDocs(collection(authed('teacher-a'), 'classSessions')));
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'classSessions')));
});

// classSessions ownership. The hub's prior-session sweep used to end
// any ACTIVE session sharing a classId, and classroom pseudo-ids are
// allocated DEVICE-LOCALLY, so two teachers' first classes are both C01. The
// client sweep is scoped by teacherId now; the rules tested below are the
// database-level backstop, so even a mis-scoped query is rejected.

test('classSessions: a teacher CANNOT create a session claiming another teacher', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classSessions/sess-forge'),
        { classCode: 'MARS-ABCD', teacherId: 'teacher-2' }));
});

test('classSessions: a teacher CANNOT end another teacher\'s live session', async () => {
    // The finding, at the database.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-a'),
        { classCode: 'MARS-ABCD', classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(updateDoc(doc(authed('teacher-2'), 'classSessions/sess-a'),
        { state: 'ENDED', endedReason: 'superseded' }));
});

test('classSessions: the owner CAN end their own session', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-own'),
        { classCode: 'MARS-ABCD', classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-own'),
        { state: 'ENDED', endedReason: 'superseded' }));
});

test('classSessions: ownership cannot be reassigned to a third party', async () => {
    // Otherwise a teacher takes the session over in one write and ends it in
    // the next.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-own2'),
        { classCode: 'MARS-ABCD', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-own2'),
        { teacherId: 'teacher-3' }));
});

test('classSessions: a teacher CANNOT delete another teacher\'s session', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-del'),
        { classCode: 'MARS-ABCD', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'classSessions/sess-del')));
});

test('classSessions: a legacy doc with no teacherId stays writable', async () => {
    // Deliberate. The field has been written since the collection existed, so
    // the escape covers hand-made fixtures rather than real sessions — and refusing
    // them would strand a class nobody could end.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classSessions/sess-legacy'),
            { classCode: 'MARS-OLD', state: 'ACTIVE' });
    });
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-legacy'),
        { state: 'ENDED' }));
});
