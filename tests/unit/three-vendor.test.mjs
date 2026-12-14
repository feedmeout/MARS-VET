/**
 * three.js for the 3D test page and the stations' models: self-hosted, version-pinned and licensed.
 *
 * The 3D test page (test-3d-cooler.html) and the stations' 3D models (js/ar-models.js) are drawn with three.js 0.160.1 (MIT), served from ar-app/vendor/three/0.160.1/ and never
 * from a CDN, as the camera mode's tracker is (camera-ar-vendor). The hashes below pin each file, byte for byte from three-0.160.1.tgz (npm
 * integrity sha512-Bgl2wPJy...WrQTBQ==).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DIR = resolve(repo, 'ar-app/vendor/three/0.160.1');
const sha384 = (f) => 'sha384-' + createHash('sha384').update(readFileSync(resolve(DIR, f))).digest('base64');

const PINNED = {
    'three.module.min.js': 'sha384-8/hf5tabFfIo0BPku31TKUvGIKpWGYaMwNtlSNqNyZzXgZCMd4lnOGWbJElML9dv',
    'examples/jsm/loaders/GLTFLoader.js': 'sha384-oxY9vSeh7Mrt5WmhN8xfWoDRnmoW9krEiRBY7vJKaK90jMUidM0fhbUwcblpBgTu',
    'examples/jsm/utils/BufferGeometryUtils.js': 'sha384-jHGXS4+FuVOBnZkNme2ury3Ccg5DWDLYK22xX/WGdZCZsjRM4J+3n6Qc4CXx1Hjf',
    'examples/jsm/renderers/CSS3DRenderer.js': 'sha384-kun6Ii2gwnqbHpah2qoqybTj/X9DBYiO1XthOFhM4iWizW/hfS4yGzWrHcdJdDYa',
    'examples/jsm/libs/meshopt_decoder.module.js': 'sha384-zhZjnxc+3j2IeX2itXt+5CnnC0YleVRvu5EOaj733tRp38E9hBPnZjweEWX2kN7y',
    LICENSE: 'sha384-mUeSINM7srxm4QxsF/D79MqN53C5HNrAHfMITQbcYB4ik6l1vyy16IQ8CvUVdIDK',
};

function listed(dir) {
    const out = [];
    for (const n of readdirSync(dir)) {
        const full = join(dir, n);
        if (statSync(full).isDirectory()) out.push(...listed(full));
        else out.push(relative(DIR, full).split('\\').join('/'));
    }
    return out;
}

test('the vendored three.js files are the pinned 0.160.1 files, and only those', () => {
    for (const [f, h] of Object.entries(PINNED)) assert.equal(sha384(f), h, `vendor/three/0.160.1/${f} changed`);
    // README.md, and manifest.json, which scripts/vendor-libs.mjs writes (vendor-libs.test.mjs).
    assert.deepEqual(listed(DIR).filter((f) => f !== 'README.md' && f !== 'manifest.json').sort(), Object.keys(PINNED).sort());
});

test('the licence is MIT and ships with the code', () => {
    assert.match(readFileSync(resolve(DIR, 'LICENSE'), 'utf8'), /^The MIT License/);
    assert.match(readFileSync(resolve(DIR, 'README.md'), 'utf8'), /three@0\.160\.1/);
});

test('the add-ons import only three and each other, by relative path', () => {
    const code = (f) => readFileSync(resolve(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const imports = (f) => [...code(f).matchAll(/from\s*'([^']+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(imports('examples/jsm/loaders/GLTFLoader.js'), ['../utils/BufferGeometryUtils.js', 'three']);
    assert.deepEqual(imports('examples/jsm/utils/BufferGeometryUtils.js'), ['three']);
    assert.deepEqual(imports('examples/jsm/renderers/CSS3DRenderer.js'), ['three']);
    // The meshopt decoder (the stations' models are meshopt-compressed) imports nothing.
    assert.deepEqual(imports('examples/jsm/libs/meshopt_decoder.module.js'), []);
});
