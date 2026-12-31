/**
 * No cell of the grade file (exportGrades) can run as a formula, and every one
 * reads as it was typed.
 *
 * session.teamName is stamped client-side by la-module startSession from the
 * student's device state, and the grade string is teacher free text, so
 * `=HYPERLINK(...)` in either would run on open in a CSV: Excel and Sheets
 * evaluate a cell beginning with = + - @ (or a leading tab/CR), quoted or not.
 * While the file was a CSV its three free-text cells (team name, grade string,
 * grader) got a leading apostrophe against that, which the teacher then saw in
 * the name. A workbook's text cell is text (MV.xlsx, js/shared/mv-xlsx.js), so
 * the file holds the name alone. The research CSVs keep the guard
 * (csv-numeric-columns.test.mjs).
 *
 * These cases run the real exportGrades over stubbed data and read the row back
 * from the file's bytes; cellsOf fails on a sheet that holds any formula.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, loadFn } from './source.mjs';
import { loadXlsxMV, cellsOf } from './xlsx.mjs';

const TD = repoSource('ar-app/analytics/teacher-dashboard.html');

/**
 * The row exportGrades writes for one team, whose name, hand-entered grade and
 * grader are given; the rest of the row is fixed.
 */
async function row({ teamName = 'Team Alpha', grade = 'B', gradedBy = 'teacher@school' } = {}) {
    let file = null;
    const exportGrades = loadFn(TD, 'exportGrades', {
        scoredSessions: (all) => all,
        gatherAllSessionData: async () => [],
        fetchManualTeamGrades: async () => new Map([[teamName, { grade, gradedBy, conflict: false, reportCount: 1 }]]),
        computeTeamGradeMetrics: () => [{
            teamName, sessionCount: 2, participantCount: 4, submissionCount: 3,
            completionPct: 75, writingScore: 12.5, engagementScore: 9, grade: 14,
        }],
        getGradeLabel: () => 'Good',
        tdT: (key) => key,
        window: { MARSVET_downloadDiscontinuityRegister() {} },
        MV: loadXlsxMV((saved) => { file = saved; }),
    });
    await exportGrades();
    const cells = cellsOf(file.bytes);
    return 'ABCDEFGHIJKL'.split('').map((col) => cells[col + 2]);
}
const line = (team, grade, by) => [team, 2, 4, 3, 75, 12.5, 9, 14, 'Good', grade, 'teacher', by];

const FORMULAS = ['=HYPERLINK("http://x","Team")', '+1', '-cmd', '@SUM(1)', '\tx', '=1+1'];

test('a formula in the team name is the name, and nothing is added to it', async () => {
    for (const name of [...FORMULAS, 'Team Alpha', 'A', '007', "'quoted"]) {
        assert.deepEqual(await row({ teamName: name }), line(name, 'B', 'teacher@school'), JSON.stringify(name));
    }
});

test('so is every other free-text cell in the row', async () => {
    assert.deepEqual(await row({ teamName: '=1', grade: '+2', gradedBy: '@3' }), line('=1', '+2', '@3'));
    assert.deepEqual(await row({ grade: '10/20' }), line('Team Alpha', '10/20', 'teacher@school'), 'and a grade is no date');
});

test('a quote or a comma in a name does not end the cell', async () => {
    assert.deepEqual(await row({ teamName: '"Quoted" team, A' }), line('"Quoted" team, A', 'B', 'teacher@school'));
});
