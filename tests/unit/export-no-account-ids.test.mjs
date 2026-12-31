/**
 * No research file holds an account id, an e-mail address or a name.
 *
 * Every table names its people by a code (S###, P_xxxxxxxx, TCH#, T###, C##).
 * The id of a questionnaire answer went out as it is stored,
 * q_<wave>_<teacher's account id>_<student code>, and the id column of the
 * teachers table was the account id itself, so the files that are shared with
 * other researchers held the teachers' account ids. Test 1 failed on that code,
 * test 2 for want of the function.
 *
 *   1. every table of the dashboard's "Download all tables", and every table of
 *      the hub's Admin export, over records as the app writes them, whose
 *      account ids, addresses and names are easy to find in a file;
 *   2. the id that takes the stored one's place is one per answer, the same in
 *      both exports, and an id without an account in it stays as it is.
 *
 * tests/e2e/research-export-copy.spec.mjs looks for the same in the files that
 * a browser downloads.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');

// Account ids as Firebase makes them.
const TEACHER = 'aZ3kQ9xLmN0pRs7TuV2wYb4Cd5E1';
const OTHER = 'bY8jW1vKnM6oPq5SrU3xXc2De7F0';
const STUDENT = 'cX7hV2uJmL5nOp4RqT1yWd9Ef6G3';
const PRIVATE = [TEACHER, OTHER, STUDENT, 'example.test', 'Papadaki', 'Class of Maria', 'Private note'];

const AT = '2027-03-04T09:00:00.000Z';
const answer = (wave, uid, code) => ({
    id: `q_${wave}_${uid || 'none'}_${code}`, timepoint: wave, studentId: code, classId: 'C01', timestamp: AT,
    ...(uid ? { teacherUid: uid } : {}), sflcas_1: 3, wtc_meaning_1: 4, wtc_form_1: 2, age: 16,
});
const DATA = {
    teachers: [
        { id: TEACHER, name: 'Eleni Papadaki', email: 'eleni@example.test', role: 'teacher', activated: true, pseudonymousTeacherId: 'TCH1', pseudonymousSchoolId: 'SCH1' },
        { id: OTHER, name: 'Nikos Papadaki', email: 'nikos@example.test', role: 'teacher', activated: true },   // no code yet
    ],
    teacherClasses: [TEACHER, OTHER].map((uid) => ({ id: uid, ownerUid: uid, classes: [{ name: 'Class of Maria', specId: 'C01', week: 2 }] })),
    teacherConditions: [{ id: TEACHER, ownerUid: TEACHER, assignments: { 'Class of Maria': { condition: 'AR_ASYMMETRIC' } } }],
    teams: [{ id: 'T001', name: 'Team 1', classId: 'C01', createdBy: TEACHER, members: [{ id: 'S001', name: 'Maria Papadaki', email: 'maria@example.test', uid: STUDENT }] }],
    sessions: [{ id: 'sess_1', sessionId: 'sess_1', participantId: 'S001', teacherUid: TEACHER, userId: STUDENT, teamId: 'T001', teamName: 'Team 1',
        classId: 'C01', className: 'Class of Maria', scenarioId: 'hvac-refrigeration-01', role: 'recorder', condition: 'AR_ASYMMETRIC', weekNumber: 1,
        startTime: AT, endTime: AT, attended: true }],
    events: ['location_visit', 'cases_info_sharing', 'writing_submission', 'decision_made'].map((eventType, i) => ({
        id: 'e' + i, eventId: 'e' + i, sessionId: 'sess_1', participantId: 'S001', teacherUid: TEACHER, userId: STUDENT, timestamp: AT, eventType,
        data: { locationIndex: 0, role: 'recorder', submittedBy: STUDENT, userEmail: 'maria@example.test', wordCount: 12, responseText: 'The coil is iced.' } })),
    questionnaires: [answer('T1', TEACHER, 'S001'), answer('T1', OTHER, 'S001'), answer('T2', TEACHER, 'P_1a2b3c4d'),
        answer('T3', null, 'S002'), answer('T1', TEACHER, 'S003-k3f9x2q')],
    paper_micro_surveys: [{ id: 'micro_1', studentId: 'P_1a2b3c4d', stationId: 'paper_C01_W1_S1', teacherUid: TEACHER, timestamp: AT,
        selfSharedInfo: true, speakingAmount: 3, teamDiscussed: true }],
    paperProgress: [TEACHER, OTHER].map((uid) => ({ id: uid + '__C01', teacherUid: uid, classId: 'C01', students: ['P_1a2b3c4d'],
        weeks: { 1: { P_1a2b3c4d: { att: true, s1: true, s2: false, grade: '15', note: 'Private note' } } } })),
    observer_codes: [{ id: TEACHER + '__C01__T001__W1__S1', teacherUid: TEACHER, classId: 'C01', teamId: 'T001', week: 1, station: 1, coder: 'teacher',
        scenarioId: 'hvac-refrigeration-01', condition: 'PAPER_ASYMMETRIC', updatedAt: AT, turns_navigator: 3 }],
    pseudonymised_ids: [{ id: 'student_S003', entityType: 'student', internalId: 'S003-k3f9x2q', pseudoId: 'S003', createdBy: TEACHER },
        { id: 'student_S004', entityType: 'student', internalId: 'Maria Papadaki', pseudoId: 'S004' }],
};

function realm() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {}, module: undefined,
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        firebase: { firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: { uid: 'admin1', isAnonymous: false } }) },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['js/pseudonymised-ids.js', 'js/observer-codes.js', 'analytics/erasure-filter.js', 'analytics/export-seams.js',
        'analytics/research-analytics-export.js', 'analytics/data-export.js']) vm.runInContext(read('ar-app/' + f), ctx);
    const docOf = ({ id, ...d }) => ({ id, exists: true, data: () => structuredClone(d), get: (k) => d[k] });
    const query = (name, filters = [], after = false) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        orderBy() { return this; }, limit() { return this; }, startAfter: () => query(name, filters, true),
        get: async () => {
            const rows = after ? [] : (DATA[name] || []).filter((r) => filters.every(([f, op, v]) => op !== '==' || r[f] === v));
            return { empty: !rows.length, size: rows.length, docs: rows.map(docOf) };
        },
        doc: (id) => ({ get: async () => docOf(DATA[name].find((r) => r.id === id)) }),
    });
    ctx.FirebaseService = { resolveTeacherScope: async () => ({ uid: 'admin1', isAdmin: true }),
        _scopedCollection: async (name) => query(name) };
    ctx.ResearchAnalyticsExport.db = { collection: (name) => query(name) };
    return ctx;
}

test('1. no table of either export holds an account id, an address or a name', async () => {
    const ctx = realm();
    const files = {};
    for (const format of ['json', 'csv']) Object.assign(files, await ctx.ResearchAnalyticsExport.checkedExport(() => ctx.ResearchAnalyticsExport.exportAllTables({ format })));
    const de = ctx.DataExport;
    const codes = new Map([[TEACHER, 'TCH1']]);
    files['the hub\'s bundle'] = de.exportAllTables('json', [{ session: DATA.sessions[0], events: DATA.events }]);
    files['questionnaires.json'] = JSON.stringify(de.flattenQuestionnaires(DATA.questionnaires));
    files['questionnaires.csv'] = de.questionnairesToCSV(DATA.questionnaires);
    files['paper_micro_surveys.csv'] = de.paperMicroSurveysToCSV(DATA.paper_micro_surveys);
    files['paper_progress.csv'] = de.paperProgressToCSV(DATA.paperProgress, codes);
    files['paper_progress.json'] = JSON.stringify(de.flattenPaperProgress(DATA.paperProgress, codes));
    files['id_crosswalk.csv'] = de.idCrosswalkToCSV(DATA.pseudonymised_ids);
    assert.ok(Object.keys(files).length > 30);
    for (const [name, text] of Object.entries(files)) {
        for (const secret of PRIVATE) assert.ok(!text.includes(secret), `${name} holds ${secret}`);
    }
    // Not for want of rows.
    const has = (part, text) => assert.ok(Object.entries(files).some(([n, t]) => n.includes(part) && t.includes(text)), `${part}: ${text}`);
    has('pretest_surveys', 'S001'); has('stations', 'sess_1'); has('analysis_main', 'P_1a2b3c4d'); has('observer_codes', 'T001');
    has('paper_progress', 'TCH1'); has('classes', 'TCH1'); has('teams', 'T001'); has('bundle', 'S001');
});

test('2. a response_id is one per answer, the same in both exports, and says no more than wave and student', async () => {
    const ctx = realm();
    const hub = Array.from(ctx.DataExport.flattenQuestionnaires(DATA.questionnaires), (r) => r.response_id);
    assert.equal(new Set(hub).size, DATA.questionnaires.length, 'two teachers\' answers of one student stay apart');
    assert.match(hub[0], /^q_T1_[0-9a-f]{8}_S001$/);
    assert.match(hub[2], /^q_T2_[0-9a-f]{8}_P_1a2b3c4d$/);
    assert.match(hub[4], /^q_T1_[0-9a-f]{8}_S003-k3f9x2q$/);
    assert.equal(hub[0].split('_')[2], hub[2].split('_')[2], 'one teacher, one code');
    assert.equal(hub[3], 'q_T3_none_S002');
    const ex = ctx.ResearchAnalyticsExport;
    const dashboard = [];
    for (const table of ['exportPretestSurveys', 'exportPosttestSurveys', 'exportDelayedSurveys']) {
        dashboard.push(...JSON.parse(await ex[table]({ format: 'json' })).map((r) => r.response_id));
    }
    assert.ok(dashboard.length >= 4);
    for (const id of dashboard) assert.ok(hub.includes(id), id);
    const teachers = JSON.parse(await ex.exportTeachers({ format: 'json' }));
    assert.equal(teachers.find((t) => t.teacher_id === 'TCH1').id, hub[0].split('_')[2], 'the teachers table says whose the digits are');
    assert.equal(ctx.PseudonymisedIds.responseIdForExport(''), null);
    assert.equal(ctx.PseudonymisedIds.responseIdForExport('q_other'), 'q_other');
    assert.match(ctx.PseudonymisedIds.responseIdForExport(`q_T1_${TEACHER}_someone`), /^q_T1_[0-9a-f]{8}$/, 'a student code of no known form');
});
