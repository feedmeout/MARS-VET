/**
 * validateExportData's paper check does not pass vacuously on a missing column.
 *
 * Check 1 looks the six AR-only metric columns up from the header by name. A name it cannot find is a failure that names the column, and the emptiness
 * check runs only when all six are present. Otherwise the very drift the lookup is meant to survive (a metric column renamed or removed from
 * buildStationRecord) would silently shrink the check, and with every name absent `every()` would run over an empty list and report "LA metrics are empty
 * for Paper conditions" as PASSED whatever the paper rows held. Observed in node:vm: a stations CSV whose header carries none of the six names and whose
 * PAPER row is fully populated must not pass the check.
 *
 * Unchanged: the names themselves, which match buildStationRecord (validate-la-columns-by-name pins the header), and the plain `split(',')` parser, for the
 * reason that test gives. A real paper row passes either way.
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
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    return ctx.window.ResearchAnalyticsExport;
}

const PASS = 'LA metrics are empty for Paper conditions';
const FAIL = 'LA metrics should be empty for Paper conditions';
const MISSING = /^LA metric columns missing from stations export: /;

test('a header with none of the metric columns fails the check instead of passing it', async () => {
    const csv = [
        'station_id,session_id,condition,wc,ttfi,tb,ise,cr,hu',
        'STA_s1_S1,s1,PAPER_SYM,12,3,0.5,2,TRUE,4',
    ].join('\n');
    const results = await loadExporter().validateExportData({ 'stations_export_2026.csv': csv });
    assert.ok(!results.passed.includes(PASS), `passed vacuously: ${JSON.stringify(results)}`);
    const missing = results.failed.find((m) => MISSING.test(m));
    assert.ok(missing, `no missing-column failure: ${JSON.stringify(results)}`);
    for (const name of ['word_count', 'time_to_first_input_sec', 'turn_balance',
        'info_sharing_events', 'consensus_reached', 'hints_used']) {
        assert.ok(missing.includes(name), `${name} is not named in: ${missing}`);
    }
});

test('one absent column is named, and the emptiness check does not run on the rest', async () => {
    // word_count is the column the old check never inspected; the
    // other five are present and empty, so the old code passed the row.
    const csv = [
        'station_id,session_id,condition,words,time_to_first_input_sec,turn_balance,info_sharing_events,consensus_reached,hints_used',
        'STA_s1_S1,s1,PAPER_SYM,12,,,,,',
    ].join('\n');
    const results = await loadExporter().validateExportData({ 'stations_export_2026.csv': csv });
    assert.ok(!results.passed.includes(PASS), JSON.stringify(results));
    assert.ok(!results.failed.includes(FAIL), 'the emptiness verdict is withheld, not guessed');
    assert.ok(results.failed.some((m) => m === 'LA metric columns missing from stations export: word_count'),
        JSON.stringify(results.failed));
});

test('a real paper station from the real builder still passes', async () => {
    const ex = loadExporter();
    const session = {
        sessionId: 'sess1', participantId: 'S001', condition: 'PAPER_SYMMETRIC',
        scenarioId: 'week2', startTime: '2026-01-01T10:00:00Z', endTime: '2026-01-01T10:30:00Z',
    };
    const events = [
        { eventType: 'location_visit', sessionId: 'sess1', timestamp: '2026-01-01T10:00:00Z', locationIndex: 1 },
    ];
    ex.getSessions = async () => [session];
    ex.getEvents = async () => events;
    const csv = await ex.exportStationsCSV(null);
    const results = await ex.validateExportData({ 'stations_export_2026.csv': csv });
    assert.ok(results.passed.includes(PASS), JSON.stringify(results));
    assert.ok(!results.failed.some((m) => MISSING.test(m)), 'every metric column is present today');
});
