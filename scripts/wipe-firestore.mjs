#!/usr/bin/env node
/**
 * Wipe MARS-VET Firestore collections to give testers a clean start.
 *
 * Deletes every doc in the research / user / operational collections
 * listed in WIPE_COLLECTIONS below. By default it does NOT touch
 * `secureSettings` (so the teacher-activation PIN survives) or
 * `diagnosticQuizzes` (templates that an admin set up by hand).
 *
 * Firebase Auth users are NOT affected — that system is separate from
 * Firestore. After the wipe, the account holding the `admin` claim signs in
 * at teacher-login.html and is admin again, with no PIN (check that yours
 * holds it before the run: Actions > Admin claim). Everybody else sends the
 * PIN and waits for that admin's approval, former admins made in the hub
 * included.
 *
 * Authentication: gcloud's application-default sign-in, no key file
 * (docs/DEPLOY.md, "Admin scripts without a key file"). A key in
 * GOOGLE_APPLICATION_CREDENTIALS still works.
 *
 * The project is REQUIRED (--project=<id>, or FIREBASE_PROJECT_ID) and the
 * key must belong to it: there is no default, so a run never lands on the
 * live project by accident (scripts/project-guard.mjs).
 *
 * Usage:
 *   # Inspect what would be deleted, no writes:
 *   node scripts/wipe-firestore.mjs --project=<id> --dry-run
 *
 *   # Actually delete (requires the confirmation phrase):
 *   node scripts/wipe-firestore.mjs --project=<id> --confirm=wipe-it
 *
 *   # DEMO RESET — clears session / progress / team state so students see a
 *   # fresh, "unopened" set of classes, while PRESERVING teacher accounts (so
 *   # login still works), classes/schools, the teacher PIN, config/templates,
 *   # and the consents + deletionRequests compliance records:
 *   node scripts/wipe-firestore.mjs --project=<id> --preset=demo --dry-run
 *   node scripts/wipe-firestore.mjs --project=<id> --preset=demo --confirm=wipe-it
 *
 *   # Also wipe secureSettings (you'll need to re-run set-teacher-pin.mjs):
 *   node scripts/wipe-firestore.mjs --project=<id> --confirm=wipe-it --include-secure
 *
 *   # Wipe just one collection:
 *   node scripts/wipe-firestore.mjs --project=<id> --only=events --confirm=wipe-it
 *
 * The research archive survives every mode above: `researchArchive`, finished
 * studies' records written by scripts/import-research-archive.mjs, and
 * `researchStages`, how the hub's Admin tab lays them out. A --only= naming
 * either, or a path inside one, is refused. The script never deletes them;
 * `wipe-firebase.mjs --collections <name> --include-archive` does.
 */

// firebase-admin is loaded lazily so `node scripts/wipe-firestore.mjs`
// can print its usage message even on a machine that hasn't installed
// the package yet.

import { pathToFileURL } from 'node:url';
import { namedProject, adminCredential, describeCredential, exitOnGuardError } from './project-guard.mjs';

const CONFIRM_PHRASE = 'wipe-it';

// Never deleted here: a study's records are the historical record of data
// collected elsewhere, and a wipe of the platform must not take them with it.
// Their documents also have subcollections, which deleteCollection below
// does not reach. The stage layout goes with them: it is the owner's account
// of the research's stages, and a platform stage it lists (a pilot run here)
// outlives that pilot's data. wipe-firebase.mjs --include-archive deletes
// both, recursively.
export const ARCHIVE_COLLECTIONS = ['researchArchive', 'researchStages'];

/** The root collection a path names: its first non-empty segment. */
function rootOf(path) {
    // db.collection() ignores empty segments, so "researchArchive/" and
    // "/researchArchive" name it too, and "researchArchive/PX/tasks" is in it.
    return String(path).split('/').find((segment) => segment !== '');
}

