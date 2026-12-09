/**
 * Firestore rules: `teacherConditions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-teacher-conditions');

// ─────────────────────────────────────────────────────────────────────────
// /teacherConditions: the class→research-arm pins, per teacher.
//
// The pins decide which cell of the 2x2 a class is in. They used to live only
// in the pinning device's localStorage plus a GLOBAL
// settings/conditionAssignments doc that nothing read back — so on a second
// device the map was empty, the Teams picker unlocked, and teams could be
// minted into the wrong arm. Now a per-teacher doc, so it round-trips.
//
// Read is teacher-only, unlike /teacherClasses: the student app never needs
// the map (a student's arm reaches them through their team document), and
// it is a map of one teacher's entire class list to study arms.
// ─────────────────────────────────────────────────────────────────────────

test('teacherConditions: a teacher reads and writes their own pins', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertSucceeds(setDoc(doc(a, 'teacherConditions/teacher-a'), {
        assignments: { 'B2 Mechanics': { condition: 'AR_ASYMMETRIC' } },
        ownerUid: 'teacher-a', updatedAt: '2026-08-16T00:00:00.000Z',
    }));
    await assertSucceeds(getDoc(doc(a, 'teacherConditions/teacher-a')));
});

test('teacherConditions: another teacher can neither read nor write them', async () => {
    // The whole point of moving off the global doc.
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherConditions/teacher-a'), {
            assignments: { 'B2': { condition: 'PAPER_SYMMETRIC' } }, ownerUid: 'teacher-a',
        });
    });
    const b = authed('teacher-b');
    await assertFails(getDoc(doc(b, 'teacherConditions/teacher-a')));
    await assertFails(setDoc(doc(b, 'teacherConditions/teacher-a'), { assignments: {} }));
});

test('teacherConditions: a student cannot read the arm map', async () => {
    // Unlike teacherClasses, the arm map is NOT world-readable: a student's own arm
    // reaches them through their team doc, and the map is the research design
    // for a teacher's whole class list.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherConditions/teacher-a'), {
            assignments: { 'B2': { condition: 'AR_SYMMETRIC' } }, ownerUid: 'teacher-a',
        });
    });
    await assertFails(getDoc(doc(authed('student-1'), 'teacherConditions/teacher-a')));
    await assertFails(getDoc(doc(unauth(), 'teacherConditions/teacher-a')));
});

test('teacherConditions: a non-teacher cannot claim a doc of their own', async () => {
    await assertFails(setDoc(doc(authed('student-1'), 'teacherConditions/student-1'), {
        assignments: {}, ownerUid: 'student-1',
    }));
});
