#!/usr/bin/env node
/**
 * Monthly backup of the Firestore database, run on the owner's own computer.
 *
 * The Spark plan cannot run managed exports, so without this a wipe or a loss
 * is permanent. The backup is encrypted on this computer with a passphrase
 * you type (it is never stored), written to a folder OUTSIDE the repository,
 * and never goes to GitHub. docs/DEPLOY.md, "Monthly backup", says when to
 * run it and where to keep it.
 *
 * USAGE, from the repository root with firebase-admin installed (npm ci in
 * scripts/) and signed in once through
 * gcloud (docs/DEPLOY.md, "Admin scripts without a key file"):
 *
 *   Back up, or carry on with the backup the last run did not finish:
 *     node scripts/backup-firestore.mjs --project ar-vet --out "<backup folder>"
 *
 *   Only re-apply finished erasures to the backups kept (a few reads):
 *     node scripts/backup-firestore.mjs --project ar-vet --out "<backup folder>" --apply-erasures
 *
 *   List the backups the folder holds (no Firestore at all):
 *     node scripts/backup-firestore.mjs --out "<backup folder>" --list
 *
 *   Test a backup: restore it into the Firestore emulator, as a demo- project:
 *     firebase emulators:start --only firestore --project demo-restore
 *     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-firestore.mjs \
 *       --out "<backup folder>" --restore latest --project demo-restore
 *
 * FLAGS
 *   --project <id>        the project read (required; no default). For
 *                         --restore, the demo- project written.
 *   --out <folder>        the backup folder; refused inside the repository
 *   --identity-out <dir>  where identity files go (default: the backup folder),
 *                         to keep names and e-mails somewhere tighter
 *   --budget <n>          reads this run may use (default 20000, of the 50000
 *                         a day); when it runs out, the next run carries on
 *   --prune               delete finished backups older than --keep-days
 *   --keep-days <n>       retention (default 92, about three months)
 *   --full-events         read `events` in full again on the next pass
 *   --restore <id|latest> restore that backup (emulator only)
 *   --no-identity         with --restore: leave the identity files out
 *
 * WHAT EACH RUN DOES
 *   1. Reads erasureAudit, so no erased learner's data is written.
 *   2. Reads every collection but `events` in full, by document id, within
 *      the budget, saving a cursor; a new backup starts when none is open.
 *   3. Reads `events`: once in full, then only what is newer than the last
 *      pass by server time (`events` is append-only), and counts the
 *      collection to show nothing was missed.
 *   4. Re-applies every finished erasure to every backup kept.
 *   5. With --prune, deletes backups past retention.
 *
 * Exit codes: 0 done; 3 the budget ran out (run it again on another day);
 * 1 a check failed (wrong passphrase, missing files, events missing); 2 a
 * refused or malformed invocation.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, parseArgs, isInsideRepo } from './px-lib.mjs';
import { GuardError, namedProject, adminCredential, describeCredential } from './project-guard.mjs';
import * as L from './backup-lib.mjs';

const pad = (n) => String(n).padStart(6, '0');

/** Ask for the passphrase without echoing it. */
export function promptHidden(question) {
    return new Promise((resolveP, reject) => {
        if (!process.stdin.isTTY) {
            reject(new UsageError('type the passphrase at a terminal: it is never read from a file, a pipe or a variable'));
            return;
        }
        process.stdout.write(question);
        const stdin = process.stdin;
        let value = '';
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding('utf8');
        const done = (err) => {
            stdin.setRawMode(false);
            stdin.pause();
            stdin.removeListener('data', onData);
            process.stdout.write('\n');
            if (err) reject(err); else resolveP(value);
        };
        const onData = (chunk) => {
            for (const ch of chunk) {
                if (ch === '\r' || ch === '\n' || ch === '\u0004') return done();
                if (ch === '\u0003') return done(new UsageError('cancelled'));
                if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
                else value += ch;
            }
        };
        stdin.on('data', onData);
    });
}

async function connectLive(project, env) {
    if (!env.METADATA_SERVER_DETECTION) process.env.METADATA_SERVER_DETECTION = 'none';
    if (env.FIRESTORE_EMULATOR_HOST) {
        // A rehearsal against the emulator: no credentials, and never a real project id.
        if (!/^demo-/.test(project)) {
            throw new UsageError(`FIRESTORE_EMULATOR_HOST is set, so this would read the emulator, not ${project}. Unset it to back up ${project}, or name a demo- project to rehearse.`);
        }
        console.log(`Reading the emulator at ${env.FIRESTORE_EMULATOR_HOST} as ${project}.`);
        return connect(project, null);
    }
    const cred = adminCredential(env.GOOGLE_APPLICATION_CREDENTIALS, project);
    console.log(describeCredential(cred, project));
    return connect(project, cred);
}

