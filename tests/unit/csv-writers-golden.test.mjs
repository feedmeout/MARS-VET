/**
 * Every CSV writer of the app's exports, run for real over the shared inputs,
 * gives exactly the output recorded in goldens/csv-writers.json.
 *
 * The exports write a cell in six places, each its own copy of the formula
 * guard (a leading = + - @, tab or CR gets an apostrophe) and the RFC 4180
 * quoting:
 *
 *   - analytics/data-export.js       DataExport.escapeCSV and csvNumber
 *   - analytics/research-analytics-export.js
 *                                    ResearchAnalyticsExport.formatExport
 *   - analytics/teacher-dashboard.html (js/pages/analytics-dashboard/)
 *                                    the gradebook, exportGrades()
 *   - js/erasure-requests.js         csvField, the erasure record
 *   - js/leaderboard-system.js       csvCell inside exportToCSV()
 *   - js/team-manager-ui.js          csvCell inside exportTeams()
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
import { repoSource, loadFn, loadUmd } from './source.mjs';
import { INPUTS, outputs, matchGolden } from './goldens/inputs.mjs';

const quiet = { log() {}, info() {}, warn() {}, error() {} };
const storage = () => ({ getItem: () => null, setItem() {}, removeItem() {} });

const MV_CORE = 'ar-app/js/shared/mv-core.js';
const DE = loadUmd([MV_CORE, 'ar-app/analytics/data-export.js'], { console: quiet, localStorage: storage() }).DataExport;
const RAE = loadUmd([MV_CORE, 'ar-app/analytics/erasure-filter.js', 'ar-app/analytics/research-analytics-export.js'],
    { console: quiet, localStorage: storage() }).ResearchAnalyticsExport;
const ER = loadUmd([MV_CORE, 'ar-app/js/erasure-requests.js'], { console: quiet }).MARSVET_ErasureRequests;
// The writers found with loadFn() call MV.csv.cell: their scope holds it.
const MV = loadUmd(MV_CORE).MV;
const LBS = repoSource('ar-app/js/leaderboard-system.js');
const TMUI = repoSource('ar-app/js/team-manager-ui.js');
const TD = repoSource('ar-app/analytics/teacher-dashboard.html');

/**
 * The gradebook's data line for one team, from the real exportGrades(): the
 * team name, the teacher's grade and who graded it are the value; the rest is
 * fixed. A grade that is not text is given as 'B', since the code calls
 * .replace on it.
 */
async function gradebookLine(value) {
    let csv = null;
    const exportGrades = loadFn(TD, 'exportGrades', {
        scoredSessions: (all) => all,
        gatherAllSessionData: async () => [],
        fetchManualTeamGrades: async () => new Map([[value, {
            grade: typeof value === 'string' ? value : 'B', gradedBy: value, conflict: false, reportCount: 1,
        }]]),
        computeTeamGradeMetrics: () => [{
            teamName: value, sessionCount: 2, participantCount: 4, submissionCount: 3,
            completionPct: 75, writingScore: 12.5, engagementScore: 9, grade: 14,
        }],
        getGradeLabel: () => 'Good',
        MV,
        downloadFile: (content) => { csv = content; },
        window: { MARSVET_downloadDiscontinuityRegister() {} },
    });
    await exportGrades();
    const header = csv.indexOf('\n');
    return csv.slice(header + 1);
}

/** Each writer by a stable name, as a function of one value. */
const WRITERS = {
    'analytics/data-export.js escapeCSV': (v) => DE.escapeCSV(v),
    'analytics/data-export.js csvNumber': (v) => DE.csvNumber(v),
    // The whole file for a one-column, one-row table: header, LF, the cell.
    'analytics/research-analytics-export.js formatExport': (v) => RAE.formatExport('golden', [{ value: v }], 'csv'),
    'js/erasure-requests.js csvField': (v) => ER.csvField(v),
    'js/leaderboard-system.js exportToCSV csvCell': loadFn(LBS, 'csvCell', { MV }, { in: 'exportToCSV' }),
    'js/team-manager-ui.js exportTeams csvCell': loadFn(TMUI, 'csvCell', { MV }, { in: 'exportTeams' }),
};

test('every writer is found and guards a formula the same way', async () => {
    for (const [id, write] of Object.entries(WRITERS)) {
        assert.equal(typeof write, 'function', id);
        if (id.endsWith('csvNumber')) continue;   // numbers only: text is blank
        assert.match(write('=1'), /'=1$/, id);
    }
    assert.match(await gradebookLine('=1'), /^"'=1",/);
});

test('every writer gives exactly its golden output for every input', async () => {
    const data = {};
    for (const [id, write] of Object.entries(WRITERS)) data[id] = outputs(write);
    // exportGrades is async: one run per input.
    const book = {};
    for (const [label, value] of INPUTS) {
        try { book[label] = await gradebookLine(value); } catch (e) { book[label] = { throws: `${e.name}: ${e.message}` }; }
    }
    data['analytics/teacher-dashboard.html exportGrades (one data line)'] = book;
    matchGolden(new URL('./goldens/csv-writers.json', import.meta.url), data);
});
