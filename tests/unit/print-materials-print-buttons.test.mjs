/**
 * Print Materials: the three print buttons show only once a scenario is
 * chosen, and the address box and the scenario list are labelled
 * (review/REPORT.md, decision 30).
 *
 * What was wrong: "Printed station kits (no app)" opened on an unlabelled
 * scenario list and four buttons side by side, "Generate Printable Cards",
 * "Print whole kit", "Print once (reusable)" and "Print weekly pages"; three
 * of them could only answer "Please generate the cards first before printing."
 * The QR tab's address box had no label at all, only a "Base URL" placeholder
 * that disappears once the box holds the address, so a teacher saw a raw web
 * address with nothing saying what it was. axe flagged the scenario list as a
 * select with no name (critical).
 *
 * How it was seen: the user test of 2 Dec 2026 (p2 "which do I press?", "the
 * URL box means nothing to me"; p6-47 select-name on the print kit).
 *
 * The fix: the three print buttons sit in #cards-print-actions, hidden until
 * the scenario list has a value (pmSyncPrintButtons, run on its change and
 * after the list is rebuilt); "Generate Printable Cards" stays in sight. The
 * address box is labelled "Address the QR code opens" and the list
 * "Scenario", both with Greek in hub-i18n.js.
 *
 * Fails against the unmodified tree: 3 of 3.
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
const HUB = read('ar-app/hub.html');

/** A function of hub.html, brace-matched from its signature, strings and line comments aware. */
function fn(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, `${sig} must still be in hub.html`);
    let depth = 0, i = HUB.indexOf('{', at), inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (!inStr && c === '/' && HUB[i + 1] === '/') { inLine = true; i++; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

/** The cards section's markup, from its opening tag to the output grid. */
function cardsSection() {
    const at = HUB.indexOf('<div id="cards-section"');
    const end = HUB.indexOf('<div id="physical-cards-output"', at);
    assert.ok(at !== -1 && end !== -1);
    return HUB.slice(at, end);
}

test('the three print buttons sit in one box, hidden until a scenario is chosen', () => {
    const section = cardsSection();
    const box = /<span id="cards-print-actions"[^>]*style="display: none;[^"]*">([\s\S]*?)<\/span>\s*<\/div>/.exec(section);
    assert.ok(box, 'the print box, hidden at first');
    for (const call of ["printPhysicalCards()", "printPhysicalCards('once')", "printPhysicalCards('week')"]) {
        assert.ok(box[1].includes(`onclick="${call}"`), `${call} is in the box`);
    }
    assert.doesNotMatch(box[1], /generatePrintKit/, 'Generate stays in sight, outside the box');
    assert.match(section, /<select id="cards-scenario-select" onchange="pmSyncPrintButtons\(\)">/);
    assert.match(fn('function populateCardsScenarioDropdown() {'), /pmSyncPrintButtons\(\);\s*\}$/, 'and after the list is rebuilt');
});

test('choosing a scenario shows them; clearing it hides them again', () => {
    const select = { value: '' };
    const actions = { style: { display: 'none' } };
    const ctx = { window: {}, document: { getElementById: (id) => ({ 'cards-scenario-select': select, 'cards-print-actions': actions }[id] || null) } };
    vm.createContext(ctx);
    vm.runInContext(fn('function pmSyncPrintButtons() {') + ';window.pmSyncPrintButtons = pmSyncPrintButtons;', ctx);
    ctx.window.pmSyncPrintButtons();
    assert.equal(actions.style.display, 'none');
    select.value = '{"id":"tourism-04"}';
    ctx.window.pmSyncPrintButtons();
    assert.equal(actions.style.display, 'inline-flex');
    select.value = '';
    ctx.window.pmSyncPrintButtons();
    assert.equal(actions.style.display, 'none');
});

test('the address box and the scenario list carry labels, in English and Greek', () => {
    // Beside the field, not around it: a label around a select takes the
    // select's text into its name ("Scenario -- Select Scenario --").
    assert.match(HUB, /<label for="base-url" data-i18n="hub\.pm\.baseUrl\.label"[^>]*>Address the QR code opens<\/label>\s*<input type="text" id="base-url"/);
    assert.match(cardsSection(), /<label for="cards-scenario-select" data-i18n="hub\.pm\.scenario\.label"[^>]*>Scenario<\/label>\s*<select id="cards-scenario-select"/);
    const i18n = read('ar-app/js/hub-i18n.js');
    assert.match(i18n, /'hub\.pm\.baseUrl\.label':\s*\{ en: 'Address the QR code opens',\s*el: '[^']+' \}/);
    assert.match(i18n, /'hub\.pm\.scenario\.label':\s*\{ en: 'Scenario',\s*el: '[^']+' \}/);
});
