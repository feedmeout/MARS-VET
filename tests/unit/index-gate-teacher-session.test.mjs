/**
 * index.html's student login gate admitted any persisted non-anonymous
 * session, including a teacher's.
 *
 *     if (user && !user.isAnonymous) { ...deletedStudents tombstone read... allow(); }
 *
 * There was no check that the account is a STUDENT. On a shared device where a
 * teacher signed into the hub and did not log out — Firebase uses LOCAL
 * persistence, same origin — a student opening index.html from a fresh tab, a
 * PWA cold start, a bookmark or a QR code entered the app running as the
 * TEACHER's uid.
 *
 * The Me panel then showed the teacher's name and email as the student,
 * email-scoped roster reads ran as the teacher, and every auth-dependent write
 * was attributed to the teacher account. Silently, with nothing for the
 * student to notice.
 *
 * student-login.html has guarded exactly the teacher-session case all along — it reads
 * teachers/{uid}, and on an ACTIVATED doc shows a teacher notice instead of
 * proceeding. The index gate simply omitted it, which is why the bounce goes
 * to that page rather than inventing a second notice here.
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
const INDEX = read('ar-app/index.html');
const LOGIN = read('ar-app/student-login.html');
const RULES = read('firestore.rules');

// Code only — the fix quotes the old gate in its own comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real decision block, lifted from the gate and executed. Takes the two
 * Firestore reads' outcomes and reports which of the three settles ran.
 */
function decide({ tomb = null, teacher = null } = {}) {
    const start = INDEX.indexOf('Promise.all([');
    assert.notEqual(start, -1, 'the parallel read must still exist');
    const from = INDEX.indexOf(']).then(function (docs) {', start);
    assert.notEqual(from, -1);
    const end = INDEX.indexOf('}).catch(function () { settleAllow(); });', from);
    assert.notEqual(end, -1);
    const body = INDEX.slice(INDEX.indexOf('{', from) + 1, end);
    assert.ok(body.length > 150, 'the extracted decision must not be truncated');

    const calls = [];
    // eslint-disable-next-line no-new-func
    new Function('docs', 'settleRemoved', 'settleTeacher', 'settleAllow', body)(
        [tomb, teacher],
        () => calls.push('removed'),
        () => calls.push('teacher'),
        () => calls.push('allow'));
    assert.equal(calls.length, 1, `exactly one settle must run, got ${calls}`);
    return calls[0];
}

const doc = (data) => ({ exists: true, data: () => data });
const missing = { exists: false, data: () => ({}) };

test('an activated teacher is bounced, not admitted as a student', () => {
    // The finding.
    assert.equal(decide({ tomb: missing, teacher: doc({ activated: true }) }), 'teacher');
});

test('the OLD gate really did admit them — demonstrated', () => {
    const user = { isAnonymous: false, uid: 'teacher-uid' };
    let admitted = false;
    if (user && !user.isAnonymous) admitted = true;   // the whole check
    assert.equal(admitted, true, 'no teacher check existed at all');
});

test('an ordinary student is still let straight in', () => {
    // The fix must not cost a legitimate student their entry.
    assert.equal(decide({ tomb: missing, teacher: missing }), 'allow');
    assert.equal(decide({ tomb: null, teacher: null }), 'allow', 'or on a denied read');
});

test('a PENDING teacher application is not a teacher', () => {
    // Matches student-login's guard exactly: `activated` is the condition.
    // Someone who applied and was never approved is still a student here.
    assert.equal(decide({ tomb: missing, teacher: doc({ activated: false }) }), 'allow');
    assert.equal(decide({ tomb: missing, teacher: doc({}) }), 'allow');
});

test('a removal tombstone still wins over everything', () => {
    // A revoked account must be signed out, whatever else is true of it.
    assert.equal(decide({ tomb: doc({}), teacher: doc({ activated: true }) }), 'removed');
    assert.equal(decide({ tomb: doc({}), teacher: missing }), 'removed');
});

