/**
 * Firestore rules: `paper_micro_surveys`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, collection, addDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-paper-micro-surveys');

// =====================================================================
// paper_micro_surveys — in-session quick feedback, written by a signed-in
// caller (the kiosk signs in anonymously first: js/kiosk-auth.js).
// Validates the FIXED 7-field shape the survey component writes
// (components/paper-micro-survey.js) — key-locked + string size caps.
// =====================================================================

// Mirrors the exact literal built in paper-micro-survey.js
function validMicroSurvey(overrides = {}) {
    return {
        id: `micro_${Date.now()}_abc123`,
        stationId: 'station-3',
        studentId: 'P-98765',
        timestamp: '2026-06-02T20:00:00.000Z',
        selfSharedInfo: true,
        speakingAmount: 2,
        teamDiscussed: false,
        ...overrides,
    };
}

test('paper_micro_surveys: an anonymous kiosk session CAN create a valid survey response', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'paper_micro_surveys'), validMicroSurvey()));
});

test('paper_micro_surveys: the kiosk can confirm an unchanged answer after a lost acknowledgement', async () => {
    const kiosk = anonymous();
    for (const owner of [{}, { teacherUid: 'teacher-survey' }]) {
        const answer = validMicroSurvey({ id: owner.teacherUid ? 'micro_stamped' : 'micro_early', ...owner });
        const ref = doc(kiosk, 'paper_micro_surveys', answer.id);
        await assertSucceeds(setDoc(ref, answer));
        await assertSucceeds(setDoc(ref, answer));
        await assertFails(setDoc(ref, { ...answer, speakingAmount: 3 }));
    }
});

test('paper_micro_surveys: an unauthenticated create is refused', async () => {
    // Kiosk sign-in step two. paper-survey.html signs in before it writes
    // (js/kiosk-auth.js), so a write with no sign-in comes from outside the app.
    await assertFails(addDoc(collection(unauth(), 'paper_micro_surveys'), validMicroSurvey()));
    await assertFails(setDoc(doc(unauth(), 'paper_micro_surveys/micro_unauth'),
        validMicroSurvey({ id: 'micro_unauth', teacherUid: 'teacher-survey' })));
});

test('paper_micro_surveys: a subset of the fixed fields is still accepted (optional fields may be omitted)', async () => {
    // hasOnly permits a subset — e.g. stationId/studentId omitted when undefined.
    await assertSucceeds(addDoc(collection(anonymous(), 'paper_micro_surveys'), {
        id: 'micro_1_x',
        timestamp: '2026-06-02T20:00:00.000Z',
        selfSharedInfo: false,
        speakingAmount: 1,
        teamDiscussed: true,
    }));
});

test('paper_micro_surveys: a class that is not asked question 1 leaves it out, and cannot send it empty', async () => {
    const { selfSharedInfo, ...two } = validMicroSurvey({ teacherUid: 'teacher-survey' });
    await assertSucceeds(addDoc(collection(anonymous(), 'paper_micro_surveys'), two));
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'), { ...two, selfSharedInfo: null }));
});

test('paper_micro_surveys: each answer is the type and range the form produces', async () => {
    // Two yes/no answers and a 1–5 rating (radio buttons 1..5, required).
    // Any value of any size passed before.
    for (const bad of [{ speakingAmount: 0 }, { speakingAmount: 6 }, { speakingAmount: '3' },
        { speakingAmount: 2.5 }, { selfSharedInfo: 'yes' }, { teamDiscussed: 'x'.repeat(5000) }]) {
        await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'), validMicroSurvey(bad)), JSON.stringify(bad).slice(0, 60));
    }
});

test('paper_micro_surveys: extra/unexpected fields are rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ evilField: 'pwn' })));
});

test('paper_micro_surveys: oversized studentId rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ studentId: 'A'.repeat(300) })));
});

test('paper_micro_surveys: oversized timestamp rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ timestamp: 'A'.repeat(100) })));
});

test('paper_micro_surveys: only the owning teacher may read survey responses', async () => {
    // An arbitrary signed-in uid with no teacher doc must be refused: every
    // student signs in anonymously, so allowing it would make the whole
    // cohort's responses readable by any of them.
    //
    // Per-teacher isolation (the owner's decision): the response carries its
    // teacher's uid and only that teacher (or an admin) reads it; an unstamped
    // one is admin-only, not readable by any activated teacher. The full
    // matrix is in survey-teacher-scope.test.mjs.
    let id, legacy;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'paper_micro_surveys'),
            validMicroSurvey({ teacherUid: 'teacher-survey' }));
        id = ref.id;
        legacy = (await addDoc(collection(ctx.firestore(), 'paper_micro_surveys'),
            validMicroSurvey())).id;
    });
    await assertFails(getDoc(doc(unauth(), `paper_micro_surveys/${id}`)));
    await assertFails(getDoc(doc(authed('researcher'), `paper_micro_surveys/${id}`)));
    await seedTeacher('teacher-survey');
    await assertSucceeds(getDoc(doc(authed('teacher-survey'), `paper_micro_surveys/${id}`)));
    await assertFails(getDoc(doc(authed('teacher-survey'), `paper_micro_surveys/${legacy}`)));
});
