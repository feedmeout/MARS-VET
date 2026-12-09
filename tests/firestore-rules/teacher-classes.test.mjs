/**
 * Firestore rules: `teacherClasses`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    seedTeacher,
    TEACHER_A,
    TEACHER_B,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-teacher-classes');

// =====================================================================
// teacherClasses — per-teacher class lists (replaces the single-tenant
// global settings/classes doc). Owner-or-admin write; public read so the
// (possibly unauthenticated) student app can resolve its class week.
// =====================================================================

test('teacherClasses: a teacher CAN write their own class list', async () => {
    await seedTeacher(TEACHER_A, { activated: true });
    await assertSucceeds(setDoc(doc(authed(TEACHER_A), `teacherClasses/${TEACHER_A}`), {
        classes: [{ name: 'B2 Tourism', week: 3, specId: 'C01', ownerUid: TEACHER_A }],
        ownerUid: TEACHER_A,
    }));
});

test('teacherClasses: teacher A CANNOT write teacher B\'s class list (the old clobber)', async () => {
    await seedTeacher(TEACHER_A, { activated: true });
    await seedTeacher(TEACHER_B, { activated: true });
    await assertFails(setDoc(doc(authed(TEACHER_A), `teacherClasses/${TEACHER_B}`), {
        classes: [],
    }));
});

test('teacherClasses: authed NON-teacher (student) CANNOT write even their own-named doc', async () => {
    await assertFails(setDoc(doc(authed('anon-student-uid'), 'teacherClasses/anon-student-uid'), {
        classes: [{ name: 'Fake', week: 99 }],
    }));
});

test('teacherClasses: admin CAN repair any teacher\'s list', async () => {
    await seedTeacher('admin-uid', { isAdmin: true });
    await seedTeacher(TEACHER_B, { activated: true });
    await assertSucceeds(setDoc(doc(authed('admin-uid'), `teacherClasses/${TEACHER_B}`), {
        classes: [],
    }));
});

test('teacherClasses: public read — unauthenticated student app can resolve class weeks', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teacherClasses/${TEACHER_A}`), {
            classes: [{ name: 'B2 Tourism', week: 3, specId: 'C01' }],
        });
    });
    await assertSucceeds(getDoc(doc(unauth(), `teacherClasses/${TEACHER_A}`)));
    await assertSucceeds(getDocs(collection(unauth(), 'teacherClasses')));
});
