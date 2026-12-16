/**
 * Firestore rules: `session_flags`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { useRulesTestEnv, authed, seedTeacher, seedIsolationFixtures, TEACHER_A, TEACHER_B } from './helpers.mjs';

useRulesTestEnv('demo-rules-session-flags');

// =====================================================================
// settings / aggregates / session_flags — teacher-console-only writes.
// All three are written only from hub.html (the student app never writes them);
// `settings` is world-readable app config, so an anonymous student write
// would poison config / research-condition assignment for the whole cohort.
// EXCEPTION: settings/conditionAssignments (the research-arm pin, which
// also carries the assigning teacher's email) is teacher-only readable —
// students learn their arm exclusively via their team doc.
// =====================================================================

test('session_flags: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'session_flags/sess-1'),
        { flagged: true }));
});

test('session_flags: only the active session owner or an admin may write', async () => {
    await seedIsolationFixtures();
    const owner = doc(authed(TEACHER_A), 'session_flags/sess-a');
    const other = doc(authed(TEACHER_B), 'session_flags/sess-a');
    const flags = { ar_technical_issue: true, used_backup_paper: null };
    await assertFails(setDoc(other, flags));
    await assertSucceeds(setDoc(owner, flags, { merge: true }));
    await assertFails(setDoc(other, { used_backup_paper: true }, { merge: true }));
    await assertFails(deleteDoc(other));
    await assertSucceeds(setDoc(owner, { used_backup_paper: true }, { merge: true }));
    await seedTeacher(TEACHER_A, { activated: false });
    await assertFails(setDoc(owner, flags));
    await assertSucceeds(deleteDoc(doc(authed('admin-uid'), 'session_flags/sess-a')));
});

test('session_flags: only an admin may flag an unstamped or missing session', async () => {
    await seedIsolationFixtures();
    for (const path of ['session_flags/sess-legacy', 'session_flags/missing']) {
        await assertFails(setDoc(doc(authed(TEACHER_A), path), { flagged: true }));
        await assertSucceeds(setDoc(doc(authed('admin-uid'), path), { flagged: true }));
    }
});
