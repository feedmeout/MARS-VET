/**
 * Firestore rules: `classLeaderboards`.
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
    deleteDoc,
    collection,
    query,
    where,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, authedEmail, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-class-leaderboards');

// =====================================================================
// classLeaderboards — teacher-published standings students read back
// =====================================================================
// The student progress page cannot read sessions/events (teacher-scoped),
// so the LA dashboard publishes a compact PII-free standings doc per class
// (LeaderboardSystem.publishClassSnapshots) that the progress page reads —
// unauthenticated, like teamDrafts. Write is teacher-only and key-locked.
// =====================================================================

const SNAPSHOT_DOC = {
    className: 'B2 Tourism',
    teams: [
        { teamId: 'Team Alpha', teamName: 'Team Alpha', compositeScore: 72, rank: 1, sessionCount: 3, breakdown: { wordCount: 80 } },
        { teamId: 'Team Beta', teamName: 'Team Beta', compositeScore: 55, rank: 2, sessionCount: 2, breakdown: { wordCount: 40 } },
    ],
    updatedAt: '2026-07-06T10:00:00.000Z',
    publishedBy: 'teacher-1',
};

test('classLeaderboards: teacher CAN publish a standings snapshot', async () => {
    await seedTeacher('teacher-1', { activated: true });
    // The doc id must carry the publishing teacher's uid, as the real client
    // builds it: leaderboard-system.js uses `user.uid + '__' + safeClass`, never
    // a bare 'B2_Tourism'. That way the rule under test is exercised as it
    // ships.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC));
});

test('classLeaderboards: a snapshot CAN name its class by id, as text only', async () => {
    await seedTeacher('teacher-1', { activated: true });
    const board = doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism');
    await assertSucceeds(setDoc(board, { ...SNAPSHOT_DOC, classId: 'C01' }));
    await assertFails(setDoc(board, { ...SNAPSHOT_DOC, classId: ['C01'] }));
    await assertFails(setDoc(board, { ...SNAPSHOT_DOC, classRef: 'C01' }));
});

test('classLeaderboards: team entries CAN carry the weights their score used, and the old shape still passes', async () => {
    // publishClassSnapshots records each AR team's scoring weights beside its
    // compositeScore (LeaderboardSystem.weightsRecord). The rule locks only
    // the doc's top-level keys, so the per-team field needs no rule change;
    // the case holds that, and that a snapshot from before the field (and a
    // paper entry, which carries none) is still accepted.
    await seedTeacher('teacher-1', { activated: true });
    const withWeights = {
        ...SNAPSHOT_DOC,
        teams: [
            { ...SNAPSHOT_DOC.teams[0],
              weights: { preset: 'collaboration', wordCount: 25, turnBalance: 30, infoSharing: 30, consensusBonus: 15 } },
            { ...SNAPSHOT_DOC.teams[1],
              weights: { preset: 'default', wordCount: 35, turnBalance: 25, infoSharing: 25, consensusBonus: 15 } },
            { teamId: 'paper-1', teamName: 'Paper Team', compositeScore: 61, rank: 3, provisional: false,
              breakdown: {}, sessionCount: 0, paper: true },
        ],
    };
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), withWeights));
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC));
});

test('classLeaderboards: a teacher CANNOT publish under another teacher\'s uid', async () => {
    // Pinning only publishedBy would not stop one teacher clobbering another's
    // snapshot, because the caller supplies that field; the id is bound too.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-2' }));
});

test('classLeaderboards: nor blank it by claiming the victim\'s name', async () => {
    // Spoofing publishedBy does not help either, because the id is bound.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-1' }));
});

test('classLeaderboards: a teacher CANNOT delete another teacher\'s snapshot', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism')));
});

test('classLeaderboards: the progress page reads a snapshot BY ID, signed out included', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    // The paper arm's progress page reads without signing in; the id
    // ({teacherUid}__{class}) comes from the class link.
    const one = await assertSucceeds(getDoc(doc(unauth(), 'classLeaderboards/B2_Tourism')));
    assert.equal(one.exists(), true);
});

test('classLeaderboards: a signed-in reader lists ONE teacher\'s snapshots; the whole collection only an admin', async () => {
    // It was every teacher's classes, to anyone on the internet.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(getDocs(collection(unauth(), 'classLeaderboards')));
    await assertFails(getDocs(collection(authed('student-uid'), 'classLeaderboards')));
    await seedTeacher('teacher-1');
    await assertFails(getDocs(collection(authed('teacher-1'), 'classLeaderboards')));
    // One teacher's: how a student finds a class renamed after they joined.
    const own = await assertSucceeds(getDocs(query(collection(authed('student-uid'), 'classLeaderboards'),
        where('publishedBy', '==', 'teacher-1'))));
    assert.equal(own.size, 1);
    await assertFails(getDocs(query(collection(unauth(), 'classLeaderboards'), where('publishedBy', '==', 'teacher-1'))));
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'classLeaderboards')));
});

test('classLeaderboards: a student (authed non-teacher) CANNOT publish or tamper', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'classLeaderboards/B2_Tourism'),
        { ...SNAPSHOT_DOC, teams: [{ teamId: 'Team Maria', teamName: 'Team Maria', compositeScore: 100, rank: 1 }] }));
    await assertFails(deleteDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'classLeaderboards/B2_Tourism')));
});

test('classLeaderboards: junk keys outside the published shape are rejected even for teachers', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/B2_Tourism'),
        { ...SNAPSHOT_DOC, injected: 'nope' }));
});

test('classLeaderboards: teacher CANNOT publish with a spoofed publishedBy (attribution is pinned to caller)', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'someone-else' }));
    // …but pinning it to their own uid is fine.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-1' }));
});

test('classLeaderboards: teacher CAN delete a stale snapshot (Exit Demo / class cleanup / wipe)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/teacher-1__default'), SNAPSHOT_DOC);
    });
    await seedTeacher('teacher-1', { activated: true });
    // The write validators dereference request.resource (null on delete); the
    // split delete rule must still let a teacher remove the doc.
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__default')));
});

test('classLeaderboards: an oversized teams array (>200) is rejected', async () => {
    await seedTeacher('teacher-1', { activated: true });
    const big = Array.from({ length: 201 }, (_, i) => ({ teamId: 't' + i, teamName: 't' + i, compositeScore: 1, rank: i + 1 }));
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__big'),
        { className: 'Big', teams: big, updatedAt: '2026-07-06T10:00:00.000Z', publishedBy: 'teacher-1' }));
});
