#!/usr/bin/env node
/**
 * Copies the browser libraries the pages load from their pinned npm packages
 * into the site, and writes a manifest of their SHA-384 hashes.
 *
 * The pages load these from ar-app/vendor/<lib>/<version>/, never from a CDN
 * (the Content-Security-Policy in firebase.json names no CDN). Each file is
 * the package's own file, copied byte for byte out of the registry tarball:
 *
 *   chart.js  the teacher dashboards' charts         by <script> tag, with integrity
 *   lucide    the attention queue's icons            by <script> tag, with integrity
 *   three     the 3D test page and stations' models  through the pages' import maps
 *   mind-ar   the camera mode's image tracking       by dynamic import(), when a
 *                                                    station starts the camera
 *
 *   ar-app/vendor/<lib>/<version>/<file>          the files the pages load
 *   ar-app/vendor/<lib>/<version>/<licence>       the package's licence
 *   ar-app/vendor/<lib>/<version>/manifest.json   { file: "sha384-…" }
 *
 * Only the files the pages load are copied (and the one each imports), not the
 * whole package. A file in the package's build/ or dist/ folder is kept at the
 * top of the version folder, since the repository ignores every build/ and
 * dist/ folder.
 *
 * The versions are the exact pins in scripts/vendor-libs/package.json, and the
 * tarballs are checked against scripts/vendor-libs/package-lock.json: each
 * one is fetched with `npm pack <name>@<version>` (npm checks it against the
 * registry's integrity) into a temporary folder, and its integrity must be the
 * lock's. Nothing is installed: mind-ar's own dependencies (TensorFlow.js, a
 * native canvas) are in the lock only because npm resolves the whole tree.
 *
 * tests/unit/vendor-libs.test.mjs checks each manifest against the files, the
 * versions against the pins and the lock, and the pages' tags and import paths
 * against the manifests.
 *
 * Usage (from the repository root; needs the npm registry):
 *   node scripts/vendor-libs.mjs                 vendor every pinned library
 *   node scripts/vendor-libs.mjs --only=lucide   one library
 *   node scripts/vendor-libs.mjs --check         verify against the tarballs, write nothing
 *   node scripts/vendor-libs.mjs --check-cdn     also compare each file with the copies
 *                                                jsDelivr and unpkg serve (network)
 *
 * To upgrade a library: change its pin in scripts/vendor-libs/package.json,
 * run `npm install --package-lock-only --ignore-scripts` in that folder, update
 * the file list below if the package's files moved, run this script, change
 * the version in the pages' tags, import maps or import paths (and the import
 * map hashes in firebase.json's script-src), and delete the old folder. For
 * MindAR, recompile the station targets as well
 * (node scripts/compile-mind-targets.mjs): a .mind file is tied to the compiler
 * that wrote it. The unit test names whatever was missed.
 */

import { createHash } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const PINS = resolve(here, 'vendor-libs');

/**
 * Per package: the folder under ar-app/vendor/, and each file to copy, as
 * { path in the package: path in the version folder }. The licence is listed
 * like the code, so its hash is pinned too.
 */
