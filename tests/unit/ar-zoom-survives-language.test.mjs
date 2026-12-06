/**
 * Toggling the language discarded the student's zoom.
 *
 * toggleLanguage ends with loadLocation(currentLocation), and loadLocation
 * calls resetZoom() unconditionally — scale = 1, translateX/Y = 0. That is
 * right for a real navigation (new image, refit) and wrong here: the scene
 * art is byte-identical across languages, so a student who had pinched in to
 * read a baked-in label was thrown back to 1.0x fit and had to find their
 * place again, for a change that touched no pixels of the image.
 *
 * SAVED AND RESTORED AROUND THE RELOAD, rather than teaching loadLocation to
 * skip the reset. goToLocation assigns currentLocation BEFORE delegating, so
 * by the time loadLocation runs it cannot tell a navigation from a redraw —
 * the same constraint that put an earlier fix's guard in goToLocation. Restoring at the
 * one call site that needs it keeps the reset unconditional for every other
 * caller, including the deep-link boot path where a refit IS wanted.
 *
 * Structural: the fix lives in scene-viewer.html's inline script, too large to
 * instantiate, and the zoom state is module-scope in the same IIFE.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function body(anchor) {
    const at = SRC.indexOf(anchor);
    assert.notEqual(at, -1, anchor + ' not found — renamed?');
    const open = SRC.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < SRC.length; i++) {
        const c = SRC[i], next = SRC[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, anchor + ' braces did not balance');
    const out = SRC.slice(at, i + 1);
    assert.ok(out.length > 60, anchor + ' extracted suspiciously short');
    return out;
}

const toggle = () => code(body('window.toggleLanguage = function()'));

// ---------------------------------------------------------------------------
// The fix.
// ---------------------------------------------------------------------------

test('the zoom is captured before the reload and put back after', () => {
    const t = toggle();
    assert.match(t, /var keepScale = scale, keepX = translateX, keepY = translateY;/);
    const iSave = t.indexOf('var keepScale');
    const iLoad = t.indexOf('loadLocation(currentLocation)');
    const iRestore = t.indexOf('scale = keepScale');
    assert.ok(iSave !== -1 && iLoad !== -1 && iRestore !== -1, 'wiring missing');
    assert.ok(iSave < iLoad, 'the zoom must be read BEFORE resetZoom runs');
    assert.ok(iLoad < iRestore, 'and reapplied AFTER the reload');
});

test('the pan offset is restored too, not just the scale', () => {
    // resetZoom clears all three. Restoring scale alone would keep the
    // magnification and dump the student at the centre of the image — still
    // losing the label they were reading.
    const t = toggle();
    assert.match(t, /translateX = keepX;/);
    assert.match(t, /translateY = keepY;/);
});

test('the restored transform is actually applied', () => {
    // The variables drive nothing until applyTransform writes the style.
    const t = toggle();
    const iRestore = t.indexOf('scale = keepScale');
    const iApply = t.indexOf('applyTransform()');
    assert.ok(iApply > iRestore, 'applyTransform must follow the assignment');
});

test('the zoom buttons are resynced to the restored scale', () => {
    // They are enabled/disabled from `scale`; without the resync they would still
    // describe the 1.0x the reset left, so zoom-out would read as disabled
    // on a zoomed-in scene.
    const t = toggle();
    assert.match(t, /syncZoomButtons\(\)/);
});

test('nothing happens when the student was not zoomed in', () => {
    // At fit, restoring is a pointless write — and the guard keeps the
    // untouched behaviour byte-identical for the common case.
    const t = toggle();
    assert.match(t, /if \(keepScale > 1\.001\)/);
});

// ---------------------------------------------------------------------------
// What must NOT change.
// ---------------------------------------------------------------------------

test('loadLocation still resets zoom for everyone else', () => {
    // A real navigation shows a different image and must refit. The fix is
    // deliberately at one call site, not in loadLocation.
    const l = code(body('function loadLocation(index)'));
    assert.match(l, /resetZoom\(\)/);
});

test('resetZoom itself is unchanged', () => {
    const r = code(body('function resetZoom()'));
    assert.match(r, /scale = 1;/);
    assert.match(r, /translateX = 0;/);
    assert.match(r, /translateY = 0;/);
    assert.match(r, /applyTransform\(\);/);
});

test('the reset button still resets', () => {
    // The student needs a way back to fit; the row must not remove it.
    assert.match(code(SRC), /zr\.addEventListener\('click', function \(\) \{ resetZoom\(\); showZoomLevel\(\); syncZoomButtons\(\); \}\)/);
});

test('the toggle keeps everything the earlier rows added', () => {
    // An earlier fix's panel repaint and the persistence/telemetry all live in
    // toggleLanguage; the zoom restore was inserted among them.
    const t = toggle();
    assert.match(t, /refreshOpenPanels\(\)/, 'open panels are refreshed in place');
    assert.match(t, /localStorage\.setItem\('marsvet_language', currentLang\)/);
    assert.match(t, /logEvent\('language_changed'/);
    assert.match(t, /decisionSystem\.setLanguage\(currentLang\)/);
});

test('the restore runs before the panels are repainted', () => {
    // Both follow loadLocation. Ordering them puts the image back under the
    // student before the panel content is rebuilt over it.
    const t = toggle();
    assert.ok(t.indexOf('applyTransform()') < t.indexOf('refreshOpenPanels()'));
});

test('the language toggle is still the only place that does this', () => {
    // A second copy elsewhere would mean the restore logic can drift. If
    // another caller ever needs it, it should be extracted, not duplicated.
    assert.equal((code(SRC).match(/var keepScale = scale/g) || []).length, 1);
});
