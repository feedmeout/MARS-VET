/**
 * A tall dialog put its own buttons out of reach, and an alert had no
 * other way out.
 *
 * `.mv-dialog-overlay` centred its child with `align-items:center` and had no
 * `overflow-y`; `.mv-dialog` had no `max-height`. A flex item centred that way
 * overflows its container equally at BOTH ends, and the container is
 * `position:fixed` with `overflow:visible`, which contributes nothing to
 * document scroll — so the overflow was simply unreachable by touch.
 * `.mv-dialog-actions` is the last child, so the bottom half of the overflow
 * ate the buttons.
 *
 * The dialog the overflow matters for is the consent WITHDRAWAL confirm: roughly 500
 * characters over four paragraphs, in both languages. On a phone in landscape,
 * or with Android font scaling turned up, "Delete my data" and "Keep my data"
 * were off-screen. The confirm at least had Escape and a backdrop click,
 * both resolving to the safe default — but `mvAlert` had NEITHER, and its
 * text is unbounded (showHotspotInfo passes scenario and teacher-authored
 * content straight through). A tall alert was a page reload.
 *
 * ms-states.js had already solved exactly the same overflow for its own modal
 * and wrote down why; ui-dialogs.js never got the same treatment.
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
const SRC = read('ar-app/js/ui-dialogs.js');

/** One CSS rule body out of the injected stylesheet. */
const rule = (selector) => {
    const at = SRC.indexOf(selector + '{');
    assert.notEqual(at, -1, selector + ' must still be declared');
    return SRC.slice(at, SRC.indexOf('}', at));
};

test('the scrim scrolls, so nothing can sit outside it unreachably', () => {
    const overlay = rule('.mv-dialog-overlay');
    assert.match(overlay, /overflow-y:auto/);
});

test('and it aligns to the top, not the centre', () => {
    // The load-bearing half. With align-items:center a too-tall dialog
    // overflows at BOTH ends and the top half cannot be scrolled to at all,
    // even once the scrim scrolls.
    const overlay = rule('.mv-dialog-overlay');
    assert.match(overlay, /align-items:flex-start/);
    assert.ok(!/align-items:center/.test(overlay));
});

test('the dialog is still centred when there is room for it', () => {
    // flex-start alone would pin every short dialog to the top of the screen,
    // which is a worse-looking fix for a problem only tall ones have.
    assert.match(rule('.mv-dialog'), /margin:auto/);
});

test('the dialog itself is bounded and scrolls its own content', () => {
    const dialog = rule('.mv-dialog');
    assert.match(dialog, /max-height:90dvh/, 'dvh, so a mobile URL bar cannot push it out');
    assert.match(dialog, /max-height:90vh/, 'with a vh fallback for browsers that ignore dvh');
    assert.match(dialog, /overflow-y:auto/);
    // Order matters: the vh declaration must come FIRST or it overrides dvh.
    assert.ok(dialog.indexOf('max-height:90vh') < dialog.indexOf('max-height:90dvh'),
        'the fallback has to be the earlier declaration');
});

test('an alert can now be dismissed by Escape', () => {
    assert.match(SRC, /if \(e\.key === 'Escape'\) \{ fin\(isConfirm \|\| isPrompt \? cancelVal : true\); return; \}/);
});

test('and by the backdrop, which is the one that exists on a phone', () => {
    // The device the layout fails on is a phone in landscape, and a phone has no
    // Escape key — so the backdrop is the escape that actually matters.
    const at = SRC.indexOf("ov.addEventListener('click'");
    assert.notEqual(at, -1);
    const handler = SRC.slice(at, at + 320);
    assert.match(handler, /if \(e\.target !== ov\) return;/);
    assert.match(handler, /fin\(isConfirm \|\| isPrompt \? cancelVal : true\)/);
});

test('a confirm and a prompt still take their SAFE default', () => {
    // The whole point of the pre-existing behaviour: dismissing "Delete class?"
    // must never mean yes.
    assert.match(SRC, /const cancelVal = isPrompt \? null : false;/);
    assert.match(SRC, /isConfirm \|\| isPrompt \? cancelVal : true/);
});

test('this is the same shape ms-states.js already settled on', () => {
    // Two dialogs on one platform should not disagree about how they behave
    // when they do not fit. If that file's approach ever changes, ui-dialogs.js
    // should be revisited with it rather than quietly diverging.
    const MS = read('ar-app/js/ms-states.js');
    for (const prop of ['align-items:flex-start', 'overflow-y:auto']) {
        assert.ok(MS.includes(prop), `ms-states no longer uses ${prop}`);
        assert.ok(rule('.mv-dialog-overlay').includes(prop));
    }
});

test('the reasoning is written down where the next person will look', () => {
    assert.match(SRC, /A tall dialog put its own buttons out of reach/);
    assert.match(SRC, /An alert could not be dismissed at all/);
});
