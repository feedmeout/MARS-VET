/**
 * Follow the same session through the station and session exports.
 * A measured zero belongs in a numeric column. Missing data stays empty.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd, loadFn, loadMethod, repoSource } from './source.mjs';

const start = '2026-10-12T08:00:00.000Z';
const session = (over = {}) => ({
    sessionId: 'session_1', participantId: 'S001', teamId: 'T001', classId: 'C001',
    scenarioId: 'hvac-refrigeration-01', teacherUid: 'teacher', role: 'recorder',
    weekNumber: 1, startTime: start, condition: 'AR_ASYMMETRIC', ...over
});
const event = (eventType, data = {}, ms = 0, sessionId = 'session_1') => ({
    eventType, sessionId, timestamp: new Date(Date.parse(start) + ms).toISOString(),
    data: { locationIndex: 0, ...data }
});

function exportsFor(sessions = [], events = []) {
    const win = loadUmd([
        'ar-app/js/shared/mv-core.js', 'ar-app/js/research-config.js', 'ar-app/js/pseudonymised-ids.js',
        'ar-app/js/contribution-types.js', 'ar-app/analytics/erasure-filter.js',
        'ar-app/analytics/study-windows.js', 'ar-app/analytics/report-credit.js',
        'ar-app/analytics/data-export.js', 'ar-app/analytics/research-analytics-export.js'
    ], { localStorage: { getItem: () => null }, console: { log() {}, warn() {}, error() {} } });
    const ex = win.ResearchAnalyticsExport;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPaperMicroSurveys = async () => [];
    ex.getPretestSurveys = async () => [];
    ex.getPosttestSurveys = async () => [];
    ex.getDelayedSurveys = async () => [];
    return { ex, de: win.DataExport, win };
}

test('the first input in 300 ms exports as zero whole seconds, distinct from no input', async () => {
    const events = [event('location_visit')];
    const track = loadMethod(repoSource('ar-app/analytics/la-module.js'), 'trackTimeToFirstInput');
    track.call({ isActive: true, logEvent: (type, data) => events.push(event(type, data, 300)) }, 0, 300, 'report');
    assert.equal(events[1].data.timeToFirstInputSec, 0);
    const { ex } = exportsFor([session()], events);
    const first = async () => JSON.parse(await ex.exportStations({ format: 'json' }))[0].time_to_first_input_sec;
    assert.equal(await first(), 0);
    const [header, values] = (await ex.exportStations()).split('\n');
    assert.equal(values.split(',')[header.split(',').indexOf('time_to_first_input_sec')], '0');
    delete events[1].data.timeToFirstInputSec;
    assert.equal(await first(), 0.3);
    events.pop();
    assert.equal(await first(), null);
    const paper = session({ condition: 'PAPER_ASYMMETRIC' });
    assert.equal(ex.buildStationRecord(paper, 1, [event('time_to_first_input', { timeToFirstInputSec: 0 })])
        .time_to_first_input_sec, null);
});

test('returning to an unfinished station adds that visit without the time away', async () => {
    const events = [
        event('location_visit'), event('location_duration', { durationSeconds: 240 }, 240000),
        event('location_visit', { locationIndex: 1 }, 240001),
        event('location_duration', { locationIndex: 1, durationSeconds: 180 }, 420000),
        event('location_visit', {}, 420001), event('location_duration', { durationSeconds: 120 }, 540000)
    ];
    const { ex } = exportsFor([session()], events);
    const read = async () => JSON.parse(await ex.exportStations({ format: 'json' }));
    const rows = await read();
    assert.equal(rows[0].station_duration_sec, 360);
    assert.equal(rows[0].station_end_time, ex.formatDateTime(events[5].timestamp));
    assert.equal(rows[1].station_duration_sec, 180);
    // The clock persists when the app renders the same station again.
    events.push(event('location_duration', { durationSeconds: 180 }, 600000));
    assert.equal((await read())[0].station_duration_sec, 420);
    const onlyExit = ex.buildStationRecord(session(), 1, [events[1]]);
    assert.equal(onlyExit.station_start_time, ex.formatDateTime(start));
    assert.equal(onlyExit.station_end_time, ex.formatDateTime(events[1].timestamp));
    const empty = ex.buildStationRecord(session(), 1, [event('location_visit')]);
    assert.equal(empty.station_duration_sec, null);
    const quick = ex.buildStationRecord(session(), 1, [event('location_visit'), event('hotspot_tap', {}, 245)]);
    assert.equal(quick.station_duration_sec, 0);
    assert.equal(quick.station_end_time, quick.station_start_time);
});

// The two times carry no zone mark. The register that ships with every export
// says which zone they are in. Fails against the tree without that sentence.
test('a station\'s times are UTC, and the register of the export says so', () => {
    const { ex } = exportsFor();
    const row = ex.buildStationRecord(session(), 1, [event('location_visit')]);
    assert.equal(row.station_start_time, '2026-10-12 08:00:00', '11:00 in Athens');
    const { knownDiscontinuities } = loadUmd('ar-app/analytics/export-seams.js').MARSVET_exportSeams();
    const { detection } = knownDiscontinuities.find((d) => d.id === 'ATHENS-STUDY-DAYS');
    for (const column of ['station_start_time', 'station_end_time', 'coded_at']) assert.ok(detection.includes(column), column);
    assert.match(detection, /are UTC times without a zone mark/);
});

test('longitudinal totals and flags require an observed AR station', async () => {
    const row = async (condition, events) => {
        const { ex } = exportsFor([session({ condition })], events);
        const data = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }))[0];
        return [data.info_sharing_events, data.hints_used, data.consensus_reached,
            data.info_sharing_events_deduped, data.info_sharing_double_counted];
    };
    const station = [event('location_visit')];
    const empty = [null, null, null, null, null];
    assert.deepEqual(await row('not_assigned', station), empty);
    assert.deepEqual(await row('PAPER_SYMMETRIC', station), empty);
    assert.deepEqual(await row('AR_ASYMMETRIC', [{ eventType: 'session_start', sessionId: 'session_1', data: {} }]), empty);
    assert.deepEqual(await row('AR_SYMMETRIC', station), [0, 0, false, 0, false]);
    assert.deepEqual(await row('AR_ASYMMETRIC', [...station, event('cases_info_sharing'), event('hint_usage'),
        event('writing_submission', { wordCount: 30 })]), [1, 1, true, 1, false]);
});

test('a kiosk week keeps its code and takes the paper arm from an explicit questionnaire link', async () => {
    const { ex } = exportsFor();
    const paperStudentId = 'P_2cf604fa';
    const wave = { studentId: 'S002', teacherUid: 'teacher', paperStudentId, condition: 'PAPER_SYMMETRIC' };
    const station = { studentId: paperStudentId, teacherUid: 'teacher', stationId: 'paper_C01_W3_S1',
        speakingAmount: 4, teamDiscussed: false };
    ex.getPaperMicroSurveys = async () => [station];
    const read = async () => JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }))[0];
    ex.getPretestSurveys = async () => [wave];
    const row = await read();
    assert.equal(row.student_id, paperStudentId);
    assert.equal(row.condition, 'PAPER_SYM');
    assert.equal(row.medium, 'PAPER');
    assert.equal(row.mechanism, 'SYMMETRIC');
    assert.equal(row.speaking_amount, 4);
    assert.equal(row.team_discussed, false);
    ex.getPretestSurveys = async () => [{ ...wave, teacherUid: 'other' }];
    assert.equal((await read()).condition, 'UNKNOWN');
    ex.getDelayedSurveys = async () => [wave];
    assert.equal((await read()).condition, 'PAPER_SYM');
    ex.getPosttestSurveys = async () => [{ ...wave, studentId: 'S003', condition: 'PAPER_ASYMMETRIC' }];
    assert.equal((await read()).condition, 'UNKNOWN');
    ex.getDelayedSurveys = async () => [];
    ex.getPosttestSurveys = async () => [{ ...wave, paperStudentId: undefined }];
    assert.equal((await read()).condition, 'UNKNOWN');
});

test('attendance uses the class on the row on both sides of the fraction', async () => {
    const { ex } = exportsFor([
        session({ classId: 'C01' }),
        session({ classId: 'C02', sessionId: 's2', weekNumber: 2, startTime: '2026-10-19T08:00:00Z' }),
        session({ classId: 'C02', sessionId: 's3', weekNumber: 2, startTime: '2026-10-19T08:05:00Z' })
    ]);
    const row = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }))[0];
    assert.equal(row.class_id, 'C02');
    assert.equal(row.attendance_rate, 1);
    assert.equal(row.sessions_expected, 1);
    assert.equal(row.sessions_attended, 1);
});

test('a live join code changes each lesson and cannot supply a class attendance denominator', async () => {
    const { ex } = exportsFor([
        session({ classId: null, classCode: '182340' }),
        session({ classId: null, classCode: '675321', sessionId: 's2', participantId: 'S002', weekNumber: 2 })
    ]);
    const row = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }))[0];
    assert.equal(row.sessions_expected, 2);
    assert.equal(row.attendance_rate, 0.5);
});

test('Athens midnight selects the same day for a study, a session and its log in both seasons', async () => {
    for (const [at, day] of [
        ['2026-07-12T21:00:00.000Z', '2026-07-13'],
        ['2026-12-13T22:00:00.000Z', '2026-12-14'],
        ['2026-03-29T21:00:00.000Z', '2026-03-30'],
        ['2026-10-25T22:00:00.000Z', '2026-10-26']
    ]) {
        const s = session({ startTime: at });
        const { win, de, ex } = exportsFor([s]);
        const sw = win.MARSVET_StudyWindows;
        const window = { id: 'one-day', from: day, to: day };
        assert.equal(sw.inWindow(window, at), true);
        assert.equal(sw.inWindow(window, Date.parse(at) - 1), false);
        assert.equal(sw.dayOf({ toMillis: () => Date.parse(at) }), day);
        assert.equal(sw.dayOf(day), day);
        const first = { timestamp: at };
        const records = sw.cutRecords([{ session: s, events: [first] }], window);
        assert.equal(records[0].events.length, 1);
        assert.equal(JSON.parse(await ex.exportSessions({ format: 'json' }))[0].session_date, day);
        assert.equal(JSON.parse(de.exportSessionLog('json', records))[0].date, day);
        assert.equal(JSON.parse(de.exportSessionLog('json', [{ session: {}, events: [first] }]))[0].date, day);
    }
});

test('survey timestamps keep the submission instant in all four research tables', async () => {
    const { ex } = exportsFor();
    const timestamp = '2026-10-12T21:15:50.123Z';
    const rows = [{ id: 'a', studentId: 'S001', timestamp }, { id: 'b', studentId: 'S002' }];
    for (const table of ['PretestSurveys', 'PosttestSurveys', 'DelayedSurveys', 'PaperMicroSurveys']) {
        ex['get' + table] = async () => rows;
        const read = format => ex['export' + table]({ format });
        const [first, second] = JSON.parse(await read('json'));
        assert.equal(first.timestamp, timestamp, table);
        assert.equal(second.timestamp, null, table);
        assert.ok((await read('csv')).includes(timestamp));
    }
});

test('sessions with no technical-issue observation are distinguishable from a recorded no', async () => {
    const { ex } = exportsFor([session(), session({ sessionId: 's2', technicalIssues: false }),
        session({ sessionId: 's3', technicalIssues: true })]);
    const rows = JSON.parse(await ex.exportSessions({ format: 'json' }));
    assert.deepEqual(rows.map(r => r.technical_issues), [null, false, true]);
    const [header, ...records] = (await ex.exportSessions()).split('\n');
    const column = header.split(',').indexOf('technical_issues');
    assert.deepEqual(records.map(r => r.split(',')[column].toLowerCase()), ['', 'false', 'true']);
});

test('the hub selects first input and final writing by time after a station reopens', () => {
    const merge = loadFn(repoSource('ar-app/hub.html'), 'buildMergedSessionsForExport');
    const events = [
        { ...event('time_to_first_input', { timeToFirstInputSec: 8 }, 8000), id: 'z' },
        { ...event('writing_submission', { wordCount: 6 }, 16000), id: 'y' },
        { ...event('time_to_first_input', { timeToFirstInputSec: 2 }, 52000), id: 'b' },
        { ...event('writing_submission', { wordCount: 17 }, 61000), id: 'a' }
    ];
    const { de } = exportsFor();
    for (const ordered of [events.slice().reverse(), events]) {
        const input = merge([session()], ordered);
        const first = input[0].events[0];
        const rows = JSON.parse(de.exportLearningAnalytics('json', input));
        assert.equal(rows[0].time_to_first_input, 8);
        assert.equal(rows[0].word_count, 17);
        assert.equal(input[0].events[0], first);
    }
});

test('a later team report cannot move into the Recorder’s previous class or lesson', () => {
    const winner = session({ participantId: 'S002', role: 'navigator', classCode: '265831' });
    const writing = { ...event('writing_submission', { wordCount: 7, recorderStudentId: 'S001', teamId: 'T001',
        pendingSubmissionId: 'T001__hvac-refrigeration-01__loc0' }, 120000), participantId: 'S002', teamId: 'T001' };
    const { de, win } = exportsFor();
    for (const other of [{ classId: 'C02' }, { teamId: 'T002' }, { classCode: '459112' }]) {
        const earlier = session({ sessionId: 'old', classCode: '265831', startTime: '2026-10-05T07:00:00Z', ...other });
        const sessions = [earlier, winner];
        const move = () => win.MARSVET_ReportCredit.creditTeamReports([writing], sessions)[0].sessionId;
        assert.equal(move(), 'session_1');
        const records = [{ session: earlier, events: [event('location_visit', {}, 0, 'old')] },
            { session: winner, events: [writing] }];
        const rows = JSON.parse(de.exportLearningAnalytics('json', records));
        assert.deepEqual(rows.map(r => r.word_count), [0, 7]);
        sessions.push(session({ sessionId: 'current', classCode: '265831' }));
        assert.equal(move(), 'current');
    }
});

// A team records one official decision, on the confirming phone.
function phones() {
    const records = [];
    function add(id, role, events, over = {}, lesson = 'session_190') {
        const s = session({ sessionId: 's' + id, participantId: 'S00' + id, role, classId: 'C01', ...over });
        records.push({ session: s, events: events.map(e => ({
            ...e, sessionId: s.sessionId, teacherUid: s.teacherUid, teamId: s.teamId, participantId: s.participantId,
            classSessionId: lesson, data: e.eventType === 'decision_vote' ? { ...e.data, role } : e.data
        })) });
    }
    const split = event('decision_made', { consensusReached: false, isTie: true });
    const agreed = event('decision_made', { locationIndex: 1, consensusReached: true }, 40000);
    add(1, 'navigator', [event('decision_vote'), split, agreed]);
    add(2, 'recorder', [event('decision_vote'), event('writing_submission', { wordCount: 12 }, 9000),
        event('location_visit', { locationIndex: 1 }, 30000)]);
    add(3, 'critic', [event('decision_vote'), event('location_visit', { locationIndex: 1 }, 30000)]);
    add(4, 'narrator', [event('decision_vote')]);
    for (const [i, other] of [{ teacherUid: 'other' }, { classId: 'C02' }, { teamId: 'T002' },
        { scenarioId: 'tourism-01' }, {}].entries()) {
        add(i + 5, 'narrator', [event('decision_vote'), event('decision_made', { locationIndex: 1,
            consensusReached: false })], other, i === 4 ? 'session_191' : 'session_190');
    }
    return records;
}

test('the official station decision reaches the other phones without moving their individual measures', async () => {
    const records = phones();
    const events = records.flatMap(r => r.events);
    const { ex, de } = exportsFor(records.map(r => r.session), events);
    const stations = JSON.parse(await ex.exportStations({ format: 'json' }));
    const la = JSON.parse(de.exportLearningAnalytics('json', records));
    for (const rows of [stations, la]) {
        const byStudent = id => rows.filter(r => r.student_id === id);
        const [first, second] = byStudent('S002');
        assert.equal(first.consensus_reached, false);
        assert.equal(first.consensus_source, 'decision_events');
        assert.equal(first.word_count, 12);
        assert.equal(second.consensus_reached, true);
        assert.equal(second.consensus_source, 'decision_events');
        assert.equal(byStudent('S001')[0].word_count, 0);
        assert.equal(byStudent('S003')[1].consensus_reached, true);
        assert.equal(byStudent('S004').length, 1);
        assert.equal(byStudent('S005')[0].consensus_source, 'none');
    }
    const long = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.equal(long.find(r => r.student_id === 'S003').consensus_reached, true);
    assert.equal(events.filter(e => e.eventType === 'decision_made').length, 7);
    for (const e of events) delete e.classSessionId;
    const unlinked = JSON.parse(await ex.exportStations({ format: 'json' }));
    assert.equal(unlinked.find(r => r.student_id === 'S002').consensus_source, 'submission_fallback');
});

test('four phones contributing once each give the same four-role balance as the team table', async () => {
    const records = phones();
    const sessions = records.map(r => r.session);
    const events = records.flatMap(r => r.events);
    const { ex, de } = exportsFor(sessions, events);
    const [team] = ex.buildManipulationCheckRows({ sessions: sessions.slice(0, 4),
        events: records.slice(0, 4).flatMap(r => r.events) });
    assert.equal(team.turn_balance_mean, 1);
    const forStudent = (rows, code) => rows.filter(r => r.student_id === code);
    const stations = JSON.parse(await ex.exportStations({ format: 'json' }));
    const learning = JSON.parse(de.exportLearningAnalytics('json', records));
    for (const rows of [stations, learning]) {
        for (const id of ['S001', 'S002', 'S003', 'S004']) {
            assert.equal(forStudent(rows, id)[0].turn_balance, 1);
        }
        assert.equal(forStudent(rows, 'S002')[1].turn_balance, null);
        assert.equal(forStudent(rows, 'S009')[0].turn_balance, 0.25);
    }
    const main = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.equal(forStudent(main, 'S002')[0].avg_turn_balance, 1);
    const long = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.equal(forStudent(long, 'S002')[0].turn_balance, 1);
});

test('unread activity is not a recorded absence in the dashboard session log', () => {
    const { de } = exportsFor();
    const records = [
        { session: session(), events: [], eventsComplete: false },
        { session: session({ sessionId: 's2' }), events: [], eventsComplete: true },
        { session: session({ sessionId: 's3' }), events: [event('location_visit', {}, 0, 's3')], eventsComplete: false }
    ];
    const rows = JSON.parse(de.exportAllTables('json', records));
    assert.deepEqual(rows.session_log.map(r => r.attended), [null, false, true]);
    const [header, ...lines] = de.exportSessionLog('csv', records).split('\n');
    const column = header.split(',').indexOf('attended');
    assert.deepEqual(lines.map(line => line.split(',')[column]), ['', 'false', 'true']);
});

test('two teams sharing the same role at the same instant each keep their own share', () => {
    const { de } = exportsFor();
    const records = ['T001', 'T002'].map((teamId, i) => {
        const sessionId = 's' + i;
        const share = { sessionId, eventType: 'rashomon_sharing', eventId: 'ev' + i, timestamp: start,
            data: { team_id: teamId, session_number: 1, sharing_timestamp: start, location_index: 0,
                role_shared: 'navigator', sharing_order: 1, sharing_method: 'described_it', story_completeness: 0.25 } };
        return { session: session({ sessionId, teamId }), events: [share, { ...share }] };
    });
    const read = () => JSON.parse(de.exportRashomonSharing('json', records)).map(r => r.team_id);
    assert.deepEqual(read(), ['T001', 'T002']);
    for (const r of records) delete r.events[0].data.team_id;
    assert.deepEqual(read(), ['T001', 'T002']);
    assert.equal(de.exportRashomonSharing('csv', records).split('\n').length, 3);
});

test('training during week five keeps its own study week and support level', async () => {
    const practice = session({ weekNumber: 5, scenarioId: 'week0-ministry-01' });
    const lesson = session({ sessionId: 's2', weekNumber: 5, scenarioId: 'hvac-refrigeration-05' });
    const events = [event('location_visit'), event('location_visit', {}, 1, 's2')];
    const { ex, de, win } = exportsFor([], events);
    const records = [practice, lesson].map((s, i) => ({ session: s, events: [events[i]] }));
    delete ex.getSessions;
    const store = new Map([['la_sessions', '["session_1","s2"]']]);
    for (const r of records) store.set('la_session_' + r.session.sessionId, JSON.stringify(r));
    win.localStorage.getItem = key => store.get(key) || null;
    const opts = { format: 'json' };
    const weeks = (rows, key) => JSON.parse(rows).map(r => [r[key], r.scaffolding_level]);
    const expected = [[0, 'HIGH'], [5, 'LOW']];
    assert.deepEqual(weeks(await ex.exportSessions(opts), 'week_number'), expected);
    assert.deepEqual(weeks(await ex.exportStations(opts), 'week_number'), expected);
    assert.deepEqual(weeks(await ex.exportAnalysisLongitudinal(opts), 'week_number'), expected);
    const check = JSON.parse(await ex.exportManipulationCheck(opts));
    assert.deepEqual(check.map(r => [r.week_number, r.sessions]), [[0, 1], [5, 1]]);
    assert.deepEqual(weeks(de.exportSessionLog('json', records), 'session_number'), expected);
    assert.deepEqual(JSON.parse(de.exportLearningAnalytics('json', records)).map(r => r.session_number), [0, 5]);
    assert.equal(practice.weekNumber, 5);
    assert.equal(de._weekFromSession({ scenarioId: 'tourism-x1', weekNumber: 5 }), 5);
});

test('a report at a station without a vote cannot turn a measured split into agreement', async () => {
    const sessions = ['recorder', 'critic'].map((role, i) => session({
        sessionId: 's' + i, participantId: 'S00' + (i + 1), role,
        scenarioId: 'hvac-refrigeration-03', weekNumber: 3, classCode: '414028'
    }));
    const events = [
        event('writing_submission', { wordCount: 20 }, 5000, 's0'),
        event('location_visit', {}, 2000, 's1'),
        event('decision_vote', { role: 'recorder', locationIndex: 1 }, 6000, 's0'),
        event('decision_made', { decisionId: 'dp_blame_assignment', locationIndex: 1,
            consensusReached: false, isTie: true }, 7000, 's1')
    ];
    const { ex } = exportsFor(sessions, events);
    const read = async () => JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }))
        .map(row => row.consensus_reached);
    assert.deepEqual(await read(), [false, false]);
    events[3].data = { ...events[3].data, isTie: false, consensusReached: true };
    assert.deepEqual(await read(), [true, true]);
    events.pop();
    assert.deepEqual(await read(), [true, false]);
    assert.match(ex.exportSpssSyntax('analysis_longitudinal'), /consensus_reached "Agreement on all decisions at any station/);
});
