/**
 * A teacher's Analysis Dataset carries only her own students' questionnaire
 * rows.
 *
 * Research Export > Analysis Dataset (analytics/teacher-dashboard.html) is
 * offered to every activated teacher. Her sessions are read scoped to her
 * teacherUid, but _getQuestionnaireWave reads `questionnaires` whole
 * (firestore.rules allows any teacher to) and getPaperMicroSurveys reads
 * `paper_micro_surveys` whole. exportAnalysisMain buckets EVERY respondent's
 * studentId, so without a filter her analysis_main_<date>.csv would hold one
 * row per participant in the whole study, and analysis_longitudinal's paper
 * pass would do the same with the micro-surveys.
 *
 * For a non-admin scope, _ownSurveyFilter keeps a survey row only when its
 * participant has a session in her scope or a line in her paper progress log.
 * Class fields are not used: names and device-minted C## ids repeat across
 * teachers.
 *
 * A kiosk micro-survey is keyed on the free-text P_ code (paper-survey.html ->
 * resolveFreeTextStudentId), never on the S### the grid and sessions carry, so
 * the waves' paperStudentId bridge (research-questionnaire.html) carries an
 * owned S### over to its P_ code. Without it the filter would drop her own
 * kiosk rows.
 *
 * An admin's export, the columns, the dedupe, the sessions read and an unscoped
 * (demo) reader are unfiltered.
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

/** The real exporter, with its Firestore getters replaced by fixtures. */
function exporter({ isAdmin, uid = 'teacherA' }) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(read('ar-app/analytics/research-analytics-export.js'), ctx);
    ctx.window.FirebaseService = {
        resolveTeacherScope: async () => ({ uid, isAdmin }),
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    const wave = (tp) => [
        { id: 'q1' + tp, studentId: 'S001', timepoint: tp, gender: 'F', condition: 'AR_ASYMMETRIC' },
        { id: 'q2' + tp, studentId: 'S050', timepoint: tp, gender: 'M', condition: 'PAPER_SYMMETRIC' },
        // A paper student signed in for the questionnaire: the doc carries
        // the bridge to the P_ code her kiosk rows are keyed on.
        { id: 'q3' + tp, studentId: 'S007', paperStudentId: 'P_0a1b2c3d', timepoint: tp,
            gender: 'F', condition: 'PAPER_ASYMMETRIC' },
    ];
    const mine = uid === 'teacherA';
    Object.assign(ex, {
        getSessions: async () => !mine ? [] : [{ sessionId: 's1', participantId: 'S001', classId: 'C01',
            scenarioId: 'tourism-01', condition: 'AR_ASYMMETRIC', startTime: '2026-10-01T09:00:00Z' }],
        getStationMetrics: async () => [],
        getPretestSurveys: async () => wave('T1'),
        getPosttestSurveys: async () => wave('T2'),
        getDelayedSurveys: async () => wave('T3'),
        getPaperMicroSurveys: async () => [
            // The kiosk keys a micro-survey on the free-text P_ code.
            { id: 'm1', studentId: 'P_0a1b2c3d', stationId: 'paper_C02_W2_S1', speakingAmount: 3 },
            { id: 'm2', studentId: 'P_9f8e7d6c', stationId: 'paper_C01_W2_S1', speakingAmount: 4 },
        ],
        // Teacher A's paper class logs S007 in her progress grid.
        _getPaperProgressDocs: async () => !mine ? [] : [{ id: 'teacherA__C02', classId: 'C02',
            weeks: { 2: { S007: { att: true } } } }],
    });
    return ex;
}

const students = (json) => JSON.parse(json).map((r) => r.student_id).sort();

test('a teacher\'s analysis_main holds only her own participants', async () => {
    const ex = exporter({ isAdmin: false });
    const rows = students(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows, ['S001', 'S007'],
        'S050 belongs to another teacher and must not be in her file');
});

test('a teacher\'s analysis_longitudinal paper pass keeps her kiosk rows, not another teacher\'s', async () => {
    const ex = exporter({ isAdmin: false });
    const rows = students(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.ok(rows.includes('P_0a1b2c3d'),
        'her own paper student\'s kiosk row (P_ code, joined via paperStudentId) must stay');
    assert.ok(!rows.includes('P_9f8e7d6c'), 'another teacher\'s micro-survey row leaked in');
});

test('a teacher with no bridge to the P_ code gets no kiosk row for it', async () => {
    const ex = exporter({ isAdmin: false, uid: 'teacherB' });
    const rows = students(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.ok(!rows.includes('P_0a1b2c3d'), 'teacher A\'s kiosk row leaked into teacher B\'s file');
});

test('an admin\'s export is unchanged: every respondent', async () => {
    const ex = exporter({ isAdmin: true });
    const rows = students(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows, ['S001', 'S007', 'S050']);
});
