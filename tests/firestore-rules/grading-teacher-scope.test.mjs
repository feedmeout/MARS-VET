/**
 * A teacher reads and writes their own grading decisions, and no colleague's.
 *
 * `gradingDecisions` was `allow read: if isTeacher() || <roster>` and
 * `allow write: if isTeacher()`, so every activated teacher could list every
 * colleague's grades and written feedback, and overwrite or delete them. The
 * hub already stamped each decision with the grading teacher's uid
 * (`teacherUid`, gradeTeamReport); nothing enforced it.
 *
 * Now the stamp is the owner, as on /sessions and /events: a teacher reads
 * their own, an admin reads everything (legacy decisions written before the
 * stamp existed included), create must carry the caller's uid, and
 * update/delete need the caller's own doc or an unstamped legacy one.
 *
 * Two cases pin a measurement rather than a design choice, and they are why
 * the rule and both clients look the way they do:
 *
 *   - `resource.data.get('teacherUid', null) in [null, uid]` as the READ test
 *     lets an UNFILTERED list by any teacher through, returning every
 *     colleague's grades. The read therefore compares the field directly, and
 *     the teacher's unfiltered list below must fail.
 *   - The hub used to read decisions by doc id (`documentId() in chunk`). The
 *     emulator judges such a query document by document, so a chunk holding an
 *     ungraded report — which has no decision doc — is refused whole. The hub
 *     now issues where('teacherUid','==',uid), the shape asserted to pass.
 *
 * Fails against the unmodified tree: 9 of 17. Against the
 * `get('teacherUid', null) in [null, uid]` read form instead: 2 of 17 — the
 * unfiltered list and the legacy read.
 *
 * Run via:  cd tests && npm run test:rules
 *
 * --test-concurrency=1 IS REQUIRED — see the note in
 * student-readable-secrets.test.mjs.
 */

import { test, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, setDoc, getDoc, getDocs, deleteDoc, collection, query, where,
    documentId, writeBatch, serverTimestamp,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-test',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => { await testEnv.clearFirestore(); await seed(); });

const A = 'teacher-a-uid';
const B = 'teacher-b-uid';
const ADMIN = 'admin-uid';
const PUPIL = 'pupil@school.gr';

/** The hub's write, field for field (gradeTeamReport). */
const decision = (teacherUid, over = {}) => ({
    graded: true, grade: '85/100', feedback: 'Clear sequence, good handover.',
    team: 'Team 1', scenarioId: 'hvac-refrigeration-01', locationIndex: 0,
    gradedBy: 'teacher@school.gr', teacherUid, teamId: 'team_a', ...over,
});

async function seed() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `teachers/${A}`), { activated: true });
        await setDoc(doc(db, `teachers/${B}`), { activated: true });
        await setDoc(doc(db, `teachers/${ADMIN}`), { activated: true, isAdmin: true });
        await setDoc(doc(db, 'teams/team_a'), { name: 'Team 1', roster: [PUPIL], createdBy: A });
        await setDoc(doc(db, 'teams/team_b'), { name: 'Team 1', roster: ['other@school.gr'], createdBy: B });
        // Two teachers, two teams both called "Team 1" — the collision the
        // stamp was added for.
        await setDoc(doc(db, 'gradingDecisions/evt_a'), decision(A));
        await setDoc(doc(db, 'gradingDecisions/evt_b'), decision(B, { grade: '42/100', teamId: 'team_b' }));
        // Written before the stamp existed: no teacherUid, no teamId.
        await setDoc(doc(db, 'gradingDecisions/evt_legacy'), {
            graded: true, grade: '70/100', feedback: 'from before the stamp', team: 'Team 1',
            gradedBy: 'teacher@school.gr',
        });
    });
}

const as = (uid) => testEnv.authenticatedContext(uid).firestore();

/** A decision as stored, read past the rules. */
async function stored(id) {
    let data;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        data = (await getDoc(doc(ctx.firestore(), `gradingDecisions/${id}`))).data();
    });
    return data;
}
const grades = (db) => collection(db, 'gradingDecisions');
const ids = (snap) => snap.docs.map((d) => d.id).sort();

// ── read ────────────────────────────────────────────────────────────────────

test('a teacher reads their own decisions with the scoped query both clients issue', async () => {
    const snap = await assertSucceeds(getDocs(query(grades(as(A)), where('teacherUid', '==', A))));
    assert.deepEqual(ids(snap), ['evt_a']);
    await assertSucceeds(getDoc(doc(as(A), 'gradingDecisions/evt_a')));
});

test('a teacher CANNOT read a colleague\'s decision by id', async () => {
    await assertFails(getDoc(doc(as(A), 'gradingDecisions/evt_b')));
});

test('nor query for a colleague\'s stamp', async () => {
    await assertFails(getDocs(query(grades(as(A)), where('teacherUid', '==', B))));
});

