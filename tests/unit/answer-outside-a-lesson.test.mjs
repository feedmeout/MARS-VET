/**
 * A questionnaire answered outside a live lesson joins its student's row.
 *
 * research-questionnaire.html knows a signed-in student's teacher from the
 * live lesson the device joined. A student on paper never joins one, and a
 * pre-test comes before the first lesson, so those answers carry no
 * teacherUid; a student on paper leaves the class blank as well, or types its
 * name, which the identity hint asks for (case 5). analysis_main
 * joins per teacher and gave each of them a second row: the scores alone, no
 * teacher, no attendance, never_joined_class TRUE. _withOwner now gives such an
 * answer to the one teacher whose answers, sessions, teams or paper log hold the
 * S###.
 *
 * Without the fix (`return this._withOwner(...)` in _readWave) cases 1, 2 and 4
 * fail; case 3, where nobody or more than one teacher holds the code, passes
 * either way and keeps the join from guessing. Case 5 fails when only a blank
 * class takes the class that lists the student: class_id was then empty for
 * every student on paper who had typed the class. Cases 6 and 7 are the training
 * mission played before the first lesson, whose session names no teacher either:
 * without _ownedSessions the student has two rows and the team a row for week 0;
 * case 8, a code nobody holds, passes either way.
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

const session = (participantId, teacherUid, over = {}) => ({
    sessionId: `sess_${participantId}_${teacherUid}`, participantId, teacherUid,
    teamId: 'T001', classId: 'C01', condition: 'AR_ASYMMETRIC', weekNumber: 1,
    scenarioId: 'hvac-refrigeration-01', startTime: '2026-10-05T09:00:00.000Z', ...over,
});
/** An answer as research-questionnaire.html writes it with no lesson on the device. */
const answer = (studentId, timepoint, over = {}) => ({
    id: `q_${timepoint}_none_${studentId}`, studentId, timepoint, classId: '',
    condition: 'PAPER_ASYMMETRIC', timestamp: '2026-10-01T08:00:00.000Z',
    ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`sflcas_${i + 1}`, 3])), ...over,
});

const DATA = () => ({
    teacherClasses: [{ id: 'teacherA', classes: [{ name: 'Class A', specId: 'C01' }, { name: 'Class P', specId: 'C02' }] }],
    teacherConditions: [{ id: 'teacherA', assignments: {
        'Class A': { condition: 'AR_ASYMMETRIC' }, 'Class P': { condition: 'PAPER_ASYMMETRIC' } } }],
    teams: [
        { id: 'T001', createdBy: 'teacherA', classId: 'C01', members: [{ id: 'S001' }] },
        { id: 'T002', createdBy: 'teacherA', classId: 'C02', members: [{ id: 'S010' }, { id: 'S040' }] },
        { id: 'T003', createdBy: 'teacherA', classId: 'C01', members: [{ id: 'S020' }] },
        { id: 'T103', createdBy: 'teacherB', classId: 'C01', members: [{ id: 'S020' }] },
    ],
    paperProgress: [],
    sessions: [session('S001', 'teacherA')],
    questionnaires: [
        answer('S001', 'T1', { classId: 'C01', condition: 'AR_ASYMMETRIC' }),
        answer('S001', 'T2', { classId: 'C01', condition: 'AR_ASYMMETRIC', sflcas_1: 5 }),
        answer('S010', 'T1'),
        answer('S020', 'T1', { classId: 'C01' }),     // in a team of two teachers
        answer('S030', 'T1'),                          // in nobody's list
        answer('S040', 'T1', { id: 'q_T1_teacherB_S040', teacherUid: 'teacherB' }),
        answer('S040', 'T1'),                          // another teacher has an answer of theirs
        answer('P_11223344', 'T1'),                    // a kiosk code can repeat across teachers
    ],
});

/** The real exporter over an in-memory Firestore, read by an admin. */
function exporter(data = DATA()) {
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
        'ar-app/analytics/research-analytics-export.js']) vm.runInContext(read(f), ctx);
    ctx.window.FirebaseService = { resolveTeacherScope: async () => ({ uid: 'admin1', isAdmin: true }) };
    const docOf = ({ id, ...d }) => ({ id, exists: true, data: () => structuredClone(d), get: (k) => d[k] });
    const query = (name, filters = []) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        get: async () => {
            const rows = (data[name] || []).filter((r) => filters.every(([f, op, v]) => op !== '==' || r[f] === v));
            return { empty: !rows.length, size: rows.length, docs: rows.map(docOf) };
        },
        doc: (id) => ({ get: async () => {
            const r = (data[name] || []).find((x) => x.id === id);
            return r ? docOf(r) : { id, exists: false, data: () => undefined };
        } }),
    });
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = { collection: (name) => query(name) };
    ex.getSessions = async () => data.sessions;
    ex.getStationMetrics = async () => [];
    return ex;
}
const rowsOf = async (ex, id) => JSON.parse(await ex.exportAnalysisMain({ format: 'json' })).filter((r) => r.student_id === id);

