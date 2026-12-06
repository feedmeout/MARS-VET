#!/usr/bin/env node
/**
 * Delete Firebase AUTH accounts for teacher-removed students, freeing
 * their emails for re-registration.
 *
 * WHY THE SCRIPT EXISTS: the hub's Students tab removes a student by writing a
 * `deletedStudents/{uid}` tombstone and deleting the roster doc — but the
 * browser SDK cannot delete OTHER users' Firebase Auth accounts, so the
 * account itself survives. Creating a new account with that email then
 * fails with "The email you entered is already registered", and signing in
 * hits the tombstone block. The script is the missing final step: it deletes
 * the Auth users behind the tombstones with the Admin SDK. A NEW registration
 * afterwards gets a fresh uid, which no tombstone matches, so the email
 * works again immediately. The tombstones are kept — they only block the
 * OLD uid, and they remain the audit record of the removal.
 *
 * Authentication:
 *   Requires a service-account JSON keyfile via GOOGLE_APPLICATION_CREDENTIALS
 *   (same as the other scripts in scripts/).
 *
 * Usage (the project is REQUIRED and the key must belong to it; a live run
 * repeats it as --confirm=<id> — scripts/project-guard.mjs):
 *   # DRY RUN (default) — list the Auth accounts that WOULD be deleted:
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/sa.json node scripts/purge-auth-accounts.mjs --project=<id>
 *
 *   # Delete the Auth accounts of ALL tombstoned (removed) students:
 *   ... node scripts/purge-auth-accounts.mjs --project=<id> --confirm=<id>
 *
 *   # Just one specific email (must be tombstoned, unless --force):
 *   ... node scripts/purge-auth-accounts.mjs --project=<id> --email student@example.org --confirm=<id>
 *
 * A TEACHER'S ACCOUNT IS NEVER DELETED. Any activated teacher can write a
 * tombstone for any uid, so a tombstone alone cannot be trusted to name a
 * student: every uid with a teachers/{uid} document is skipped, --force
 * included.
 */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { namedProject, adminCredential, describeCredential, confirmedLive, exitOnGuardError } from './project-guard.mjs';
// The script took `--email addr` while its siblings in scripts/
// (wipe-firestore, set-teacher-pin) take `--flag=value`. Typing the sibling
// form here left onlyEmail null, which does not error - it silently means
// "every tombstoned student", so one habitual keystroke turned "delete one
// account" into "delete all of them", irreversibly. Both forms are accepted
// now, and anything unrecognised stops the run rather than widening it.
const ARGS = process.argv.slice(2);
const force = ARGS.includes('--force');
let PROJECT_ID, confirm, cred;
try {
    PROJECT_ID = namedProject(ARGS, process.env);
    // A key file, if set, must belong to it; with none, gcloud's sign-in is used.
    cred = adminCredential(process.env.GOOGLE_APPLICATION_CREDENTIALS, PROJECT_ID);
    // A bare --confirm (from shell history, say) no longer deletes anything:
    // the confirmation names the project it confirms.
    confirm = confirmedLive(ARGS, PROJECT_ID);
} catch (e) { exitOnGuardError(e); }

function readEmailFlag(argv) {
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--email') return (argv[i + 1] || '').trim().toLowerCase();
        if (a.startsWith('--email=')) return a.slice('--email='.length).trim().toLowerCase();
    }
    return null;
}
const onlyEmail = readEmailFlag(ARGS);

for (let i = 0; i < ARGS.length; i++) {
    const a = ARGS[i];
    if (a === '--force' || a.startsWith('--email=') || a.startsWith('--confirm=') || a.startsWith('--project=')) continue;
    if (a === '--email' || a === '--project') { i++; continue; }   // its value is the next token
    console.error(`unknown argument: ${a}`);
    console.error('Usage: node scripts/purge-auth-accounts.mjs --project=<id> [--email=<addr>] [--confirm=<id>] [--force]');
    process.exit(2);
}
// An --email flag that produced nothing is a typo, not an instruction to
// delete everything.
if (ARGS.some((a) => a === '--email' || a.startsWith('--email=')) && !onlyEmail) {
    console.error('--email was given with no address; refusing to fall back to every tombstoned account.');
    process.exit(2);
}

console.log(describeCredential(cred, PROJECT_ID));
initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const db = getFirestore();
const auth = getAuth();

async function main() {
    // Collect the target accounts: every tombstone's uid + email.
    const snap = await db.collection('deletedStudents').get();
    const tombstones = snap.docs.map((d) => ({
        uid: d.id,
        email: ((d.data() || {}).email || '').toLowerCase(),
        name: (d.data() || {}).name || '',
    }));

    let targets = tombstones;
    if (onlyEmail) {
        targets = tombstones.filter((t) => t.email === onlyEmail);
        if (!targets.length) {
            if (!force) {
                console.error(`No deletedStudents tombstone carries ${onlyEmail}.`);
                console.error('If you are sure this Auth account should go, rerun with --force.');
                process.exit(1);
            }
            // --force: resolve the account directly by email.
            try {
                const user = await auth.getUserByEmail(onlyEmail);
                targets = [{ uid: user.uid, email: onlyEmail, name: user.displayName || '' }];
            } catch (e) {
                console.error(`No Firebase Auth account exists for ${onlyEmail}. Nothing to do.`);
                process.exit(1);
            }
        }
    }

    // Never a teacher's account. A tombstone is written by any activated
    // teacher for any uid, so without this a teacher could tombstone another
    // teacher, or the admin, and the next purge deleted their login.
    const teacherUids = new Set();
    for (const t of targets) {
        if ((await db.collection('teachers').doc(t.uid).get()).exists) teacherUids.add(t.uid);
    }
    if (teacherUids.size) {
        console.warn(`Skipping ${teacherUids.size} account(s) that belong to a teacher: ${[...teacherUids].join(', ')}`);
        console.warn('A tombstone on a teacher account is not a student removal; review those tombstones in the hub.');
        targets = targets.filter((t) => !teacherUids.has(t.uid));
    }

    if (!targets.length) {
        console.log('No removed students found — nothing to do.');
        return;
    }

    console.log(`${confirm ? 'Deleting' : 'DRY RUN — would delete'} ${targets.length} Auth account(s):`);
    let deleted = 0, missing = 0, failed = 0;
    for (const t of targets) {
        const label = `${t.email || '(no email)'}  uid=${t.uid}  ${t.name}`;
        if (!confirm) { console.log('  would delete:', label); continue; }
        try {
            await auth.deleteUser(t.uid);
            deleted++;
            console.log('  deleted:', label);
        } catch (e) {
            if (e && e.code === 'auth/user-not-found') {
                missing++; // already gone — fine, the email is free
                console.log('  already gone:', label);
            } else {
                failed++;
                console.error('  FAILED:', label, '—', e.message || e);
            }
        }
    }
    if (confirm) {
        console.log('----');
        console.log(`deleted=${deleted} already-gone=${missing} failed=${failed}`);
        console.log('Freed emails can register again immediately (new uid, no tombstone match).');
    } else {
        console.log('----');
        console.log('Nothing was changed. Rerun with --confirm to apply.');
    }
    if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