async function connect(project, cred) {
    let appMod, fsMod;
    try {
        appMod = await import('firebase-admin/app');
        fsMod = await import('firebase-admin/firestore');
    } catch (e) {
        throw new UsageError('firebase-admin is not installed. From the repository root:\n  cd scripts && npm ci');
    }
    const options = { projectId: project };
    if (cred) options.credential = cred.kind === 'key' ? appMod.cert(cred.serviceAccount) : appMod.applicationDefault();
    const app = appMod.initializeApp(options, `backup-${process.pid}-${Date.now()}`);
    const db = fsMod.getFirestore(app);
    return {
        db,
        app,
        deps: {
            FieldPath: fsMod.FieldPath,
            types: { Timestamp: fsMod.Timestamp, GeoPoint: fsMod.GeoPoint, DocumentReference: fsMod.DocumentReference },
        },
        close: () => app.delete(),
    };
}

function paths(opts) {
    if (!opts.out) throw new UsageError('name the backup folder: --out "<folder outside the repository>"');
    const out = resolve(opts.out);
    const identityRoot = resolve(opts['identity-out'] || opts.out);
    for (const p of new Set([out, identityRoot])) {
        if (isInsideRepo(p)) throw new UsageError(`${p} is inside the repository; keep backups outside it, so they can never be committed`);
        const warn = L.cloudSyncWarning(p);
        if (warn) console.warn(`WARNING: ${warn}`);
    }
    return { out, identityRoot };
}

