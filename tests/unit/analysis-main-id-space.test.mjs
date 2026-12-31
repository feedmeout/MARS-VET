/**
 * analysis_main, the flagship "one row per student" file, joins sessions,
 * stations and surveys in one ID space.
 *
 * The student's id is compared with each session's participantId, which is the
 * S### research pseudonym (la-module always writes spec-format). The Firebase
 * auth uid that getStudents takes from doc.id is a different space and never
 * compares equal, so a join on it would match nothing: condition would fall
 * back to 'UNKNOWN' and the file would come out structurally valid and empty,
 * with nothing to show the export was broken.
 *
 * The demographics come from the T1 questionnaire, not from the students doc,
 * which only ever holds { name, email, uid, role, lastSeen } (student-login.html
 * writes exactly that).
 *
 * No raw uid reaches student_id: anonymizeId refuses a non-spec-format
 * pass-through and returns null, and the test below pins that this stays so.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/analytics/research-analytics-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const LOGIN = read('ar-app/student-login.html');

/**
 * The real exporter in a realm, with the five data sources stubbed. Firestore
 * is never reached — the point under test is how the rows are keyed and
 * joined, not how they are fetched.
 */
function exporter({ sessions = [], events = [], pretests = [], posttests = [],
                    students = [], paperProgress = null, withPseudo = true } = {}) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    if (withPseudo) vm.runInContext(PSEUDO, ctx);
    vm.runInContext(SRC, ctx);

    const ex = ctx.window.ResearchAnalyticsExport;
    assert.ok(ex, 'the exporter instance must exist');
    ex.getStudents = async () => students;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPretestSurveys = async () => pretests;
    ex.getPosttestSurveys = async () => posttests;
    // paperProgress is read straight off Firestore instead of through a
    // get*() seam, so stub the db instead — that keeps the erasure filter,
    // the owner scoping and the doc-id handling inside the code under test.
    // The stub honours where(), because the read MUST be owner-filtered:
    // /paperProgress grants `list` on the document's own teacherUid and rules
    // are not filters, so an unfiltered query is refused outright.
    if (paperProgress) {
        ctx.window.MarsErasure = { keep: (docs) => docs };
        ctx.firebase = { auth: () => ({ currentUser: { uid: 'uid_teacher_1' } }) };
        const snapshot = (rows) => ({ docs: rows.map(d => ({ id: d.id, data: () => d })) });
        ex.db = {
            collection: (name) => {
                const all = name === 'paperProgress' ? paperProgress : [];
                return {
                    get: async () => snapshot(all),
                    where: (field, op, value) => ({
                        get: async () => snapshot(all.filter(d => d[field] === value)),
                    }),
                };
            },
        };
    }
    return { ex, ctx };
}

const rows = async (ex) => JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));

/** A session as la-module writes one. */
const session = (participantId, over = {}) => ({
    sessionId: 'sess_' + participantId + '_' + (over.weekNumber ?? 1),
    participantId,
    startTime: '2026-0' + ((over.weekNumber ?? 1) + 1) + '-01T09:00:00.000Z',
    teamName: 'Team Alpha',
    teamId: 'team_a',
    classId: 'class_a',
    teacherUid: 'uid_teacher_1',
    condition: 'AR_ASYMMETRIC',
    weekNumber: 1,
    scenarioId: 'week-1',
    cefrLevelPerSession: null,
    ...over,
});

/** A T1 questionnaire as research-questionnaire.html writes one. */
const survey = (studentId, timepoint, over = {}) => ({
    id: 'q_' + timepoint + '_' + studentId + '_1',
    studentId,
    teacherUid: 'uid_teacher_1',
    timepoint,
    classId: 'class_a',
    sflcas_1: 3, sflcas_2: 3, sflcas_3: 3, sflcas_4: 3,
    sflcas_5: 3, sflcas_6: 3, sflcas_7: 3, sflcas_8: 3,
    wtc_meaning_1: 4, wtc_meaning_2: 4, wtc_meaning_3: 4, wtc_meaning_4: 4, wtc_meaning_5: 4,
    wtc_form_1: 4, wtc_form_2: 4, wtc_form_3: 4, wtc_form_4: 4, wtc_form_5: 4,
    ...over,
});

