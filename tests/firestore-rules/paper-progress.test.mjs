/**
 * Firestore rules: `paperProgress`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, query, where } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-paper-progress');

// =====================================================================
// paperProgress — teacher-entered per-student paper-class log. Carries
// real student names, so BOTH directions are teacher-gated.
// =====================================================================

test('paperProgress: unauth client CANNOT write the progress log', async () => {
    await assertFails(setDoc(doc(unauth(), 'paperProgress/C01'), {
        classId: 'C01', students: ['Maria'], weeks: {}
    }));
});

test('paperProgress: authed NON-teacher CANNOT read or write', async () => {
    await assertFails(setDoc(doc(authed('student-1'), 'paperProgress/C01'), {
        classId: 'C01', students: ['Maria'], weeks: {}
    }));
    await assertFails(getDoc(doc(authed('student-1'), 'paperProgress/C01')));
});

// =====================================================================
// MULTI-TEACHER TENANCY
//
// Class pseudo-ids are minted from a DEVICE-LOCAL counter, so two
// teachers' first classes are both C01 and every sandbox is C00 (the same
// collision the comment records for classSessions). Scoping /teams and
// /paperProgress by that colliding id alone would let one teacher's hub
// rename, re-roster or Delete-All a colleague's teams, and both teachers
// would write one shared paperProgress doc.
// =====================================================================

test('paperProgress: a teacher CANNOT read or write another teacher\'s owned doc', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/teacher-a__C01'), {
            classId: 'C01', teacherUid: 'teacher-a', students: ['S001'], weeks: {},
        });
    });
    const b = authed('teacher-b');
    await assertFails(getDoc(doc(b, 'paperProgress/teacher-a__C01')));
    await assertFails(setDoc(doc(b, 'paperProgress/teacher-a__C01'), { weeks: {} }));
});

test('paperProgress: the owner reads and writes their own doc', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertSucceeds(setDoc(doc(a, 'paperProgress/teacher-a__C01'), {
        classId: 'C01', teacherUid: 'teacher-a', students: [], weeks: {},
    }));
    await assertSucceeds(getDoc(doc(a, 'paperProgress/teacher-a__C01')));
});

test('paperProgress: a doc cannot be stamped with someone else\'s teacherUid', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertFails(setDoc(doc(a, 'paperProgress/teacher-a__C01'), {
        classId: 'C01', teacherUid: 'teacher-b', weeks: {},
    }));
});

test('paperProgress: LEGACY bare-classId docs stay reachable for migration', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/C01'), {
            classId: 'C01', students: ['S001'], weeks: {},
        });
    });
    const a = authed('teacher-a');
    await assertSucceeds(getDoc(doc(a, 'paperProgress/C01')));
});

// ─────────────────────────────────────────────────────────────────────────
// /paperProgress QUERIES.
//
// A single `allow read` for both verbs whose condition dereferences `docId`
// would break queries. A query has no document id, so `docId` is null and
// `docId.matches(...)` RAISES instead of returning false: every
// paperProgress query would be denied, for every teacher, including the ones
// already filtered by owner. Paper teams would vanish from the published
// standings and the paper_progress export would come out empty — both
// silently, because each caller catches and falls back to an empty list.
//
// Single-document reads would keep working, which is why the owner-keyed
// tests above cannot catch this.
// ─────────────────────────────────────────────────────────────────────────

const seedPP = async (docId, data) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/' + docId), data);
    });
};

test('paperProgress: a teacher CAN query their own logs', async () => {
    // The owner-scoped query, in one assertion.
    await seedTeacher('teacher-a');
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    const a = authed('teacher-a');
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.equal(snap.docs.length, 1, 'and the owned doc really comes back');
});

test('paperProgress: two owners, and each query returns only its own', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    const a = authed('teacher-a');
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.deepEqual(snap.docs.map((d) => d.id), ['teacher-a__C01']);
});

test('paperProgress: an UNFILTERED query is still refused', async () => {
    // Rules are not filters. The owner clause has to be in the query, or the
    // foreign document in the result set fails the whole read — which is
    // exactly the guard that keeps one teacher out of another's roster.
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    await assertFails(getDocs(collection(authed('teacher-a'), 'paperProgress')));
});

test('paperProgress: an administrator lists every teacher\'s logs, and still writes only their own', async () => {
    await seedTeacher('admin', { isAdmin: true });
    await seedTeacher('teacher-a');
    await seedPP('admin__C01', { classId: 'C01', teacherUid: 'admin', weeks: {} });
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: { 1: { S001: { att: true } } } });
    await seedPP('C07', { classId: 'C07', weeks: {} });   // a legacy log without an owner
    const admin = authed('admin');
    const all = await assertSucceeds(getDocs(collection(admin, 'paperProgress')));
    assert.deepEqual(all.docs.map((d) => d.id).sort(), ['C07', 'admin__C01', 'teacher-a__C01']);
    // The app that asks for the account's own logs alone gets them as before.
    const own = await assertSucceeds(getDocs(query(collection(admin, 'paperProgress'), where('teacherUid', '==', 'admin'))));
    assert.deepEqual(own.docs.map((d) => d.id), ['admin__C01']);
    await assertFails(setDoc(doc(admin, 'paperProgress/teacher-a__C01'), { weeks: {} }, { merge: true }));
});

test('paperProgress: a teacher cannot query for someone else\'s logs', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    await assertFails(getDocs(query(
        collection(authed('teacher-a'), 'paperProgress'),
        where('teacherUid', '==', 'teacher-b'))));
});

test('paperProgress: a non-teacher cannot query it at all', async () => {
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    await assertFails(getDocs(query(
        collection(authed('student-1'), 'paperProgress'),
        where('teacherUid', '==', 'teacher-a'))));
    await assertFails(getDocs(query(
        collection(unauth(), 'paperProgress'),
        where('teacherUid', '==', 'teacher-a'))));
});

test('paperProgress: an unstamped legacy doc is not listable, only readable', async () => {
    // Stated so the trade-off is visible rather than discovered: a legacy doc
    // with no teacherUid has no owner to check on a query, so it stays out of
    // query results. It is still reachable by id, which is the path the hub's
    // loader uses to adopt it, and the adoption stamps it.
    await seedTeacher('teacher-a');
    await seedPP('C01', { classId: 'C01', weeks: {} });
    const a = authed('teacher-a');
    await assertSucceeds(getDoc(doc(a, 'paperProgress/C01')));
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.equal(snap.docs.length, 0);
});
