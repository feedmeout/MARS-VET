#!/usr/bin/env node
/**
 * Provision the PX usability sandbox: generic teacher slots px01 … pxNN, each
 * an activated teacher with eight demo students and (unless --no-sim) the
 * Demo class with its simulated teams and a running session.
 *
 * Accounts are slots, never people: uid px07, email px07@example.org, display
 * name "PX Teacher 07". The teachers/{uid} doc is created already activated,
 * so the participant lands in the hub with no PIN or approval step. Passwords
 * are random and are written only to the credentials file (default
 * ~/.px-sandbox/px-accounts.csv, or px-accounts-emulator.csv for an emulator
 * run, mode 0600 in a 0700 directory; a path inside the repository is
 * refused); they are never printed.
 *
 * A later run leaves existing slots untouched (password, Demo class,
 * condition pins and anyone signed in) and only creates the missing ones;
 * `px-reset` returns a slot to its provisioned state. A slot exists when
 * teachers/{uid} is a PX teacher, its Auth user has the slot address and
 * the credentials file holds its password. One the file has no row for is
 * provisioned again with a new password, which ends its sign-ins: that is
 * how a lost file is recovered.
 *
 * Every address is a slot address on example.org; the designated admin
 * address is refused, and so is a project whose Auth already holds that
 * account (it would see every slot's data).
 *
 * Usage, from the repo root:
 *   # once per project, before anything else (writes pxSandbox/marker):
 *   node scripts/px-provision.mjs --init-sandbox --dry-run
 *   node scripts/px-provision.mjs --init-sandbox
 *   # later runs, or one slot:
 *   node scripts/px-provision.mjs --count 25
 *   node scripts/px-provision.mjs --account PX07 --out ~/somewhere/px.csv
 *
 * Target: the emulators, or FIREBASE_PROJECT_ID=ar-vet-px with
 * GOOGLE_APPLICATION_CREDENTIALS (see px-lib.mjs); anything else exits 2.
 */

import { pathToFileURL } from 'node:url';
import {
    MARKER_COLLECTION, MARKER_DOC, UsageError,
    guardOrExit, connect, printBanner, parseArgs, parseAccount, runMain,
    resolveCredentialsPath, readAccountsCsv, writeAccountsCsv, generatePassword,
    assertSandboxEmail, refuseDesignatedAdminAccount,
} from './px-lib.mjs';
import { slot, teacherDoc, teacherConditionsDoc, studentDocs, MAX_SLOT } from './px-fixtures.mjs';
import { seedAccount, simControlRef } from './px-sim.mjs';

const SPEC = {
    flags: {
        'dry-run': 'boolean', 'init-sandbox': 'boolean', 'no-sim': 'boolean',
        count: 'int', account: 'string', out: 'string',
    },
    aliases: { teacher: 'account' },
};

/** The Auth profile a slot should have; the password is set on its own. */
function authProfile(s) {
    return { email: s.email, displayName: s.displayName, emailVerified: false, disabled: false };
}

async function authUserOrNull(ctx, uid) {
    try {
        return await ctx.auth.getUser(uid);
    } catch (e) {
        if (e.code !== 'auth/user-not-found') throw e;
        return null;
    }
}

/**
 * Create or align one slot's Auth user. Returns the password now in force.
 * Refuses a slot whose uid already belongs to some other address.
 *
 * `newPassword` is set whatever the user had (px-reset's rotation). Short of
 * that, an existing user whose password the credentials file holds
 * (`knownPassword`) keeps it, and only the profile fields that differ are
 * written: setting a password, even the same one, revokes the user's
 * refresh tokens, which signs out whoever is using the slot. An existing
 * user with no known password gets a new one.
 */
export async function ensureAuthUser(ctx, s, { knownPassword = null, newPassword = null } = {}) {
    assertSandboxEmail(s.email);
    const existing = await authUserOrNull(ctx, s.uid);
    if (existing && existing.email && existing.email !== s.email) {
        throw new UsageError(`refusing: Auth user ${s.uid} has address ${existing.email}, not ${s.email}`);
    }
    const profile = authProfile(s);
    if (existing && knownPassword && !newPassword) {
        const changed = Object.fromEntries(Object.entries(profile).filter(([k, v]) => existing[k] !== v));
        if (Object.keys(changed).length) await ctx.auth.updateUser(s.uid, changed);
        return knownPassword;
    }
    const password = newPassword || knownPassword || generatePassword();
    if (existing) await ctx.auth.updateUser(s.uid, { ...profile, password });
    else await ctx.auth.createUser({ uid: s.uid, ...profile, password });
    return password;
}

