/**
 * Numeric CSV columns hold numbers or blanks, and every CSV writer guards text.
 *
 * Scores, durations, location indices and the like are written by the pupils'
 * devices, and a value stored as text could carry a spreadsheet formula, or a comma
 * that moves every later column. An escaper with a formula guard must not turn a
 * real negative number into the text '-3.
 *
 * So: data-export.js writes numeric columns through csvNumber (a number, or a
 * blank when what was stored is not one), escapeCSV leaves real numbers alone, and
 * every writer guards all text, including the three research tables and
 * research-analytics-export formatExport. The research archive writer stays
 * unguarded on purpose: its tables are rebuilt byte for byte and checked against
 * the original files' SHA-256.
 *
 * The writers keep their own rules but share one cell writer,
 * MV.csv.cell in js/shared/mv-core.js, where the guard now lives; the last case
 * checks that every writer calls it. The three files made for teachers are Excel
 * workbooks, whose cells say what they hold (js/shared/mv-xlsx.js).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV, loadMV, MV_CORE } from './source.mjs';
import { loadXlsxMV, cellsOf } from './xlsx.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

function dataExport() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/research-config.js'), ctx);
    vm.runInContext(read('ar-app/analytics/data-export.js'), ctx);
    return ctx.window.DataExport;
}

function researchExport() {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(read('ar-app/analytics/research-analytics-export.js'), ctx);
    return ctx.window.ResearchAnalyticsExport;
}

/** RFC 4180 rows: quoted fields may hold commas, quotes and line breaks. */
function parse(csv) {
    const rows = [[]];
    let cell = '', quoted = false;
    for (let i = 0; i < csv.length; i++) {
        const c = csv[i];
        if (quoted) {
            if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
        else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
        else cell += c;
    }
    rows[rows.length - 1].push(cell);
    return rows;
}

/** The single data row as { column: cell }, after checking every row is as wide as the header. */
function only(csv) {
    const [header, ...rows] = parse(csv);
    for (const r of rows) assert.equal(r.length, header.length, 'a cell moved the columns');
    assert.equal(rows.length, 1);
    return Object.fromEntries(header.map((h, i) => [h, rows[0][i]]));
}

const TAMPERED = ['=HYPERLINK("http://x","y")', '1,=2', '-1+1', '@SUM(A1)', 'twelve', true, [3], { n: 3 }];

const de = dataExport();

test('csvNumber: a number or a blank, whatever was stored', () => {
    for (const [v, out] of [[3, '3'], [0, '0'], [-2.5, '-2.5'], ['12', '12'], [' 7 ', '7'], ['-4', '-4'],
        ['1e-7', '1e-7'], [NaN, ''], [Infinity, ''], [null, ''], [undefined, ''], ['', '']]) {
        assert.equal(de.csvNumber(v), out, JSON.stringify(v));
    }
    for (const v of TAMPERED) assert.equal(de.csvNumber(v), '', JSON.stringify(v));
});

test('escapeCSV leaves real numbers alone and still guards text', () => {
    assert.equal(de.escapeCSV(-3), '-3', 'a negative number is not turned into text');
    assert.equal(de.escapeCSV(0.25), '0.25');
    assert.equal(de.escapeCSV(NaN), '');
    assert.equal(de.escapeCSV('=1+1'), "'=1+1");
    assert.equal(de.escapeCSV('-cmd'), "'-cmd");
    assert.equal(de.escapeCSV('a,b'), '"a,b"');
    assert.equal(de.escapeCSV('a\rb'), '"a\rb"', 'a lone carriage return is quoted too');
});

test('events: tampered numeric fields become blanks and move no column', () => {
    for (const bad of TAMPERED) {
        const r = only(de.eventsToCSV([{ id: 'e1', eventType: 'writing_submission', participantId: 'S001',
            timestamp: '2026-03-01T09:00:00.000Z',
            data: { locationIndex: bad, wordCount: bad, score: bad, duration: bad, timeToFirstInputMs: bad,
                professionalVocabCount: bad, typeTokenRatio: bad, responseText: '=cmd|"/c calc"!A1' } }]));
        for (const c of ['location_index', 'word_count', 'score', 'duration_ms', 'time_to_first_input_ms',
            'professional_vocab_count', 'type_token_ratio']) {
            assert.equal(r[c], '', `${c} for ${JSON.stringify(bad)}`);
        }
        assert.equal(r.response_text, '\'=cmd|"/c calc"!A1');
    }
    const ok = only(de.eventsToCSV([{ id: 'e2', eventType: 'x', data: { locationIndex: 2, score: -1, wordCount: '14' } }]));
    assert.deepEqual([ok.location_index, ok.score, ok.word_count], ['2', '-1', '14']);
});

test('sessions: stored scores and counts are numbers or blanks', () => {
    const r = only(de.sessionsToCSV([{ id: 's1', participantId: 'S001', scenarioId: 'week-1',
        startTime: '2026-03-01T09:00:00.000Z', endTime: '2026-03-01T09:45:00.000Z',
        currentLocationIndex: '1,=2', progressPercentage: '=HYPERLINK("x")', totalWordsWritten: 120,
        collaborationMetrics: { infoSharingEvents: '-1+1', interdependenceScore: '55', interdependenceComponents: [4] } }]));
    assert.equal(r.duration_minutes, '45');
    assert.equal(r.final_location, '');
    assert.equal(r.progress_percentage, '');
    assert.equal(r.total_words_written, '120');
    assert.equal(r.info_sharing_events, '');
    assert.equal(r.collaboration_score, '55');
    assert.equal(r.collaboration_score_components, '');
    const badDate = only(de.sessionsToCSV([{ id: 's2', startTime: 'not a date', endTime: '2026-03-01T09:45:00.000Z' }]));
    assert.equal(badDate.duration_minutes, '', 'no NaN in the file');
});

test('paper micro-surveys: speaking_amount is a number or a blank', () => {
    const csv = de.paperMicroSurveysToCSV([{ id: 'm1', speakingAmount: '=1+1' }, { id: 'm2', speakingAmount: 3 }]);
    const [, a, b] = parse(csv);
    assert.equal(a[5], '');
    assert.equal(b[5], '3');
});

test('the three research tables guard their text and keep their numbers', () => {
    const la = only(de._learningAnalyticsToCSV([{ student_id: 'S001', session_number: 2, location_index: '=1+1',
        condition: '=HYPERLINK("x")', word_count: '5,5', time_to_first_input: -1.5, turn_balance: 0.5,
        info_sharing_events: 2, consensus_reached: true, hints_used: 0, info_sharing_events_deduped: 2,
        info_sharing_double_counted: false, consensus_source: 'decision_events', team_id: 'T001', scenario_kind: 'sequence' }]));
    assert.equal(la.location_index, '');
    assert.equal(la.word_count, '');
    assert.equal(la.time_to_first_input, '-1.5');
    assert.equal(la.condition, '\'=HYPERLINK("x")');
    assert.equal(la.consensus_reached, 'true');
    assert.equal(la.info_sharing_double_counted, 'false');

    const rs = only(de.rashomonSharingToCSV([{ team_id: 'T001', session_number: 1, location_index: 0,
        role_shared: '@SUM(A1)', sharing_timestamp: '2026-03-01T09:00:00.000Z', sharing_order: '1,2',
        sharing_method: 'said, aloud', story_completeness: 0.75, scenario_kind: 'sequence' }]));
    assert.equal(rs.role_shared, "'@SUM(A1)");
    assert.equal(rs.sharing_order, '');
    assert.equal(rs.sharing_method, 'said, aloud');
    assert.equal(rs.location_index, '0');

    const sl = only(de._sessionLogToCSV([{ student_id: '+S001', session_number: '=2', date: '2026-03-01',
        attended: true, ar_technical_issue: null, used_backup_paper: false, scaffolding_level: 'high', scenario_kind: 'sequence' }]));
    assert.equal(sl.student_id, "'+S001");
    assert.equal(sl.session_number, '');
    assert.equal(sl.ar_technical_issue, '', 'an unrecorded flag stays empty');
});

test('summary and group aggregates: a stored string summed into a total cannot ride along', () => {
    const lines = parse(de.summaryToCSV({ totalEvents: 3, totalReadingTime: '05,=HYPERLINK("x")', avgTurnBalance: 0.5 }));
    for (const l of lines) assert.equal(l.length, 2, l.join('|'));
    const get = (m) => lines.find((l) => l[0] === m)[1];
    assert.equal(get('total_events'), '3');
    assert.equal(get('total_reading_time_sec'), '');
    assert.equal(get('avg_turn_balance'), '0.5');
    const agg = only(de.aggregatesToCSV({ groups: { T001: { eventCount: 4, totalWords: '1,=2', turnBalance: -0 } } }));
    assert.equal(agg.event_count, '4');
    assert.equal(agg.total_words, '');
    assert.equal(agg.turn_balance, '0');
});

test('research-analytics-export guards every non-number, and writes no NaN', () => {
    const ex = researchExport();
    const csv = ex.formatExport('t', [{ id: 'r1', n: -2, bad: NaN, list: ['=a', 'b'], text: '=cmd', flag: true }], 'csv');
    const r = only(csv);
    assert.equal(r.n, '-2');
    assert.equal(r.bad, '');
    assert.equal(r.list, "'=a,b", 'an array is one cell, guarded');
    assert.equal(r.text, "'=cmd");
    assert.equal(r.flag, 'TRUE');
});

test('the leaderboard writes a negative delta as a number, and text as text', () => {
    const cells = cellsOf(loadXlsxMV().xlsx.build('x', [['a', 'b', 'c', 'd'], [-3, NaN, '=x', 'a\rb']]));
    assert.equal(cells.A2, -3);
    assert.equal(cells.B2, undefined);
    assert.equal(cells.C2, '=x');
    assert.equal(cells.D2, 'a\nb');
});

test('every CSV writer has the guard, but the research archive, whose files are hash-checked', () => {
    for (const [file, why] of [
        ['ar-app/analytics/data-export.js', 'escapeCSV'],
        ['ar-app/analytics/research-analytics-export.js', 'formatExport'],
        ['ar-app/js/erasure-requests.js', 'csvField'],
    ]) {
        assert.match(read(file), /MV\.csv\.cell\(/, `${file} (${why}) no longer writes its cells through MV.csv.cell`);
    }
    // The files made for teachers build no CSV: they go through MV.xlsx.
    for (const [file, name] of [
        ['ar-app/analytics/teacher-dashboard.html', 'exportGrades() {'],
        ['ar-app/js/leaderboard-system.js', 'downloadTeams(filename, sheet) {'],
        ['ar-app/js/team-manager-ui.js', 'exportTeams(classId) {'],
    ]) {
        const src = read(file);
        const body = src.slice(src.indexOf(name), src.indexOf(name) + 6000);
        assert.match(body, /MV\.xlsx\.download\(/, `${file} (${name}) no longer writes a workbook`);
    }
    for (const file of ['ar-app/js/leaderboard-system.js', 'ar-app/js/team-manager-ui.js']) {
        assert.doesNotMatch(read(file), /text\/csv|MV\.csv/, file);
    }
    // The guard itself, once, in the shared cell writer.
    assert.ok(read(MV_CORE).includes('/^[=+\\-@\\t\\r]/'), `${MV_CORE} lost the formula guard`);
    const MV = loadMV();
    for (const text of ['=1', '+1', '-1', '@x', '\tx', '\rx']) {
        assert.equal(MV.csv.cell(text).replace(/^"/, '')[0], "'", JSON.stringify(text));
    }
    const ra = read('ar-app/js/research-archive.js');
    assert.ok(!ra.includes('/^[=+\\-@\\t\\r]/'), 'the archive file must stay byte for byte');
    assert.match(ra.replace(/\s*\n\s*\*\s*/g, ' '), /No formula guard[^.]*: the table is rebuilt byte for byte and checked against the SHA-256 of the original study file/);
    // hub.html builds no CSV of its own: its exports go through DataExport.
    const hub = hubSource();
    assert.ok(!hub.includes(".join(',')"), 'hub.html joins a CSV row itself');
    assert.match(hub, /window\.DataExport\.questionnairesToCSV\(/);
});
