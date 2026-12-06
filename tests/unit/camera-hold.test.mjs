/**
 * The hold (js/camera-mode.js; owner's request of 28 November 2026): once
 * the camera has found the station card, the card stays on the screen when
 * the camera loses it, drawn from its own art, with its clues and its 3D
 * room, so the student can move the phone freely; pointing at the card again
 * shows it live.
 *
 * Pins the switch (on as shipped, ?hold=off for one tab, never with the
 * switch off), the line the student reads, how the camera view's loss
 * handling uses it, the field ar_overlay_activated records and the export
 * seam. The view itself (the card kept in its place with its clues, the 3D
 * room still turning, the card found again) is pinned in
 * tests/e2e/camera-ar.spec.mjs and tests/e2e/camera-depth.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function config({ host = 'ar-vet.web.app', search = '', source } = {}) {
    const win = {
        location: { hostname: host, search, href: `https://${host}/scene-viewer.html${search}` },
        sessionStorage: { getItem: () => null, setItem() {} },
        console: { log() {}, warn() {} },
    };
    win.window = win;
    vm.createContext(win);
    vm.runInContext(source || read('ar-app/js/camera-ar-config.js'), win);
    return win.CameraARConfig;
}

test('the hold ships on, for students on the live host as anywhere', () => {
    const c = config();
    assert.equal(c.HOLD_SWITCH, true);
    assert.equal(c.hold(), true);
    assert.equal(config({ search: '?scenario=week0-ministry-01&location=0&role=navigator' }).hold(), true);
    assert.equal(config({ host: '127.0.0.1' }).hold(), true);
});

test('?hold=off turns it off for that tab; the switch off turns it off everywhere', () => {
    assert.equal(config({ search: '?scenario=x&location=0&hold=off' }).hold(), false);
    assert.equal(config({ search: '?hold=off' }).hold(), false);
    assert.equal(config({ search: '?hold=offer' }).hold(), true, 'only the exact value');
    const off = read('ar-app/js/camera-ar-config.js').replace('var HOLD_ENABLED = true;', 'var HOLD_ENABLED = false;');
    assert.notEqual(off, read('ar-app/js/camera-ar-config.js'), 'the switch is the one line');
    const c = config({ source: off });
    assert.equal(c.HOLD_SWITCH, false);
    assert.equal(c.hold(), false);
});

test('the line the student reads, in both languages', () => {
    const c = config();
    assert.equal(c.copy('en', 'held'), 'The card stays on the screen: you can move the phone.');
    assert.equal(c.copy('el', 'held'), 'Η κάρτα μένει στην οθόνη: μπορείς να μετακινήσεις το κινητό.');
});

test('the camera view: a lost card is held after the grace, stays held when a clue closes and through a turn', () => {
    const src = read('ar-app/js/camera-mode.js');
    // The switch is read once per station, never with ?steady=off.
    assert.match(src, /c\.hold = !c\.steadyOff && holdOn\(\);/);
    assert.match(src, /function holdOn\(\) \{ var c = cfg\(\); return !!\(c && typeof c\.hold === 'function' && c\.hold\(\)\); \}/);
    // A loss that lasts LOSS_GRACE_MS holds the card (the hold) instead of the search.
    assert.match(src, /var grace = c\.hold \? pinned : /);
    assert.match(src, /if \(c\.hold \|\| \(overlayFocus\(\) && c\.card\)\) \{ enterHeld\(c\); return; \}/);
    // Closing a clue while held keeps the card with the hold on.
    assert.match(src, /else if \(c\.held && !focus && !c\.hold\) \{ exitHeld\(c\); if \(lost\) scanState\(c\); \}/);
    // A turned phone keeps the card held, in its place on the turned screen.
    assert.match(src, /if \(c\.hold && \(c\.held \|\| c\.pinMode === 'pinned' \|\| c\.pinMode === 'locking'\)\) \{/);
    assert.match(src, /\} else if \(c\.pinMode === 'pinned' && \(c\.card \|\| c\.held\)\) \{/);
    // A card the tracker reported lost keeps its last frame (no stall swap to the live video).
    assert.match(src, /c\.session\.state\(\) === 'locked' && global\.performance\.now\(\) - c\.pose\.at > STALL_MS/);
    // The overlay hears it (ar_overlay_activated's hold), and the state reports it.
    assert.match(src, /height: FRAME\.height, hold: c\.hold \};/);
    assert.match(src, /hold: !!cur\.hold,/);
    // The line shows the first time on the page only (every station keeps
    // its card), for HOLD_TELL_MS.
    assert.match(src, /var LOSS_GRACE_MS = 900, HOLD_TELL_MS = 3500;/);
    assert.match(src, /var heldTold = false;/);
    assert.match(src, /else if \(!heldTold\) \{/);
});

test('the view\'s time is reported when the page is hidden (the session still open) and when the view ends', () => {
    const src = read('ar-app/js/camera-mode.js');
    assert.match(src, /global\.document\.visibilityState === 'hidden' && cur && cur\.stage\) logTime\(cur, false\);/);
    assert.match(src, /function leave\(\) \{\s*if \(!cur\) return;\s*logTime\(cur, true\);/);
    assert.match(src, /logFallback\(info, reason\);\s*logTime\(c, true\);/);
    assert.match(src, /Math\.min\(500, ts - c\._acctAt\)/, 'one frame counts half a second at most');
});

test('ar_overlay_activated records the hold', () => {
    const ov = read('ar-app/js/ar-overlay.js');
    assert.match(ov, /logEvent\('ar_overlay_activated', \{[^}]*hold: !!\(S\.cam && S\.cam\.hold\) \}\);/);
});

test('the export records the change: the CAMERA-HOLD seam, read from ar_overlay_activated\'s hold', () => {
    const seams = read('ar-app/analytics/export-seams.js');
    const at = seams.indexOf("id: 'CAMERA-HOLD',");
    assert.ok(at > 0, 'the seam is there');
    const block = seams.slice(at, seams.indexOf('notFolded', at));
    assert.match(block, /data\.hold/);
    assert.match(block, /affectedConditions: \['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'\]/);
    assert.match(block, /fixCommittedUtc: '\d{4}-\d{2}-\d{2}'/);
});
