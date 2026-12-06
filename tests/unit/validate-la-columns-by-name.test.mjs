/**
 * validateExportData's paper-row check looked at the wrong columns.
 *
 * Check 1 of the batch export's self-validation asserts that the AR-only
 * learning-analytics metrics are empty on every PAPER station row. It did so
 * with a hard-coded index list, `[15..20] // word_count through hints_used`,
 * against a header in which word_count is column 14 and — since the fix inserted
 * consensus_source between consensus_reached and hints_used — column 19 is
 * consensus_source, whose value on a paper row is the string 'none'.
 *
 * So the check was wrong in both directions. Observed in node:vm with one
 * PAPER_SYMMETRIC station built by the real buildStationRecord:
 *
 *     cols[14..20] = ['', '', '', '', '', 'none', '']
 *     validateExportData → failed: ['LA metrics should be empty for Paper conditions']
 *
 * while a paper row carrying a populated word_count (column 14, never
 * inspected) would have passed. The indices are now looked up from the header
 * row by column name, and consensus_source — a label, not a metric — is not
 * among them.
 *
 * NOT changed: the line splitter is still a plain `split(',')`. Every column
 * the checks read sits BEFORE written_output_text, the only quoted field, so
 * a comma inside it cannot shift them; the parser was left alone.
 *
 * Fails against the unmodified tree: 3 of 4
 * (the premise pin on the header order holds either way).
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
const RAE = read('ar-app/analytics/research-analytics-export.js');

function loadExporter() {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    return ctx.window.ResearchAnalyticsExport;
}

/** A real PAPER station row, from the real record builder. */
async function paperStationsCsv() {
    const ex = loadExporter();
    const session = {
        sessionId: 'sess1', participantId: 'S001', condition: 'PAPER_SYMMETRIC',
        scenarioId: 'week2', startTime: '2026-01-01T10:00:00Z', endTime: '2026-01-01T10:30:00Z',
    };
    const events = [
        { eventType: 'location_visit', sessionId: 'sess1', timestamp: '2026-01-01T10:00:00Z', locationIndex: 1 },
        { eventType: 'writing_submission', sessionId: 'sess1', timestamp: '2026-01-01T10:05:00Z',
          locationIndex: 1, data: { wordCount: 5, responseText: 'hello, world' } },
    ];
    ex.getSessions = async () => [session];
    ex.getEvents = async () => events;
    return { ex, csv: await ex.exportStationsCSV(null) };
}

test('premise — the header the check reads has consensus_source between the metrics', async () => {
    const { csv } = await paperStationsCsv();
    const header = csv.split('\n')[0].split(',');
    assert.equal(header.indexOf('word_count'), 14);
    assert.equal(header.indexOf('consensus_source'), 19);
    assert.equal(header.indexOf('hints_used'), 20);
    assert.ok(header.indexOf('written_output_text') > 20,
        'the only quoted column sits after everything the checks read');
});

test('a real paper station passes the paper check', async () => {
    const { ex, csv } = await paperStationsCsv();
    const row = csv.split('\n')[1].split(',');
    assert.equal(row[19], 'none', 'the fixture reproduces the value that tripped the old check');
    const results = await ex.validateExportData({ 'stations_export_2026.csv': csv });
    assert.ok(results.passed.includes('LA metrics are empty for Paper conditions'),
        `a correct paper row was flagged: ${JSON.stringify(results)}`);
    assert.ok(!results.failed.includes('LA metrics should be empty for Paper conditions'));
});

test('a paper row with a populated word_count is caught', async () => {
    const { ex, csv } = await paperStationsCsv();
    const lines = csv.split('\n');
    const header = lines[0].split(',');
    const row = lines[1].split(',');
    row[header.indexOf('word_count')] = '12';       // the column the check was for
    row[header.indexOf('consensus_source')] = '';   // and nothing else to trip on
    const doctored = [lines[0], row.join(',')].join('\n');
    const results = await ex.validateExportData({ 'stations_export_2026.csv': doctored });
    assert.ok(results.failed.includes('LA metrics should be empty for Paper conditions'),
        `a populated word_count on a paper row went unnoticed: ${JSON.stringify(results)}`);
});

test('the indices come from the header, not a literal list', () => {
    const at = RAE.indexOf('async validateExportData(exports) {');
    assert.notEqual(at, -1);
    const body = RAE.slice(at, RAE.indexOf('\n    }\n', at));
    assert.ok(!/laMetricIndices = \[\s*\d/.test(body), 'no hard-coded index list');
    assert.match(body, /headers\.indexOf\(h\)/, 'columns are looked up by name');
    assert.ok(!/'consensus_source'/.test(body.slice(body.indexOf('laMetricIndices'), body.indexOf('allPaperLAEmpty'))),
        'consensus_source is a label, not a metric, and is not checked for emptiness');
});
