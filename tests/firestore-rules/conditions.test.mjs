/**
 * Firestore rules: `conditions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    collection,
    addDoc,
    serverTimestamp,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    authedEmail,
    seedTeacher,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-conditions');

// ─────────────────────────────────────────────────────────────────────────
// /conditions is the trial's allocation schedule.
//
// `read` was `request.auth != null`, and read covers LIST. The app signs
// students in anonymously on the session-join path, so any student could pull
// the whole cohort's arm assignments — each doc carries the team's real NAME
// beside its condition. Reads are teacher-only now; `create` stays open
// because the writer is setCondition() on the student device.
// ─────────────────────────────────────────────────────────────────────────

test('conditions: a signed-in student cannot list the arm assignments', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'conditions/c1'), {
            condition: 'AR_ASYMMETRIC', teamName: 'Team Kappa (MARS-4821)',
            setBy: 'teacher', setAt: '2026-08-17T09:00:00.000Z',
        });
    });
    await assertFails(getDocs(collection(authed('student-uid'), 'conditions')));
    await assertFails(getDoc(doc(authed('student-uid'), 'conditions/c1')));
    await assertFails(getDocs(collection(unauth(), 'conditions')));
});

test('conditions: a teacher still reads them', async () => {
    await seedTeacher('teacher-cond');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'conditions/c1'), {
            condition: 'PAPER_SYMMETRIC', teamName: 'Team Mu (MARS-9001)',
        });
    });
    await assertSucceeds(getDocs(collection(authed('teacher-cond'), 'conditions')));
});

test('conditions: the student device can still record its own assignment', async () => {
    // Closing create would lose the record the research export reads. It
    // needs a signed-in session now: condition-system.js signs in through
    // FirebaseService.ensureAuth before writing (and records nothing for a
    // guest, who did not consent), and the app runs behind its sign-in gate.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'conditions'), {
        condition: 'AR_SYMMETRIC', teamName: 'Team Iota', setBy: 'teacher',
        setAt: '2026-08-17T09:00:00.000Z',
    }));
    await assertSucceeds(addDoc(collection(authedEmail('stu-2', 's2@test.com'), 'conditions'), {
        condition: 'PAPER_ASYMMETRIC', setAt: '2026-08-17T09:00:00.000Z', teamName: 'Team Kappa',
        setBy: 'class_assignment', sessionId: null, teamId: 'T001', specialization: 'tourism',
        timestamp: serverTimestamp(),
    }));
    // Signed out, a malformed condition, or an oversized name is refused.
    await assertFails(addDoc(collection(unauth(), 'conditions'), { condition: 'AR_SYMMETRIC' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'conditions'), { condition: '<b>x</b>' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'conditions'),
        { condition: 'AR_SYMMETRIC', teamName: 'x'.repeat(500) }));
});
