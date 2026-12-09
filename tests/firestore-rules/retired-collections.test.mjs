/**
 * Firestore rules: the retired `messages` and `sessionControl`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, addDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-retired-collections');

test('messages: retired collection falls through to default deny for everyone', async () => {
    // The dashboard now delivers group messages via `hints`; the old
    // `messages` collection has no rules block, so nothing may touch it.
    await assertFails(addDoc(collection(authed('student-uid'), 'messages'),
        { groupId: 'team-1', text: 'from teacher' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(addDoc(collection(authed('teacher-1'), 'messages'),
        { groupId: 'team-1', text: 'from teacher' }));
    await assertFails(getDocs(collection(authed('teacher-1'), 'messages')));
});

// =====================================================================
// sessionControl — RETIRED legacy collection (js/session-lock.js's old
// 6-char-code session model, consolidated onto classSessions). Its match
// block was removed from firestore.rules, so it must fall through to the
// default deny for everyone: the old rule's world-read / any-auth-write
// must NOT quietly come back.
// =====================================================================

test('sessionControl (retired): reads and writes fall through to default deny', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessionControl/legacy-1'),
            { code: 'ABC123', state: 'active' });
    });
    await assertFails(getDoc(doc(unauth(), 'sessionControl/legacy-1')));
    await assertFails(getDoc(doc(authed('student-uid'), 'sessionControl/legacy-1')));
    await assertFails(setDoc(doc(authed('student-uid'), 'sessionControl/new-1'),
        { code: 'ZZZ999', state: 'active' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'sessionControl/new-2'),
        { code: 'ZZZ998', state: 'active' }));
});
