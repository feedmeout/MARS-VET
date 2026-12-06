/**
 * Ar-overlay.js's header said the engine was "Feature-gated to
 * HVAC&Refrigeration · Week 1 · Location 0 only" and mirrored a file that
 * never existed.
 *
 * Two paragraphs below that line the code is a scene-agnostic registry
 * lookup over window.AR_SCENES; scene-viewer.html loads 26 scene modules
 * across every HVAC, tourism and Week-0 location, and CustomScenes.
 * toEngineScene feeds teacher-authored scenes into the same engine. The
 * "mirrored from design/ar-slice/build-spec.json" clause pointed at a file
 * ar-overlay-spec.js's own header records as never having been in the
 * repository (pinned by ar-overlay-spec.test.mjs).
 *
 * Anyone deciding whether the engine could run on a new scene was told no
 * by the header and yes by the code. Fixed: the header names the registry
 * and the real spec file. No code changed.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const OV = read('ar-app/js/ar-overlay.js');
const VIEWER = read('ar-app/scene-viewer.html');
const SPEC = read('ar-app/js/ar-overlay-spec.js');

/** Everything above the IIFE — the module header. */
const HEADER = OV.slice(0, OV.indexOf('(function (global)'));

test('case 1: the header does not claim a single-scene feature gate', () => {
    assert.ok(HEADER.length > 0 && HEADER.length < 4000, 'header found');
    assert.ok(!/Feature-gated/.test(HEADER), 'the engine is not gated to one scene');
    assert.ok(!/Location 0 only/.test(HEADER));
    assert.match(HEADER, /window\.AR_SCENES/, 'the header names the registry the code reads');
});

test('case 2: the header points at the spec file that exists, not a phantom design file', () => {
    assert.ok(!/build-spec\.json/.test(HEADER), 'design/ar-slice/build-spec.json never existed');
    assert.match(HEADER, /ar-overlay-spec\.js/);
    assert.match(SPEC, /window\.AR_SLICE_SPEC = \{/);
});

test('case 3: the code really is scene-agnostic (the premise)', () => {
    assert.match(OV, /function sceneFor\(ctx\) \{\s*\n\s*var reg = global\.AR_SCENES;/);
    const tags = [...VIEWER.matchAll(/<script src="js\/ar-scenes\/([\w-]+)\.js"><\/script>/g)].map((m) => m[1]);
    assert.ok(tags.length >= 20, `scene modules loaded by the viewer: ${tags.length}`);
    for (const family of ['hvac-refrigeration-', 'tourism-', 'week0-']) {
        assert.ok(tags.some((t) => t.startsWith(family)), family + ' scenes register too');
    }
});

test('case 4: teacher-authored scenes reach the same engine', () => {
    assert.match(read('ar-app/js/custom-scenes.js'), /toEngineScene: toEngineScene/);
    assert.match(VIEWER, /CustomScenes\.toEngineScene === 'function'/);
});
