/**
 * Firestore rules: `erasureAudit`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-erasure-audit');

// =====================================================================
// erasureAudit — processor-only write, admin-only read. The audit is the log
// that makes a malicious erasure request recoverable during the grace
// window, so no client may forge or tamper with it.
// =====================================================================

test('erasureAudit: no client may write (only the Admin-SDK processor does)', async () => {
    await assertFails(setDoc(doc(authed('learner-uid'), 'erasureAudit/req-1'),
        { requestId: 'req-1', status: 'marked' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'erasureAudit/req-1'),
        { requestId: 'req-1', status: 'marked' }));
});

test('erasureAudit: non-admin cannot read; admin can read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'erasureAudit/req-1'),
            { requestId: 'req-1', pseudonym: 'P-12345', status: 'marked' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { isAdmin: true });
    });
    await assertFails(getDoc(doc(authed('learner-uid'), 'erasureAudit/req-1')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'erasureAudit/req-1')));
});
