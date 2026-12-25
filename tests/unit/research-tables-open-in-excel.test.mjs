/**
 * The CSV tables of the Research Export panel open with their Greek intact.
 *
 * MARSVET_stations carries the reports as the students wrote them
 * (written_output_text), in Greek among others. Excel reads a CSV without a
 * byte-order mark in the machine's own code page, so that column came out as
 * mojibake, while the page's other files, which DataExport.downloadFile
 * writes, opened well. Both writers now put the mark on a CSV and on nothing
 * else.
 *
 * Without the fix (`body` in ResearchAnalyticsExport.downloadFile) case 1 fails.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(resolve(here, '..', '..', rel), 'utf8');

/** The real exporter; `saved` collects what the browser would write to disk. */
function exporter() {
    const saved = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null }, setTimeout: () => 0, clearTimeout() {}, module: undefined,
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }),
            body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        Blob: function (parts) { saved.push(parts.join('')); },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/erasure-filter.js',
        'ar-app/analytics/research-analytics-export.js']) vm.runInContext(read(f), ctx);
    return { ex: ctx.window.ResearchAnalyticsExport, saved };
}

const CSV = 'student_id,written_output_text\nS001,"Η θερμοκρασία είναι 6 °C"';

test('case 1: a CSV table starts with one byte-order mark and is otherwise unchanged', () => {
    const { ex, saved } = exporter();
    ex.downloadFile(CSV, 'MARSVET_stations_2026-12-25.csv');
    ex.downloadFile('\uFEFF' + CSV, 'MARSVET_stations_2026-12-25.csv');
    assert.deepEqual(saved, ['\uFEFF' + CSV, '\uFEFF' + CSV]);
});

test('case 2: a JSON file has none, which a JSON reader would refuse', () => {
    const { ex, saved } = exporter();
    ex.downloadFile('[{"a":1}]', 'MARSVET_stations_2026-12-25.json');
    assert.deepEqual(JSON.parse(saved[0]), [{ a: 1 }]);
});
