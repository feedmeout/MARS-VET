#!/usr/bin/env node
/**
 * Collapse real identities left in `pseudonymised_ids` by clients that
 * predate the opaque-key fold.
 *
 * WHAT WENT WRONG, AND WHAT IS ALREADY FIXED
 * ------------------------------------------
 * `pseudonymised_ids` exists to map an identity to a pseudonym, so anything
 * identifying stored in it is a reverse-lookup table for the whole cohort.
 * Older clients wrote the CALLER's internalId verbatim — and on the kiosk
 * pages that value was a student's typed NAME.
 *
 * Two things have since closed the hole for anything NEW:
 *
 *   1. the client collapses an identifying internalId to the pseudonym
 *          before writing (`_safeInternalId`).
 *   2. the create rule is now an allowlist (`isOpaqueToken`), so a
 *          non-conforming value is refused by the database itself.
 *
 * Neither touches documents already written. The script is that one-off pass.
 *
 * WHAT IT DOES
 * ------------
 * For every document in the collection it re-applies the client's own rule:
 * an `internalId` that is not an opaque token is REPLACED BY THE PSEUDONYM.
 * That is a repair, not a deletion — the mapping keeps working, it simply
 * stops carrying a name.
 *
 * THE ALLOWLIST IS DERIVED FROM `firestore.rules`, NOT COPIED
 * ----------------------------------------------------------
 * A second hand-maintained copy of the accepted shapes is a copy that drifts,
 * and the direction it drifts in matters: a stale list here either "repairs"
 * legitimate ids (destroying working mappings) or walks past the very values
 * it exists to remove. So the patterns are parsed out of `isOpaqueToken()` in
 * `firestore.rules` at run time, and the script REFUSES TO RUN if it cannot
 * find them. A unit test pins that.
 *
 * IT NEVER PRINTS WHAT IT FOUND
 * -----------------------------
 * The whole point is that the values are identifying. Output names the
 * document and the reason, never the value — the same property
 * `audit-production-rules.mjs` holds. A doc whose *id* is non-conforming is
 * reported by SHA-256 prefix rather than verbatim, because a doc id is
 * `<entityType>_<pseudoId>` and a bad pseudoId puts the name in the id.
 *
 * DRY RUN IS THE DEFAULT — deliberately, and unlike its sibling
 * `process-deletion-requests.mjs`, which runs on a schedule and therefore
 * cannot. The repair is an operator's one-off against identity data, so
 * changing anything requires saying `--apply` out loud.
 *
 * USAGE
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/sa.json \
 *     node scripts/repair-pseudonym-ids.mjs              # report only
 *   ... --apply                                          # perform the repair
 *   ... --project my-project                             # REQUIRED (or FIREBASE_PROJECT_ID); the key must match
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { namedProject, adminCredential, describeCredential, exitOnGuardError } from './project-guard.mjs';
// firebase-admin is imported LAZILY, inside main(). It is not resolvable from
// tests/, where the module's pure helpers are exercised — the same
// dependency-location trap that bit scripts/appcheck-traffic.mjs. A static
// import would make the decision logic untestable, which is the half of the
// script most worth testing: it edits identity data in production.

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');

/**
 * The accepted id shapes, parsed out of `firestore.rules`.
 *
 * Returns an array of RegExp. Throws rather than falling back to a built-in
 * list: a silent fallback is exactly how the two copies drift apart, and the
 * script edits identity data.
 */
