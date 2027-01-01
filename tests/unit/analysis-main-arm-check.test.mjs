/**
 * analysis_main checks each student's arm and class against the teacher's own
 * records.
 *
 * The research export takes a student's `condition` from their sessions or,
 * failing those, their questionnaires, and the pupil's device stamps both.
 * The arm the teacher chose for the class is kept elsewhere: the hub pins it
 * on the class name in teacherConditions/{uid}.assignments, and the class
 * list in teacherClasses/{uid} ties that name to the C## the sessions and
 * teams carry. Two columns, appended to analysis_main after every existing
 * one, compare the two so a class moved to another arm, or a device holding an
 * old or altered arm, shows up in the file the 2x2 is run on:
 *   - arm_check: match / mismatch / unknown, `condition` against the arm
 *     pinned on the student's class (the class the student's rows name on
 *     the owning teacher's list, newest session first, else the class of the
 *     one team or paper log that lists the student);
 *   - never_joined_class: TRUE when no team's members or captain and no
 *     paper progress log list the student, FALSE when one does, empty when
 *     that cannot be told.
 * Flags only: no row is dropped and no other column changes. Duplicate
 * questionnaires are marked separately (duplicate_waves_* here,
 * duplicate_wave_count in the wave tables).
 *
 * What this file pins, against the real module in a realm over a fake
 * Firestore that applies the read rules (an admin lists everything; a
 * teacher lists her own teams and paper log and reads her own class docs):
 *   1. the 40 existing columns keep their names and order; the two new ones
 *      come last;
 *   2. arm_check per student, an admin's export: match, a changed arm, an
 *      unpinned class, an unresolved arm, a class named by name only, a
 *      paper student found through her team, another teacher's C01;
 *   3. never_joined_class per student, the same export: a member, the
 *      captain, a team that does not list them, a team that is gone;
 *   4. a teacher's export: her own records, her paper log counts as a
 *      class record, and no row is dropped for a mismatch or a flag;
 *   5. what cannot be read is unknown: no database, teams unreadable;
 *   6. CSV and JSON spellings, and the SPSS labels;
 *   7. a student who joined the team before the S### was reserved (consent
 *      given later in the lesson) counts as joined. The team keeps the
 *      provisional id, so the row read never_joined_class TRUE. Fails
 *      without the read of the reservations;
 *   8. a student with lessons in two arms is a mismatch: the row carries the
 *      newest arm, which matched the changed pin, and averages both. Fails
 *      when only the newest arm is compared; case 9 passes either way.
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
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');

// ─── The study, as the hub and the app write it ────────────────────────────

/** A session as la-module writes one. */
const session = (participantId, teacherUid, over = {}) => ({
    sessionId: 'sess_' + participantId, participantId, teacherUid,
    teamId: 'T001', classId: 'C01', className: null, condition: 'AR_ASYMMETRIC',
    weekNumber: 1, scenarioId: 'week-1', startTime: '2026-10-05T09:00:00.000Z', ...over,
});
/** A questionnaire as research-questionnaire.html writes one. */
const wave = (studentId, timepoint, over = {}) => ({
    id: 'q_' + timepoint + '_' + studentId, studentId, timepoint,
    timestamp: '2026-10-01T08:00:00.000Z', sflcas_1: 3, wtc_meaning_1: 4, ...over,
});

