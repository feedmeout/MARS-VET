#!/usr/bin/env node
/**
 * One-time setup of the PX usability sandbox's own Firebase project,
 * ar-vet-px, through the Firebase CLI that `cd tests && npm ci` installs
 * (tests/node_modules/.bin/firebase, firebase.cmd on Windows). The steps the
 * CLI cannot take (Email/Password sign-in, turning off sign-up, the
 * service-account key) are printed as console links.
 *
 * Usage, from the repo root (Windows cmd: node scripts\px-setup.mjs …):
 *   node scripts/px-setup.mjs check                    what exists so far
 *   node scripts/px-setup.mjs create --location eur3   the project, its web app, the default
 *                                                      Firestore database and the Hosting
 *                                                      site, each only when missing; then
 *                                                      prints the web-app config
 *   node scripts/px-setup.mjs config                   prints the web-app config again
 *   node scripts/px-setup.mjs deploy                   rules, indexes and the site, once the
 *                                                      config is in ar-app/firebase-config.js
 * Every subcommand takes --dry-run: it prints the exact CLI commands and runs
 * none of them.
 *
 * The project id is the constant ar-vet-px; nothing on the command line or in
 * the environment can change it. Refused before any CLI call (exit 2): an
 * argument that names another project, or any --project; FIREBASE_PROJECT_ID,
 * GCLOUD_PROJECT and the other project variables set to anything else; a
 * GOOGLE_APPLICATION_CREDENTIALS key for another project; FIREBASE_TOKEN
 * (the CLI would act as that token's account instead of `firebase login`);
 * the emulator variables; and a .firebaserc that sets a default project or
 * any alias (the CLI resolves `--project ar-vet-px` through an alias of that
 * name). Every CLI command names `--project ar-vet-px` or no project at all,
 * `firebase use` is never run, and a deploy is always
 * `--only firestore:rules,firestore:indexes,hosting`. A deploy also needs
 * MARSVET_PX_FIREBASE_CONFIG filled in with none of the research project's
 * values, its appId among ar-vet-px's web apps, and ar-vet-px as the default
 * Hosting site: the app selects the sandbox config by that hostname alone.
 * The Firestore location is required and never read from ar-vet: it cannot
 * change once the database exists.
 *
 * Exit codes: 0 done (check: everything is in place), 1 a CLI step failed or
 * (check) something is still missing, 2 refused or malformed.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PX_PROJECT_ID, RESEARCH_PROJECT_ID, REPO_ROOT, UsageError, parseArgs, runMain } from './px-lib.mjs';

export const DISPLAY_NAME = 'MARS-VET PX';
export const DEPLOY_ONLY = 'firestore:rules,firestore:indexes,hosting';
export const DEFAULT_DATABASE = '(default)';
export const APP_ID_PLACEHOLDER = 'APP_ID';
export const SUBCOMMANDS = ['check', 'create', 'config', 'deploy'];
const SPEC = { flags: { 'dry-run': 'boolean', location: 'string' } };

export const CONSOLE = {
    authProviders: `https://console.firebase.google.com/project/${PX_PROJECT_ID}/authentication/providers`,
    authSettings: `https://console.firebase.google.com/project/${PX_PROJECT_ID}/authentication/settings`,
    serviceAccount: `https://console.firebase.google.com/project/${PX_PROJECT_ID}/settings/serviceaccounts/adminsdk`,
    firestore: `https://console.firebase.google.com/project/${PX_PROJECT_ID}/firestore`,
    hosting: `https://console.firebase.google.com/project/${PX_PROJECT_ID}/hosting`,
};

// Variables a Firebase or Google tool may take a project from.
const PROJECT_VARS = ['FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT'];
const EMULATOR_VARS = ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST'];
// Multi-regions (eur3, nam5, nam7) and regions (europe-west1, us-central1, …).
const LOCATION_RE = /^(?:[a-z]{3}\d|[a-z]+-[a-z]+\d{1,2})$/;
const APP_ID_RE = /^1:\d+:web:[0-9a-f]+$/;
const API_KEY_RE = /^AIza[0-9A-Za-z_-]{35}$/;
const CONFIG_KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];

function usage() {
    return `usage: node scripts/px-setup.mjs <${SUBCOMMANDS.join('|')}> [--dry-run]
  create: --location <Firestore location, e.g. eur3>`;
}

// ─── The commands ───────────────────────────────────────────────────────────

const P = ['--project', PX_PROJECT_ID];

/** Every Firebase CLI command px-setup runs, and nothing else. */
export const CMD = Object.freeze({
    version: () => ['--version'],
    loginList: () => ['login:list'],
    projectsList: () => ['projects:list', '--json'],
    projectsCreate: () => ['projects:create', PX_PROJECT_ID, '--display-name', DISPLAY_NAME, '--json'],
    appsList: () => ['apps:list', 'WEB', ...P, '--json'],
    appsCreate: () => ['apps:create', 'WEB', DISPLAY_NAME, ...P, '--json'],
    databasesList: () => ['firestore:databases:list', ...P, '--json'],
    databaseCreate: (location) => ['firestore:databases:create', DEFAULT_DATABASE, '--location', location, ...P, '--json'],
    sitesList: () => ['hosting:sites:list', ...P, '--json'],
    siteCreate: () => ['hosting:sites:create', PX_PROJECT_ID, ...P, '--json'],
    sdkconfig: (appId) => ['apps:sdkconfig', 'WEB', appId, ...P, '--json'],
    // --non-interactive: with no default Hosting site, an interactive deploy
    // asks for a new site id, and a site under any other name would serve the
    // research config (ar-app/firebase-config.js matches ar-vet-px hosts only).
    deploy: () => ['deploy', '--only', DEPLOY_ONLY, ...P, '--non-interactive'],
});