const T1 = (id, over) => survey(id, 'T1', {
    age: 16, gender: 'female', l1: 'greek', years_english: 8,
    prior_ar_experience: 1, prior_vr_experience: 0, ...over,
});

test('a student with sessions and both surveys now produces ONE joined row', () => {
    // End to end: the student joins on the S### id; no `students` doc shares
    // that id space.
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S001')],
            pretests: [T1('S001')],
            posttests: [survey('S001', 'T2', { icl_1: 2, icl_2: 2, ecl_1: 1, ecl_2: 1, ecl_3: 1, gcl_1: 5, gcl_2: 5 })],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1, 'exactly one row');
        const r = out[0];
        assert.equal(r.student_id, 'S001');
        assert.equal(r.condition, 'AR_ASYM', 'the arm must resolve, not fall back to UNKNOWN');
        assert.equal(r.medium, 'AR');
        assert.equal(r.mechanism, 'ASYMMETRIC');
        assert.equal(r.age, 16, 'demographics must come from T1');
        assert.equal(r.gender, 'female');
        assert.equal(r.years_english, 8);
        assert.equal(r.prior_ar_experience, 1);
        assert.equal(r.sflcas_total, 3, 'the pre-test must join');
        assert.equal(r.icl_mean, 2, 'and the post-test cognitive load');
    })();
});

test('the OLD join really could not match — demonstrated', () => {
    // uid vs S###, run through the same anonymiser both sides used.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S001')] });
        const uid = 'auth_uid_9f3ba1c7';
        assert.notEqual(ex.anonymizeId(uid), ex.anonymizeId('S001'),
            'the two id spaces cannot be compared — this is the bug');
    })();
});

test('the students collection genuinely has no demographics to join to', () => {
    // Why sourcing them from the students doc was hopeless independently of
    // the join. If student-login starts writing them, the row is worth
    // re-reading.
    // Anchored on the PAYLOAD, not on `.set({`. The fix turned the writer into
    // `.set(payload, { merge: true })` with the object built above it, and an
    // anchor on the call shape reported the writer as missing when only its
    // spelling had changed.
    const at = LOGIN.indexOf('const payload = {');
    assert.notEqual(at, -1, 'the ensure-doc payload must still exist');
    const body = LOGIN.slice(at, LOGIN.indexOf('};', at));
    for (const field of ['gender', 'age', 'cefrLevel', 'yearsEnglish', 'condition', 'classId']) {
        assert.ok(!new RegExp(`\\b${field}\\s*:`).test(body),
            `students docs must not be expected to carry ${field}`);
    }
});

test('analysis_main no longer reads the students collection at all', () => {
    // The structural half of the fix: the row source is the participant id
    // space now. A future edit reintroducing getStudents here would silently
    // restore the empty file.
    const at = SRC.indexOf('async exportAnalysisMain(options = {}) {');
    assert.notEqual(at, -1);
    const body = SRC.slice(at, SRC.indexOf("this.formatExport('analysis_main'", at));
    assert.ok(!/getStudents/.test(body), 'getStudents must not be a source for this view');
    assert.ok(!/student\.studentId/.test(body), 'and the uid must not be a join key');
});

test('a PAPER-arm student with no sessions still gets a row', () => {
    // Enumerating from sessions alone would have dropped a whole condition:
    // the paper arm answers the questionnaires and never opens the AR app.
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_SYMMETRIC' })],
            posttests: [survey('S050', 'T2', { condition: 'PAPER_SYMMETRIC' })],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1);
        assert.equal(out[0].student_id, 'S050');
        assert.equal(out[0].condition, 'PAPER_SYM', 'the arm comes off the questionnaire');
        assert.equal(out[0].medium, 'PAPER');
        // A paper student with no progress log is not a student who attended
        // nothing; they are a student nobody logged. See the M3 tests below for the register that does answer it.
        assert.equal(out[0].sessions_attended, null);
        assert.equal(out[0].attendance_rate, null);
        assert.equal(out[0].attendance_source, 'none');
    })();
});

