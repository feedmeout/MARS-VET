/**
 * Every CSV writer of the app's exports, run for real over the shared inputs,
 * gives exactly the output recorded in goldens/csv-writers.json.
 *
 * The research exports and the erasure record write a cell in three places,
 * with the formula guard (a leading = + - @, tab or CR gets an apostrophe) and
 * the RFC 4180 quoting:
 *
 *   - analytics/data-export.js       DataExport.escapeCSV and csvNumber
 *   - analytics/research-analytics-export.js
 *                                    ResearchAnalyticsExport.formatExport
 *   - js/erasure-requests.js         csvField, the erasure record
 *
 * The three files made for teachers (the grade file, the leaderboard, the team
 * list) were here as CSV and are Excel workbooks since 31 Dec 2026. Their one
 * cell writer is here in their place, with the same inputs:
 *
 *   - js/shared/mv-xlsx.js           MV.xlsx.build, a cell of the sheet's XML
 *
 * They differ: a number stays a number in some and becomes guarded text in
 * others (-3 is written '-3), NaN is blank or "NaN", a boolean is TRUE, yes
 * or true, a lone CR is quoted by some and not by others. A change that merges
 * them into one shared helper (planned for ar-app/js/shared/) must show what
 * it changes, writer by writer: this test runs each as it stands and compares
 * its outputs over goldens/inputs.mjs with the committed golden file byte for
 * byte. The research archive's writer, which must never change, has its own
 * golden file and test (research-archive-csv-golden.test.mjs).
 *
 * The golden file was generated from main as it stood when this test was
 * added, and records today's behaviour, quirks included; it is not a
 * specification. When a merge changes an output on purpose, regenerate it with
 * UPDATE_GOLDENS=1 and list the changed entries in the pull request.
 *
 * Fails against the unmodified tree: every case (2 of 2), as the golden file
 * did not exist.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';
import { loadXlsxMV, unzip } from './xlsx.mjs';
import { INPUTS, outputs, matchGolden } from './goldens/inputs.mjs';

const quiet = { log() {}, info() {}, warn() {}, error() {} };
const storage = () => ({ getItem: () => null, setItem() {}, removeItem() {} });

const MV_CORE = 'ar-app/js/shared/mv-core.js';
const DE = loadUmd([MV_CORE, 'ar-app/analytics/data-export.js'], { console: quiet, localStorage: storage() }).DataExport;
const RAE = loadUmd([MV_CORE, 'ar-app/analytics/erasure-filter.js', 'ar-app/analytics/research-analytics-export.js'],
    { console: quiet, localStorage: storage() }).ResearchAnalyticsExport;
const ER = loadUmd([MV_CORE, 'ar-app/js/erasure-requests.js'], { console: quiet }).MARSVET_ErasureRequests;
const { build } = loadXlsxMV().xlsx;

/** Each writer by a stable name, as a function of one value. */
const WRITERS = {
    'analytics/data-export.js escapeCSV': (v) => DE.escapeCSV(v),
    'analytics/data-export.js csvNumber': (v) => DE.csvNumber(v),
    // The whole file for a one-column, one-row table: header, LF, the cell.
    'analytics/research-analytics-export.js formatExport': (v) => RAE.formatExport('golden', [{ value: v }], 'csv'),
    'js/erasure-requests.js csvField': (v) => ER.csvField(v),
    'js/shared/mv-xlsx.js MV.xlsx.build': (v) => unzip(build('golden', [['value'], [v]]))['xl/worksheets/sheet1.xml']
        .match(/<row r="2">([\s\S]*)<\/row>/)[1],
};

test('every writer is found and no cell of theirs can run as a formula', () => {
    for (const [id, write] of Object.entries(WRITERS)) {
        assert.equal(typeof write, 'function', id);
        if (id.endsWith('csvNumber')) continue;   // numbers only: text is blank
        assert.match(write('=1'), id.endsWith('xlsx.build') ? /^<c r="A2" s="1" t="inlineStr"><is><t xml:space="preserve">=1<\/t>/ : /'=1$/, id);
    }
});

test('every writer gives exactly its golden output for every input', () => {
    const data = {};
    for (const [id, write] of Object.entries(WRITERS)) data[id] = outputs(write);
    matchGolden(new URL('./goldens/csv-writers.json', import.meta.url), data);
});
