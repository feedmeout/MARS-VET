/**
 * questionnaires and paper_micro_surveys are isolated per teacher.
 *
 * Owner decision (30 October 2026): new questionnaire answers and paper
 * micro-survey answers carry the teacher's uid (`teacherUid`); a teacher
 * reads only her own; older answers without a teacher uid are readable by
 * admins only. Before, both collections were readable by ANY activated
 * teacher (`allow read: if isTeacher()`).
 *
 * The rule (firestore.rules ownsResponseOrAdmin): the owning, activated
 * teacher, or an admin. `teacherUid` is optional on create and, when present,
 * a non-empty string of at most 128 characters (ownerUidOk). A questionnaire
 * retry may not move the row to another teacher, nor claim an older,
 * owner-less row.
 *
 * Every write here is a create an anonymous student or a kiosk makes. Since
 * kiosk sign-in step two the kiosk is signed in too (anonymously:
 * js/kiosk-auth.js), and a write with no sign-in is refused. Every read is a
 * get or a list a teacher, an admin or a student makes. The expression budget
 * is measured the way
 * class-settings-fields.test.mjs measures it: pad calls appended to the write
 * condition, bisected on the emulator.
 *
 * Measured on the emulator for the costliest valid questionnaire create
 * (every key, every string at its cap), in pad calls appended to the create
 * condition, as max accepted / first refused:
 *
 *                                         ten-comparison   two-comparison
 *     before the stamp (cdbe5ca)               14 / 15          68 / 69
 *     after, an answer without the stamp       14 / 15          67 / 68
 *     after, an answer with the stamp          14 / 15          65 / 66
 *
 * The stamp costs about three two-comparison calls per write and leaves the
 * ten-comparison headroom where it was. The budget test holds twelve
 * ten-comparison calls, so a costlier validator fails here before production
 * refuses a wave. (One-comparison calls hit the compiler's own limit, at 100
 * calls, before the runtime budget, so they measure nothing.)
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, query, where, limit } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');

const OWNER = 'survey-owner';
const OTHER = 'survey-other';
const ADMIN = 'survey-admin';
const IDLE = 'survey-deactivated';

let env;

before(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-survey-teacher-scope',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
});

after(async () => { if (env) await env.cleanup(); });

beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `teachers/${OWNER}`), { activated: true });
        await setDoc(doc(db, `teachers/${OTHER}`), { activated: true });
        await setDoc(doc(db, `teachers/${ADMIN}`), { activated: true, isAdmin: true });
        await setDoc(doc(db, `teachers/${IDLE}`), { activated: false });
    });
});

// The kiosk pages sign in anonymously before they write (js/kiosk-auth.js).
const kiosk = () =>
    env.authenticatedContext('anon-kiosk', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const unauthenticated = () => env.unauthenticatedContext().firestore();
const student = (uid = 'anon-student') =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const as = (uid) => env.authenticatedContext(uid).firestore();

async function seed(path, data) {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), path), data); });
}

/** The literal research-questionnaire.html builds for a T2 wave. */
function wave(extra = {}) {
    const d = {
        id: 'q_T2_S014_1761800000000', timepoint: 'T2', studentId: 'S014', classId: 'C01',
        condition: 'AR_ASYMMETRIC', timestamp: '2026-10-30T09:00:00.000Z',
        manip_asymmetry: 4, manip_sharing: 5, manip_role_clarity: 3,
        icl_1: 4, icl_2: 3, ecl_1: 2, ecl_2: 2, ecl_3: 1, gcl_1: 6, gcl_2: 5,
    };
    for (let i = 1; i <= 8; i++) d[`sflcas_${i}`] = 3;
    for (let i = 1; i <= 5; i++) { d[`wtc_meaning_${i}`] = 4; d[`wtc_form_${i}`] = 4; }
    return { ...d, ...extra };
}

/** The literal components/paper-micro-survey.js sends. */
function micro(extra = {}) {
    return {
        id: 'micro_1761800000000_abc123', stationId: 'paper_C01_W2_S1', studentId: 'P_0a1b2c3d',
        timestamp: '2026-10-30T09:00:00.000Z', selfSharedInfo: true, speakingAmount: 3,
        teamDiscussed: false, ...extra,
    };
}

const BAD_OWNERS = [['empty', ''], ['number', 42], ['list', [OWNER]], ['map', { uid: OWNER }],
    ['oversized', 'u'.repeat(129)], ['null', null]];

// ─── Create ────────────────────────────────────────────────────────────────

test('questionnaire: a student creates a wave with the teacher uid', async () => {
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/q1'), wave({ teacherUid: OWNER })));
});

