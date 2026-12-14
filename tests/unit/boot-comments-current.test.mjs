/**
 * The boot rationale describes the page as it is, and counts the third-party
 * script tags right.
 *
 * Two comments justify booting on readyState instead of DOMContentLoaded: the
 * paragraph in js/offline-manager.js and the stand-down comment in
 * js/boot-watchdog.js. A deferred third-party scanner library from unpkg once
 * made DOMContentLoaded wait; the QR scanner and its deferred tag have since been
 * removed (app.js records the removal at the old binding site), and index.html
 * contains no unpkg reference and no deferred script at all. The readyState gate
 * is still the right gate, because the next deferred third party would recreate
 * the hazard, so both comments say the deferred tag WAS there, that it was
 * removed, and why the gate stays.
 *
 * The count of synchronous third-party script tags in boot-watchdog.js is
 * stated as a number and pinned here against the HTML (`<script
 * src="https://…">` without defer or async across ar-app/*.html and
 * ar-app/*\/*.html; 0 since the Firebase SDK is served from vendor/firebase/,
 * 38 to 40 gstatic tags before), so it cannot go stale silently. The readyState gates in both files are pinned beside the comment that
 * defends them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const OM = read('ar-app/js/offline-manager.js');
const WD = read('ar-app/js/boot-watchdog.js');
const INDEX = read('ar-app/index.html');

/** Every shipped page under ar-app, two directory levels deep. */
function pages(dir = APP_DIR, out = [], depth = 0) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (['node_modules', 'vendor', 'images', 'assets', 'icons'].includes(name)) continue;
            if (depth < 2) pages(p, out, depth + 1);
        } else if (name.endsWith('.html')) out.push(p);
    }
    return out;
}

test('the premise — index.html has no deferred script and no unpkg tag', () => {
    assert.ok(!/<script[^>]*\bdefer\b/.test(INDEX), 'a deferred script is back');
    assert.ok(!/unpkg\.com/.test(INDEX), 'an unpkg reference is back');
    assert.match(appSource(), /third-party fetch of unpkg\.com on every student page load/,
        'app.js still records the scanner removal this rests on');
});

test('the boot paragraph in offline-manager.js no longer claims a present deferred tag', () => {
    const at = OM.indexOf('// BOOT ON readyState');
    assert.notEqual(at, -1, 'the boot rationale must still be there');
    const para = OM.slice(at, OM.indexOf('(function bootOfflineManager', at));
    assert.ok(!/index\.html defers a/.test(para),
        'present tense: the tag it points at does not exist');
    assert.match(para, /went with the QR scanner/, 'it must say what removed the tag');
    assert.match(para, /readyState/, 'and still explain the gate that stays');
});

test('the stand-down comment in boot-watchdog.js says the same', () => {
    const at = WD.indexOf('THE STAND-DOWN CONDITION IS readyState');
    assert.notEqual(at, -1);
    const para = WD.slice(at, WD.indexOf('function checkReady', at));
    assert.ok(!/index\.html defers a/.test(para));
    assert.match(para, /has since been removed/);
    assert.match(WD, /function checkReady\(\) \{ if \(document\.readyState !== 'loading'\) stand_down\(\); \}/,
        'the gate the comment says stays must still be the readyState check');
});

test('the third-party script tag count in boot-watchdog.js matches the HTML', () => {
    let count = 0, sdk = 0;
    for (const p of pages()) {
        // The markup as written, comments out: not the page code inlined back
        // in, whose CDN fallbacks are written only when a vendored copy is missing.
        const src = readFileSync(p, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        for (const m of src.matchAll(/<script\b[^>]*\bsrc="(?:https?:)?\/\/[^"]*"[^>]*>/g)) {
            if (!/\b(defer|async)\b/.test(m[0])) count++;
        }
        sdk += [...src.matchAll(/<script src="[^"]*vendor\/firebase\/[^"]+"/g)].length;
    }
    // The SDK tags are still there, now same-origin, and still synchronous.
    assert.ok(sdk >= 30, `expected the SDK tag set from vendor/firebase/, found ${sdk}`);
    const m = /synchronous third-party <script src> tags — (\d+) of them across/.exec(WD);
    assert.ok(m, 'boot-watchdog.js must state the count as a number');
    assert.equal(Number(m[1]), count, 'the stated count must match the tree');
});
