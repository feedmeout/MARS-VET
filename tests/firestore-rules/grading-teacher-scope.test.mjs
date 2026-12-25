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
 * The stamp alone let a teacher file a grade under a colleague's team, whose
 * students then read it as theirs. A grade is now for a team the caller may
 * grade (mayGradeTeam in firestore.rules); the cases are under "which team".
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
 * unfiltered list and the legacy read. Against the rules before the team
 * check: 6 of 28, one of them (the changed stamp) also without the condition on
 * an update's teacherUid.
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

test('nor hand a grade to a colleague\'s gradebook by changing its stamp', async () => {
    for (const teacherUid of [B, null]) {
        await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_a'), { teacherUid }, { merge: true }));
    }
    // An unstamped decision takes the uid of the teacher who grades it, no other.
    await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_legacy'), decision(B), { merge: true }));
    assert.equal((await stored('evt_a')).teacherUid, A);
    assert.equal((await stored('evt_legacy')).teacherUid, undefined);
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

// ── which team ──────────────────────────────────────────────────────────────
// The team's students read a decision by its teamId, so a grade filed under a
// colleague's team was read there as their own teacher's.

/** Rows written past the rules. */
const put = (rows) => testEnv.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, data] of Object.entries(rows)) await setDoc(doc(ctx.firestore(), path), data);
});

test('a teacher CANNOT file a grade under a colleague\'s team', async () => {
    await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_new'), decision(A, { teamId: 'team_b' })));
    assert.equal(await stored('evt_new'), undefined);
});

test('nor in a batch with their own team\'s grade', async () => {
    const db = as(A);
    const mixed = writeBatch(db);
    mixed.set(doc(db, 'gradingDecisions/evt_new_1'), decision(A));
    mixed.set(doc(db, 'gradingDecisions/evt_new_2'), decision(A, { teamId: 'team_b' }));
    await assertFails(mixed.commit());
});

test('nor move their own grade to a colleague\'s team', async () => {
    await assertFails(setDoc(doc(as(A), 'gradingDecisions/evt_a'), { teamId: 'team_b' }, { merge: true }));
    assert.equal((await stored('evt_a')).teamId, 'team_a');
});

test('nor claim an unstamped decision for a colleague\'s team', async () => {
    await put({ 'gradingDecisions/evt_unstamped': { graded: true, grade: '60/100', teamId: 'team_b' } });
    for (const id of ['evt_legacy', 'evt_unstamped']) {
        await assertFails(setDoc(doc(as(A), `gradingDecisions/${id}`), decision(A, { teamId: 'team_b' }), { merge: true }));
    }
    await assertSucceeds(setDoc(doc(as(B), 'gradingDecisions/evt_unstamped'), decision(B, { teamId: 'team_b' }), { merge: true }));
});

test('an administrator grades any teacher\'s team', async () => {
    // Their own hub stamps their own uid, as every teacher's does. An account
    // that is an administrator without being activated is staff too.
    await put({ 'teachers/admin-2': { isAdmin: true } });
    for (const uid of [ADMIN, 'admin-2']) {
        await assertSucceeds(setDoc(doc(as(uid), `gradingDecisions/evt_${uid}`), decision(uid, { teamId: 'team_b' })));
        await assertSucceeds(gradeBatch(as(uid), uid, [`evt_${uid}`]));
    }
});

test('any teacher grades a team with no real owner', async () => {
    await put({
        'teams/T010': { name: 'Team 1', roster: [PUPIL], createdBy: 'teacher' },
        'teams/T011': { name: 'Team 1', roster: [PUPIL] },
    });
    for (const teamId of ['T010', 'T011']) {
        await assertSucceeds(setDoc(doc(as(A), `gradingDecisions/evt_${teamId}`), decision(A, { teamId })));
    }
});

test('a report whose team is gone, or that names no team, is still graded', async () => {
    // The hub files null without a team, and the team's NAME when the
    // session carried no id (mcLoadPendingSubmissions): neither is a team doc.
    const { teamId, ...without } = decision(A);
    assert.equal(teamId, 'team_a');
    await assertSucceeds(setDoc(doc(as(A), 'gradingDecisions/evt_no_field'), without));
    const values = ['T099', 'team_deleted', null, 'Team 1', 'Ομάδα Α/Β', '/', '..', ''];
    for (const [i, value] of values.entries()) {
        const ref = doc(as(A), `gradingDecisions/evt_gone_${i}`);
        await assertSucceeds(setDoc(ref, decision(A, { teamId: value })));
        await assertSucceeds(setDoc(ref, { grade: '95/100', teamId: value }, { merge: true }));
    }
});

test('a teacher changes their own grade of a team that has passed to a colleague', async () => {
    await put({ 'teams/team_a': { name: 'Team 1', roster: [PUPIL], createdBy: B } });
    await assertSucceeds(gradeBatch(as(A), A, ['evt_a']));
    // The colleague grades the team's next report.
    await assertSucceeds(setDoc(doc(as(B), 'gradingDecisions/evt_next'), decision(B)));
});

test('a team that has passed to a colleague: the lesson\'s teacher still grades its older reports', async () => {
    const report = (over) => ({ eventType: 'writing_submission', userId: 'pupil-uid', teacherUid: A, teamId: 'team_a', ...over });
    await put({
        'teams/team_a': { name: 'Team 1', roster: [PUPIL], createdBy: B },
        'students/pupil-uid': { email: PUPIL.toUpperCase() },
        'students/stranger-uid': { email: 'stranger@example.test' },
        'events/evt_old_1': report(),
        'events/evt_old_2': report(),
        'events/evt_forged': report({ userId: A }),
        'events/evt_stranger': report({ userId: 'stranger-uid' }),
        'events/evt_colleague': report({ teacherUid: B }),
    });
    await assertSucceeds(gradeBatch(as(A), A, ['evt_old_1', 'evt_old_2']));
    // An event the teacher, or anyone off the roster, wrote is no proof, and
    // neither is a report of the colleague's own lesson.
    for (const id of ['evt_forged', 'evt_stranger', 'evt_colleague']) {
        await assertFails(setDoc(doc(as(A), `gradingDecisions/${id}`), decision(A)));
    }
});

test('a report with many submissions is graded in one batch', async () => {
    // Rules may read 20 documents for a batch. For the teacher's own team the
    // reads stay the same however long the batch is; for a team that has
    // passed to a colleague each event and each writer is one more, and 12
    // events from 4 writers is the most that passes on the emulator.
    const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}_${i}`);
    for (let again = 0; again < 2; again++) await assertSucceeds(gradeBatch(as(A), A, ids('evt_own', 30)));
    const roster = [0, 1, 2, 3].map((i) => `pupil${i}@example.test`);
    const passed = ids('evt_passed', 12);
    await put({
        'teams/team_a': { name: 'Team 1', roster, createdBy: B },
        ...Object.fromEntries(roster.map((email, i) => [`students/pupil${i}`, { email }])),
        ...Object.fromEntries(passed.map((id, i) => [`events/${id}`,
            { eventType: 'writing_submission', userId: `pupil${i % 4}`, teacherUid: A, teamId: 'team_a' }])),
    });
    await assertSucceeds(gradeBatch(as(A), A, passed));
});

test('a student still cannot write a grade, even stamped with their own uid', async () => {
    const pupil = testEnv.authenticatedContext('pupil-uid', { email: PUPIL, email_verified: true })
        .firestore();
    await assertFails(setDoc(doc(pupil, 'gradingDecisions/evt_new'), decision('pupil-uid')));
});
