/**
 * Two hub surfaces that did the wrong thing quietly.
 *
 * 1. Printing. The @media print block says it hides "everything except
 * QR/cards output", but its force-show rules were unscoped:
 * `.tab-content { display: block !important; }` overrode the base
 * `display: none` for EVERY tab, and `.materials-section` did the same for all
 * three panes at once. The hide-list only removed chrome — nav, header,
 * buttons, labels, section headings. So a teacher who pressed the browser's
 * own Print while looking at a QR sheet got the whole hub: the Overview cards,
 * My Classes with its team cards and rosters, the Data grids, the Admin
 * tables. On a shared staff-room printer that is other people's student data
 * on paper.
 *
 * The page already marks the visible tab and pane with `.active`, so scoping
 * to `.active` is all the fix needed. The stale `#scenario-select` selector went with
 * it: no such id exists in the page any more.
 *
 * 2. The Scene Builder's image upload. The control is visible and enabled from
 * the moment the builder opens, but `sbState` is null until a scenario and
 * location are chosen, and `sbHandleImageUpload` opened with
 * `if (!file || !sbState) return;` — no message, nothing. Worse, the
 * `input.value = ''` reset that lets the same file be re-picked lives in the
 * `finally` of the try BELOW that guard, so it never ran on the early-return path: after
 * selecting a scenario, choosing the SAME file again fired no change event at
 * all. The teacher's second attempt did nothing either, still in silence.
 *
 * Fails against the unmodified tree: 6 of 6
 * (case 6 fails too, because the bilingual message it checks for does not
 *  exist before the fix; its second half — the .active convention both print
 *  fixes lean on — holds either way.)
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
