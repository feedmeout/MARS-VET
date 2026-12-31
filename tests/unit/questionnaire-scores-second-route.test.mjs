/**
 * The scores of the questionnaire, worked out a second time from the page.
 *
 * Invented answers to the items the page itself shows (SECTIONS, SCALES and
 * DEMOGRAPHICS of js/pages/research-questionnaire/questionnaire.js) go through
 * the real exporters. The test works out every scale from the page's own item
 * list and compares: the three wave tables and analysis_main, and the hub's
 * questionnaires file for the answers as given.
 *
 *   1. every answer of every wave reaches its column, in both exports, with the
 *      number the student chose, and the rules let each item in;
 *   2. every scale is the plain mean of its own items, no more and no fewer:
 *      8 anxiety, 5 + 5 WTC, 2 ICL, 3 ECL, 2 GCL, none of them turned round
 *      (every item is worded in the direction of its scale);
 *   3. a change score is exactly the later mean minus the T1 mean. Rounded to
 *      two decimals, a rise of one point on one of the eight anxiety items read
 *      0.13 and a fall of one point -0.12. Fails on that code, for the anxiety score;
 *      1 and 2 pass either way;
 *   4. the anxiety items go by their true name. The labels of the statistics
 *      file called them the S-FLCAS, a published short form that they are not.
 *      Fails on that code.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(resolve(here, '..', '..', rel), 'utf8');

const PAGE = read('ar-app/js/pages/research-questionnaire/questionnaire.js');
const { SCALES, SECTIONS, DEMOGRAPHICS } = vm.runInNewContext(
    PAGE.slice(PAGE.indexOf('const SCALES = {'), PAGE.indexOf('let lang = localStorage')) +
    ';({ SCALES, SECTIONS, DEMOGRAPHICS })');
const itemsOf = (wave) => SECTIONS.filter((s) => s.waves.includes(wave))
    .flatMap((s) => s.items.map((it) => ({ code: it.code, n: SCALES[s.scale].n })));

/** Invented answers, the same on every run. */
let seed = 7;
const int = (a, b) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return a + Math.floor(seed / 0x80000000 * (b - a + 1));
};
const STUDENTS = Array.from({ length: 40 }, (_, i) => 'S' + String(i + 1).padStart(3, '0'));
const ANSWERS = STUDENTS.flatMap((studentId) => ['T1', 'T2', 'T3'].map((timepoint, w) => ({
    id: `q_${timepoint}_teacherA_${studentId}`, studentId, timepoint, teacherUid: 'teacherA',
    classId: 'C01', condition: 'AR_ASYMMETRIC', timestamp: `2026-1${w}-01T08:00:00.000Z`,
    ...(timepoint === 'T1' ? Object.fromEntries(DEMOGRAPHICS.fields.map((f) => [f.code,
        f.type === 'number' ? int(f.min, f.min + 9) : f.options[int(0, f.options.length - 1)].v])) : {}),
    ...Object.fromEntries(itemsOf(timepoint).map((it) => [it.code, int(1, it.n)])),
})));
const answer = (id, wave) => ANSWERS.find((a) => a.studentId === id && a.timepoint === wave);

/** The mean over the page's items of one scale. */
function mean(id, wave, prefix) {
    const codes = itemsOf(wave).map((it) => it.code).filter((c) => c.startsWith(prefix));
    return codes.reduce((sum, c) => sum + answer(id, wave)[c], 0) / codes.length;
}
/** Equal to the third decimal, which is what the export prints. */
const same = (got, want, what) => assert.ok(typeof got === 'number' && Math.abs(got - want) < 0.00051,
    `${what}: exported ${got}, worked out ${want}`);

function realm() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null }, setTimeout: () => 0, clearTimeout() {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} }, module: undefined,
        firebase: { firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: { uid: 'admin1', isAnonymous: false } }) },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/erasure-filter.js',
        'ar-app/analytics/research-analytics-export.js', 'ar-app/analytics/data-export.js']) vm.runInContext(read(f), ctx);
    ctx.window.FirebaseService = { resolveTeacherScope: async () => ({ uid: 'admin1', isAdmin: true }) };
    const data = { questionnaires: ANSWERS };
    const docOf = ({ id, ...d }) => ({ id, exists: true, data: () => structuredClone(d), get: (k) => d[k] });
    const query = (name, filters = []) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        get: async () => {
            const rows = (data[name] || []).filter((r) => filters.every(([f, op, v]) => op !== '==' || r[f] === v));
            return { empty: !rows.length, size: rows.length, docs: rows.map(docOf) };
        },
        doc: (id) => ({ get: async () => ({ id, exists: false, data: () => undefined }) }),
    });
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = { collection: (name) => query(name) };
    ex.getSessions = async () => [];
    ex.getStationMetrics = async () => [];
    return ctx;
}
const table = async (name) => new Map(JSON.parse(await realm().ResearchAnalyticsExport[name]({ format: 'json' }))
    .map((r) => [r.student_id, r]));
