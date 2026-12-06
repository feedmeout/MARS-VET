/**
 * Camera AR mode: every station's .mind target matches its art.
 *
 * The camera mode (ar-app/js/camera-mode.js) tracks the printed station card
 * through a MindAR target compiled from the station's neutral art
 * (`targetImg` in js/ar-scenes/*.js). If an SVG is redrawn and its target is
 * not recompiled, the camera keeps looking for the old drawing: on the old
 * card it still locks, on a newly printed card it never does, and every
 * student falls back to the screen view with nothing to say why.
 *
 * scripts/compile-mind-targets.mjs records in ar-app/assets/mind/manifest.json
 * the SHA-256 of the art each target was compiled from and of the target file
 * itself. The check (scripts/mind-targets-lib.mjs checkTargets) compares
 * them with the files on disk, so a changed SVG, a hand-edited or missing
 * .mind file, a new station without a target and a target for a removed
 * station all fail here, on every pull request. It needs no browser.
 *
 * Fix a failure with: node scripts/compile-mind-targets.mjs  (needs
 * `cd tests && npm ci` and the Playwright browser), or --only=<key>.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    APP, COMPILER, RENDER, checkTargets, loadScenes, readManifest, targetKey,
} from '../../scripts/mind-targets-lib.mjs';

const manifest = readManifest();
const clone = () => JSON.parse(JSON.stringify(manifest));

test('every .mind file matches the art it was compiled from', () => {
    assert.deepEqual(checkTargets(), [], 'run node scripts/compile-mind-targets.mjs');
});

test('every built-in station has a target, and nothing else does', () => {
    const scenes = loadScenes();
    assert.ok(scenes.length >= 30, 'the 30 built-in stations are read from js/ar-scenes/');
    const keys = scenes.map(targetKey).sort();
    assert.deepEqual(Object.keys(manifest.targets).sort(), keys);
    for (const s of scenes) {
        const m = manifest.targets[targetKey(s)];
        assert.equal(m.scenarioId, s.scenarioId);
        assert.equal(m.locationIndex, s.locationIndex, `${targetKey(s)}: the station number on the card comes from here`);
        assert.equal(m.art, s.targetImg);
        assert.equal(m.mind, `assets/mind/${targetKey(s)}.mind`, 'the path camera-mode.js derives (mindUrlFor)');
    }
});

test('the targets were compiled by the vendored compiler, from the art at scene size', () => {
    assert.equal(manifest.compiler, COMPILER);
    assert.deepEqual(manifest.render, RENDER, 'drawn at 1200 x 800 on white, so a tracked point is a scene coordinate');
    assert.ok(existsSync(resolve(APP, 'vendor/mindar/1.2.5/mindar-image.prod.js')));
});

test('each target holds feature points to track (the counts the pull request reports)', () => {
    for (const [key, m] of Object.entries(manifest.targets)) {
        assert.ok(m.features && m.features.fullScale >= 100, `${key}: ${JSON.stringify(m.features)} — too few features to lock reliably`);
        assert.ok(m.features.tracking >= 20, `${key}: ${m.features.tracking} tracking points`);
        // A .mind file is msgpack: a map holding the format version 2 that
        // MindAR's importData refuses to read anything else than.
        const buf = readFileSync(resolve(APP, m.mind));
        assert.equal(buf.length, m.bytes);
        assert.ok(buf.includes(Buffer.from([0xa1, 0x76, 0x02])), `${key}: no {v: 2} header`);
    }
});

test('the check fails when the art changes, the target changes, or a station is missing', () => {
    const [key] = Object.keys(manifest.targets);

    const art = clone();
    art.targets[key].artSha256 = '0'.repeat(64);
    assert.ok(checkTargets(art).some((p) => p.startsWith(key) && /changed since its \.mind file was compiled/.test(p)));

    const mind = clone();
    mind.targets[key].mindSha256 = '0'.repeat(64);
    assert.ok(checkTargets(mind).some((p) => p.startsWith(key) && /not the file the compiler wrote/.test(p)));

    const missing = clone();
    delete missing.targets[key];
    assert.ok(checkTargets(missing).some((p) => p.startsWith(key) && /no compiled target/.test(p)));

    const extra = clone();
    extra.targets['no-such-scenario_loc'] = extra.targets[key];
    assert.ok(checkTargets(extra).some((p) => p.startsWith('no-such-scenario_loc') && /no longer exists/.test(p)));

    const old = clone();
    old.compiler = 'mind-ar@0.0.0';
    assert.ok(checkTargets(old).some((p) => /recompile/.test(p)));
});
