#!/usr/bin/env node
/**
 * Tear the PX usability sandbox down after the study: every slot's data (the
 * same sweep px-reset makes), its teachers doc, its seeded students and its
 * Auth user, the whole client_errors and classLeaderboards collections (they
 * carry no slot to scope by), then the simulator's control documents and the
 * sandbox marker pxSandbox/marker. Nothing is re-seeded.
 *
 * It refuses outright when any teachers doc in the project is not a PX slot:
 * a project with real teachers in it is not the sandbox, whatever its name.
 * Auth users are deleted only when their uid is a slot id (px01 … px99) and
 * their address is on example.org.
 *
 * A dry run is the default; --confirm applies it. The credentials file is not
 * touched: delete it yourself once the study is over (the summary names it).
 *
 * Usage, from the repo root:
 *   node scripts/px-teardown.mjs              # preview
 *   node scripts/px-teardown.mjs --confirm    # delete
 *
 * Target: the emulators, or FIREBASE_PROJECT_ID=ar-vet-px with
 * GOOGLE_APPLICATION_CREDENTIALS.
 */

import { pathToFileURL } from 'node:url';
import {
    MARKER_COLLECTION, MARKER_DOC, UsageError,
    guardOrExit, connect, printBanner, parseArgs, parseAccount, runMain,
    defaultCredentialsPath, deleteRefs, summariseRefs,
} from './px-lib.mjs';
import { slot, PX_EMAIL_DOMAIN } from './px-fixtures.mjs';
import { accountDataRefs, legacyPinCleanup, slotClassNames } from './px-reset.mjs';

const SPEC = { flags: { 'dry-run': 'boolean', confirm: 'boolean' } };

async function main() {
    const target = guardOrExit(process.env);
    const { opts, positional } = parseArgs(process.argv.slice(2), SPEC);
    if (positional.length) throw new UsageError(`unexpected argument: ${positional[0]}`);
    if (opts['dry-run'] && opts.confirm) throw new UsageError('--dry-run and --confirm are mutually exclusive');
    const dryRun = !opts.confirm;

    printBanner(target, 'px-teardown', dryRun);
    const ctx = await connect(target);

    const teachers = await ctx.db.collection('teachers').get();
    const foreign = teachers.docs.filter((d) => (d.data() || {}).px !== true);
    if (foreign.length) {
        throw new UsageError(`refusing: ${foreign.length} teacher account(s) here are not PX slots; this is not the sandbox`);
    }
    const slots = teachers.docs.map((d) => parseAccount(d.id)).filter(Boolean).sort((a, b) => a - b).map(slot);
    console.log(`Accounts: ${slots.map((s) => s.label).join(', ') || '(none)'}\n`);

    const refs = [];
    let pins = 0;
    for (const s of slots) {
        const classNames = await slotClassNames(ctx, s);
        refs.push(...await accountDataRefs(ctx, s));
        refs.push(ctx.db.collection('teachers').doc(s.uid));
        pins += await legacyPinCleanup(ctx, s, dryRun, classNames);
    }
    // No slot to scope the two collections by (an error report carries only
    // an LA session id; a standings snapshot only its publisher), and on the
    // sandbox every one of them is the study's: wiped whole.
    for (const c of ['client_errors', 'classLeaderboards']) {
        refs.push(...(await ctx.db.collection(c).get()).docs.map((d) => d.ref));
    }
    // Seeded students whose slot is already gone, and any leftover sim state.
    refs.push(...(await ctx.db.collection('students').where('px', '==', true).get()).docs.map((d) => d.ref));
    const marker = ctx.db.collection(MARKER_COLLECTION).doc(MARKER_DOC);
    refs.push(...(await marker.collection('cues').get()).docs.map((d) => d.ref));

    // Auth users: slot uids on the sandbox domain only.
    const authUsers = [];
    let pageToken;
    do {
        const page = await ctx.auth.listUsers(1000, pageToken);
        for (const u of page.users) {
            if (parseAccount(u.uid) && String(u.email || '').endsWith('@' + PX_EMAIL_DOMAIN)) authUsers.push(u.uid);
        }
        pageToken = page.pageToken;
    } while (pageToken);

    for (const [c, n] of summariseRefs(refs)) console.log(`  ${dryRun ? 'would delete' : 'deleting'} ${String(n).padStart(5)} ${c}`);
    if (pins) console.log(`  ${dryRun ? 'would drop' : 'dropped'} ${pins} legacy pin(s) from settings/conditionAssignments`);
    console.log(`  ${dryRun ? 'would delete' : 'deleting'} ${String(authUsers.length).padStart(5)} Auth user(s)`);
    console.log(`  ${dryRun ? 'would delete' : 'deleting'}     1 ${MARKER_COLLECTION}/${MARKER_DOC} (last)`);
    if (dryRun) {
        console.log('\nDRY-RUN: nothing changed. Re-run with --confirm to delete.');
        return;
    }

    let failed = await deleteRefs(ctx, refs);
    if (authUsers.length) {
        const res = await ctx.auth.deleteUsers(authUsers);
        failed += res.failureCount;
        for (const e of res.errors) console.error(`  Auth delete failed: ${authUsers[e.index]} (${e.error.message})`);
    }
    if (failed) {
        console.error(`\nINCOMPLETE: ${failed} item(s) could not be deleted. The marker is kept so a re-run can finish.`);
        process.exitCode = 1;
        return;
    }
    await marker.delete();
    console.log(`\nSandbox torn down. Delete the credentials file too, e.g. ${defaultCredentialsPath(target)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runMain(async () => { await main(); process.exit(process.exitCode || 0); });
}
