/**
 * Firestore rules: `diagnosticQuizzes`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-diagnostic-quizzes');

// =====================================================================
// Teacher/admin-managed collections that the student app never writes:
// diagnosticQuizzes (templates), learnerProfiles (teacher-set CEFR),
// schools (staff records). Write is gated to real teachers so an anonymous
// student can't poison templates, overwrite a learner's CEFR profile, or
// forge school records. Read behaviour is unchanged.
// =====================================================================

test('diagnosticQuizzes: public read, but authed non-teacher (student) CANNOT write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'diagnosticQuizzes/q1'), { title: 'A2 check' });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'diagnosticQuizzes/q1'))); // public read
    await assertFails(setDoc(doc(authed('student-uid'), 'diagnosticQuizzes/q1'),
        { title: 'poisoned' }));
});

test('diagnosticQuizzes: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'diagnosticQuizzes/q1'),
        { title: 'A2 check', items: [] }));
});
