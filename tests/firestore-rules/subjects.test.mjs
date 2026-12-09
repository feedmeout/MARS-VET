/**
 * Firestore rules: `subjects`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed } from './helpers.mjs';

useRulesTestEnv('demo-rules-subjects');

// =====================================================================
// subjects — teacher-created specializations registry (low-code authoring
// model, Phase 1). Read MUST stay open: the student app builds its subject
// picker from the collection before sign-in. Write is teacher-only with a
// field-shape gate, and the two built-in ids are reserved (they are
// code-seeded in js/subjects-registry.js so a Firestore doc must never
// shadow them).
// =====================================================================

const VALID_SUBJECT = {
    name: { en: 'Automotive Service', el: 'Συντήρηση Αυτοκινήτων' },
    shortCode: 'AUTO',
    trackColor: '#0D5DC1',
    createdBy: 'teacher-uid',
    active: true,
};

test('subjects: anonymous student CAN read the registry', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'subjects/subj-automotive'), VALID_SUBJECT);
    });
    await assertSucceeds(getDoc(doc(unauth(), 'subjects/subj-automotive')));
});

test('subjects: authed NON-teacher CANNOT create a subject', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'subjects/subj-automotive'),
        VALID_SUBJECT));
});

test('subjects: authed teacher CAN create a well-formed subject', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), 'subjects/subj-automotive'),
        VALID_SUBJECT));
});

test('subjects: teacher CANNOT shadow a built-in subject id', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/hvac-refrigeration'),
        VALID_SUBJECT));
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/tourism'),
        VALID_SUBJECT));
});

test('subjects: malformed docs are rejected (shape gate)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    // Missing Greek name — the student picker is bilingual by contract.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-1'),
        { ...VALID_SUBJECT, name: { en: 'No Greek' } }));
    // shortCode too long for the scenario-card tag.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-2'),
        { ...VALID_SUBJECT, shortCode: 'TOOLONGCODE' }));
    // trackColor not a hex color.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-3'),
        { ...VALID_SUBJECT, trackColor: 'red' }));
});

test('subjects: teacher CAN delete a custom subject but NOT a built-in id', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
        await setDoc(doc(ctx.firestore(), 'subjects/subj-automotive'), VALID_SUBJECT);
    });
    await assertSucceeds(deleteDoc(doc(authed('teacher-uid'), 'subjects/subj-automotive')));
    await assertFails(deleteDoc(doc(authed('teacher-uid'), 'subjects/tourism')));
});
