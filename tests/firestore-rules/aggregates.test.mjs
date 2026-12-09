/**
 * Firestore rules: `aggregates`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { useRulesTestEnv, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-aggregates');

// =====================================================================
// settings / aggregates / session_flags — teacher-console-only writes.
// All three are written only from hub.html (the student app never writes them);
// `settings` is world-readable app config, so an anonymous student write
// would poison config / research-condition assignment for the whole cohort.
// EXCEPTION: settings/conditionAssignments (the research-arm pin, which
// also carries the assigning teacher's email) is teacher-only readable —
// students learn their arm exclusively via their team doc.
// =====================================================================

test('aggregates: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'aggregates/global'),
        { totalSessions: 9999 }));
});

test('aggregates: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'aggregates/global'),
        { totalSessions: 12 }));
});