/** True when a collection path names the archive or a path inside it. */
export function inArchive(path) {
    return ARCHIVE_COLLECTIONS.includes(rootOf(path));
}

// Default wipe set. Covers: research data, user accounts, operational logs,
// session state, and observability. Anything outside the list is left
// alone unless --include-secure is passed.
const WIPE_COLLECTIONS = [
    // Research data
    'sessions',
    'events',
    'conditions',
    'consents',
    'consentRecords',     // the consent choice of each account, cleared with the accounts
    'pretest_surveys',
    'posttest_surveys',
    'paper_micro_surveys',
    'diagnosticResults',
    'writingSubmissions',
    'gradingDecisions',
    // Class orchestration
    'classSessions',
    'interventions',
    'messages',
    'hints',
    'nudges',
    'help-requests',
    'pendingSubmissions',
    // Aggregates / metrics
    'aggregates',
    'team_metrics',
    'session_flags',
    'classLeaderboards',      // published PII-free class standings snapshots
    // Identity (admin will be recreated on next login)
    'users',
    'teachers',
    'students',
    'deletedStudents',        // removal tombstones (blocks removed sign-ins)
    'teams',
    'roleRotationHistory',
    'learnerProfiles',
    'schools',
    'classes',
    'pseudonymised_ids',
    'pseudonymised_ids_meta',
    // The claim each account holds on the S### it reserved. Kept while the
    // registry is wiped, a claim would hand its account an id that no longer
    // exists, which the next student could then be given too. (No
    // apostrophes in these comments: the unit tests read the list by quotes.)
    'studentIdClaims',
    // Absent, and absent in the dangerous direction. `questionnaires`
    // holds T1/T2/T3 (anxiety, WTC, cognitive load): the study's primary
    // dependent variables. Every row is keyed by the S### pseudonym that
    // `pseudonymised_ids` above mints - and that WAS on the list. So the
    // documented clean start deleted the registry and kept the responses,
    // leaving orphaned psychometric rows whose pseudonyms the next cohort
    // would be issued afresh: two children's answers under one id, in every
    // export, silently. The rest are participant data on the same argument.
    'questionnaires',
    'paperProgress',
    // Observer-coded process measures of the paper arm (team x station tallies).
    'observer_codes',
    'teamShares',
    'teamDecisions',
    'teamSeats',
    'teamDrafts',
    'teacherConditions',
    'teacherClasses',
    'customScenes',
    'erasureAudit',
    'erasureHeld',            // team reports held while an erasure can be cancelled
    // Observability + ops
    'client_errors',
    'deletionRequests',
];

const PRESERVED_BY_DEFAULT = [
    'secureSettings',     // teacher PIN hash; pass --include-secure to drop
    'diagnosticQuizzes',  // hand-authored CEFR templates
    'customScenarios',    // teacher-authored content overrides
    'settings',           // app-wide settings
    'sessionControl',     // teacher dashboard control surface
    // Declared rather than merely absent. A collection that appears in
    // firestore.rules but in NEITHER list is a bug, and a test now says so.
    'subjects',           // sector/subject registry, hand-authored
    'assets',             // uploaded scene art, referenced by customScenes
    // The two below: the records of finished studies, and how the Admin tab
    // lays them out. Only wipe-firebase --include-archive drops them.
    'researchArchive',
    'researchStages',
];

