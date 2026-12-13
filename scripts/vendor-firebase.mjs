#!/usr/bin/env node
/**
 * Copies the Firebase compat browser builds the pages load from the pinned npm
 * package into the site, and writes a manifest of their SHA-384 hashes.
 *
 * The pages load the SDK from ar-app/vendor/firebase/<version>/ with an
 * integrity attribute on every tag, never from a CDN. The files are the npm
 * package's own CDN builds (the firebase-*-compat.js files at the package
 * root), copied byte for byte: the same bytes gstatic serves under
 * https://www.gstatic.com/firebasejs/<version>/, which `--check-gstatic`
 * proves by fetching each file once and comparing hashes.
 *
 *   ar-app/vendor/firebase/<version>/firebase-*-compat.js   the builds
 *   ar-app/vendor/firebase/<version>/manifest.json          { file: "sha384-…" }
 *
 * tests/unit/firebase-sdk-vendored.test.mjs checks the manifest against the
 * files, every page's tags against the manifest, and the version against the
 * exact pin in tests/package.json.
 *
 * The version is the one installed in tests/node_modules/firebase, which must
 * be the exact version tests/package.json pins. With --version=<v> for any
 * other version, the package is fetched with `npm pack firebase@<v>` (npm
 * checks it against the registry's integrity) into a temporary folder; that is
 * how the emulator upgrade test gets its old SDK (--out=tests/…).
 *
 * Source maps are not copied: each build ends with a sourceMappingURL comment,
 * which a browser follows only while its developer tools are open.
 *
 * Usage (from the repository root, after `cd tests && npm ci`):
 *   node scripts/vendor-firebase.mjs                      vendor the pinned version
 *   node scripts/vendor-firebase.mjs --check              verify, write nothing
 *   node scripts/vendor-firebase.mjs --check-gstatic      also compare with gstatic (network)
 *   node scripts/vendor-firebase.mjs --version=9.22.0 --files=app,auth,firestore \
 *        --out=tests/e2e/fixtures/firebase-sdk/9.22.0     an old SDK for a test
 *
 * To upgrade: change the exact pin in tests/package.json, `npm install` there,
 * run this script, change the version in every page's tags and in
 * firebase-config.js (APP_CHECK_SDK_URL, STORAGE_SDK_URL), the precache list in
 * sw.js, and delete the old folder. The unit test names whatever was missed.
 *
 * Check the browser floor before raising the pin: from 12.15.0 the Firestore
 * build needs ES2022, which Safari before 14.1 / iOS before 14.5 cannot parse,
 * so the pin stays at 12.14.0 while the app supports iOS 13.4. The unit test
 * parses every vendored build as ES2020 and fails on a later version.
 */

import { createHash } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

// The builds the pages load: the four every Firebase page has as tags, and
// Storage, which firebase-config.js loads on demand (MARSVET_ensureStorageSDK).
const DEFAULT_FILES = ['app', 'app-check', 'auth', 'firestore', 'storage'];

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (!m) throw new Error(`unknown argument ${a}`);
    return [m[1], m[2] === undefined ? true : m[2]];
}));
for (const k of Object.keys(args)) {
    if (!['version', 'files', 'out', 'check', 'check-gstatic'].includes(k)) throw new Error(`unknown option --${k}`);
}

const sha384 = (buf) => 'sha384-' + createHash('sha384').update(buf).digest('base64');

function pinnedVersion() {
    const pkg = JSON.parse(readFileSync(resolve(root, 'tests/package.json'), 'utf8'));
    const v = (pkg.devDependencies || {}).firebase;
    if (!/^\d+\.\d+\.\d+$/.test(v || '')) {
        throw new Error(`tests/package.json must pin firebase to an exact version, found ${JSON.stringify(v)}`);
    }
    return v;
}

