#!/usr/bin/env node
/**
 * `npm run test:px` — the PX usability tasks against local emulators only.
 *
 *   1. Boots the Firestore and Auth emulators as project demo-ar-vet-px
 *      through `firebase emulators:exec` (a temporary config carries the
 *      ports, so a second rig can run beside the default one).
 *   2. Inside that run: serves ar-app on 127.0.0.1 with firebase-config.js
 *      neutered exactly as the CI e2e job does it, provisions the sandbox
 *      slots PX01 and PX02 (scripts/px-provision.mjs --init-sandbox, which
 *      also seeds the simulator), starts `px-sim run` for each slot for the
 *      whole Playwright run, and runs only e2e/px-*.spec.mjs on the chromium
 *      project, one worker, with PX_EMULATOR=1. Each task order in
 *      e2e/px-tasks.spec.mjs has its own slot.
 *
 * Every child gets BASE_URL on loopback, FIREBASE_PROJECT_ID=demo-ar-vet-px
 * and no GOOGLE_APPLICATION_CREDENTIALS, so nothing here can reach a real
 * project; the px scripts' own guard (scripts/px-lib.mjs) refuses one anyway.
 * It is not part of `npm test` and CI does not run it.
 *
 * Ports (env, defaults in brackets): PX_FS_PORT [8080], PX_AUTH_PORT [9099],
 * PX_HUB_PORT [4400], PX_LOGGING_PORT [4500], PX_WS_PORT [9150],
 * PX_STATIC_PORT [5057]. PW_CHROMIUM_PATH and PX_SCREENSHOT_DIR (where the
 * task screenshots go; tests/test-results-px/screens/ by default) pass through to
 * Playwright.
 * Needs Java (the emulators) and firebase-admin installed at the repo root:
 *   npm install --no-save firebase-admin@^13.0.0
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const testsDir = join(repo, 'tests');
const appDir = join(repo, 'ar-app');
const PROJECT = 'demo-ar-vet-px';
// One slot per task order in e2e/px-tasks.spec.mjs.
const ACCOUNTS = ['PX01', 'PX02'];
const port = (name, fallback) => Number(process.env[name]) || fallback;
const PORTS = {
    fs: port('PX_FS_PORT', 8080),
    auth: port('PX_AUTH_PORT', 9099),
    hub: port('PX_HUB_PORT', 4400),
    logging: port('PX_LOGGING_PORT', 4500),
    ws: port('PX_WS_PORT', 9150),
    web: port('PX_STATIC_PORT', 5057),
};
const bin = (name) => join(testsDir, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

/** The environment every child gets: loopback, demo project, no real key. */
function childEnv(extra = {}) {
    const env = { ...process.env, FIREBASE_PROJECT_ID: PROJECT, ...extra };
    delete env.GOOGLE_APPLICATION_CREDENTIALS;
    return env;
}

function run(cmd, args, opts = {}) {
    return new Promise((resolveRun) => {
        // Windows: only the npm .cmd shims need a shell, and through cmd.exe
        // an argument with a space must be quoted. Without that, node.exe in
        // "C:\Program Files" did not start ("'C:\Program' is not recognized"),
        // and emulators:exec got the inner command in pieces ("unknown option
        // '--inside'").
        const shell = process.platform === 'win32' && /\.cmd$/i.test(cmd);
        const quote = (a) => (shell && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
        const child = spawn(quote(cmd), args.map(quote), { stdio: 'inherit', shell, ...opts });
        child.on('exit', (code, signal) => resolveRun(code === null ? (signal ? 1 : 0) : code));
    });
}

// ─── Outer: boot the emulators around the inner run ─────────────────────────

async function outer() {
    const work = mkdtempSync(join(tmpdir(), 'px-rig-'));
    const config = join(work, 'firebase.json');
    // The CLI only reads rules from inside the config's own folder (it joins
    // even an absolute path onto it), and a rules file it cannot find
    // silently means "allow everything". So the rig runs on a copy of the
    // repo's rules and indexes beside its config.
    copyFileSync(join(repo, 'firestore.rules'), join(work, 'firestore.rules'));
    copyFileSync(join(repo, 'firestore.indexes.json'), join(work, 'firestore.indexes.json'));
    writeFileSync(config, JSON.stringify({
        firestore: { rules: 'firestore.rules', indexes: 'firestore.indexes.json' },
        emulators: {
            firestore: { host: '127.0.0.1', port: PORTS.fs, websocketPort: PORTS.ws },
            auth: { host: '127.0.0.1', port: PORTS.auth },
            hub: { host: '127.0.0.1', port: PORTS.hub },
            logging: { host: '127.0.0.1', port: PORTS.logging },
            ui: { enabled: false },
            singleProjectMode: true,
        },
    }, null, 2));
    const inner = `node ${JSON.stringify(fileURLToPath(import.meta.url))} --inside ${JSON.stringify(work)}`;
    const code = await run(bin('firebase'), [
        'emulators:exec', '--only', 'firestore,auth', `--project=${PROJECT}`, '--config', config, inner,
    ], { cwd: work, env: childEnv() });
    rmSync(work, { recursive: true, force: true });
    process.exit(code);
}

// ─── Inner: serve, provision, simulate, test ────────────────────────────────

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
    '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary',
};