test('case 1: a pre-test before the first lesson stands in the student\'s one row', async () => {
    const rows = await rowsOf(exporter(), 'S001');
    assert.equal(rows.length, 1, 'one row per student');
    assert.equal(rows[0].team_id, 'T001');
    assert.equal(rows[0].sflcas_total, 3);
    assert.equal(rows[0].sflcas_change, 0.25);
    assert.equal(rows[0].never_joined_class, false);
    assert.equal(rows[0].arm_check, 'match');
});

test('case 2: a student on paper reads as a member of their class', async () => {
    const [row, ...more] = await rowsOf(exporter(), 'S010');
    assert.equal(more.length, 0);
    assert.equal(row.class_id, 'C02');
    assert.equal(row.never_joined_class, false);
    assert.equal(row.arm_check, 'match');
});

test('case 3: a code held by two teachers, by none, or typed at a kiosk is left as written', async () => {
    const ex = exporter();
    const waves = await ex.getPretestSurveys();
    for (const id of ['S020', 'S030', 'P_11223344']) {
        assert.equal(waves.find((r) => r.studentId === id).teacherUid, undefined, id);
    }
    assert.deepEqual(Array.from(waves).filter((r) => r.studentId === 'S040').map((r) => r.teacherUid), ['teacherB', undefined]);
});

test('case 4: an answer in a lesson and one outside it count as one student\'s two answers', async () => {
    const data = DATA();
    data.questionnaires.push(answer('S001', 'T1', { id: 'q_T1_teacherA_S001', teacherUid: 'teacherA',
        timestamp: '2026-10-05T09:10:00.000Z', sflcas_1: 5 }));
    const own = (await exporter(data).getPretestSurveys()).filter((r) => r.studentId === 'S001');
    assert.equal(own.length, 1);
    assert.equal(own[0].duplicate_wave_count, 2);
    assert.equal(own[0].sflcas_1, 3, 'the first answer is the one kept');
});

test('case 5: a class typed in words takes the C## of the class that lists the student', async () => {
    const data = DATA();
    data.questionnaires.find((q) => q.studentId === 'S010').classId = 'class p';
    data.questionnaires.find((q) => q.studentId === 'S001').classId = 'C07';
    const ex = exporter(data);
    const [row] = await rowsOf(ex, 'S010');
    assert.equal(row.class_id, 'C02');
    assert.equal(row.arm_check, 'match');
    const waves = await ex.getPretestSurveys();
    assert.equal(waves.find((r) => r.studentId === 'S001').classId, 'C07', 'a real class id is left as written');
});

/** The training mission as a phone writes it in the waiting room, before it has joined a lesson. */
const training = (participantId, over = {}) => session(participantId, null, {
    sessionId: `sess_training_${participantId}`, weekNumber: 0, scenarioId: 'week0-ministry-01', condition: 'AR_SYMMETRIC',
    startTime: '2026-10-05T08:40:00.000Z', ...over });

test('case 6: training before the first lesson gives the student no second row and no lesson attended', async () => {
    for (const startTime of ['2026-10-05T08:40:00.000Z', '2026-10-06T18:00:00.000Z']) {
        const data = DATA();
        data.sessions.push(training('S001', { startTime }));
        const ex = exporter(data);
        ex.getStationMetrics = async () => data.sessions.map((s) => ({
            participantKey: ex._participantKey(s.participantId, s.teacherUid), word_count: s.weekNumber ? 40 : 8 }));
        const [row, ...more] = await rowsOf(ex, 'S001');
        assert.equal(more.length, 0, 'one row per student');
        assert.equal(row.sflcas_total, 3);
        assert.equal(row.condition, 'AR_ASYM', 'the arm is the lesson\'s, also when the training was later');
        assert.equal(row.arm_check, 'match');
        assert.equal(row.avg_word_count, 40);
        assert.equal(row.sessions_attended, 1);
        assert.equal(row.sessions_expected, 1);
    }
});

test('case 7: training before the first lesson is no week of the team in the manipulation check', async () => {
    const data = DATA();
    data.sessions.push(training('S001'));
    const ex = exporter(data);
    ex.getEvents = async () => [];
    const rows = JSON.parse(await ex.exportManipulationCheck({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.team_id, r.week_number, r.t2_responses]), [['T001', 1, 1]]);
});

test('case 8: a training session of a code that nobody holds keeps its row', async () => {
    const data = DATA();
    data.sessions.push(training('S050', { teamId: 'T009' }));
    const [row, ...more] = await rowsOf(exporter(data), 'S050');
    assert.equal(more.length, 0);
    assert.equal(row.sessions_attended, 1);
});