// --preset=demo : a "fresh demo" reset. Clears all session / progress / team /
// orchestration state so that, as a student, every demo class looks brand-new
// and unopened — WITHOUT touching anything needed to log in or to keep the
// classes themselves around, and without destroying compliance records.
//
// Deletes the transactional state below; preserves everything else
// (teachers, users, students, schools, classes, secureSettings,
// diagnosticQuizzes, customScenarios, settings, consents, deletionRequests).
const DEMO_RESET_COLLECTIONS = [
    // Research / progress data
    'sessions',
    'events',
    'conditions',
    'writingSubmissions',
    'gradingDecisions',
    'diagnosticResults',
    'pendingSubmissions',
    // Class orchestration & "opened" state (clearing the set makes classes
    // appear unopened: no live session, no lock/timer, no teams formed)
    'classSessions',
    'sessionControl',
    'interventions',
    'messages',
    'hints',
    'nudges',
    'help-requests',
    // Aggregates / metrics
    'aggregates',
    'team_metrics',
    'session_flags',
    'classLeaderboards',      // published standings reset with the sessions
    // Team formation & learner models (so students regroup / re-level fresh)
    'teams',
    'roleRotationHistory',
    'learnerProfiles',
    // The pseudonym registry deliberately does NOT appear here, though
    // it used to. The preset preserves `students`, `users` and `teachers` so
    // logins keep working, and a learner's S### is derived from that identity:
    // deleting the mapping while keeping the person re-mints a DIFFERENT id
    // for the same student on next join. That mattered because the preset also
    // preserves `consents` and `deletionRequests`, both of which are keyed by
    // pseudonym — so a pending erasure request filed against the old S001
    // would cascade onto whoever the new S001 turned out to be. Identity
    // survives a demo reset, so its pseudonym survives with it. Progress data
    // below is still cleared; "fresh" is delivered by dropping teams, roles
    // and learner models, not by reissuing identities.
    'questionnaires',
    'paperProgress',
    'observer_codes',         // progress data, like paperProgress
    'teamShares',
    'teamDecisions',
    'teamSeats',
    'teamDrafts',
    'teacherConditions',
    'teacherClasses',
    'customScenes',
    'erasureAudit',
    'erasureHeld',            // team reports held while an erasure can be cancelled
    // Observability
    'client_errors',
];

// What --preset=demo intentionally keeps (printed so the operator can verify
// before confirming). Login + class structure + config + compliance.
const DEMO_PRESERVED = [
    'teachers', 'users', 'students',          // identity → login keeps working
    'schools', 'classes',                     // demo classes still exist
    'secureSettings',                         // teacher PIN
    'diagnosticQuizzes', 'customScenarios', 'settings', // config / templates
    'consents', 'deletionRequests',           // GDPR / compliance records
    'consentRecords',                         // keeps a refusal in force for the account it belongs to
    // Both of the above are keyed by pseudonym, so the mapping that resolves
    // them has to survive too — see the note in DEMO_RESET_COLLECTIONS.
    'pseudonymised_ids', 'pseudonymised_ids_meta',
    'studentIdClaims',                        // ...and the claim each account holds on its id
    'researchArchive', 'researchStages',      // the research archive and its layout
];

// Pure selection of which collections to act on, given parsed args. Exported
// for offline unit testing (the live delete path needs real credentials).
export function selectCollections(args) {
    if (args.only !== null && args.only !== undefined) {
        // An EMPTY --only= used to be falsy here and fall through to the
        // full WIPE_COLLECTIONS wipe. A wrapper passing the name through a shell
        // variable that happened to be unset turned "clear one collection"
        // into "clear the study".
        const name = String(args.only).trim();
        if (!name) {
            console.error('--only= requires a collection name; refusing to fall back to a full wipe.');
            process.exit(2);
        }
        if (inArchive(name)) {
            console.error(`${name} is in the research archive, which wipe-firestore never deletes. To delete ` +
                `it deliberately: wipe-firebase.mjs --collections ${rootOf(name)} --include-archive` +
                '.');
            process.exit(2);
        }
        return { collections: [name], preserved: [] };
    }
    if (args.preset === 'demo') {
        return { collections: [...DEMO_RESET_COLLECTIONS], preserved: [...DEMO_PRESERVED] };
    }
    const collections = [...WIPE_COLLECTIONS];
    if (args.includeSecure) collections.push('secureSettings');
    const preserved = PRESERVED_BY_DEFAULT.filter(
        (c) => !(args.includeSecure && c === 'secureSettings')
    );
    return { collections, preserved };
}