const WAVES = { T1: 'exportPretestSurveys', T2: 'exportPosttestSurveys', T3: 'exportDelayedSurveys' };

test('1. every answer reaches its column in both exports, and the rules let it in', async () => {
    const rules = read('firestore.rules');
    const hub = realm().DataExport.flattenQuestionnaires(ANSWERS);
    for (const [wave, name] of Object.entries(WAVES)) {
        const rows = await table(name);
        const codes = itemsOf(wave).map((it) => it.code)
            .concat(wave === 'T1' ? DEMOGRAPHICS.fields.map((f) => f.code) : []);
        for (const code of codes) assert.ok(rules.includes(`'${code}'`), `${code} is refused by firestore.rules`);
        for (const id of STUDENTS) {
            const raw = hub.find((r) => r.student_id === id && r.timepoint === wave);
            for (const code of codes) {
                assert.equal(rows.get(id)[code], answer(id, wave)[code], `${name} ${id} ${code}`);
                assert.equal(raw[code], answer(id, wave)[code], `questionnaires ${id} ${wave} ${code}`);
            }
        }
    }
});

test('2. every scale is the plain mean of the items the page shows for it', async () => {
    const count = (prefix) => itemsOf('T2').filter((it) => it.code.startsWith(prefix)).length;
    assert.deepEqual(['sflcas_', 'wtc_meaning_', 'wtc_form_', 'icl_', 'ecl_', 'gcl_'].map(count), [8, 5, 5, 2, 3, 2]);
    const SCORES = { sflcas_total: 'sflcas_', wtc_meaning_total: 'wtc_meaning_', wtc_form_total: 'wtc_form_', wtc_total: 'wtc_' };
    const LOAD = { icl_mean: 'icl_', ecl_mean: 'ecl_', gcl_mean: 'gcl_' };
    for (const [wave, name] of Object.entries(WAVES)) {
        const rows = await table(name);
        for (const id of STUDENTS) {
            for (const [column, prefix] of Object.entries(wave === 'T2' ? { ...SCORES, ...LOAD } : SCORES)) {
                same(rows.get(id)[column], mean(id, wave, prefix), `${name} ${id} ${column}`);
            }
        }
    }
    const main = await table('exportAnalysisMain');
    for (const id of STUDENTS) {
        const row = main.get(id);
        for (const [wave, suffix] of [['T1', ''], ['T2', '_post'], ['T3', '_delayed']]) {
            same(row['sflcas_total' + suffix], mean(id, wave, 'sflcas_'), `${id} sflcas_total${suffix}`);
            same(row['wtc_total' + suffix], mean(id, wave, 'wtc_'), `${id} wtc_total${suffix}`);
        }
        for (const [column, prefix] of Object.entries(LOAD)) same(row[column], mean(id, 'T2', prefix), `${id} ${column}`);
    }
});

test('3. a change score is exactly the later mean minus the T1 mean', async () => {
    const main = await table('exportAnalysisMain');
    let rises = 0, falls = 0;
    for (const id of STUDENTS) {
        const row = main.get(id);
        for (const [scale, prefix] of [['sflcas', 'sflcas_'], ['wtc', 'wtc_']]) {
            for (const [wave, suffix] of [['T2', ''], ['T3', '_delayed']]) {
                const want = mean(id, wave, prefix) - mean(id, 'T1', prefix);
                same(row[`${scale}_change${suffix}`], want, `${id} ${scale}_change${suffix}`);
                if (want > 0) rises++;
                if (want < 0) falls++;
            }
        }
    }
    assert.ok(rises && falls, 'the invented answers hold changes in both directions');
});

test('4. the anxiety items are named as eight items of the FLCAS, never as the published short form', async () => {
    const ctx = realm();
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    const { knownGaps, knownDiscontinuities } = ctx.MARSVET_exportSeams();
    const note = knownGaps.find((g) => g.id === 'FLCAS-EIGHT-ITEMS');
    assert.match(note.summary, /eight items from the Foreign Language Classroom Anxiety Scale \(Horwitz, Horwitz and Cope, 1986\)/);
    assert.match(note.summary, /NOT the published short form, the S-FLCAS/);
    assert.match(note.summary, /No item is reversed/);
    assert.match(note.summary, /reliability of the set from the data of the study/);
    const others = JSON.stringify([knownGaps.filter((g) => g !== note), knownDiscontinuities]);
    assert.ok(!others.includes('S-FLCAS'), 'another register entry');
    // Every other mention, in the export and in the docs that describe it, says that the set is not that instrument.
    for (const f of ['ar-app/analytics/research-analytics-export.js', 'ar-app/js/pages/research-questionnaire/questionnaire.js',
        'ar-app/research-questionnaire.html', 'docs/DATA_MODEL.md']) {
        for (const line of read(f).split('\n').filter((l) => l.includes('S-FLCAS'))) assert.match(line, /not the published S-FLCAS/i, f);
    }
});
