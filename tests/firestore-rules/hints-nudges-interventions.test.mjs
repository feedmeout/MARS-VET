/**
 * Firestore rules: `hints`, `nudges` and `interventions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, addDoc, query, where } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-hints-nudges-interventions');

// =====================================================================
// hints / nudges / messages / interventions — teacher → student push
// channels written ONLY by the orchestration dashboard, which now runs under
// the teacher's REAL session (dashboard.js no longer signs in anonymously).
// Writes are gated to real teachers (a /teachers doc); an authed-but-anonymous
// student must NOT be able to forge a hint/nudge/message/intervention.
// Reads stay public/auth so the anonymous student app keeps consuming them.
// =====================================================================

test('hints: unauth client CANNOT write', async () => {
    await assertFails(setDoc(
        doc(unauth(), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
});

test('hints: authed NON-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(
        doc(authed('student-uid'), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
});

test('hints: real teacher CAN write, a signed-in student of a legacy channel CAN read, nobody signed out', async () => {
    // `team-1` has no team doc: a legacy channel, so any signed-in session
    // of it reads (channelMember). `read: if true` let anyone read them.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(
        doc(authed('teacher-1'), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
    await assertSucceeds(getDoc(doc(anonymous('stu-1'), 'hints/team-1__123')));
    await assertFails(getDoc(doc(unauth(), 'hints/team-1__123')));
});

test('hints, nudges and interventions: a T### team\'s own teacher and roster only', async () => {
    // Any activated teacher pushed messages to any team; any client read
    // every team's hints.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T007'),
            { createdBy: 'teacher-1', roster: ['ana@school.gr'] });
        await setDoc(doc(ctx.firestore(), 'teams/T008'),
            { createdBy: 'teacher', roster: [] });
    });
    const t1 = authed('teacher-1');
    const t2 = authed('teacher-2');
    await assertSucceeds(setDoc(doc(t1, 'hints/T007__1'), { teamId: 'T007', text: 'look again' }));
    await assertFails(setDoc(doc(t2, 'hints/T007__2'), { teamId: 'T007', text: 'not your team' }));
    await assertFails(addDoc(collection(t2, 'nudges'), { teamId: 'T007', text: 'x' }));
    await assertFails(addDoc(collection(t2, 'interventions'), { teamId: 'T007', kind: 'scaffolding-reset' }));
    await assertSucceeds(addDoc(collection(t1, 'interventions'), { teamId: 'T007', kind: 'scaffolding-reset' }));
    // A legacy-owned ('teacher') team is still any teacher's, as /teams keeps it.
    await assertSucceeds(addDoc(collection(t2, 'nudges'), { teamId: 'T008', text: 'x' }));
    const rostered = testEnv.authenticatedContext('ana', { email: 'ana@school.gr', email_verified: true }).firestore();
    const stranger = testEnv.authenticatedContext('bob', { email: 'bob@school.gr', email_verified: true }).firestore();
    await assertSucceeds(getDocs(query(collection(rostered, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(query(collection(stranger, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(query(collection(t2, 'hints'), where('teamId', '==', 'T007'))));
    await assertSucceeds(getDocs(query(collection(t1, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(collection(anonymous('stu-1'), 'hints')), 'no harvesting');
});

test('nudges: unauth + authed-non-teacher CANNOT create, real teacher CAN', async () => {
    await assertFails(addDoc(collection(unauth(), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
    await assertFails(addDoc(collection(authed('student-uid'), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(addDoc(collection(authed('teacher-1'), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
});

// interventions: public read so the (possibly unauthenticated) student app
// consumes them; real-teacher create only.

test('interventions: anonymous student client CAN read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'interventions/i1'),
            { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'interventions/i1')));
});

test('interventions: unauth + authed-non-teacher CANNOT create, real teacher CAN', async () => {
    await assertFails(addDoc(collection(unauth(), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
    await assertFails(addDoc(collection(authed('student-uid'), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(addDoc(collection(authed('teacher-1'), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
});
