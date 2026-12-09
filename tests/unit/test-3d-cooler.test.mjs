/**
 * The 3D test on the walk-in cooler card (test-3d-cooler.html, Thanos,
 * 9 December 2026).
 *
 * A test page only: it shows whether real 3D models make the camera view true
 * augmented reality before anything is paid for. This file pins what keeps it
 * apart from the study, and what it needs to show:
 *
 *   1. no other page or script links to it, so no student or teacher meets it;
 *   2. it loads nothing from the study's database and saves nothing (no
 *      Firebase, no analytics, no storage);
 *   3. every piece it shows has its model, inside the card's outline, and the
 *      station's tracker target exists;
 *   4. the camera's picture shows behind the models;
 *   5. the models carry their CC BY 4.0 credit, on the page and beside them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const PAGE = read('ar-app/test-3d-cooler.html');
const CODE = PAGE.replace(/<!--[\s\S]*?-->/g, '');   // the page without its comments

function files(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { if (name !== 'vendor' && name !== 'node_modules') out.push(...files(p)); }
        else if (/\.(html|js|json|mjs)$/.test(name)) out.push(p);
    }
    return out;
}

test('no other page or script links to the 3D test page', () => {
    const linking = files(app)
        .filter((p) => !p.endsWith('test-3d-cooler.html'))
        .filter((p) => readFileSync(p, 'utf8').includes('test-3d-cooler'))
        .map((p) => relative(repo, p));
    assert.deepEqual(linking, []);
});

test('the 3D test page loads nothing from the study and saves nothing', () => {
    for (const s of ['firebase', 'firestore', 'analytics', 'localStorage', 'sessionStorage', 'indexedDB', 'gtag']) {
        assert.ok(!CODE.toLowerCase().includes(s.toLowerCase()), `the page mentions ${s}`);
    }
    const scripts = [...CODE.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, [], 'the page loads no classic script of the app');
});

test('every piece has its model inside the card, and the tracker target exists', () => {
    const card = /w: (\d+), h: (\d+)/.exec(PAGE);
    assert.ok(card, 'the card size is stated');
    const [W, H] = [Number(card[1]), Number(card[2])];
    const pieces = [...PAGE.matchAll(/\{ id: '([a-z]+)',\s*box: \[([^\]]+)\]/g)].map((m) => ({ id: m[1], box: m[2].split(',').map(Number) }));
    assert.deepEqual(pieces.map((p) => p.id), ['door', 'evaporator', 'display', 'control', 'shelving']);
    for (const { id, box: [x, y, w, h] } of pieces) {
        assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= W && y + h <= H, `${id} lies inside the card`);
        const glb = resolve(app, 'assets/models/cooler', `${id}.glb`);
        assert.ok(existsSync(glb), `${id}.glb exists`);
        assert.equal(readFileSync(glb).subarray(0, 4).toString('latin1'), 'glTF', `${id}.glb is a binary glTF`);
    }
    for (const rel of [/art: '([^']+)'/.exec(PAGE)[1], /mind: '([^']+)'/.exec(PAGE)[1]]) {
        assert.ok(existsSync(resolve(app, rel)), `${rel} exists`);
    }
});

// MindAR puts the camera's video in the container at z-index -2. On the page
// of 9 Dec 2026 #stage had a black background and no stacking context of its
// own, so the background was painted over the video and the models stood on
// black, with no camera picture behind them.
test('the camera picture shows behind the models: #stage is a stacking context of its own', () => {
    const stage = /#stage\s*\{([^}]*)\}/.exec(CODE.replace(/\/\*[\s\S]*?\*\//g, ''));
    assert.ok(stage, '#stage has a rule');
    assert.match(stage[1], /isolation:\s*isolate/);
    assert.match(read('ar-app/vendor/mindar/1.2.5/mindar-image-three.prod.js'), /this\.video\.style\.zIndex = "-2"/,
        'MindAR still puts the video at z-index -2');
});

test('the models carry their CC BY 4.0 credit, on the page and beside them', () => {
    assert.match(PAGE, /3D models made with Meshy \(meshy\.ai\), CC BY 4\.0/);
    const credits = read('ar-app/assets/models/cooler/CREDITS.md');
    assert.match(credits, /Meshy/);
    assert.match(credits, /CC BY 4\.0/);
});
