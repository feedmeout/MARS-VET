/**
 * Shared target guard and plumbing for the PX usability-sandbox scripts:
 * px-provision, px-reset, px-teardown and px-sim.
 *
 * Those scripts write with the Admin SDK, which bypasses firestore.rules, so
 * the check in px-lib.mjs is the only thing between them and the research
 * project. It is an allowlist, the inverse of the older operator scripts'
 * `FIREBASE_PROJECT_ID || 'ar-vet'` default. Exactly two targets are accepted:
 *
 *   emulator  FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST both
 *             set, both on a loopback host; project id from
 *             FIREBASE_PROJECT_ID, default demo-ar-vet-px, and it must start
 *             with "demo-" (a project no Firebase backend serves); and no
 *             GOOGLE_APPLICATION_CREDENTIALS, so a real key can never ride
 *             along with a run that later loses its emulator variables.
 *   sandbox   FIREBASE_PROJECT_ID exactly "ar-vet-px", no emulator variables,
 *             and GOOGLE_APPLICATION_CREDENTIALS naming a service-account key
 *             whose own project_id is ar-vet-px.
 *
 * Anything else exits 2 before firebase-admin is imported, so a refused run
 * cannot open a connection. After connecting, the app's project id is checked
 * against the target, and every run except `px-provision --init-sandbox` also
 * requires the marker document pxSandbox/marker ({ px: true, projectId }). No
 * firestore.rules match covers pxSandbox, so no browser can write it on any
 * project; only the PX scripts can, and only after the checks above.
 *
 * Run the scripts from the repo root with firebase-admin installed there:
 *   npm install --no-save firebase-admin@^13.0.0
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';

export const PX_PROJECT_ID = 'ar-vet-px';
export const EMULATOR_DEFAULT_PROJECT_ID = 'demo-ar-vet-px';
export const RESEARCH_PROJECT_ID = 'ar-vet';
export const MARKER_COLLECTION = 'pxSandbox';
export const MARKER_DOC = 'marker';
export const PX_EMAIL_DOMAIN = 'example.org';
export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A refused or malformed invocation: printed without a stack, exit code 2. */
export class UsageError extends Error {
    constructor(message) {
        super(message);
        this.name = 'UsageError';
        this.exitCode = 2;
    }
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function emulatorHostIsLoopback(value) {
    const v = String(value || '').trim();
    const m = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(v);
    if (!m) return false;
    const port = Number(m[2]);
    return LOOPBACK.has(m[1].toLowerCase()) && port > 0 && port < 65536;
}

/**
 * Decide the target from the environment alone. Pure: reads nothing but the
 * object it is given, so the refusals are testable without firebase-admin.
 *
 * @returns {{ok: true, mode: 'emulator'|'sandbox', projectId: string,
 *            credentialsPath: string|null, firestoreHost: string|null,
 *            authHost: string|null}
 *          | {ok: false, reason: string}}
 */
export function resolveTarget(env = {}) {
    const fsHost = env.FIRESTORE_EMULATOR_HOST || '';
    const authHost = env.FIREBASE_AUTH_EMULATOR_HOST || '';
    const projectEnv = String(env.FIREBASE_PROJECT_ID || '').trim();
    const creds = env.GOOGLE_APPLICATION_CREDENTIALS || '';

    if (projectEnv === RESEARCH_PROJECT_ID) {
        return { ok: false, reason: `FIREBASE_PROJECT_ID is "${RESEARCH_PROJECT_ID}": this tool never targets the research project` };
    }

    let target;
    if (fsHost || authHost) {
        if (projectEnv === PX_PROJECT_ID) {
            return { ok: false, reason: `FIREBASE_PROJECT_ID is "${PX_PROJECT_ID}" but ${fsHost ? 'FIRESTORE_EMULATOR_HOST' : 'FIREBASE_AUTH_EMULATOR_HOST'} is set: unset FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST to target the sandbox, or unset FIREBASE_PROJECT_ID to use the emulators` };
        }
        if (!fsHost || !authHost) {
            return { ok: false, reason: `${fsHost ? 'FIREBASE_AUTH_EMULATOR_HOST' : 'FIRESTORE_EMULATOR_HOST'} is not set: set BOTH emulator variables or neither (with one, firebase-admin sends the other service to a real project)` };
        }
        if (!emulatorHostIsLoopback(fsHost) || !emulatorHostIsLoopback(authHost)) {
            return { ok: false, reason: `emulator hosts must be loopback host:port (got "${fsHost}" and "${authHost}")` };
        }
        if (creds) {
            return { ok: false, reason: 'GOOGLE_APPLICATION_CREDENTIALS is set during an emulator run: unset it so a real key is never paired with this run' };
        }
        const projectId = projectEnv || EMULATOR_DEFAULT_PROJECT_ID;
        if (!/^demo-[a-z0-9-]+$/.test(projectId)) {
            return { ok: false, reason: `FIREBASE_PROJECT_ID is "${projectId}": emulator runs need a demo- project id, which no Firebase backend serves` };
        }
        target = { ok: true, mode: 'emulator', projectId, credentialsPath: null, firestoreHost: fsHost, authHost };
    } else {
        if (!projectEnv) {
            return { ok: false, reason: `FIREBASE_PROJECT_ID is required: "${PX_PROJECT_ID}" for the sandbox, or run against the emulators` };
        }
        if (projectEnv !== PX_PROJECT_ID) {
            return { ok: false, reason: `FIREBASE_PROJECT_ID is "${projectEnv}"; the only real project this tool accepts is "${PX_PROJECT_ID}"` };
        }
        if (!creds) {
            return { ok: false, reason: `GOOGLE_APPLICATION_CREDENTIALS must point at the ${PX_PROJECT_ID} service-account key` };
        }
        target = { ok: true, mode: 'sandbox', projectId: PX_PROJECT_ID, credentialsPath: creds, firestoreHost: null, authHost: null };
    }

    // Ambient project settings firebase-admin or the Google client libraries
    // may consult. Each must agree with the target or be absent.
    for (const name of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
        if (env[name] && env[name] !== target.projectId) {
            return { ok: false, reason: `${name} is "${env[name]}" but the target is "${target.projectId}"` };
        }
    }
    if (env.FIREBASE_CONFIG) {
        let cfg = null;
        try { cfg = JSON.parse(env.FIREBASE_CONFIG); } catch (e) { cfg = null; }
        if (!cfg || typeof cfg !== 'object') {
            return { ok: false, reason: 'FIREBASE_CONFIG is set to something other than inline JSON; unset it' };
        }
        if (cfg.projectId && cfg.projectId !== target.projectId) {
            return { ok: false, reason: `FIREBASE_CONFIG names project "${cfg.projectId}" but the target is "${target.projectId}"` };
        }
    }
    return target;
}

/**
 * Cross-check the service-account key against the target, so a key for the
 * research project cannot be used under a sandbox project id.
 * @returns {{ok: true, serviceAccount: object} | {ok: false, reason: string}}
 */
export function checkCredentials(target, read = (p) => readFileSync(p, 'utf8')) {
    if (target.mode !== 'sandbox') return { ok: true, serviceAccount: null };
    let json;
    try {
        json = JSON.parse(read(target.credentialsPath));
    } catch (e) {
        return { ok: false, reason: `cannot read the key at GOOGLE_APPLICATION_CREDENTIALS (${e.message})` };
    }
    if (!json || json.type !== 'service_account') {
        return { ok: false, reason: 'GOOGLE_APPLICATION_CREDENTIALS is not a service-account key' };
    }
    if (json.project_id !== target.projectId) {
        return { ok: false, reason: `the key belongs to project "${json.project_id}", not "${target.projectId}"` };
    }
    return { ok: true, serviceAccount: json };
}

/** Resolve the target or exit 2. Runs before any firebase-admin import. */
export function guardOrExit(env = process.env) {
    const target = resolveTarget(env);
    if (!target.ok) {
        console.error(`refusing: ${target.reason}`);
        process.exit(2);
    }
    const creds = checkCredentials(target);
    if (!creds.ok) {
        console.error(`refusing: ${creds.reason}`);
        process.exit(2);
    }
    target.serviceAccount = creds.serviceAccount;
    return target;
}

export function printBanner(target, script, dryRun) {
    console.log(`Script:  ${script}`);
    console.log(`Project: ${target.projectId}`);
    console.log(`Mode:    ${target.mode === 'emulator'
        ? `EMULATOR (Firestore ${target.firestoreHost}, Auth ${target.authHost})`
        : 'PX SANDBOX (ar-vet-px, real project)'}${dryRun ? ' · DRY-RUN (no writes)' : ''}`);
}

/**
 * Import firebase-admin and connect. Only ever called after guardOrExit.
 * `requireMarker` is false for `px-provision --init-sandbox` alone.
 */
export async function connect(target, { requireMarker = true } = {}) {
    // Credentials are explicit (a key, or none for the emulators), so the
    // Google client libraries have no reason to probe for a GCE metadata
    // server; without the setting they do, and print a lookup warning.
    if (!process.env.METADATA_SERVER_DETECTION) process.env.METADATA_SERVER_DETECTION = 'none';
    let appMod, fsMod, authMod;
    try {
        appMod = await import('firebase-admin/app');
        fsMod = await import('firebase-admin/firestore');
        authMod = await import('firebase-admin/auth');
    } catch (err) {
        console.error(`firebase-admin is not installed where Node can find it from scripts/.

  npm install --no-save firebase-admin@^13.0.0     # from the repo root
`);
        process.exit(2);
    }
    const options = { projectId: target.projectId };
    if (target.mode === 'sandbox') options.credential = appMod.cert(target.serviceAccount);
    const app = appMod.initializeApp(options, `px-${process.pid}`);
    if (app.options.projectId !== target.projectId) {
        console.error(`refusing: the Admin app resolved project "${app.options.projectId}", not "${target.projectId}"`);
        process.exit(2);
    }
    const db = fsMod.getFirestore(app);
    const auth = authMod.getAuth(app);
    const ctx = {
        target, app, db, auth,
        FieldValue: fsMod.FieldValue,
        FieldPath: fsMod.FieldPath,
        Timestamp: fsMod.Timestamp,
    };
    if (requireMarker) await requireSandboxMarker(ctx);
    return ctx;
}

export async function requireSandboxMarker(ctx) {
    const snap = await ctx.db.collection(MARKER_COLLECTION).doc(MARKER_DOC).get();
    const data = snap.exists ? snap.data() : null;
    if (!data || data.px !== true || data.projectId !== ctx.target.projectId) {
        console.error(`refusing: ${MARKER_COLLECTION}/${MARKER_DOC} is missing or names another project. ` +
            'This is not an initialised PX sandbox; run px-provision --init-sandbox there first.');
        process.exit(2);
    }
    return data;
}

/**
 * The address firestore.rules grants admin to by name (isDesignatedAdmin),
 * read from the rules so there is one copy. An account with it would read
 * every sandbox slot's data, so it must never exist in the sandbox.
 */
export function designatedAdminEmail(rulesSource = readFileSync(join(REPO_ROOT, 'firestore.rules'), 'utf8')) {
    const m = /request\.auth\.token\.email == '([^']+)'/.exec(rulesSource);
    return m ? m[1].toLowerCase() : null;
}