async function unlockFolder(out, project, io, { create }) {
    const cfgFile = join(out, 'backup.json');
    if (!existsSync(cfgFile)) {
        if (!create) throw new L.BackupError(`${out} holds no backup (no backup.json)`);
        console.log(`New backup folder for ${project}. Choose a passphrase of at least ${L.MIN_PASSPHRASE} characters.`);
        console.log('It is never stored: without it the backup cannot be read, by anyone.');
        const a = await io.prompt('Passphrase: ');
        const b = await io.prompt('Again: ');
        if (a !== b) throw new UsageError('the two passphrases differ');
        const { config, key } = L.createConfig(a, project, io.kdf || L.KDF_DEFAULT);
        mkdirSync(out, { recursive: true, mode: 0o700 });
        writeFileSync(cfgFile, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
        return { config, key };
    }
    const config = JSON.parse(readFileSync(cfgFile, 'utf8'));
    if (project && config.project !== project) {
        throw new UsageError(`${out} backs up "${config.project}", not "${project}"`);
    }
    const key = L.unlock(config, await io.prompt('Passphrase: '));
    return { config, key };
}

const stateFile = (out) => join(out, 'state.enc');
function loadState(key, out, project) {
    return existsSync(stateFile(out)) ? L.readSealedJson(key, out, stateFile(out)) : L.emptyState(project);
}
function saveState(key, out, state) { L.writeSealedJson(key, out, stateFile(out), state); }

function prepareFiles(out, state, opts, identityRoot) {
    L.requireIdentityFiles(state, out, opts['identity-out'] && identityRoot);
    if (opts['identity-out']) state.identitySeparate = true;
}

async function readErasures(db, budget) {
    const snap = await db.collection('erasureAudit').get();
    budget.charge(snap.docs.length);
    return L.completedErasures(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

/** Write one page of records into the open set: research and identity apart. */
function writeSetPart(key, out, identityRoot, set, name, records) {
    const research = [], identity = [];
    for (const r of records) {
        const s = L.splitRecord(r);
        if (s.research) research.push(s.research);
        if (s.identity) identity.push(s.identity);
    }
    set.parts[name] = (set.parts[name] || 0) + 1;
    const base = `${name}.${pad(set.parts[name])}.jsonl.enc`;
    if (research.length) {
        const rel = `sets/${set.id}/research/${base}`;
        L.writeRecords(key, out, join(out, rel), research);
        set.files.research.push(rel);
    }
    if (identity.length) {
        const rel = `sets/${set.id}/identity/${base}`;
        L.writeRecords(key, identityRoot, join(identityRoot, rel), identity);
        set.files.identity.push(rel);
    }
    set.counts[name] = (set.counts[name] || 0) + records.filter((r) => L.collectionOf(r.p) === name && r.p.split('/').length === 2).length;
}

function writeEventChunk(key, out, identityRoot, state, records, kind) {
    if (!records.length) return;
    const seq = state.events.nextSeq++;
    const rel = `events/${pad(seq)}.jsonl.enc`;
    const rows = records.map(L.splitRecord);
    const identity = rows.map((r) => r.identity).filter(Boolean);
    const chunk = { seq, file: rel, count: records.length, kind, at: new Date().toISOString() };
    if (identity.length) {
        chunk.identityFile = `events/identity-${pad(seq)}.jsonl.enc`;
        L.writeRecords(key, identityRoot, join(identityRoot, chunk.identityFile), identity);
    }
    L.writeRecords(key, out, join(out, rel), rows.map((r) => r.research));
    state.events.chunks.push(chunk);
}

function eventIdsHeld(key, out, state) {
    const ids = new Set();
    // A chunk can hold the session of a late report as well (eraseRecords).
    for (const c of state.events.chunks) for (const r of L.readRecords(key, out, join(out, c.file))) if (r.p.startsWith(L.EVENTS + '/')) ids.add(r.p);
    return ids;
}

/** One backup run. Returns the exit code. */
async function runBackup(opts, project, out, identityRoot, io) {
    const { key } = await unlockFolder(out, project, io, { create: true });
    const state = loadState(key, out, project);
    prepareFiles(out, state, opts, identityRoot);
    const conn = await io.connect(project);
    const { db, deps } = conn;
    const budget = new L.Budget(opts.budget ?? L.DEFAULT_BUDGET);
    let code = 0;
    try {
        const erasures = await readErasures(db, budget);
        if (opts['full-events']) {
            state.events.fullDone = false; state.events.full = null; state.events.pass = null;
        }

        if (!state.current) {
            const cols = await db.listCollections();
            budget.charge(0);
            const names = cols.map((c) => c.id)
                .filter((n) => n !== L.EVENTS && !L.SKIP_COLLECTIONS.includes(n)).sort();
            state.current = {
                id: L.newSetId(io.now ? io.now() : new Date()), startedAt: new Date().toISOString(),
                collections: names, index: 0, cursor: null,
                parts: {}, counts: {}, files: { research: [], identity: [] },
            };
            saveState(key, out, state);
            console.log(`Started backup ${state.current.id}: ${names.length} collections and events.`);
        } else {
            console.log(`Carrying on with backup ${state.current.id}.`);
        }
        const set = state.current;

        // 2. Every collection but events, in full.
        while (set.index < set.collections.length && budget.left > 0) {
            const name = set.collections[set.index];
            const page = await L.readCollectionPage(db, deps, name, set.cursor, budget);
            const kept = L.eraseRecords(page.records, erasures).records;
            if (kept.length) writeSetPart(key, out, identityRoot, set, name, kept);
            set.cursor = page.cursor;
            if (page.done) {
                console.log(`  ${name}: ${set.counts[name] || 0} documents`);
                set.index++; set.cursor = null;
            }
            saveState(key, out, state);
        }

        // 3. Events: once in full by id, then by server time.
        const ev = state.events;
        if (set.index >= set.collections.length && budget.left > 0 && !ev.fullDone) {
            ev.full = ev.full || { cursor: null, startedAt: null };
            const page = await L.readCollectionPage(db, deps, L.EVENTS, ev.full.cursor, budget);
            if (ev.full.startedAt == null) ev.full.startedAt = page.readTime ?? Date.now();
            writeEventChunk(key, out, identityRoot, state, L.eraseRecords(page.records, erasures).records, 'full');
            ev.full.cursor = page.cursor;
            if (page.done) {
                ev.fullDone = true;
                ev.highWater = ev.full.startedAt - L.OVERLAP_MS;
                ev.full = null;
                console.log('  events: read in full');
            }
            saveState(key, out, state);
        }
        let eventsChecked = false;
        if (set.index >= set.collections.length && ev.fullDone && budget.left > 0) {
            if (!ev.pass) {
                const agg = await db.collection(L.EVENTS).count().get();
                const n = agg.data().count;
                budget.charge(Math.ceil(n / 1000));
                ev.pass = { since: ev.highWater, cursors: {}, doneFields: [], startedAt: null, countBefore: n };
            }
            const inc = await L.readEventsIncrement(db, deps, ev.pass, budget);
            writeEventChunk(key, out, identityRoot, state, L.eraseRecords(inc.records, erasures).records, 'since');
            if (inc.done) {
                const held = eventIdsHeld(key, out, state).size;
                if (held < ev.pass.countBefore) {
                    console.error(`EVENTS MISSING: Firestore held ${ev.pass.countBefore} events when this pass began; the backup holds ${held}.`);
                    console.error('Some events carry no server time, or an erasure ran during the pass. Run once with --full-events.');
                    code = 1;
                }
                eventsChecked = true;
                ev.highWater = (ev.pass.startedAt ?? Date.now()) - L.OVERLAP_MS;
                ev.pass = null;
                console.log(`  events: ${held} held in the backup`);
            }
            saveState(key, out, state);
        }

        if (eventsChecked) {
            set.eventsThroughSeq = ev.nextSeq - 1;
            set.completedAt = new Date().toISOString();
            delete set.cursor; delete set.index; delete set.parts;
            state.sets.push(set);
            state.current = null;
            L.writeSealedJson(key, out, join(out, 'sets', set.id, 'manifest.enc'), set);
            saveState(key, out, state);
            console.log(`Backup ${set.id} is complete.`);
        }

        // 4. Erasures, on everything kept.
        const files = L.dataFiles(out, identityRoot);
        const er = L.applyErasuresToFiles(key, files, erasures);
        state.lastErasurePass = { at: new Date().toISOString(), erasures: erasures.length, ...er };
        saveState(key, out, state);
        console.log(`Erasures: ${erasures.length} finished, re-applied to ${er.files} files (${er.rewritten} rewritten, ${er.dropped} documents removed, ${er.changed} redacted).`);

        // 5. Retention.
        code = prune(opts, state, key, out, identityRoot) || code;

        console.log(`Reads used: ${budget.used} of ${budget.limit}.`);
        if (state.current) {
            console.log('The budget ran out before the backup finished. Run the same command again on another');
            console.log('day, after school: the quota resets at 10:00 Athens time. It carries on where this stopped.');
            return code || 3;
        }
        return code;
    } finally {
        await conn.close();
    }
}

function prune(opts, state, key, out, identityRoot) {
    const keepDays = opts['keep-days'] ?? L.DEFAULT_KEEP_DAYS;
    const old = L.setsToPrune(state.sets, keepDays);
    if (!old.length) return 0;
    if (!opts.prune) {
        console.log(`${old.length} backup(s) are older than ${keepDays} days: ${old.map((s) => s.id).join(', ')}. Run with --prune to delete them.`);
        return 0;
    }
    for (const s of old) {
        L.removeSetFolders(out, identityRoot, s.id);
        console.log(`Deleted backup ${s.id} (finished ${s.completedAt}).`);
    }
    state.sets = state.sets.filter((s) => !old.includes(s));
    saveState(key, out, state);
    return 0;
}

async function runApplyErasures(opts, project, out, identityRoot, io) {
    const { key } = await unlockFolder(out, project, io, { create: false });
    const state = loadState(key, out, project);
    prepareFiles(out, state, opts, identityRoot);
    const conn = await io.connect(project);
    try {
        const budget = new L.Budget(opts.budget ?? L.DEFAULT_BUDGET);
        const erasures = await readErasures(conn.db, budget);
        const er = L.applyErasuresToFiles(key, L.dataFiles(out, identityRoot), erasures);
        state.lastErasurePass = { at: new Date().toISOString(), erasures: erasures.length, ...er };
        saveState(key, out, state);
        console.log(`Erasures: ${erasures.length} finished, re-applied to ${er.files} files (${er.rewritten} rewritten, ${er.dropped} documents removed, ${er.changed} redacted). Reads used: ${budget.used}.`);
        return 0;
    } finally {
        await conn.close();
    }
}

async function runList(out, io) {
    const { config, key } = await unlockFolder(out, null, io, { create: false });
    const state = loadState(key, out, config.project);
    console.log(`Backups of ${config.project} in ${out}:`);
    for (const s of state.sets) {
        const docs = Object.values(s.counts).reduce((a, b) => a + b, 0);
        console.log(`  ${s.id}  finished ${s.completedAt}  ${docs} documents in ${Object.keys(s.counts).length} collections, events through chunk ${s.eventsThroughSeq}`);
    }
    if (state.current) console.log(`  ${state.current.id}  NOT FINISHED (run the backup again to carry on)`);
    const evs = state.events.chunks.reduce((a, c) => a + c.count, 0);
    console.log(`Event files: ${state.events.chunks.length} (${evs} lines). Erasures last re-applied: ${state.lastErasurePass ? state.lastErasurePass.at : 'never'}.`);
    return 0;
}

async function runRestore(opts, out, identityRoot, env, io) {
    const project = opts.project || 'demo-restore';
    const target = L.restoreTargetOk(project, env);
    if (!target.ok) throw new UsageError(`refusing: ${target.reason}`);
    const { config, key } = await unlockFolder(out, null, io, { create: false });
    const state = loadState(key, out, config.project);
    const set = opts.restore === 'latest' ? state.sets[state.sets.length - 1] : state.sets.find((s) => s.id === opts.restore);
    if (!set) throw new UsageError(`no finished backup "${opts.restore}" in ${out} (see --list)`);
    const identity = !opts['no-identity'];
    const docs = L.collectSet(key, out, identityRoot, set, state, { identity });
    console.log(`Restoring backup ${set.id} of ${config.project} (${docs.size} documents) into ${project} on ${env.FIRESTORE_EMULATOR_HOST}${identity ? '' : ', without identity files'}.`);

    const conn = await io.connect(project, { emulator: true });
    const { db, deps } = conn;
    try {
        const roots = [...new Set([...docs.keys()].map(L.collectionOf))].sort();
        for (const r of roots) {
            const n = (await db.collection(r).count().get()).data().count;
            if (n > 0) throw new UsageError(`refusing: ${project} on the emulator already holds ${r}; restore into an empty emulator`);
        }
        let batch = db.batch(), inBatch = 0, written = 0;
        for (const [p, d] of docs) {
            batch.set(db.doc(p), L.decodeValue(d, deps.types, db));
            if (++inBatch === 400) { await batch.commit(); written += inBatch; batch = db.batch(); inBatch = 0; }
        }
        if (inBatch) { await batch.commit(); written += inBatch; }

        // Read back: every root collection's count must match what the backup holds.
        let bad = 0;
        for (const r of roots) {
            const want = [...docs.keys()].filter((p) => L.collectionOf(p) === r && p.split('/').length === 2).length;
            const got = (await db.collection(r).count().get()).data().count;
            if (got !== want) { bad++; console.error(`  ${r}: ${got} restored, ${want} in the backup`); }
        }
        console.log(`Wrote ${written} documents in ${roots.length} collections; read-back ${bad ? 'DIFFERS' : 'matches'}.`);
        return bad ? 1 : 0;
    } finally {
        await conn.close();
    }
}

/** Returns the exit code. `io` lets tests supply the passphrase and the database. */
export async function main(argv = process.argv.slice(2), env = process.env, io = {}) {
    const { opts, positional } = parseArgs(argv, {
        flags: {
            project: 'string', out: 'string', 'identity-out': 'string', budget: 'int', prune: 'boolean',
            'keep-days': 'int', 'full-events': 'boolean', restore: 'string', 'no-identity': 'boolean',
            'apply-erasures': 'boolean', list: 'boolean',
        },
    });
    if (positional.length) throw new UsageError(`unexpected argument: ${positional[0]}`);
    if (opts.budget !== undefined && opts.budget < 50) throw new UsageError('--budget must be at least 50');
    const modes = ['restore', 'apply-erasures', 'list'].filter((m) => opts[m] !== undefined);
    if (modes.length > 1) throw new UsageError(`choose one of --${modes.join(', --')}`);
    const { out, identityRoot } = paths(opts);
    const full = {
        prompt: io.prompt || promptHidden,
        kdf: io.kdf,
        now: io.now,
        connect: io.connect || ((project, o = {}) => (o.emulator ? connect(project, null) : connectLive(project, env))),
    };
    if (opts.list) return runList(out, full);
    if (opts.restore !== undefined) return runRestore(opts, out, identityRoot, env, full);
    const project = namedProject(argv, env);
    if (opts['apply-erasures']) return runApplyErasures(opts, project, out, identityRoot, full);
    return runBackup(opts, project, out, identityRoot, full);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().then((code) => process.exit(code), (e) => {
        if (e instanceof UsageError || e instanceof GuardError) { console.error(e.message); process.exit(2); }
        if (e instanceof L.BackupError) { console.error(e.message); process.exit(1); }
        console.error(e);
        process.exit(1);
    });
}
