#!/usr/bin/env node
/**
 * `npm run test:flows` — the class flows on the REAL Firebase SDK, against
 * the local Auth and Firestore emulators only.
 *
 * Every other browser test either blanks the API key (the e2e-smoke job), stubs
 * the SDK or swaps in tests/e2e/fixtures/fake-firebase.js, so none of them
 * runs the SDK the pages load (vendor/firebase/) against a backend. This rig
 * does, for e2e/emulator-flows.spec.mjs, e2e/sdk-upgrade.spec.mjs (the
 * IndexedDB of a device moving between SDK versions) and
 * e2e/research-export-copy.spec.mjs (the events an export keeps on the device):
 *
 *   1. Boots the Firestore and Auth emulators as project demo-ar-vet-px
 *      through `firebase emulators:exec` (the firebase-tools in
 *      tests/package-lock.json). A temporary config carries the ports and a
 *      copy of the repository's firestore.rules, so the rules the pages meet
 *      are the shipped ones, and the rig can run beside another emulator.
 *   2. Inside that run, serves ar-app/ on 127.0.0.1 exactly as it is in the
 *      checkout: firebase-config.js keeps its real apiKey. The spec opts each
 *      page into the emulators (window.MARSVET_USE_EMULATOR, which
 *      firebase-config.js honours on a loopback host only), and the page
 *      then initialises as demo-ar-vet-px with useEmulator() on both
 *      services, the path the PX rig uses.
 *   3. Runs only those specs, on the chromium project, one worker, with
 *      FLOWS_EMULATOR=1.
 *
 * It can never reach a real project: the project is a `demo-` id, which no
 * Firebase backend serves; every child gets BASE_URL on loopback and no
 * GOOGLE_APPLICATION_CREDENTIALS or App Check debug token; the seed helpers
 * (e2e/fixtures/emulator-rest.mjs) refuse any host that is not loopback; and
 * the specs abort every request a page makes to a host other than loopback,
 * and fail if a page tried a Google API host.
 *
 * Ports (env, defaults in brackets): FLOWS_FS_PORT [8180], FLOWS_AUTH_PORT
 * [9199], FLOWS_HUB_PORT [4410], FLOWS_LOGGING_PORT [4510], FLOWS_WS_PORT
 * [9160], FLOWS_STATIC_PORT [5058]. Arguments after `--` pass to Playwright
 * (for example `npm run test:flows -- --headed`). PW_CHROMIUM_PATH passes
 * through. Needs Java (the emulators); the CI job installs Temurin 21.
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
// The project ar-app/firebase-config.js gives a page in emulator mode.
const PROJECT = 'demo-ar-vet-px';
const SPECS = ['e2e/emulator-flows.spec.mjs', 'e2e/sdk-upgrade.spec.mjs', 'e2e/research-export-copy.spec.mjs'];
const port = (name, fallback) => Number(process.env[name]) || fallback;
const PORTS = {
    fs: port('FLOWS_FS_PORT', 8180),
    auth: port('FLOWS_AUTH_PORT', 9199),
    hub: port('FLOWS_HUB_PORT', 4410),
    logging: port('FLOWS_LOGGING_PORT', 4510),
    ws: port('FLOWS_WS_PORT', 9160),
    web: port('FLOWS_STATIC_PORT', 5058),
};
const bin = (name) => join(testsDir, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

/** The environment every child gets: the demo project, no credential of any kind. */
function childEnv(extra = {}) {
    const env = { ...process.env, FIREBASE_PROJECT_ID: PROJECT, GCLOUD_PROJECT: PROJECT, ...extra };
    delete env.GOOGLE_APPLICATION_CREDENTIALS;
    delete env.APP_CHECK_DEBUG_TOKEN;
    return env;
}

function run(cmd, args, opts = {}) {
    return new Promise((resolveRun) => {
        // Windows: the npm .cmd shims need a shell, and through cmd.exe an
        // argument with a space or a quote must be quoted (see tests/px-rig.mjs).
        const shell = process.platform === 'win32' && /\.cmd$/i.test(cmd);
        const quote = (a) => (shell && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
        const child = spawn(quote(cmd), args.map(quote), { stdio: 'inherit', shell, ...opts });
        child.on('exit', (code, signal) => resolveRun(code === null ? (signal ? 1 : 0) : code));
    });
}

// ─── Outer: boot the emulators around the inner run ─────────────────────────

async function outer(playwrightArgs) {
    const work = mkdtempSync(join(tmpdir(), 'flows-rig-'));
    const config = join(work, 'firebase.json');
    // The CLI reads rules only from inside the config's own folder, and a
    // rules file it cannot find silently means "allow everything", so the
    // rig runs on a copy of the repository's rules beside its config.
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
    // The Playwright arguments travel as one JSON argument, so cmd.exe and
    // the emulator CLI each see a single word.
    const inner = `node ${JSON.stringify(fileURLToPath(import.meta.url))} --inside ${JSON.stringify(Buffer.from(JSON.stringify(playwrightArgs)).toString('base64'))}`;
    const code = await run(bin('firebase'), [
        'emulators:exec', '--only', 'firestore,auth', `--project=${PROJECT}`, '--config', config, inner,
    ], { cwd: work, env: childEnv() });
    rmSync(work, { recursive: true, force: true });
    process.exit(code);
}

// ─── Inner: serve, test ─────────────────────────────────────────────────────

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
    '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary',
};

/** ar-app as a static site, byte for byte: the real apiKey stays in firebase-config.js. */
function serve() {
    const root = resolve(appDir);
    const server = createServer((req, res) => {
        const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = resolve(root, '.' + rel);
        if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
        if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
        if (!existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(readFileSync(file));
    });
    return new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(PORTS.web, '127.0.0.1', () => ok(server));
    });
}

async function inside(encodedArgs) {
    const loopback = /^(127\.0\.0\.1|localhost):\d+$/;
    if (!loopback.test(process.env.FIRESTORE_EMULATOR_HOST || '') || !loopback.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || '')) {
        console.error('flows-rig: the emulator variables are missing or not loopback; refusing.');
        process.exit(2);
    }
    const playwrightArgs = JSON.parse(Buffer.from(encodedArgs || 'W10=', 'base64').toString('utf8'));
    const server = await serve();
    let code = 1;
    try {
        // Its own output folder: every Playwright run empties its output
        // folder as it starts, which would delete the traces of a regular e2e
        // run going at the same time.
        code = await run(bin('playwright'), ['test', ...SPECS, '--project=chromium', '--workers=1',
            '--output=test-results-flows', ...playwrightArgs], {
            cwd: testsDir,
            env: childEnv({ FLOWS_EMULATOR: '1', BASE_URL: `http://127.0.0.1:${PORTS.web}` }),
        });
    } finally {
        server.close();
    }
    process.exit(code);
}

const fail = (err) => { console.error(`flows-rig: ${err.message}`); process.exit(2); };
if (process.argv[2] === '--inside') inside(process.argv[3]).catch(fail);
else outer(process.argv.slice(2)).catch(fail);