/** Every address the scripts write is a sandbox address, never the admin's. */
export function assertSandboxEmail(email, admin = designatedAdminEmail()) {
    const e = String(email || '').toLowerCase();
    if (admin && e === admin) throw new UsageError(`refusing: ${email} is the designated admin address`);
    if (!e.endsWith('@' + PX_EMAIL_DOMAIN)) throw new UsageError(`refusing: ${email} is not an @${PX_EMAIL_DOMAIN} address`);
    return email;
}

/** Refuse a project whose Auth already holds the designated admin account. */
export async function refuseDesignatedAdminAccount(ctx) {
    const admin = designatedAdminEmail();
    if (!admin) return;
    try {
        await ctx.auth.getUserByEmail(admin);
    } catch (e) {
        if (e.code === 'auth/user-not-found') return;
        throw e;
    }
    throw new UsageError('refusing: the designated admin account exists in this project, and it would see every ' +
        'sandbox slot. Delete it from the sandbox (Authentication > Users) and re-run.');
}

// ─── Arguments ──────────────────────────────────────────────────────────────

/**
 * Strict parser. `spec.flags` maps a flag name to 'boolean' | 'string' |
 * 'int'; `spec.aliases` maps an alternative name to a flag name. Accepts
 * `--name value` and `--name=value`. An unknown flag, a missing value or a
 * non-integer for an int flag throws UsageError.
 */
