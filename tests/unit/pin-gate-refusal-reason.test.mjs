/**
 * The teacher PIN screen reports the dual-role refusal before it asks for the PIN.
 *
 * The PIN is checked IN THE RULES: the page does not read secureSettings at all; it
 * sends activationProof with the activation request and the teachers/{uid} rule accepts
 * or refuses it (teacher-activation-pin.test.mjs). The rule also refuses a dual-role
 * request itself, which is the premise checked at the end.
 *
 * The app does not allow dual-role accounts, on purpose, and says so in a clear
 * sentence:
 *
 *   "This account is already registered as a student. Please use a different email to
 *    create a teacher account."
 *
 * Every student-login path writes students/{uid} (student-login.html email/password,
 * sign-up and Google, js/session-join.js), and a teacher trying the pupil view, or
 * picking up a shared laptop, or following a class QR code, does exactly that. So the
 * dual-role check must come BEFORE the PIN request. Below the PIN gate, the denied
 * request would hit first, verifyTeacherPin's catch would turn it into 'error', and the
 * teacher would be told "Could not check the PIN. Check your connection and try again."
 * (their connection fine, their PIN perhaps correct, the advice to do the one thing that
 * can never work, with the real remedy four lines further down the same function).
 *
 *                                   expected
 *    clean + right PIN              pending screen
 *    clean + wrong PIN              "Incorrect PIN"
 *    holds a students doc           "already registered as a student"
 *
 * The ordering is what this file pins. The refusal, its wording and its fail-open catch
 * are unchanged. The designated admin (the `admin` claim) is the one exception: admin
 * from either door, never refused as a student, with the stray record removed instead.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const TL = read('ar-app/teacher-login.html');
const RULES = read('firestore.rules');

/** The PIN submit handler — the one function where the order matters. */
function handler() {
    const at = TL.indexOf('let isDesignatedAdmin = false;');
    assert.notEqual(at, -1, 'the PIN submit handler moved — re-point this test');
    // Everything from the admin predicate to the activation call.
    const end = TL.indexOf('const requested = await requestActivation(', at);
    assert.notEqual(end, -1, 'the activation call moved');
    return TL.slice(at, end);
}

test('the dual-role refusal is decided BEFORE the PIN is sent', () => {
    const fn = handler();
    const iStudent = fn.indexOf("db.collection('students').doc(currentUser.uid).get()");
    const iPin = fn.indexOf('await activationProofFor(pin, currentUser.uid)');
    assert.notEqual(iStudent, -1, 'the students/{uid} check is gone entirely');
    assert.notEqual(iPin, -1, 'the PIN check is gone entirely');
    assert.ok(iStudent < iPin,
        'the PIN read is denied for exactly this account, so asking first turns '
        + 'a clear refusal back into "check your connection"');
});

test('and it still returns, rather than falling through', () => {
    const fn = handler();
    const at = fn.indexOf("db.collection('students').doc(currentUser.uid).get()");
    const region = fn.slice(at, at + 600);
    assert.match(region, /if \(sdoc\.exists\) \{/);
    assert.match(region, /teacher\.alert\.studentAccount/,
        'the message key must be the existing one — this fix changes no wording');
    assert.match(region, /setLoading\('pin-btn', false\);\s*\n\s*return;/,
        'it must stop the flow and release the button');
});

test('a failed students read still fails OPEN', () => {
    // A transient read failure must not lock out a legitimate new teacher.
    // Unchanged by the fix, and worth holding: moving the block is exactly
    // the kind of edit that drops a catch.
    const fn = handler();
    const at = fn.indexOf("db.collection('students').doc(currentUser.uid).get()");
    const region = fn.slice(at, at + 700);
    assert.match(region, /catch \(e\) \{ \/\* read failed — don't hard-block on a transient error \*\/ \}/,
        'the fail-open catch is gone');
});

test('the designated admin is never refused as a student, and is not left dual-role', () => {
    // The owner signed in on the student page once and was then refused at the
    // teacher login with their own admin account. The admin is admin from
    // either door: the refusal is for everyone else, and for the admin the
    // stray students record is removed instead, so the account does not stay
    // dual-role (the reason the check once covered the admin too).
    const fn = handler();
    const iAdmin = fn.indexOf('if (isDesignatedAdmin) {\n                await dropOwnStudentRecord(currentUser.uid);\n            } else {');
    const iStudent = fn.indexOf("db.collection('students').doc(currentUser.uid).get()");
    assert.notEqual(iAdmin, -1, 'the admin branch of the student check moved');
    assert.ok(iAdmin < iStudent, 'the refusal sits in the branch for everyone but the admin');
    const drop = fnOf(TL, 'dropOwnStudentRecord');
    assert.match(drop, /db\.collection\('students'\)\.doc\(uid\)\.delete\(\)/);
});

test('the request still reports its outcomes apart', () => {
    // The reason "error" was so misleading is that the other verdicts are
    // careful. Keep them careful: a rules refusal is 'denied' (wrong PIN or
    // none set — the rules cannot say which without revealing whether a PIN
    // exists), a dropped connection is WRITE_UNCONFIRMED, anything else false.
    const fn = fnOf(TL, 'requestActivation');
    assert.match(fn, /activationProof: activationProof,/);
    assert.match(fn, /error\.code === 'permission-denied' \? 'denied' : false/);
    assert.match(fn, /WRITE_UNCONFIRMED/);
    assert.match(TL, /if \(requested === 'denied'\) \{\s*(\/\/[^\n]*\n\s*)*showAlert\(tT\('teacher\.alert\.pinRejected'/);
    // The page never reads the hash any more.
    assert.doesNotMatch(TL, /collection\('secureSettings'\)/);
});

// ── the premise, so a false premise fails loudly rather than quietly ────────

test('the rule really does deny on a students doc', () => {
    // The server side of the dual-role refusal moved with the PIN check: the
    // activation request itself is refused for an account holding a students
    // doc (it was the secureSettings read that denied such an account).
    const at = RULES.indexOf('function activationRequestOk() {');
    assert.notEqual(at, -1, 'the activation-request check moved');
    const rule = RULES.slice(at, RULES.indexOf('\n      }', at));
    assert.match(rule, /!exists\(\/databases\/\$\(database\)\/documents\/students\/\$\(request\.auth\.uid\)\)/,
        'the students-doc predicate is gone — re-read this file before relying on the order');
    // And secureSettings is admin-only now.
    const ss = RULES.slice(RULES.indexOf('match /secureSettings/{docId} {'));
    assert.match(ss.slice(0, 200), /allow read: if isExistingAdmin\(\) \|\| isDesignatedAdmin\(\);/);
});

test('every student sign-in path really does write a students doc', () => {
    // The premise that makes the refusal reachable at all. If a path stops
    // writing one, the lockout shrinks; if a new path starts, it grows.
    const SL = read('ar-app/student-login.html');
    const SJ = read('ar-app/js/session-join.js');
    const writes = (SL.match(/collection\('students'\)\.doc\([^)]*\)\.set\(/g) || []).length;
    assert.ok(writes >= 2,
        'student-login.html no longer upserts students/{uid} — re-check the premise');
    assert.match(SJ, /collection\('students'\)/,
        'session-join.js no longer touches students/{uid} — re-check the premise');
});