export function parseArgs(argv) {
    const args = { dryRun: false, confirm: null, includeSecure: false, only: null, preset: null, project: null };
    for (const a of argv.slice(2)) {
        if (a === '--dry-run') args.dryRun = true;
        else if (a.startsWith('--confirm=')) args.confirm = a.slice('--confirm='.length);
        else if (a === '--include-secure') args.includeSecure = true;
        else if (a === '--include-archive') {
            console.error('wipe-firestore never deletes the research archive; ' +
                `wipe-firebase.mjs --collections ${ARCHIVE_COLLECTIONS.join(',')} --include-archive does` +
                '.');
            process.exit(2);
        }
        else if (a.startsWith('--only=')) args.only = a.slice('--only='.length);
        else if (a.startsWith('--preset=')) args.preset = a.slice('--preset='.length);
        else if (a.startsWith('--project=')) args.project = a.slice('--project='.length);
        else {
            console.error(`unknown argument: ${a}`);
            process.exit(2);
        }
    }
    if (args.preset && args.preset !== 'demo') {
        console.error(`unknown preset: ${args.preset} (only "demo" is supported)`);
        process.exit(2);
    }
    if (args.preset && args.only) {
        console.error('--preset and --only are mutually exclusive');
        process.exit(2);
    }
    return args;
}

// A document in a kept collection that holds a wiped collection's data goes
// with it. settings/conditionAssignments is the older copy of the classes'
// research arms, which the hub still writes beside teacherConditions and reads
// for a teacher with no arms of their own: left behind, it gave a new class the
// arm that an earlier class of the same name had before the wipe.
const COPY_OF = { teacherConditions: 'settings/conditionAssignments' };

async function copyOf(db, name) {
    if (!Object.hasOwn(COPY_OF, name)) return null;
    const ref = db.doc(COPY_OF[name]);
    return (await ref.get()).exists ? ref : null;
}

export async function deleteCollection(db, name, batchSize = 500) {
    let total = 0;
    while (true) {
        const snap = await db.collection(name).limit(batchSize).get();
        if (snap.empty) break;
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        total += snap.size;
        if (snap.size < batchSize) break;
    }
    const copy = await copyOf(db, name);
    if (copy) { await copy.delete(); total += 1; }
    return total;
}

export async function countCollection(db, name) {
    // Lightweight count: pull ids only. For very large collections the id pull is
    // still cheaper than full doc reads but you'll want the aggregation
    // count() query if available. Kept simple to avoid SDK-version pinning.
    const snap = await db.collection(name).select().get();
    return snap.size + (await copyOf(db, name) ? 1 : 0);
}

