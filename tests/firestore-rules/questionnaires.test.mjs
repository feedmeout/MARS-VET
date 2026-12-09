/**
 * Firestore rules: `questionnaires`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, collection, addDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-questionnaires');

// =====================================================================
// questionnaires — the T1/T2/T3 psychometric waves written by
// research-questionnaire.html (both study arms, signed in, anonymous
// included: js/kiosk-auth.js).
// Key-locked to the dataset variable codes + wave whitelist + size caps.
// =====================================================================

// Mirrors the literal research-questionnaire.html builds for a T2 wave.
function validQuestionnaire(overrides = {}) {
    const doc = {
        id: `q_T2_S014_${Date.now()}`,
        timepoint: 'T2',
        studentId: 'S014',
        classId: 'B2',
        timestamp: '2026-07-12T09:00:00.000Z',
        manip_asymmetry: 4, manip_sharing: 5, manip_role_clarity: 3,
        icl_1: 4, icl_2: 3, ecl_1: 2, ecl_2: 2, ecl_3: 1, gcl_1: 6, gcl_2: 5,
    };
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
    const t1 = validQuestionnaire({ timepoint: 'T1', age: 16, gender: 'female', l1: 'greek',
        years_english: 8, prior_ar_experience: 0, prior_vr_experience: 1 });
    delete t1.icl_1; delete t1.icl_2; delete t1.ecl_1; delete t1.ecl_2; delete t1.ecl_3;
    delete t1.gcl_1; delete t1.gcl_2;
    delete t1.manip_asymmetry; delete t1.manip_sharing; delete t1.manip_role_clarity;
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), t1));
});

test('questionnaires: unknown wave value is rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ timepoint: 'T9' })));
});

test('questionnaires: an account-tagged response (classId + condition) is accepted', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ classId: 'C01', condition: 'PAPER_ASYMMETRIC' })));
});

test('questionnaires: extra/unexpected fields are rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ evilField: 'pwn' })));
});

// ── The client's own idempotent retry must be allowed ──────────────
//
// research-questionnaire.html writes with a DETERMINISTIC doc id and .set(),
// deliberately, so a timed-out write that actually landed is re-set rather
// than filed twice. Create-only rules denied that retry forever, and the
// caller treats only 'timeout' as a network failure — so permission-denied
// left the wave unlocked, the app kept offering a form the student had already
// completed, and re-answering minted a NEW id (it carries Date.now()) that
// landed as a genuine create. Two contradictory rows for one participant at
// one timepoint, with no dedupe anywhere in the export.

test('questionnaires: the same student may re-set their OWN wave (idempotent retry)', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertSucceeds(setDoc(ref, q));          // the retry the client makes
});

test('questionnaires: a retry may correct its own answers', async () => {
    // The retry re-sends the whole document, so a legitimate edit of the same
    // wave by the same student is the same operation.
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertSucceeds(setDoc(ref, validQuestionnaire({ id: q.id, sflcas_1: 5 })));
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

test('questionnaires: an update is validated as strictly as a create', async () => {
    // The shared validator is the point — an update must not be a back door
    // around the key allowlist or the wave whitelist.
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
    // As with paper_micro_surveys, the second assertion used to be
    // assertSucceeds for an arbitrary signed-in uid — which is every student.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026): any
    // activated teacher used to read an unstamped response; now only the
    // stamped teacher (or an admin) does, and an unstamped one is admin-only.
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
