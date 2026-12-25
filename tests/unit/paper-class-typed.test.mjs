/**
 * A class typed at a paper page finds its class in the exports.
 *
 * The kiosk writes the class into the station id with every space and mark as
 * "_", and the exports looked for a class of exactly that name. A class whose
 * name holds a space («Β2 Τουρισμός») was never found, also when it was typed
 * as it stands in the hub: its stations came out as paper_W1_S2, the same id
 * as those of every other such class, and "p 7" was given a student's code.
 * "P 7" and "P7", or "Β2" from a Greek and "B2" from a Latin keyboard, were two
 * classes, and a student who typed the one at the kiosk and the other in the
 * questionnaire was two participants.
 *
 * Fails against the unmodified tree: 4 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

const CLASSES = { 'Β2 Τουρισμός': 'C02', P7: 'C03', 'Γ1/2': 'C04' };

function page(classrooms = CLASSES) {
    const store = new Map([['marsvet_pseudonymised_ids', JSON.stringify({ students: {}, teams: {}, classrooms, schools: {}, teachers: {},
        reverseStudents: {}, reverseTeams: {}, nextStudentNum: 1, nextTeamNum: 1, nextClassroomNum: 9, nextSchoolNum: 1, nextTeacherNum: 1 })]]);
    const ctx = {
        console: { log() {}, warn() {}, error() {}, info() {} }, setTimeout, clearTimeout, navigator: {}, addEventListener() {},
        localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
        document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }, location: { hostname: 'localhost' }
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/data-export.js', 'ar-app/analytics/research-analytics-export.js']) {
        vm.runInContext(repoSource(f), ctx);
    }
    return { ids: ctx.PseudonymisedIds, teacher: ctx.DataExport, research: ctx.ResearchAnalyticsExport };
}

/** The station id the kiosk stamps (js/pages/paper-survey/kiosk.js). */
const station = (typed) => `paper_${typed.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40)}_W1_S2`;

test('a class whose name holds a space keeps its code in both exports', () => {
    const { teacher, research } = page();
    for (const [typed, code] of [['Β2 Τουρισμός', 'C02'], ['β2  τουρισμος', 'C02'], ['P7', 'C03'], ['p 7', 'C03'], ['Γ1/2', 'C04']]) {
        assert.equal(teacher.flattenPaperMicroSurveys([{ stationId: station(typed) }])[0].station_id, `paper_${code}_W1_S2`, typed);
        assert.equal(research._paperStationId(station(typed)), `paper_${code}_W1_S2`, typed);
    }
});

test('letters that look the same on a Greek and a Latin keyboard are one class', () => {
    const { ids, research } = page({ 'B2': 'C05' });
    assert.equal(research._paperStationId(station('Β2')), 'paper_C05_W1_S2');
    const code = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    for (const typed of ['Β2', 'β 2', 'B-2']) assert.equal(ids.resolveFreeTextStudentId(typed, 'ΜΑΡΙΑ'), code, typed);
});

test('the class check finds the class of a typed wave', () => {
    const { research } = page();
    const records = { classes: new Map([['t', { bySpec: new Map(), arms: new Map([['Β2 Τουρισμός', 'PAPER_ASYM']]) }]]), joined: new Map(), members: null };
    const arm = (classId) => research._classCheck(records, 'k', 'PAPER_ASYM', [], [{ teacherUid: 't', classId }]).arm;
    assert.equal(arm('β2 τουρισμός'), 'match');
    assert.equal(arm('Β3'), 'unknown');
});

test('a class nobody has, or one that two names fit, stays blank', () => {
    const { ids, research } = page({ 'A 1': 'C01', 'A-1': 'C02' });
    assert.equal(ids.classroomIdForTyped('A1'), null);
    assert.equal(ids.classroomIdForTyped('Δ4'), null);
    assert.equal(ids.classroomIdForTyped(' - '), null);
    assert.equal(research._paperStationId(station('Δ4')), 'paper_W1_S2');
});

test('the T1, T2 and T3 tables give a typed class the code analysis_main gives it', async () => {
    const { research } = page();
    const answers = ['Β2 Τουρισμός', 'β2 τουρισμος', 'p 7', 'C04', 'Δ4'].map((classId, i) => ({ id: `q${i}`, studentId: `P_0000000${i}`, classId }));
    research.getPretestSurveys = research.getPosttestSurveys = research.getDelayedSurveys = async () => answers;
    for (const table of ['exportPretestSurveys', 'exportPosttestSurveys', 'exportDelayedSurveys']) {
        const rows = JSON.parse(await research[table]({ format: 'json' }));
        assert.deepEqual(rows.map((r) => r.class_id), ['C02', 'C02', 'C03', 'C04', null], table);
    }
});

test('a paper week in analysis_longitudinal carries the class of its stations', async () => {
    const { research } = page();
    const survey = (studentId, typed, s) => ({ id: `${studentId}${s}`, studentId, speakingAmount: 3, teamDiscussed: true,
        stationId: station(typed).replace('_S2', `_S${s}`) });
    research.getSessions = research.getStationMetrics = async () => [];
    research.getPretestSurveys = research.getPosttestSurveys = research.getDelayedSurveys = async () => [];
    research.getPaperMicroSurveys = async () => [
        survey('P_00000001', 'Β2 Τουρισμός', 1), survey('P_00000001', 'β2 τουρισμος', 2),
        survey('P_00000002', 'Δ4', 1),
        survey('P_00000003', 'P7', 1), survey('P_00000003', 'Γ1/2', 2)
    ];
    const rows = JSON.parse(await research.exportAnalysisLongitudinal({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.student_id, r.week_number, r.class_id]),
        [['P_00000001', 1, 'C02'], ['P_00000002', 1, null], ['P_00000003', 1, null]]);
});