test('questionnaire: a student creates a wave without one (no class known)', async () => {
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/q1'), wave()));
    await assertSucceeds(setDoc(doc(kiosk(), 'questionnaires/q2'), wave({ id: 'q2' })));
});

test('questionnaire: the stamp must be a non-empty string of uid length', async () => {
    for (const [what, v] of BAD_OWNERS) {
        await assertFails(setDoc(doc(student(), `questionnaires/bad-${what}`), wave({ teacherUid: v })));
    }
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/max'), wave({ teacherUid: 'u'.repeat(128) })));
});

test('micro-survey: a kiosk creates an answer with the teacher uid, and without one', async () => {
    await assertSucceeds(setDoc(doc(kiosk(), 'paper_micro_surveys/m1'), micro({ teacherUid: OWNER })));
    await assertSucceeds(setDoc(doc(kiosk(), 'paper_micro_surveys/m2'), micro({ id: 'm2' })));
});

test('micro-survey: the stamp must be a non-empty string of uid length', async () => {
    for (const [what, v] of BAD_OWNERS) {
        await assertFails(setDoc(doc(kiosk(), `paper_micro_surveys/bad-${what}`), micro({ teacherUid: v })));
    }
});

test('a write with no sign-in is refused, stamped or not', async () => {
    // Kiosk sign-in step two: both pages sign in before they write, so the
    // rules no longer take an unauthenticated create (or questionnaire retry).
    await assertFails(setDoc(doc(unauthenticated(), 'questionnaires/u1'), wave({ teacherUid: OWNER })));
    await assertFails(setDoc(doc(unauthenticated(), 'questionnaires/u2'), wave({ id: 'u2' })));
    await assertFails(setDoc(doc(unauthenticated(), 'paper_micro_surveys/u3'), micro({ teacherUid: OWNER })));
    await assertFails(setDoc(doc(unauthenticated(), 'paper_micro_surveys/u4'), micro({ id: 'u4' })));
    await assertSucceeds(setDoc(doc(kiosk(), 'questionnaires/u1'), wave({ teacherUid: OWNER })));
    await assertFails(setDoc(doc(unauthenticated(), 'questionnaires/u1'), wave({ teacherUid: OWNER })));
});

test('the key locks still refuse anything else', async () => {
    await assertFails(setDoc(doc(student(), 'questionnaires/x'), wave({ teacherUid: OWNER, ownerUid: OWNER })));
    await assertFails(setDoc(doc(kiosk(), 'paper_micro_surveys/x'), micro({ teacherUid: OWNER, teacherId: OWNER })));
});

// ─── Read ──────────────────────────────────────────────────────────────────

for (const coll of ['questionnaires', 'paper_micro_surveys']) {
    const data = coll === 'questionnaires' ? wave : micro;

    test(`${coll}: the owning teacher reads her answer, by get and by a scoped list`, async () => {
        await seed(`${coll}/mine`, data({ teacherUid: OWNER }));
        await seed(`${coll}/theirs`, data({ teacherUid: OTHER }));
        await assertSucceeds(getDoc(doc(as(OWNER), `${coll}/mine`)));
        const snap = await assertSucceeds(getDocs(query(collection(as(OWNER), coll), where('teacherUid', '==', OWNER))));
        assert.deepEqual(snap.docs.map((d) => d.id), ['mine']);
    });

    test(`${coll}: another teacher is denied, by get and by an unscoped or foreign list`, async () => {
        await seed(`${coll}/mine`, data({ teacherUid: OWNER }));
        await assertFails(getDoc(doc(as(OTHER), `${coll}/mine`)));
        await assertFails(getDocs(query(collection(as(OTHER), coll), limit(50))));
        await assertFails(getDocs(query(collection(as(OTHER), coll), where('teacherUid', '==', OWNER))));
        // Her own scoped list succeeds and holds none of the owner's answers.
        const own = await assertSucceeds(getDocs(query(collection(as(OTHER), coll), where('teacherUid', '==', OTHER))));
        assert.equal(own.size, 0);
    });

    test(`${coll}: an admin reads every answer, unscoped, the older unstamped ones included`, async () => {
        await seed(`${coll}/mine`, data({ teacherUid: OWNER }));
        await seed(`${coll}/legacy`, data());
        await assertSucceeds(getDoc(doc(as(ADMIN), `${coll}/mine`)));
        await assertSucceeds(getDoc(doc(as(ADMIN), `${coll}/legacy`)));
        const all = await assertSucceeds(getDocs(collection(as(ADMIN), coll)));
        assert.deepEqual(all.docs.map((d) => d.id).sort(), ['legacy', 'mine']);
    });

    test(`${coll}: an older answer without a teacher uid is admin-only`, async () => {
        await seed(`${coll}/legacy`, data());
        await assertFails(getDoc(doc(as(OWNER), `${coll}/legacy`)));
        await assertFails(getDoc(doc(as(OTHER), `${coll}/legacy`)));
        await assertSucceeds(getDoc(doc(as(ADMIN), `${coll}/legacy`)));
    });

    test(`${coll}: a student, a kiosk and a deactivated teacher read nothing, their own stamp included`, async () => {
        // The stamp is written by a student's device, so a student who wrote
        // their own uid into it must not read the answer back.
        await seed(`${coll}/self`, data({ teacherUid: 'anon-student' }));
        await seed(`${coll}/idle`, data({ teacherUid: IDLE }));
        await assertFails(getDoc(doc(student(), `${coll}/self`)));
        await assertFails(getDocs(query(collection(student(), coll), where('teacherUid', '==', 'anon-student'))));
        await assertFails(getDoc(doc(kiosk(), `${coll}/self`)));
        await assertFails(getDoc(doc(as(IDLE), `${coll}/idle`)));
    });
}