export const LIBS = {
    'chart.js': {
        dir: 'chart.js',
        files: {
            'dist/chart.umd.js': 'chart.umd.js',
            'LICENSE.md': 'LICENSE.md',
        },
    },
    lucide: {
        dir: 'lucide',
        files: {
            'dist/umd/lucide.min.js': 'lucide.min.js',
            LICENSE: 'LICENSE',
        },
    },
    three: {
        dir: 'three',
        files: {
            'build/three.module.min.js': 'three.module.min.js',
            // GLTFLoader reads the stations' models and imports BufferGeometryUtils;
            // the meshopt decoder unpacks their compressed meshes; MindAR's
            // three.js build (the 3D test page) imports CSS3DRenderer.
            'examples/jsm/loaders/GLTFLoader.js': 'examples/jsm/loaders/GLTFLoader.js',
            'examples/jsm/utils/BufferGeometryUtils.js': 'examples/jsm/utils/BufferGeometryUtils.js',
            'examples/jsm/libs/meshopt_decoder.module.js': 'examples/jsm/libs/meshopt_decoder.module.js',
            'examples/jsm/renderers/CSS3DRenderer.js': 'examples/jsm/renderers/CSS3DRenderer.js',
            LICENSE: 'LICENSE',
        },
    },
    'mind-ar': {
        dir: 'mindar',
        files: {
            // The image build (camera-mode.js), its three.js build (the 3D test
            // page) and the two chunks both import. No face tracking, no A-Frame.
            'dist/mindar-image.prod.js': 'mindar-image.prod.js',
            'dist/mindar-image-three.prod.js': 'mindar-image-three.prod.js',
            'dist/controller-mGt1s8dJ.js': 'controller-mGt1s8dJ.js',
            'dist/ui-fBadYuor.js': 'ui-fBadYuor.js',
            LICENSE: 'LICENSE',
        },
    },
};

// Written by hand beside the files; the script neither copies nor removes them.
export const KEPT = ['README.md', 'manifest.json'];

const sha384 = (buf) => 'sha384-' + createHash('sha384').update(buf).digest('base64');

/** The pinned version and the lock's integrity of one package. */
export function pinOf(name) {
    const pkg = JSON.parse(readFileSync(join(PINS, 'package.json'), 'utf8'));
    const lock = JSON.parse(readFileSync(join(PINS, 'package-lock.json'), 'utf8'));
    const version = (pkg.dependencies || {})[name];
    if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
        throw new Error(`scripts/vendor-libs/package.json must pin ${name} to an exact version, found ${JSON.stringify(version)}`);
    }
    const entry = lock.packages[`node_modules/${name}`] || {};
    if (entry.version !== version) throw new Error(`scripts/vendor-libs/package-lock.json has ${name} ${entry.version}, not ${version}`);
    if (!/^sha512-/.test(entry.integrity || '')) throw new Error(`scripts/vendor-libs/package-lock.json has no integrity for ${name}`);
    return { version, integrity: entry.integrity };
}

