/**
 * The teacher activation PIN, checked by the rules.
 *
 * teacher-login.html used to read secureSettings/teacherActivation and compare
 * an unsalted SHA-256 of a 4–12 digit PIN in the browser. Two holes:
 *   - any self-registered e-mail account could read the hash (sign-up is open)
 *     and reverse a numeric PIN offline in seconds;
 *   - the teachers/{uid} rule accepted activationRequested:true with no PIN at
 *     all, so the gate was client-side only.
 *
 * Now the request carries activationProof = SHA-256(pinHash + ':' + uid), hex,
 * and the rule recomputes it from the stored hash, which only an admin can
 * read. Pinned here, against the emulator:
 *   - the right proof is accepted, on the update path and the create path;
 *   - a wrong PIN, no proof, another account's proof, or no PIN configured at
 *     all is refused;
 *   - an account that holds a students/{uid} doc cannot request (the app
 *     refuses dual-role accounts; the old hash read enforced it server-side);
 *   - only the TRANSITION needs the proof: later self-writes on a doc already
 *     carrying activationRequested:true (Google sign-in's merge, the hub's
 *     pseudonym stamps) still go through;
 *   - the hash is readable by an admin only.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, serverTimestamp, deleteDoc } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const PIN = '48151623';
const PIN_HASH = sha256(PIN);
// What teacher-login.html activationProofFor(pin, uid) computes.
const proofFor = (pin, uid) => sha256(sha256(pin) + ':' + uid);

const T = 'new-teacher-uid';
// The account's sign-in e-mail: the request carries it, and the rules
// require it (teacher-gating.test.mjs).
const T_EMAIL = `${T}@school.gr`;
const OTHER = 'other-teacher-uid';
const ADMIN = 'admin-uid';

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
        const db = ctx.firestore();
        await setDoc(doc(db, 'secureSettings/teacherActivation'), { pinHash: PIN_HASH });
        await setDoc(doc(db, `teachers/${ADMIN}`), { activated: true, isAdmin: true });
        // A profile from an earlier sign-up (registration used to write one).
        await setDoc(doc(db, `teachers/${T}`), { name: 'New Teacher', email: T_EMAIL, uid: T, activated: false });
    });
});

// A real e-mail account, as teacher-login.html signs teachers in.
const as = (uid) => testEnv.authenticatedContext(uid, {
    email: `${uid}@school.gr`, email_verified: true, firebase: { sign_in_provider: 'password' },
}).firestore();

// The payload requestActivation() sends.
const request = (proof) => ({
    name: 'New Teacher', email: T_EMAIL,
    activationRequested: true, activationRequestedAt: serverTimestamp(),
    ...(proof === undefined ? {} : { activationProof: proof }),
    role: 'teacher',
});

test('the right PIN is accepted: update path (a profile exists already)', async () => {
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('the right PIN is accepted: create path (the request makes the profile)', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), `teachers/${T}`)));
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('a wrong PIN, no proof, or the raw hash is refused', async () => {
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(proofFor('00000000', T)), { merge: true }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(undefined), { merge: true }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(''), { merge: true }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(PIN_HASH), { merge: true }));
    // The rule compares lower-case hex, as the page sends it.
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T).toUpperCase()), { merge: true }));
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('a proof is bound to its account: another teacher\'s proof proves nothing', async () => {
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, OTHER)), { merge: true }));
});

test('with no PIN configured, nobody can request activation', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation')));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('an account that holds a students doc cannot request activation', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), `students/${T}`), { uid: T, role: 'student' }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('only the transition needs the PIN: later self-writes still go through', async () => {
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
    // Google sign-in's profile merge, then the hub's pseudonym stamp.
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`),
        { name: 'New Teacher', email: T_EMAIL, uid: T, createdAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), { pseudonymousTeacherId: 'TCH4' }, { merge: true }));
    // Re-sending the request while one is pending is not a new transition.
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(undefined), { merge: true }));
});

test('after a dismissal the teacher must prove the PIN again', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `teachers/${T}`),
        { activationRequested: false, activationProof: 'stale' }, { merge: true }));
    await assertFails(setDoc(doc(as(T), `teachers/${T}`), request(undefined), { merge: true }));
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
});

test('the admin still approves without any proof', async () => {
    await assertSucceeds(setDoc(doc(as(T), `teachers/${T}`), request(proofFor(PIN, T)), { merge: true }));
    await assertSucceeds(setDoc(doc(as(ADMIN), `teachers/${T}`),
        { activated: true, activationRequested: false, activatedAt: serverTimestamp() }, { merge: true }));
});

test('the PIN hash is readable by an admin only', async () => {
    await assertSucceeds(getDoc(doc(as(ADMIN), 'secureSettings/teacherActivation')));
    // A fresh e-mail account (sign-up is open), an activated teacher, a student.
    await assertFails(getDoc(doc(as(T), 'secureSettings/teacherActivation')));
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), `teachers/${OTHER}`), { activated: true }));
    await assertFails(getDoc(doc(as(OTHER), 'secureSettings/teacherActivation')));
    await assertFails(getDoc(doc(testEnv.authenticatedContext('anon-student').firestore(), 'secureSettings/teacherActivation')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'secureSettings/teacherActivation')));
});
