/**
 * Firestore rules: `users`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-users');

// =====================================================================
// users — auth required to read, only self can write own doc
// =====================================================================

test('users: unauth client CANNOT read user profiles', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/alice'),
            { email: 'alice@example.com' });
    });
    await assertFails(getDoc(doc(unauth(), 'users/alice')));
});

test('users: a user CANNOT overwrite another user\'s profile', async () => {
    await assertFails(setDoc(
        doc(authed('alice'), 'users/bob'),
        { hijacked: true }
    ));
});

test('users: a user CAN write their own profile', async () => {
    await assertSucceeds(setDoc(
        doc(authed('alice'), 'users/alice'),
        { displayName: 'Alice' }
    ));
});

// =====================================================================
// /users. `read: if request.auth != null` is not a boundary here:
// every student signs in anonymously, so it was true for every session in the
// building. Preventive rather than a live leak — nothing writes the
// collection (createUserProfile / getUserProfile / updateRoleHistory have no
// callers) — but the rule was wrong and would have leaked the moment they
// were wired up.
// =====================================================================

test('users: an anonymous session CANNOT read another user\'s profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), {
            currentRole: 'navigator', currentTeam: 'Team Alpha',
        });
    });
    await assertFails(getDoc(doc(authed('student-b'), 'users/student-a')));
});

test('users: an unauthenticated client cannot read either', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'critic' });
    });
    await assertFails(getDoc(doc(unauth(), 'users/student-a')));
});

test('users: a user CAN still read their own profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'navigator' });
    });
    await assertSucceeds(getDoc(doc(authed('student-a'), 'users/student-a')));
});

test('users: a teacher CAN read any profile', async () => {
    // Kept open for the console, matching how every other privileged read in
    // the file is scoped. isTeacher() requires an ACTIVATED /teachers doc —
    // a bare authed('teacher-1') is not one, which is the whole point of that
    // helper and worth exercising here rather than assuming.
    await seedTeacher('teacher-users-86', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'navigator' });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-users-86'), 'users/student-a')));
});

test('users: a self-minted teachers doc does NOT unlock other profiles', async () => {
    // isTeacher() gates on ACTIVATION, not existence, because any anonymous
    // session can create its own teachers/{uid}. Pinned here so the new read
    // rule inherits that property rather than quietly widening it.
    await assertFails(getDoc(doc(authed('pretend-teacher'), 'users/student-a')));
});

test('users: writes are still self-only', async () => {
    // Unchanged by the fix, pinned so tightening the read did not loosen
    // anything else.
    await assertSucceeds(setDoc(doc(authed('student-a'), 'users/student-a'),
        { currentRole: 'recorder' }));
    await assertFails(setDoc(doc(authed('student-b'), 'users/student-a'),
        { currentRole: 'recorder' }));
});
