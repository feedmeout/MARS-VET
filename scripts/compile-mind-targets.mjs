#!/usr/bin/env node
/**
 * Compiles one MindAR image target per AR station for the camera AR mode.
 *
 * For every built-in station (js/ar-scenes/*.js) it draws the station's
 * neutral target art (`targetImg`) at the scene's own size (1200 x 800, on
 * white, as it is printed on the station card), compiles it with the vendored
 * MindAR compiler (ar-app/vendor/mindar/1.2.5) in a local headless Chromium,
 * and writes:
 *
 *   ar-app/assets/mind/<scenarioId>_<locationId>.mind   one target per file
 *   ar-app/assets/mind/manifest.json                    hashes + feature counts
 *
 * The manifest records the SHA-256 of the art each file was compiled from, so
 * `--check` (and tests/unit/camera-ar-targets.test.mjs on every pull request)
 * fails as soon as an SVG changes without its target being recompiled. The
 * MindAR compiler runs in a browser, so the check compares hashes instead of
 * recompiling.
 *
 * It never touches the network beyond a local server on 127.0.0.1, and never
 * writes outside ar-app/assets/mind/.
 *
 * Usage (from the repository root, after `cd tests && npm ci`):
 *   node scripts/compile-mind-targets.mjs                 compile every station
 *   node scripts/compile-mind-targets.mjs --only=<key>    one station (key = file name)
 *   node scripts/compile-mind-targets.mjs --check         verify, compile nothing
 */

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { resolve, extname, relative, sep } from 'node:path';
import { createRequire } from 'node:module';
import {
    ROOT, APP, MIND_DIR, MANIFEST, COMPILER, RENDER,
    sha256, targetKey, loadScenes, readManifest, checkTargets,
} from './mind-targets-lib.mjs';

const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) || '').slice('--only='.length) || null;

if (args.includes('--check')) {
    const problems = checkTargets();
    if (problems.length) {
        console.error('Camera AR targets do not match their art:\n  ' + problems.join('\n  '));
        process.exit(1);
    }
    console.log('Camera AR targets: every .mind file matches its art.');
    process.exit(0);
}

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json',
    '.css': 'text/css', '.woff2': 'font/woff2',
};

// A static server over ar-app/ on a free loopback port, so the page can
// import the vendored module and load the SVG from the same origin.
function serve() {
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/__compile__') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><meta charset="utf-8"><title>compile</title>');
            return;
        }
        const file = resolve(APP, '.' + decodeURIComponent(url.pathname));
        if (relative(APP, file).startsWith('..') || !existsSync(file) || !statSync(file).isFile()) {
            res.writeHead(404); res.end(); return;
        }
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
        res.end(readFileSync(file));
    });
    return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function main() {
    const require = createRequire(resolve(ROOT, 'tests', 'package.json'));
    let chromium;
    try { ({ chromium } = require('@playwright/test')); } catch (e) {
        console.error('Playwright is not installed. Run `cd tests && npm ci && npm run test:e2e:install` first.');
        process.exit(2);
    }

    let scenes = loadScenes();
    if (only) scenes = scenes.filter((s) => targetKey(s) === only);
    if (!scenes.length) { console.error(only ? `No station with key ${only}` : 'No stations found'); process.exit(2); }

    mkdirSync(MIND_DIR, { recursive: true });
    const server = await serve();
    const base = `http://127.0.0.1:${server.address().port}`;
    // SwiftShader gives headless Chromium a WebGL context for tfjs.
    const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('[page]', e.message));
    await page.goto(base + '/__compile__');

    const manifest = (only && readManifest()) || { compiler: COMPILER, render: RENDER, targets: {} };
    manifest.compiler = COMPILER;
    manifest.render = RENDER;

    try {
        for (const s of scenes) {
            const key = targetKey(s);
            const t0 = Date.now();
            const out = await page.evaluate(async ({ src, render }) => {
                const { Compiler } = await import('/vendor/mindar/1.2.5/mindar-image.prod.js');
                const img = new Image();
                img.src = src;
                await img.decode();
                const canvas = document.createElement('canvas');
                canvas.width = render.width; canvas.height = render.height;
                const g = canvas.getContext('2d');
                g.fillStyle = render.background;
                g.fillRect(0, 0, render.width, render.height);
                g.drawImage(img, 0, 0, render.width, render.height);
                const compiler = new Compiler();
                const data = await compiler.compileImageTargets([canvas], () => {});
                const d = data[0];
                const key0 = d.matchingData[0] || { maximaPoints: [], minimaPoints: [] };
                const buf = new Uint8Array(await compiler.exportData());
                let bin = '';
                for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
                return {
                    b64: btoa(bin),
                    // Feature points at full resolution, over every scale, and
                    // the points the tracker follows once locked.
                    fullScale: key0.maximaPoints.length + key0.minimaPoints.length,
                    allScales: d.matchingData.reduce((n, k) => n + k.maximaPoints.length + k.minimaPoints.length, 0),
                    tracking: d.trackingData.reduce((n, k) => n + ((k.points && k.points.length) || 0), 0),
                };
            }, { src: '/' + s.targetImg, render: RENDER });

            const buf = Buffer.from(out.b64, 'base64');
            const rel = `assets/mind/${key}.mind`;
            writeFileSync(resolve(APP, rel.split('/').join(sep)), buf);
            manifest.targets[key] = {
                scenarioId: s.scenarioId, locationId: s.locationId, locationIndex: s.locationIndex,
                art: s.targetImg, artSha256: sha256(readFileSync(resolve(APP, s.targetImg))),
                mind: rel, mindSha256: sha256(buf), bytes: buf.length,
                features: { fullScale: out.fullScale, allScales: out.allScales, tracking: out.tracking },
            };
            console.log(`${key}: ${out.fullScale} features at full scale, ${out.allScales} over all scales, ` +
                `${out.tracking} tracking points, ${buf.length} bytes (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
        }
    } finally {
        await browser.close();
        server.close();
    }

    const sorted = {};
    for (const k of Object.keys(manifest.targets).sort()) sorted[k] = manifest.targets[k];
    manifest.targets = sorted;
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
    const problems = checkTargets();
    if (problems.length && !only) { console.error(problems.join('\n')); process.exit(1); }
    console.log(`Wrote ${relative(ROOT, MANIFEST)}.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
