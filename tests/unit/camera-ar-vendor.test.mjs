/**
 * Camera AR mode: MindAR is self-hosted, version-pinned and licensed.
 *
 * The camera mode tracks the station card with MindAR image tracking
 * (mind-ar@1.2.5, MIT). It is served from ar-app/vendor/mindar/1.2.5/ — the
 * image build and the two chunks it imports, byte for byte from the npm
 * package — never from a CDN, and its licence ships beside it. The hashes
 * below pin each file, as tests/unit/firebase-sdk-vendored.test.mjs pins the Firebase
 * SDK: a changed file means a changed tracker, and the station targets
 * (assets/mind/*.mind) are tied to the compiler that wrote them.
 *
 * It is loaded only by js/camera-mode.js, with a dynamic import() when a
 * station starts the camera, so no page pays for it while the switch is off.
 * The three.js build of the same version serves only the 3D test page
 * (test-3d-cooler.html), through that page's import map.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DIR = resolve(repo, 'ar-app/vendor/mindar/1.2.5');
const sha384 = (f) => 'sha384-' + createHash('sha384').update(readFileSync(resolve(DIR, f))).digest('base64');

// From `openssl dgst -sha384 -binary <file> | openssl base64 -A` on the files
// of mind-ar-1.2.5.tgz (npm integrity sha512-YsbiNYaN…dns/Evw==).
const PINNED = {
    'mindar-image.prod.js': 'sha384-hWwJbySAF+K3yQuqupwebOlSqX/EqF48nEWrP0b07KI4dPCptfGG63ldC2IgjRRg',
    'mindar-image-three.prod.js': 'sha384-V4MJvKKF+j4p5na1bzvsCAqd88oPPyGSRD/QSJM0Ad+Nkx88/3wnkr7Cx3caZmpt',
    'controller-mGt1s8dJ.js': 'sha384-W3Rzopa38tOxYsa61y7j6iuTp2lQqVd5yyUDDqsH4HAq4VFn0jkYID1XxaZN2z+b',
    'ui-fBadYuor.js': 'sha384-Oyn7cnP7WvbPO8Q88Ok9Yyuk59CMzTDz/dDOvQrYdyPmHdIOk6OsWdeIW7km99jg',
    LICENSE: 'sha384-CiTQIVpgct8hNeYP35qoWiw5PXlikq0w5ni7TDkR6Bv8YdAqVoSqwtln7FASkP9B',
};

test('the vendored MindAR files are the pinned 1.2.5 files', () => {
    for (const [f, h] of Object.entries(PINNED)) assert.equal(sha384(f), h, `vendor/mindar/1.2.5/${f} changed`);
    // README.md, and manifest.json, which scripts/vendor-libs.mjs writes (vendor-libs.test.mjs).
    const onDisk = readdirSync(DIR).filter((f) => f !== 'README.md' && f !== 'manifest.json').sort();
    assert.deepEqual(onDisk, Object.keys(PINNED).sort(), 'only the image build, its three.js build, their chunks and the licence');
});

test('the licence is MIT and ships with the code', () => {
    const lic = readSource(resolve(DIR, 'LICENSE'), 'utf8');
    assert.match(lic, /^MIT License/);
    assert.match(lic, /Copyright \(c\) 2020 hiukim/);
    assert.match(readSource(resolve(DIR, 'README.md'), 'utf8'), /mind-ar@1\.2\.5/);
});

test('the image build imports only its own chunks, by relative path', () => {
    const entry = readSource(resolve(DIR, 'mindar-image.prod.js'), 'utf8');
    const imports = [...entry.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(imports, ['./controller-mGt1s8dJ.js', './ui-fBadYuor.js']);
    const ctrl = readSource(resolve(DIR, 'controller-mGt1s8dJ.js'), 'utf8');
    for (const m of ctrl.matchAll(/from\s+"([^"]+)"/g)) assert.match(m[1], /^\.\//, `controller imports ${m[1]}`);
});

test('the three.js build imports the same chunks and three.js, nothing else', () => {
    const entry = readSource(resolve(DIR, 'mindar-image-three.prod.js'), 'utf8');
    const imports = [...entry.matchAll(/from\s*"([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(imports, ['./controller-mGt1s8dJ.js', './ui-fBadYuor.js', 'three', 'three/addons/renderers/CSS3DRenderer.js']);
    // Only the 3D test page resolves those two names, to the pinned three.js.
    const page = readSource(resolve(repo, 'ar-app/test-3d-cooler.html'), 'utf8');
    assert.match(page, /"three": "\.\/vendor\/three\/0\.160\.1\/three\.module\.min\.js"/);
    assert.match(page, /"three\/addons\/": "\.\/vendor\/three\/0\.160\.1\/examples\/jsm\/"/);
    assert.match(page, /"mindar-image-three": "\.\/vendor\/mindar\/1\.2\.5\/mindar-image-three\.prod\.js"/);
});

test('camera-mode.js loads the self-hosted copy, and nothing loads MindAR from a CDN', () => {
    const mode = readSource(resolve(repo, 'ar-app/js/camera-mode.js'), 'utf8');
    assert.match(mode, /var MINDAR_URL = 'vendor\/mindar\/1\.2\.5\/mindar-image\.prod\.js';/);
    assert.match(mode, /import\(new URL\(MINDAR_URL, global\.location\.href\)\.href\)/, 'a dynamic import, only when a station starts the camera');
    const offenders = [];
    const walk = (d) => {
        for (const n of readdirSync(d)) {
            const full = join(d, n);
            if (statSync(full).isDirectory()) { if (n !== 'vendor') walk(full); continue; }
            if (!/\.(js|html)$/.test(n)) continue;
            const src = readSource(full, 'utf8');
            if (/(jsdelivr|unpkg|cdnjs)[^"'\s]*mind-?ar/i.test(src) || /<script[^>]+mindar/i.test(src)) offenders.push(relative(repo, full));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [], 'MindAR is self-hosted and loaded only by camera-mode.js');
});
