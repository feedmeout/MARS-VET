#!/usr/bin/env node
/**
 * MARS-VET — Firebase wipe tool (Firestore data + Auth accounts).
 *
 * The pre-go-live "clean slate" reset, and a quick way to clear accumulated
 * test cruft (orphaned sessions, stray teams, a student account that got
 * activated as a teacher, etc.). Irreversible — there is no undo.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * SETUP (one-time)
 *   1. cd scripts && npm ci
 *   2. Sign in through gcloud, with no key file (docs/DEPLOY.md, "Admin
 *      scripts without a key file"). An existing key still works, with
 *      GOOGLE_APPLICATION_CREDENTIALS or --key; do not make a new one.
 *
 * USAGE
 *   # Dry run (DEFAULT — shows what WOULD be deleted, deletes nothing):
 *   node scripts/wipe-firebase.mjs --project <id> --firestore --auth
 *
 *   # Actually wipe everything (Firestore + every Auth user):
 *   node scripts/wipe-firebase.mjs --project <id> --all --confirm=<id>
 *
 *   # Wipe ONLY specific Firestore collections (e.g. clear sessions + the
 *   # teachers collection so a mis-activated student account is reset):
 *   node scripts/wipe-firebase.mjs --project <id> --collections classSessions,teachers --confirm=<id>
 *
 *   # Wipe ONLY Auth accounts (keep Firestore data):
 *   node scripts/wipe-firebase.mjs --project <id> --auth --confirm=<id>
 *
 * FLAGS
 *   --firestore            wipe ALL Firestore root collections (recursive)
 *   --collections a,b,c    wipe ONLY the named Firestore collections (recursive)
 *   --auth                 delete ALL Firebase Auth users
 *   --all                  shorthand for --firestore --auth
 *   --project <id>         REQUIRED, or FIREBASE_PROJECT_ID; there is no default,
 *                          and the key must belong to this project
 *   --confirm=<id>         perform the deletes (omit = dry run); repeats the
 *                          project id, so a confirmation names what it confirms
 *   --key <path>           service-account JSON (else GOOGLE_APPLICATION_CREDENTIALS)
 *   --include-archive      also delete the research archive (researchArchive
 *                          and researchStages), recursively; --firestore and
 *                          --all otherwise keep it, and --collections refuses
 *                          it or any path in it
 *   --keep-admin           with --auth: keep every account holding the `admin`
 *                          custom claim (scripts/set-admin-claim.mjs), so the
 *                          owner is not locked out. Refused, before anything is
 *                          deleted, when no account holds the claim. The "Wipe
 *                          live data" workflow always passes it.
 *
 * The research archive holds finished studies' records, written by
 * scripts/import-research-archive.mjs, and how the hub's Admin tab lays them
 * out. A clean slate for the platform keeps it.
 *
 * NOTE: wiping the `teachers` collection signs nobody out, but it DOES remove
 * teacher activation: every teacher sends the PIN again on teacher-login.html
 * and waits for an admin's approval. Only an account holding the `admin` claim
 * is admin again by itself, so check that yours does before the wipe.
 * ──────────────────────────────────────────────────────────────────────────
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flagValue, namedProject, adminCredential, describeCredential, confirmedLive, exitOnGuardError } from './project-guard.mjs';

// Root collections a wipe keeps unless --include-archive is passed: the
// records, and their layout (scripts/wipe-firestore.mjs keeps the same two).
export const ARCHIVE_COLLECTIONS = ['researchArchive', 'researchStages'];

/** True when a collection path names the archive or a path inside it. */
export function inArchive(path) {
    // db.collection() ignores empty segments, so "researchArchive/" and
    // "/researchArchive" name it too, and "researchArchive/PX/tasks" is in it.
    const first = String(path).split('/').find((segment) => segment !== '');
    return ARCHIVE_COLLECTIONS.includes(first);
}

// ── Parse args ────────────────────────────────────────────────────────────
// argv without node and the script path. Exported, with firestoreTargets
// below, for the unit tests; importing the module runs nothing.
export function parseArgs(argv) {
    const has = (f) => argv.includes(f);
    const val = (f) => { const i = argv.indexOf(f); return i !== -1 ? argv[i + 1] : null; };
    return {
        doFirestore: has('--firestore') || has('--all'),
        doAuth: has('--auth') || has('--all'),
        only: (val('--collections') || '').split(',').map(s => s.trim()).filter(Boolean),
        includeArchive: has('--include-archive'),
        keepAdmin: has('--keep-admin'),
        // The raw values; main() checks them through project-guard.mjs.
        confirm: flagValue(argv, '--confirm'),
        project: flagValue(argv, '--project'),
        key: val('--key') || process.env.GOOGLE_APPLICATION_CREDENTIALS || null,
    };
}

