/**
 * exportSpssSyntax labels the string values the CSV contains.
 *
 * analysis_main and analysis_longitudinal emit medium, condition, cefr_level and scaffolding_level as STRINGS: mapCondition gives
 * 'AR_ASYM', deriveFactors gives 'AR' / 'ASYMMETRIC', getScaffoldingLevel gives 'HIGH' / 'LOW', and cefr_level is whatever the
 * session stamped ('A2'). SPSS rejects numeric value labels (`medium 1 'AR' 2 'PAPER'`) on a string variable, so the VALUE
 * LABELS block quotes the strings, names the mapped condition codes the file holds, separates variable lists with slashes,
 * labels the unresolved-arm codes as "not a cell", and marks the word-count labels AR ARMS ONLY (buildStationRecord and the
 * longitudinal paper rows null word_count for every non-AR arm). The analysis note's four-cell comparisons therefore do not
 * include word count.
 *
 * The generator is not wired to a button: its docblock says it runs only from the console, and the scaffolding-level pin does not
 * call it "reachable". Wiring a fourth download into the dashboard's Analysis flow is a product decision.
 *
 * The tests are behavioural: the syntax is generated and its values checked against what the mapping functions in the same
 * module emit. The reachability case's page checks hold regardless; it pins that the docblock says the generator is unwired.
 *
 * The word-count labels named a total ("per session", "that week"), and both columns hold the mean over the student's stations:
 * a report of 10 words and one of 30 read 20. The case "the word-count labels say what the columns hold" fails without the change
 * and passes with it.
 *
 * The label of team_discussed quotes the answer, and SPSS ends a label at a double quote: the command stopped there, and none of
 * the longitudinal table's variables got its label. The case "every variable label is one string to SPSS" fails without the
 * doubled quotes and passes with them.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const read = (rel) => repoSource(rel);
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

/** The VALUE LABELS block: from the keyword to the terminating period. */
function valueLabels(syntax) {
    const at = syntax.indexOf('VALUE LABELS');
    assert.notEqual(at, -1, 'the syntax must declare value labels');
    const end = syntax.indexOf('.\n', at);
    return syntax.slice(at, end + 1);
}

const RAW_CONDITIONS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];