/**
 * Attendance for the PAPER arm.
 *
 * The paper arm never opens the app, so it never writes a session doc, and
 * analysis_main counted attendance from `sessions` for every row. Every paper
 * student therefore exported sessions_attended = 0 and attendance_rate = 0
 * against the AR classes' week count — a number that reads as "the paper
 * condition never turned up" and would go straight into the models as a
 * covariate. Their register is the teacher's paperProgress log.
 */

/** A paperProgress doc as the hub's Grading pane saves one (owner-keyed id). */
const ppDoc = (weeks, over = {}) => ({
    id: 'uid_teacher_1__class_a',
    classId: 'class_a',
    className: 'Paper Class A',
    teacherUid: 'uid_teacher_1',
    weeks,
    ...over,
});

test('a PAPER student is scored from the teacher progress log', () => {
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_SYMMETRIC' })],
            paperProgress: [ppDoc({
                W1: { S050: { att: true, s1: true, s2: true } },
                W2: { S050: { att: false } },
                W3: { S050: { att: true, s1: true } },
                W4: { S050: { att: true } },
            })],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1);
        assert.equal(out[0].sessions_attended, 3, 'three weeks ticked present');
        assert.equal(out[0].sessions_expected, 4, 'out of the four weeks logged for them');
        assert.equal(out[0].attendance_rate, 0.75);
        assert.equal(out[0].attendance_source, 'paper_log');
    })();
});

test('the denominator is the weeks the student was enrolled for', () => {
    // The grid writes a row per roster member per week, so a student who
    // joined in week 3 simply has no earlier entries. Scoring them against the
    // class total would count weeks that predate them as absences.
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_ASYMMETRIC' }),
                       T1('S051', { condition: 'PAPER_ASYMMETRIC' })],
            paperProgress: [ppDoc({
                W1: { S050: { att: true } },
                W2: { S050: { att: true } },
                W3: { S050: { att: true }, S051: { att: true } },
                W4: { S050: { att: false }, S051: { att: false } },
            })],
        });
        const out = await rows(ex);
        const late = out.find(r => r.student_id === 'S051');
        assert.equal(late.sessions_expected, 2, 'only the weeks they appear in');
        assert.equal(late.sessions_attended, 1);
        assert.equal(late.attendance_rate, 0.5);
    })();
});

test('an AR student is still scored from the sessions, log or no log', () => {
    // The join must not leak across arms: the AR register is unchanged.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { weekNumber: 1, scenarioId: 'week-1' }),
                session('S002', { weekNumber: 1, scenarioId: 'week-1' }),
                session('S002', { weekNumber: 2, scenarioId: 'week-2' }),
            ],
            paperProgress: [ppDoc({ W1: { S001: { att: false } } })],
        });
        const out = await rows(ex);
        const s1 = out.find(r => r.student_id === 'S001');
        assert.equal(s1.medium, 'AR');
        assert.equal(s1.sessions_attended, 1);
        assert.equal(s1.sessions_expected, 2);
        assert.equal(s1.attendance_source, 'sessions',
            'a stray paper-log row must not rewrite an AR row');
    })();
});

test('the log joins on the account code, the same id space as the roster', () => {
    // The hub seeds the grid from member.id — the S###/P_ code — never from a
    // typed name. A name-keyed entry has no participant key and is skipped
    // instead of bucketed under a junk id.
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_SYMMETRIC' })],
            paperProgress: [ppDoc({
                W1: { S050: { att: true }, 'Maria K.': { att: true } },
            })],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1, 'the free-text key must not mint a row');
        assert.equal(out[0].student_id, 'S050');
        assert.equal(out[0].attendance_source, 'paper_log');
    })();
});

