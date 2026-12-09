/**
 * teachers/{uid}: the school and the two research pseudonyms a teacher's
 * own profile carries are type- and size-checked.
 *
 * Owner decision (30 October 2026): "School level: a School field on the
 * teacher profile." The hub's header lets a teacher set their school; it is
 * stored on their own doc as `school` (as typed — the doc is self-or-admin
 * readable, and only the SCH# pseudonym is ever exported), with the
 * pseudonym the hub reserves for it (`pseudonymousSchoolId`), beside the
 * teacher's own (`pseudonymousTeacherId`, stamped since the teacher level of
 * the export was filled).
 *
 * The teachers rule had no key restriction, so the fields needed no new key;
 * what it lacked was any bound on them. Now: a string of at most 120
 * characters for the school, SCH#/TCH# for the pseudonyms; absent is fine.
 * The existing locks (no self-granted isAdmin or activated) are untouched,
 * and an admin's own update rule is not narrowed.
 *
 * Fails against the unmodified tree: 2 of 6 (the two refusal cases; the
 * rule accepted any value).
 *
 * Run via:  cd tests && npm run test:rules
 *
 * --test-concurrency=1 IS REQUIRED — see the note in
 * student-readable-secrets.test.mjs.
 */

import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-test',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${T}`),
            { name: 'Ms Teacher', email: 't@school.gr', uid: T, activated: true });
        await setDoc(doc(ctx.firestore(), `teachers/${ADMIN}`), { activated: true, isAdmin: true });
    });
});

const T = 'teacher-uid';
const ADMIN = 'admin-uid';
const as = (uid) => testEnv.authenticatedContext(uid).firestore();

test('a teacher sets their school and its pseudonym, as the hub writes them', async () => {
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`),
        { school: '1ο ΕΠΑΛ Αθηνών', pseudonymousSchoolId: 'SCH1' }, { merge: true }));
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`),
        { pseudonymousTeacherId: 'TCH3' }, { merge: true }));
});

test('a long free-text school, or a non-string one, is refused', async () => {
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), { school: 'x'.repeat(121) }, { merge: true }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), { school: { name: 'nested' } }, { merge: true }));
});

test('a malformed pseudonym is refused', async () => {
    for (const bad of [{ pseudonymousSchoolId: 'Athens' }, { pseudonymousSchoolId: 'SCH' },
        { pseudonymousTeacherId: 'TCH-1' }, { pseudonymousTeacherId: 7 }]) {
        await assertFails(setDoc(doc(as(T), `teachers/${T}`), bad, { merge: true }), JSON.stringify(bad));
    }
});

test('registration with a school is still a plain self-create', async () => {
    // By a verified account, under its sign-in e-mail (teacher-gating.test.mjs).
    const NEW = 'new-teacher-uid';
    const db = testEnv.authenticatedContext(NEW, { email: 'n@school.gr', email_verified: true }).firestore();
    await assertSucceeds(setDoc(doc(db, `teachers/${NEW}`),
        { name: 'New', email: 'n@school.gr', uid: NEW, activated: false, school: 'ΕΠΑΛ Πάτρας' }));
});

test('the self-promotion locks still hold beside the new fields', async () => {
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), { school: 'ΕΠΑΛ', isAdmin: true }, { merge: true }));
});

test('an admin\'s approve path is not narrowed', async () => {
    await assertSucceeds(updateDoc(doc(as(ADMIN), `teachers/${T}`), { activated: true, approvedBy: ADMIN }));
});
