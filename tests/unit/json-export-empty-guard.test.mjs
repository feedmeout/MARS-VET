/**
 * The JSON Analysis export bypassed the empty-study guard.
 *
 * exportAnalysisDataset's own comment says an empty result "is reported
 * rather than downloaded as an empty file, which would be indistinguishable
 * from 'the study has no participants'". The guard tested only the CSV
 * sentinel (`indexOf('No analysis_main') === 0`). formatExport returns
 * `JSON.stringify([], null, 2)` — the two characters `[]` — for an empty
 * JSON export (research-analytics-export.js), and '[]'.indexOf('No
 * analysis_main') is -1, so the JSON button on an empty or not-yet-signed-in
 * study fell through to downloadFile and saved analysis_main_*.json and
 * analysis_longitudinal_*.json containing `[]`, plus the seams file — three
 * files that look like a successful export of a study with no participants.
 *
 * The fix extends the guard to `main.trim() === '[]'`. The function is
 * lifted from the dashboard and run against fakes for both formats.
 *
 * Deliberately NOT changed: the CSV sentinel, the download order and delays,
 * and the seams companion (export-seams-reachable.test.mjs pins that it
 * comes after the guard).
 *
 * Fails against the unmodified tree: 1 of 4 (the empty-JSON case; the
 * premise, the CSV path and the populated path pass either way).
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
const TD = readFileSync(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');
const RAE = readFileSync(resolve(repo, 'ar-app/analytics/research-analytics-export.js'), 'utf8');

/** Brace-match a function out of the page, skipping strings and comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** Run exportAnalysisDataset(format) with the exporter returning `main`. */
async function run(format, main) {
    const fn = lift(TD, 'async function exportAnalysisDataset(format) {');
    const alerts = [], downloads = [];
    const ex = {
        exportAnalysisMain: async () => main,
        exportAnalysisLongitudinal: async () => main,
        exportSeams: () => '{"seams":[]}',
    };
    const fake = {
        window: { ResearchAnalyticsExport: ex },
        document: { querySelectorAll: () => [] },
        mvAlert: (m) => alerts.push(m),
        tdT: (k) => k,
        downloadFile: (content, name) => downloads.push(name),
        closeResearchExportPanel: () => {},
        console: { error() {} },
        setTimeout: (f) => f(),   // run the delayed downloads inline
    };
    // eslint-disable-next-line no-new-func
    const factory = new Function(...Object.keys(fake), `${fn}\nreturn exportAnalysisDataset;`);
    await factory(...Object.values(fake))(format);
    return { alerts, downloads };
}

test('the premise — formatExport gives "[]" for an empty JSON table', () => {
    const at = RAE.indexOf('formatExport(tableName, records, format) {');
    assert.notEqual(at, -1);
    assert.match(RAE.slice(at, at + 200), /if \(format === 'json'\) \{\s*return JSON\.stringify\(records, null, 2\);/);
    assert.equal(JSON.stringify([], null, 2), '[]');
});

test('an empty JSON export is reported, not downloaded', async () => {
    const { alerts, downloads } = await run('json', '[]');
    assert.deepEqual(downloads, [], 'no analysis_main / longitudinal / seams file');
    assert.deepEqual(alerts, ['td.alert.analysisExportEmpty']);
});

test('an empty CSV export is still reported (unchanged)', async () => {
    const { alerts, downloads } = await run('csv', 'No analysis_main data');
    assert.deepEqual(downloads, []);
    assert.deepEqual(alerts, ['td.alert.analysisExportEmpty']);
});

test('a populated JSON export still downloads all three files', async () => {
    const { alerts, downloads } = await run('json', '[\n  {\n    "participant_id": "S001"\n  }\n]');
    assert.deepEqual(alerts, []);
    assert.equal(downloads.length, 3);
    assert.match(downloads[0], /^analysis_main_.*\.json$/);
    assert.match(downloads[1], /^analysis_longitudinal_.*\.json$/);
    assert.match(downloads[2], /^analysis_seams_.*\.json$/);
});
