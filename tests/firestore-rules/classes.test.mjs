/**
 * Firestore rules: `classes` (legacy).
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-classes');

test('classes (legacy): teacher-only writable, readable by any authed client', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('student-uid'), 'classes/class-1'),
        { name: 'Poisoned Class' }));
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classes/class-1'),
        { name: 'Real Class' }));
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'classes/class-1')));
});