test('the log read is owner-scoped, not a collection sweep', () => {
    // /paperProgress grants `list` on the document's own teacherUid, and
    // rules are NOT filters — an unfiltered query that swept in another
    // teacher's class is refused outright, which is how the rule left the
    // export silently empty. Another teacher's doc must be absent from the
    // join AND must not break it.
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_SYMMETRIC' })],
            paperProgress: [
                ppDoc({ W1: { S050: { att: true } }, W2: { S050: { att: true } } }),
                ppDoc({ W1: { S050: { att: false } }, W2: { S050: { att: false } } },
                       { id: 'uid_teacher_2__class_b', teacherUid: 'uid_teacher_2' }),
            ],
        });
        const out = await rows(ex);
        assert.equal(out[0].sessions_attended, 2,
            "the other teacher's rows must not be folded in");
        assert.equal(out[0].sessions_expected, 2);
        const src = SRC.slice(SRC.indexOf('async _getPaperProgressDocs('),
                              SRC.indexOf('async _paperAttendanceByStudent('));
        assert.match(src, /\.where\('teacherUid', '==', uid\)/,
            'the query itself has to carry the owner clause');
    })();
});

test('with no signed-in teacher the log is simply absent', () => {
    // Not a throw, and not somebody else's data: the collection is
    // teacher-only, so an unauthenticated caller has nothing to read.
    return (async () => {
        const { ex, ctx } = exporter({
            pretests: [T1('S050', { condition: 'PAPER_SYMMETRIC' })],
            paperProgress: [ppDoc({ W1: { S050: { att: true } } })],
        });
        ctx.firebase = { auth: () => ({ currentUser: null }) };
        const out = await rows(ex);
        assert.equal(out[0].attendance_source, 'none');
        assert.equal(out[0].attendance_rate, null);
    })();
});

test('paper_progress and the attendance join read the same fetch', () => {
    // One reader, so the table and the join cannot disagree about which docs
    // exist or fail differently when the read is denied.
    const at = SRC.indexOf('async exportPaperProgress(');
    assert.notEqual(at, -1);
    const body = SRC.slice(at, at + 400);
    assert.match(body, /await this\._getPaperProgressDocs\(\)/,
        'exportPaperProgress must go through the shared fetch');
    assert.ok(!/collection\('paperProgress'\)/.test(body),
        'and must not carry a second copy of the query');
    const reader = SRC.indexOf('async _getPaperProgressDocs(');
    const outside = SRC.slice(0, reader) + SRC.slice(SRC.indexOf('\n    }\n', reader));
    assert.ok(!/collection\('paperProgress'\)/.test(outside), 'the shared fetch alone asks for the logs');
});

test('paper_progress carries the writing grade, as the hub export does, and never the note', async () => {
    const { ex } = exporter({ paperProgress: [ppDoc({ W1: {
        S050: { att: true, s1: true, s2: false, grade: '17/20', note: 'Private note' },
        S051: { att: false, s1: false, s2: false, grade: '', note: '' },
    } })] });
    const table = JSON.parse(await ex.exportPaperProgress({ format: 'json' }));
    assert.deepEqual(table.map((r) => r.writing_grade), ['17/20', null]);
    const csv = await ex.exportPaperProgress();
    assert.match(csv.split('\n')[0], /,station2_done,writing_grade,teacher_id$/);
    assert.match(csv.split('\n')[1], /,17\/20,$/);
    assert.doesNotMatch(csv, /Private/);
});

