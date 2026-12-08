/**
 * Two AR surfaces a keyboard student could not reach at all.
 *
 * 1. Character cards. Every card in the Characters panel is a
 * `document.createElement('div')` with cursor:pointer, a "Tap to talk"
 * caption, and only `card.onclick` — no role, no tabindex, no key handler. One
 * function below in the same file, the fix gave the vocabulary chips exactly the
 * treatment the cards lacked, and its comment states the rule: "a plain div
 * with onclick is invisible to the keyboard". The character cards were left out,
 * so talking to anyone in the scene was mouse-only.
 *
 * 2. Bare-scene hotspot dots. The `.scene-hotspot` markers are bare divs,
 * wired click-only by BOTH binders — `ARHotspots.bindDOMClickHandlers` and the
 * findings band's `wireBareHotspots` — with no role, tabindex, aria-label or
 * key handler anywhere. Where an AR overlay spec exists the visible targets are
 * real `<button>` elements with aria-labels, but the page's own comment says
 * that in a bare scene "the .scene-hotspot dots are the visible markers", and
 * every teacher-authored custom scene ships without an overlay. Its REQUIRED
 * observations therefore ran entirely on the bare divs: a keyboard student could
 * not complete such a scene at all. Nothing in tests/unit mentioned
 * `scene-hotspot`.
 *
 * Both fixes follow the page's own idiom rather than inventing one. The
 * hotspot handler dispatches a click so the two existing binders remain the
 * single place that knows what a tap means; only role-visible dots become
 * reachable, since the rest are display:none and must stay out of the tab
 * order; and no English label is invented for a Greek surface — the aria-label
 * is the authored label when there is one.
 *
 * ar-panel-relocalise.test.mjs pins only that the card handler hides the panel
 * first, which the fix keeps.
 *
 * Fails against the unmodified tree: 5 of 6
 * (case 6 pins the precedent being followed, and passes either way)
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

/** The region that builds one character card, up to list.appendChild(card). */
function characterCardRegion() {
    const start = SRC.indexOf("var card = document.createElement('div');");
    assert.notEqual(start, -1, 'the Characters panel must still build cards');
    const end = SRC.indexOf('list.appendChild(card);', start);
    assert.notEqual(end, -1, 'the card must still be appended');
    return SRC.slice(start, end);
}

/** The region that builds one .scene-hotspot marker, up to its append. */
function hotspotRegion() {
    const start = SRC.indexOf("div.className = 'scene-hotspot';");
    assert.notEqual(start, -1, 'bare scenes must still render hotspot markers');
    const end = SRC.indexOf('wrapperEl.appendChild(div);', start);
    assert.notEqual(end, -1, 'the marker must still be appended');
    return SRC.slice(start, end);
}

test('case 1: a character card is announced and focusable as a button', () => {
    const r = characterCardRegion();
    assert.match(r, /card\.setAttribute\('role', 'button'\)/);
    assert.match(r, /card\.setAttribute\('tabindex', '0'\)/);
    assert.match(r, /card\.setAttribute\('aria-label'/,
        'an avatar plus two text lines needs a name a screen reader can read out');
});

test('case 2: Enter and Space open a character, via the same handler as a tap', () => {
    const r = characterCardRegion();
    assert.match(r, /card\.onkeydown = function/);
    assert.match(r, /ev\.key !== 'Enter' && ev\.key !== ' '/);
    // One handler, two entry points — not a duplicated body that can drift.
    assert.match(r, /card\.onclick = openCharacter;/);
    assert.match(r, /openCharacter\(\);/);
});

test('case 3: the card handler still hides the panel first (the R-pin it must keep)', () => {
    const r = characterCardRegion();
    const open = r.indexOf('var openCharacter = function');
    const hide = r.indexOf("panel.style.display = 'none';");
    assert.ok(open !== -1 && hide > open,
        'ar-panel-relocalise pins that opening a character closes the panel first');
});

test('case 4: a visible hotspot dot is a focusable button', () => {
    const r = hotspotRegion();
    assert.match(r, /div\.setAttribute\('role', 'button'\)/);
    assert.match(r, /div\.setAttribute\('tabindex', '0'\)/);
    assert.match(r, /if \(label\) div\.setAttribute\('aria-label', label\)/,
        'use the authored label; do not invent English on a Greek surface');
});

test('case 5: only role-visible dots are reachable, and keys reuse the click binders', () => {
    const r = hotspotRegion();
    const guard = r.indexOf('if (visibleToRole) {');
    const role = r.indexOf("div.setAttribute('role', 'button')");
    assert.ok(guard !== -1 && guard < role,
        'hidden dots are display:none and must stay out of the tab order');
    assert.match(r, /addEventListener\('keydown'/);
    assert.match(r, /this\.click\(\);/,
        'dispatch a click so ARHotspots and wireBareHotspots stay the only tap authority');
});

// The precedent, the AR view's vocabulary chips, went with its Vocabulary
// panel on 8 Dec 2026 (owner's request: the station page's Words list and the
// writing page's word bank carry the same words). The rule is now stated at
// the character cards, which follow it.
test('case 6: the rule these follow is still stated in the page, and the cards follow it', () => {
    assert.match(SRC, /[Aa] plain div with onclick is invisible to the\s*\/\/\s*keyboard/,
        'the rule this fix applies must still be stated in the page');
    assert.match(SRC, /card\.setAttribute\('role', 'button'\)/,
        'and the character cards must still demonstrate it');
    assert.doesNotMatch(SRC, /chip\.setAttribute\('role', 'button'\)/, 'the vocabulary chips went with their panel');
});