// Which root collections a Firestore wipe acts on, and which it keeps.
// `rootIds` are the project's root collections, used when --collections is
// not given. --collections naming the archive without --include-archive
// throws, so the refusal comes before anything is counted or deleted.
export function firestoreTargets(rootIds, { only = [], includeArchive = false } = {}) {
    if (only.length > 0) {
        const archived = only.filter(inArchive);
        if (archived.length && !includeArchive) {
            throw new Error(`${archived.join(', ')}: in the research archive, which a wipe keeps. ` +
                'To delete it, add --include-archive.');
        }
        return { targets: [...only], kept: [] };
    }
    const kept = includeArchive ? [] : rootIds.filter(inArchive);
    return { targets: rootIds.filter((id) => !kept.includes(id)), kept };
}

// Which Auth accounts a wipe deletes. With keepAdmin, an account holding the
// `admin` custom claim stays, and only how many is said, never which. When no
// account holds the claim it throws: the owner's would go with the rest. An
// admin made in the hub is one by their `teachers` document and holds none.
export function authTargets(users, { keepAdmin = false } = {}) {
    const uids = [];
    let kept = 0;
    for (const u of users) {
        if (keepAdmin && u.customClaims && u.customClaims.admin === true) kept++;
        else uids.push(u.uid);
    }
    if (keepAdmin && kept === 0 && uids.length > 0) {
        throw new Error('No account holds the admin claim, so --keep-admin would keep none and the owner\'s ' +
            'would be deleted too. Nothing was deleted. Grant the claim first (Actions > Admin claim), then run it again.');
    }
    return { uids, kept };
}

// Delete accounts, up to 1000 uids per call, and return how many were refused.
export async function deleteAccounts(auth, uids) {
    let failed = 0;
    for (let i = 0; i < uids.length; i += 1000) {
        const batch = uids.slice(i, i + 1000);
        const r = await auth.deleteUsers(batch);
        console.log(`  deleted ${r.successCount}, failed ${r.failureCount}`);
        // The workflow's log is public: the reason, never which account.
        r.errors.forEach(e => console.warn('  not deleted:', e.error.code || 'no reason given'));
        failed += r.failureCount;
    }
    return failed;
}

// What Firestore holds once a wipe of every collection is over: the archive it
// kept, and what is there again. A page of the app that is still open writes
// its lesson back while the wipe runs.
export async function leftAfterWipe(db, { includeArchive = false } = {}) {
    const { targets, kept } = firestoreTargets((await db.listCollections()).map((c) => c.id), { includeArchive });
    return { back: targets, kept };
}

// Why a run stopped. Firestore's own words after a delete that failed end in
// "The last delete failed with:" and nothing more; the code has the reason.
export function stopReason(err) {
    const text = String((err && err.message) || err).trim();
    const code = err && err.code;
    if (code === undefined) return text;
    return code === 8
        ? `${text} the free quota of the day is used up. Run it again after 10:00 Athens time, when the next one starts.`
        : `${text} (code ${code}). Run it again: what is left goes then.`;
}