test('the teacher bounce does NOT sign the teacher out', () => {
    // Deliberate. The teacher's session is not the student's to end — they may
    // be mid-lesson on the hub in another tab — and student-login's notice
    // offers the choice explicitly. Contrast the removal path, where the
    // account is revoked and signing out is the point.
    const body = code(INDEX);
    const at = body.indexOf('var settleTeacher = function () {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('};', at));
    assert.ok(!/signOut/.test(fn), 'the teacher must stay signed in');
    assert.match(fn, /redirect\(\);/);
    assert.match(fn, /sessionStorage\.removeItem\('marsvet-entered'\)/,
        'and the entered flag must clear, or the next load skips the gate');

    const removed = body.slice(body.indexOf('var settleRemoved = function () {'));
    assert.match(removed.slice(0, 400), /signOut/, 'whereas a revoked account IS signed out');
});

test('it bounces to the page that already knows how to handle this', () => {
    // student-login shows a notice with explicit choices and keeps the student
    // login visible — a hard redirect to the hub was its own earlier bug.
    assert.match(code(INDEX), /window\.location\.replace\('student-login\.html'\)/);
    assert.match(LOGIN, /showTeacherNotice\(user\.email \|\| ''\)/);
    const at = LOGIN.indexOf("db.collection('teachers').doc(user.uid).get()");
    assert.notEqual(at, -1, 'the reference guard must still exist');
    assert.match(LOGIN.slice(at, at + 300), /teacherDoc\.exists && teacherDoc\.data\(\)\.activated/);
});

test('both reads run in parallel under the one fail-open budget', () => {
    // Sequencing them would double the worst-case wait before a student is
    // let in, on the exact path that already has a 3s budget.
    const body = code(INDEX);
    const at = body.indexOf('Promise.all([');
    assert.notEqual(at, -1);
    const block = body.slice(at, at + 700);
    assert.match(block, /collection\('deletedStudents'\)\.doc\(user\.uid\)\.get\(\)/);
    assert.match(block, /collection\('teachers'\)\.doc\(user\.uid\)\.get\(\)/);
    assert.match(body, /setTimeout\(settleAllow, 3000\);/);
    assert.ok(body.indexOf('setTimeout(settleAllow, 3000);') < at,
        'the budget must be armed before the reads');
});

test('a failing read cannot leave the student stranded', () => {
    // Each read catches to null, the whole chain catches, and the 3s timer is
    // still there behind both. A student must never be locked out.
    const body = code(INDEX);
    const at = body.indexOf('Promise.all([');
    // Wide enough to reach the trailing .catch — a 900-char window stopped
    // just short of it and failed on a correct chain.
    const block = body.slice(at, at + 1400);
    const catches = block.match(/\.catch\(function \(\) \{ return null; \}\)/g) || [];
    assert.equal(catches.length, 2, 'both reads degrade to null rather than rejecting');
    assert.match(block, /\}\)\.catch\(function \(\) \{ settleAllow\(\); \}\);/);
});

test('only one settle can ever run', () => {
    // tombDecided is the latch. Two settles would both allow() and redirect().
    const body = code(INDEX);
    for (const fn of ['settleAllow', 'settleRemoved', 'settleTeacher']) {
        const at = body.indexOf(`var ${fn} = function () {`);
        assert.notEqual(at, -1, `${fn} must exist`);
        assert.match(body.slice(at, at + 200), /if \(tombDecided\) return; tombDecided = true;/,
            `${fn} must take the latch`);
    }
});

test('reading teachers/{uid} needs no extra permission', () => {
    // `allow get` is self-or-admin, so the teacher who owns the session
    // always reads their own doc, and a student's read resolves to nothing.
    // If that ever narrowed, the gate's check would silently start failing open.
    const at = RULES.indexOf('match /teachers/{teacherId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('allow list', at));
    assert.match(block, /allow get: if request\.auth != null &&\s*\(request\.auth\.uid == teacherId \|\| isExistingAdmin\(\)\)/);
});

test('an anonymous session still bounces, as before', () => {
    // app.js signs in anonymously during init, so anonymous is not proof of
    // login — that check is what the fix builds on and must not disturb.
    assert.match(code(INDEX), /if \(user && !user\.isAnonymous\) \{/);
    assert.match(code(INDEX), /else \{ redirect\(\); \}/);
});
