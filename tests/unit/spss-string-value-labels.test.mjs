/**
 * exportSpssSyntax described numeric codes the CSV never contains.
 *
 * The generator's VALUE LABELS block read
 *
 *     medium 1 'AR' 2 'PAPER'
 *     condition 1 'AR_ASYMMETRIC' 2 'AR_SYMMETRIC' 3 'PAPER_ASYMMETRIC' ...
 *     cefr_level 1 'A1' 2 'A2' 3 'B1' 4 'B2'
 *     scaffolding_level 1 'HIGH' 2 'LOW'.
 *
 * but analysis_main and analysis_longitudinal emit those columns as STRINGS:
 * mapCondition gives 'AR_ASYM', deriveFactors gives 'AR' / 'ASYMMETRIC',
 * getScaffoldingLevel gives 'HIGH' / 'LOW', and cefr_level is whatever the
 * session stamped ('A2'). SPSS rejects numeric value labels on a string
 * variable, the condition codes named the PRE-mapping form the file never
 * holds, and the variable lists were not slash-separated. Its analysis note
 * also listed word count among the "clean four-cell comparisons" while
 * buildStationRecord and the longitudinal paper rows null word_count for
 * every non-AR arm. Observed in node:vm by generating the syntax and calling
 * mapCondition / deriveFactors in the same context.
 *
 * The labels now quote the strings the CSV contains, the unresolved-arm codes
 * are labelled as "not a cell", the word-count labels say AR ARMS ONLY, and
 * the four-cell note no longer claims word count.
 *
 * NOT changed: the generator is still not wired to a button. Its docblock, and
 * the scaffolding-level pin that used to call it "reachable", now say plainly
 * that it runs only from the console. Wiring a fourth download into the
 * dashboard's Analysis flow is a product decision, not a defect fix.
 *
 * The tests are behavioural: the syntax is generated and its values checked
 * against what the mapping functions in the same module actually emit.
 *
 * Fails against the unmodified tree: 6 of 6
 * (the reachability case's page checks hold either way; it fails on the old
 *  tree because the docblock did not yet say the generator is unwired).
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
    // REWRITTEN. The case used to read the scaffolding labels from the
    // analysis_main block, but scaffolding_level is a per-week column that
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
    // REWRITTEN. The case used to count four variables in the analysis_main
    // block, which took the scaffolding_level clause for granted; that column
    // exists only in analysis_longitudinal (see spss-main-no-scaffolding).
    // The slash rule is what the case pins, on both tables.
    // analysis_longitudinal labels scenario_kind too (sequence or library
    // extension, a per-row column like scaffolding_level), so its block
    // holds five variables.
    const ex = loadExporter();
    const expected = { analysis_main: 3, analysis_longitudinal: 5 };
    for (const [table, count] of Object.entries(expected)) {
        const block = valueLabels(ex.exportSpssSyntax(table));
        const vars = block.match(/^\s*\/?\s*(medium|mechanism|condition|scenario_kind|scaffolding_level)\b/gm) || [];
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
