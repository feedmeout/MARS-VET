/**
 * The designated admin (the `admin` custom claim) is admin from either door.
 *
 * Signing in on the student page once wrote a students record on the admin's
 * account, and the teacher login then refused it: "Your account is already
 * registered as a student". Now the student login writes no record for the
 * admin and sends a sign-in made there on to the teacher login, which
 * activates the admin with no PIN, and the teacher login never refuses the
 * admin as a student. A wipe of the live project keeps the admin's account.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { authTargets, parseArgs } from '../../scripts/wipe-firebase.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

test('--keep-admin keeps every account holding the admin claim, and only those', () => {
    const users = [
        { uid: 'owner', customClaims: { admin: true } },
        { uid: 's1' },
        { uid: 's2', customClaims: { admin: false } },
        { uid: 's3', customClaims: { admin: 'true' } },
    ];
    assert.deepEqual(authTargets(users, { keepAdmin: true }), { uids: ['s1', 's2', 's3'], kept: 1 });
    assert.deepEqual(authTargets(users), { uids: ['owner', 's1', 's2', 's3'], kept: 0 },
        'without the flag every account goes, as before');
    assert.equal(parseArgs(['--all', '--keep-admin']).keepAdmin, true);
    assert.equal(parseArgs(['--all']).keepAdmin, false);
});

test('the Wipe live data workflow always keeps the admin, acts on ar-vet only, and is a dry run unless confirmed', () => {
    const wf = yaml.load(read('.github/workflows/wipe-live-data.yml'));
    assert.deepEqual(Object.keys(wf.on), ['workflow_dispatch'], 'run by hand only');
    const step = wf.jobs.wipe.steps.find((s) => /wipe-firebase\.mjs/.test(s.run || ''));
    assert.ok(step, 'the wipe step runs wipe-firebase.mjs');
    assert.match(step.run, /^set -- --project ar-vet --all --keep-admin$/m);
    assert.equal(step.env.FIREBASE_PROJECT_ID, 'ar-vet');
    assert.match(step.run, /if \[ -n "\$WIPE_CONFIRM" \]; then set -- "\$@" "--confirm=\$WIPE_CONFIRM"; fi/);
    assert.equal(wf.on.workflow_dispatch.inputs.confirm.default, '');
    assert.equal(wf.on.workflow_dispatch.inputs.include_archive.default, false);
});

test('the teacher login never refuses the designated admin as a student', () => {
    const src = read('ar-app/js/pages/teacher-login/login.js');
    const admin = src.indexOf('if (isDesignatedAdmin) {\n                await dropOwnStudentRecord(currentUser.uid);');
    const refusal = src.indexOf("tT('teacher.alert.studentAccount'");
    assert.ok(admin > 0, 'the PIN step has an admin branch before the student check');
    assert.ok(refusal > admin, 'the student refusal sits in the non-admin branch');
    assert.match(src, /\} else if \(await enterAsDesignatedAdmin\(user\)\) \{/,
        'a signed-in admin is activated and sent to the hub before the PIN screen');
    const fn = src.slice(src.indexOf('async function enterAsDesignatedAdmin'));
    assert.match(fn.slice(0, 1200), /MARSVET_isDesignatedAdmin\(db, user\)/, 'the claim is asked of the rules');
    assert.match(fn.slice(0, 1200), /activateTeacher\(user\.uid/);
});

test('the student login writes no students record for the designated admin', () => {
    const src = read('ar-app/js/pages/student-login/login.js');
    const handler = src.slice(src.indexOf('auth.onAuthStateChanged'));
    const check = handler.indexOf('MARSVET_isDesignatedAdmin(db, user)');
    const upsert = handler.indexOf("db.collection('students').doc(user.uid).set(payload");
    assert.ok(check > 0 && upsert > check, 'the admin check runs before the students upsert');
    assert.match(handler.slice(check, upsert),
        /if \(signInStarted\) window\.location\.replace\('teacher-login\.html'\);\s*else showTeacherNotice\(user\.email \|\| ''\);\s*return;/,
        'a sign-in here goes on to the teacher login; an open session on a shared device gets the notice');
    const google = src.slice(src.indexOf('async function handleGoogleLogin'));
    const gCheck = google.indexOf('MARSVET_isDesignatedAdmin(db, result.user)');
    const gWrite = google.indexOf("db.collection('students').doc(result.user.uid).set(gPayload");
    assert.ok(gCheck > 0 && gWrite > gCheck, 'the Google sign-in checks for the admin before its students write');
});
