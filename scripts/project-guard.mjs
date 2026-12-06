/**
 * project-guard.mjs — which Firebase project an admin script acts on.
 *
 * The destructive scripts (wipe-firebase, wipe-firestore, purge-auth-accounts,
 * repair-pseudonym-ids, set-teacher-pin) used to fall back to `ar-vet`, the
 * live project, when no project was named, and `--project` could disagree
 * with the service-account key in use. A run pointed at the wrong key, or a
 * bare `--confirm` typed from shell history, acted on production.
 *
 * Now the operator names the project every time, and the key must belong to
 * it:
 *   - `--project <id>` (or `--project=<id>`), else FIREBASE_PROJECT_ID;
 *     nothing at all is refused;
 *   - the key's own `project_id` must be that project;
 *   - a live (non-dry) run of a destructive script must repeat the project
 *     as `--confirm=<id>`, so the confirmation says what it confirms.
 *
 * Pure functions, exported for tests/unit/admin-script-guards.test.mjs.
 * Importing this module reads and runs nothing.
 */
import { readFileSync } from 'node:fs';

/** A refused invocation: printed without a stack, exit code 2. */
export class GuardError extends Error {}

/** The value of `--flag <v>` or `--flag=<v>` in argv, or null. */
export function flagValue(argv, flag) {
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === flag) return argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '';
        if (a.startsWith(flag + '=')) return a.slice(flag.length + 1);
    }
    return null;
}

/** The project the operator named: --project, else FIREBASE_PROJECT_ID. Never a default. */
export function namedProject(argv, env = {}) {
    const p = flagValue(argv, '--project') ?? env.FIREBASE_PROJECT_ID ?? null;
    if (!p) {
        throw new GuardError('Name the project: --project <id> (or FIREBASE_PROJECT_ID). ' +
            'There is no default, so a run never lands on the live project by accident.');
    }
    if (!/^[a-z][a-z0-9-]{4,29}$/.test(p)) throw new GuardError(`"${p}" is not a Firebase project id.`);
    return p;
}

/** The key's project_id must be the named project. Returns the parsed key. */
export function checkKey(keyPath, projectId, read = (p) => readFileSync(p, 'utf8')) {
    if (!keyPath) {
        throw new GuardError('No service-account key. Set GOOGLE_APPLICATION_CREDENTIALS or pass --key <path>.');
    }
    let json;
    try { json = JSON.parse(read(keyPath)); } catch (e) {
        throw new GuardError(`Could not read the service-account JSON at ${keyPath}: ${e.message}`);
    }
    if (json.project_id !== projectId) {
        throw new GuardError(`The key belongs to project "${json.project_id}", not "${projectId}". ` +
            'Use that project\'s key, or name the project the key is for.');
    }
    return json;
}

/**
 * How an admin script signs in. KEYLESS is the default: with no key file, the
 * Admin SDK uses gcloud's application-default credentials, best as the deploy
 * service account by impersonation, so no key exists to leak:
 *
 *   gcloud auth application-default login \
 *     --impersonate-service-account=firebase-adminsdk-fbsvc@<project>.iam.gserviceaccount.com
 *
 * (Your account needs roles/iam.serviceAccountTokenCreator on that service
 * account.) Those credentials name no project, so the target is the one the
 * operator named (--project), and a live destructive run repeats it
 * (--confirm=<id>). A service-account KEY still works and must still belong
 * to the named project; an application-default file passed in its place is
 * used as it is.
 *
 * Returns { kind: 'key', serviceAccount } or { kind: 'adc' }.
 */
export function adminCredential(keyPath, projectId, read = (p) => readFileSync(p, 'utf8')) {
    if (!keyPath) return { kind: 'adc' };
    let json;
    try { json = JSON.parse(read(keyPath)); } catch (e) {
        throw new GuardError(`Could not read the credentials JSON at ${keyPath}: ${e.message}`);
    }
    if (json && json.type === 'service_account') {
        return { kind: 'key', serviceAccount: checkKey(keyPath, projectId, () => JSON.stringify(json)) };
    }
    if (json && ['authorized_user', 'impersonated_service_account', 'external_account'].includes(json.type)) {
        return { kind: 'adc' };
    }
    throw new GuardError(`${keyPath} is not a Google credentials file (type "${json && json.type}").`);
}

/** One log line saying how this run signs in; never the credential itself. */
export function describeCredential(cred, projectId) {
    return cred.kind === 'key'
        ? `Signing in with a service-account key for ${projectId} (keyless works too: see scripts/project-guard.mjs).`
        : `Signing in without a key (gcloud application-default credentials), acting on ${projectId}.`;
}

/**
 * A live run must say which project it confirms: `--confirm=<projectId>`.
 * Returns true for a confirmed live run, false for a dry run (no --confirm).
 * A bare `--confirm`, or one naming another project, is refused.
 */
export function confirmedLive(argv, projectId) {
    const c = flagValue(argv, '--confirm');
    if (c === null) return false;
    if (c !== projectId) {
        throw new GuardError(`To act on "${projectId}", confirm it by name: --confirm=${projectId}` +
            (c ? ` (you confirmed "${c}")` : ''));
    }
    return true;
}

/** Print a refusal and exit 2; rethrow anything else. */
export function exitOnGuardError(e) {
    if (e instanceof GuardError) {
        console.error(e.message);
        process.exit(2);
    }
    throw e;
}