function DATA() {
    return {
        teacherClasses: [
            { id: 'teacherA', data: { ownerUid: 'teacherA', classes: [
                { name: 'Class A', specId: 'C01' },
                { name: 'Class P', specId: 'C02' },
                { name: 'Class U', specId: 'C03' },     // never pinned
            ] } },
            // Class ids are minted per device: teacher B's first class is C01 too.
            { id: 'teacherB', data: { ownerUid: 'teacherB', classes: [{ name: 'Class B', specId: 'C01' }] } },
        ],
        teacherConditions: [
            { id: 'teacherA', data: { ownerUid: 'teacherA', assignments: {
                'Class A': { condition: 'AR_ASYMMETRIC', assignedBy: 'a@school.example' },
                'Class P': { condition: 'PAPER_SYMMETRIC' },
            } } },
            { id: 'teacherB', data: { ownerUid: 'teacherB', assignments: { 'Class B': { condition: 'AR_SYMMETRIC' } } } },
        ],
        teams: [
            { id: 'T001', data: { createdBy: 'teacherA', classId: 'C01', captainId: 'S006',
                members: [{ id: 'S001', name: 'n1' }, { id: 'S002', name: 'n2' }, { id: 'S005', name: 'n5' }] } },
            { id: 'T002', data: { createdBy: 'teacherA', classId: 'C02', members: [{ id: 'S010', name: 'n10' }] } },
            { id: 'T101', data: { createdBy: 'teacherB', classId: 'C01', members: [{ id: 'S030', name: 'n30' }] } },
        ],
        // Teacher A's paper class: the log keeps every student it ever listed.
        paperProgress: [{ id: 'teacherA__C02', data: { teacherUid: 'teacherA', classId: 'C02',
            students: ['S010'], weeks: { 1: { S010: { att: true }, S011: { att: true } } } } }],
        sessions: [
            session('S001', 'teacherA'),
            // The device holds another arm than the one the class is pinned to.
            session('S002', 'teacherA', { condition: 'AR_SYMMETRIC' }),
            // An unpinned class; on a team that does not list them.
            session('S003', 'teacherA', { classId: 'C03' }),
            // No arm resolved on the device; the team it names is gone.
            session('S004', 'teacherA', { condition: 'not_assigned', teamId: 'T009' }),
            // No class id from the team blob, only the live session's class name.
            session('S005', 'teacherA', { classId: null, className: 'Class A', teamId: null }),
            // The captain of T001, missing from its members list.
            session('S006', 'teacherA'),
            session('S030', 'teacherB', { teamId: 'T101', condition: 'AR_SYMMETRIC' }),
        ],
        waves: [
            // A paper student: no session, no class typed. Only her own teacher's team can match.
            wave('S010', 'T1', { condition: 'PAPER_SYMMETRIC', classId: '', teacherUid: 'teacherA' }),
            // On teacher A's paper log only, signed in with another arm.
            wave('S011', 'T1', { condition: 'PAPER_ASYMMETRIC', classId: 'Class P', teacherUid: 'teacherA' }),
            // A kiosk answer whose class was mistyped.
            wave('S020', 'T1', { classId: 'Clas P', teacherUid: 'teacherA' }),
        ],
    };
}

const ADMIN = { uid: 'admin1', isAdmin: true };
const TEACHER_A = { uid: 'teacherA', isAdmin: false };

/**
 * Firestore as the rules let each reader see it: an admin lists every
 * collection; a teacher lists teams only by createdBy (hers or 'teacher'),
 * the paper log only by her own teacherUid, and reads her own class docs.
 */
function fakeDb(data, who, { teamsFail = false, idsFail = false } = {}) {
    const refuse = () => Object.assign(new Error('Missing or insufficient permissions.'),
        { code: 'permission-denied' });
    const docOf = (r) => ({ id: r.id, exists: true,
        data: () => JSON.parse(JSON.stringify(r.data)), get: (f) => r.data[f] });
    const listAllowed = (name, filters) => {
        if (who.isAdmin) return true;
        const by = (field, values) => filters.some(([f, , v]) => f === field && values.includes(v));
        if (name === 'teams') return by('createdBy', [who.uid, 'teacher']);
        if (name === 'paperProgress') return by('teacherUid', [who.uid]);
        if (name === 'pseudonymised_ids') return true;
        return false;
    };
    const query = (name, filters) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        get: async () => {
            if (teamsFail && name === 'teams') {
                throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
            }
            if (!listAllowed(name, filters) || (idsFail && name === 'pseudonymised_ids')) throw refuse();
            const rows = (data[name] || []).filter((r) => filters.every(([f, op, v]) =>
                (op === 'in' ? v.includes(r.data[f]) : r.data[f] === v)));
            return { empty: rows.length === 0, size: rows.length, docs: rows.map(docOf) };
        },
        doc: (id) => ({
            get: async () => {
                if (!who.isAdmin && id !== who.uid) throw refuse();
                const r = (data[name] || []).find((x) => x.id === id);
                return r ? docOf(r) : { id, exists: false, data: () => undefined };
            },
        }),
    });
    return { collection: (name) => query(name, []) };
}

