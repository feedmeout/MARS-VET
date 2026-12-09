/**
 * The designated admin is the account holding the `admin` custom claim.
 *
 * isDesignatedAdmin() in firestore.rules checks
 * request.auth.token.get('admin', false) == true. Only the Admin SDK sets a
 * custom claim (scripts/set-admin-claim.mjs, run by the "Admin claim"
 * workflow), so the rules name no address, and admin moves to another account
 * without a rules deploy. Pinned here:
 *
 *   - the claim opens what only the designated admin may: the research
 *     archive and its layout, the activation PIN, and the bootstrap of its own
 *     teacher doc (activated and isAdmin, as teacher-login.html's
 *     activateTeacher and the hub's isAdmin stamp write them);
 *   - nothing else counts: an e-mail address, verified or not, an anonymous
 *     session, a claim that is not the boolean true, or a field the account
 *     writes on its own teacher doc;
 *   - an admin the owner promoted (the teachers-doc isAdmin flag) keeps the
 *     admin rights isExistingAdmin() gives, but not the designated admin's.
 *
 * Run via:  cd tests && npm run test:rules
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
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

const OWNER_EMAIL = 'owner@example.org';

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-admin-claim',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'secureSettings/teacherActivation'), { pinHash: 'a'.repeat(64) });
        await setDoc(doc(db, 'researchArchive/TEST'), { schemaVersion: 1 });
        await setDoc(doc(db, 'teachers/promoted'), { activated: true, isAdmin: true });
        await setDoc(doc(db, 'teachers/plain'), { activated: true, name: 'Plain', email: 'g@example.org' });
        // A teacher whose own doc carries admin-sounding fields (seeded: the
        // rules refuse writing them, below).
        await setDoc(doc(db, 'teachers/self-flagged'), { activated: true, admin: true, isDesignatedAdmin: true });
    });
});

const as = (uid, token) => testEnv.authenticatedContext(uid, token).firestore();
const owner = (uid = 'owner') => as(uid, { email: OWNER_EMAIL, email_verified: true, admin: true });

// Accounts that are not the designated admin, the owner's address included.
const NOT_ADMIN = {
    'a verified account with the owner\'s address': () => as('v-addr', { email: OWNER_EMAIL, email_verified: true }),
    'an unverified account with the owner\'s address': () => as('u-addr', { email: OWNER_EMAIL, email_verified: false }),
    'an anonymous session': () => as('anon', { firebase: { sign_in_provider: 'anonymous' } }),
    'a claim of "true" as a string': () => as('str-claim', { email: 'a@example.org', email_verified: true, admin: 'true' }),
    'a claim of 1': () => as('num-claim', { email: 'b@example.org', email_verified: true, admin: 1 }),
    'a claim of false': () => as('false-claim', { email: 'c@example.org', email_verified: true, admin: false }),
    'an isAdmin claim': () => as('other-claim', { email: 'd@example.org', email_verified: true, isAdmin: true }),
    'a teacher whose own doc says admin': () => as('self-flagged', { email: 'e@example.org', email_verified: true }),
    'an admin the owner promoted': () => as('promoted', { email: 'f@example.org', email_verified: true }),
};

// teacher-login.html handlePinSubmit's profile, then activateTeacher's merge.
const bootstrap = (email) => ({
    name: 'Owner', email, activated: true, activatedAt: serverTimestamp(), role: 'teacher',
});

test('the claim reads the research archive and the activation PIN', async () => {
    await assertSucceeds(getDoc(doc(owner(), 'researchArchive/TEST')));
    await assertSucceeds(getDoc(doc(owner(), 'secureSettings/teacherActivation')));
});

test('the claim bootstraps its own teacher doc, with no PIN, and the hub stamps isAdmin', async () => {
    const db = owner();
    await assertSucceeds(setDoc(doc(db, 'teachers/owner'), bootstrap(OWNER_EMAIL), { merge: true }));
    // hub.html: the designated admin's doc not yet stamped.
    await assertSucceeds(updateDoc(doc(db, 'teachers/owner'), { isAdmin: true }));
});

test('the claim decides, not the address: any e-mail with the claim is the designated admin', async () => {
    const db = as('moved', { email: 'someone-else@example.org', email_verified: true, admin: true });
    await assertSucceeds(getDoc(doc(db, 'researchArchive/TEST')));
    await assertSucceeds(setDoc(doc(db, 'teachers/moved'), bootstrap('someone-else@example.org'), { merge: true }));
});

for (const [who, client] of Object.entries(NOT_ADMIN)) {
    test(`${who} is not the designated admin`, async () => {
        await assertFails(getDoc(doc(client(), 'researchArchive/TEST')));
    });
}

test('no account without the claim bootstraps itself as admin or activated', async () => {
    for (const [uid, email, verified] of [['v-addr', OWNER_EMAIL, true], ['u-addr', OWNER_EMAIL, false]]) {
        const db = as(uid, { email, email_verified: verified });
        await assertFails(setDoc(doc(db, `teachers/${uid}`), bootstrap(email), { merge: true }));
        await assertFails(setDoc(doc(db, `teachers/${uid}`), { name: 'x', email, isAdmin: true }, { merge: true }));
        await assertFails(getDoc(doc(db, 'secureSettings/teacherActivation')));
    }
    const anon = as('anon', { firebase: { sign_in_provider: 'anonymous' } });
    await assertFails(setDoc(doc(anon, 'teachers/anon'), { activated: true, isAdmin: true }, { merge: true }));
});

test('a teacher cannot write an admin field onto their own doc, and one there counts for nothing', async () => {
    const plain = as('plain', { email: 'g@example.org', email_verified: true });
    await assertFails(updateDoc(doc(plain, 'teachers/plain'), { admin: true }));
    await assertFails(updateDoc(doc(plain, 'teachers/plain'), { isDesignatedAdmin: true }));
    await assertFails(updateDoc(doc(plain, 'teachers/plain'), { isAdmin: true }));
    // An ordinary self-write still goes through (the hub's school field).
    await assertSucceeds(updateDoc(doc(plain, 'teachers/plain'), { school: 'A school' }));
    const flagged = as('self-flagged', { email: 'e@example.org', email_verified: true });
    await assertFails(getDoc(doc(flagged, 'secureSettings/teacherActivation')));
    await assertFails(getDoc(doc(flagged, 'researchArchive/TEST')));
});

test('an admin the owner promoted keeps the rights of the isAdmin flag', async () => {
    // isExistingAdmin(): the PIN hash is readable, the archive is not.
    const db = as('promoted', { email: 'f@example.org', email_verified: true });
    await assertSucceeds(getDoc(doc(db, 'secureSettings/teacherActivation')));
    await assertFails(getDoc(doc(db, 'researchArchive/TEST')));
});
