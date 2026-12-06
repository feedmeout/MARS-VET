/**
 * Coverage, not a bug fix. Nothing here was broken when the suite was written —
 * every assertion passed on first run against the code as it stood.
 *
 * template-block-editor.js ends its header with "Pure helpers
 * (TemplateBlockEditor.parse / serialize) are exported so they can be
 * unit-tested", and then no test ever referenced the file. Here is that test.
 *
 * Why it is worth having: the text the two helpers produce is the HIGH-
 * scaffolding template. The student app parses it (renderStructuredTemplate)
 * and the answer key grades against it, so a teacher who opens the block
 * editor and toggles back to Text is rewriting an instrument that marks
 * student work. Two properties matter, and neither is obvious from reading:
 *
 *   IDEMPOTENCE — serialize(parse(x)) must be a fixed point. If it were not,
 *   a template would drift a little every time a teacher flipped the toggle,
 *   which is the kind of corruption nobody attributes to the editor.
 *
 *   NO CONTENT LOSS — canonicalising structure is fine; losing a teacher's
 *   words is not. "Pressure: _____" becoming "Pressure: ___" is normalising
 *   a blank to its canonical width. A label going missing would be data loss.
 *
 * The three canonicalisations pinned below are deliberate behaviour, recorded
 * so a future reader can tell them apart from a regression.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'template-block-editor.js'), 'utf8');

/** Load the IIFE against stub globals — it only needs window to export onto. */
function load() {
    const win = {};
    const el = () => ({ style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} });
    const doc = {
        getElementById: () => null,
        createElement: el,
        head: { appendChild() {} },
        documentElement: { appendChild() {} },
    };
    new Function('window', 'document', SRC)(win, doc);
    return win.TemplateBlockEditor;
}

const T = load();
const round = (s) => T.serialize(T.parse(s));
/** Structural characters removed, so only the teacher's words remain. */
const words = (s) => s.replace(/\r/g, '').replace(/[_[\]\sx]/gi, '');

test('the pure helpers the header promises are actually exported', () => {
    assert.ok(T, 'TemplateBlockEditor must be on window');
    assert.equal(typeof T.parse, 'function');
    assert.equal(typeof T.serialize, 'function');
});

const CASES = [
    ['heading', 'OBSERVATIONS'],
    ['field', 'Room temperature: ___'],
    ['unchecked box', '[ ] Checked the filter'],
    ['checked box', '[x] Checked the filter'],
    ['sentence starter', 'We decided to ___ because ___'],
    ['blank line', ''],
    ['greek field', 'Θερμοκρασία: ___'],
    ['prose with a colon', 'Note: remember to log it'],
    ['empty field label', ': ___'],
    ['bare blank', '___'],
    ['uppercase checkbox', '[X] done'],
    ['checkbox containing a blank', '[ ] value: ___'],
    ['heading with a colon', 'STEP 1: PREPARE'],
    ['two blanks on a line', 'A: ___ B: ___'],
    ['field then prose', 'Temp: ___ and note it'],
    ['underscore inside a word', 'file_name: ___'],
    ['colon with no blank', 'Summary:'],
    ['angle brackets', '<b>Bold</b>: ___'],
    ['quotes in a label', '"Label": ___'],
    ['a whole document', 'OBSERVATIONS\n\nRoom temp: ___\n[ ] filter checked\nWe chose ___ because ___'],
];

test('a round trip is a fixed point — toggling twice changes nothing', () => {
    // The property that keeps a template from drifting under repeated edits.
    for (const [name, input] of CASES) {
        const once = round(input);
        assert.equal(round(once), once, `"${name}" is not stable under a second round trip`);
    }
});

test('no round trip loses the teacher’s words', () => {
    for (const [name, input] of CASES) {
        assert.equal(words(round(input)), words(input), `"${name}" lost content`);
    }
});

test('CRLF input is normalised without losing anything', () => {
    // Teachers on Windows paste CRLF; the student parser splits on \n.
    const out = round('A\r\nB: ___\r\n[ ] c');
    assert.ok(!out.includes('\r'), 'carriage returns must not survive into the template');
    assert.equal(words(out), words('A\r\nB: ___\r\n[ ] c'));
});

test('the deliberate canonicalisations are recorded as deliberate', () => {
    // Not bugs — structure normalised to one form. Pinned so a future reader
    // can tell the canonicalisations apart from a regression, and so changing them is a
    // decision rather than an accident.
    assert.equal(round('Pressure: _____'), 'Pressure: ___', 'a blank normalises to three underscores');
    assert.equal(round('Pressure: ___   '), 'Pressure: ___', 'trailing space after a blank is dropped');
    assert.equal(round('[ ]Tight fit'), '[ ] Tight fit', 'a checkbox gains the space the student parser expects');
});

test('the block types the student parser knows are all still produced', () => {
    // serialize() switches on type; a type quietly disappearing would render
    // as plain prose in the student app rather than as an input.
    const kinds = (s) => T.parse(s).map((b) => b.type);
    assert.deepEqual(kinds('HEADING'), ['heading']);
    assert.deepEqual(kinds('Label: ___'), ['field']);
    assert.deepEqual(kinds('[ ] item'), ['checkbox']);
    assert.deepEqual(kinds('[x] item'), ['checkbox']);
    assert.deepEqual(kinds('starts ___ here'), ['sentence']);
    assert.deepEqual(kinds(''), ['spacer']);
});

test('a checkbox remembers whether it was ticked', () => {
    assert.equal(T.parse('[x] a')[0].checked, true);
    assert.equal(T.parse('[X] a')[0].checked, true);
    assert.equal(T.parse('[ ] a')[0].checked, false);
    assert.equal(round('[x] a'), '[x] a', 'a ticked box must not come back unticked');
});
