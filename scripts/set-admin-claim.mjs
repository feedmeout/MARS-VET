#!/usr/bin/env node
/**
 * Grants or removes the `admin` custom claim that isDesignatedAdmin() in
 * firestore.rules checks.
 *
 * Only the Admin SDK can set a custom claim, so a client cannot give itself
 * one, and admin can be handed to another account without a rules deploy and
 * without an address in the rules.
 *
 * Runs keyless in the "Admin claim" workflow (.github/workflows/admin-claim.yml)
 * as the deploy service account, which holds Firebase Authentication Admin.
 *
 *   node scripts/set-admin-claim.mjs --uid <uid>            grant the claim
 *   node scripts/set-admin-claim.mjs --uid <uid> --remove   remove it
 *
 * The account is always named by its uid (Firebase console > Authentication >
 * Users shows it). --from-rules, which found the account by the address the
 * rules once named, is refused: the rules name no address any more.
 *
 * It prints neither an address nor a uid, so the public workflow log holds no
 * personal data. The account sees the change at its next token refresh: within
 * the hour, or at once after signing out and in again.
 *
 * FIREBASE_PROJECT_ID names the project; it defaults to ar-vet.
 */
import { pathToFileURL } from 'node:url';

export class UsageError extends Error {}

/** --uid <uid>, with an optional --remove. */
export function parseArgs(argv) {
    const out = { uid: null, remove: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--uid') {
            const v = argv[++i];
            if (!v || v.startsWith('--')) throw new UsageError('--uid needs a value');
            out.uid = v.trim();
        } else if (a === '--from-rules') {
            throw new UsageError('--from-rules is no longer offered: firestore.rules name no address now. ' +
                'Pass --uid <uid> (Firebase console > Authentication > Users shows it)');
        } else if (a === '--remove') {
            out.remove = true;
        } else {
            throw new UsageError(`unknown argument: ${a}`);
        }
    }
    if (!out.uid) throw new UsageError('give the account as --uid <uid>');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(out.uid)) throw new UsageError('that is not a Firebase Authentication uid');
    return out;
}

/** The account's claims after the change; other claims are kept. */
export function nextClaims(current, remove) {
    const claims = { ...(current || {}) };
    if (remove) delete claims.admin;
    else claims.admin = true;
    return claims;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const { initializeApp, applicationDefault } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID || 'ar-vet' });
    const auth = getAuth();

    const user = await auth.getUser(args.uid);

    await auth.setCustomUserClaims(user.uid, nextClaims(user.customClaims, args.remove));
    const after = (await auth.getUser(user.uid)).customClaims || {};
    const ok = args.remove ? !('admin' in after) : after.admin === true;
    console.log(ok
        ? `Admin claim ${args.remove ? 'removed from' : 'set on'} the account.`
        : 'The claim did not change; nothing else was touched.');
    if (!ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => {
        // Firebase errors can quote the address or uid; print only the code.
        console.error(e instanceof UsageError ? `refusing: ${e.message}` : `failed: ${e.code || e.name}`);
        process.exitCode = e instanceof UsageError ? 2 : 1;
    });
}
