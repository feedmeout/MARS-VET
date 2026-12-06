/**
 * The class-rename input's value attribute was not quote-escaped, so a
 * class name containing a double quote was silently truncated on Save.
 *
 *     const safeSelected = String(selected)
 *         .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
 *     ...
 *     `<input type="text" id="mc-settings-rename-input" value="${safeSelected}" …`
 *
 * A class named `Phys "A"` rendered `value="Phys "` — the browser closes the
 * attribute at the first quote — and pressing Save or Enter without editing
 * called mcSettingsRenameClass with the truncated name. Nothing validates
 * class names at creation, so the quote is accepted there. The other sinks
 * for the same name (textContent, the single-quoted onclick string in the
 * class list) were already correct; only the attribute site was wrong.
 *
 * The fix adds the `&quot;` step. The file's own mcV2Escape already takes
 * the same step, but it is defined later in the script than the renderer and the
 * three-step chain here is what the surrounding code uses, so the chain is
 * completed rather than swapped.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 3).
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
const HUB = read('ar-app/hub.html');

/** The safeSelected chain inside mcRenderSettingsSubtab, as source. */
function chain() {
    const fn = HUB.indexOf('function mcRenderSettingsSubtab(');
    assert.notEqual(fn, -1);
    const at = HUB.indexOf('const safeSelected = String(selected)', fn);
    assert.notEqual(at, -1, 'the escape chain must still exist in the settings renderer');
    // Each step ends `')`; only the last ends `');` (the entity strings carry
    // their own semicolons, so a bare ';' search would stop inside '&amp;').
    const end = HUB.indexOf("');", at);
    const src = HUB.slice(at, end + 3);
    assert.ok(src.length < 400, 'the chain is a short statement');
    return src;
}

test('1. the chain escapes the double quote', () => {
    assert.match(chain(), /\.replace\(\/"\/g, '&quot;'\)/);
});

test('2. a quoted class name survives the attribute intact', () => {
    const safeSelected = new Function('selected', `${chain()} return safeSelected;`)('Phys "A" <B> & C');
    assert.equal(safeSelected, 'Phys &quot;A&quot; &lt;B&gt; &amp; C');
    // What the browser would read back from value="…": the attribute must
    // not have ended at the first quote.
    const attr = /value="([^"]*)"/.exec(`value="${safeSelected}"`)[1];
    assert.equal(attr, safeSelected, 'no early close');
});

test('3. the escaped name is what the rename input carries', () => {
    const fn = HUB.indexOf('function mcRenderSettingsSubtab(');
    const input = HUB.indexOf('id="mc-settings-rename-input"', fn);
    assert.notEqual(input, -1);
    assert.match(HUB.slice(input, input + 60), /value="\$\{safeSelected\}"/);
});
