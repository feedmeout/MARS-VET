/**
 * A teacher reaches a team's records only through the team's owner.
 *
 * Any activated teacher could list every team's drafts, reports and
 * decisions; get students/{uid} and deletedStudents/{uid} (a real name and
 * e-mail) by taking writerUid from a draft; delete any team's drafts and
 * decisions; rewrite any team's role claims and shares; and read a
 * colleague's paper-class log. Now teamStaff(teamId): an admin, or the
 * team's owner (teams/{id}.createdBy), with the legacy escape the /teams
 * rule keeps (no owner, or the literal 'teacher'), and a legacy channel
 * (non-T### id, no team doc) open to any teacher. Pinned:
 *   1. the owner lists and gets a team's drafts, reports and decisions; a
 *      colleague cannot, by query or by id;
 *   2. an `in` query passes for up to 9 owned teams (the attention queue's
 *      chunk) and is refused at 10 (the 10-document limit), or when any
 *      team in it is a colleague's;
 *   3. deletes and rewrites (drafts, decisions, role claims, shares) are the
 *      owner's;
 *   4. legacy-owned teams and legacy channels stay any teacher's;
 *   5. a deleted T### team's leftovers are admin-only;
 *   6. students/{uid} and deletedStudents/{uid} are read on delete's terms;
 *   7. a legacy bare-id paperProgress doc is readable and writable only
 *      while unowned or the caller's.
 *
 * Fails against the unmodified tree: 6 of 7 (case 4 held: legacy teams
 * were already open to every teacher).
 *
 * Run via:  cd tests && npm run test:rules
 *
 * --test-concurrency=1 IS REQUIRED — see the note in
 * student-readable-secrets.test.mjs.
 */

import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, deleteField,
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

const A = 'teacher-a', B = 'teacher-b', ADMIN = 'admin-1';
const as = (uid) => testEnv.authenticatedContext(uid, { email: `${uid}@school.gr`, email_verified: true }).firestore();
const T = (n) => `T${String(n).padStart(3, '0')}`;

beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const uid of [A, B]) await setDoc(doc(db, `teachers/${uid}`), { activated: true });
        await setDoc(doc(db, `teachers/${ADMIN}`), { activated: true, isAdmin: true });
        // A owns T001..T012; B owns T050; T060 is legacy-owned.
        for (let n = 1; n <= 12; n++) await setDoc(doc(db, `teams/${T(n)}`), { createdBy: A, roster: [] });
        await setDoc(doc(db, 'teams/T050'), { createdBy: B, roster: [] });
        await setDoc(doc(db, 'teams/T060'), { createdBy: 'teacher', roster: [] });
        for (const t of [T(1), 'T050', 'T060', 'code_ABCD', 'T099']) {
            await setDoc(doc(db, `teamDrafts/${t}__hvac-01__loc0`), { teamId: t, text: 'draft', writerUid: 'stu' });
            await setDoc(doc(db, `pendingSubmissions/${t}__hvac-01__loc0`), { teamId: t, responseText: 'r', status: 'pending' });
            await setDoc(doc(db, `teamDecisions/${t}__hvac-01__d1`), { teamId: t, choice: 'a' });
            await setDoc(doc(db, `roleRotationHistory/${t}_w1`), { teamId: t, roles: { navigator: 'S001' } });
            await setDoc(doc(db, `teamShares/${t}__hvac-01__loc0`), { teamId: t, shares: { navigator: { by: 'S001' } } });
        }
        for (let n = 2; n <= 12; n++) {
            await setDoc(doc(db, `teamDrafts/${T(n)}__hvac-01__loc0`), { teamId: T(n), text: 'draft', writerUid: 'stu' });
        }
        await setDoc(doc(db, 'students/stu-of-b'), { name: 'Gamma', email: 'g@s.gr', teacherUids: [B] });
        await setDoc(doc(db, 'students/stu-of-a'), { name: 'Alpha', email: 'a@s.gr', teacherUids: [A] });
        await setDoc(doc(db, 'deletedStudents/gone-by-b'), { name: 'Eta', email: 'e@s.gr', deletedBy: B });
        await setDoc(doc(db, 'paperProgress/C01'), { teacherUid: B, students: ['S001'], weeks: {} });
        await setDoc(doc(db, 'paperProgress/C02'), { students: ['S002'], weeks: {} });
    });
});

const byTeam = (db, coll, teamId) => getDocs(query(collection(db, coll), where('teamId', '==', teamId)));

test('case 1: the owner reads a team\'s drafts, reports and decisions; a colleague does not', async () => {
    for (const coll of ['teamDrafts', 'pendingSubmissions', 'teamDecisions']) {
        await assertSucceeds(byTeam(as(A), coll, 'T001'));
        await assertFails(byTeam(as(B), coll, 'T001'), `${coll} by query`);
        await assertSucceeds(byTeam(as(ADMIN), coll, 'T001'));
    }
    await assertFails(getDoc(doc(as(B), 'teamDrafts/T001__hvac-01__loc0')));
    await assertFails(getDoc(doc(as(B), 'pendingSubmissions/T001__hvac-01__loc0')));
    await assertFails(getDoc(doc(as(B), 'teamDecisions/T001__hvac-01__d1')));
    await assertFails(getDocs(collection(as(A), 'teamDrafts')), 'never the whole collection');
});

