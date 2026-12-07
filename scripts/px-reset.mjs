#!/usr/bin/env node
/**
 * Reset one PX sandbox slot (or all of them) to its provisioned state, so the
 * next participant starts from the same state as the last one and finds
 * nothing of theirs.
 *
 * What goes: everything the hub, the simulator and any student device could
 * have written for the slot. That is its classes and condition pins (and, in
 * the legacy global settings/conditionAssignments map, every entry it
 * assigned or that names one of its classes), its teams and every per-team
 * document, its class sessions, the events and LA sessions stamped with its
 * uid, hints, nudges, interventions, help requests, grading, published
 * standings, paper progress, authored content, removal tombstones and the
 * simulator's control document. What comes back: the teachers/{uid} doc, an
 * empty teacherConditions/{uid}, the eight demo students and (unless
 * --no-sim) the Demo class with its session. client_errors and
 * classLeaderboards carry no slot to scope by and are left for px-teardown.
 *
 * The slot's password is ROTATED by default, and its refresh tokens revoked,
 * so a former participant cannot sign back in and see the next participant's
 * work; the new password replaces that slot's row in the credentials file.
 * --keep-password leaves it alone.
 *
 * A dry run is the default; --confirm applies it.
 *
 * Usage, from the repo root:
 *   node scripts/px-reset.mjs --account PX07                 # preview
 *   node scripts/px-reset.mjs --account PX07 --confirm       # reset + new password
 *   node scripts/px-reset.mjs --account all --confirm        # every slot
 *
 * --teacher is an alias of --account. Target: the emulators, or
 * FIREBASE_PROJECT_ID=ar-vet-px with GOOGLE_APPLICATION_CREDENTIALS.
 */

import { pathToFileURL } from 'node:url';
import {
    UsageError, guardOrExit, connect, printBanner, parseArgs, parseAccount, runMain,
    resolveCredentialsPath, readAccountsCsv, writeAccountsCsv, generatePassword,
    docsWhere, docsWhereIn, docsWithIdPrefix, deleteRefs, summariseRefs,
} from './px-lib.mjs';
import { slot, PX_EMAIL_DOMAIN, DEMO_CLASS_NAME } from './px-fixtures.mjs';
import { seedAccount, simControlRef } from './px-sim.mjs';
import { ensureAuthUser, writeAccountDocs } from './px-provision.mjs';

const SPEC = {
    flags: {
        'dry-run': 'boolean', confirm: 'boolean', 'keep-password': 'boolean', 'no-sim': 'boolean',
        account: 'string', out: 'string',
    },
    aliases: { teacher: 'account' },
};

/** Slots that exist as provisioned PX teachers. */
export async function provisionedSlots(ctx) {
    const snap = await ctx.db.collection('teachers').where('px', '==', true).get();
    return snap.docs
        .map((d) => parseAccount(d.id))
        .filter(Boolean)
        .sort((a, b) => a - b)
        .map((n) => slot(n));
}

/** The slot must be a provisioned PX teacher on the sandbox domain. */
export async function assertPxSlot(ctx, s) {
    const doc = await ctx.db.collection('teachers').doc(s.uid).get();
    const d = doc.exists ? doc.data() : null;
    if (!d || d.px !== true || !String(d.email || '').endsWith('@' + PX_EMAIL_DOMAIN)) {
        throw new UsageError(`refusing: teachers/${s.uid} is not a provisioned PX account`);
    }
}

/**
 * Every document one slot's activity can have produced, as refs. Teams are
 * found by their owner; per-team documents by the id prefixes their writers
 * use (and the code_ channel key a device without a team id falls back to).
 */
