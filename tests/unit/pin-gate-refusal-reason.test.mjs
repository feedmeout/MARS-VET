/**
 * UPDATE: the PIN is now checked IN THE RULES. The page no longer reads
 * secureSettings at all; it sends activationProof with the activation request
 * and the teachers/{uid} rule accepts or refuses it (teacher-activation-pin
 * .test.mjs). The ordering this file pins still matters: the dual-role refusal
 * must come before the request, or a dual-role account reads "PIN not accepted"
 * for a refusal that was about the account. The rule refuses a dual-role
 * request itself, which is the premise checked at the end.
 *
 * The PIN screen blamed the network for a refusal it had already
 * decided on.
 *
 * The fix narrowed the secureSettings read to
 * `!exists(students/$(request.auth.uid))`, so the activation PIN hash stops
 * being served to the device every student is already signed into. The note
 * justifying it said "a teacher who is activating has neither that nor yet a
 * teachers doc". That sentence is false for one real person: someone who has
 * opened the STUDENT app on the same account. Every student-login path writes
 * students/{uid} (student-login.html :701 email/password, :952 sign-up, :1059
 * Google, js/session-join.js:221), and a teacher trying the pupil view, or
 * picking up a shared laptop, or following a class QR code, does exactly that.
 *
 * MEASURED against the emulator with the real rules:
 *
 *   clean account                              PIN hash readable
 *   + a students/{uid} doc                     permission-denied
 *   + ALSO registering as a teacher first      permission-denied
 *
 * The denial is CORRECT — the app does not allow dual-role accounts, on
 * purpose, and has said so in a clear sentence all along:
 *
 *   "This account is already registered as a student. Please use a different
 *    email to create a teacher account."
 *
 * The defect was that the sentence had become unreachable. The check that
 * produces it sat BELOW the PIN gate, so the denied read hit first,
 * verifyTeacherPin's catch turned it into 'error', and the teacher was told:
 *
 *   "Could not check the PIN. Check your connection and try again."
 *
 * Their connection was fine. Their PIN may have been correct. And the advice
 * was to do the one thing that could never work — try again — with the real
 * remedy sitting four lines further down the same function, unreached.
 *
 * MEASURED by driving the real page, three accounts through the real button:
 *
 *                                  before                         after
 *   clean + right PIN              pending screen                 pending screen
 *   clean + wrong PIN              "Incorrect PIN"                "Incorrect PIN"
 *   holds a students doc           "check your connection"        "already registered
 *                                                                  as a student"
 *
 * The fix is the ORDER and nothing else. The refusal, its wording, its
 * fail-open catch and its application to the designated admin are all
 * unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const TL = read('ar-app/teacher-login.html');
const RULES = read('firestore.rules');

/** A function body including its signature, brace-matched. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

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

test('the check applies to the designated admin too', () => {
    // It always has. If it were moved inside the !isDesignatedAdmin branch to
    // "keep the bootstrap simple", an admin could quietly create the dual-role
    // account the check refuses for everyone else.
    const fn = handler();
    const iStudent = fn.indexOf("db.collection('students').doc(currentUser.uid).get()");
    const iBranch = fn.indexOf('if (isDesignatedAdmin) {');
    assert.notEqual(iBranch, -1, 'the admin branch moved');
    assert.ok(iStudent < iBranch,
        'the dual-role refusal must sit outside — and above — the admin branch');
});

test('the request still reports its outcomes apart', () => {
    // The reason "error" was so misleading is that the other verdicts are
    // careful. Keep them careful: a rules refusal is 'denied' (wrong PIN or
    // none set — the rules cannot say which without revealing whether a PIN
    // exists), a dropped connection is WRITE_UNCONFIRMED, anything else false.
    const fn = body(TL, 'async function requestActivation(userId, userData, activationProof) {');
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
