#!/usr/bin/env node
/**
 * App Check enforcement — read it, and change it, from a terminal.
 *
 * WHY THE SCRIPT EXISTS
 * ---------------------
 * App Check enforcement is the last protection standing between three
 * collections of students' in-progress writing and any anonymous caller.
 * `tests/audit-production-rules.mjs` confirms the exposure against production
 * on every rules deploy: `pendingSubmissions`, `teamDrafts` and `teamDecisions`
 * answer an unauthenticated read carrying no App Check token. Rules cannot
 * close them — students are anonymous, and per-team listeners mean `list`
 * cannot be narrowed either.
 *
 * The Firebase CLI has no App Check commands (checked against 13.35.1:
 * `apps:*` is app REGISTRATION only). The REST API does, so enforcement is
 * scriptable — `firebaseappcheck.googleapis.com`, `services.get` /
 * `services.patch`, `enforcementMode` ∈ OFF | UNENFORCED | ENFORCED.
 *
 * THE GUARD IS THE POINT
 * ----------------------
 * Enforcement rejects every request that arrives without a valid App Check
 * token. If the app is not minting tokens, that is EVERY request from EVERY
 * student and teacher, instantly, with no partial failure to notice first.
 *
 * The app mints tokens only when `APP_CHECK_SITE_KEY` is set —
 * `MARSVET_initAppCheck()` returns immediately on an empty key. So before the
 * script will turn enforcement on it checks the key in the **LIVE** bundle,
 * not the repo. Those are different questions, and the project has already
 * paid for confusing them: three security fixes sat green on `main` for six
 * hours while production served the previous build. A repo-only check would
 * happily enforce against a deployment that cannot answer.
 *
 * USAGE
 *   node scripts/app-check.mjs                      # status (read-only)
 *   node scripts/app-check.mjs --set UNENFORCED     # start collecting metrics
 *   node scripts/app-check.mjs --set ENFORCED       # only after metrics are clean
 *   node scripts/app-check.mjs --set OFF            # instant rollback
 *
 *   --service <id>   default firestore.googleapis.com
 *   --all            apply to every App Check-aware service
 *   --force          proceed past the live-site pre-flight (say why out loud)
 *
 * CREDENTIALS (either)
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/sa.json   the same service account
 *                                                  the deploy workflows use
 *   gcloud auth print-access-token                 whatever you are logged in as
 *
 * The account needs `firebaseappcheck.services.update` — in `roles/firebase.admin`
 * but NOT in the Hosting/rules deploy roles, so the deploy service account may
 * well be able to READ the setting and not write it. The script says which it is
 * rather than failing obscurely.
 */

import { execFileSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'ar-vet';
const LIVE = (process.env.BASE_URL || 'https://ar-vet.web.app').replace(/\/+$/, '');
const API = 'https://firebaseappcheck.googleapis.com/v1';

// The services App Check can gate for the project. Firestore is the one that
// matters here; the others are listed so `--all` and the status view do not
// quietly cover less than they appear to.
const SERVICES = [
    'firestore.googleapis.com',
    'firebasestorage.googleapis.com',
    'identitytoolkit.googleapis.com',
];

const MODES = ['OFF', 'UNENFORCED', 'ENFORCED'];

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

function parseArgs(argv) {
    const out = { set: null, service: null, all: false, force: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        // `--set` with no value must NOT collapse to "no change requested":
        // an empty string is falsy, so it would sail past the validation
        // below AND past `if (!args.set)` in main, and the run would print a
        // reassuring status having been asked to change something. A sentinel
        // keeps it a value that fails validation loudly.
        if (a === '--set') out.set = String(argv[++i] ?? '<missing>').toUpperCase();
        else if (a === '--service') out.service = argv[++i];
        else if (a === '--all') out.all = true;
        else if (a === '--force') out.force = true;
        else if (a === '--help' || a === '-h') out.help = true;
        else throw new Error(`unknown argument: ${a}`);
    }
    if (out.set && !MODES.includes(out.set)) {
        throw new Error(`--set must be one of ${MODES.join(' | ')}, got "${out.set}"`);
    }
    return out;
}

// ---------------------------------------------------------------------------
// auth
// ---------------------------------------------------------------------------

/** Mint an access token from a service-account JSON, with no dependencies. */
async function tokenFromServiceAccount(path) {
    const sa = JSON.parse(readFileSync(path, 'utf8'));
    if (!sa.client_email || !sa.private_key) {
        throw new Error(`${path} is not a service-account key (no client_email / private_key)`);
    }
    const now = Math.floor(Date.now() / 1000);
    const claim = {
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
    };
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claim)}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');

    const res = await fetch(claim.aud, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${unsigned}.${sig}`,
        }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
        throw new Error(`token exchange failed: ${body.error_description || body.error || res.status}`);
    }
    return { token: body.access_token, via: `service account ${sa.client_email}` };
}

function tokenFromGcloud() {
    // `shell: true` on Windows, where gcloud ships as gcloud.CMD — a batch
    // file. execFileSync does not consult PATHEXT, so without the shell the call
    // throws a bare ENOENT on every Windows machine that HAS gcloud
    // installed and working, and the operator is told "no credentials".
    //
    // Safe to shell out here: the command and its arguments are fixed
    // literals, and nothing from argv or the environment reaches them.
    const token = execFileSync('gcloud', ['auth', 'print-access-token'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
    }).trim();
    if (!token) throw new Error('gcloud returned an empty token');
    return { token, via: 'gcloud auth print-access-token' };
}

async function getAuth() {
    const sa = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (sa) {
        try { return await tokenFromServiceAccount(sa); }
        catch (e) { throw new Error(`GOOGLE_APPLICATION_CREDENTIALS is set but unusable — ${e.message}`); }
    }
    try { return tokenFromGcloud(); }
    catch (e) {
        throw new Error(
            'no credentials. Either:\n' +
            '  export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json\n' +
            '  (the same key the deploy workflows use — the FIREBASE_SERVICE_ACCOUNT secret)\n' +
            'or:\n' +
            '  gcloud auth login && gcloud config set project ' + PROJECT);
    }
}

// ---------------------------------------------------------------------------
// api
// ---------------------------------------------------------------------------

async function call(method, path, token, body) {
    const res = await fetch(`${API}/${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = json.error || {};
        const e = new Error(err.message || `HTTP ${res.status}`);
        e.status = err.status || res.status;
        throw e;
    }
    return json;
}

const getService = (svc, token) =>
    call('GET', `projects/${PROJECT}/services/${svc}`, token);

const setService = (svc, mode, token) =>
    call('PATCH', `projects/${PROJECT}/services/${svc}?updateMask=enforcementMode`,
        token, { name: `projects/${PROJECT}/services/${svc}`, enforcementMode: mode });

// ---------------------------------------------------------------------------
// the pre-flight
// ---------------------------------------------------------------------------

/**
 * Is the LIVE bundle configured to mint App Check tokens?
 *
 * Deliberately reads production, not the repo. A site key committed but not
 * deployed mints nothing, and enforcing against that deployment rejects every
 * request the app makes.
 */
async function liveSiteKeyConfigured() {
    let src;
    try {
        const res = await fetch(`${LIVE}/firebase-config.js`, { headers: { 'Cache-Control': 'no-cache' } });
        if (!res.ok) return { ok: false, why: `could not fetch ${LIVE}/firebase-config.js (HTTP ${res.status})` };
        src = await res.text();
    } catch (e) {
        return { ok: false, why: `could not reach ${LIVE} — ${e.message}` };
    }
    // `window.APP_CHECK_SITE_KEY = window.APP_CHECK_SITE_KEY || '<key>';`
    const m = src.match(/APP_CHECK_SITE_KEY\s*=\s*window\.APP_CHECK_SITE_KEY\s*\|\|\s*'([^']*)'/);
    if (!m) return { ok: false, why: 'APP_CHECK_SITE_KEY is not in the served firebase-config.js at all' };
    if (!m[1]) return { ok: false, why: 'the served firebase-config.js has an EMPTY APP_CHECK_SITE_KEY' };
    return { ok: true, key: m[1].slice(0, 8) + '…' };
}

function repoSiteKey() {
    try {
        const src = readFileSync(resolve(repo, 'ar-app/firebase-config.js'), 'utf8');
        const m = src.match(/APP_CHECK_SITE_KEY\s*=\s*window\.APP_CHECK_SITE_KEY\s*\|\|\s*'([^']*)'/);
        return m ? m[1] : null;
    } catch (e) { return null; }
}

// ---------------------------------------------------------------------------

