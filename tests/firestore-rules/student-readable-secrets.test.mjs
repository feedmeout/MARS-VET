/**
 * Two collections a rostered student could read, and one field that
 * should never have been on a student-readable doc.
 *
 * The fix narrowed secureSettings from `request.auth != null` to
 * isNonAnonymousAccount(), on the stated reasoning that students are
 * anonymous. THAT PREMISE IS FALSE. A rostered student holds a real
 * credential: student-login.html mints them with signInWithEmailAndPassword /
 * createUserWithEmailAndPassword / GoogleAuthProvider, index.html admits a
 * session only on `user && !user.isAnonymous`, and the /teams rule authorises
 * students by `request.auth.token.email` — a claim an anonymous token does not
 * carry. So the predicate was true for the entire cohort and the activation
 * PIN hash was still served to every student device in the school.
 *
 * The distinguishing fact is a students/{uid} doc: every student-login path
 * writes one (student-login.html:701, :952, :1059, js/session-join.js:221),
 * and a teacher who is activating has neither that nor yet a teachers doc.
 *
 * The exclusion is NOT a boundary and the rule says so: email/password sign-up
 * is open, so anyone can register a second account holding no students doc. It
 * removes the automatic exposure on the device every student already signs into.
 * Closing it properly means never serving the hash — see the note in the rule.
 *
 * client_errors was `request.auth != null`, which covers `list`, so a student
 * could dump the whole crash log: message, stack, userAgent, LA sessionId and
 * the crashing page's full href — and every AR round trip carries `role` and
 * `condition` in the scene-viewer query string. The only reader in the tree is
 * the teacher dashboard; reads are the admin's and those of the teacher a
 * report names (client-errors.test.mjs).
 *
 * Run via:  cd tests && npm run test:rules
 *
 * Or against an already-running emulator:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     node --test --test-concurrency=1 tests/firestore-rules/*.test.mjs
 *
 * --test-concurrency=1 IS REQUIRED, and the npm script now passes it. Every
 * file here talks to ONE emulator database, and three of them clear it in
 * beforeEach; run in parallel they wipe each other's fixtures mid-test and
 * different assertions fail on every run. Two clearing files had been getting
 * away with it on timing alone — adding a third made it bite, with failures
 * landing in the OTHER files (a seeded admin doc vanishing under
 * `secureSettings: admin teacher CAN write`), which is exactly how long a
 * fixture-clearing race can hide.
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
import { doc, setDoc, getDoc, getDocs, collection, addDoc, query, where } from 'firebase/firestore';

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
beforeEach(async () => { await testEnv.clearFirestore(); });

/**
 * THE STUDENT THE STUDY ACTUALLY HAS: a real email/password credential and a
 * students/{uid} doc. The existing `authed()` helper models the credential but
 * not the doc, and `anonymous()` models a session the app stopped issuing —
 * neither would have caught the finding.
 */
async function student(uid = 'stud-1') {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `students/${uid}`),
            { name: 'A Student', email: uid + '@school.gr' });
    });
    return testEnv.authenticatedContext(uid, { email: uid + '@school.gr', email_verified: true })
        .firestore();
}

/** A teacher part-way through activation: a real credential and nothing else. */
function activating(uid = 'new-teacher') {
    return testEnv.authenticatedContext(uid, { email: uid + '@school.gr', email_verified: true })
        .firestore();
}

async function teacher(uid = 'teach-1', data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), { activated: true, ...data });
    });
    return testEnv.authenticatedContext(uid).firestore();
}

async function seedPin() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'e3b0c44298fc1c149afbf4c8996fb924' });
    });
}

// ── secureSettings ───────────────────────────────────────────────────────────

test('a rostered student CANNOT read the activation PIN hash', async () => {
    await seedPin();
    const s = await student();
    await assertFails(getDoc(doc(s, 'secureSettings/teacherActivation')));
});

test('nor list the collection to find whatever else is in it', async () => {
    // `read` covers `list`, so the whole collection went with the one doc —
    // including any future operational secret put there.
    await seedPin();
    const s = await student();
    await assertFails(getDocs(collection(s, 'secureSettings')));
});

test('a teacher part-way through activation can NOT read it, and needs not', async () => {
    // The constraint that once ruled out isTeacher() was verifyTeacherPin(),
    // which read the hash in the browser before anyone had approved the
    // caller. The PIN is checked IN THE RULES now: the activation request
    // carries a proof the teachers/{uid} rule recomputes from this doc with a
    // rules-context get(), which reads what the caller cannot.
    // teacher-activation-pin.test.mjs holds the activation itself.
    await seedPin();
    await assertFails(getDoc(doc(activating(), 'secureSettings/teacherActivation')));
});

test('nor can an activated teacher; only an admin reads it', async () => {
    await seedPin();
    const t = await teacher();
    await assertFails(getDoc(doc(t, 'secureSettings/teacherActivation')));
});

test('the student still cannot write it, and neither can the new teacher', async () => {
    const s = await student();
    await assertFails(setDoc(doc(s, 'secureSettings/teacherActivation'), { pinHash: 'x' }));
    await assertFails(setDoc(doc(activating(), 'secureSettings/teacherActivation'), { pinHash: 'x' }));
});

test('a student who somehow read it still cannot activate themselves', async () => {
    // Kept next to the disclosure so the severity is not overstated: knowing
    // the PIN buys an activation REQUEST, not activation.
    const s = await student('promoter');
    await assertFails(setDoc(doc(s, 'teachers/promoter'),
        { activated: true, email: 'promoter@school.gr' }));
});

// ── client_errors ────────────────────────────────────────────────────────────

async function seedError() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'client_errors/e1'), {
            message: 'NotAllowedError',
            url: 'https://x/scene-viewer.html?scenario=s1&location=0&lang=el'
                + '&role=critic&condition=AR_ASYMMETRIC',
            sessionId: 'la-session-9', timestamp: '2026-01-01T00:00:00Z', teacherUid: 'teach-1',
        });
    });
}

test('a student CANNOT read a crash report from another device', async () => {
    await seedError();
    const s = await student();
    await assertFails(getDoc(doc(s, 'client_errors/e1')));
});

test('nor list the log, which is how role and arm leaked', async () => {
    await seedError();
    const s = await student();
    await assertFails(getDocs(collection(s, 'client_errors')));
});

test('the teacher dashboard, the only reader in the tree, still can, for its own teacher', async () => {
    await seedError();
    const t = await teacher();
    await assertSucceeds(getDocs(query(collection(t, 'client_errors'), where('teacherUid', '==', 'teach-1'))));
    await assertFails(getDocs(collection(t, 'client_errors')));
});

test('and a student can still FILE one — reporting must not need a teacher', async () => {
    // The whole point of the collection: a student device hits an error and
    // says so. Narrowing read must not have narrowed create. A device that is
    // not signed in yet keeps the report in its buffer (js/error-reporting.js)
    // and files it once the page has a user, so create needs one.
    const s = await student();
    await assertSucceeds(addDoc(collection(s, 'client_errors'), {
        message: 'boom', url: 'https://x/index.html', timestamp: '2026-01-01T00:00:00Z',
        errorType: 'Error', language: 'el', appVersion: '1', sessionId: 'x', userAgent: 'ua',
    }));
    await assertFails(addDoc(collection(testEnv.unauthenticatedContext().firestore(),
        'client_errors'), {
        message: 'boom', url: 'https://x/index.html', timestamp: '2026-01-01T00:00:00Z',
    }));
});
