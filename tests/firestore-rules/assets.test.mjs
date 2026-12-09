/**
 * Firestore rules: `assets`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-assets');

// =====================================================================
// assets — owner-stamped index for teacher Storage uploads. Read open
// (URLs are public), write/own restricted to the owning teacher.
// =====================================================================

test('assets: anonymous student CAN read an asset record', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'assets/uuid-1'),
            { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'assets/uuid-1')));
});

test('assets: teacher CAN create a record stamped with their OWN uid', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-a'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' }));
});

test('assets: teacher CANNOT create a record stamped with ANOTHER uid', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-a'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'someone-else', url: 'https://x/y.png' }));
});

test('assets: authed non-teacher (student) CANNOT create a record', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'student-uid', url: 'https://x/y.png' }));
});

test('assets: teacher CANNOT delete another teacher\'s record', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'assets/uuid-1'),
            { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' });
    });
    await assertFails(deleteDoc(doc(authed('teacher-b'), 'assets/uuid-1')));
});
