/**
 * The research archive's CSV writer gives exactly the output recorded in
 * goldens/research-archive-csv.json, and that output must never change.
 *
 * js/research-archive.js rebuilds a study table imported from the owner's
 * research folder (csvField, buildCsv) and checks the rebuilt file against
 * the SHA-256 of the original (verifyTable). Unlike every other CSV writer in
 * the app it has no formula guard, on purpose: an added apostrophe would make
 * the rebuilt file differ from the original and the check fail. Any change to
 * its output, even one that matches the other writers, breaks the proof that
 * the archive holds the study file byte for byte. So this writer keeps a
 * golden file of its own, apart from csv-writers.json: a change that merges
 * the app's CSV helpers (planned for ar-app/js/shared/) must leave this file
 * as it is.
 *
 * DO NOT regenerate goldens/research-archive-csv.json. If this test fails,
 * the change to js/research-archive.js is what must be undone.
 *
 * Fails against the unmodified tree: every case (2 of 2), as the golden file
 * did not exist.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';
import { INPUTS, outputs, matchGolden } from './goldens/inputs.mjs';

const quiet = { log() {}, info() {}, warn() {}, error() {} };
const RA = loadUmd('ar-app/js/research-archive.js', { console: quiet }).MARSVET_ResearchArchive;

test('the archive writer has no formula guard and quotes only where it must', () => {
    assert.equal(RA.csvField('=1'), '=1');
    assert.equal(RA.csvField('-3'), '-3');
    assert.equal(RA.csvField('a,b'), '"a,b"');
    assert.equal(RA.csvField(null), '');
});

test('csvField and buildCsv give exactly their golden output (never to be regenerated)', () => {
    // A table with one row per input, in id order regardless of the input
    // order, and a header that itself needs quoting.
    const columns = ['id', 'value', 'note, quoted'];
    const docs = INPUTS.map(([label, value], i) => ({
        id: 'r' + String(INPUTS.length - i).padStart(3, '0'),
        data: { id: 'r' + String(INPUTS.length - i).padStart(3, '0'), value, 'note, quoted': label },
    }));
    matchGolden(new URL('./goldens/research-archive-csv.json', import.meta.url), {
        'js/research-archive.js csvField': outputs((v) => RA.csvField(v)),
        'js/research-archive.js buildCsv': RA.buildCsv(columns, docs),
    }, { frozen: true });   // compared even under UPDATE_GOLDENS=1
});
