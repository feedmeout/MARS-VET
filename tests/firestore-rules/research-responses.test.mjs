/**
 * Firestore rules: the research response collections.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, addDoc, query, where } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-research-responses');

// =====================================================================
// The research response collections are teacher-read-only.
//
// All six used `allow read: if request.auth != null`. Every student signs in
// anonymously, so that was effectively public: one console query returned the
// whole cohort's age, gender, L1, years_english and S-FLCAS / WTC /
// cognitive-load scores, keyed by a pseudonym that joins across all of them.
//
// `create` stays open to every signed-in session on purpose — anonymous
// students and the kiosk pages (signed in anonymously) have to be able to
// submit. Only reading the cohort back is privileged.
// =====================================================================

const RESEARCH_COLLECTIONS = [
    'questionnaires', 'paper_micro_surveys', 'consents',
    'pretest_surveys', 'posttest_surveys', 'diagnosticResults',
];

// Seed one doc per collection with rules disabled, so the read tests below
// have a real target regardless of each collection's create-shape rules.
async function seedResearchDocs() {
    const ids = {};
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        for (const coll of RESEARCH_COLLECTIONS) {
            const ref = await addDoc(collection(ctx.firestore(), coll),
                { studentId: 'S001', pseudonym: 'P-12345', score: 42 });
            ids[coll] = ref.id;
        }
    });
    return ids;
}

test('an anonymous client cannot read any research response', async () => {
    const ids = await seedResearchDocs();
    for (const coll of RESEARCH_COLLECTIONS) {
        await assertFails(getDoc(doc(unauth(), `${coll}/${ids[coll]}`)));
    }
});

test('a signed-in non-teacher cannot read or enumerate them', async () => {
    // Here is the finding: every student IS a signed-in non-teacher.
    // `read` covers `list`, so the enumeration check matters as much as the
    // per-doc one — that is the query that dumps the cohort.
    const ids = await seedResearchDocs();
    for (const coll of RESEARCH_COLLECTIONS) {
        await assertFails(getDoc(doc(authed('student-uid'), `${coll}/${ids[coll]}`)));
        await assertFails(getDocs(collection(authed('student-uid'), coll)));
    }
});

test('a teacher can still read and list them', async () => {
    // hub.html and analytics/research-analytics-export.js both read the docs as
    // a teacher; locking reads down must not break the research export.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026):
    // questionnaires and paper_micro_surveys are no longer readable by every
    // teacher. Their readers now list on where('teacherUid','==',uid), so the
    // teacher reads and lists her OWN stamped answers there, and an unscoped
    // list is refused. The old assertion (an unscoped get and list of an
    // unstamped doc by any teacher) pinned the behaviour the decision replaces.
    // survey-teacher-scope.test.mjs holds the full matrix.
    const ids = await seedResearchDocs();
    await seedTeacher('teacher-research');
    const OWNER_SCOPED = ['questionnaires', 'paper_micro_surveys'];
    for (const coll of RESEARCH_COLLECTIONS.filter((c) => !OWNER_SCOPED.includes(c))) {
        await assertSucceeds(getDoc(doc(authed('teacher-research'), `${coll}/${ids[coll]}`)));
        await assertSucceeds(getDocs(collection(authed('teacher-research'), coll)));
    }
    for (const coll of OWNER_SCOPED) {
        let own;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            own = (await addDoc(collection(ctx.firestore(), coll),
                { studentId: 'S001', score: 42, teacherUid: 'teacher-research' })).id;
        });
        await assertSucceeds(getDoc(doc(authed('teacher-research'), `${coll}/${own}`)));
        await assertSucceeds(getDocs(query(collection(authed('teacher-research'), coll),
            where('teacherUid', '==', 'teacher-research'))));
        await assertFails(getDocs(collection(authed('teacher-research'), coll)));
    }
});

test('the survey collections with no client writer take no client write at all', async () => {
    // Nothing in ar-app writes consents, pretest_surveys, posttest_surveys or
    // diagnosticResults (pre/post are export FILE names, filled from
    // questionnaires). Create was open to every signed-in session, anonymous
    // included, so it only ever admitted forged rows.
    // (questionnaires and paper_micro_surveys have strict create shapes
    // covered by their own tests above.)
    for (const coll of ['consents', 'pretest_surveys', 'posttest_surveys', 'diagnosticResults', 'team_metrics']) {
        await assertFails(addDoc(collection(authed('anon-student'), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
        await assertFails(addDoc(collection(anonymous('anon-student'), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
        await assertFails(addDoc(collection(unauth(), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
    }
    // team_metrics was readable by every session too; it is teacher-only now.
    await assertFails(getDocs(collection(anonymous('anon-student'), 'team_metrics')));
});