/** The real exporter, its Firestore getters given the study as `who` would read it. */
function exporter(who, { data = DATA(), withDb = true, teamsFail = false, idsFail = false } = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
        firebase: {
            firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: { uid: who.uid, isAnonymous: false } }),
        },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(ERASURE, ctx);
    vm.runInContext(RAE, ctx);
    ctx.window.FirebaseService = { resolveTeacherScope: async () => ({ uid: who.uid, isAdmin: who.isAdmin }) };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = withDb ? fakeDb(data, who, { teamsFail, idsFail }) : null;
    // Sessions are read on the teacher's uid; the waves whole, as the
    // questionnaire reader can return them, so _ownSurveyFilter trims them.
    Object.assign(ex, {
        getSessions: async () => data.sessions.filter((s) => who.isAdmin || s.teacherUid === who.uid),
        getStationMetrics: async () => [],
        getPretestSurveys: async () => data.waves.filter((w) => w.timepoint === 'T1'),
        getPosttestSurveys: async () => data.waves.filter((w) => w.timepoint === 'T2'),
        getDelayedSurveys: async () => data.waves.filter((w) => w.timepoint === 'T3'),
    });
    return ex;
}

/** student_id -> [arm_check, never_joined_class], from the JSON export. */
async function checks(ex) {
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    return Object.fromEntries(rows.map((r) => [r.student_id, [r.arm_check, r.never_joined_class]]));
}

// ─── 1. The column contract ────────────────────────────────────────────────

const EXISTING = ['student_id', 'team_id', 'class_id', 'teacher_id', 'school_id', 'condition', 'medium',
    'mechanism', 'gender', 'age', 'cefr_level', 'years_english', 'prior_ar_experience', 'sflcas_total',
    'wtc_total', 'sflcas_total_post', 'wtc_total_post', 'sflcas_change', 'wtc_change', 'icl_mean',
    'ecl_mean', 'gcl_mean', 'sessions_attended', 'sessions_expected', 'attendance_rate',
    'attendance_source', 'avg_word_count', 'avg_turn_balance', 'avg_info_sharing', 'avg_hints_used',
    'avg_professional_vocab_ratio', 'avg_info_sharing_deduped', 'info_sharing_double_counted',
    'sflcas_total_delayed', 'wtc_total_delayed', 'sflcas_change_delayed', 'wtc_change_delayed',
    'duplicate_waves_pre', 'duplicate_waves_post', 'duplicate_waves_delayed'];

test('case 1: the existing columns keep their names and order; the two checks, then the study type, come last', async () => {
    const csv = await exporter(ADMIN).exportAnalysisMain({ format: 'csv' });
    assert.deepEqual(csv.split('\n')[0].split(','), [...EXISTING, 'arm_check', 'never_joined_class', 'study_type']);
});

// ─── 2-3. An admin's export ────────────────────────────────────────────────

