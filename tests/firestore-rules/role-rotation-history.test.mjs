/**
 * Firestore rules: `roleRotationHistory`.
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
    updateDoc,
    deleteDoc,
    collection,
    query,
    where,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    seedTeacher,
    teammate,
    outsider,
    seedTeam,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-role-rotation-history');

// =====================================================================
// roleRotationHistory — weekly role claims. One doc per team+week
// ({teamId}_w{week}) holding a `roles` map (role → studentId), written by
// the student app's claim transaction (app.js _claimRole). Students may
// create claim docs and add/release entries; an EXISTING role's holder must
// never be rewritable by a student — that is the server-side guard behind
// the client-side claim race (two students picking the same role
// simultaneously). Teachers may reassign or delete for corrections.
// =====================================================================

// Seed a claim doc (rules-disabled) with the given roles map.
async function seedRoleClaims(docId, roles) {
    await seedTeam('T001');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `roleRotationHistory/${docId}`),
            { teamId: 'T001', week: 1, roles });
    });
}

test('roleRotationHistory: unauth CANNOT read or write claims', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(getDoc(doc(unauth(), 'roleRotationHistory/T001_w1')));
    await assertFails(setDoc(doc(unauth(), 'roleRotationHistory/T001_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S001' } }));
});

test('roleRotationHistory: a rostered student CAN read and create a week claim doc', async () => {
    await seedTeam('T001');
    // The claim transaction reads the doc before it exists.
    await assertSucceeds(getDoc(doc(teammate('stu-1'), 'roleRotationHistory/T001_w1')));
    await assertSucceeds(setDoc(doc(teammate('stu-1'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S001' } }));
    await assertSucceeds(getDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1')));
    await assertSucceeds(getDocs(query(collection(teammate('stu-2'), 'roleRotationHistory'),
        where('teamId', '==', 'T001'))));
});

test('roleRotationHistory: an anonymous session or a non-member can neither read nor claim', async () => {
    // read and create must not be `request.auth != null`: any anonymous
    // session could then list every team's role → S### map.
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(getDoc(doc(anonymous('anon-x'), 'roleRotationHistory/T001_w1')));
    await assertFails(getDocs(collection(anonymous('anon-x'), 'roleRotationHistory')));
    await assertFails(getDoc(doc(outsider(), 'roleRotationHistory/T001_w1')));
    await assertFails(setDoc(doc(outsider(), 'roleRotationHistory/T001_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S009' } }));
    // Nor plant a claim doc under another team's id.
    await assertFails(setDoc(doc(teammate(), 'roleRotationHistory/T002_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S001' } }));
});

test('roleRotationHistory: student CAN add a claim for a FREE role to an existing doc', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertSucceeds(updateDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S001', recorder: 'S002' } }));
});

test('roleRotationHistory: student CANNOT overwrite a role a teammate already holds', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    // Reassigning the claimed role to a different holder must be rejected…
    await assertFails(updateDoc(doc(authed('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S002' } }));
    // …including via a full-document overwrite (setDoc on an existing doc).
    await assertFails(setDoc(doc(authed('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S002' } }));
});

test('roleRotationHistory: student CAN release their own role and claim another (the client claim transaction shape)', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S002', recorder: 'S001' });
    // S002 switches navigator → narrator: their old entry is REMOVED and a
    // new one ADDED; no existing key changes value, so the write passes.
    await assertSucceeds(updateDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { recorder: 'S001', narrator: 'S002' } }));
});

test('roleRotationHistory: student CANNOT delete a claim doc, teacher CAN', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(deleteDoc(doc(authed('stu-1'), 'roleRotationHistory/T001_w1')));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'roleRotationHistory/T001_w1')));
});

test('roleRotationHistory: real teacher CAN reassign an existing claim (correction path)', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'roleRotationHistory/T001_w1'),
        { roles: { navigator: 'S003' } }));
});
