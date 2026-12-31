/**
 * Print Materials: choosing a scenario is all it takes to see its printed set,
 * the two print buttons come with the pages, and the address box and the
 * scenario list are labelled (the demo review, decision 30).
 *
 * "Printed station kits (no app)" opens on a labelled scenario list. A chosen
 * scenario shows its pages at once: there was a "Generate" button between the
 * list and the pages, and three print buttons that could only answer "Please
 * generate the cards first before printing." The buttons ("Print the team
 * sheets", "Print the teacher sheet") sit in #cards-print-actions and show with
 * the pages, and so does the note under them, which says how many sheets a team
 * gets and how to print them (pmSyncPrintButtons). The QR tab's address box is
 * labelled "Address the QR code opens" (a "Base URL" placeholder disappears once
 * the box holds the address) and the list "Scenario" (axe flags a select with no
 * name as critical), both with Greek in hub-i18n.js.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();

/** The cards section's markup, from its opening tag to the output grid. */
function cardsSection() {
    const at = HUB.indexOf('<div id="cards-section"');
    const end = HUB.indexOf('<div id="physical-cards-output"', at);
    assert.ok(at !== -1 && end !== -1);
    return HUB.slice(at, end);
}

test('the two print buttons sit in one box, hidden until there are pages to print', () => {
    const section = cardsSection();
    const box = /<span id="cards-print-actions"[^>]*style="display: none;[^"]*">([\s\S]*?)<\/span>\s*<\/div>/.exec(section);
    assert.ok(box, 'the print box, hidden at first');
    const calls = [...box[1].matchAll(/<button[^>]*data-on-click="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(calls, ["printPhysicalCards('team')", "printPhysicalCards('teacher')"]);
    assert.doesNotMatch(section, /generatePrintKit|hub\.pm\.btn\.generateCards/, 'and no Generate button before them');
    assert.match(section, /<p id="cards-print-note" role="status" hidden/, 'the note, read out when it appears');
    assert.match(section, /<select id="cards-scenario-select" data-on-change="pmPrintChanged\(\)">/);
});

test('the print language stands above both tabs, and every menu keeps what is on screen current', () => {
    // It stood among the kit's menus: the QR card of a Greek class came out in
    // English, and nothing beside it said why.
    const menu = HUB.indexOf('<select id="print-lang-select" data-on-change="pmPrintChanged()">');
    assert.ok(menu > HUB.indexOf('<div class="materials-sub-tabs">') && menu < HUB.indexOf('<div id="qr-section"'));
    assert.match(cardsSection(), /<select id="print-mech-select" data-on-change="pmPrintChanged\(\)">/);

    // The old card or set stayed under the new choice, and Print printed it.
    const kit = { dataset: { run: '7' }, pages: '', replaceChildren() { this.pages = ''; } }, select = { value: '' }, calls = [];
    let card = null;
    const ctx = {
        window: {}, document: { querySelector: () => card, getElementById: (id) => ({ 'physical-cards-output': kit, 'cards-scenario-select': select }[id]) },
        pmSyncPrintButtons: () => calls.push('buttons'), generateQRs: () => calls.push('card'), generatePrintKit: () => calls.push('set'), cmMaking: (on) => calls.push(on ? 'making' : 'nothing is being made'),
    };
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'pmPrintChanged'), ctx);
    const change = () => { calls.length = 0; ctx.pmPrintChanged(); return calls.join(); };
    assert.equal(change(), 'nothing is being made,buttons', 'no scenario, nothing to make');
    select.value = 'x';
    assert.equal(change(), 'set', 'a scenario shows its pages at once');
    card = {};
    assert.equal(change(), 'card,set', 'and a QR card on the other tab follows the language');
    card = null; kit.pages = 'the old set'; kit.dataset.run = '7'; select.value = '';
    assert.equal(change(), 'nothing is being made,buttons');
    assert.equal(kit.pages, '', 'no scenario, no set');
    assert.equal(kit.dataset.run, '', 'and one that is still being made is not shown after all');
});