test('station metrics join, because both sides run through anonymizeId', () => {
    // buildStationRecord stores student_id = anonymizeId(session.participantId);
    // the row key is anonymizeId(participantId). Same function, same input.
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S001')],
            events: [
                { sessionId: 'sess_S001_1', eventType: 'writing_submission',
                  data: { locationIndex: 0, wordCount: 120 } },
                { sessionId: 'sess_S001_1', eventType: 'hint_usage', data: { locationIndex: 0 } },
            ],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1);
        assert.equal(out[0].avg_word_count, 120, 'the station aggregate must reach the row');
    })();
});

test('with PseudonymisedIds absent, rows are DROPPED — not cross-joined', () => {
    // GUARANTEE DELIBERATELY CHANGED (a recorded decision), and the test below
    // is the one place the trade is visible, so it is spelled out instead of
    // quietly re-baselined.
    //
    // Without the module anonymizeId returns null. A hash of the id, a 32-bit
    // digest checkable against a class roster of thirty, would let the join
    // work only because the identifier was recoverable.
    //
    // The important part is what null does NOT do. _participantKey feeds the
    // roster Map, and if a null key were bucketed, every unmappable student
    // would collide into one bucket and their surveys would merge — a silent
    // cross-join, far worse than the reversible id. The caller already drops
    // null keys and counts them, so the outcome is "no rows, and a warning
    // naming how many", not "wrong rows".
    return (async () => {
        const { ex } = exporter({
            withPseudo: false,
            sessions: [session('S001')],
            pretests: [T1('S001')],
        });
        const out = await rows(ex);
        assert.equal(out.length, 0, 'nothing may be emitted under an id we cannot map');
    })();
});

test('two unmappable students do NOT merge into one row', () => {
    // The cross-join it must not create. Two distinct participants, both
    // unmappable: if null were used as a bucket key they would share a row and
    // one student's survey would be attached to the other's sessions.
    return (async () => {
        const { ex } = exporter({
            withPseudo: false,
            sessions: [session('S001'), session('S002')],
            pretests: [T1('S001'), T1('S002')],
        });
        const out = await rows(ex);
        assert.equal(out.length, 0, 'dropped, not merged');
    })();
});

test('no raw uid can reach student_id — an earlier fix closed that, and it stays closed', () => {
    // The audit reported a raw-uid leak. It was already fixed; the test pins it
    // instead of claiming it.
    return (async () => {
        const { ex } = exporter({});
        const uid = 'auth_uid_9f3ba1c7';
        const out = ex.anonymizeId(uid);
        // Guarantee unchanged — no raw uid reaches the column. The MECHANISM
        // is that the uid is not replaced by a reversible digest; it is
        // not replaced at all.
        assert.notEqual(out, uid);
        assert.equal(out, null);
    })();
});

test('a session with no participantId is dropped, not emitted', () => {
    // The audit asked for exactly the guard pinned here. A row keyed on
    // nothing is worse than a missing row.
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S001'), session(null), session('')],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1, 'only the keyed session produces a row');
        assert.equal(out[0].student_id, 'S001');
    })();
});

test('condition skips not_assigned instead of burying the real arm', () => {
    // la-module writes 'not_assigned' when ConditionSystem has not resolved
    // one yet. Take the first session with a real condition, not studentSessions[0]
    // unconditionally, which an unlucky first session would hide.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { weekNumber: 1, condition: 'not_assigned' }),
                session('S001', { weekNumber: 2, condition: 'AR_SYMMETRIC' }),
            ],
        });
        const out = await rows(ex);
        assert.equal(out[0].condition, 'AR_SYM');
        assert.equal(out[0].mechanism, 'SYMMETRIC');
    })();
});

test('attendance is measured against the class, not against itself', () => {
    // A rate of the student's attended sessions over the student's own
    // sessions would be 1.0 for anyone with a session and null for everyone
    // else: a constant that reads as data and is not.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { weekNumber: 1, scenarioId: 'week-1' }),
                session('S001', { weekNumber: 2, scenarioId: 'week-2' }),
                session('S001', { weekNumber: 3, scenarioId: 'week-3' }),
                // Classmates establish that the class ran five weeks.
                session('S002', { weekNumber: 4, scenarioId: 'week-4' }),
                session('S002', { weekNumber: 5, scenarioId: 'week-5' }),
            ],
        });
        const out = await rows(ex);
        const s1 = out.find(r => r.student_id === 'S001');
        assert.equal(s1.sessions_expected, 5, 'the class ran five weeks');
        assert.equal(s1.sessions_attended, 3);
        assert.equal(s1.attendance_rate, 0.6);
    })();
});

