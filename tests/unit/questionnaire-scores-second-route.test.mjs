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
 *   2. every scale is the mean of its own items, no more and no fewer:
 *      8 anxiety, 5 + 5 WTC, 2 ICL, 3 ECL, 2 GCL. Only the items that the page
 *      marks as `reversed` are turned round, the two positive anxiety items.
 *      Fails where the export turns round other items than the page marks;
 *   3. a change score is exactly the later mean minus the T1 mean. Rounded to
 *      two decimals, a rise of one point on one of the eight anxiety items read
 *      0.13 and a fall of one point -0.12. Fails on that code, for the anxiety score;
 *      1 and 2 pass either way;
 *   4. the anxiety items are the published S-FLCAS: the fourth and the fifth
 *      are the positive ones, the score runs from least to most anxious, and the
 *      labels, the register and the docs say so. Fails on the code before it.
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
    .flatMap((s) => s.items.map((it) => ({ code: it.code, n: SCALES[s.scale].n, reversed: !!it.reversed })));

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

/** The mean over the page's items of one scale, with its reversed items turned round. */
function mean(id, wave, prefix) {
    const items = itemsOf(wave).filter((it) => it.code.startsWith(prefix));
    const given = (it) => answer(id, wave)[it.code];
    return items.reduce((sum, it) => sum + (it.reversed ? it.n + 1 - given(it) : given(it)), 0) / items.length;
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

test('2. every scale is the mean of the items the page shows for it, its positive items turned round', async () => {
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

test('4. the anxiety items are the published S-FLCAS, scored in its direction', async () => {
    const ctx = realm();
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    const items = SECTIONS.find((s) => s.id === 'sflcas').items;
    assert.equal(items.map((it) => it.code).join(), [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `sflcas_${i}`).join());
    assert.equal(items.filter((it) => it.reversed).map((it) => it.code).join(), 'sflcas_4,sflcas_5');
    assert.match(items[3].el + items[3].en, /^Δεν ανησυχώ .*don’t worry/);
    assert.match(items[4].el + items[4].en, /^Νιώθω αυτοπεποίθηση .*feel confident/);
    assert.match(items[7].el + items[7].en, /^Ντρέπομαι .*volunteer answers/);

    // Worked out by hand.
    const score = (answers) => ctx.ResearchAnalyticsExport._scoreWave(
        Object.fromEntries(answers.map((v, i) => [`sflcas_${i + 1}`, v]))).sflcas_total;
    assert.equal(score([5, 5, 5, 1, 1, 5, 5, 5]), 5, 'the most anxious answers');
    assert.equal(score([1, 1, 1, 5, 5, 1, 1, 1]), 1, 'the least anxious answers');
    assert.equal(score([5, 5, 5, 5, 5, 5, 5, 5]), 4, 'the same number on every item');
    assert.equal(score([2, 2, 2, null, undefined, 2, 2, 2]), 2, 'an item without an answer is left out');

    const { knownGaps, knownDiscontinuities } = ctx.MARSVET_exportSeams();
    assert.ok(!knownGaps.some((g) => g.id.includes('FLCAS')), 'no gap says any longer that the set is another one');
    const note = knownDiscontinuities.find((d) => d.id === 'SFLCAS-PUBLISHED-ITEMS');
    assert.match(note.summary, /published short form, the S-FLCAS \(Botes et al\., 2022/);
    assert.match(note.summary, /an answer x counts as 6 - x/);
    assert.match(note.notFolded, /reverse sflcas_4 and sflcas_5 before working out a reliability/);
    assert.equal(ctx.ResearchAnalyticsExport.exportSpssSyntax().match(/S-FLCAS, mean of 8 items with 4 and 5 reversed/g).length, 3);
    for (const f of ['ar-app/analytics/research-analytics-export.js', 'ar-app/js/pages/research-questionnaire/questionnaire.js',
        'ar-app/research-questionnaire.html', 'docs/DATA_MODEL.md', 'docs/architecture/06-research-analytics.md']) {
        assert.doesNotMatch(read(f), /not the published S-FLCAS|FLCAS-EIGHT-ITEMS/i, f);
    }
});
