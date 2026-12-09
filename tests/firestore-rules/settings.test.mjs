/**
 * Firestore rules: `settings`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-settings');

// =====================================================================
// settings / aggregates / session_flags — teacher-console-only writes.
// All three are written only from hub.html (the student app never writes them);
// `settings` is world-readable app config, so an anonymous student write
// would poison config / research-condition assignment for the whole cohort.
// EXCEPTION: settings/conditionAssignments (the research-arm pin, which
// also carries the assigning teacher's email) is teacher-only readable —
// students learn their arm exclusively via their team doc.
// =====================================================================

test('settings: world-readable (general config), but authed non-teacher (student) CANNOT write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'settings/classes'), { classes: [] });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'settings/classes')));
    await assertFails(setDoc(doc(authed('student-uid'), 'settings/conditionAssignments'),
        { assignments: { teamA: 'evil' } }));
});

test('settings/conditionAssignments: the research-arm pin is teacher-only readable', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'settings/conditionAssignments'),
            { assignments: { 'Class A': { condition: 'PAPER_ASYMMETRIC' } }, updatedBy: 'teacher@school.gr' });
    });
    await assertFails(getDoc(doc(unauth(), 'settings/conditionAssignments')));
    await assertFails(getDoc(doc(authed('student-uid'), 'settings/conditionAssignments')));
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'settings/conditionAssignments')));
});

test('settings: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'settings/conditionAssignments'),
        { assignments: {}, updatedBy: 'teacher-1' }));
});
