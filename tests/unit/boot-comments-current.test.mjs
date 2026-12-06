/**
 * The boot rationale described a deferred unpkg scanner that a later fix
 * removed, and counted the gstatic tags wrong.
 *
 * Two comments justified booting on readyState rather than DOMContentLoaded
 * with "index.html defers a third-party scanner library from unpkg" in the
 * present tense: the paragraph in js/offline-manager.js and the stand-down
 * comment in js/boot-watchdog.js. A later fix removed the QR scanner and with
 * it the deferred unpkg tag (app.js records the removal at the old binding
 * site); index.html now contains no unpkg reference and no deferred script at
 * all. The readyState gate is still the right gate — the next deferred third
 * party would recreate the hazard — but a maintainer sent to look for the
 * tag would not find it, and might conclude the gate is unnecessary.
 *
 * Separately, boot-watchdog.js said "thirty-seven" synchronous gstatic tags;
 * counting `<script src="https://www.gstatic.com/firebasejs…">` across
 * ar-app/*.html and ar-app/*\/*.html gives 38, none deferred.
 *
 * FIXED: both comments now say the deferred tag WAS there, that a later fix
 * removed it, and why the gate stays; the count is stated as a number and is
 * pinned here against the HTML so it cannot go stale silently. The code — the
 * readyState gates in both files — is untouched, and the gate the stand-down
 * comment defends is pinned beside it.
 *
 * NOT changed: app.js carries the same stale sentence at its own boot
 * comment; that file is outside the fix.
 *
 * Fails against the unmodified tree: 3 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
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
    assert.match(read('ar-app/app.js'), /third-party fetch of unpkg\.com on every student page load/,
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

test('the gstatic tag count in boot-watchdog.js matches the HTML', () => {
    let count = 0, deferred = 0;
    for (const p of pages()) {
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(/<script src="https:\/\/www\.gstatic\.com\/firebasejs[^>]*>/g)) {
            count++;
            if (/\bdefer\b/.test(m[0])) deferred++;
        }
    }
    assert.ok(count >= 30, `expected the SDK tag set, found ${count}`);
    assert.equal(deferred, 0, 'the "none deferred" claim');
    const m = /www\.gstatic\.com — (\d+) of them across/.exec(WD);
    assert.ok(m, 'boot-watchdog.js must state the count as a number');
    assert.equal(Number(m[1]), count, 'the stated count must match the tree');
});