const PROJECTLESS = new Set(['--version', 'login:list', 'projects:list', 'projects:create']);
const SCOPED = new Set(['apps:list', 'apps:create', 'apps:sdkconfig', 'firestore:databases:list',
    'firestore:databases:create', 'hosting:sites:list', 'hosting:sites:create', 'deploy']);

/**
 * The last check before anything is spawned: a known command, aimed at
 * ar-vet-px or at no project, and a deploy of exactly the three targets.
 */
export function assertSafeCommand(args) {
    const name = args[0];
    if (!PROJECTLESS.has(name) && !SCOPED.has(name)) {
        throw new UsageError(`refusing: "${name}" is not a command this helper runs`);
    }
    if (args.some((a) => a === '-P' || /^--project=/.test(a))) throw new UsageError('refusing: the project is passed only as --project ar-vet-px');
    const at = args.reduce((list, a, i) => (a === '--project' ? list.concat(i) : list), []);
    if (SCOPED.has(name)) {
        if (at.length !== 1 || args[at[0] + 1] !== PX_PROJECT_ID) throw new UsageError(`refusing: ${name} must name --project ${PX_PROJECT_ID} exactly once`);
    } else if (at.length) {
        throw new UsageError(`refusing: ${name} takes no --project`);
    }
    if (args.some((a) => /ar-vet/i.test(a) && a !== PX_PROJECT_ID)) throw new UsageError('refusing: an argument names another project');
    if ((name === 'projects:create' || name === 'hosting:sites:create') && args[1] !== PX_PROJECT_ID) {
        throw new UsageError(`refusing: ${name} creates ${PX_PROJECT_ID} only`);
    }
    if (name === 'deploy') {
        const only = args.indexOf('--only');
        if (only === -1 || args[only + 1] !== DEPLOY_ONLY || args.indexOf('--only', only + 1) !== -1) {
            throw new UsageError(`refusing: a deploy is always --only ${DEPLOY_ONLY}`);
        }
        if (args.some((a) => a === '--except' || a === '--force' || a === '-f')) throw new UsageError('refusing: deploy takes no --except or --force');
    }
    return args;
}

// Plain arguments pass as they are; the two that need it (a display name
// with a space, "(default)") are double-quoted, which cmd.exe and bash both
// read literally for spaces and parentheses. Anything else is refused rather than
// escaped, because on Windows the arguments go through cmd.exe.
const PLAIN_ARG = /^[A-Za-z0-9_.:/,=@+-]+$/;
const QUOTABLE_ARG = /^[A-Za-z0-9_.:/,=@+ ()-]+$/;

export function quoteArg(arg) {
    const s = String(arg);
    if (PLAIN_ARG.test(s)) return s;
    if (!QUOTABLE_ARG.test(s)) throw new UsageError(`refusing to pass ${JSON.stringify(s)} to the Firebase CLI`);
    return `"${s}"`;
}

export function firebaseBin(platform = process.platform, repoRoot = REPO_ROOT) {
    const win = platform === 'win32';
    const name = win ? 'firebase.cmd' : 'firebase';
    return {
        path: join(repoRoot, 'tests', 'node_modules', '.bin', name),
        display: win ? `tests\\node_modules\\.bin\\${name}` : `tests/node_modules/.bin/${name}`,
    };
}

/**
 * How one command is spawned. On Windows the CLI is a .cmd shim, which Node
 * starts only through the shell, so it runs as one command line with the
 * path and arguments quoted; elsewhere the binary is spawned directly with
 * the raw arguments.
 */