test('case 2: an `in` query passes for 9 owned teams, not 10, and not with a colleague\'s team in it', async () => {
    const nine = Array.from({ length: 9 }, (_, i) => T(i + 1));
    await assertSucceeds(getDocs(query(collection(as(A), 'teamDrafts'), where('teamId', 'in', nine))));
    await assertFails(getDocs(query(collection(as(A), 'teamDrafts'), where('teamId', 'in', [...nine, T(10)]))),
        'the 10-document limit: attention-queue.js chunks by 9');
    await assertFails(getDocs(query(collection(as(A), 'teamDrafts'), where('teamId', 'in', ['T001', 'T050']))));
    // A legacy channel key beside a real team, as teamIdsFor builds the list.
    await assertSucceeds(getDocs(query(collection(as(A), 'teamDrafts'), where('teamId', 'in', ['T001', 'code_ABCD']))));
});

test('case 3: deletes and rewrites are the owner\'s', async () => {
    await assertFails(deleteDoc(doc(as(B), 'teamDrafts/T001__hvac-01__loc0')));
    await assertFails(deleteDoc(doc(as(B), 'teamDecisions/T001__hvac-01__d1')));
    await assertFails(updateDoc(doc(as(B), 'roleRotationHistory/T001_w1'), { 'roles.navigator': deleteField() }));
    await assertFails(deleteDoc(doc(as(B), 'roleRotationHistory/T001_w1')));
    await assertFails(updateDoc(doc(as(B), 'teamShares/T001__hvac-01__loc0'), { shares: {} }));
    await assertFails(deleteDoc(doc(as(B), 'teamShares/T001__hvac-01__loc0')));
    // The owner's own clean-ups (hub Remove student, team delete).
    await assertSucceeds(byTeam(as(A), 'roleRotationHistory', 'T001'));
    await assertSucceeds(updateDoc(doc(as(A), 'roleRotationHistory/T001_w1'), { 'roles.navigator': deleteField() }));
    await assertSucceeds(deleteDoc(doc(as(A), 'roleRotationHistory/T001_w1')));
    await assertSucceeds(deleteDoc(doc(as(A), 'teamDrafts/T001__hvac-01__loc0')));
    // Nor may the owner move a claim doc to another team.
    await assertFails(updateDoc(doc(as(A), 'teamShares/T001__hvac-01__loc0'), { teamId: 'T050' }));
});

test('case 4: a legacy-owned team and a legacy channel stay any teacher\'s', async () => {
    for (const t of ['T060', 'code_ABCD']) {
        await assertSucceeds(byTeam(as(B), 'teamDrafts', t));
        await assertSucceeds(byTeam(as(A), 'pendingSubmissions', t));
        await assertSucceeds(getDoc(doc(as(B), `teamDecisions/${t}__hvac-01__d1`)));
    }
});

test('case 5: a deleted T### team\'s leftovers are admin-only', async () => {
    // T099 has no team doc. A legacy channel is any teacher's, but a T###
    // id is a real team's, so its leftovers have no owner to ask.
    await assertFails(byTeam(as(A), 'teamDrafts', 'T099'));
    await assertFails(getDoc(doc(as(B), 'teamDecisions/T099__hvac-01__d1')));
    await assertSucceeds(byTeam(as(ADMIN), 'teamDrafts', 'T099'));
});

test('case 6: a student\'s name and e-mail are read on delete\'s terms', async () => {
    await assertFails(getDoc(doc(as(A), 'students/stu-of-b')));
    await assertSucceeds(getDoc(doc(as(A), 'students/stu-of-a')));
    await assertSucceeds(getDoc(doc(as(ADMIN), 'students/stu-of-b')));
    await assertFails(getDoc(doc(as(A), 'deletedStudents/gone-by-b')));
    await assertSucceeds(getDoc(doc(as(B), 'deletedStudents/gone-by-b')));
    await assertSucceeds(getDoc(doc(as(ADMIN), 'deletedStudents/gone-by-b')));
    // The removed account still reads its own tombstone (the sign-in block).
    await assertSucceeds(getDoc(doc(testEnv.authenticatedContext('gone-by-b').firestore(), 'deletedStudents/gone-by-b')));
});

test('case 7: a legacy bare-id paper log is the caller\'s only while unowned or theirs', async () => {
    await assertFails(getDoc(doc(as(A), 'paperProgress/C01')), 'B\'s attendance and notes');
    await assertFails(setDoc(doc(as(A), 'paperProgress/C01'), { teacherUid: A, weeks: {} }, { merge: true }));
    await assertSucceeds(getDoc(doc(as(B), 'paperProgress/C01')));
    // Unowned: readable (the hub's one-off adoption) and adoptable.
    await assertSucceeds(getDoc(doc(as(A), 'paperProgress/C02')));
    await assertSucceeds(setDoc(doc(as(A), 'paperProgress/C02'), { teacherUid: A }, { merge: true }));
    await assertFails(getDoc(doc(as(B), 'paperProgress/C02')), 'once adopted, it is A\'s');
    // A missing bare id reads as "nothing to adopt", not a refusal.
    await assertSucceeds(getDoc(doc(as(A), 'paperProgress/C09')));
    // The owner-keyed id is unchanged.
    await assertSucceeds(setDoc(doc(as(A), `paperProgress/${A}__C01`), { teacherUid: A, weeks: {} }));
    await assertFails(getDoc(doc(as(B), `paperProgress/${A}__C01`)));
});