const HELP = `
App Check enforcement for ${PROJECT}

  node scripts/app-check.mjs                   status (read-only)
  node scripts/app-check.mjs --set UNENFORCED  collect metrics, reject nothing
  node scripts/app-check.mjs --set ENFORCED    reject unverified requests
  node scripts/app-check.mjs --set OFF         instant rollback

  --service <id>  default firestore.googleapis.com
  --all           every service listed above
  --force         proceed past the live-site pre-flight

Order matters. See docs/APPCHECK.md — site key, deploy, days of clean metrics,
THEN enforce. Enforcing before the live app mints tokens takes it down for
every student at once.
`.trim();

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) { console.log(HELP); return; }

    const services = args.all ? SERVICES : [args.service || SERVICES[0]];

    let auth;
    try { auth = await getAuth(); }
    catch (e) { console.error('[app-check] ' + e.message); process.exit(2); }

    console.log(`[app-check] project ${PROJECT}   auth: ${auth.via}\n`);

    // ── status ──────────────────────────────────────────────────────────
    const current = {};
    for (const svc of services) {
        try {
            const s = await getService(svc, auth.token);
            current[svc] = s.enforcementMode || 'UNSPECIFIED';
        } catch (e) {
            current[svc] = `error: ${e.status || ''} ${e.message}`.trim();
        }
    }
    for (const [svc, mode] of Object.entries(current)) {
        console.log(`  ${svc.padEnd(34)} ${mode}`);
    }

    const repoKey = repoSiteKey();
    const live = await liveSiteKeyConfigured();
    console.log(`\n  site key in repo   ${repoKey ? 'set (' + repoKey.slice(0, 8) + '…)' : 'EMPTY — the app mints no tokens'}`);
    console.log(`  site key in LIVE   ${live.ok ? 'set (' + live.key + ')' : 'EMPTY — ' + live.why}`);

    if (!args.set) {
        console.log('\n  read-only. Pass --set to change anything.');
        if (!live.ok) {
            console.log('  While the live site key is empty, ENFORCED would reject every');
            console.log('  request from every student and teacher. See docs/APPCHECK.md.');
        }
        return;
    }

    // ── the guard ───────────────────────────────────────────────────────
    // --force skips the refusal and falls through to the warning below.
    if (args.set === 'ENFORCED' && !live.ok && !args.force) {
        console.error('\n[app-check] REFUSING to enable enforcement.');
        console.error('  ' + live.why);
        console.error('');
        console.error('  MARSVET_initAppCheck() returns immediately on an empty site key, so');
        console.error('  the live app is minting NO App Check tokens. Enforcing now rejects');
        console.error('  every Firestore request from every student and teacher at once.');
        console.error('');
        console.error('  Do this instead (docs/APPCHECK.md has the detail):');
        console.error('    1. create a reCAPTCHA v3 site key, allow ar-vet.web.app');
        console.error('    2. set APP_CHECK_SITE_KEY in ar-app/firebase-config.js, merge, deploy');
        console.error('    3. node scripts/app-check.mjs --set UNENFORCED   (metrics only)');
        console.error('    4. watch Console → App Check until verified ≈ 100%');
        console.error('    5. node scripts/app-check.mjs --set ENFORCED');
        console.error('');
        console.error('  --force overrides this. It is the wrong answer during a live session.');
        process.exit(1);
    }
    if (args.set === 'ENFORCED' && !live.ok && args.force) {
        console.warn('\n[app-check] --force: enforcing with NO live site key. Expect total outage.');
    }

    // ── apply ───────────────────────────────────────────────────────────
    console.log('');
    let failed = false;
    for (const svc of services) {
        try {
            const s = await setService(svc, args.set, auth.token);
            console.log(`  ${svc.padEnd(34)} ${current[svc]} → ${s.enforcementMode}`);
        } catch (e) {
            failed = true;
            const denied = /PERMISSION_DENIED/.test(String(e.status)) || /permission/i.test(e.message);
            console.error(`  ${svc.padEnd(34)} FAILED: ${e.message}`);
            if (denied) {
                console.error('      This account can read App Check but not change it.');
                console.error('      Needs firebaseappcheck.services.update (roles/firebase.admin).');
                console.error('      The Hosting/rules deploy service account usually does NOT have it.');
            }
        }
    }
    if (failed) process.exit(1);
    console.log('\n[app-check] done. Roll back any time with --set OFF.');
}

// The argument parser and the two site-key readers are the parts that decide
// whether a catastrophic change is allowed through. Exported so they can be
// tested without credentials and without touching the live project.
export { parseArgs, liveSiteKeyConfigured, repoSiteKey, MODES, SERVICES };

// Only talk to Google when run as a script — importing the module must not
// authenticate, read production, or change anything.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => { console.error('[app-check] ' + (e && e.message || e)); process.exit(2); });
}