export async function accountDataRefs(ctx, s) {
    const refs = [];
    const teamSnap = await ctx.db.collection('teams').where('createdBy', '==', s.uid).get();
    const teamIds = teamSnap.docs.map((d) => d.id);
    const channelKeys = teamIds.concat(teamSnap.docs
        .map((d) => (d.data() || {}).code)
        .filter(Boolean)
        .map((c) => 'code_' + String(c).trim().toUpperCase()));
    refs.push(...teamSnap.docs.map((d) => d.ref));
    for (const id of teamIds) {
        refs.push(...await docsWithIdPrefix(ctx, 'roleRotationHistory', `${id}_w`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamShares', `${id}_`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamDecisions', `${id}__`));
        refs.push(...await docsWithIdPrefix(ctx, 'pendingSubmissions', `${id}__`));
    }
    for (const key of channelKeys) {
        refs.push(...await docsWithIdPrefix(ctx, 'teamDrafts', `${key}__`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamSeats', `${key}__`));
    }
    for (const c of ['hints', 'nudges', 'interventions', 'help-requests', 'pendingSubmissions', 'teamDrafts', 'events']) {
        refs.push(...await docsWhereIn(ctx, c, 'teamId', teamIds));
    }

    const sessionSnap = await ctx.db.collection('classSessions').where('teacherId', '==', s.uid).get();
    refs.push(...sessionSnap.docs.map((d) => d.ref));
    const codes = sessionSnap.docs.map((d) => (d.data() || {}).classCode).filter(Boolean);
    refs.push(...await docsWhereIn(ctx, 'help-requests', 'classCode', codes));

    for (const [c, field] of [
        ['events', 'teacherUid'], ['sessions', 'teacherUid'], ['gradingDecisions', 'teacherUid'],
        ['paperProgress', 'teacherUid'], ['classLeaderboards', 'publishedBy'], ['deletedStudents', 'deletedBy'],
        ['customScenarios', 'ownerUid'], ['customScenes', 'createdBy'], ['subjects', 'createdBy'],
    ]) {
        refs.push(...await docsWhere(ctx, c, field, '==', s.uid));
    }
    refs.push(...await docsWithIdPrefix(ctx, 'sessions', `sess_px_${s.uid}_`));
    // Single documents that may or may not exist: kept only if they do.
    const singles = [
        ctx.db.collection('teacherClasses').doc(s.uid),
        ctx.db.collection('teacherConditions').doc(s.uid),
        simControlRef(ctx, s),
        ...teamIds.filter((id) => /^T\d{3,}$/.test(id))
            .map((id) => ctx.db.collection('pseudonymised_ids').doc(`team_${id}`)),
    ];
    const snaps = await ctx.db.getAll(...singles);
    refs.push(...snaps.filter((d) => d.exists).map((d) => d.ref));
    // Students rostered to the slot: the seeded ones come back below.
    refs.push(...await docsWhere(ctx, 'students', 'teacherUids', 'array-contains', s.uid));
    return refs;
}

/** The slot's class names: its teacherClasses entries and the Demo class. */
export async function slotClassNames(ctx, s) {
    const doc = await ctx.db.collection('teacherClasses').doc(s.uid).get();
    const classes = (doc.exists && Array.isArray(doc.data().classes)) ? doc.data().classes : [];
    return [...new Set([DEMO_CLASS_NAME, ...classes.map((c) => c && c.name).filter(Boolean)])];
}

/**
 * The legacy global pin map is keyed by class NAME, written by every
 * teacher, and imported by a teacher's first sign-in for any class of the
 * same name. Drop the entries the slot assigned (assignedBy is its email)
 * and every entry for one of its class names, the shared Demo class's
 * included, so no pin outlives the participant who set it.
 */
export async function legacyPinCleanup(ctx, s, dryRun, classNames = []) {
    const ref = ctx.db.collection('settings').doc('conditionAssignments');
    const snap = await ref.get();
    if (!snap.exists) return 0;
    const assignments = (snap.data() || {}).assignments || {};
    const mine = Object.keys(assignments).filter((k) =>
        (assignments[k] || {}).assignedBy === s.email || classNames.includes(k));
    if (mine.length && !dryRun) {
        // Class names can hold dots, which a field path would split: rewrite
        // the map rather than addressing its keys.
        const kept = Object.fromEntries(Object.entries(assignments).filter(([k]) => !mine.includes(k)));
        await ref.set({ ...snap.data(), assignments: kept, updatedAt: new Date().toISOString(), updatedBy: 'px-reset' });
    }
    return mine.length;
}

/** Reset one slot. Returns the number of failed deletes. */
export async function resetAccount(ctx, s, { dryRun, noSim = false, log = console.log } = {}) {
    await assertPxSlot(ctx, s);
    const classNames = await slotClassNames(ctx, s);
    const existing = await accountDataRefs(ctx, s);
    for (const [c, n] of summariseRefs(existing)) log(`  ${s.label}: ${dryRun ? 'would delete' : 'deleting'} ${String(n).padStart(4)} ${c}`);
    const pins = await legacyPinCleanup(ctx, s, dryRun, classNames);
    if (pins) log(`  ${s.label}: ${dryRun ? 'would drop' : 'dropped'} ${pins} legacy pin(s) from settings/conditionAssignments`);
    if (dryRun) {
        log(`  ${s.label}: would rewrite teachers/${s.uid} and the 8 students${noSim ? '' : ', and re-seed the Demo class'}`);
        return 0;
    }
    const failed = await deleteRefs(ctx, existing);
    await writeAccountDocs(ctx, s);
    if (!noSim) await seedAccount(ctx, s, { log: () => {} });
    return failed;
}

async function main() {
    const target = guardOrExit(process.env);
    const { opts, positional } = parseArgs(process.argv.slice(2), SPEC);
    if (positional.length) throw new UsageError(`unexpected argument: ${positional[0]}`);
    if (opts['dry-run'] && opts.confirm) throw new UsageError('--dry-run and --confirm are mutually exclusive');
    const which = parseAccount(opts.account, { allowAll: true });
    if (!which) throw new UsageError('--account PXnn (or --account all) is required');
    const dryRun = !opts.confirm;
    const csvPath = resolveCredentialsPath(target, opts.out);

    printBanner(target, 'px-reset', dryRun);
    const ctx = await connect(target);
    const slots = which === 'all' ? await provisionedSlots(ctx) : [slot(which)];
    console.log(`Accounts: ${slots.map((s) => s.label).join(', ') || '(none provisioned)'}`);
    console.log(`Password: ${opts['keep-password'] ? 'kept' : 'rotated'}${opts['keep-password'] ? '' : ` (new one in ${csvPath})`}`);
    console.log('');

    const rows = readAccountsCsv(csvPath);
    let failures = 0;
    for (const s of slots) {
        failures += await resetAccount(ctx, s, { dryRun, noSim: !!opts['no-sim'] });
        if (dryRun) continue;
        if (!opts['keep-password']) {
            const password = await ensureAuthUser(ctx, s, { newPassword: generatePassword() });
            try { await ctx.auth.revokeRefreshTokens(s.uid); } catch (e) { /* a password change already ends sessions */ }
            rows.set(s.uid, { account: s.label, uid: s.uid, email: s.email, password, updated_at: new Date().toISOString() });
            writeAccountsCsv(csvPath, rows);
        }
        console.log(`  ${s.label}: reset${opts['keep-password'] ? '' : ', password rotated'}`);
    }
    if (dryRun) console.log('\nDRY-RUN: nothing changed. Re-run with --confirm to apply.');
    if (failures) {
        console.error(`\nINCOMPLETE: ${failures} document(s) could not be deleted; re-run before handing the account over.`);
        process.exitCode = 1;
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runMain(async () => { await main(); process.exit(process.exitCode || 0); });
}