test('while a set is being made nothing can be printed, and on a slow line the note says why', async () => {
    // The set before it stayed on the screen, and Print printed it: on a slow
    // line for seconds after the teacher had chosen another scenario.
    let shown = true;
    const output = { dataset: {}, style: {}, pages: 'the set before', offsetHeight: 1234, replaceChildren() { this.pages = ''; }, getClientRects: () => (shown ? [{}] : []) };
    const buttons = [{ disabled: false }, { disabled: false }], note = { hidden: true, textContent: '' }, list = { value: 'x' }, timers = new Map(), log = [];
    const ctx = {
        window: {}, console: { error: (...a) => log.push(a.join(' ')) }, hubT: (key) => key, mvAlert: (t) => log.push('alert ' + t), pmSyncPrintButtons: () => log.push('buttons'),
        document: { getElementById: (id) => ({ 'physical-cards-output': output, 'cards-print-note': note, 'cards-scenario-select': list, 'print-mech-select': { value: 'ASYMMETRIC' } }[id]), querySelectorAll: (sel) => (sel === '#cards-print-actions button' ? buttons : []) },
        setTimeout: (f, ms) => { const id = timers.size + 1; timers.set(id, { f, ms }); return id; }, clearTimeout: (id) => timers.delete(id),
    };
    let end;
    ctx.generateCaseMats = () => { output.dataset.run = String(Number(output.dataset.run || 0) + 1); ctx.cmMaking(true); return new Promise((ok, fail) => { end = { ok, fail }; }); };
    vm.createContext(ctx);
    vm.runInContext(`let cmMakingNote = 0; ${['generatePrintKit', 'cmMaking', 'cmNoSet'].map((n) => fn(HUB, n)).join('\n')}`, ctx);
    const wait = () => buttons.map((b) => b.disabled).join();

    let made = ctx.generatePrintKit();
    assert.deepEqual([wait(), output.pages, output.style.minHeight, note.hidden], ['true,true', '', '1234px', true],
        'the old pages go at once, for Ctrl+P prints what is there; their room stays, so that the page does not jump');
    const [slow] = timers.values();
    assert.equal(slow.ms, 400);
    slow.f();
    assert.deepEqual([note.textContent, note.hidden], ['hub.pm.print.making', false], 'a slow line: the note says so');
    ctx.cmMaking(false);
    end.ok();
    await made;
    assert.deepEqual([wait(), output.style.minHeight, timers.size, log.length], ['false,false', '', 0, 0], 'the pages are there: ready to print');

    // A set that breaks off: no pages, a word about it, and the list back at
    // its first line, so that the same scenario can be chosen again.
    made = ctx.generatePrintKit();
    end.fail(new Error('a file did not come'));
    await made;
    assert.deepEqual([wait(), output.pages, output.style.minHeight, timers.size, list.value], ['false,false', '', '', 0, '']);
    assert.deepEqual(log, ['Printed set: Error: a file did not come', 'buttons', 'alert hub.pm.print.loadFailed']);
    // With the teacher elsewhere in the hub it goes quietly.
    log.length = 0; shown = false;
    made = ctx.generatePrintKit();
    end.fail(new Error('a file did not come'));
    await made;
    assert.deepEqual(log, ['Printed set: Error: a file did not come', 'buttons']);
    shown = true;
    // One that breaks off after the teacher chose again: the new one goes on.
    log.length = 0; list.value = 'y';
    made = ctx.generatePrintKit();
    const first = end;
    const second = ctx.generatePrintKit();
    first.fail(new Error('too late to matter'));
    await made;
    assert.deepEqual([wait(), list.value, log.length], ['true,true', 'y', 1], 'only the last choice counts');
    ctx.cmMaking(false); end.ok(); await second;
    assert.equal(wait(), 'false,false');
    // The generator itself says when it begins and when its pages stand.
    const gen = fn(HUB, 'generateCaseMats');
    assert.match(gen, /output\.dataset\.run = String\([^;]*;\s*cmMaking\(true\);/);
    assert.match(gen, /cmMaking\(false\);\s*pmSyncPrintButtons\(small\);\s*\}$/);
});

