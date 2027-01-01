/**
 * Firestore rules: `questionnaires`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, collection, addDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-questionnaires');

// =====================================================================
// questionnaires — the T1/T2/T3 psychometric waves written by
// research-questionnaire.html (both study arms, signed in, anonymous
// included: js/kiosk-auth.js).
// Key-locked to the dataset variable codes + wave whitelist + size caps.
// =====================================================================

// Mirrors the literal research-questionnaire.html builds for each wave.
function validQuestionnaire(overrides = {}) {
    const timepoint = overrides.timepoint || 'T2';
    const doc = {
        id: `q_${timepoint}_${overrides.teacherUid || 'none'}_S014`,
        timepoint,
        studentId: 'S014',
        classId: 'B2',
        timestamp: '2026-07-12T09:00:00.000Z',
    };
    if (timepoint === 'T1') Object.assign(doc, {
        age: 16, gender: 'female', l1: 'greek', years_english: 8, prior_ar_experience: 0, prior_vr_experience: 1,
    });
    if (timepoint === 'T2' || timepoint === 'T3') Object.assign(doc, {
        manip_asymmetry: 4, manip_sharing: 5, manip_role_clarity: 3,
    });
    if (timepoint === 'T2') Object.assign(doc, {
        icl_1: 4, icl_2: 3, ecl_1: 2, ecl_2: 2, ecl_3: 1, gcl_1: 6, gcl_2: 5,
    });
    for (let i = 1; i <= 8; i++) doc[`sflcas_${i}`] = 3;
    for (let i = 1; i <= 5; i++) { doc[`wtc_meaning_${i}`] = 4; doc[`wtc_form_${i}`] = 4; }
    return { ...doc, ...overrides };
}

test('questionnaires: an anonymous student CAN create a valid T2 wave', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), validQuestionnaire()));
});

test('questionnaires: an unauthenticated create, or retry, is refused', async () => {
    // Kiosk sign-in step two. research-questionnaire.html signs in before it
    // writes (js/kiosk-auth.js), so a write with no sign-in comes from outside
    // the app. The retry is an update, and it needs the sign-in too.
    const q = validQuestionnaire();
    await assertFails(setDoc(doc(unauth(), 'questionnaires', q.id), q));
    await assertSucceeds(setDoc(doc(anonymous(), 'questionnaires', q.id), q));
    await assertFails(setDoc(doc(unauth(), 'questionnaires', q.id), q));
});

test('questionnaires: T1 wave with demographics is accepted', async () => {
    const t1 = validQuestionnaire({ timepoint: 'T1' });
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), t1));
});

test('questionnaires: T3 with checks and no cognitive load or demographics is accepted', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), validQuestionnaire({ timepoint: 'T3' })));
});

for (const timepoint of ['T1', 'T2', 'T3']) {
    test(`questionnaires: ${timepoint} requires the complete wave even if only one field is missing`, async () => {
        const responses = collection(anonymous(), 'questionnaires');
        await assertFails(addDoc(responses, { timepoint }));
        const wave = validQuestionnaire({ timepoint });
        for (const key of Object.keys(wave)) {
            const partial = { ...wave };
            delete partial[key];
            await assertFails(addDoc(responses, partial));
        }
    });
}

test('questionnaires: unknown wave value is rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ timepoint: 'T9' })));
});

test('questionnaires: an account-tagged response (classId + condition) is accepted', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ classId: 'C01', condition: 'PAPER_ASYMMETRIC' })));
});

// A student's answers carry the condition of their class. One that the rules do
// not know would lose the whole questionnaire.
test('questionnaires: every condition that a class can have is accepted, an unknown one is not', async () => {
    const responses = collection(anonymous(), 'questionnaires');
    for (const condition of ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC',
        'AR_ASYMMETRIC_SCAFFOLDED', 'AR_ASYMMETRIC_UNSCAFFOLDED']) {
        await assertSucceeds(addDoc(responses, validQuestionnaire({ classId: 'C01', condition })));
    }
    for (const condition of ['AR_ASYMMETRIC_OTHER', 'AR_SCAFFOLDED', 'PAPER_ASYMMETRIC_SCAFFOLDED']) {
        await assertFails(addDoc(responses, validQuestionnaire({ classId: 'C01', condition })));
    }
});

test('questionnaires: extra/unexpected fields are rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ evilField: 'pwn' })));
});

// ── The client's own idempotent retry must be allowed ──────────────
//
// The same wave, teacher and student share an id across retries and sittings.

test('questionnaires: the same student may re-set their OWN wave (idempotent retry)', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertSucceeds(setDoc(ref, q));          // the retry the client makes
});

test('questionnaires: even the original caller cannot change an answer on retry', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, { ...q, sflcas_1: 5 }));
});

test('questionnaires: an unchanged id confirms an existing answer without reading it or creating one', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous('second'), 'questionnaires', q.id);
    await assert.rejects(updateDoc(ref, { id: q.id }), e => ['not-found', 'permission-denied'].includes(e.code));
    await assertSucceeds(setDoc(doc(anonymous('first'), 'questionnaires', q.id), q));
    await assertFails(setDoc(ref, { ...q, sflcas_1: 5 }));
    await assertSucceeds(updateDoc(ref, { id: q.id }));
    await assertFails(updateDoc(ref, { id: 'other' }));
});

test('questionnaires: another signed-in caller cannot change the timestamp, class, condition or answers', async () => {
    const q = validQuestionnaire({ condition: 'AR_SYMMETRIC' });
    await assertSucceeds(setDoc(doc(anonymous(), 'questionnaires', q.id), q));
    const ref = doc(anonymous('another'), 'questionnaires', q.id);
    for (const change of [{ timestamp: '2020-01-01T00:00:00.000Z' }, { classId: 'C02' },
        { condition: 'PAPER_SYMMETRIC' }, { icl_1: 1 }]) {
        await assertFails(setDoc(ref, { ...q, ...change }));
    }
});

test('questionnaires: an update may NOT move the row to another student', async () => {
    // Identity-pinned: allowing update must not become a way to overwrite
    // someone else's psychometrics.
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, studentId: 'S999' })));
});

test('questionnaires: an update may NOT move the row to another wave', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, timepoint: 'T3' })));
});

test('questionnaires: an update may NOT rewrite the document id field', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: 'q_T2_S014_999' })));
});

test('questionnaires: an update cannot add an unexpected key or an oversized studentId', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, evilField: 'pwn' })));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, studentId: 'A'.repeat(300) })));
});

test('questionnaires: oversized studentId rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ studentId: 'A'.repeat(300) })));
});

test('questionnaires: only the owning teacher may read questionnaire responses', async () => {
    // As with paper_micro_surveys, an arbitrary signed-in uid — which is
    // every student — must be refused.
    //
    // Per-teacher isolation (the owner's decision): only the stamped teacher
    // (or an admin) reads a response, and an unstamped one is admin-only, not
    // readable by any activated teacher.
    let id, legacy;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'questionnaires'),
            validQuestionnaire({ teacherUid: 'teacher-quest' }));
        id = ref.id;
        legacy = (await addDoc(collection(ctx.firestore(), 'questionnaires'),
            validQuestionnaire())).id;
    });
    await assertFails(getDoc(doc(unauth(), `questionnaires/${id}`)));
    await assertFails(getDoc(doc(authed('researcher'), `questionnaires/${id}`)));
    await seedTeacher('teacher-quest');
    await assertSucceeds(getDoc(doc(authed('teacher-quest'), `questionnaires/${id}`)));
    await assertFails(getDoc(doc(authed('teacher-quest'), `questionnaires/${legacy}`)));
});
