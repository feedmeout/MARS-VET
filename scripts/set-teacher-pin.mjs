#!/usr/bin/env node
/**
 * Teacher PIN setup helper.
 *
 * The PIN gates the activation REQUEST a new teacher account sends to the
 * admin's approval queue. Firestore stores only its SHA-256 hash, at
 * secureSettings/teacherActivation.pinHash, which only an admin can read; the
 * rules themselves check each request against it (see the teachers rule in
 * firestore.rules and teacher-login.html), so the hash never reaches a
 * browser.
 *
 * Two modes:
 *
 *   1. PRINT MODE (default) — computes the SHA-256 of the PIN and prints
 *      paste-ready instructions for the Firebase Console UI. Use print mode if
 *      you'd rather click through the Console than wire up admin
 *      credentials.
 *
 *   2. WRITE MODE (--write, or --write=<service-account-json>) — does the same hash
 *      AND writes it directly to `secureSettings/teacherActivation` in
 *      Firestore. No Console clicking needed. firebase-admin is loaded
 *      lazily so the print-mode path works without the package
 *      installed. The project must be named (--project=<id> or
 *      FIREBASE_PROJECT_ID) and the key must belong to it.
 *
 * The PIN is READ, never passed as an argument: an argument lands in shell
 * history and in the process list. Type it at the hidden prompt, or pipe it
 * in from a password manager.
 *
 * Usage:
 *   # Print-only: hash + Console paste instructions
 *   node scripts/set-teacher-pin.mjs
 *
 *   # Direct-write: also writes to Firestore (no Console)
 *   node scripts/set-teacher-pin.mjs --project=<id> --write      # keyless, via gcloud
 *   node scripts/set-teacher-pin.mjs --project=<id> --write=/path/to/sa.json   # or with a key
 *
 *   # Direct-write but show what would be written first (no actual write)
 *   node scripts/set-teacher-pin.mjs --project=<id> --write=/path/to/sa.json --dry-run
 *
 *   # Piped, for a password manager
 *   pass show mars-vet/teacher-pin | node scripts/set-teacher-pin.mjs --project=<id> --write=...
 */

import { createHash } from 'node:crypto';
import { namedProject, adminCredential, describeCredential, flagValue, exitOnGuardError } from './project-guard.mjs';

// Long enough that guessing it through the activation request, one denied
// write at a time, is hopeless.
export const MIN_PIN_LENGTH = 8;

export function parseArgs(argv) {
    const args = { write: false, writePath: null, dryRun: false, project: null };
    for (const a of argv.slice(2)) {
        if (a === '--dry-run') args.dryRun = true;
        // --write alone signs in through gcloud (no key file); --write=<path>
        // uses a service-account key, which must belong to the project.
        else if (a === '--write') args.write = true;
        else if (a.startsWith('--write=')) { args.write = true; args.writePath = a.slice('--write='.length) || null; }
        else if (a.startsWith('--project=')) args.project = a.slice('--project='.length);
        else if (a.startsWith('--')) {
            console.error(`unknown flag: ${a}`);
            process.exit(2);
        } else {
            console.error('The PIN is not taken as an argument: an argument lands in shell history and\n' +
                'the process list. Run without it and type the PIN at the prompt, or pipe it in.');
            process.exit(2);
        }
    }
    return args;
}

/** The PIN's hash as stored and as the rules compare it: SHA-256, lowercase hex. */
export const pinHash = (pin) => createHash('sha256').update(pin, 'utf8').digest('hex');

/** Read the PIN: a hidden prompt on a terminal, else the first line of stdin. */
async function readPin() {
    const { stdin, stderr } = process;
    if (!stdin.isTTY) {
        let data = '';
        for await (const chunk of stdin) data += chunk;
        return data.split(/\r?\n/)[0];
    }
    stderr.write('Teacher PIN (input hidden): ');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    return new Promise((resolvePin) => {
        let pin = '';
        const onData = (ch) => {
            if (ch === '\r' || ch === '\n' || ch === '\u0004') {
                stdin.setRawMode(false);
                stdin.pause();
                stdin.removeListener('data', onData);
                stderr.write('\n');
                resolvePin(pin);
            } else if (ch === '\u0003') {
                stdin.setRawMode(false);
                stderr.write('\n');
                process.exit(130);
            } else if (ch === '\u007f' || ch === '\b') {
                pin = pin.slice(0, -1);
            } else {
                pin += ch;
            }
        };
        stdin.on('data', onData);
    });
}