export function parseArgs(argv, spec) {
    const opts = {};
    const positional = [];
    const flags = spec.flags || {};
    const aliases = spec.aliases || {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (!a.startsWith('--')) { positional.push(a); continue; }
        let name = a.slice(2);
        let value;
        const eq = name.indexOf('=');
        if (eq !== -1) { value = name.slice(eq + 1); name = name.slice(0, eq); }
        if (aliases[name]) name = aliases[name];
        const type = flags[name];
        if (!type) throw new UsageError(`unknown argument: ${a}`);
        if (type === 'boolean') {
            if (value !== undefined) throw new UsageError(`--${name} takes no value`);
            opts[name] = true;
            continue;
        }
        if (value === undefined) {
            value = argv[i + 1];
            if (value === undefined || value.startsWith('--')) throw new UsageError(`--${name} needs a value`);
            i++;
        }
        if (type === 'int') {
            if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a whole number`);
            opts[name] = Number(value);
        } else {
            if (!value) throw new UsageError(`--${name} needs a value`);
            opts[name] = value;
        }
    }
    return { opts, positional };
}

/** "PX07" / "px07" / "px7" -> 7; "all" -> 'all'; anything else -> null. */
export function parseAccount(value, { allowAll = false } = {}) {
    const v = String(value || '').trim();
    if (allowAll && v.toLowerCase() === 'all') return 'all';
    const m = /^px(\d{1,2})$/i.exec(v);
    if (!m) return null;
    const n = Number(m[1]);
    return (n >= 1 && n <= 99) ? n : null;
}

// ─── Credentials file ───────────────────────────────────────────────────────

export function defaultCredentialsPath(target, home = homedir()) {
    return join(home, '.px-sandbox',
        target.mode === 'emulator' ? 'px-accounts-emulator.csv' : 'px-accounts.csv');
}

/** The nearest existing ancestor, resolved through symlinks. */
function realAncestor(p) {
    let cur = resolve(p);
    while (!existsSync(cur)) {
        const up = dirname(cur);
        if (up === cur) return cur;
        cur = up;
    }
    try { return join(realpathSync(cur), relative(cur, resolve(p))); } catch (e) { return resolve(p); }
}

/** True when `p` resolves (through symlinks) to a place inside the repo. */
export function isInsideRepo(p, repoRoot = REPO_ROOT) {
    let root = resolve(repoRoot);
    try { root = realpathSync(root); } catch (e) { /* keep the resolved path */ }
    const rel = relative(root, realAncestor(p));
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function resolveCredentialsPath(target, out) {
    const path = resolve(out || defaultCredentialsPath(target));
    if (isInsideRepo(path)) {
        throw new UsageError(`refusing to write credentials inside the repository (${path}); use a path outside it`);
    }
    return path;
}

const CSV_HEADER = ['account', 'uid', 'email', 'password', 'updated_at'];

export function readAccountsCsv(path) {
    if (!existsSync(path)) return new Map();
    const rows = new Map();
    const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean);
    const head = (lines.shift() || '').split(',');
    for (const line of lines) {
        const cells = line.split(',');
        const row = Object.fromEntries(head.map((h, i) => [h, cells[i] || '']));
        if (row.uid) rows.set(row.uid, row);
    }
    return rows;
}

/** Write the whole table with owner-only permissions (dir 0700, file 0600). */
export function writeAccountsCsv(path, rows) {
    const dir = dirname(path);
    // Tighten the directory only when it is ours: one the call created, or
    // the default ~/.px-sandbox. A folder the operator named keeps its mode.
    const created = mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (created || basename(dir) === '.px-sandbox') {
        try { chmodSync(dir, 0o700); } catch (e) { /* the file mode below still applies */ }
    }
    const sorted = [...rows.values()].sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
    const body = [CSV_HEADER.join(',')]
        .concat(sorted.map((r) => CSV_HEADER.map((h) => String(r[h] ?? '').replace(/[,\r\n]/g, ' ')).join(',')))
        .join('\n') + '\n';
    writeFileSync(path, body, { mode: 0o600 });
    chmodSync(path, 0o600);
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** 16 characters from an unambiguous alphabet: about 92 bits. */
export function generatePassword(length = 16) {
    let out = '';
    for (let i = 0; i < length; i++) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    return out;
}

// ─── Firestore helpers ──────────────────────────────────────────────────────

export function chunk(list, size = 30) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
}

/** Every doc whose id starts with `prefix`. */
export async function docsWithIdPrefix(ctx, collection, prefix) {
    const id = ctx.FieldPath.documentId();
    const snap = await ctx.db.collection(collection)
        .where(id, '>=', prefix)
        .where(id, '<', prefix + '')
        .get();
    return snap.docs.map((d) => d.ref);
}

export async function docsWhere(ctx, collection, field, op, value) {
    const snap = await ctx.db.collection(collection).where(field, op, value).get();
    return snap.docs.map((d) => d.ref);
}

export async function docsWhereIn(ctx, collection, field, values) {
    const refs = [];
    for (const part of chunk([...new Set(values)].filter(Boolean))) {
        refs.push(...await docsWhere(ctx, collection, field, 'in', part));
    }
    return refs;
}

/**
 * Delete refs through one BulkWriter. Returns the number that failed; the
 * caller turns a non-zero count into exit code 1.
 */
export async function deleteRefs(ctx, refs) {
    if (!refs.length) return 0;
    const writer = ctx.db.bulkWriter();
    let failed = 0;
    writer.onWriteError((err) => {
        if (err.failedAttempts < 3) return true;
        failed++;
        console.error(`  delete failed: ${err.documentRef.path} (${err.message})`);
        return false;
    });
    const seen = new Set();
    for (const ref of refs) {
        if (seen.has(ref.path)) continue;
        seen.add(ref.path);
        writer.delete(ref).catch(() => { /* counted in onWriteError */ });
    }
    await writer.close();
    return failed;
}

/** [collection path, count] pairs, one per collection the refs live in. */
export function summariseRefs(refs) {
    const counts = new Map();
    const seen = new Set();
    for (const ref of refs) {
        if (seen.has(ref.path)) continue;
        seen.add(ref.path);
        const collection = ref.path.split('/').slice(0, -1).join('/');
        counts.set(collection, (counts.get(collection) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** Run main(), mapping UsageError to exit 2 and anything else to exit 1. */
export function runMain(main) {
    main().catch((err) => {
        if (err instanceof UsageError) {
            console.error(err.message);
            process.exit(2);
        }
        console.error(err);
        process.exit(1);
    });
}