/** The folder holding the package's files, and how to clean up after. */
function packageDir(version) {
    const installed = resolve(root, 'tests/node_modules/firebase');
    if (existsSync(join(installed, 'package.json')) &&
        JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version === version) {
        const lock = JSON.parse(readFileSync(resolve(root, 'tests/package-lock.json'), 'utf8'));
        const entry = lock.packages['node_modules/firebase'] || {};
        if (entry.version !== version) throw new Error(`tests/package-lock.json has firebase ${entry.version}, not ${version}`);
        return { dir: installed, from: `npm firebase@${version} (${entry.integrity})`, done() {} };
    }
    const tmp = mkdtempSync(join(tmpdir(), 'vendor-firebase-'));
    // One command line (npm is a .cmd file on Windows); the version was checked
    // to be x.y.z, and the folder is the one just made, so nothing needs quoting.
    const out = execSync(`npm pack firebase@${version} --json`, { cwd: tmp, encoding: 'utf8' });
    const info = JSON.parse(out)[0];
    // Relative names, run in the folder: GNU tar reads "C:\…" as a remote host.
    execFileSync('tar', ['-xzf', info.filename], { cwd: tmp });
    return {
        dir: join(tmp, 'package'),
        from: `npm firebase@${version} (${info.integrity})`,
        done() { rmSync(tmp, { recursive: true, force: true }); },
    };
}

async function gstaticHash(version, file) {
    const res = await fetch(`https://www.gstatic.com/firebasejs/${version}/${file}`);
    if (!res.ok) throw new Error(`gstatic ${file}: HTTP ${res.status}`);
    return sha384(Buffer.from(await res.arrayBuffer()));
}

async function main() {
    const pinned = pinnedVersion();
    const version = args.version || pinned;
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`--version must be x.y.z, found ${version}`);
    const files = (args.files ? String(args.files).split(',') : DEFAULT_FILES).map((f) => `firebase-${f.trim()}-compat.js`);
    const outDir = resolve(root, args.out || `ar-app/vendor/firebase/${version}`);
    if (!args.out && version !== pinned) {
        throw new Error(`the site gets the pinned version (${pinned}); give --out for ${version}`);
    }

    const src = packageDir(version);
    try {
        const manifest = { package: 'firebase', version, from: src.from, files: {} };
        for (const f of files) {
            const p = join(src.dir, f);
            if (!existsSync(p)) throw new Error(`${f} is not in firebase@${version}`);
            manifest.files[f] = sha384(readFileSync(p));
        }

        if (args['check-gstatic']) {
            for (const f of files) {
                const g = await gstaticHash(version, f);
                const same = g === manifest.files[f];
                console.log(`${same ? 'identical' : 'DIFFERENT'}  ${f}  npm ${manifest.files[f]}  gstatic ${g}`);
                if (!same) process.exitCode = 1;
            }
        }

        const relOut = relative(root, outDir).split('\\').join('/');
        if (args.check) {
            const problems = [];
            const mPath = join(outDir, 'manifest.json');
            const onDisk = existsSync(mPath) ? JSON.parse(readFileSync(mPath, 'utf8')) : null;
            if (!onDisk) problems.push(`${relOut}/manifest.json is missing`);
            for (const [f, h] of Object.entries(manifest.files)) {
                const p = join(outDir, f);
                if (!existsSync(p)) problems.push(`${relOut}/${f} is missing`);
                else if (sha384(readFileSync(p)) !== h) problems.push(`${relOut}/${f} differs from the package`);
                if (onDisk && onDisk.files[f] !== h) problems.push(`manifest.json has the wrong hash for ${f}`);
            }
            if (problems.length) {
                console.error(problems.join('\n'));
                process.exitCode = 1;
            } else {
                console.log(`${relOut}: ${files.length} files match firebase@${version}`);
            }
            return;
        }

        mkdirSync(outDir, { recursive: true });
        for (const f of readdirSync(outDir)) {
            if (f !== 'manifest.json' && !manifest.files[f]) rmSync(join(outDir, f));
        }
        for (const f of files) copyFileSync(join(src.dir, f), join(outDir, f));
        writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
        console.log(`${relOut}: ${files.length} files from ${src.from}`);
        for (const [f, h] of Object.entries(manifest.files)) console.log(`  ${f}  ${h}`);
    } finally {
        src.done();
    }
}

main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
});