export function opaqueTokenPatterns(rulesText) {
    const at = rulesText.indexOf('function isOpaqueToken(v)');
    if (at === -1) {
        throw new Error('isOpaqueToken() not found in firestore.rules — refusing to guess the allowlist');
    }
    const end = rulesText.indexOf('\n    }', at);
    const body = rulesText.slice(at, end === -1 ? rulesText.length : end);
    const patterns = [...body.matchAll(/v\.matches\('([^']+)'\)/g)].map((m) => new RegExp(m[1]));
    if (patterns.length === 0) {
        throw new Error('isOpaqueToken() contained no matches() patterns — refusing to guess the allowlist');
    }
    return patterns;
}

/** Is the value one of the shapes the rules accept? */
export function isOpaqueToken(value, patterns) {
    if (typeof value !== 'string' || !value) return false;
    return patterns.some((re) => re.test(value));
}

/**
 * What should the document become?
 *
 * Mirrors the client's `_safeInternalId`: keep a value the allowlist accepts,
 * otherwise collapse it to the pseudonym. Returns null when nothing is wrong.
 */
export function planRepair(doc, patterns) {
    const data = doc.data || {};
    const pseudoId = data.pseudoId;
    const internalId = data.internalId;

    // A document whose own pseudoId is identifying cannot be repaired in
    // place: the doc id is `<entityType>_<pseudoId>`, so the name is in the
    // key as well as the value, and Firestore document ids are immutable.
    // Reported for a human, never silently deleted — deleting a mapping
    // destroys the join for every row that used it.
    if (!isOpaqueToken(pseudoId, patterns)) {
        return { kind: 'unrepairable', reason: 'pseudoId is not an opaque token; the doc id carries it too' };
    }
    if (isOpaqueToken(internalId, patterns)) return null;    // already clean
    return { kind: 'collapse', reason: 'internalId is not an opaque token', to: pseudoId };
}

/** A doc id is safe to print only if it conforms; otherwise fingerprint it. */
export function safeLabel(docId, patterns) {
    const parts = String(docId).split('_');
    const tail = parts.slice(1).join('_');
    if (parts.length >= 2 && isOpaqueToken(tail, patterns)) return docId;
    return 'sha256:' + createHash('sha256').update(String(docId)).digest('hex').slice(0, 12);
}

async function main() {
    // Named every time, and a key file, if one is set, must belong to it; with
    // none, the run signs in through gcloud (scripts/project-guard.mjs).
    let PROJECT_ID, cred;
    try {
        PROJECT_ID = namedProject(argv, process.env);
        cred = adminCredential(process.env.GOOGLE_APPLICATION_CREDENTIALS, PROJECT_ID);
    } catch (e) { exitOnGuardError(e); }
    console.log(describeCredential(cred, PROJECT_ID));

    const { initializeApp, applicationDefault } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');

    const rules = readFileSync(resolve(repoRoot, 'firestore.rules'), 'utf8');
    const patterns = opaqueTokenPatterns(rules);
    console.log(`[repair] allowlist derived from firestore.rules: ${patterns.length} accepted shapes`);

    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
    const db = getFirestore();

    const snap = await db.collection('pseudonymised_ids').get();
    let clean = 0;
    const collapse = [];
    const unrepairable = [];

    snap.forEach((d) => {
        const plan = planRepair({ id: d.id, data: d.data() }, patterns);
        if (!plan) { clean++; return; }
        const row = { id: d.id, label: safeLabel(d.id, patterns), plan };
        (plan.kind === 'collapse' ? collapse : unrepairable).push(row);
    });

    console.log(`[repair] ${snap.size} documents: ${clean} already clean, ` +
        `${collapse.length} to repair, ${unrepairable.length} unrepairable`);

    for (const row of collapse) {
        console.log(`  [${apply ? 'APPLY' : 'DRY-RUN'}] ${row.label} — ${row.plan.reason}`);
    }
    for (const row of unrepairable) {
        console.log(`  [MANUAL] ${row.label} — ${row.plan.reason}`);
    }

    if (!apply) {
        console.log('[repair] dry run — nothing was changed. Re-run with --apply to repair.');
        // Exit non-zero when there is something to do, so a scheduled or
        // scripted caller cannot read "found PII" as "all clear".
        process.exit(collapse.length + unrepairable.length > 0 ? 1 : 0);
    }

    let done = 0;
    for (const row of collapse) {
        // update(), not set(..., {merge:true}): the write must fail loudly if the
        // document vanished between the read and the write rather than
        // re-creating it from a stale read.
        await db.collection('pseudonymised_ids').doc(row.id)
            .update({ internalId: row.plan.to, updatedAt: new Date().toISOString() });
        done++;
    }
    console.log(`[repair] repaired ${done} document(s).`);
    if (unrepairable.length) {
        console.log(`[repair] ${unrepairable.length} need a human — their doc id carries the identity.`);
        process.exit(1);
    }
}

// Only run when invoked directly, so the pure helpers above stay testable.
if (process.argv[1] && process.argv[1].endsWith('repair-pseudonym-ids.mjs')) {
    main().catch((e) => { console.error('[repair] failed:', e && e.message); process.exit(2); });
}
