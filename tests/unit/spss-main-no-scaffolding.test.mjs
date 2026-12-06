/**
 * The analysis_main SPSS syntax labelled a variable the table lacks.
 *
 * exportSpssSyntax emitted one VALUE LABELS block for both tables, ending in
 * `/scaffolding_level 'HIGH' … 'LOW' ….`. scaffolding_level is a per-week
 * factor: analysis_longitudinal emits it on every row, analysis_main — one
 * row per student — has no such column (its record literal runs student_id …
 * info_sharing_double_counted, duplicate_waves_*). SPSS rejects a VALUE
 * LABELS command that names an undefined variable and stops the command, so
 * pasting the analysis_main syntax lost the medium, mechanism and condition
 * labels along with the stray one — not the "ready to paste" the docblock
 * promises. Observed in node:vm by generating both tables' syntax and reading
 * the record literals.
 *
 * The scaffolding_level clause is now emitted for analysis_longitudinal only,
 * and analysis_main's block terminates after condition.
 *
 * NOT changed: the labels themselves (spss-string-value-labels and the
 * pin in scaffolding-level-export both still hold); those two pins'
 * per-table counts were rewritten to say which table carries the column.
 *
 * Fails against the unmodified tree: 1 of 3
 * (the longitudinal block and the record-literal premise hold either way).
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
    assert.notEqual(end, -1, 'the command must be terminated');
    return syntax.slice(at, end + 1);
}

test('analysis_main declares no value labels for scaffolding_level', () => {
    const block = valueLabels(loadExporter().exportSpssSyntax('analysis_main'));
    assert.ok(!block.includes('scaffolding_level'), `a variable analysis_main lacks is labelled:\n${block}`);
    // The command still terminates cleanly after the last clause it keeps.
    assert.match(block, /'not_assigned' 'Arm never assigned \(not a cell\)'\.$/);
    assert.ok(block.includes('medium ') && block.includes('/mechanism ') && block.includes('/condition '),
        'the factors the table does carry keep their labels');
});

test('analysis_longitudinal still labels scaffolding_level, the table that emits it', () => {
    const ex = loadExporter();
    const block = valueLabels(ex.exportSpssSyntax('analysis_longitudinal'));
    assert.match(block, /\/scaffolding_level 'HIGH' '[^']+' 'LOW' '[^']+'\.$/);
    for (const v of [ex.getScaffoldingLevel(2), ex.getScaffoldingLevel(5)]) {
        assert.ok(block.includes(`'${v}' '`), `scaffolding value '${v}' has no label`);
    }
});

test('premise — only the longitudinal record literal carries scaffolding_level', () => {
    const mainAt = RAE.indexOf('analysisRecords.push({');
    const longAt = RAE.indexOf('async exportAnalysisLongitudinal(');
    assert.ok(mainAt !== -1 && longAt > mainAt, 'the record literals are where this test expects them');
    const mainRecord = RAE.slice(mainAt, longAt);
    assert.ok(!/scaffolding_level:/.test(mainRecord), 'analysis_main has no scaffolding_level column');
    const longRecords = RAE.slice(longAt, RAE.indexOf("this.formatExport('analysis_longitudinal'", longAt));
    assert.equal((longRecords.match(/scaffolding_level: this\.getScaffoldingLevel\(/g) || []).length, 2,
        'both longitudinal record shapes (AR sessions and paper weeks) carry it');
});