async function main() {
    const args = parseArgs(process.argv);
    let PROJECT_ID;
    try { PROJECT_ID = namedProject(process.argv.slice(2), process.env); } catch (e) { exitOnGuardError(e); }

    if (!args.dryRun && args.confirm !== CONFIRM_PHRASE) {
        console.error(
`This script will permanently delete data from the Firestore project
"${PROJECT_ID}". To proceed, re-run with:

  --dry-run                   (preview, no writes)
  --confirm=${CONFIRM_PHRASE}        (actually delete)

For a fresh-demo reset (keeps login, classes, PIN, config, compliance):
  --preset=demo --dry-run            (preview)
  --preset=demo --confirm=${CONFIRM_PHRASE}

For a wipe that also removes the teacher PIN hash:
  --confirm=${CONFIRM_PHRASE} --include-secure

For a single collection only:
  --confirm=${CONFIRM_PHRASE} --only=<collection-name>

The research archive (${ARCHIVE_COLLECTIONS.join(', ')}) is kept by all of these;
only wipe-firebase.mjs --include-archive deletes it.
`);
        process.exit(2);
    }

    // A key file, if one is set, must belong to the project named above;
    // with none, the run signs in through gcloud (scripts/project-guard.mjs).
    let cred;
    try { cred = adminCredential(process.env.GOOGLE_APPLICATION_CREDENTIALS, PROJECT_ID); } catch (e) { exitOnGuardError(e); }
    console.log(describeCredential(cred, PROJECT_ID));

    let initializeApp, applicationDefault, getFirestore;
    try {
        ({ initializeApp, applicationDefault } = await import('firebase-admin/app'));
        ({ getFirestore } = await import('firebase-admin/firestore'));
    } catch (err) {
        console.error(
`firebase-admin is not installed in the current Node module search path.

  cd scripts && npm ci
  node scripts/wipe-firestore.mjs --project=<id> --dry-run
`);
        process.exit(2);
    }

    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
    const db = getFirestore();

    const { collections, preserved } = selectCollections(args);

    console.log(`Project: ${PROJECT_ID}`);
    console.log(`Mode:    ${args.dryRun ? 'DRY-RUN (no deletes)' : 'LIVE (will delete)'}`);
    if (args.preset === 'demo') {
        console.log('Preset:  demo (fresh-demo reset — login + classes + compliance preserved)');
    }
    if (args.includeSecure) {
        console.log('Note:    --include-secure was passed. The teacher PIN hash WILL BE DELETED.');
        console.log('         Re-run scripts/set-teacher-pin.mjs after this finishes.');
    }
    console.log('');

    let grandTotal = 0;
    // A per-collection error used to be logged and forgotten: the total
    // counted only what worked and the process still exited 0, so a wipe that
    // half-failed read as a clean one. The operator then goes live on a
    // database they believe is empty.
    const failures = [];
    for (const name of collections) {
        try {
            if (args.dryRun) {
                const n = await countCollection(db, name);
                console.log(`  ${name.padEnd(30)} ${String(n).padStart(6)} doc(s) would be deleted`);
                grandTotal += n;
            } else {
                const n = await deleteCollection(db, name);
                console.log(`  ${name.padEnd(30)} ${String(n).padStart(6)} doc(s) deleted`);
                grandTotal += n;
            }
        } catch (err) {
            failures.push({ name, message: err.message });
            console.error(`  ${name.padEnd(30)} ERROR: ${err.message}`);
        }
    }
    console.log('');
    console.log(`Total: ${grandTotal} doc(s) ${args.dryRun ? 'would be' : 'were'} deleted across ${collections.length - failures.length} of ${collections.length} collection(s).`);

    if (!args.only && preserved.length) {
        console.log('');
        console.log('Preserved (NOT touched):');
        for (const name of preserved) {
            console.log(`  ${name}`);
        }
    }

    if (!args.dryRun && !args.includeSecure) {
        console.log('');
        console.log('Admin recovery: sign in to teacher-login.html with the admin email +');
        console.log('password. The app will show the PIN activation screen. Enter the PIN');
        console.log('that was set via scripts/set-teacher-pin.mjs and you become admin again.');
    }
    if (!args.dryRun && args.includeSecure) {
        console.log('');
        console.log('NEXT STEP: re-run scripts/set-teacher-pin.mjs and paste the new hash');
        console.log('into Firebase Console -> secureSettings/teacherActivation. Without that,');
        console.log('teacher activation will fail.');
    }

    // Say so loudly, and exit non-zero, so a wrapper or a CI step cannot treat
    // a half-finished wipe as a finished one.
    if (failures.length) {
        console.error('');
        console.error(`INCOMPLETE: ${failures.length} collection(s) failed and still hold data:`);
        for (const f of failures) console.error(`  ${f.name} — ${f.message}`);
        console.error('Re-run before treating this database as clean.');
        process.exitCode = 1;
    }
}

// Only run the wipe when executed directly — importing the module (e.g. from
// a unit test exercising selectCollections/parseArgs) must NOT trigger deletes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