test('the buttons and the note come and go with the pages, and the note counts the sheets', () => {
    const actions = { style: { display: 'none' } };
    const note = { hidden: true, textContent: '', innerHTML: '', dataset: {} };
    const output = { dataset: {} };
    let stations = 0;
    const captions = [];
    const paper = (kind, n) => ({ dataset: { paper: kind, n }, querySelector: () => ({ set textContent(t) { captions.push(t); } }) });
    const ctx = {
        window: {}, hubT: (key, fallback) => fallback, mcV2Escape: (s) => String(s).replace(/</g, '&lt;'),
        document: {
            getElementById: (id) => ({ 'cards-print-actions': actions, 'cards-print-note': note, 'physical-cards-output': output }[id] || null),
            querySelectorAll: (sel) => (/cm-paper$/.test(sel) ? (stations ? [paper('case', 1), paper('cards', 1), paper('shared', 2), paper('teacher', 0), paper('observer', 0)] : []) : { length: stations }),
        },
    };
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'pmSyncPrintButtons'), ctx);
    ctx.pmSyncPrintButtons();
    assert.deepEqual([actions.style.display, note.hidden, note.textContent], ['none', true, '']);
    stations = 2;
    ctx.pmSyncPrintButtons([]);
    assert.deepEqual([actions.style.display, note.hidden], ['inline-flex', false]);
    assert.match(note.innerHTML, /Each team gets 4 sheets of A4, printed on both sides: 2 for each station\./);
    assert.match(note.innerHTML, /Press “Print the team sheets”\. In the print window, set Copies to the number of teams and choose to print on both sides, flipped on the long edge\. The teacher sheet has a button of its own: print it once\./);
    assert.doesNotMatch(note.innerHTML, /Small/);
    assert.deepEqual(captions, ['Station 1, sheet 1: the case, with the team report on the back', 'Station 1, sheet 2: the four role cards, front and back',
        'Station 2, sheet 2: the team’s evidence, front and back', 'For the teacher: how to use the set, and the answers', 'Observer sheet, for a class that takes part in the study']);
    ctx.pmSyncPrintButtons([1, 2]);
    assert.match(note.innerHTML, /Small letters \(station 1, 2\): the text is long/);
    ctx.pmSyncPrintButtons();                         // the hub's language changed: the same set, the same note
    assert.match(note.innerHTML, /Small letters \(station 1, 2\)/);
    ctx.pmSyncPrintButtons([0, 2]);
    ctx.pmSyncPrintButtons();
    assert.match(note.innerHTML, /Small letters \(station 2, teacher sheet\)/);
    ctx.pmSyncPrintButtons([]);
    assert.doesNotMatch(note.innerHTML, /Small|missing/, 'another set: its own note');
    // A picture by web address that did not come is named before anybody prints.
    output.dataset.missing = JSON.stringify([{ station: 1, name: 'The <plate>' }, { station: 2, name: 'https://pictures.test/a.png' }]);
    ctx.pmSyncPrintButtons([]);
    assert.match(note.innerHTML, /^<b>Pictures missing from the sheets: “The &lt;plate>” \(station 1\), “https:\/\/pictures\.test\/a\.png” \(station 2\)\.<\/b> They did not load from their web address\. Save each picture and upload it in the Scene Builder, which holds one picture for each station\./);
    assert.match(note.innerHTML, /Each team gets 4 sheets/, 'and the set can be printed');
    output.dataset.missing = '[]';
    ctx.pmSyncPrintButtons([]);
    assert.doesNotMatch(note.innerHTML, /missing/);
    stations = 0;
    ctx.pmSyncPrintButtons();
    assert.deepEqual([actions.style.display, note.hidden, note.textContent], ['none', true, '']);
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