test('case 2: arm_check sets each row\'s arm against the arm pinned on its class', async () => {
    const got = await checks(exporter(ADMIN));
    const arm = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v[0]]));
    assert.equal(arm.S001, 'match');
    assert.equal(arm.S002, 'mismatch', 'a device holding another arm than the class pin');
    assert.equal(arm.S003, 'unknown', 'a class with no pin has no arm to compare');
    assert.equal(arm.S004, 'unknown', 'a row whose own arm never resolved');
    assert.equal(arm.S005, 'match', 'the class found by its name on the session');
    assert.equal(arm.S010, 'match', 'a paper student\'s class found through her team');
    assert.equal(arm.S020, 'unknown', 'a mistyped class on no list, and no arm');
    assert.equal(arm.S030, 'match', 'teacher B\'s C01 is her own class, not teacher A\'s');
});

test('case 3: never_joined_class is true only when the class records read list nobody of that id', async () => {
    const got = await checks(exporter(ADMIN));
    const joined = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v[1]]));
    for (const id of ['S001', 'S002', 'S005', 'S010', 'S030']) assert.equal(joined[id], false, id + ' is a member');
    assert.equal(joined.S006, false, 'the captain counts, even missing from the members list');
    assert.equal(joined.S003, true, 'the team the session names exists and does not list them');
    assert.equal(joined.S004, null, 'the team the session names is gone: cannot be told');
    assert.equal(joined.S020, true, 'no team and no log lists the kiosk name');
    // No team lists S011; teacher A's paper log does, and an administrator
    // reads every teacher's.
    assert.equal(joined.S011, false);
});

// ─── 4. A teacher's export ─────────────────────────────────────────────────

test('case 4: a teacher\'s export reads her own records; her paper log is a class record; no row is dropped', async () => {
    const ex = exporter(TEACHER_A);
    const got = await checks(ex);
    assert.deepEqual(Object.keys(got).sort(),
        ['S001', 'S002', 'S003', 'S004', 'S005', 'S006', 'S010', 'S011', 'S020'],
        'every one of her students keeps a row, mismatches and flags included; none of teacher B\'s');
    assert.deepEqual(got.S011, ['mismatch', false], 'on her paper log, signed in with the other paper arm');
    assert.deepEqual(got.S002, ['mismatch', false]);
    assert.deepEqual(got.S003, ['unknown', true]);
    assert.deepEqual(got.S010, ['match', false]);
    // The flags change nothing else in the row.
    const row = JSON.parse(await ex.exportAnalysisMain({ format: 'json' })).find((r) => r.student_id === 'S002');
    assert.equal(row.condition, 'AR_SYM', 'the row keeps the arm its own records carry');
    assert.equal(row.class_id, 'C01');
});

// ─── 5. What cannot be read ────────────────────────────────────────────────

test('case 5: without the records the checks are unknown, never guessed', async () => {
    const none = await checks(exporter(ADMIN, { withDb: false }));
    assert.equal(Object.keys(none).length, 10, 'every student keeps a row');
    for (const [id, [arm, joined]] of Object.entries(none)) {
        assert.equal(arm, 'unknown', id);
        assert.equal(joined, null, id);
    }
    // The teams unreadable: her paper log alone cannot call anyone a
    // non-member, and the arm still comes from the class lists and the log.
    const noTeams = await checks(exporter(TEACHER_A, { teamsFail: true }));
    for (const [id, [, joined]] of Object.entries(noTeams)) assert.equal(joined, null, id);
    assert.equal(noTeams.S002[0], 'mismatch');
    assert.equal(noTeams.S010[0], 'match', 'her class found through the paper log');
});

// ─── 6. Spellings and labels ───────────────────────────────────────────────

test('case 6: CSV writes TRUE/FALSE/blank, JSON booleans and null; SPSS labels both columns', async () => {
    const csv = await exporter(ADMIN).exportAnalysisMain({ format: 'csv' });
    const lines = csv.split('\n');
    const header = lines[0].split(',');
    const tail = (id) => {
        const cells = lines.find((l) => l.startsWith(id + ',')).split(',');
        return cells.slice(header.length - 3, header.length - 1);
    };
    assert.deepEqual(tail('S001'), ['match', 'FALSE']);
    assert.deepEqual(tail('S003'), ['unknown', 'TRUE']);
    assert.deepEqual(tail('S004'), ['unknown', '']);
    const spss = exporter(ADMIN).exportSpssSyntax('analysis_main');
    assert.match(spss, /arm_check "[^"]*match, mismatch or unknown[^"]*"/);
    assert.match(spss, /never_joined_class "Flag: [^"]+"/);
});

