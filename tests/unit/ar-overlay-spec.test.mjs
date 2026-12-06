/**
 * ar-overlay-spec.js is now hand-edited, so it needs a contract.
 *
 * Its header used to say "AUTO-MIRRORED from design/ar-slice/build-spec.json
 * — do not hand-edit; regenerate with scripts." That source has never existed
 * in the repository's history (checked across every commit), and no script
 * here regenerates the file. The instruction forbade editing the only copy
 * that exists while pointing at a regeneration path that does not.
 *
 * With the header corrected to say "Edit the spec file directly", the safety
 * net that a generator would have provided has to come from somewhere, because
 * js/ar-overlay.js fails SOFTLY:
 *
 *     var SPEC = global.AR_SLICE_SPEC;
 *     if (!SPEC) { console.warn('[AROverlay] no AR_SLICE_SPEC — engine inert'); return; }
 *
 * An inert AR engine on a phone in a workshop looks like "the AR just didn't
 * work today", not like a broken file — and the engine is the AR half of an AR-vs-
 * paper study, so the overlays not appearing is the independent variable
 * quietly going missing.
 *
 * The tests assert only what the engine actually reads, so authoring
 * freedom over the rest of the spec is preserved.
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
const SPEC_SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'ar-overlay-spec.js'), 'utf8');
const ENGINE_SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'ar-overlay.js'), 'utf8');

/** Evaluate the spec file the way a browser would. */
const SPEC = (() => {
    const win = {};
    new Function('window', SPEC_SRC)(win);
    return win.AR_SLICE_SPEC;
})();

test('the file still defines window.AR_SLICE_SPEC', () => {
    // If a hand-edit breaks the global, the engine goes inert with only a warning.
    assert.ok(SPEC && typeof SPEC === 'object', 'AR_SLICE_SPEC must be an object');
});

test('the fields the engine reads are all present', () => {
    // Exactly the reads in ar-overlay.js — nothing more, so the rest of the
    // spec stays free to change.
    assert.ok(SPEC.scene, 'scene');
    assert.ok(SPEC.scene.coordinateSpace, 'scene.coordinateSpace — the overlay geometry frame');
    assert.equal(typeof SPEC.scene.coordinateSpace.width, 'number');
    assert.equal(typeof SPEC.scene.coordinateSpace.height, 'number');
    assert.ok(SPEC.motionParams, 'motionParams');
    assert.ok(SPEC.motionParams.directionA, 'motionParams.directionA — the default direction');
    assert.ok(SPEC.meta && SPEC.meta.chosenDirection, 'meta.chosenDirection — logged with every activation');
});

test('the coordinate space is usable, not zero', () => {
    // A zero or negative frame divides overlay positions into nonsense
    // rather than throwing, so it would surface as misplaced callouts.
    const { width, height } = SPEC.scene.coordinateSpace;
    assert.ok(width > 0 && height > 0, `coordinateSpace must be positive, got ${width}x${height}`);
});

test('the chosen direction names a direction that exists', () => {
    // meta.chosenDirection is recorded on every ar_overlay_activated event,
    // so a value with no matching motionParams entry would put a label in the
    // research data that nothing in the spec backs.
    const chosen = SPEC.meta.chosenDirection;
    const key = 'direction' + String(chosen).toUpperCase();
    assert.ok(SPEC.motionParams[key],
        `meta.chosenDirection is "${chosen}" but motionParams.${key} does not exist`);
});

test('the engine still fails soft rather than throwing', () => {
    // The reason the tests exist. If the soft-fail guard were ever removed, a bad
    // edit would take the scene viewer down instead of degrading.
    assert.match(ENGINE_SRC, /if \(!SPEC\) \{[^}]*return;/,
        'ar-overlay.js must keep no-oping when the spec is missing');
});

test('the header no longer claims a source that does not exist', () => {
    // The defect itself: an instruction that cannot be followed is worse than
    // no instruction, because it stops the one edit that would work.
    assert.ok(!/AUTO-MIRRORED from design\/ar-slice\/build-spec\.json/.test(SPEC_SRC),
        'the mirrored-source claim was false — the path has never been in this repo');
    assert.ok(!/do not hand-edit; regenerate with scripts/.test(SPEC_SRC),
        'there is no script to regenerate with');
});

test('the scan and lock beats the camera AR mode reads', () => {
    // js/ar-overlay.js (cameraFound) starts the intro at beats.lock.start when
    // the card is found; js/camera-mode.js shows the scan caption while the
    // card is out of view and the lock caption when it is found. Each beat
    // names the tracking event that drives it.
    const beat = (id) => (SPEC.beats || []).find((b) => b && b.id === id);
    const scan = beat('scan'), lock = beat('lock');
    assert.ok(scan && lock, 'beats.scan and beats.lock');
    assert.equal(scan.drivenBy, 'targetLost');
    assert.equal(lock.drivenBy, 'targetFound');
    assert.equal(typeof lock.start, 'number');
    assert.ok(lock.start > 0 && lock.start < 6, 'inside the engine intro (INTRO_END 6 s)');
    for (const b of [scan, lock]) assert.ok(b.caption && b.caption.en && b.caption.el, `${b.id}: a caption in both languages`);
    assert.equal(scan.caption.en, 'Point at the station card', 'the words the task gives for a lost card');
    assert.match(ENGINE_SRC, /S\.t = beatStart\('lock', 2\.5\);/);
});
