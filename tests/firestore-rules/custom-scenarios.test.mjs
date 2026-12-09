/**
 * Firestore rules: `customScenarios`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-custom-scenarios');

// =====================================================================
// customScenarios — teacher-authored scenario overrides the student app
// overlays at load. Read MUST stay open (anonymous/guest students read
// them); write MUST be restricted to authenticated teachers so a student
// cannot overwrite scenario content.
// =====================================================================

test('customScenarios: anonymous student CAN read overrides', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/tourism_02'),
            { id: 'tourism_02', locations: [] });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'customScenarios/tourism_02')));
});

test('customScenarios: authed NON-teacher CANNOT write', async () => {
    // 'student-uid' is authenticated but has no /teachers doc.
    await assertFails(setDoc(doc(authed('student-uid'), 'customScenarios/tourism_02'),
        { id: 'tourism_02', locations: [] }));
});

test('customScenarios: teacher CAN write a copy stamped with their OWN ownerUid', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02'),
        { id: 'tourism_02', ownerUid: 'teacher-uid', locations: [] }));
});

test('customScenarios: teacher CANNOT write a doc stamped with ANOTHER uid (no global override)', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    // ownerUid spoof — would let one teacher's edit land in another's overlay.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenarios/other__tourism_02'),
        { id: 'tourism_02', ownerUid: 'other-teacher', locations: [] }));
});

test('customScenarios: teacher CANNOT write a doc with NO ownerUid (legacy global clobber)', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenarios/tourism_02'),
        { id: 'tourism_02', locations: [] }));
});

test('customScenarios: teacher CANNOT overwrite ANOTHER teacher\'s copy', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-a__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-a', locations: [] });
    });
    // teacher-b tries to take over teacher-a's copy.
    await assertFails(setDoc(doc(authed('teacher-b'), 'customScenarios/teacher-a__tourism_02'),
        { id: 'tourism_02', ownerUid: 'teacher-b', locations: [{ hacked: true }] }));
});

test('customScenarios: teacher CAN update + delete their OWN copy', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-uid__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-uid', locations: [] });
    });
    await assertSucceeds(updateDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02'),
        { locations: [{ edited: true }] }));
    await assertSucceeds(deleteDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02')));
});

test('customScenarios: teacher CANNOT delete another teacher\'s copy', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-a__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-a', locations: [] });
    });
    await assertFails(deleteDoc(doc(authed('teacher-b'), 'customScenarios/teacher-a__tourism_02')));
});
