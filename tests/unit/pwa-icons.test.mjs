/**
 * The PWA manifest listed only
 * SVG icons, and no page declared an `apple-touch-icon`.
 *
 * Two separate consequences:
 *
 *   Android/Chrome accepts an SVG in a manifest only patchily; the install
 *   prompt and home-screen icon want a raster.
 *
 *   iOS ignores the manifest's icons ENTIRELY and looks for
 *   <link rel="apple-touch-icon">. With none present, Add to Home Screen
 *   used a screenshot of the page — a student's home screen showed a blurry
 *   thumbnail instead of the app icon.
 *
 * The PNGs were rasterised from the existing SVGs with the environment's
 * headless Chromium, so they are the same artwork rather than a redraw.
 *
 * The cases assert file bytes and markup, not rendering — a PNG header carries
 * its real dimensions, so the size claims are checked against the files
 * themselves rather than trusted from the manifest.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const bytes = (rel) => readFileSync(resolve(repo, rel));

const MANIFEST = JSON.parse(read('ar-app/manifest.json'));
const INDEX = read('ar-app/index.html');

// A PNG's IHDR carries the true width/height — the only trustworthy source.
function pngSize(rel) {
    const d = bytes(rel);
    assert.deepEqual([...d.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        `${rel} is not a PNG`);
    return { w: d.readUInt32BE(16), h: d.readUInt32BE(20), size: d.length };
}

test('the manifest offers raster icons', () => {
    const png = MANIFEST.icons.filter(i => i.type === 'image/png');
    assert.ok(png.length >= 2, 'both 192 and 512 must be available as PNG');
    assert.ok(png.some(i => i.sizes === '192x192'));
    assert.ok(png.some(i => i.sizes === '512x512'));
});

test('PNG entries come FIRST, so an installer picks one', () => {
    // Order is the whole point — a browser that walks the list and takes the
    // first usable entry must not land on the SVG it cannot rasterise.
    const firstType = MANIFEST.icons[0].type;
    assert.equal(firstType, 'image/png',
        `the first icon must be a raster, got ${firstType}`);
});

test('the SVGs are kept, not thrown away', () => {
    // A browser that prefers vector should still get one; the fix adds a
    // format rather than trading one for another.
    assert.ok(MANIFEST.icons.some(i => i.type === 'image/svg+xml'),
        'the original SVG entries must remain');
});

test('every icon the manifest names actually exists', () => {
    // The class of bug worth catching: a manifest pointing at a file that was
    // renamed or never committed fails silently at install time.
    for (const icon of MANIFEST.icons) {
        const rel = `ar-app/${icon.src}`;
        assert.ok(existsSync(resolve(repo, rel)), `${icon.src} is referenced but missing`);
    }
});

test('the PNG files really are the sizes they claim', () => {
    // Read from the IHDR, not from the manifest that asserts it.
    for (const icon of MANIFEST.icons.filter(i => i.type === 'image/png')) {
        const { w, h } = pngSize(`ar-app/${icon.src}`);
        const [claimW, claimH] = icon.sizes.split('x').map(Number);
        assert.equal(w, claimW, `${icon.src} width`);
        assert.equal(h, claimH, `${icon.src} height`);
    }
});

test('index.html declares an apple-touch-icon', () => {
    // iOS never reads the manifest's icons. Without the link it screenshots
    // the page instead.
    assert.match(INDEX, /<link rel="apple-touch-icon"[^>]*href="icons\/apple-touch-icon\.png"/,
        'the apple-touch-icon link must be present');
    assert.match(INDEX, /rel="apple-touch-icon"[^>]*sizes="180x180"/,
        'iOS asks for 180x180');
});

test('the apple-touch-icon file exists and is 180x180', () => {
    const { w, h, size } = pngSize('ar-app/icons/apple-touch-icon.png');
    assert.equal(w, 180);
    assert.equal(h, 180);
    assert.ok(size > 500, 'a plausible image, not an empty placeholder');
});

test('the icons are not blank', () => {
    // A rasteriser that failed silently would still emit a valid PNG — of a
    // blank canvas. Compressed size is a crude but real signal: the artwork
    // has brackets and two words of text, so it cannot compress to almost
    // nothing the way a flat fill would.
    for (const rel of ['ar-app/icons/icon-192.png', 'ar-app/icons/icon-512.png',
                       'ar-app/icons/apple-touch-icon.png']) {
        const { size } = pngSize(rel);
        assert.ok(size > 1500, `${rel} is only ${size} bytes — probably a blank render`);
    }
});

test('the manifest is still valid JSON with its identity intact', () => {
    // Rewriting the icons array programmatically is exactly when the rest of
    // a manifest gets clobbered.
    assert.equal(MANIFEST.name, 'MARS-VET AR Learning');
    assert.equal(MANIFEST.short_name, 'MARS-VET');
    assert.equal(MANIFEST.display, 'standalone');
    assert.equal(MANIFEST.start_url, '/index.html');
    assert.equal(MANIFEST.theme_color, '#121A24');
});
