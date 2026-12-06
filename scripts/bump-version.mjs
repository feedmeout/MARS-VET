#!/usr/bin/env node
/**
 * Bump ar-app/version.json AND ar-app/sw.js CACHE_NAME to the current git
 * commit so:
 *
 *   1. The update-banner poll on already-open clients detects a fresh
 *      deploy and shows the "Update Available" banner (version.json).
 *
 *   2. The service worker invalidates its cache on the new build so users
 *      don't keep serving stale JS from the previous deploy (sw.js
 *      CACHE_NAME).
 *
 * Wired into firebase.json hosting.predeploy so it runs automatically on
 * every `firebase deploy --only hosting`. Runs cross-platform (macOS /
 * Linux / Windows) because it only uses Node built-ins plus one git call.
 */

import { execSync } from 'node:child_process';
import {
    writeFileSync, readFileSync, existsSync, mkdirSync, rmSync,
    readdirSync, copyFileSync
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

// Pristine copies of every tracked file the script stamps live here from
// predeploy until restore-stamps.mjs (postdeploy) puts them back, so a
// deploy never leaves the working tree dirty — a dirty tree is what made
// `git pull` abort and led to a stale checkout being deployed over the
// newer CI build.
const BACKUP_DIR = join(ROOT, '.stamp-backup');

// The backup key encodes the ar-app-relative PATH ('~~' for the separator),
// not just the basename: keyed flat, a stamped page in a subdirectory would
// silently collide with a root file of the same name (the !existsSync dedupe
// skips its backup) and the restore would drop it at the root — leaving
// exactly the dirty-tree-after-deploy state the two scripts exist to prevent.
// Keep the encoding in sync with restore-stamps.mjs.
const backupKey = (absPath) => relative(join(ROOT, 'ar-app'), absPath).split(sep).join('~~');
const keyToRelPath = (name) => name.split('~~');

function backupOnce(absPath) {
    if (!existsSync(BACKUP_DIR)) mkdirSync(BACKUP_DIR);
    const dest = join(BACKUP_DIR, backupKey(absPath));
    if (!existsSync(dest)) copyFileSync(absPath, dest);
}

// A previous deploy that died between predeploy and postdeploy leaves
// backups behind; restore them before doing anything so stamping always
// starts from the pristine files.
if (existsSync(BACKUP_DIR)) {
    for (const name of readdirSync(BACKUP_DIR)) {
        copyFileSync(join(BACKUP_DIR, name), join(ROOT, 'ar-app', ...keyToRelPath(name)));
    }
    rmSync(BACKUP_DIR, { recursive: true, force: true });
    console.log('[bump-version] restored pristine files left by an interrupted previous deploy');
}

// Refuse to deploy a checkout that is not at the latest origin/main.
// GitHub Actions deploys every merge to main automatically, so a local
// deploy from an outdated clone silently rolls production BACK (the rollback has
// happened: a local deploy of an old commit overwrote the CI deploy that
// had gone out ten minutes earlier).
function assertNotStale() {
    if (process.env.ALLOW_STALE_DEPLOY === '1') {
        console.warn('[bump-version] ALLOW_STALE_DEPLOY=1 — skipping origin/main freshness check');
        return;
    }
    let localHead, remoteMain;
    try {
        localHead = execSync('git rev-parse HEAD', {
            cwd: ROOT, encoding: 'utf8', timeout: 15000
        }).trim();
        const out = execSync('git ls-remote origin -h refs/heads/main', {
            cwd: ROOT, encoding: 'utf8', timeout: 20000
        });
        remoteMain = (out.split(/\s+/)[0] || '').trim();
    } catch (e) {
        console.warn('[bump-version] could not verify freshness against origin/main (offline or no git?) — continuing:', e.message);
        return;
    }
    if (!remoteMain || remoteMain === localHead) return;
    console.error(`
[bump-version] DEPLOY BLOCKED: this checkout is not at the latest origin/main.

    local  HEAD : ${localHead}
    origin/main : ${remoteMain}

Every merge to main is deployed automatically by GitHub Actions, so a local
deploy is normally unnecessary — and deploying from here would overwrite the
newer version that is already live. To update this folder:

    node scripts/restore-stamps.mjs
    git pull

If you really mean to deploy this exact checkout, rerun with the environment
variable ALLOW_STALE_DEPLOY=1 (CMD:  set ALLOW_STALE_DEPLOY=1  first).
`);
    process.exit(1);
}
assertNotStale();

function getGitSha() {
    try {
        return execSync('git rev-parse --short HEAD', {
            cwd: ROOT,
            encoding: 'utf8'
        }).trim();
    } catch {
        // Not in a git repo, or git not on PATH — fall back to a random id.
        return Math.random().toString(36).slice(2, 9);
    }
}

const sha = getGitSha();
const ts = Math.floor(Date.now() / 1000);
const iso = new Date().toISOString();

// 1. version.json — used by the in-app update-available banner.
// `v` stays the exact, unique deploy id (used for stale-detection — never
// reformat it). `build` is the human-readable label shown in the UI:
// calendar version + commit as semver build metadata, e.g. 2026.07.12+63e494c
// (recognisable as a real build id, unlike a bare git sha).
const build = `${iso.slice(0, 10).replace(/-/g, '.')}+${sha}`;
const versionPath = join(ROOT, 'ar-app', 'version.json');
const payload = {
    v: `${iso.slice(0, 19)}Z-${sha}`,
    build,
    ts,
    sha,
    builtAt: iso
};
writeFileSync(versionPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`[bump-version] wrote ${versionPath} → ${payload.v}`);

// 2. sw.js CACHE_NAME — pin to the git sha so every deploy automatically
//    invalidates the previous service-worker cache. Replaces the old
//    manual `marsvet-vN` increment, which was easy to forget.
const swPath = join(ROOT, 'ar-app', 'sw.js');
const swText = readFileSync(swPath, 'utf8');
const swPattern = /const CACHE_NAME = '[^']*';/;
if (!swPattern.test(swText)) {
    console.warn('[bump-version] sw.js CACHE_NAME line not found; skipping SW cache bump');
} else {
    const newCacheName = `marsvet-${sha}`;
    const updatedSw = swText.replace(swPattern, `const CACHE_NAME = '${newCacheName}';`);
    if (updatedSw === swText) {
        console.log(`[bump-version] sw.js CACHE_NAME already at ${newCacheName} — no change`);
    } else {
        backupOnce(swPath);
        writeFileSync(swPath, updatedSw, 'utf8');
        console.log(`[bump-version] wrote ${swPath} → CACHE_NAME = '${newCacheName}'`);
    }
}

// 3. Stamp the build id into the HTML pages so a page served stale from the
//    service-worker cache can detect it's behind the freshly-fetched
//    version.json (which is fetched no-store, so always current) and prompt a
//    reload + show a build badge. Without the stamp, a stale cached page looks
//    identical to a fresh one and the teacher can't tell a deploy didn't take.
const buildMetaRe = /<meta name="marsvet-build" content="[^"]*">/;
for (const page of ['hub.html', 'index.html', 'scene-viewer.html', 'student-progress.html', 'student-login.html']) {
    const p = join(ROOT, 'ar-app', page);
    try {
        const txt = readFileSync(p, 'utf8');
        if (!buildMetaRe.test(txt)) {
            console.warn(`[bump-version] ${page} has no marsvet-build meta; skipping`);
            continue;
        }
        const updated = txt.replace(buildMetaRe, `<meta name="marsvet-build" content="${payload.v}">`);
        if (updated !== txt) {
            backupOnce(p);
            writeFileSync(p, updated, 'utf8');
            console.log(`[bump-version] stamped ${page} → ${payload.v}`);
        }
    } catch (e) {
        console.warn(`[bump-version] could not stamp ${page}:`, e.message);
    }
}
