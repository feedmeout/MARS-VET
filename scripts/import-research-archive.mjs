#!/usr/bin/env node
/**
 * Import a finished study into the research archive of the master platform:
 * researchArchive/{study} in Firebase project ar-vet. docs/RESEARCH_ARCHIVE.md.
 *
 * The study folder, its *_import_manifest.json and the CSV files it lists,
 * stays outside the repository: the data are never committed.
 *
 * USAGE, from the repository root with firebase-admin installed there
 * (npm install --no-save firebase-admin@^13.0.0):
 *
 *   Dry run, the default. Checks every file against the manifest and every
 *   row against the codebook and the study's protocol, then prints what would
 *   be written. With GOOGLE_APPLICATION_CREDENTIALS naming an ar-vet
 *   service-account key it also reads what the archive holds for the study
 *   now. It never writes.
 *     node scripts/import-research-archive.mjs "<study folder>"
 *
 *   Write, then read every document back and compare counts and hashes:
 *     node scripts/import-research-archive.mjs "<study folder>" --confirm=archive-px
 *
 *   Without a key file (gcloud's application-default credentials, best as
 *   the deploy service account by impersonation; scripts/project-guard.mjs):
 *     node scripts/import-research-archive.mjs "<study folder>" --keyless --confirm=archive-px
 *
 *   Against the Firestore emulator (no key, a demo- project):
 *     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/import-research-archive.mjs "<study folder>" --confirm=archive-px
 *
 * FLAGS
 *   --project <id>       ar-vet, the default; on the emulator a demo- project
 *                        (default demo-ar-vet). No other project is accepted.
 *   --confirm=<phrase>   archive-<study id in lower case>, e.g. archive-px
 *   --keyless            sign in to ar-vet through gcloud, with
 *                        GOOGLE_APPLICATION_CREDENTIALS unset: no key file
 *
 * Exit codes: 0 done; 1 the folder failed a check, or the read-back differs
 * from it; 2 a refused or malformed invocation. Nothing is written unless
 * every check passes, and nothing is ever deleted.
 */

import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, parseArgs, isInsideRepo } from './px-lib.mjs';
import {
    ARCHIVE_COLLECTION, ArchiveError, loadStudy, buildArchive, resolveArchiveTarget,
    checkKey, confirmPhrase, writeArchive, readArchive, compareReadBack,
} from './research-archive-lib.mjs';

const indent = (text, n) => text.split('\n').map((l) => ' '.repeat(n) + l).join('\n');

function when(ts) {
    if (ts && typeof ts.toDate === 'function') return ts.toDate().toISOString();
    return ts ? String(ts) : 'unknown';
}

async function connect(target) {
    // Credentials are explicit (a key, gcloud's application-default file with
    // --keyless, or none for the emulator), so the Google client libraries
    // have no reason to look for a metadata server.
    if (!process.env.METADATA_SERVER_DETECTION) process.env.METADATA_SERVER_DETECTION = 'none';
    let serviceAccount = null;
    if (target.mode === 'research' && target.credentialsPath) {
        const key = checkKey(target);
        if (!key.ok) throw new UsageError(`refusing: ${key.reason}`);
        serviceAccount = key.serviceAccount;
    }
    let appMod, fsMod;
    try {
        appMod = await import('firebase-admin/app');
        fsMod = await import('firebase-admin/firestore');
    } catch (e) {
        throw new UsageError(`firebase-admin is not installed where Node can find it from scripts/.

  npm install --no-save firebase-admin@^13.0.0     # from the repo root`);
    }
    const options = { projectId: target.projectId };
    if (serviceAccount) options.credential = appMod.cert(serviceAccount);
    const app = appMod.initializeApp(options, `research-archive-${process.pid}`);
    if (app.options.projectId !== target.projectId) {
        throw new UsageError(`refusing: the Admin app resolved project "${app.options.projectId}", not "${target.projectId}"`);
    }
    return { db: fsMod.getFirestore(app), FieldValue: fsMod.FieldValue };
}

function printState(found, built) {
    const path = `${ARCHIVE_COLLECTION}/${built.studyId}`;
    const empty = !found.exists && Object.values(found.subcollections).every((s) => s.documents === 0);
    if (empty) {
        console.log(`Now:      ${path} does not exist yet; the import creates it.`);
        return;
    }
    const at = found.exists ? found.studyDoc.importedAt : null;
    console.log(`Now:      ${path} exists${at ? `, imported ${when(at)}` : ''}${found.exists ? '' : ' (but its study document is missing)'}.`);
    const diff = compareReadBack(built, found).filter((m) => !m.includes('importedAt'));
    if (!diff.length) {
        console.log('          It holds exactly this folder: a write changes nothing but importedAt.');
        return;
    }
    console.log('          It differs from this folder:');
    for (const m of diff) console.log(`            ${m}`);
    console.log('          A write overwrites the documents this folder has. It deletes nothing, so any');
    console.log('          document only the archive holds stays, and the read-back reports it.');
}