/**
 * teachers/{uid} and the eight students, overwritten to the provisioned
 * shape, and an empty teacherConditions/{uid} where the slot has none. Pins
 * already there stay: px-reset deletes the doc before it gets here, and a
 * slot provisioned again for a lost credentials file keeps its
 * participant's. (A merge would not keep them: an empty map is a leaf in
 * the merge mask, so it still replaces the assignments.)
 */
export async function writeAccountDocs(ctx, s) {
    const ts = ctx.Timestamp.now();
    const students = studentDocs(s, ts);
    for (const email of [s.email, ...students.map((st) => st.data.email)]) assertSandboxEmail(email);
    const pinsRef = ctx.db.collection('teacherConditions').doc(s.uid);
    await ctx.db.runTransaction(async (tx) => {
        const pins = await tx.get(pinsRef);
        tx.set(ctx.db.collection('teachers').doc(s.uid), teacherDoc(s, ts));
        if (!pins.exists) tx.set(pinsRef, teacherConditionsDoc(s, new Date().toISOString()));
        for (const st of students) tx.set(ctx.db.collection('students').doc(st.id), st.data);
    });
}

/**
 * Where one slot stands before a run. `kept`: teachers/{uid} is a PX
 * teacher, its Auth user has the slot address and `row` (its line in the
 * credentials file) holds its password, so the run leaves it as it is.
 * `known` and `authUser` are for the dry run's line.
 */
export async function slotStatus(ctx, s, row) {
    const teacher = await ctx.db.collection('teachers').doc(s.uid).get();
    const user = await authUserOrNull(ctx, s.uid);
    const known = !!(row && row.password);
    const kept = known && teacher.exists && (teacher.data() || {}).px === true && !!user && user.email === s.email;
    return { kept, known, authUser: !!user };
}

/** The dry run's line for one slot: what provisionSlot would do to it. Reads only. */
export async function dryRunLine(ctx, s, row, { noSim = false } = {}) {
    const st = await slotStatus(ctx, s, row);
    const seeded = !noSim && (await simControlRef(ctx, s).get()).exists;
    const demo = noSim || (seeded && st.kept) ? ''
        : seeded ? '; Demo class already seeded, kept'
            : `${st.kept ? ';' : ','} Demo class + 4 simulated teams + session`;
    if (st.kept) return `already provisioned, kept${demo}`;
    const pins = (await ctx.db.collection('teacherConditions').doc(s.uid).get()).exists;
    return `Auth user ${s.email} ("${s.displayName}")` +
        `${st.authUser && !st.known ? ' with a new password (no row in the credentials file; ends its sign-ins)' : ''}` +
        `, teachers/${s.uid} (activated), ${pins ? 'its condition pins kept' : 'empty condition pins'}, 8 students${demo}`;
}

/**
 * Provision one slot; returns the note for its progress line. `rows` is the
 * credentials table by uid, and `save` writes it out as soon as the slot's
 * password is in force, before the Demo class is seeded, so a later failure
 * cannot lose it. A kept slot is not written to, and neither is its row.
 */
export async function provisionSlot(ctx, s, rows, { noSim = false, save = () => {} } = {}) {
    const row = rows.get(s.uid);
    const { kept } = await slotStatus(ctx, s, row);
    if (!kept) {
        const password = await ensureAuthUser(ctx, s, { knownPassword: row && row.password });
        await writeAccountDocs(ctx, s);
        rows.set(s.uid, { account: s.label, uid: s.uid, email: s.email, password, updated_at: new Date().toISOString() });
        save(rows);
    }
    // A slot seeded on an earlier run keeps its Demo class as it is
    // (re-seeding would replace a session a participant may be in and add
    // another round of starting activity); `px-sim reset` or `px-reset`
    // re-seeds one on purpose. A kept slot first provisioned with --no-sim
    // gets its Demo class here.
    const notes = kept ? ['already provisioned, kept'] : [];
    if (!noSim) {
        if (!(await simControlRef(ctx, s).get()).exists) {
            await seedAccount(ctx, s, { log: () => {} });
            notes.push('Demo class seeded');
        } else if (!kept) notes.push('Demo class already seeded, kept');
    }
    return notes.length ? ` (${notes.join('; ')})` : '';
}

