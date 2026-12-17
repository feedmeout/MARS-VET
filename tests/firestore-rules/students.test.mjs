/**
 * Firestore rules: `students` and `deletedStudents`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
// The hub's code moved into ar-app/js/pages/ (the CSP refuses inline script);
// readSource puts it back where its <script> tag stands.
import { readSource } from '../unit/page-source.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    updateDoc,
    arrayRemove,
    getDoc,
    getDocs,
    deleteDoc,
    collection,
    writeBatch,
    query,
    where,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, authed, authedEmail, seedTeacher } from './helpers.mjs';

const here = dirname(fileURLToPath(import.meta.url));

useRulesTestEnv('demo-rules-students');

// =====================================================================
// students + deletedStudents — the teacher-removal tombstone interlock
// =====================================================================
// A teacher Remove (hub Students tab) batches a deletedStudents/{uid}
// tombstone with the students/{uid} delete. From then on the student's
// still-signed-in session must NOT be able to resurrect its record (the
// login page upserts students/{uid} on every auth-state resolution — the
// bug that made Remove look like a no-op), and the student client must be
// able to read its OWN tombstone to learn it was removed. Restore =
// teacher deletes the tombstone.
// =====================================================================

async function seedTombstone(uid, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `deletedStudents/${uid}`), {
            uid, email: 'maria@school.gr', name: 'Maria', ...data,
        });
    });
}

test('students: a student CAN upsert their own record while NOT tombstoned (login-page upsert shape)', async () => {
    await assertSucceeds(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});

test('students: a TOMBSTONED student CANNOT re-create their record (the resurrection bug)', async () => {
    await seedTombstone('maria-uid');
    await assertFails(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});

test('students: teacher CAN delete a student record (the Remove path)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/maria-uid'),
            { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', teacherUids: [], lastSeen: new Date() });
    });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'students/maria-uid')));
});

test('deletedStudents: teacher CAN create and delete a tombstone (Remove / Restore)', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', deletedBy: 'teacher-1' }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/maria-uid'), { teacherUids: ['teacher-1'] });
    });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', email: 'maria@school.gr', name: 'Maria', deletedBy: 'teacher-1' }));
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid')));
});

test('students: only an admin can tombstone or delete a shared student', async () => {
    await seedTeacher('teacher-1');
    await seedTeacher('teacher-2');
    await seedTeacher('admin', { isAdmin: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/shared'), { teacherUids: ['teacher-1', 'teacher-2'] });
    });
    for (const uid of ['teacher-1', 'teacher-2']) {
        const db = authed(uid);
        await assertSucceeds(getDoc(doc(db, 'students/shared')));
        await assertFails(setDoc(doc(db, 'deletedStudents/shared'), { deletedBy: uid }, { merge: true }));
        await assertFails(deleteDoc(doc(db, 'students/shared')));
    }
    const admin = authed('admin');
    const batch = writeBatch(admin);
    batch.set(doc(admin, 'deletedStudents/shared'), { deletedBy: 'admin' });
    batch.delete(doc(admin, 'students/shared'));
    await assertSucceeds(batch.commit());
});

test('students: a missing ownership list is not an empty list for removal', async () => {
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/legacy'), { lastSeen: new Date() });
    });
    const db = authed('teacher-1');
    await assertFails(setDoc(doc(db, 'deletedStudents/legacy'), { deletedBy: 'teacher-1' }));
    await assertFails(deleteDoc(doc(db, 'students/legacy')));
});

test('students: a teacher can unlink only themselves and change nothing else', async () => {
    await seedTeacher('teacher-1');
    await seedTeacher('teacher-2', { activated: false });
    await seedTeacher('other');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/shared'),
            { name: 'Student', teacherUids: ['teacher-1', 'teacher-2', 'teacher-3'] });
    });
    const ref = doc(authed('teacher-1'), 'students/shared');
    await assertFails(updateDoc(doc(authed('teacher-2'), 'students/shared'), { teacherUids: arrayRemove('teacher-2') }));
    await assertFails(updateDoc(doc(authed('other'), 'students/shared'), { teacherUids: arrayRemove('other') }));
    await assertFails(updateDoc(ref, { teacherUids: arrayRemove('teacher-2') }));
    await assertFails(updateDoc(ref, { teacherUids: ['teacher-2'] }));
    await assertFails(updateDoc(ref, { teacherUids: ['teacher-2', 'other'] }));
    await assertFails(updateDoc(ref, { teacherUids: ['teacher-3', 'teacher-2'] }));
    await assertFails(updateDoc(ref, { teacherUids: arrayRemove('teacher-1'), name: 'Changed' }));
    await assertFails(setDoc(ref, { teacherUids: ['teacher-2', 'teacher-3'] }));
    await assertSucceeds(updateDoc(ref, { teacherUids: arrayRemove('teacher-1') }));
    await assertFails(deleteDoc(ref));
});

test('deletedStudents: teacher CAN re-tombstone an already-removed student (set-merge update — stale tab / 2nd teacher)', async () => {
    // hub Remove writes the tombstone with set(...,{merge:true}). Re-removing
    // an already-tombstoned student must be an idempotent UPDATE, not a create
    // the rule rejects — otherwise the whole Remove batch (incl. the students
    // delete) fails. The test pins the update permission the batch depends on.
    // The stale tab is the same teacher's: the students doc is already gone,
    // so the tombstone's own deletedBy decides who may re-write it.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', email: 'maria@school.gr', name: 'Maria', deletedBy: 'teacher-1' },
        { merge: true }));
    // A second teacher cannot take over another teacher's removal (their hub
    // never lists a student whose doc is gone, so no real flow needs it).
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', deletedBy: 'teacher-2' }, { merge: true }));
});

test('deletedStudents/students: a teacher removes only an owned or unclaimed student, never a teacher', async () => {
    // scripts/purge-auth-accounts.mjs deletes the Auth account behind every
    // tombstone, so a tombstone on a teacher's uid deleted that teacher's login.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'students/owned'), { uid: 'owned', teacherUids: ['teacher-1'] });
        await setDoc(doc(db, 'students/unclaimed'), { uid: 'unclaimed', teacherUids: [], lastSeen: new Date() });
        await setDoc(doc(db, 'students/theirs'), { uid: 'theirs', teacherUids: ['teacher-2'] });
    });
    const t1 = authed('teacher-1');
    await assertFails(setDoc(doc(t1, 'deletedStudents/teacher-2'), { uid: 'teacher-2', deletedBy: 'teacher-1' }));
    await assertFails(setDoc(doc(t1, 'deletedStudents/theirs'), { uid: 'theirs', deletedBy: 'teacher-1' }));
    await assertFails(deleteDoc(doc(t1, 'students/theirs')));
    // The hub's Remove batch, on an owned and on an unclaimed student.
    for (const uid of ['owned', 'unclaimed']) {
        const batch = writeBatch(t1);
        batch.set(doc(t1, `deletedStudents/${uid}`), { uid, deletedBy: 'teacher-1' }, { merge: true });
        batch.delete(doc(t1, `students/${uid}`));
        await assertSucceeds(batch.commit());
    }
    // Restore is the remover's; another teacher cannot undo it.
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'deletedStudents/owned')));
    await assertSucceeds(deleteDoc(doc(t1, 'deletedStudents/owned')));
});

// ── The tombstone list is scoped to the removing teacher ───────────
//
// The tombstones carry the SAME real names and email addresses that made
// /students teacher-scoped, so a bare `if isTeacher()` rule with an unfiltered
// hub list would show every teacher's Students -> Removed tab every other
// teacher's removed students, with Restore and Purge offered.

test('deletedStudents: a teacher CAN list their own tombstones', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    const q = query(collection(authed('teacher-1'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'));
    const snap = await assertSucceeds(getDocs(q));
    assert.equal(snap.size, 1);
});

test('deletedStudents: a teacher CANNOT list another teacher\'s tombstones', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-2', { activated: true });
    // Even asking for them by name is refused — rules are not filters, so the
    // whole query fails rather than returning a filtered set.
    const q = query(collection(authed('teacher-2'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'));
    await assertFails(getDocs(q));
});

test('deletedStudents: an UNSCOPED list is refused', async () => {
    // An unscoped list must fail closed, or the scoping is decorative.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(getDocs(collection(authed('teacher-2'), 'deletedStudents')));
});

test('deletedStudents: a tombstone with no owner is not listable — and cannot exist', async () => {
    // deletedBy is always stamped, so there is no unowned population. Pinned both ways: the rule refuses such a doc, and
    // (below) the writer still always stamps it. Note Firestore cannot match a
    // MISSING field against null, so a "legacy" query could never find one
    // regardless of what the rule allowed.
    await seedTombstone('legacy-uid');            // no deletedBy
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(getDocs(collection(authed('teacher-2'), 'deletedStudents')));
});

test('deletedStudents: the Remove path still stamps deletedBy', async () => {
    // The scoping is only as good as the field it reads. If a future edit drops
    // deletedBy from the write, every new tombstone becomes invisible in the
    // Removed tab — the test is the one that would say so.
    const hub = readSource(resolve(here, '..', '..', 'ar-app/hub.html'));
    const at = hub.indexOf("batch.set(db.collection('deletedStudents')");
    assert.ok(at > 0, 'the Remove batch is still there');
    assert.match(hub.slice(at, at + 500), /deletedBy: \(firebase\.auth\(\)\.currentUser \|\| \{\}\)\.uid \|\| null/);
});

test('deletedStudents: the student\'s own get still works — sign-in blocking depends on it', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await assertSucceeds(getDoc(doc(authedEmail('maria-uid', 'maria@school.gr'),
        'deletedStudents/maria-uid')));
});

test('deletedStudents: a student CAN read their OWN tombstone (how the client learns it was removed)', async () => {
    await seedTombstone('maria-uid');
    const snap = await assertSucceeds(getDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'deletedStudents/maria-uid')));
    assert.equal(snap.exists(), true);
});

test('deletedStudents: a student CANNOT read ANOTHER student\'s tombstone or list the collection', async () => {
    await seedTombstone('maria-uid');
    await assertFails(getDoc(doc(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents/maria-uid')));
    await assertFails(getDocs(collection(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents')));
});

test('deletedStudents: a student CANNOT create or delete tombstones (no self-unblock, no griefing)', async () => {
    await seedTombstone('maria-uid');
    // The tombstoned student cannot delete their own tombstone…
    await assertFails(deleteDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'deletedStudents/maria-uid')));
    // …and no student can tombstone a classmate.
    await assertFails(setDoc(doc(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents/petros-uid'),
        { uid: 'petros-uid' }));
});

test('deletedStudents: teacher CAN list tombstones (the "Removed students" restore section)', async () => {
    // The list is scoped to the teacher's own tombstones: the docs carry real
    // names and emails, so an unscoped list would show every teacher every
    // other teacher's removed students. The Removed tab shows only the
    // tombstones the teacher wrote, which is all the Restore and Purge
    // buttons beside them should ever act on.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    const snap = await assertSucceeds(getDocs(query(
        collection(authed('teacher-1'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'))));
    assert.equal(snap.size, 1);
});

test('students: after Restore (tombstone deleted) the student CAN re-create their record (self-heal)', async () => {
    await seedTombstone('maria-uid');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await deleteDoc(doc(ctx.firestore(), 'deletedStudents/maria-uid'));
    });
    await assertSucceeds(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});