test('the OLD attendance rate was 1.0 by construction — demonstrated', () => {
    const studentSessions = [{}, {}, {}];
    const attended = studentSessions.filter(s => s.attended !== false).length;
    assert.equal(attended / studentSessions.length, 1,
        'numerator and denominator were the same set');
});

test('two sessions in one week count as one week attended', () => {
    // A mid-lesson reload writes a second session doc. Counting raw sessions
    // would make that student read as twice as present.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { sessionId: 'a', weekNumber: 1, scenarioId: 'week-1' }),
                session('S001', { sessionId: 'b', weekNumber: 1, scenarioId: 'week-1' }),
                session('S002', { weekNumber: 2, scenarioId: 'week-2' }),
            ],
        });
        const out = await rows(ex);
        const s1 = out.find(r => r.student_id === 'S001');
        assert.equal(s1.sessions_attended, 1);
        assert.equal(s1.sessions_expected, 2);
        assert.equal(s1.attendance_rate, 0.5);
    })();
});

test('roster columns come from the most recent session', () => {
    // Sessions arrive localStorage-then-Firestore, so array order carries no
    // meaning — a student who changed team mid-study must not have the older
    // team reported because of fetch order.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { weekNumber: 3, teamId: 'team_late' }),
                session('S001', { weekNumber: 1, teamId: 'team_early' }),
            ],
        });
        const out = await rows(ex);
        assert.equal(out[0].team_id, ex.anonymizeId('team_late'));
    })();
});

test('cefr_level comes from the sessions, not from the students doc', () => {
    // It is not a questionnaire field either; trackCEFRLevelForSession stamps
    // it per session. The most recent one set wins.
    return (async () => {
        const { ex } = exporter({
            sessions: [
                session('S001', { weekNumber: 1, cefrLevelPerSession: 'A2' }),
                session('S001', { weekNumber: 3, cefrLevelPerSession: 'B1' }),
            ],
        });
        const out = await rows(ex);
        assert.equal(out[0].cefr_level, 'B1');
    })();
});

test('school_id is null rather than a hash of undefined', () => {
    // Nothing in the data model carries a school. Emitting anonymizeId(
    // undefined) would be a column that looks populated and is not.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S001')] });
        const out = await rows(ex);
        assert.equal(out[0].school_id, null);
    })();
});

test('a duplicate questionnaire doc does not double the row', () => {
    // An offline retry can leave two docs for one wave (the queued copy
    // re-sets the same id, but a clock skew or a manual re-entry can differ).
    return (async () => {
        const { ex } = exporter({
            pretests: [T1('S001', { age: 16 }), T1('S001', { age: 99 })],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1, 'one student, one row');
        assert.equal(out[0].age, 16, 'first wins — deterministic, not order-of-fetch');
    })();
});

test('the CSV header carries the denominator next to the rate', () => {
    // 0.6 is not interpretable without knowing what it is 0.6 of, and the
    // denominator varies by class.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S001')] });
        const csv = await ex.exportAnalysisMain({ format: 'csv' });
        const header = csv.split('\n')[0].split(',');
        assert.ok(header.includes('attendance_rate'));
        assert.ok(header.includes('sessions_expected'));
        assert.ok(header.includes('sessions_attended'));
    })();
});

test('an empty dataset still exports cleanly', () => {
    return (async () => {
        const { ex } = exporter({});
        const out = await rows(ex);
        assert.deepEqual(out, []);
    })();
});
