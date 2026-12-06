/**
 * The delayed post-test (T3) never reached an analyst.
 *
 * getDelayedSurveys() existed and exportDelayedSurveys() wrote a file, but that
 * file is produced only by exportAllTables(), which NO UI calls — the teacher
 * dashboard's Analysis buttons download analysis_main, analysis_longitudinal
 * and analysis_seams. analysis_main loaded T1 and T2 and stopped.
 *
 * So the retention measure — the whole reason the study has three waves
 * rather than two — was collected from students, stored in Firestore, and then
 * present in no file anyone would open.
 *
 * The four columns are APPENDED, never inserted: formatExport derives the CSV
 * header from Object.keys(records[0]), so putting them beside their T1/T2
 * siblings would shift every column an analyst's existing syntax depends on.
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
const RAE = readFileSync(resolve(repo, 'ar-app/analytics/research-analytics-export.js'), 'utf8');

/** The emitted key list of one exporter, in order. */
function columns(fnName) {
    const i = RAE.indexOf('async ' + fnName);
    assert.notEqual(i, -1, fnName + ' must exist');
    const j = RAE.indexOf('\n    async ', i + 10);
    const seg = RAE.slice(i, j === -1 ? undefined : j);
    const out = [];
    for (const m of seg.matchAll(/^\s{12,20}([a-z_][a-z0-9_]*)\s*[,:]\s/gm)) {
        if (!out.includes(m[1])) out.push(m[1]);
    }
    return out;
}

test('analysis_main loads the delayed wave at all', () => {
    const i = RAE.indexOf('async exportAnalysisMain');
    const seg = RAE.slice(i, RAE.indexOf('\n    async ', i + 10));
    assert.match(seg, /await this\.getDelayedSurveys\(options\)/,
        'the getter existed; nothing called it from here');
    assert.match(seg, /\['delayed', delayeds\]/, 'and it must be bucketed per student');
    assert.match(seg, /delayed: null/, 'the roster shape carries the slot');
});

test('the four T3 columns are emitted', () => {
    const cols = columns('exportAnalysisMain');
    for (const c of ['sflcas_total_delayed', 'wtc_total_delayed',
                     'sflcas_change_delayed', 'wtc_change_delayed']) {
        assert.ok(cols.includes(c), `analysis_main must emit ${c}`);
    }
});

test('every pre-existing column keeps its position', () => {
    // THE CONTRACT. formatExport builds the header from Object.keys of the
    // first record, so an inserted column silently renumbers an analyst's
    // syntax. The four new ones must all be at the END.
    const cols = columns('exportAnalysisMain');
    const BEFORE = [
        'student_id', 'team_id', 'class_id', 'teacher_id', 'school_id',
        'condition', 'medium', 'mechanism', 'gender', 'age', 'cefr_level',
        'years_english', 'prior_ar_experience', 'sflcas_total', 'wtc_total',
        'sflcas_total_post', 'wtc_total_post', 'sflcas_change', 'wtc_change',
        'icl_mean', 'ecl_mean', 'gcl_mean', 'sessions_attended',
        'sessions_expected', 'attendance_rate', 'attendance_source',
        'avg_word_count', 'avg_turn_balance', 'avg_info_sharing',
        'avg_hints_used', 'avg_professional_vocab_ratio',
        'avg_info_sharing_deduped', 'info_sharing_double_counted',
    ];
    assert.deepEqual(cols.slice(0, BEFORE.length), BEFORE,
        'the pre-existing header must be byte-identical, in order');
    const T3 = ['sflcas_total_delayed', 'wtc_total_delayed',
                'sflcas_change_delayed', 'wtc_change_delayed'];
    assert.deepEqual(cols.slice(BEFORE.length, BEFORE.length + T3.length), T3,
        'the T3 block comes next, in order');
    // Deliberately NOT an exact tail match: the contract is that columns are
    // APPENDED, so a later row adding more must not fail the test. What it must
    // not do is re-emit an earlier name further down, which would give an
    // analyst two columns of the same title.
    assert.equal(new Set(cols).size, cols.length, 'no column name appears twice');
});

test('retention is measured against T1, not against T2', () => {
    const i = RAE.indexOf('const flcasChangeDelayed');
    assert.notEqual(i, -1);
    const seg = RAE.slice(i, i + 700);
    assert.match(seg, /delayedScore\.sflcas_total - preScore\.sflcas_total/,
        'T3 minus T1 — what survived from baseline');
    assert.match(seg, /delayedScore\.wtc_total - preScore\.wtc_total/);
    assert.ok(!/delayedScore\.\w+ - postScore\./.test(seg),
        'differencing from T2 answers a different question');
});

test('a missing T3 is empty, never zero', () => {
    // A student who did not sit the delayed wave must not look like a student
    // whose score did not move.
    const i = RAE.indexOf('const delayedScore');
    const seg = RAE.slice(i, i + 900);
    assert.match(seg, /delayed \? this\._scoreWave\(delayed\) : null/);
    assert.match(seg, /preScore && delayedScore &&/,
        'both waves required before a change score is computed');
    assert.match(seg, /: null;/);
    const main = RAE.slice(RAE.indexOf('sflcas_total_delayed:'), RAE.indexOf('sflcas_total_delayed:') + 200);
    assert.match(main, /delayedScore \? delayedScore\.sflcas_total : null/);
});

test('analysis_longitudinal is deliberately untouched', () => {
    // It is a per-WEEK table; a single delayed wave has no week to sit in.
    const cols = columns('exportAnalysisLongitudinal');
    assert.ok(!cols.some((c) => c.endsWith('_delayed')),
        'the retention wave belongs in the per-student table only');
});

test('the new columns are documented in the SPSS labels', () => {
    // An exported column nobody can interpret is not an exported column.
    for (const c of ['sflcas_total_delayed', 'wtc_total_delayed',
                     'sflcas_change_delayed', 'wtc_change_delayed']) {
        assert.match(RAE, new RegExp(c + ": '[^']+'"), `${c} needs a label`);
    }
    assert.match(RAE, /sflcas_change_delayed: 'S-FLCAS change, T3 minus T1 \(retention\)'/,
        'and the label must state which baseline it is against');
});