/** Fetch and unpack the package's tarball; it must be the one the lock names. */
function unpack(name, pin) {
    const tmp = mkdtempSync(join(tmpdir(), 'vendor-libs-'));
    try {
        // One command line (npm is a .cmd file on Windows); the name is one of
        // LIBS and the version was checked to be x.y.z, so nothing needs quoting.
        const out = execSync(`npm pack ${name}@${pin.version} --json`, { cwd: tmp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        const info = JSON.parse(out)[0];
        if (info.integrity !== pin.integrity) {
            throw new Error(`${name}@${pin.version}: the registry's tarball is ${info.integrity}, the lock has ${pin.integrity}`);
        }
        // Relative names, run in the folder: GNU tar reads "C:\…" as a remote host.
        execFileSync('tar', ['-xzf', info.filename], { cwd: tmp });
    } catch (e) {
        rmSync(tmp, { recursive: true, force: true });
        throw e;
    }
    return { dir: join(tmp, 'package'), done() { rmSync(tmp, { recursive: true, force: true }); } };
}

function listed(dir, base = dir) {
    const out = [];
    for (const n of readdirSync(dir)) {
        const full = join(dir, n);
        if (statSync(full).isDirectory()) out.push(...listed(full, base));
        else out.push(relative(base, full).split('\\').join('/'));
    }
    return out;
}

async function cdnHashes(name, version, src) {
    const out = {};
    for (const [cdn, url] of [
        ['jsDelivr', `https://cdn.jsdelivr.net/npm/${name}@${version}/${src}`],
        ['unpkg', `https://unpkg.com/${name}@${version}/${src}`],
    ]) {
        const res = await fetch(url);
        out[cdn] = res.ok ? sha384(Buffer.from(await res.arrayBuffer())) : `HTTP ${res.status}`;
    }
    return out;
}

async function vendor(name, args) {
    const lib = LIBS[name];
    const pin = pinOf(name);
    const outDir = resolve(root, 'ar-app/vendor', lib.dir, pin.version);
    const relOut = relative(root, outDir).split('\\').join('/');
    const src = unpack(name, pin);
    try {
        const manifest = { package: name, version: pin.version, from: `npm ${name}@${pin.version} (${pin.integrity})`, files: {} };
        for (const [from, to] of Object.entries(lib.files)) {
            const p = join(src.dir, from);
            if (!existsSync(p)) throw new Error(`${from} is not in ${name}@${pin.version}`);
            manifest.files[to] = sha384(readFileSync(p));
        }

        if (args['check-cdn']) {
            for (const [from, to] of Object.entries(lib.files)) {
                const got = await cdnHashes(name, pin.version, from);
                for (const [cdn, h] of Object.entries(got)) {
                    const same = h === manifest.files[to];
                    console.log(`${same ? 'identical' : 'DIFFERENT'}  ${cdn.padEnd(8)} ${name}@${pin.version}/${from}${same ? '' : `  npm ${manifest.files[to]}  ${cdn} ${h}`}`);
                    if (!same) process.exitCode = 1;
                }
            }
        }

        if (args.check) {
            const problems = [];
            const mPath = join(outDir, 'manifest.json');
            const onDisk = existsSync(mPath) ? JSON.parse(readFileSync(mPath, 'utf8')) : null;
            if (!onDisk) problems.push(`${relOut}/manifest.json is missing`);
            else if (JSON.stringify(onDisk) !== JSON.stringify(manifest)) problems.push(`${relOut}/manifest.json differs from the package`);
            for (const [f, h] of Object.entries(manifest.files)) {
                const p = join(outDir, f);
                if (!existsSync(p)) problems.push(`${relOut}/${f} is missing`);
                else if (sha384(readFileSync(p)) !== h) problems.push(`${relOut}/${f} differs from the package`);
            }
            if (existsSync(outDir)) {
                for (const f of listed(outDir)) {
                    if (!manifest.files[f] && !KEPT.includes(f)) problems.push(`${relOut}/${f} is not a file of the package`);
                }
            }
            if (problems.length) {
                console.error(problems.join('\n'));
                process.exitCode = 1;
            } else {
                console.log(`${relOut}: ${Object.keys(manifest.files).length} files match ${name}@${pin.version}`);
            }
            return;
        }

        mkdirSync(outDir, { recursive: true });
        for (const f of listed(outDir)) {
            if (!manifest.files[f] && !KEPT.includes(f)) rmSync(join(outDir, f));
        }
        for (const [from, to] of Object.entries(lib.files)) {
            mkdirSync(dirname(join(outDir, to)), { recursive: true });
            copyFileSync(join(src.dir, from), join(outDir, to));
        }
        writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
        console.log(`${relOut}: ${Object.keys(manifest.files).length} files from ${manifest.from}`);
        for (const [f, h] of Object.entries(manifest.files)) console.log(`  ${f}  ${h}`);
    } finally {
        src.done();
    }
}

async function main() {
    const args = Object.fromEntries(process.argv.slice(2).map((a) => {
        const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
        if (!m) throw new Error(`unknown argument ${a}`);
        return [m[1], m[2] === undefined ? true : m[2]];
    }));
    for (const k of Object.keys(args)) {
        if (!['only', 'check', 'check-cdn'].includes(k)) throw new Error(`unknown option --${k}`);
    }
    const names = args.only ? String(args.only).split(',') : Object.keys(LIBS);
    for (const n of names) if (!LIBS[n]) throw new Error(`unknown library ${n} (one of ${Object.keys(LIBS).join(', ')})`);
    for (const n of names) await vendor(n, args);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e.message || e);
        process.exit(1);
    });
}