// ─── 7. A seat taken before the S### was reserved ──────────────────────────

test('case 7: a member the team still holds under a provisional id has joined the class', async () => {
    const early = () => {
        const data = DATA();
        data.teams[0].data.members.push({ id: 'S001-k3f9x2q', name: 'n40' });
        data.pseudonymised_ids = [
            { id: 'student_S040', data: { entityType: 'student', internalId: 'S001-k3f9x2q', pseudoId: 'S040' } },
            { id: 'student_S003', data: { entityType: 'student', internalId: 'S003', pseudoId: 'S003' } },
        ];
        data.sessions.push(session('S040', 'teacherA'));
        return data;
    };
    for (const who of [ADMIN, TEACHER_A]) {
        const got = await checks(exporter(who, { data: early() }));
        assert.deepEqual(got.S040, ['match', false], 'the reservation links S040 to the seat');
        assert.equal(got.S003[1], true, 'a student no team lists is still flagged');
    }
    // The reservations unreadable: who sits under the provisional id cannot be told.
    const blind = await checks(exporter(ADMIN, { data: early(), idsFail: true }));
    assert.equal(blind.S040[1], null);
    assert.equal(blind.S001[1], null);
});

// ─── 8-9. Lessons in two arms ──────────────────────────────────────────────

test('case 8: lessons in two arms are a mismatch, whatever the pin, and no row is dropped', async () => {
    const data = DATA();
    const before = (id, teacherUid, over) => session(id, teacherUid, { sessionId: 'sess_before_' + id,
        startTime: '2026-09-28T09:00:00.000Z', weekNumber: 0, ...over });
    data.sessions.push(
        before('S001', 'teacherA', { condition: 'AR_SYMMETRIC' }),                     // the class moved; the pin is the new arm
        before('S003', 'teacherA', { classId: 'C03', condition: 'PAPER_SYMMETRIC' }),  // a class with no pin
    );
    const one = JSON.parse(await exporter(ADMIN).exportAnalysisMain({ format: 'json' }));
    for (const who of [ADMIN, TEACHER_A]) {
        const got = await checks(exporter(who, { data }));
        assert.equal(got.S001[0], 'mismatch');
        assert.equal(got.S003[0], 'mismatch');
        assert.equal(got.S005[0], 'match', 'a classmate with lessons in the new arm alone');
        assert.equal(got.S002[0], 'mismatch', 'as before');
    }
    const both = JSON.parse(await exporter(ADMIN, { data }).exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(both.map((r) => r.student_id).sort(), one.map((r) => r.student_id).sort(), 'no row dropped');
    assert.equal(both.find((r) => r.student_id === 'S001').condition, 'AR_ASYM', 'the newest arm, as before');
});

test('case 9: a session with no arm, or outside a lesson, is no second arm', async () => {
    const data = DATA();
    data.sessions.push(
        session('S001', 'teacherA', { sessionId: 'sess_none', condition: 'not_assigned', startTime: '2026-09-28T09:00:00.000Z' }),
        session('S001', null, { sessionId: 'sess_training', condition: 'AR_SYMMETRIC', scenarioId: 'week0-ministry-01', weekNumber: 0 }),
    );
    const rows = JSON.parse(await exporter(ADMIN, { data }).exportAnalysisMain({ format: 'json' }));
    const own = rows.filter((r) => r.student_id === 'S001');
    assert.deepEqual(own.map((r) => r.arm_check), ['match']);
});