async function initSandbox(ctx, dryRun) {
    const ref = ctx.db.collection(MARKER_COLLECTION).doc(MARKER_DOC);
    const snap = await ref.get();
    if (snap.exists) {
        const d = snap.data() || {};
        if (d.px !== true || d.projectId !== ctx.target.projectId) {
            throw new UsageError(`refusing: ${MARKER_COLLECTION}/${MARKER_DOC} exists but does not name ${ctx.target.projectId}`);
        }
        console.log(`  ${MARKER_COLLECTION}/${MARKER_DOC} already present`);
        return;
    }
    // A project that already holds teachers who are not sandbox slots is not
    // a sandbox, whatever its name.
    const teachers = await ctx.db.collection('teachers').limit(500).get();
    const foreign = teachers.docs.filter((d) => (d.data() || {}).px !== true);
    if (foreign.length) {
        throw new UsageError(`refusing: ${foreign.length} teacher account(s) here are not PX slots; this is not an empty sandbox`);
    }
    if (dryRun) {
        console.log(`  would write ${MARKER_COLLECTION}/${MARKER_DOC}`);
        return;
    }
    await ref.set({ px: true, projectId: ctx.target.projectId, createdAt: ctx.Timestamp.now() });
    console.log(`  wrote ${MARKER_COLLECTION}/${MARKER_DOC}`);
}

async function main() {
    const target = guardOrExit(process.env);
    const { opts, positional } = parseArgs(process.argv.slice(2), SPEC);
    if (positional.length) throw new UsageError(`unexpected argument: ${positional[0]}`);
    if (opts.account !== undefined && opts.count !== undefined) throw new UsageError('--account and --count are mutually exclusive');
    let slots;
    if (opts.account !== undefined) {
        const n = parseAccount(opts.account);
        if (!n) throw new UsageError('--account must look like PX07');
        slots = [slot(n)];
    } else {
        const count = opts.count === undefined ? 25 : opts.count;
        if (count < 1 || count > MAX_SLOT) throw new UsageError(`--count must be 1..${MAX_SLOT}`);
        slots = Array.from({ length: count }, (_, i) => slot(i + 1));
    }
    const dryRun = !!opts['dry-run'];
    const csvPath = resolveCredentialsPath(target, opts.out);

    printBanner(target, 'px-provision', dryRun);
    console.log(`Accounts: ${slots[0].label}${slots.length > 1 ? ` … ${slots[slots.length - 1].label} (${slots.length})` : ''}`);
    console.log(`Credentials file: ${csvPath}`);
    console.log('');

    const ctx = await connect(target, { requireMarker: !opts['init-sandbox'] });
    await refuseDesignatedAdminAccount(ctx);
    if (opts['init-sandbox']) await initSandbox(ctx, dryRun);

    const rows = readAccountsCsv(csvPath);
    if (dryRun) {
        for (const s of slots) {
            console.log(`  ${s.label}: ${await dryRunLine(ctx, s, rows.get(s.uid), { noSim: !!opts['no-sim'] })}`);
        }
        console.log('\nDRY-RUN: nothing written, no password generated.');
        return;
    }

    let failures = 0;
    for (const s of slots) {
        try {
            const note = await provisionSlot(ctx, s, rows, {
                noSim: !!opts['no-sim'],
                save: () => writeAccountsCsv(csvPath, rows),
            });
            console.log(`  ${s.label}: ready${note}`);
        } catch (err) {
            if (err instanceof UsageError) throw err;
            failures++;
            console.error(`  ${s.label}: FAILED ${err.message}`);
        }
    }
    console.log(`\n${slots.length - failures} of ${slots.length} account(s) ready. Passwords are in ${csvPath} (never printed).`);
    if (failures) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runMain(async () => { await main(); process.exit(process.exitCode || 0); });
}