test('no value label declares a numeric code', () => {
    const ex = loadExporter();
    for (const table of ['analysis_main', 'analysis_longitudinal']) {
        const block = valueLabels(ex.exportSpssSyntax(table));
        assert.ok(!/\b\d+ '/.test(block), `${table} still labels numeric codes:\n${block}`);
    }
});

test('every factor value the module emits is a labelled string', () => {
    const ex = loadExporter();
    const block = valueLabels(ex.exportSpssSyntax('analysis_main'));
    for (const raw of RAW_CONDITIONS) {
        const code = ex.mapCondition(raw);
        const { medium, mechanism } = ex.deriveFactors(code);
        for (const v of [code, medium, mechanism]) {
            assert.ok(block.includes(`'${v}' '`), `emitted value '${v}' has no label:\n${block}`);
        }
    }
    // The unresolved arm is emitted too, and must read as "not a cell".
    const unknown = ex.deriveFactors(ex.mapCondition(undefined));
    assert.ok(block.includes(`'${unknown.medium}' '`), 'UNKNOWN medium is labelled');
    assert.ok(/'UNKNOWN' '[^']*not a cell[^']*'/.test(block), 'and labelled as outside the 2x2');
    // The scaffolding labels are read from the analysis_longitudinal
    // block, because scaffolding_level is a per-week column that
    // only analysis_longitudinal emits, and SPSS rejects a VALUE LABELS
    // command naming a variable the file does not define. The labels are
    // still required — on the table that carries the column.
    const longitudinal = valueLabels(ex.exportSpssSyntax('analysis_longitudinal'));
    for (const v of [ex.getScaffoldingLevel(2), ex.getScaffoldingLevel(5)]) {
        assert.ok(longitudinal.includes(`'${v}' '`), `scaffolding value '${v}' has no label`);
    }
});

test('the pre-mapping condition names the CSV never holds are gone', () => {
    const syntax = loadExporter().exportSpssSyntax('analysis_main');
    for (const raw of RAW_CONDITIONS) {
        assert.ok(!syntax.includes(`'${raw}'`), `${raw} is not a value analysis_main contains`);
    }
    assert.ok(!/cefr_level 1 'A1'/.test(syntax), 'cefr_level is a string; no invented codes');
});

test('the variable lists are slash-separated, as SPSS requires', () => {
    // The slash rule is counted over the variables each table has; the
    // scaffolding_level column exists only in analysis_longitudinal (see spss-main-no-scaffolding).
    // The slash rule is what the case pins, on both tables.
    // analysis_longitudinal labels scenario_kind too (sequence or library
    // extension, a per-row column like scaffolding_level), so its block
    // holds five variables. study_type is labelled in every table that
    // carries it, so one more in each.
    const ex = loadExporter();
    const expected = { analysis_main: 4, analysis_longitudinal: 6 };
    for (const [table, count] of Object.entries(expected)) {
        const block = valueLabels(ex.exportSpssSyntax(table));
        const vars = block.match(/^\s*\/?\s*(medium|mechanism|condition|study_type|scenario_kind|scaffolding_level)\b/gm) || [];
        assert.equal(vars.length, count, `${count} variables expected in the ${table} block:\n${block}`);
        assert.equal((block.match(/^\s*\//gm) || []).length, count - 1,
            'every variable after the first is introduced by a slash');
    }
});

test('word count is not presented as a four-cell comparison', () => {
    const ex = loadExporter();
    const main = ex.exportSpssSyntax('analysis_main');
    assert.ok(!/attendance and word count/.test(main), 'the four-cell note no longer claims word count');
    assert.match(main, /avg_word_count "[^"]*AR ARMS ONLY"/, 'the per-student label says AR only');
    const longitudinal = ex.exportSpssSyntax('analysis_longitudinal');
    assert.match(longitudinal, /\bword_count "[^"]*AR ARMS ONLY"/, 'and so does the per-week label');
    // The premise: the paper rows really do carry null.
    const at = RAE.indexOf('const wordCount = isAR');
    assert.notEqual(at, -1);
    assert.match(RAE.slice(at, at + 200), /: null;/, 'buildStationRecord nulls word_count off the AR arm');
});

test('the word-count labels say what the columns hold: a mean over stations', async () => {
    const ex = loadExporter();
    const session = { sessionId: 's1', participantId: 'S001', teacherUid: 't', teamId: 'T001', classId: 'C01',
        condition: 'AR_ASYMMETRIC', weekNumber: 1, startTime: '2026-10-05T09:00:00.000Z' };
    Object.assign(ex, {
        anonymizeId: (id) => id,   // the page's id module is not loaded here
        getSessions: async () => [session],
        getStationMetrics: async () => [10, 30].map((word_count) => ({ session_id: 's1', participantKey: 't|S001', word_count })),
        _teacherPseudonymsByUid: async () => new Map(), _schoolPseudonymsByUid: async () => new Map(),
        _paperAttendanceByStudent: async () => new Map(), _ownSurveyFilter: async () => null,
    });
    for (const f of ['getPretestSurveys', 'getPosttestSurveys', 'getDelayedSurveys', 'getPaperMicroSurveys']) ex[f] = async () => [];
    const [main] = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    const [week] = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.deepEqual([main.avg_word_count, week.word_count], [20, 20]);
    assert.match(ex.exportSpssSyntax('analysis_main'), /avg_word_count "Mean words [^"]*per station/);
    assert.match(ex.exportSpssSyntax('analysis_longitudinal'), /\bword_count "Mean words [^"]*per station/);
});

test('every variable label is one string to SPSS: a double quote inside it is written twice', () => {
    const ex = loadExporter();
    for (const table of ['analysis_main', 'analysis_longitudinal']) {
        const syntax = ex.exportSpssSyntax(table);
        const block = syntax.slice(syntax.indexOf('VARIABLE LABELS\n') + 16, syntax.indexOf('\n\nVALUE LABELS'));
        const lines = block.split('\n');
        assert.ok(lines.length > 15, `${table}: the labels were found`);
        for (const line of lines) assert.match(line, /^ +\w+ "(?:[^"]|"")+"\.?$/, `${table}: ${line.trim()}`);
    }
});

test('reachability is stated honestly — console only, no page calls it', () => {
    const pages = ['ar-app/analytics/teacher-dashboard.html', 'ar-app/hub.html'];
    for (const p of pages) {
        assert.ok(!/exportSpssSyntax\(/.test(read(p)), `${p} must not be assumed to call it`);
    }
    const doc = RAE.indexOf('STILL NOT WIRED TO A BUTTON');
    assert.notEqual(doc, -1, 'the docblock says the generator is not wired');
    assert.ok(doc < RAE.indexOf("exportSpssSyntax(tableName = 'analysis_main') {"),
        'and says it above the method it describes');
});