export function buildInvocation(args, { platform = process.platform, repoRoot = REPO_ROOT } = {}) {
    assertSafeCommand(args);
    const bin = firebaseBin(platform, repoRoot);
    const quoted = args.map(quoteArg);
    const display = [bin.display, ...quoted].join(' ');
    if (platform === 'win32') {
        if (/["%\r\n]/.test(bin.path)) throw new UsageError(`refusing: the repo path ${bin.path} contains a character cmd.exe would interpret`);
        const file = `"${bin.path}"`;
        return { file, args: quoted, shell: true, commandLine: [file, ...quoted].join(' '), display, cwd: repoRoot };
    }
    return { file: bin.path, args: [...args], shell: false, commandLine: null, display, cwd: repoRoot };
}

/** The real runner. `capture` pipes the output; otherwise the owner sees it. */
export function spawnRunner(inv, { capture = true } = {}) {
    const options = {
        cwd: inv.cwd,
        shell: inv.shell,
        env: process.env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    };
    // Through the shell the command goes as the one line already quoted
    // above; an argument list beside shell: true draws Node's DEP0190 warning.
    const r = inv.shell ? spawnSync(inv.commandLine, options) : spawnSync(inv.file, inv.args, options);
    return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error || null };
}

// ─── Guards ─────────────────────────────────────────────────────────────────

/** The command line names no project: the helper has exactly one. */
export function checkArgs(argv) {
    for (const a of argv) {
        if (a === '-P' || /^--project(=|$)/.test(a)) return `this helper takes no --project: it only ever works on ${PX_PROJECT_ID}`;
        if (/ar-vet/i.test(a) && a !== PX_PROJECT_ID) {
            return `"${a}" names ${/^(--[a-z-]+=)?ar-vet$/i.test(a) ? 'the research project' : 'another project'}; ` +
                `this helper only ever works on ${PX_PROJECT_ID} and takes no project argument`;
        }
    }
    return null;
}

/** Nothing in the environment points the CLI anywhere but ar-vet-px. */
export function checkEnvironment(env = {}, read = (p) => readFileSync(p, 'utf8')) {
    const unset = (name) => `unset it (Windows cmd: set ${name}=) and run this again`;
    for (const name of PROJECT_VARS) {
        const v = String(env[name] || '').trim();
        if (v && v !== PX_PROJECT_ID) {
            return `${name} is "${v}"${v === RESEARCH_PROJECT_ID ? ', the research project' : ''}, but this helper only ever works on ${PX_PROJECT_ID}: ${unset(name)}`;
        }
    }
    if (env.FIREBASE_CONFIG) {
        let cfg = null;
        try { cfg = JSON.parse(env.FIREBASE_CONFIG); } catch (e) { cfg = null; }
        if (!cfg || typeof cfg !== 'object' || (cfg.projectId && cfg.projectId !== PX_PROJECT_ID)) {
            return `FIREBASE_CONFIG is set and does not name ${PX_PROJECT_ID}: ${unset('FIREBASE_CONFIG')}`;
        }
    }
    if (env.FIREBASE_TOKEN) {
        return `FIREBASE_TOKEN is set, so the CLI would act as that token's account instead of the one \`firebase login\` signed in: ${unset('FIREBASE_TOKEN')}`;
    }
    for (const name of EMULATOR_VARS) {
        if (env[name]) return `${name} is set (the local emulators): ${unset(name)}`;
    }
    const creds = env.GOOGLE_APPLICATION_CREDENTIALS;
    if (creds) {
        let key = null;
        try { key = JSON.parse(read(creds)); } catch (e) { key = null; }
        if (!key || key.type !== 'service_account') {
            return `GOOGLE_APPLICATION_CREDENTIALS does not name a readable service-account key: ${unset('GOOGLE_APPLICATION_CREDENTIALS')}`;
        }
        if (key.project_id !== PX_PROJECT_ID) {
            return `GOOGLE_APPLICATION_CREDENTIALS is a key for project "${key.project_id}", not ${PX_PROJECT_ID}: ${unset('GOOGLE_APPLICATION_CREDENTIALS')}`;
        }
    }
    return null;
}

/**
 * A .firebaserc beside firebase.json gives the CLI a project for a command
 * that names none, and an alias called ar-vet-px would redirect
 * `--project ar-vet-px` itself. git ignores the file; none belongs here.
 */
export function checkFirebaserc(repoRoot = REPO_ROOT, exists = existsSync, read = (p) => readFileSync(p, 'utf8')) {
    const path = join(repoRoot, '.firebaserc');
    if (!exists(path)) return null;
    const del = 'Delete it (Windows cmd: del .firebaserc): git ignores it, and every command here names --project ar-vet-px';
    let rc = null;
    const text = String(read(path));
    for (const candidate of [text, text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')]) {
        try { rc = JSON.parse(candidate); break; } catch (e) { rc = null; }
    }
    if (!rc || typeof rc !== 'object') return `the repo has a .firebaserc this helper cannot read. ${del}`;
    const projects = rc.projects && typeof rc.projects === 'object' ? rc.projects : {};
    if (projects.default) return `the repo's .firebaserc sets a default project ("${projects.default}"). ${del}`;
    const aliases = Object.keys(projects);
    if (aliases.length) return `the repo's .firebaserc defines project aliases (${aliases.join(', ')}). ${del}`;
    return null;
}

// ─── The web-app config ─────────────────────────────────────────────────────

/** The `const <name> = { key: "value", … };` block of firebase-config.js. */
export function readConfigBlock(source, name = 'MARSVET_PX_FIREBASE_CONFIG') {
    const m = new RegExp(`const ${name} = \\{([\\s\\S]*?)\\};`).exec(String(source));
    if (!m) return null;
    const out = {};
    for (const kv of m[1].matchAll(/^\s*(\w+):\s*"([^"]*)"/gm)) out[kv[1]] = kv[2];
    return out;
}

/** Why the committed sandbox config cannot be deployed, or null. */
export function pxConfigProblem(source) {
    const px = readConfigBlock(source);
    if (!px) return 'MARSVET_PX_FIREBASE_CONFIG was not found in ar-app/firebase-config.js';
    if (!px.apiKey || px.apiKey === 'YOUR_PX_API_KEY') {
        return 'MARSVET_PX_FIREBASE_CONFIG in ar-app/firebase-config.js still has the placeholder apiKey. ' +
            'Send the config block from `create` (or `config`) to the maintainer, and update this folder once it is merged';
    }
    const placeholder = CONFIG_KEYS.find((k) => /^YOUR_/.test(px[k] || ''));
    if (placeholder) return `MARSVET_PX_FIREBASE_CONFIG.${placeholder} is still a placeholder`;
    if (!API_KEY_RE.test(px.apiKey)) return 'MARSVET_PX_FIREBASE_CONFIG.apiKey is not a Firebase web API key';
    if (px.projectId !== PX_PROJECT_ID) return `MARSVET_PX_FIREBASE_CONFIG.projectId is "${px.projectId}", not ${PX_PROJECT_ID}`;
    const research = readConfigBlock(source, 'firebaseConfig') || {};
    const shared = ['apiKey', 'appId', 'messagingSenderId'].find((k) => px[k] && px[k] === research[k]);
    if (shared) return `MARSVET_PX_FIREBASE_CONFIG.${shared} is the research project's own value`;
    return null;
}

/** The block to send to the maintainer, in the exact shape of firebase-config.js. */
export function formatConfigBlock(sdkConfig, current = {}) {
    const lines = [];
    const kept = [];
    for (const k of CONFIG_KEYS) {
        let v = sdkConfig[k];
        if (v === undefined || v === null || v === '') {
            v = current[k] || '';
            kept.push(k);
        }
        if (!/^[A-Za-z0-9_.:-]*$/.test(String(v))) throw new UsageError(`refusing: the config's ${k} has unexpected characters`);
        lines.push(`    ${k}: "${v}"${k === CONFIG_KEYS[CONFIG_KEYS.length - 1] ? '' : ','}`);
    }
    return {
        text: [
            '----- ar-vet-px web-app config: copy from this line -----',
            'const MARSVET_PX_FIREBASE_CONFIG = {',
            ...lines,
            '};',
            '----- to this line, and send it to the maintainer -----',
        ].join('\n'),
        kept,
    };
}

// ─── CLI output ─────────────────────────────────────────────────────────────

export const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '');

/** The `{ "status": …, "result" | "error": … }` object `--json` prints. */
export function parseCliJson(stdout) {
    const text = String(stdout || '');
    const m = /\{\r?\n {2}"status"/.exec(text);
    if (!m) return null;
    const body = text.slice(m.index);
    try { return JSON.parse(body); } catch (e) { /* trailing output: cut at the last brace */ }
    try { return JSON.parse(body.slice(0, body.lastIndexOf('}') + 1)); } catch (e) { return null; }
}

function cli(ctx, args, { capture = true } = {}) {
    const inv = buildInvocation(args, ctx);
    return ctx.runner(inv, { capture });
}

function cliJson(ctx, args) {
    const r = cli(ctx, args);
    if (r.error) return { ok: false, message: r.error.message };
    const parsed = parseCliJson(r.stdout);
    if (parsed && parsed.status === 'success') return { ok: true, result: parsed.result };
    const message = stripAnsi((parsed && parsed.error) || r.stderr || `the Firebase CLI exited with ${r.status}`).trim();
    return { ok: false, message };
}

export function pickWebApp(apps) {
    const list = (Array.isArray(apps) ? apps : []).filter((a) => a && a.appId && (!a.platform || a.platform === 'WEB'));
    return list.find((a) => a.displayName === DISPLAY_NAME)
        || list.sort((a, b) => String(a.appId).localeCompare(String(b.appId)))[0]
        || null;
}

export function defaultDatabase(databases) {
    return (Array.isArray(databases) ? databases : [])
        .find((d) => d && String(d.name || '').endsWith(`/databases/${DEFAULT_DATABASE}`)) || null;
}

/** The site ar-vet-px, and a default site under any other name. */
export function siteStatus(result) {
    const sites = result && Array.isArray(result.sites) ? result.sites : [];
    const id = (s) => String((s && s.name) || '').split('/').pop();
    const px = sites.find((s) => id(s) === PX_PROJECT_ID) || null;
    const def = sites.find((s) => s && s.type === 'DEFAULT_SITE') || null;
    return { px, otherDefault: def && id(def) !== PX_PROJECT_ID ? id(def) : null };
}

// ─── The flows ──────────────────────────────────────────────────────────────

const INSTALL_HINT = 'Install it once: cd tests && npm ci && cd ..';
const LOGIN_HINT = 'Sign in: cd tests && npx firebase login && cd ..';

const selfCmd = (ctx, rest) => `node ${ctx.platform === 'win32' ? 'scripts\\px-setup.mjs' : 'scripts/px-setup.mjs'} ${rest}`;

function fail(ctx, what, message, again = true) {
    ctx.err(`Failed while ${what}:\n  ${String(message).split('\n').join('\n  ')}`);
    if (again) ctx.err('Nothing is lost: running the same command again skips what already exists.');
    return 1;
}

/** The CLI is installed and signed in. Returns the account, or null. */
function preflight(ctx) {
    const bin = firebaseBin(ctx.platform, ctx.repoRoot);
    if (!ctx.exists(bin.path)) {
        ctx.err(`The Firebase CLI is not installed (${bin.display} is missing). ${INSTALL_HINT}`);
        return null;
    }
    const r = cli(ctx, CMD.loginList());
    if (r.error) {
        ctx.err(`Could not start the Firebase CLI: ${r.error.message}`);
        return null;
    }
    const m = /Logged in as (\S+)/.exec(stripAnsi(`${r.stdout}\n${r.stderr}`));
    if (!m) {
        ctx.err(`The Firebase CLI is not signed in. ${LOGIN_HINT}`);
        return null;
    }
    ctx.out(`Signed in to the Firebase CLI as ${m[1]}`);
    return m[1];
}

const projectIn = (projects) => (Array.isArray(projects) ? projects : []).find((p) => p && p.projectId === PX_PROJECT_ID) || null;

const TAKEN = `The project ID ${PX_PROJECT_ID} is already taken, by a Google Cloud project that is not among this
account's Firebase projects.
  - If this Google account owns it but it has no Firebase yet, add Firebase to it
    (cd tests && npx firebase projects:addfirebase ${PX_PROJECT_ID} && cd ..) and run this again.
  - If you created it yourself under another Google account, sign the CLI in with that one
    (cd tests && npx firebase logout && npx firebase login && cd ..) and run this again.
Otherwise (most likely it is someone else's) stop here and tell the maintainer: the code, the scripts and the
runbook all name ${PX_PROJECT_ID}, so do not choose another ID.`;

// A site created with the project's own id is expected to become the default
// site, as the CLI's own deploy assumes when it creates one. If it does not,
// the deploy stops with "no Hosting site", and the console's Hosting setup
// provisions the default site (under any other id, the otherDefault guard
// stops the next run).
const noSiteHint = (ctx, rest) => `If it says there is no Hosting site: open ${CONSOLE.hosting}, press "Get started"
(it provisions the default site ${PX_PROJECT_ID}.web.app; skip the install and deploy steps it shows),
then run ${selfCmd(ctx, rest)} again.`;

function printConfig(ctx, appId) {
    if (!APP_ID_RE.test(String(appId))) return fail(ctx, 'reading the web app', `unexpected app id "${appId}"`, false);
    const r = cliJson(ctx, CMD.sdkconfig(appId));
    if (!r.ok) return fail(ctx, 'reading the web-app config', r.message);
    const sdk = (r.result && (r.result.sdkConfig || r.result)) || {};
    if (sdk.projectId !== PX_PROJECT_ID) {
        return fail(ctx, 'reading the web-app config', `it names project "${sdk.projectId}", not ${PX_PROJECT_ID}; not printing it`, false);
    }
    let current = {};
    try { current = readConfigBlock(ctx.readFile(join(ctx.repoRoot, 'ar-app', 'firebase-config.js'))) || {}; } catch (e) { current = {}; }
    const block = formatConfigBlock(sdk, current);
    ctx.out('');
    ctx.out(block.text);
    for (const k of block.kept) {
        ctx.out(`(${k}: Firebase returned none, so the block keeps the value already in the repo; the sandbox does not use it.)`);
    }
    return 0;
}

function printConsoleSteps(ctx) {
    ctx.out(`
Two things only the Firebase console can do (sign in there with the same Google account):

  1. Sign-in: ${CONSOLE.authProviders}
     "Get started" if it shows, then Email/Password > Enable > Save (leave "Email link" off).
     Then the "Settings" tab (${CONSOLE.authSettings}):
     User actions > untick "Enable create (sign-up)" > Save.
  2. Service-account key: ${CONSOLE.serviceAccount}
     "Generate new private key" > "Generate key". Save the file OUTSIDE this folder
     (the PX runbook suggests where); never commit it or send it to anyone.`);
}

function check(ctx) {
    const { out } = ctx;
    out(`px-setup check · project ${PX_PROJECT_ID}`);
    const bin = firebaseBin(ctx.platform, ctx.repoRoot);
    if (!ctx.exists(bin.path)) {
        out(`  Firebase CLI    missing. ${INSTALL_HINT}`);
        return 1;
    }
    const version = stripAnsi(cli(ctx, CMD.version()).stdout).trim().split(/\r?\n/).pop() || '?';
    out(`  Firebase CLI    ${bin.display} ${version}`);
    if (!preflight(ctx)) return 1;

    const create = selfCmd(ctx, 'create --location eur3');
    let r = cliJson(ctx, CMD.projectsList());
    if (!r.ok) return fail(ctx, 'listing your Firebase projects', r.message, false);
    const project = projectIn(r.result);
    if (!project) {
        out(`  Project         ${PX_PROJECT_ID} not found among this account's Firebase projects`);
        out(`\nNext: ${create}`);
        return 1;
    }
    out(`  Project         ${PX_PROJECT_ID} ("${project.displayName || ''}")`);

    let missing = 0;
    r = cliJson(ctx, CMD.appsList());
    const appsListed = r.ok;
    const apps = r.ok && Array.isArray(r.result) ? r.result : [];
    const app = pickWebApp(apps);
    out(`  Web app         ${app ? `${app.appId} ("${app.displayName || ''}")` : appsListed ? 'none' : 'could not list the web apps'}`);
    if (!app) missing++;

    r = cliJson(ctx, CMD.databasesList());
    const db = r.ok ? defaultDatabase(r.result) : null;
    out(`  Firestore       ${db ? `${DEFAULT_DATABASE} in ${db.locationId}` : 'no (default) database'}`);
    if (!db) missing++;

    r = cliJson(ctx, CMD.sitesList());
    const sites = r.ok ? siteStatus(r.result) : { px: null, otherDefault: null };
    out(`  Hosting site    ${sites.px ? `https://${PX_PROJECT_ID}.web.app` : 'none named ' + PX_PROJECT_ID}` +
        (sites.otherDefault ? ` (the default site is "${sites.otherDefault}": tell the maintainer)` : ''));
    if (!sites.px || sites.otherDefault) missing++;

    let source = '';
    try { source = ctx.readFile(join(ctx.repoRoot, 'ar-app', 'firebase-config.js')); } catch (e) { source = ''; }
    const problem = pxConfigProblem(source);
    const committed = readConfigBlock(source) || {};
    const known = apps.some((a) => a.appId === committed.appId);
    out(`  Config in repo  ${problem ? 'not yet (MARSVET_PX_FIREBASE_CONFIG has placeholders or is wrong)'
        : !appsListed ? 'could not list the web apps'
            : known ? `MARSVET_PX_FIREBASE_CONFIG, app ${committed.appId}` : `MARSVET_PX_FIREBASE_CONFIG names app ${committed.appId}, which is not one of ${PX_PROJECT_ID}'s web apps: tell the maintainer`}`);
    out('  Not checked     Email/Password sign-in, sign-up off, the service-account key (console only)');

    if (missing) {
        out(`\nNext: ${create}`);
        return 1;
    }
    if (problem || !known) {
        out(`\nNext: send the config block (${selfCmd(ctx, 'config')} prints it) to the maintainer; once it is merged, update this folder.`);
        return 1;
    }
    out(`\nReady: ${selfCmd(ctx, 'deploy')}`);
    return 0;
}

function create(ctx, location) {
    const { out } = ctx;
    out(`px-setup create · project ${PX_PROJECT_ID} · Firestore location ${location}`);
    if (!preflight(ctx)) return 1;

    let r = cliJson(ctx, CMD.projectsList());
    if (!r.ok) return fail(ctx, 'listing your Firebase projects', r.message);
    if (projectIn(r.result)) {
        out(`Project ${PX_PROJECT_ID}: already there.`);
    } else {
        out(`Creating project ${PX_PROJECT_ID} ("${DISPLAY_NAME}"); this takes a minute or two ...`);
        r = cliJson(ctx, CMD.projectsCreate());
        if (!r.ok) {
            if (/already a project with ID/i.test(r.message)) {
                ctx.err(TAKEN);
                return 1;
            }
            return fail(ctx, 'creating the project', r.message);
        }
        out(`  created ${PX_PROJECT_ID}.`);
    }

    r = cliJson(ctx, CMD.appsList());
    if (!r.ok) return fail(ctx, 'listing the web apps', r.message);
    let app = pickWebApp(r.result);
    if (app) {
        out(`Web app: ${app.appId} ("${app.displayName || ''}"), already there.`);
    } else {
        out(`Creating the web app "${DISPLAY_NAME}" ...`);
        r = cliJson(ctx, CMD.appsCreate());
        if (!r.ok) return fail(ctx, 'creating the web app', r.message);
        app = r.result && r.result.appId ? r.result : null;
        if (!app) return fail(ctx, 'creating the web app', 'the CLI returned no app id');
        out(`  created ${app.appId}.`);
    }

    r = cliJson(ctx, CMD.databasesList());
    const db = r.ok ? defaultDatabase(r.result) : null;
    if (db) {
        out(`Firestore: ${DEFAULT_DATABASE} in ${db.locationId}, already there` +
            (db.locationId === location ? '.' : ` (a location cannot change once set, so ${location} does not apply).`));
    } else {
        out(`Creating the Firestore database ${DEFAULT_DATABASE} in ${location} ...`);
        r = cliJson(ctx, CMD.databaseCreate(location));
        if (!r.ok) {
            fail(ctx, 'creating the Firestore database', r.message);
            ctx.err(`If it says the Cloud Firestore API is not enabled: open ${CONSOLE.firestore}, press
"Create database", choose ${location} and production mode, then run the same command again.`);
            return 1;
        }
        out(`  created ${DEFAULT_DATABASE} in ${location}.`);
    }

    r = cliJson(ctx, CMD.sitesList());
    if (!r.ok) return fail(ctx, 'listing the Hosting sites', r.message);
    const sites = siteStatus(r.result);
    if (sites.otherDefault) {
        ctx.err(`The project's default Hosting site is "${sites.otherDefault}", not ${PX_PROJECT_ID}. The app picks the
sandbox config only on ${PX_PROJECT_ID}.web.app, so stop here and tell the maintainer.`);
        return 1;
    }
    if (sites.px) {
        out(`Hosting site: https://${PX_PROJECT_ID}.web.app, already there.`);
    } else {
        out(`Creating the Hosting site ${PX_PROJECT_ID} ...`);
        r = cliJson(ctx, CMD.siteCreate());
        if (!r.ok) {
            fail(ctx, 'creating the Hosting site', r.message);
            ctx.err(noSiteHint(ctx, `create --location ${location}`));
            return 1;
        }
        out(`  created https://${PX_PROJECT_ID}.web.app.`);
    }

    printConsoleSteps(ctx);
    const code = printConfig(ctx, app.appId);
    if (code) return code;
    out('\nSend everything between the two dashed lines to the maintainer (the values are public identifiers, not secrets).');
    out(`Once the maintainer's change is merged and this folder is updated: ${selfCmd(ctx, 'deploy')}`);
    return 0;
}

function config(ctx) {
    if (!preflight(ctx)) return 1;
    const r = cliJson(ctx, CMD.appsList());
    if (!r.ok) return fail(ctx, 'listing the web apps', r.message, false);
    const app = pickWebApp(r.result);
    if (!app) {
        ctx.err(`${PX_PROJECT_ID} has no web app yet: ${selfCmd(ctx, 'create --location eur3')}`);
        return 1;
    }
    return printConfig(ctx, app.appId);
}

function deploy(ctx) {
    const { out } = ctx;
    out(`px-setup deploy · project ${PX_PROJECT_ID} · --only ${DEPLOY_ONLY}`);
    if (!preflight(ctx)) return 1;

    const committed = readConfigBlock(ctx.readFile(join(ctx.repoRoot, 'ar-app', 'firebase-config.js'))) || {};
    let r = cliJson(ctx, CMD.appsList());
    if (!r.ok) return fail(ctx, 'listing the web apps', r.message, false);
    if (!(Array.isArray(r.result) ? r.result : []).some((a) => a && a.appId === committed.appId)) {
        ctx.err(`MARSVET_PX_FIREBASE_CONFIG names app ${committed.appId}, which is not one of ${PX_PROJECT_ID}'s web apps. Not deploying: tell the maintainer.`);
        return 1;
    }
    r = cliJson(ctx, CMD.sitesList());
    if (!r.ok) return fail(ctx, 'listing the Hosting sites', r.message, false);
    const sites = siteStatus(r.result);
    if (sites.otherDefault) {
        ctx.err(`The project's default Hosting site is "${sites.otherDefault}", not ${PX_PROJECT_ID}. Not deploying: tell the maintainer.`);
        return 1;
    }
    if (!sites.px) {
        ctx.err(`${PX_PROJECT_ID} has no Hosting site yet: ${selfCmd(ctx, 'create --location eur3')}`);
        return 1;
    }

    out(`Deploying to ${PX_PROJECT_ID} ...`);
    const d = cli(ctx, CMD.deploy(), { capture: false });
    if (d.error) return fail(ctx, 'starting the deploy', d.error.message, false);
    if (d.status !== 0) {
        ctx.err('The deploy failed; its messages are above. Running it again is safe.');
        ctx.err(noSiteHint(ctx, 'deploy'));
        return 1;
    }
    out(`\nDeployed: https://${PX_PROJECT_ID}.web.app (the Firestore indexes take a few more minutes to build).`);
    return 0;
}

// ─── Dry run ────────────────────────────────────────────────────────────────

/** Every command a subcommand may run, in order, with when it runs. */
export function plan(sub, { location } = {}) {
    const steps = [];
    if (sub === 'check') steps.push({ args: CMD.version() });
    steps.push({ args: CMD.loginList(), when: 'checks that the CLI is signed in' });
    if (sub === 'check') {
        steps.push(
            { args: CMD.projectsList(), when: `looks for ${PX_PROJECT_ID} among the account's projects` },
            { args: CMD.appsList() }, { args: CMD.databasesList() }, { args: CMD.sitesList() });
    } else if (sub === 'create') {
        steps.push(
            { args: CMD.projectsList(), when: `looks for ${PX_PROJECT_ID} among the account's projects` },
            { args: CMD.projectsCreate(), when: `only if ${PX_PROJECT_ID} is not among them` },
            { args: CMD.appsList() },
            { args: CMD.appsCreate(), when: 'only if the project has no web app' },
            { args: CMD.databasesList() },
            { args: CMD.databaseCreate(location), when: `only if there is no ${DEFAULT_DATABASE} database` },
            { args: CMD.sitesList() },
            { args: CMD.siteCreate(), when: `only if there is no site ${PX_PROJECT_ID}` },
            { args: CMD.sdkconfig(APP_ID_PLACEHOLDER), when: `${APP_ID_PLACEHOLDER} is the web app's id from apps:list` });
    } else if (sub === 'config') {
        steps.push({ args: CMD.appsList() },
            { args: CMD.sdkconfig(APP_ID_PLACEHOLDER), when: `${APP_ID_PLACEHOLDER} is the web app's id from apps:list` });
    } else if (sub === 'deploy') {
        steps.push(
            { args: CMD.appsList(), when: 'the committed appId must be one of these' },
            { args: CMD.sitesList(), when: `the site ${PX_PROJECT_ID} must exist and be the default` },
            { args: CMD.deploy() });
    }
    return steps;
}

function printPlan(ctx, sub, opts) {
    const { out } = ctx;
    out(`px-setup ${sub}${sub === 'create' ? ` --location ${opts.location}` : ''} · DRY-RUN: the exact commands, none of them run.`);
    out(`Project ${PX_PROJECT_ID} (fixed). Every command runs in ${resolve(ctx.repoRoot)}`);
    if (!ctx.exists(firebaseBin(ctx.platform, ctx.repoRoot).path)) out(`(The Firebase CLI is not installed yet. ${INSTALL_HINT})`);
    for (const step of plan(sub, opts)) {
        out(`  ${buildInvocation(step.args, ctx).display}`);
        if (step.when) out(`      ${step.when}`);
    }
}

// ─── main ───────────────────────────────────────────────────────────────────

/**
 * Parse, guard, then run one subcommand. Every collaborator is a parameter,
 * so the guards and the commands are testable with a fake runner. Returns
 * the exit code; a refusal throws UsageError (exit 2).
 */
export function runSetup({
    argv = process.argv.slice(2),
    env = process.env,
    platform = process.platform,
    repoRoot = REPO_ROOT,
    runner = spawnRunner,
    readFile = (p) => readFileSync(p, 'utf8'),
    exists = existsSync,
    out = console.log,
    err = console.error,
} = {}) {
    const argProblem = checkArgs(argv);
    if (argProblem) throw new UsageError(`refusing: ${argProblem}`);
    const { opts, positional } = parseArgs(argv, SPEC);
    const sub = positional[0];
    if (!SUBCOMMANDS.includes(sub) || positional.length !== 1) throw new UsageError(usage());
    if (sub === 'create') {
        if (!opts.location) throw new UsageError(`create needs --location, the Firestore database's location, which cannot change later (eur3 is the Europe multi-region)\n${usage()}`);
        if (!LOCATION_RE.test(opts.location)) throw new UsageError(`--location "${opts.location}" is not a Firestore location id (e.g. eur3, nam5, europe-west1)`);
    } else if (opts.location !== undefined) {
        throw new UsageError(`--location belongs to create\n${usage()}`);
    }
    const envProblem = checkEnvironment(env, readFile);
    if (envProblem) throw new UsageError(`refusing: ${envProblem}`);
    const rcProblem = checkFirebaserc(repoRoot, exists, readFile);
    if (rcProblem) throw new UsageError(`refusing: ${rcProblem}`);
    const ctx = { platform, repoRoot, runner, readFile, exists, out, err };
    // A deploy dry run still lists its commands, and says the refusal a real
    // deploy would meet.
    const configProblem = sub === 'deploy' ? pxConfigProblem(readFile(join(repoRoot, 'ar-app', 'firebase-config.js'))) : null;
    if (opts['dry-run']) {
        printPlan(ctx, sub, opts);
        if (configProblem) out(`\nA real deploy would refuse now: ${configProblem}.`);
        return 0;
    }
    if (configProblem) throw new UsageError(`refusing to deploy: ${configProblem}.`);
    if (sub === 'check') return check(ctx);
    if (sub === 'create') return create(ctx, opts.location);
    if (sub === 'config') return config(ctx);
    return deploy(ctx);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runMain(async () => { process.exit(runSetup()); });
}
