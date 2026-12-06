#!/usr/bin/env node
/**
 * Give each team with no real owner (createdBy missing, or the legacy
 * 'teacher') to the teacher whose classes it was used in.
 *
 * firestore.rules let EVERY activated teacher read and write such a team,
 * with its students' names and e-mails in `members`, and reach its drafts,
 * reports, decisions, role claims and shares (teacherOwnsTeam's legacy
 * escape). team-manager.js wrote 'teacher' whenever a team was created
 * before the teacher's sign-in had restored; it now stamps the real owner,
 * and this script settles the teams already written.
 *
 * The evidence is the team's analytics sessions: each carries the teamId
 * and the class-session owner's uid (`teacherUid`, from the joined class
 * session). A team whose sessions name exactly ONE activated teacher goes
 * to that teacher. A team with none, or with more than one, is left as it
 * is and listed, so the owner can decide by hand in the hub.
 *
 * USAGE, from the repository root with firebase-admin installed there
 * (npm install --no-save firebase-admin@13.10.0), signed in through gcloud
 * (docs/DEPLOY.md, "Admin scripts without a key file"):
 *
 *   Dry run (the default): reads, prints the plan, writes nothing.
 *     node scripts/adopt-legacy-teams.mjs --project ar-vet
 *
 *   Apply the plan (each team is re-read and changed only if still unowned):
 *     node scripts/adopt-legacy-teams.mjs --project ar-vet --confirm=ar-vet
 *
 * Reads: the teams collection, the teachers collection, and one count() per
 * (unowned team, teacher), each about one read. Run it after school. The
 * output names teams and teachers by id and pseudonym only, never a
 * student's name or e-mail.
 *
 * Exit codes: 0 done; 1 a write failed; 2 a refused or malformed invocation.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    GuardError, namedProject, adminCredential, describeCredential, confirmedLive, exitOnGuardError,
} from './project-guard.mjs';

export const LEGACY_OWNERS = [undefined, null, '', 'teacher'];
export const isUnowned = (team) => LEGACY_OWNERS.includes(team && team.createdBy);

/**
 * The owner a team's evidence supports: counts is { teacherUid: sessions }.
 * Exactly one teacher with sessions → that teacher; otherwise null, with why.
 */
export function decideOwner(counts) {
    const with_ = Object.entries(counts).filter(([, n]) => n > 0);
    if (with_.length === 1) return { owner: with_[0][0], reason: `${with_[0][1]} session(s), one teacher` };
    if (with_.length === 0) return { owner: null, reason: 'no sessions name a teacher' };
    return { owner: null, reason: `sessions name ${with_.length} teachers: ` + with_.map(([t, n]) => `${t}:${n}`).join(', ') };
}

/** Read and decide. Returns [{ teamId, createdBy, counts, owner, reason }]. */
export async function planAdoptions(db) {
    const teams = (await db.collection('teams').get()).docs
        .map((d) => ({ id: d.id, data: d.data() || {} }))
        .filter((t) => isUnowned(t.data));
    const teachers = (await db.collection('teachers').get()).docs
        .filter((d) => (d.data() || {}).activated === true)
        .map((d) => d.id);
    const plan = [];
    for (const t of teams) {
        const counts = {};
        for (const uid of teachers) {
            const agg = await db.collection('sessions')
                .where('teamId', '==', t.id).where('teacherUid', '==', uid).count().get();
            counts[uid] = agg.data().count;
        }
        plan.push({ teamId: t.id, createdBy: t.data.createdBy ?? null, counts, ...decideOwner(counts) });
    }
    return plan;
}

/** Write the decided owners. Each team is re-read and changed only if still unowned. */
export async function applyAdoptions(db, plan) {
    let written = 0, skipped = 0, failed = 0;
    for (const p of plan.filter((x) => x.owner)) {
        const ref = db.collection('teams').doc(p.teamId);
        try {
            const done = await db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists || !isUnowned(snap.data())) return false;
                tx.update(ref, { createdBy: p.owner, ownerAdoptedAt: new Date().toISOString() });
                return true;
            });
            if (done) written++; else skipped++;
        } catch (e) {
            failed++;
            console.error(`  ${p.teamId}: ${e.message}`);
        }
    }
    return { written, skipped, failed };
}

export async function main(argv = process.argv.slice(2), env = process.env, io = {}) {
    for (const a of argv) {
        if (!/^--(project|confirm)(=|$)/.test(a) && !(argv[argv.indexOf(a) - 1] === '--project')) {
            throw new GuardError(`unknown argument: ${a}`);
        }
    }
    const project = namedProject(argv, env);
    const live = confirmedLive(argv, project);
    let db = io.db;
    if (!db) {
        if (!env.METADATA_SERVER_DETECTION) process.env.METADATA_SERVER_DETECTION = 'none';
        const cred = adminCredential(env.GOOGLE_APPLICATION_CREDENTIALS, project);
        console.log(describeCredential(cred, project));
        const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
        const { getFirestore } = await import('firebase-admin/firestore');
        initializeApp({ credential: cred.kind === 'key' ? cert(cred.serviceAccount) : applicationDefault(), projectId: project });
        db = getFirestore();
    }
    const plan = await planAdoptions(db);
    const decided = plan.filter((p) => p.owner);
    console.log(`Unowned teams in ${project}: ${plan.length}; with one teacher: ${decided.length}; left as they are: ${plan.length - decided.length}.`);
    for (const p of plan) {
        console.log(`  ${p.teamId}  (${p.createdBy === null ? 'no owner' : `'${p.createdBy}'`})  ${p.owner ? `→ ${p.owner}` : 'kept'}  ${p.reason}`);
    }
    if (!live) {
        console.log(`Dry run: nothing was written. To apply: --confirm=${project}`);
        return 0;
    }
    const r = await applyAdoptions(db, plan);
    console.log(`Written: ${r.written}; changed by someone else meanwhile: ${r.skipped}; failed: ${r.failed}.`);
    return r.failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().then((code) => process.exit(code), exitOnGuardError);
}
