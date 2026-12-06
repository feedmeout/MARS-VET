/**
 * Shared helpers for the camera AR mode's image targets.
 *
 * Every built-in AR station (js/ar-scenes/*.js) has a neutral target drawing
 * (`targetImg`). The camera mode tracks the printed station card, which
 * carries that drawing, through a MindAR target compiled from the same file.
 * One `.mind` file per station lives in ar-app/assets/mind/, and
 * ar-app/assets/mind/manifest.json records, for each station, the SHA-256 of
 * the art it was compiled from and of the `.mind` file itself.
 *
 * checkTargets() is the "does every .mind file still match its art" check.
 * It needs no browser: it compares hashes. scripts/compile-mind-targets.mjs
 * writes the files and the manifest; tests/unit/camera-ar-targets.test.mjs
 * runs the check on every pull request.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');
export const APP = resolve(ROOT, 'ar-app');
export const MIND_DIR = resolve(APP, 'assets', 'mind');
export const MANIFEST = resolve(MIND_DIR, 'manifest.json');

// The compiler that writes the files. A .mind file is tied to it, so an
// upgrade of the vendored MindAR means a recompile (see its README).
export const COMPILER = 'mind-ar@1.2.5';
// The art is drawn at the scene's own coordinate space, so a point in the
// tracked target is the same point the overlay's anchors use.
export const RENDER = { width: 1200, height: 800, background: '#ffffff' };

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The file name (without extension) of a station's target. */
export const targetKey = (scene) => `${scene.scenarioId}_${scene.locationId}`;

/**
 * Every built-in station, read the way the page reads them: each
 * js/ar-scenes/*.js registers itself into window.AR_SCENES.
 */
export function loadScenes() {
    const dir = resolve(APP, 'js', 'ar-scenes');
    const window = {};
    const ctx = vm.createContext({ window });
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js')).sort()) {
        vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx, { filename: f });
    }
    const seen = new Set();
    const out = [];
    for (const sid of Object.keys(window.AR_SCENES || {}).sort()) {
        const byScn = window.AR_SCENES[sid];
        for (const k of Object.keys(byScn)) {
            const s = byScn[k];
            if (!s || seen.has(s)) continue;
            seen.add(s);
            out.push({
                scenarioId: s.scenarioId, locationId: s.locationId,
                locationIndex: s.locationIndex, targetImg: s.targetImg,
            });
        }
    }
    return out.sort((a, b) => targetKey(a).localeCompare(targetKey(b)));
}

export function readManifest() {
    if (!existsSync(MANIFEST)) return null;
    return JSON.parse(readFileSync(MANIFEST, 'utf8'));
}

/**
 * Compare every station with the manifest and the files on disk.
 * Returns a list of problems (empty when everything matches). A test may
 * pass its own manifest (a changed copy) to show the check catches it.
 */
export function checkTargets(manifestOverride) {
    const problems = [];
    const manifest = manifestOverride || readManifest();
    if (!manifest) return ['ar-app/assets/mind/manifest.json is missing — run node scripts/compile-mind-targets.mjs'];
    if (manifest.compiler !== COMPILER) {
        problems.push(`manifest was written by ${manifest.compiler}, the vendored compiler is ${COMPILER} — recompile`);
    }
    const scenes = loadScenes();
    const keys = new Set();
    for (const s of scenes) {
        const key = targetKey(s);
        keys.add(key);
        const m = manifest.targets && manifest.targets[key];
        if (!s.targetImg) { problems.push(`${key}: the scene declares no targetImg`); continue; }
        if (!m) { problems.push(`${key}: no compiled target — run node scripts/compile-mind-targets.mjs --only=${key}`); continue; }
        if (m.art !== s.targetImg) problems.push(`${key}: compiled from ${m.art}, the scene now uses ${s.targetImg}`);
        const artPath = resolve(APP, s.targetImg);
        if (!existsSync(artPath)) { problems.push(`${key}: ${s.targetImg} does not exist`); continue; }
        if (sha256(readFileSync(artPath)) !== m.artSha256) {
            problems.push(`${key}: ${s.targetImg} changed since its .mind file was compiled — recompile it`);
        }
        const mindPath = resolve(APP, m.mind || '');
        if (!m.mind || !existsSync(mindPath)) { problems.push(`${key}: ${m.mind} is missing`); continue; }
        if (sha256(readFileSync(mindPath)) !== m.mindSha256) {
            problems.push(`${key}: ${m.mind} is not the file the compiler wrote (hash differs)`);
        }
    }
    for (const key of Object.keys(manifest.targets || {})) {
        if (!keys.has(key)) problems.push(`${key}: compiled target for a station that no longer exists`);
    }
    return problems;
}
