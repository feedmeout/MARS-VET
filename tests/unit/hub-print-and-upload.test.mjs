/**
 * Two hub surfaces that must not do the wrong thing quietly.
 *
 *  1. Printing. The @media print block hides "everything except QR/cards output".
 *     Its force-show rules are scoped to `.active`: an unscoped
 *     `.tab-content { display: block !important; }` would override the base
 *     `display: none` for EVERY tab, and `.materials-section` the same for all three
 *     panes at once, so a teacher who pressed the browser's own Print while looking
 *     at a QR sheet would get the whole hub (the Overview cards, My Classes with its
 *     team cards and rosters, the Data grids, the Admin tables): on a shared
 *     staff-room printer, other people's student data on paper. The page marks the
 *     visible tab and pane with `.active`. No `#scenario-select` selector remains:
 *     no such id exists in the page.
 *  2. The Scene Builder's image upload. The control is visible and enabled from the
 *     moment the builder opens, but `sbState` is null until a scenario and location
 *     are chosen. `sbHandleImageUpload` must say so (a bilingual message) when it
 *     returns early, and the `input.value = ''` reset that lets the same file be
 *     re-picked must run on that path too; otherwise, after selecting a scenario,
 *     choosing the SAME file again would fire no change event at all and the second
 *     attempt would also do nothing, in silence.
 * Case 6's second half pins the .active convention both print rules lean on.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

/** The whole `@media print { … }` block. */
function printBlock() {
    const at = HUB.indexOf('@media print {');
    assert.notEqual(at, -1, 'the print stylesheet must still exist');
    const open = HUB.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') { depth--; if (depth === 0) return HUB.slice(at, i + 1); }
    }
    throw new Error('unbalanced braces in @media print');
}

/** The head of sbHandleImageUpload, down to the processing call. */
function uploadGuard() {
    const at = HUB.indexOf('async function sbHandleImageUpload(input) {');
    assert.notEqual(at, -1, 'the Scene Builder upload handler must still exist');
    return HUB.slice(at, HUB.indexOf("sbStatus(sbT('hub.sb.processing'", at));
}

test('case 1: printing shows only the tab on screen', () => {
    const p = printBlock();
    assert.match(p, /\.tab-content\.active \{\s*display: block !important;/,
        'an unscoped .tab-content override prints every tab in the hub');
    assert.ok(!/^\s*\.tab-content \{/m.test(p),
        'the unscoped rule must be gone, not merely supplemented');
});

test('case 2: printing shows only the materials pane on screen', () => {
    const p = printBlock();
    assert.match(p, /\.materials-section\.active \{\s*display: block !important;/);
    assert.ok(!/^\s*\.materials-section \{/m.test(p),
        'all three panes would otherwise print at once');
});

test('case 3: the print rules no longer hide an id that does not exist', () => {
    // Strip CSS comments first: the claim is that no RULE targets it, and the
    // note explaining its removal naturally mentions it by name.
    const rules = printBlock().replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!rules.includes('#scenario-select'),
        'a selector for a removed element is dead weight in a rule about what prints');
    assert.equal(HUB.includes('id="scenario-select"'), false,
        'and the element is still absent, so the selector is still stale');
});

test('case 4: uploading before picking a target says so', () => {
    const g = uploadGuard();
    assert.match(g, /if \(!sbState\) \{/, 'the null-target case must be handled, not merged into the file check');
    assert.match(g, /sbStatus\(sbT\('hub\.sb\.err\.pickTarget'/,
        'silence is what made this a dead control');
});

test('case 5: and clears the input, so the same file can be re-picked', () => {
    const g = uploadGuard();
    const status = g.indexOf("sbStatus(sbT('hub.sb.err.pickTarget'");
    const reset = g.indexOf("input.value = ''", status);
    const ret = g.indexOf('return;', status);
    assert.ok(reset !== -1 && ret !== -1 && reset < ret,
        'without the reset, re-choosing the same file fires no change event at all');
});

test('case 6: the message is bilingual and the .active convention still holds', () => {
    assert.match(I18N, /'hub\.sb\.err\.pickTarget':[\s\S]{0,400}?el:/,
        'a teacher-facing string still gets both halves in the table');
    // Both print fixes lean on the page marking what is visible with .active.
    assert.match(HUB, /\.tab-content\.active \{/);
    assert.match(HUB, /\.materials-section\.active \{ display: block; \}/);
});
