/**
 * Firestore rules: `schools`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { useRulesTestEnv, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-schools');

// =====================================================================
// Teacher/admin-managed collections that the student app never writes:
// diagnosticQuizzes (templates), learnerProfiles (teacher-set CEFR),
// schools (staff records). Write is gated to real teachers so an anonymous
// student can't poison templates, overwrite a learner's CEFR profile, or
// forge school records. Read behaviour is unchanged.
// =====================================================================

test('schools: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'schools/sch1'),
        { name: 'Fake School' }));
});

test('schools: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'schools/sch1'),
        { name: 'Demo School' }));
});
