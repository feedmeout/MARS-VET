/**
 * Firestore rules: `gradingDecisions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-grading-decisions');

// =====================================================================
// gradingDecisions — teacher overlay on writing-submission events.
// Gated to real teachers: the previous `auth != null` let any anonymous
// student write their own grade.
// =====================================================================

test('gradingDecisions: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'gradingDecisions/evt-1'),
        { score: 100, gradedBy: 'me' }));
});

test('gradingDecisions: real teacher CAN write', async () => {
    // Stamped with their own uid, as the hub writes it: create requires it.
    // The ownership matrix is in grading-teacher-scope.test.mjs.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'gradingDecisions/evt-1'),
        { score: 8, gradedBy: 'teacher-1', teacherUid: 'teacher-1' }));
});

test('an anonymous student CANNOT read anyone\'s grades', async () => {
    // The finding. Read was `request.auth != null`, which is world-readable in
    // practice — every student device could pull every team's grades, the
    // teacher's free-text feedback, and the rubric decisions behind them.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 3, feedback: 'Weak collaboration from the whole team.' });
    });
    await assertFails(getDoc(doc(anonymous(), 'gradingDecisions/evt-1')));
});

test('a non-teacher account cannot read them either', async () => {
    // `request.auth != null` would not have closed the leak — the students ARE
    // authenticated. Neither would "not anonymous": a signed-up account that
    // no admin has approved is not staff.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'), { score: 3 });
    });
    await assertFails(getDoc(doc(authed('random-account'), 'gradingDecisions/evt-1')));
});

test('a real teacher CAN still read them', async () => {
    // The half that must not break: hub.html and the analytics dashboard are
    // the teacher readers, and both are teacher surfaces. A teacher reads the
    // decisions stamped with their own uid.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 8, teacherUid: 'teacher-1' });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'gradingDecisions/evt-1')));
});

test('an UNACTIVATED teacher cannot read them', async () => {
    // isTeacher() requires activation. A registered-but-unapproved account is
    // exactly the state the activation PIN exists to gate. Stamped with their
    // own uid, so activation is the only thing that refuses it.
    await seedTeacher('pending-teacher', { activated: false });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 8, teacherUid: 'pending-teacher' });
    });
    await assertFails(getDoc(doc(authed('pending-teacher'), 'gradingDecisions/evt-1')));
});
