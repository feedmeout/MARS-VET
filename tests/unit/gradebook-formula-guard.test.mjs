/**
 * The gradebook CSV (exportGrades) guards against formula injection.
 *
 * data-export.js escapeCSV and research-analytics-export.js formatExport both
 * prefix a value beginning with = + - @ (or a leading tab/CR) with an apostrophe,
 * because Excel and Sheets evaluate such a cell as a formula; quoting it does not
 * help. exportGrades applies the same guard to its three free-text cells (team
 * name, grade string, grader), and doubles their quotes. session.teamName is
 * stamped client-side by la-module startSession from the student's device
 * state, and the grade string is teacher free text, so `=HYPERLINK(...)` in
 * either would run on open. The likelihood in a classroom is low, but the
 * project's convention applies to every research export.
 *
 * The three cells are written by MV.csv.cell (js/shared/mv-core.js), the cell
 * writer data-export.js escapeCSV uses too, with every cell quoted. These cases
 * run the real exportGrades over stubbed data and read the row it writes. They
 * replaced pins on the text of a local inert() helper when that helper went
 * into the shared cell writer; what the pins checked (the same guard as the
 * research exports, a formula neutralised and a plain name left alone, all
 * three cells guarded, the quotes doubled) is checked on the output instead.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, loadFn, loadMV, loadUmd, MV_CORE } from './source.mjs';

const TD = repoSource('ar-app/analytics/teacher-dashboard.html');
const MV = loadMV();

/**
 * The data line exportGrades writes for one team, whose name, hand-entered
 * grade and grader are given; the rest of the row is fixed.
 */
async function row({ teamName = 'Team Alpha', grade = 'B', gradedBy = 'teacher@school' } = {}) {
    let csv = null;
    const exportGrades = loadFn(TD, 'exportGrades', {
        scoredSessions: (all) => all,
        gatherAllSessionData: async () => [],
        fetchManualTeamGrades: async () => new Map([[teamName, { grade, gradedBy, conflict: false, reportCount: 1 }]]),
        computeTeamGradeMetrics: () => [{
            teamName, sessionCount: 2, participantCount: 4, submissionCount: 3,
            completionPct: 75, writingScore: 12.5, engagementScore: 9, grade: 14,
        }],
        getGradeLabel: () => 'Good',
        downloadFile: (content) => { csv = content; },
        window: { MARSVET_downloadDiscontinuityRegister() {} },
        MV,
    });
    await exportGrades();
    return csv.slice(csv.indexOf('\n') + 1);
}
const line = (team, grade, by) => `${team},2,4,3,75,12.5,9,14,Good,${grade},teacher,${by}\n`;

const FORMULAS = ['=HYPERLINK("http://x","Team")', '+1', '-cmd', '@SUM(1)', '\tx', '\rx'];

test('the guard is the same one the research exports use', async () => {
    assert.match(TD, /MV\.csv\.cell\(/, 'exportGrades writes its cells through MV.csv.cell');
    const DE = loadUmd([MV_CORE, 'ar-app/analytics/data-export.js'],
        { console: { log() {}, warn() {}, error() {} }, localStorage: { getItem: () => null } }).DataExport;
    for (const f of FORMULAS) {
        const team = (await row({ teamName: f })).split(',2,4,3,')[0];
        // The gradebook quotes every cell; the guard inside it is escapeCSV's.
        const unquote = (s) => s.replace(/^"([\s\S]*)"$/, '$1');
        assert.equal(unquote(team), unquote(DE.escapeCSV(f)), JSON.stringify(f));
    }
});

test('the helper neutralises a formula and leaves ordinary names alone', async () => {
    assert.equal(await row({ teamName: '=HYPERLINK("http://x","Team")' }),
        line(`"'=HYPERLINK(""http://x"",""Team"")"`, '"B"', '"teacher@school"'));
    for (const [name, cell] of [['+1', "'+1"], ['-cmd', "'-cmd"], ['@SUM(1)', "'@SUM(1)"], ['Team Alpha', 'Team Alpha'], ['A', 'A']]) {
        assert.equal(await row({ teamName: name }), line(`"${cell}"`, '"B"', '"teacher@school"'), name);
    }
});

test('every free-text cell in the row goes through the guard', async () => {
    assert.equal(await row({ teamName: '=1', grade: '+2', gradedBy: '@3' }),
        line(`"'=1"`, `"'+2"`, `"'@3"`));
});

test('the quote-doubling is still there, and still keyed on teamName', async () => {
    // The guard and the doubling together: a leading quote is never mistaken
    // for a formula prefix, and a quote inside cannot end the cell.
    assert.equal(await row({ teamName: '"Quoted" team, A' }),
        line('"""Quoted"" team, A"', '"B"', '"teacher@school"'));
});
