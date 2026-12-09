/**
 * Firestore rules: `learnerProfiles`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-learner-profiles');

// =====================================================================
// learnerProfiles — CEFR learner model, keyed by (masked) email.
// Read was once public; it MUST be auth-gated so identity-linked
// assessment data never leaks to unauthenticated clients.
// =====================================================================

test('learnerProfiles: unauth client CANNOT read a profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1', levelHistory: [] });
    });
    await assertFails(getDoc(doc(unauth(), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: AB — an anonymous STUDENT cannot read a profile', async () => {
    // The finding. `allow read: if request.auth != null` was true for the whole
    // cohort, because every student signs in anonymously. The
    // existing pair of tests above and below covered unauth and teacher and
    // left the case in between — which was the only one that was open.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1' });
    });
    await assertFails(getDoc(doc(anonymous(), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: AB — and cannot LIST them, which is where the emails are', async () => {
    // `read` grants list, and the doc ids ARE sanitised email addresses — so a
    // listing yields student emails without reading a single field.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1' });
    });
    await assertFails(getDocs(collection(anonymous(), 'learnerProfiles')));
    await assertFails(getDocs(collection(authed('some-signed-in-uid'), 'learnerProfiles')));
});

test('learnerProfiles: authed teacher CAN read a profile', async () => {
    // The test is named "authed TEACHER" and never made them one. It
    // passed anyway, because the old rule asked only `request.auth != null`,
    // so any signed-in client satisfied it. Seeding the teacher record is what
    // the name always claimed, and it is now what the rule actually requires.
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1', levelHistory: [] });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: unauth client CANNOT write a profile', async () => {
    await assertFails(setDoc(
        doc(unauth(), 'learnerProfiles/jane_doe@school_gr'),
        { cefrLevel: 'C2' }
    ));
});

// =====================================================================
// Teacher/admin-managed collections that the student app never writes:
// diagnosticQuizzes (templates), learnerProfiles (teacher-set CEFR),
// schools (staff records). Write is gated to real teachers so an anonymous
// student can't poison templates, overwrite a learner's CEFR profile, or
// forge school records. Read behaviour is unchanged.
// =====================================================================

test('learnerProfiles: authed non-teacher (student) CANNOT overwrite a CEFR profile', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'learnerProfiles/a__example.com'),
        { cefrLevel: 'C2' }));
});

test('learnerProfiles: real teacher CAN write a CEFR profile', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'learnerProfiles/a__example.com'),
        { cefrLevel: 'B1', email: 'a@example.com' }));
});
