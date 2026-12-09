/**
 * Firestore rules: `secureSettings`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-secure-settings');

// =====================================================================
// secureSettings — the teacher activation PIN hash MUST NOT leak
// =====================================================================

test('secureSettings: unauth client CANNOT read teacherActivation hash', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(unauth(), 'secureSettings/teacherActivation')));
});

test('secureSettings: a NON-ANONYMOUS account can neither read nor write it', async () => {
    // The PIN is checked IN THE RULES now (the teachers/{uid} activation
    // request carries a proof the rule recomputes from this doc), so no
    // browser needs the hash. Serving it to every real credential let anyone
    // who registered an account reverse a numeric PIN offline.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(authed('alice'), 'secureSettings/teacherActivation')));
    await assertFails(setDoc(doc(authed('alice'), 'secureSettings/teacherActivation'),
        { pinHash: 'tampered' }));
    await seedTeacher('admin-pin', { isAdmin: true });
    await assertSucceeds(getDoc(doc(authed('admin-pin'), 'secureSettings/teacherActivation')));
});

test('an ANONYMOUS student CANNOT read the activation PIN hash', async () => {
    // The finding. The old rule was `request.auth != null` with a comment
    // claiming it kept hashes out of "unauth'd network traffic" — but the hash
    // was served to every signed-in device in the school, and a numeric PIN's
    // SHA-256 is reversed in seconds.
    //
    // "every student signs in anonymously", as the comment here used to say,
    // is FALSE: a rostered student holds a real email/password or Google
    // credential, so the isNonAnonymousAccount() narrowing did not actually move the
    // cohort out. The test is still a real boundary (an anonymous session must
    // never read it), but it was never the one that covered the students.
    // student-readable-secrets.test.mjs models the student the study has.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(anonymous(), 'secureSettings/teacherActivation')));
});

test('an anonymous student cannot write it either', async () => {
    await assertFails(setDoc(doc(anonymous(), 'secureSettings/teacherActivation'),
        { pinHash: 'tampered' }));
});

test('the PIN was never what activated a teacher', async () => {
    // Stated so the severity is not overstated, and pinned so it stays true.
    // teachers/{uid} already refuses a self-granted `activated`, so knowing the
    // PIN buys an activation REQUEST, not activation. The leak is disclosure
    // plus a social-engineering vector, not privilege escalation.
    await assertFails(setDoc(doc(authed('self-promoter'), 'teachers/self-promoter'),
        { activated: true, email: 'x@example.com' }));
});

test('secureSettings: admin teacher CAN write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertSucceeds(setDoc(doc(authed('admin-uid'), 'secureSettings/teacherActivation'),
        { pinHash: 'newhash' }));
});
