/**
 * Firestore rules: `teams`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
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
    limit,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    authedEmail,
    seedTeacher,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-teams');

// =====================================================================
// teams — the roster is the trust anchor for student auto-placement.
// The student app keeps a LIVE onSnapshot on
//   where('roster', 'array-contains', <own token email>)
// (app.js _armRosterWatch) so the Team Setup screen flips the moment the
// teacher assigns the student. Rules authorise that query because every
// matching doc carries the student's lowercased token email in its roster;
// any broader read would return a doc whose roster lacks it → denied.
// The tests below pin the contract the listener depends on: own-email query
// allowed (with and without the legacy limit(5)), other-email and
// email-less (anonymous) queries denied, teachers read everything.
// =====================================================================

const ROSTERED_EMAIL = 'maria@school.gr';

async function seedTeams() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teams/team-1'), {
            id: 'team-1', code: 'MARS-AB12-T1', name: 'Team 1', classId: 'C01',
            roster: [ROSTERED_EMAIL], members: [], captainId: null, isActive: true,
        });
        await setDoc(doc(db, 'teams/team-2'), {
            id: 'team-2', code: 'MARS-AB12-T2', name: 'Team 2', classId: 'C01',
            roster: ['nikos@school.gr'], members: [], captainId: null, isActive: true,
        });
    });
}

test('teams: rostered student CAN run the roster auto-placement query on their OWN email (the live listener shape)', async () => {
    await seedTeams();
    const snap = await assertSucceeds(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'team-1');
});

test('teams: the same own-email query WITH limit(5) (legacy one-shot shape) also succeeds', async () => {
    await seedTeams();
    const snap = await assertSucceeds(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL),
        limit(5)
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'team-1');
});

test('teams: a student CANNOT run the roster query on ANOTHER student\'s email', async () => {
    await seedTeams();
    await assertFails(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', 'nikos@school.gr')
    )));
});

test('teams: an anonymous session (no email token) CANNOT run the roster query', async () => {
    await seedTeams();
    // Students who signed in anonymously carry no token email — the rule's
    // token.email != null check keeps them (and roster scraping) out.
    await assertFails(getDocs(query(
        collection(authed('anon-student-uid'), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
});

test('teams: an unauthenticated client CANNOT run the roster query', async () => {
    await seedTeams();
    await assertFails(getDocs(query(
        collection(unauth(), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
});

test('teams: a rostered student CANNOT enumerate the whole collection', async () => {
    await seedTeams();
    await assertFails(getDocs(collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams')));
});

test('teams: a teacher lists their OWN teams and legacy ones, not a colleague\'s', async () => {
    // Any teacher could read every team: names, rosters and e-mails of
    // every class's students, because the T### census read them all.
    await seedTeams();   // two legacy docs with no owner at all
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teams/T101'), { id: 'T101', name: 'Mine', createdBy: 'teacher-1',
            roster: ['kid@school.gr'], members: [{ id: 'S001', name: 'Maria P.', email: 'kid@school.gr' }] });
        await setDoc(doc(db, 'teams/T102'), { id: 'T102', name: 'Theirs', createdBy: 'teacher-2',
            roster: ['other@school.gr'], members: [{ id: 'S002', name: 'Nikos K.', email: 'other@school.gr' }] });
        await setDoc(doc(db, 'teams/T103'), { id: 'T103', name: 'Legacy', createdBy: 'teacher', roster: [], members: [] });
    });
    await seedTeacher('teacher-1', { activated: true });
    const t = authed('teacher-1');
    await assertFails(getDocs(collection(t, 'teams')));
    const mine = await assertSucceeds(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher-1'))));
    assert.deepEqual(mine.docs.map((d) => d.id), ['T101']);
    await assertSucceeds(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher'))));
    await assertFails(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher-2'))));
    // By id: own, legacy (with no owner at all, too) and a free id; never a colleague's.
    await assertSucceeds(getDoc(doc(t, 'teams/T101')));
    await assertSucceeds(getDoc(doc(t, 'teams/T103')));
    await assertSucceeds(getDoc(doc(t, 'teams/team-1')));
    await assertSucceeds(getDoc(doc(t, 'teams/T999')));
    await assertFails(getDoc(doc(t, 'teams/T102')));
    // An admin reads every team.
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'teams')));
});

test('teams: the T### census reads the id registry, which holds no names', async () => {
    // team-manager.js syncTeamCounterFromCloud counts pseudonymised_ids
    // team_T### docs instead of every team.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'pseudonymised_ids/team_T102'),
        { entityType: 'team', internalId: 'T102', pseudoId: 'T102' }));
    const reg = await assertSucceeds(getDocs(query(collection(authed('teacher-1'), 'pseudonymised_ids'),
        where('entityType', '==', 'team'))));
    assert.equal(reg.size, 1);
});

test('teams: the teacher roster write (full set merge, the assign path) is allowed for teachers only', async () => {
    await seedTeams();
    await seedTeacher('teacher-1', { activated: true });
    // The seeded team has no owner field; it sits in teacher-1's class C01.
    await testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'teacherClasses/teacher-1'),
        { ownerUid: 'teacher-1', classes: [{ name: 'B1', specId: 'C01' }] }));
    // TeamManager.syncToFirebase: set(..., { merge: true }) on the team doc.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'teams/team-1'),
        { roster: [ROSTERED_EMAIL, 'nikos@school.gr'] }, { merge: true }));
    // A student (no teachers doc) must NOT be able to rewrite a roster —
    // it is the auto-placement trust anchor.
    await assertFails(setDoc(doc(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams/team-1'),
        { roster: ['maria@school.gr', 'attacker@evil.com'] }, { merge: true }));
});

// =====================================================================
// MULTI-TEACHER TENANCY
//
// Class pseudo-ids are minted from a DEVICE-LOCAL counter, so two
// teachers' first classes are both C01 and every sandbox is C00 (the same
// collision the comment records for classSessions). Before the fix
// /teams and /paperProgress were scoped by that colliding id alone, so one
// teacher's hub could rename, re-roster or Delete-All a colleague's teams,
// and both teachers wrote one shared paperProgress doc.
// =====================================================================

test('teams: a teacher CANNOT update or delete a team owned by another teacher', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T001'), {
            id: 'T001', name: 'Team Atlas', code: 'MARS-AAAA',
            classId: 'C01', createdBy: 'teacher-a', isActive: true,
        });
    });
    const b = authed('teacher-b');
    await assertFails(updateDoc(doc(b, 'teams/T001'), { name: 'Hijacked' }));
    await assertFails(deleteDoc(doc(b, 'teams/T001')));
});

test('teams: the OWNING teacher still has full control', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T001'), {
            id: 'T001', name: 'Team Atlas', code: 'MARS-AAAA',
            classId: 'C01', createdBy: 'teacher-a', isActive: true,
        });
    });
    const a = authed('teacher-a');
    await assertSucceeds(updateDoc(doc(a, 'teams/T001'), { name: 'Team Atlas II' }));
    await assertSucceeds(deleteDoc(doc(a, 'teams/T001')));
});

test('teams: LEGACY unowned teams stay writable by the teacher whose class they are in', async () => {
    // Docs written before ownership stamping carry 'teacher' or nothing.
    // Locking them would strand every class created before ownership
    // stamping; leaving them to any teacher let one change another's teams.
    // teacher-gating.test.mjs holds the rest (the admin, the claim).
    await seedTeacher('teacher-b');
    await seedTeacher('teacher-c');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherClasses/teacher-b'),
            { ownerUid: 'teacher-b', classes: [{ name: 'B1', specId: 'C01' }] });
        await setDoc(doc(ctx.firestore(), 'teams/T002'), {
            id: 'T002', name: 'Legacy Team', classId: 'C01', createdBy: 'teacher',
        });
        await setDoc(doc(ctx.firestore(), 'teams/T003'), {
            id: 'T003', name: 'Older Team', classId: 'C01',
        });
    });
    const b = authed('teacher-b');
    await assertSucceeds(updateDoc(doc(b, 'teams/T002'), { name: 'Adopted' }));
    await assertSucceeds(updateDoc(doc(b, 'teams/T003'), { name: 'Adopted too' }));
    await assertFails(updateDoc(doc(authed('teacher-c'), 'teams/T002'), { name: 'Not my class' }));
});

test('teams: a teacher cannot reassign ownership to someone else', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T004'), {
            id: 'T004', classId: 'C01', createdBy: 'teacher-a',
        });
    });
    const a = authed('teacher-a');
    await assertFails(updateDoc(doc(a, 'teams/T004'), { createdBy: 'teacher-b' }));
});

test('teams: a student join still works on another teacher\'s team', async () => {
    // Roster auto-placement is student-side and must not be caught by the
    // teacher ownership gate — it only touches the membership fields. The
    // student is the rostered e-mail account roster placement requires.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T005'), {
            id: 'T005', classId: 'C01', createdBy: 'teacher-a',
            members: [], roster: ['s@test.com'], isActive: true,
        });
    });
    const student = authedEmail('student-1', 's@test.com');
    await assertSucceeds(updateDoc(doc(student, 'teams/T005'), {
        members: [{ id: 'S001', name: 'S001' }], updatedAt: 'now',
    }));
});

test('teams: only a rostered student may change a team\'s members', async () => {
    // The student branch needed only `request.auth != null`, so any anonymous
    // session could rewrite any team's members (names, e-mails), captain and
    // size. The roster is teacher-written.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T006'), {
            id: 'T006', classId: 'C01', createdBy: 'teacher-a',
            members: [{ id: 'S001', name: 'S001' }], roster: ['s@test.com'], isActive: true,
        });
    });
    for (const db of [anonymous('anon-x'), authedEmail('other', 'other@test.com'), unauth()]) {
        await assertFails(updateDoc(doc(db, 'teams/T006'), { members: [], captainId: null, updatedAt: 'x' }));
    }
    // The token e-mail is compared case-insensitively with the lower-cased roster.
    await assertSucceeds(updateDoc(doc(authedEmail('student-1', 'S@Test.com'), 'teams/T006'),
        { captainId: 'S001', updatedAt: 'now' }));
});
