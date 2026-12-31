/**
 * MV.xlsx (ar-app/js/shared/mv-xlsx.js): the Excel files that teachers download.
 *
 * The grade file, the Team Leaderboard and the team list were CSV. A Greek
 * Excel separates columns with ";" and showed each line of them in one column;
 * and Excel guesses at a CSV's text, so the grade "10/20" became a date and the
 * code "007" became 7. A workbook written by a few lines of our own says what
 * each cell is.
 *
 * The files were also opened with Python's zipfile and openpyxl and with
 * LibreOffice when the writer was added; here its bytes are read back by a
 * reader of the tests' own (xlsx.mjs).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, loadMethod } from './source.mjs';
import { loadXlsxMV, unzip, cellsOf } from './xlsx.mjs';

const { build } = loadXlsxMV().xlsx;
const cell = (value) => cellsOf(build('Grades', [['Header'], [value]])).A2;

test('text arrives as typed, whatever a spreadsheet would make of it', () => {
    for (const text of ['=1+1', '=HYPERLINK("http://x","Team")', '+30', '-5', '@x', '\tx', '007', '10/20', '1-3', '17', 'TRUE',
        "'apos", 'Οι Ψύκτες «Ά», ΐ', 'a;b,c', '<b>&amp;</b>', '"q"', '  two  spaces ', 'line 1\nline 2', '😀 team', '_x0041_', 'team_x0041_b']) {
        assert.equal(cell(text), text, JSON.stringify(text));
    }
});

test('numbers are numbers, and what is no value is an empty cell', () => {
    for (const n of [0, 12, -3, 12.5, 0.1 + 0.2, 1e21]) assert.equal(cell(n), n);
    for (const none of [null, undefined, '', NaN, Infinity]) assert.equal(cell(none), undefined, String(none));
});

test('a character that XML has no place for is left out, or Excel would refuse the file', () => {
    assert.equal(cell('a\u0000b\u0001c\u001Fd\uFFFFe'), 'abcde');
    assert.equal(cell('half \uD83D of one, \uDE00 the other'), 'half  of one,  the other');
    assert.equal(cell('Windows\r\nline'), 'Windows\nline');
    assert.equal(cell('x'.repeat(40000)).length, 32767, 'the most that a cell holds');
});

test('the workbook has the parts that Excel needs, and says how each cell looks', () => {
    const files = unzip(build('Βαθμοί: [2026/27]', [['Team', 'Final Grade (1-20)'], ['Οι Ψύκτες της Δευτέρας', 14], ['x'.repeat(200), 9]]));
    assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
        'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
    for (const [name, xml] of Object.entries(files)) {
        assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), name);
        // Every tag that opens closes, in order.
        const open = [];
        for (const [, close, tag, self] of xml.slice(xml.indexOf('?>') + 2).matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
            if (close) assert.equal(open.pop(), tag, name);
            else if (!self) open.push(tag);
        }
        assert.deepEqual(open, [], name);
    }
    assert.match(files['xl/workbook.xml'], /<sheet name="Βαθμοί   2026 27 " sheetId="1"/, 'no character that a sheet\'s name may not have');
    const sheet = files['xl/worksheets/sheet1.xml'];
    assert.match(sheet, /<pane ySplit="1" [^>]*state="frozen"\/>/, 'the header stays in view');
    assert.match(sheet, /<c r="A1" s="2" [^>]*>/, 'and has a style of its own');
    assert.match(sheet, /<c r="A2" s="1" [^>]*>/, 'a text cell stays text when the teacher opens it');
    assert.match(sheet, /<c r="B2"><v>14<\/v><\/c>/);
    assert.match(files['xl/styles.xml'], /<cellXfs count="3"><xf numFmtId="0" [^>]*\/><xf numFmtId="49" [^>]*\/><xf numFmtId="49" fontId="1" fillId="2" /);
    const widths = Array.from(sheet.matchAll(/<col min="(\d+)" max="\1" width="(\d+)" customWidth="1"\/>/g), (m) => Number(m[2]));
    assert.equal(widths[0], 60, 'a long text does not push the rest away');
    assert.ok(widths[1] >= 'Final Grade (1-20)'.length + 2, 'the header fits in bold');
});

test('the twenty-seventh column is AA', () => {
    const row = Array.from({ length: 28 }, (_, i) => i);
    const cells = cellsOf(build('x', [row.map(String), row]));
    assert.deepEqual([cells.Z2, cells.AA2, cells.AB2], [25, 26, 27]);
});

test('the two pages with such a button load the writer after mv-core.js', () => {
    for (const page of ['ar-app/hub.html', 'ar-app/analytics/teacher-dashboard.html']) {
        const html = repoSource(page);
        const [core, xlsx] = ['js/shared/mv-core.js"></script>', 'js/shared/mv-xlsx.js"></script>'].map((s) => html.indexOf(s));
        assert.ok(core > 0 && xlsx > core, page);
    }
});

test('the hub\'s team list is a workbook, with a team called =1+1 and a code 007 as they are', () => {
    let file;
    const teams = [{ name: '=1+1', code: '007', members: [{}, {}], maxSize: 4, condition: null, isConfigured: true },
        { name: 'Οι Ψύκτες', code: 'MARS-1234', members: [], maxSize: null }];
    const MV = loadXlsxMV((saved) => { file = saved; });
    loadMethod(repoSource('ar-app/js/team-manager-ui.js'), 'exportTeams', { TeamManager: { getAllTeams: () => teams }, MV, mvAlert() {} })
        .call({ _t: (k, fallback) => fallback }, 'C01');
    assert.match(file.name, /^marsvet-teams-\d{4}-\d\d-\d\d\.xlsx$/);
    const c = cellsOf(file.bytes);
    const row = (n) => ['A', 'B', 'C', 'D', 'E', 'F'].map((col) => c[col + n]);
    assert.deepEqual(row(1), ['Team Name', 'Code', 'Condition', 'Size', 'Members', 'Status']);
    assert.deepEqual(row(2), ['=1+1', '007', 'Not Set', 4, 2, 'Partial']);
    assert.deepEqual(row(3), ['Οι Ψύκτες', 'MARS-1234', 'Not Set', 'Not Set', 0, 'Empty']);
});