async function main() {
    const args = parseArgs(process.argv);

    // Write mode acts on a project, so it is named and the key must match.
    // Print mode only needs a name for the Console link.
    let project = flagValue(process.argv.slice(2), '--project') ?? process.env.FIREBASE_PROJECT_ID ?? null;
    let cred = null;
    if (args.write) {
        try {
            project = namedProject(process.argv.slice(2), process.env);
            cred = adminCredential(args.writePath, project);
        } catch (e) { exitOnGuardError(e); }
    }

    const pin = await readPin();
    if (!pin) {
        console.error('No PIN given.');
        process.exit(1);
    }
    if (pin.length < MIN_PIN_LENGTH) {
        console.error(`PIN is too short (${pin.length} chars). Use at least ${MIN_PIN_LENGTH}.`);
        process.exit(2);
    }
    const hash = pinHash(pin);

    if (!args.write) {
        // PRINT MODE
        console.log(`
=== MARS-VET Teacher PIN setup ====================================

PIN length:      ${pin.length} characters
SHA-256 hash:    ${hash}

=== Paste these values into Firebase Console ======================

1. Open the Firestore data screen for your project:

   https://console.firebase.google.com/project/${project || '<your-project-id>'}/firestore/data

2. Create (or edit) the document:

   Collection ID:  secureSettings
   Document ID:    teacherActivation

3. Add a field (or update the existing one):

   Field name:     pinHash
   Type:           string
   Value:          ${hash}

4. Save. Done.

=== Or skip the Console entirely ==================================

  node scripts/set-teacher-pin.mjs --project=<id> --write      # signs in through gcloud, no key
`);
        process.exit(0);
    }

    // WRITE MODE
    let initializeApp, cert, applicationDefault, getFirestore;
    try {
        ({ initializeApp, cert, applicationDefault } = await import('firebase-admin/app'));
        ({ getFirestore } = await import('firebase-admin/firestore'));
    } catch {
        console.error(`
firebase-admin is not installed. Install it from any folder you control:

  npm install -g firebase-admin

Or run from a folder that already has it:

  cd functions && npm install
  node ../scripts/set-teacher-pin.mjs --project=<id> --write
`);
        process.exit(2);
    }

    console.log(describeCredential(cred, project));
    initializeApp({ credential: cred.kind === 'key' ? cert(cred.serviceAccount) : applicationDefault(), projectId: project });
    const db = getFirestore();

    console.log(`
=== MARS-VET Teacher PIN setup (direct-write mode) ================

PIN length:      ${pin.length} characters
SHA-256 hash:    ${hash}
Project:         ${project}
Target doc:      secureSettings/teacherActivation
Mode:            ${args.dryRun ? 'DRY-RUN (no write)' : 'LIVE'}
`);

    if (args.dryRun) {
        console.log(`Would write { pinHash: "${hash}" } to secureSettings/teacherActivation.\n`);
        process.exit(0);
    }

    try {
        await db.collection('secureSettings').doc('teacherActivation').set({
            pinHash: hash,
            // The hub warns about a PIN without this stamp (it may predate
            // the 8-digit minimum); one of 8-12 digits earns it.
            ...(/^\d{8,12}$/.test(pin) ? { pinPolicy: 'digits-8-12' } : {}),
            updatedAt: new Date().toISOString(),
        }, { merge: true });
        console.log(`Wrote pinHash to secureSettings/teacherActivation.

The PIN is now active. A new teacher signs in at /teacher-login.html,
types the PIN, and the activation request reaches the admin's approval
queue in the hub.

DO NOT share the plaintext PIN in chat, screenshots, or commits.
`);
    } catch (err) {
        console.error('Write failed:', err.message || err);
        process.exit(1);
    }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
    main().catch((err) => { console.error(err); process.exit(1); });
}