/** ar-app as a static site, firebase-config.js neutered as tests.yml does. */
function serve() {
    const root = resolve(appDir);
    const server = createServer((req, res) => {
        let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = resolve(root, '.' + rel);
        if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
        if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
        if (!existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
        let body = readFileSync(file);
        if (file === join(root, 'firebase-config.js')) {
            body = Buffer.from(body.toString('utf8').replace(/apiKey: "[^"]*"/g, 'apiKey: "YOUR_API_KEY"'));
        }
        res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(body);
    });
    return new Promise((ok) => server.listen(PORTS.web, '127.0.0.1', () => ok(server)));
}

async function inside(work) {
    const fsHost = process.env.FIRESTORE_EMULATOR_HOST || '';
    const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(fsHost) || !/^(127\.0\.0\.1|localhost):\d+$/.test(authHost)) {
        console.error('px-rig: the emulator variables are missing or not loopback; refusing.');
        process.exit(2);
    }
    const baseUrl = `http://127.0.0.1:${PORTS.web}`;
    const csv = join(work, 'px-accounts-emulator.csv');
    const server = await serve();
    const sims = [];
    let code = 1;
    try {
        code = await run(process.execPath, [join(repo, 'scripts', 'px-provision.mjs'),
            '--init-sandbox', '--count', String(ACCOUNTS.length), '--out', csv], { cwd: repo, env: childEnv() });
        if (code !== 0) throw new Error(`px-provision exited ${code}`);

        // Each slot's simulated class runs for as long as the specs do;
        // `run` publishes a fresh Demo session before its first tick. One
        // slot after the other: the session is classSessions/session_<ms>
        // (px-fixtures demoSessionDoc), so two slots started together could
        // mint the same id in the same millisecond and share one session,
        // and the first participant's T3 then ended the other's Demo lesson
        // (seen 2 Dec 2026: "one live Demo session before T3", PX02).
        for (const account of ACCOUNTS) await startSim(account, sims);

        // Its own output folder: every Playwright run empties its output
        // folder as it starts, so sharing test-results/ with a regular e2e run
        // going at the same time deletes that run's traces mid-test.
        code = await run(bin('playwright'), ['test', 'e2e/px-', '--project=chromium', '--workers=1', '--reporter=line',
            '--output=test-results-px'], {
            cwd: testsDir,
            env: childEnv({ PX_EMULATOR: '1', BASE_URL: baseUrl, PX_ACCOUNTS_CSV: csv }),
        });
    } catch (err) {
        console.error(`px-rig: ${err.message}`);
        code = code || 1;
    } finally {
        await Promise.all(sims.filter((sim) => sim.exitCode === null).map((sim) => {
            sim.kill('SIGINT');
            return new Promise((ok) => { sim.once('exit', ok); setTimeout(ok, 10000); });
        }));
        server.close();
    }
    process.exit(code);
}

/** `px-sim run` for one slot, its output prefixed with the slot; resolves on its first tick. */
function startSim(account, sims) {
    const sim = spawn(process.execPath, [join(repo, 'scripts', 'px-sim.mjs'), 'run', '--account', account],
        { cwd: repo, env: childEnv(), stdio: ['ignore', 'pipe', 'inherit'] });
    sims.push(sim);
    return new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(new Error(`px-sim run --account ${account} did not start`)), 30000);
        let pending = '';
        sim.stdout.on('data', (chunk) => {
            pending += chunk;
            const lines = pending.split('\n');
            pending = lines.pop();
            for (const line of lines) {
                process.stdout.write(`[${account}] ${line}\n`);
                if (/ tick 0:/.test(line)) { clearTimeout(timer); ok(); }
            }
        });
        sim.stdout.on('end', () => { if (pending) process.stdout.write(`[${account}] ${pending}\n`); });
        sim.on('exit', (c) => { clearTimeout(timer); fail(new Error(`px-sim run --account ${account} exited ${c}`)); });
    });
}

const fail = (err) => { console.error(`px-rig: ${err.message}`); process.exit(2); };
if (process.argv[2] === '--inside') inside(process.argv[3]).catch(fail);
else outer().catch(fail);