test('nor list the whole collection — the read the analytics dashboard used to issue', async () => {
    // Under `get('teacherUid', null) in [null, uid]` the list SUCCEEDS and
    // returns evt_b: the measurement behind the direct field comparison.
    await assertFails(getDocs(grades(as(A))));
});

test('the old by-doc-id read is refused once a chunk holds an ungraded report', async () => {
    // The hub's read before the scoping: its own events' doc ids, ten at a
    // time. A report not yet graded has no decision doc, and the rule cannot
    // be judged on a missing one — so the whole chunk fails, which is why the
    // hub now queries on the stamp instead.
    await assertFails(getDocs(query(grades(as(A)),
        where(documentId(), 'in', ['evt_a', 'evt_not_graded_yet']))));
});

test('an admin reads everything, legacy decisions included', async () => {
    // The researcher's views — the analytics dashboard's unscoped read and
    // the gradebook export — keep every decision, with no backfill.
    const snap = await assertSucceeds(getDocs(grades(as(ADMIN))));
    assert.deepEqual(ids(snap), ['evt_a', 'evt_b', 'evt_legacy']);
    await assertSucceeds(getDoc(doc(as(ADMIN), 'gradingDecisions/evt_legacy')));
});

test('a legacy decision with no stamp is admin-only for reading', async () => {
    await assertFails(getDoc(doc(as(A), 'gradingDecisions/evt_legacy')));
    await assertFails(getDoc(doc(as(B), 'gradingDecisions/evt_legacy')));
});

test('an unactivated teacher reads nothing, even under their own stamp', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/pending-uid'), { activated: false });
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt_pending'), decision('pending-uid'));
    });
    await assertFails(getDoc(doc(as('pending-uid'), 'gradingDecisions/evt_pending')));
});

test('a student still reads their own team\'s grade through the roster', async () => {
    // student-reads-own-grades.test.mjs has the full matrix; the test asserts the
    // ownership clause did not take the roster path down with it.
    const pupil = testEnv.authenticatedContext('pupil-uid', { email: PUPIL, email_verified: true })
        .firestore();
    const snap = await assertSucceeds(getDocs(query(grades(pupil), where('teamId', '==', 'team_a'))));
    assert.deepEqual(ids(snap), ['evt_a']);
    await assertFails(getDoc(doc(pupil, 'gradingDecisions/evt_b')));
});

// ── write ───────────────────────────────────────────────────────────────────

/** gradeTeamReport's batch: one merge-set per contributing event. */
function gradeBatch(db, uid, eventIds) {
    const batch = writeBatch(db);
    for (const eid of eventIds) {
        batch.set(doc(db, `gradingDecisions/${eid}`),
            { ...decision(uid), grade: '90/100', gradedAt: serverTimestamp() }, { merge: true });
    }
    return batch.commit();
}

test('a teacher grades a new report: the hub\'s batch, stamped with their uid', async () => {
    const db = as(A);
    await assertSucceeds(gradeBatch(db, A, ['evt_new_1', 'evt_new_2']));
});

test('a create without the stamp is refused', async () => {
    const { teacherUid, ...unstamped } = decision(A);
    assert.equal(teacherUid, A);
    await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_new'), unstamped));
});

test('a create stamped with a colleague\'s uid is refused', async () => {
    // Otherwise a teacher could plant a decision in a colleague's gradebook.
    await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_new'), decision(B)));
});

test('a teacher re-grades their own report', async () => {
    const db = as(A);
    await assertSucceeds(gradeBatch(db, A, ['evt_a']));
});

test('a teacher CANNOT overwrite a colleague\'s grade', async () => {
    const db = as(A);
    await assertFails(gradeBatch(db, A, ['evt_b']));
    const after = await stored('evt_b');
    assert.equal(after.grade, '42/100', 'the colleague\'s grade must be untouched');
    assert.equal(after.teacherUid, B);
});

test('nor delete it', async () => {
    await assertFails(deleteDoc(doc(as(A), 'gradingDecisions/evt_b')));
    await assertSucceeds(deleteDoc(doc(as(A), 'gradingDecisions/evt_a')));
});

test('a re-grade of a legacy decision is accepted and stamps it', async () => {
    // A refused grade is a lost one, so the decision that predates the stamp
    // stays writable; the hub's merge-set claims it as it lands.
    const db = as(A);
    await assertSucceeds(gradeBatch(db, A, ['evt_legacy']));
    const after = await stored('evt_legacy');
    assert.equal(after.teacherUid, A);
    assert.equal(after.grade, '90/100');
});

test('a student still cannot write a grade, even stamped with their own uid', async () => {
    const pupil = testEnv.authenticatedContext('pupil-uid', { email: PUPIL, email_verified: true })
        .firestore();
    await assertFails(setDoc(doc(pupil, 'gradingDecisions/evt_new'), decision('pupil-uid')));
});
