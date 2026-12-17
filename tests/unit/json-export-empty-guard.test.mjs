/**
 * The JSON Analysis export honours the empty-study guard.
 *
 * exportAnalysisDataset's own comment says an empty result "is reported and not
 * downloaded as an empty file, which would be indistinguishable from 'the study has no
 * participants'". A guard that tested only the CSV sentinel (`indexOf('No
 * analysis_main') === 0`) would miss the JSON case: formatExport returns
 * `JSON.stringify([], null, 2)`, the two characters `[]`, for an empty JSON export
 * (research-analytics-export.js), and '[]'.indexOf('No analysis_main') is -1, so the
 * JSON button on an empty or not-yet-signed-in study would fall through to downloadFile
 * and save analysis_main_*.json and analysis_longitudinal_*.json containing `[]`, plus
 * the seams file: three files that look like a successful export of a study with no
 * participants. So the guard also tests `main.trim() === '[]'`. The function is lifted
 * from the dashboard and run against fakes for both formats.
 *
 * Not covered here: the CSV sentinel, the download order and delays, and the seams
 * companion (export-seams-reachable.test.mjs pins that it comes after the guard).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const TD = readSource(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');
const RAE = readSource(resolve(repo, 'ar-app/analytics/research-analytics-export.js'), 'utf8');

/** Run exportAnalysisDataset(format) with the exporter returning `main`. */
async function run(format, main) {
    const fn = fnOf(TD, 'exportAnalysisDataset');
    const alerts = [], downloads = [];
    const ex = {
        checkedExport: (build) => build(),
        exportAnalysisMain: async () => main,
        exportAnalysisLongitudinal: async () => main,
        // No studies to check for learners seen in two (study-windows.js).
        exportStudyOverlap: async () => null,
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