async function main() {
    const argv = process.argv.slice(2);
    const opts = parseArgs(argv);
    const ONLY = opts.only;

    if (!opts.doFirestore && !opts.doAuth && ONLY.length === 0) {
        console.error('Nothing to do. Pass --firestore, --collections <a,b>, --auth, or --all.\n' +
            'Run with no --confirm first for a dry run. See the header of this file for usage.');
        process.exit(1);
    }
    try {
        firestoreTargets([], { only: ONLY, includeArchive: opts.includeArchive });
    } catch (e) {
        console.error(e.message);
        process.exit(1);
    }

    // ── Load firebase-admin (modular API — works in ESM and across v11–v13;
    //    the legacy `admin.credential` namespace isn't exposed via require()
    //    in current versions, which is what TypeError'd before). ───────────
    let initializeApp, cert, applicationDefault, getFirestore, getAuth;
    try {
        ({ initializeApp, cert, applicationDefault } = await import('firebase-admin/app'));
        ({ getFirestore } = await import('firebase-admin/firestore'));
        ({ getAuth } = await import('firebase-admin/auth'));
    } catch (e) {
        console.error('firebase-admin is not installed (or too old). Run:  cd scripts && npm ci');
        process.exit(1);
    }

    // ── Init with the service account ─────────────────────────────────────
    // The project is named every time and the key must belong to it; a live
    // run repeats it as --confirm=<id> (scripts/project-guard.mjs).
    // With no key file, the run signs in through gcloud (scripts/project-guard.mjs).
    let project, cred, live;
    try {
        project = namedProject(argv, process.env);
        cred = adminCredential(opts.key, project);
        live = confirmedLive(argv, project);
    } catch (e) { exitOnGuardError(e); }
    console.log(describeCredential(cred, project));
    initializeApp({ credential: cred.kind === 'key' ? cert(cred.serviceAccount) : applicationDefault(), projectId: project });

    const db = getFirestore();
    const auth = getAuth();
    const DRY = !live;
    const tag = DRY ? '[dry-run] would delete' : '[wipe] deleting';

    // ── Firestore ─────────────────────────────────────────────────────────
    async function wipeFirestore() {
        const rootIds = ONLY.length > 0 ? [] : (await db.listCollections()).map((c) => c.id); // all root collections
        const { targets, kept } = firestoreTargets(rootIds, { only: ONLY, includeArchive: opts.includeArchive });
        for (const id of kept) {
            console.log(`kept Firestore collection "${id}" (the research archive; --include-archive deletes it)`);
        }
        if (targets.length === 0) {
            console.log(kept.length ? 'Firestore: nothing to wipe besides the research archive.' : 'Firestore: no collections found.');
            return;
        }

        // Every reference first, so an invalid path stops the run before
        // anything is deleted.
        const refs = targets.map((id) => db.collection(id));
        for (const col of refs) {
            // Count first so the dry run is informative.
            let count = 0;
            try { count = (await col.count().get()).data().count; }
            catch (e) { count = (await col.limit(10000).get()).size; } // fallback if count() unsupported
            console.log(`${tag} Firestore collection "${col.id}" (~${count} docs, recursive)`);
            if (!DRY) {
                await db.recursiveDelete(col);
            }
        }
    }

    // ── Auth ──────────────────────────────────────────────────────────────
    async function listAccounts() {
        const users = [];
        let pageToken;
        do {
            const res = await auth.listUsers(1000, pageToken);
            res.users.forEach(u => users.push(u));
            pageToken = res.pageToken;
        } while (pageToken);
        return users;
    }
    async function wipeAuth() {
        const users = await listAccounts();
        const { uids, kept } = authTargets(users, { keepAdmin: opts.keepAdmin });

        if (opts.keepAdmin) console.log(`kept ${kept} Auth account(s) holding the admin claim`);
        console.log(`${tag} ${uids.length} Auth user account(s)`);
        return DRY ? 0 : deleteAccounts(auth, uids);
    }

    // ── Run ───────────────────────────────────────────────────────────────
    console.log(`\nProject: ${project}  ·  mode: ${DRY ? `DRY RUN (no deletes — add --confirm=${project})` : 'LIVE WIPE'}\n`);
    // The accounts are looked at first: a refusal comes before the data goes.
    if (opts.doAuth && opts.keepAdmin) authTargets(await listAccounts(), { keepAdmin: true });
    if (opts.doFirestore || ONLY.length > 0) await wipeFirestore();
    const failed = opts.doAuth ? await wipeAuth() : 0;
    if (failed > 0) {
        console.error(`\nWipe not complete: ${failed} account(s) were not deleted. Run it again.\n`);
        process.exit(1);
    }
    let holds = '';
    if (!DRY && opts.doFirestore && ONLY.length === 0) {
        const { back, kept } = await leftAfterWipe(db, { includeArchive: opts.includeArchive });
        if (back.length > 0) {
            console.error(`\nWipe not complete: Firestore holds ${back.join(', ')} again. A page of the app is still open ` +
                'somewhere and writes. Close it, then run it again.\n');
            process.exit(1);
        }
        holds = ` Firestore holds ${kept.length ? kept.join(' and ') : 'nothing'}.`;
    }
    console.log(`\n${DRY ? `Dry run complete — re-run with --confirm=${project} to actually delete.` : `Wipe complete.${holds}`}\n`);
    process.exit(0);
}

// Only run when executed directly; the unit tests import parseArgs and
// firestoreTargets without touching a project. Real paths on both sides, so a
// run through a symlinked folder still runs.
function runDirectly() {
    if (!process.argv[1]) return false;
    try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
    catch (e) { return false; }
}
if (runDirectly()) {
    main().catch(err => {
        console.error('\nWipe failed:', stopReason(err));
        process.exit(1);
    });
}