/** Returns the exit code. Throws UsageError (2) or ArchiveError (1). */
export async function main(argv = process.argv.slice(2), env = process.env) {
    const { opts, positional } = parseArgs(argv, { flags: { project: 'string', confirm: 'string', keyless: 'boolean' } });
    if (positional.length !== 1) throw new UsageError('give one argument, the study folder (in quotes if its path has spaces)');
    const folder = resolve(positional[0]);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new UsageError(`${folder} is not a folder`);
    if (isInsideRepo(folder)) {
        throw new UsageError(`${folder} is inside the repository; keep study data outside it, so it can never be committed`);
    }
    const target = resolveArchiveTarget(env, opts.project || null);
    if (!target.ok) throw new UsageError(`refusing: ${target.reason}`);

    // Stops at the first file that does not match its manifest entry.
    const study = loadStudy(folder);
    const built = buildArchive(study);
    const phrase = confirmPhrase(built.studyId);
    const write = opts.confirm !== undefined;
    if (write && opts.confirm !== phrase) throw new UsageError(`--confirm must be ${phrase} for study ${built.studyId}`);

    console.log(`Research archive import: study ${built.studyId}${write ? '' : ' (dry run: nothing is written)'}`);
    console.log(`Folder:   ${folder}`);
    console.log(`Target:   ${ARCHIVE_COLLECTION}/${built.studyId} in ${target.projectId}` +
        (target.mode === 'emulator' ? ` (Firestore emulator at ${target.emulatorHost})` : ''));
    console.log(`Manifest: ${study.manifest.files.length} files; every SHA-256, header and row count matches`);
    if (built.violations.length) {
        console.log(`Checks:   ${built.violations.length} problem(s), so nothing is written:`);
        for (const v of built.violations) console.log(`  ${v}`);
        return 1;
    }
    console.log('Checks:   every row passes the codebook and the protocol');
    console.log('');
    console.log('To be stored:');
    for (const [sub, h] of Object.entries(built.hashes)) {
        console.log(`  ${sub.padEnd(14)} ${String(h.documents).padStart(4)} documents   sha256 ${h.sha256}`);
    }
    console.log('');
    console.log('One document of each, as it would be stored:');
    for (const [sub, docs] of Object.entries(built.docs)) {
        const first = [...docs].sort((a, b) => (a.id < b.id ? -1 : 1))[0];
        if (!first) continue;
        console.log(`  ${sub}/${first.id}`);
        console.log(indent(JSON.stringify(first.data, null, 2), 4));
    }
    console.log('');

    const command = `node scripts/import-research-archive.mjs "${folder}" --confirm=${phrase}`;
    if (target.mode === 'research' && target.credentialsPath && opts.keyless) {
        throw new UsageError('--keyless signs in through gcloud: unset GOOGLE_APPLICATION_CREDENTIALS, or drop --keyless to use that key');
    }
    if (target.mode === 'research' && !target.credentialsPath && !opts.keyless) {
        if (write) throw new UsageError('to write, add --keyless (gcloud sign-in, no key file) or set GOOGLE_APPLICATION_CREDENTIALS to an ar-vet service-account key');
        console.log(`Not connected (no key file, and no --keyless), so what ${ARCHIVE_COLLECTION}/${built.studyId} holds now was not read.`);
        console.log(`To write: ${command} --keyless`);
        return 0;
    }

    const { db, FieldValue } = await connect(target);
    printState(await readArchive(db, built), built);
    if (!write) {
        console.log(`\nTo write: ${command}`);
        return 0;
    }

    const written = await writeArchive(db, built, FieldValue.serverTimestamp());
    console.log(`\nWrote ${written} documents. Reading them back…`);
    const after = await readArchive(db, built);
    for (const [sub, want] of Object.entries(built.hashes)) {
        const got = after.subcollections[sub];
        const ok = got.documents === want.documents && got.sha256 === want.sha256 && !got.extra.length;
        console.log(`  ${ok ? 'OK  ' : 'DIFF'} ${sub.padEnd(14)} ${String(got.documents).padStart(4)} documents   sha256 ${got.sha256}`);
    }
    const mismatches = compareReadBack(built, after);
    if (mismatches.length) {
        console.log('Read-back differs from the folder:');
        for (const m of mismatches) console.log(`  ${m}`);
        return 1;
    }
    console.log(`  OK   study document, imported ${when(after.studyDoc.importedAt)}`);
    console.log('Read-back: every document count and hash matches the folder.');
    return 0;
}

// Real paths on both sides, so a run through a symlinked folder still runs.
function runDirectly() {
    if (!process.argv[1]) return false;
    try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
    catch (e) { return false; }
}

if (runDirectly()) {
    main().then((code) => process.exit(code), (err) => {
        if (err instanceof UsageError || err instanceof ArchiveError) {
            console.error(err instanceof ArchiveError ? `Stopped, nothing written: ${err.message}` : err.message);
            process.exit(err.exitCode);
        }
        console.error(err);
        process.exit(1);
    });
}
