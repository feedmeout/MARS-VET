/**
 * The scene page's bottom bar never breaks a button's word.
 *
 * After the Recorder's decision, Decide holds a long cue (where the next
 * decision opens) and takes most of a phone's width. The other buttons could
 * shrink without limit and their words could break anywhere, so More read
 * «Περισσότερ / α». Each button is now at least as wide as its longest word,
 * and the cue wraps between words.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const page = fileURLToPath(new URL('../../ar-app/scene-viewer.html', import.meta.url));
const css = readSource(page).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');

/** The declarations of every rule with exactly this selector. */
const rules = (selector) => css.split('}').map((r) => r.split('{'))
    .filter((r) => r.length >= 2 && r.at(-2).trim() === selector).map((r) => r.at(-1));

test('a button of the bar is at least as wide as its longest word', () => {
    const all = rules('.control-btn').join(';');
    assert.match(all, /min-width: min-content;/);
    assert.doesNotMatch(all, /min-width: 0/);
});

test('no word in the bar may break at any letter', () => {
    const words = rules('.control-btn > span:last-child, #lbl-decide');
    assert.equal(words.length, 1);
    assert.doesNotMatch(words[0], /overflow-wrap: anywhere|word-break/);
    const cue = rules('#decide-cue').join(';');
    assert.match(cue, /white-space: normal; overflow-wrap: break-word;/);
    assert.doesNotMatch(cue, /anywhere|break-all/);
});

test('words that do not fit in one row take a second row, not the screen\'s edge', () => {
    assert.match(rules('.bottom-controls')[0], /flex-wrap: wrap;/);
});