// ─── The questionnaire retry ───────────────────────────────────────────────

test('questionnaire: the retry with the same stamp is accepted', async () => {
    const q = wave({ teacherUid: OWNER });
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/r'), q));
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/r'), q));
});

test('questionnaire: an update may not move the answer to another teacher, drop the stamp, or claim an older row', async () => {
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/r'), wave({ teacherUid: OWNER })));
    await assertFails(setDoc(doc(student(), 'questionnaires/r'), wave({ teacherUid: OTHER })));
    await assertFails(setDoc(doc(student(), 'questionnaires/r'), wave()));
    await seed('questionnaires/legacy', wave());
    await assertFails(setDoc(doc(student(), 'questionnaires/legacy'), wave({ teacherUid: OTHER })));
    await assertSucceeds(setDoc(doc(student(), 'questionnaires/legacy'), wave()));
});

// ─── The expression budget ─────────────────────────────────────────────────

/**
 * Every key isValidQuestionnaire allows, every free string at its cap, and the
 * fixed-option fields at their longest allowed value (they are enumerated now:
 * questionnaireValuesOk).
 */
function costliestWave() {
    return wave({
        id: 'i'.repeat(255), studentId: 's'.repeat(255), paperStudentId: 'p'.repeat(255),
        classId: 'c'.repeat(127), condition: 'PAPER_ASYMMETRIC', timestamp: 't'.repeat(63),
        age: 16, gender: 'no_answer', l1: 'greek', years_english: 8,
        prior_ar_experience: 0, prior_vr_experience: 1, teacherUid: 'u'.repeat(128),
    });
}

/** The rules with `n` ten-comparison pad calls appended to the questionnaire create. */
function padded(n) {
    const pad = '    function zzBudgetPad() { return ' +
        Array.from({ length: 10 }, () => '1 == 1').join(' && ') + '; }\n';
    const cond = '      allow create: if request.auth != null && isValidQuestionnaire();';
    assert.ok(RULES.includes(cond), 'the questionnaire create condition moved; re-point the test');
    return RULES
        .replace('    function isValidQuestionnaire() {', pad + '    function isValidQuestionnaire() {')
        .replace(cond, cond.slice(0, -1) + ' && ' + Array.from({ length: n }, () => 'zzBudgetPad()').join(' && ') + ';');
}

test('the costliest questionnaire create, stamp included, is accepted', async () => {
    await assertSucceeds(setDoc(doc(kiosk(), 'questionnaires/cost'), costliestWave()));
});

// 8, measured with two to spare: the answer-value checks (questionnaireValuesOk:
// scales, demographics and enumerated options) spend part of the budget the
// key list left, and the most a costliest wave fits is now 10 (it was 12+ when
// any value of any size passed).
test('the costliest questionnaire create leaves headroom: it passes with 8 ten-comparison calls appended', async () => {
    const probe = await initializeTestEnvironment({
        projectId: 'demo-survey-teacher-scope-budget',
        firestore: { rules: padded(8), host: '127.0.0.1', port: 8080 },
    });
    try {
        const signedIn = probe.authenticatedContext('anon-kiosk', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
        await assertSucceeds(setDoc(doc(signedIn, 'questionnaires/cost'), costliestWave()));
    } finally {
        await probe.cleanup();
    }
});
