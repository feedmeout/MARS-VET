/**
 * Research exports mark a run of a library extension scenario.
 *
 * The library holds one extension scenario per specialisation
 * (`hvac-refrigeration-x1`, `tourism-x1`: `extension: true`, no week;
 * scenarios-shared.js isExtensionScenario), outside the six-week sequence. A
 * teacher runs one by naming it for a session, and la-module stamps the session
 * with the class's current week, so the run would be filed under that week in
 * every research table with no column telling it apart from the week's own
 * scenario. A column `scenario_kind` is `sequence` (weeks 0-6, the training
 * scenario included) or `extension`, with the week column kept exactly as it is.
 *
 * The kind is derived at export time from the row's scenario id (data-export.js
 * MARSVET_scenarioKind; research-analytics-export.js scenarioKind) and appended to
 * every table that carries a week:
 *   data-export.js            learning_analytics, rashomon_sharing, session_log,
 *                             and the generic sessions.csv;
 *   research-analytics-export sessions, stations (stations_export too),
 *                             observer_codes, manipulation_check,
 *                             analysis_longitudinal, sessions_export;
 * with the SPSS variable and value labels on analysis_longitudinal. The tables
 * without a scenario or a week per row (analysis_main, the survey waves,
 * paper_micro_surveys, paper_progress, the hierarchy tables) carry no such column.
 *
 * The cases below run the shipped modules in node:vm:
 *   1. the id rule agrees with isExtensionScenario over the whole catalogue, and
 *      the two modules give identical answers;
 *   2. an extension run exports `extension` and a weekly run `sequence` in each
 *      table, the week column (and the scaffolding level beside it) is
 *      unchanged, and the earlier columns keep their order;
 *   3. manipulation_check keeps an extension run out of the week's own row;
 *   4. the CSV path still ships the discontinuity register, and nothing is
 *      written back;
 *   5. SPSS labels the new variable and its two values.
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
const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');

/** A vm-realm value as a plain host value, for deep comparisons. */
const plain = (x) => JSON.parse(JSON.stringify(x));

// ── realms ─────────────────────────────────────────────────────────────────

/** DataExport with a recording download sink and a fake localStorage. */
function dataExport() {
    const store = new Map();
    const writes = [];
    const downloads = [];
    const blobs = new Map();
    let n = 0;
    class Blob { constructor(parts) { this.text = parts.join(''); } }
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { writes.push(k); store.set(k, String(v)); },
            removeItem: (k) => store.delete(k),
        },
        Blob,
        URL: { createObjectURL: (b) => { const u = 'blob:' + (++n); blobs.set(u, b.text); return u; },
            revokeObjectURL() {} },
        document: {
            addEventListener() {},
            createElement: () => ({ style: {}, click() { downloads.push({ name: this.download, body: blobs.get(this.href) }); } }),
            body: { appendChild() {}, removeChild() {} },
        },
        // Downloads are staggered with timers; run them at once.
        setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/research-config.js'), ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    vm.runInContext(DE, ctx);
    return { de: ctx.window.DataExport, ctx, writes, downloads };
}

/** ResearchAnalyticsExport with no database and the given reads stubbed. */
function researchExport({ sessions = [], events = [], paperSurveys = [] } = {}) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() { throw new Error('the export wrote to storage'); }, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }),
            body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/research-config.js'), ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/js/contribution-types.js'), ctx);
    vm.runInContext(read('ar-app/js/observer-codes.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = null;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPaperMicroSurveys = async () => paperSurveys;
    ex.getStationMetrics = async () => [];
    ex.getPretestSurveys = async () => [];
    ex.getPosttestSurveys = async () => [];
    ex.getDelayedSurveys = async () => [];
    return ex;
}

/** The scenario catalogue, loaded the way the pages load it. */
function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, module: undefined };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const all = Object.values(ctx.SCENARIOS_DATA).flatMap((b) => b.scenarios || []);
    return { all, isExtension: ctx.isExtensionScenario };
}

// ── fixtures ───────────────────────────────────────────────────────────────

const T = '2026-03-03T09:';
let seq = 0;
const ev = (sessionId, eventType, data, min = 10) =>
    ({ eventId: 'e' + (++seq), sessionId, eventType, data, timestamp: `${T}${String(min).padStart(2, '0')}:00.000Z` });

/**
 * One student's session, as la-module writes it. An extension run carries
 * the class's current week, exactly as a weekly run does.
 */
const session = (sessionId, participantId, scenarioId, weekNumber, over = {}) => ({
    sessionId, participantId, teamId: 'T001', classId: 'C01', role: 'navigator',
    condition: 'AR_ASYMMETRIC', scenarioId, weekNumber,
    startTime: '2026-03-03T09:00:00.000Z', endTime: '2026-03-03T09:40:00.000Z', ...over,
});
const WEEKLY = session('sess_w', 'S001', 'tourism-03', 3);
const EXTENSION = session('sess_x', 'S002', 'tourism-x1', 3);
const TRAINING = session('sess_t', 'S003', 'week0-ministry-01', 0);
// A session written before the week stamp: the export parses the week out of
// the id, and an extension id parses as none. That stays as it was.
const UNSTAMPED_EXTENSION = session('sess_u', 'S004', 'hvac-refrigeration-x1', null);

const SESSIONS = [WEEKLY, EXTENSION, TRAINING, UNSTAMPED_EXTENSION];
/** Each session's events; its share is a minute of its own, so no two collapse. */
const eventsFor = (s) => {
    const min = 20 + SESSIONS.indexOf(s);
    return [
        ev(s.sessionId, 'writing_submission', { locationIndex: 0, wordCount: 40, role: 'navigator', responseText: 'ok' }),
        ev(s.sessionId, 'cases_info_sharing', { locationIndex: 0, role: 'navigator' }, min),
        ev(s.sessionId, 'rashomon_sharing', {
            team_id: 'T001', session_number: s.weekNumber, location_index: 0, role_shared: 'navigator',
            sharing_timestamp: `${T}${min}:00.000Z`, sharing_order: 1, sharing_method: 'verbal', story_completeness: 0.25,
        }, min),
    ];
};
const EVENTS = SESSIONS.flatMap(eventsFor);
const injected = () => SESSIONS.map((s) => ({ session: { ...s }, events: eventsFor(s) }));

/** What each session's kind must be. */
const KIND = { S001: 'sequence', S002: 'extension', S003: 'sequence', S004: 'extension' };

const csvHeader = (csv) => csv.replace(/^\uFEFF/, '').split('\n')[0].split(',');

// The columns the tables carried before scenario_kind, in order. Every one
// keeps its place; scenario_kind follows the last.
const BEFORE = {
    learning_analytics: ['student_id', 'session_number', 'location_index', 'condition', 'word_count',
        'time_to_first_input', 'turn_balance', 'info_sharing_events', 'consensus_reached', 'hints_used',
        'info_sharing_events_deduped', 'info_sharing_double_counted', 'consensus_source', 'team_id'],
    rashomon_sharing: ['team_id', 'session_number', 'location_index', 'role_shared', 'sharing_timestamp',
        'sharing_order', 'sharing_method', 'story_completeness'],
    session_log: ['student_id', 'session_number', 'date', 'attended', 'ar_technical_issue',
        'used_backup_paper', 'scaffolding_level'],
    sessions: ['session_id', 'student_id', 'team_id', 'week_number', 'scaffolding_level', 'session_date',
        'session_duration_sec', 'attended', 'technical_issues'],
    stations: ['station_id', 'session_id', 'student_id', 'team_id', 'class_id', 'condition', 'medium',
        'mechanism', 'week_number', 'scaffolding_level', 'station_number', 'station_start_time',
        'station_end_time', 'station_duration_sec', 'word_count', 'time_to_first_input_sec', 'turn_balance',
        'info_sharing_events', 'consensus_reached', 'consensus_source', 'hints_used',
        'professional_vocab_ratio', 'written_output_text', 'info_sharing_events_deduped',
        'info_sharing_double_counted'],
    analysis_longitudinal: ['student_id', 'team_id', 'class_id', 'condition', 'medium', 'mechanism',
        'week_number', 'scaffolding_level', 'word_count', 'turn_balance', 'info_sharing_events', 'hints_used',
        'consensus_reached', 'professional_vocab_ratio', 'speaking_amount', 'team_discussed',
        'info_sharing_events_deduped', 'info_sharing_double_counted'],
    sessions_export: ['session_id', 'student_id', 'team_id', 'class_id', 'condition', 'week_number',
        'scaffolding_level', 'session_date', 'session_duration_sec', 'attended', 'technical_issues',
        'stations_completed'],
};
// Columns appended AFTER scenario_kind since, each at the end in its turn:
// the stations table's camera AR columns, then its 3D scene columns, then
// the other stations' cards the camera saw, then the study type
// (research-analytics-export buildStationRecord). scenario_kind keeps its place behind the earlier ones.
const AFTER = {
    stations: ['ar_camera_fallbacks', 'ar_camera_fallback_reasons', 'ar_camera_live_sec', 'ar_camera_held_sec', 'ar_camera_room_sec', 'ar_camera_picture_sec',
        'ar_camera_models_sec', 'ar_camera_tilt_sec', 'ar_camera_tapped_3d',
        'ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped',
        'ar_camera_other_cards', 'ar_camera_other_card_stations', 'study_type'],
    // The study of the arm, AR vs paper or Same tool (same-tool-study.test.mjs).
    analysis_longitudinal: ['study_type'],
    sessions_export: ['study_type'],
};
const appended = (table, header) =>
    assert.deepEqual(plain(header), [...BEFORE[table], 'scenario_kind', ...(AFTER[table] || [])],
        `${table}: the earlier columns keep their order and scenario_kind is appended`);

// ── 1. the rule ────────────────────────────────────────────────────────────

test('the id rule agrees with isExtensionScenario over the whole catalogue, in both modules', () => {
    const { all, isExtension } = catalogue();
    const { ctx } = dataExport();
    const ex = researchExport();
    assert.equal(typeof ctx.MARSVET_scenarioKind, 'function', 'data-export.js publishes MARSVET_scenarioKind');
    const ext = all.filter((sc) => isExtension(sc)).map((sc) => sc.id).sort();
    assert.deepEqual(ext, ['hvac-refrigeration-x1', 'tourism-x1'], 'the premise: two library extension scenarios');
    assert.ok(all.some((sc) => sc.week === 0) && all.some((sc) => sc.week === 6), 'and the sequence, weeks 0-6');
    for (const sc of all) {
        const want = isExtension(sc) ? 'extension' : 'sequence';
        assert.equal(ctx.MARSVET_scenarioKind(sc.id), want,
            `${sc.id}: a library extension id is <track>-x<n>; a sequence id must not end that way`);
        assert.equal(ex.scenarioKind(sc.id), want, `${sc.id} (research-analytics-export)`);
    }
});

test('teacher-made scenarios and rows with no scenario id are sequence; the two modules agree on every input', () => {
    const { ctx } = dataExport();
    const ex = researchExport();
    const cases = {
        'tourism-x1': 'extension', 'hvac-refrigeration-x1': 'extension', 'tourism-x12': 'extension',
        ' tourism-x1 ': 'extension',
        'tourism-01': 'sequence', 'hvac-refrigeration-06': 'sequence', 'week0-ministry-01': 'sequence',
        // The Story Creator's ids are always `custom-<slug>`, and a title can
        // end "x1"; createNewScenario mints `custom-<ms>`.
        'custom-harbour-x1': 'sequence', 'custom-1712345678901': 'sequence', 'custom': 'sequence',
        'tourism-x': 'sequence', 'tourism-xl': 'sequence', 'tourism-x1-draft': 'sequence',
    };
    for (const [id, want] of Object.entries(cases)) {
        assert.equal(ctx.MARSVET_scenarioKind(id), want, `data-export: ${JSON.stringify(id)}`);
        assert.equal(ex.scenarioKind(id), want, `research-analytics-export: ${JSON.stringify(id)}`);
    }
    for (const missing of [null, undefined, '', 42, {}]) {
        assert.equal(ctx.MARSVET_scenarioKind(missing), 'sequence');
        assert.equal(ex.scenarioKind(missing), 'sequence');
    }
});

// ── 2a. data-export.js: the tables the hub and the dashboard download ──────

test('learning_analytics: an extension run exports extension, a weekly run sequence, session_number unchanged', () => {
    const { de } = dataExport();
    const rows = JSON.parse(de.exportLearningAnalytics('json', injected()));
    assert.equal(rows.length, 4, 'one row per student x session x location');
    for (const r of rows) {
        const s = SESSIONS.find((x) => x.participantId === r.student_id);
        assert.equal(r.scenario_kind, KIND[s.participantId], `${s.scenarioId}`);
        assert.equal(r.session_number, de._weekFromSession(s), `${s.scenarioId}: the week column is what it was`);
    }
    const byStudent = Object.fromEntries(rows.map((r) => [r.student_id, r]));
    assert.equal(byStudent.S002.session_number, 3, 'an extension run keeps the class week');
    assert.equal(byStudent.S004.session_number, null, 'an unstamped extension run still parses as no week');
    assert.equal(byStudent.S003.session_number, 0, 'week 0 (training) is a sequence week');
    const csv = de.exportLearningAnalytics('csv', injected());
    appended('learning_analytics', csvHeader(csv));
    const cells = csv.split('\n').slice(1).map((l) => l.split(','));
    assert.deepEqual(cells.map((c) => c[c.length - 1]).sort(), ['extension', 'extension', 'sequence', 'sequence']);
    // The empty table still has its header.
    appended('learning_analytics', csvHeader(de.exportLearningAnalytics('csv', [])));
});

test('session_log: the kind beside the week, with session_number and scaffolding_level unchanged', () => {
    const { de } = dataExport();
    const rows = JSON.parse(de.exportSessionLog('json', injected()));
    assert.equal(rows.length, 4);
    for (const r of rows) {
        const s = SESSIONS.find((x) => x.participantId === r.student_id);
        assert.equal(r.scenario_kind, KIND[s.participantId], s.scenarioId);
        assert.equal(r.session_number, de._weekFromSession(s));
        assert.equal(r.scaffolding_level, de._getScaffoldingLevel(de._weekFromSession(s)),
            `${s.scenarioId}: the level the writing ran at follows the class week, as before`);
    }
    appended('session_log', csvHeader(de.exportSessionLog('csv', injected())));
    appended('session_log', csvHeader(de.exportSessionLog('csv', [])));
});

test('rashomon_sharing: each share carries the kind of the session it was logged in', () => {
    const { de } = dataExport();
    const rows = JSON.parse(de.exportRashomonSharing('json', injected()));
    assert.equal(rows.length, 4, 'one row per share');
    // In session order, by sharing time.
    assert.deepEqual(rows.map((r) => r.scenario_kind), SESSIONS.map((s) => KIND[s.participantId]));
    // session_number is what each share logged, as before: the class week
    // for the weekly and the extension run alike.
    assert.equal(rows[0].session_number, 3);
    assert.equal(rows[1].session_number, 3);
    // Week 0, the training scenario, stays 0 (it was written as blank).
    assert.equal(rows[2].session_number, 0);
    assert.equal(rows[3].session_number, null);
    for (const r of rows) assert.equal(Object.keys(r).length, 9, 'the eight fields and the kind');
    const csv = de.exportRashomonSharing('csv', injected());
    appended('rashomon_sharing', csvHeader(csv));
    appended('rashomon_sharing', csvHeader(de.exportRashomonSharing('csv', [])));
    // The live branch (the student device) takes the live session's scenario.
    const live = dataExport();
    live.ctx.RashomonNarrative = { exportData: () => ({ rashomonSharingTable: [{
        team_id: 'T001', session_number: 3, location_index: 0, role_shared: 'critic',
        sharing_timestamp: `${T}20:00.000Z`, sharing_order: 1, sharing_method: 'verbal', story_completeness: 0.5 }] }) };
    live.ctx.LA = { sessionData: { scenarioId: 'hvac-refrigeration-x1', condition: 'AR_ASYMMETRIC' } };
    const liveRows = JSON.parse(live.de.exportRashomonSharing('json'));
    assert.equal(liveRows.length, 1);
    assert.equal(liveRows[0].scenario_kind, 'extension');
    assert.equal(liveRows[0].session_number, 3);
});

test('the generic sessions.csv appends the kind after its last column', () => {
    const { de } = dataExport();
    const csv = de.sessionsToCSV(SESSIONS.map((s) => ({ ...s, id: s.sessionId })), EVENTS);
    const header = csvHeader(csv);
    assert.equal(header[header.length - 1], 'scenario_kind');
    assert.equal(header[header.length - 2], 'collaboration_score_components', 'appended, never inserted');
    assert.ok(header.indexOf('scenario_id') < header.length - 2, 'scenario_id keeps its place');
    const last = csv.split('\n').slice(1).map((l) => l.split(',').pop());
    assert.deepEqual(last, SESSIONS.map((s) => KIND[s.participantId]));
});

// ── 4. the register, and no write ──────────────────────────────────────────

test('the CSV export still ships the discontinuity register, and nothing is written back', () => {
    const { de, writes, downloads } = dataExport();
    const records = injected();
    const before = JSON.stringify(records);
    de.exportAllTables('csv', records);
    assert.deepEqual(downloads.map((d) => d.name.replace(/_\d{4}-\d{2}-\d{2}/, '')), [
        'learning_analytics.csv', 'rashomon_sharing.csv', 'session_log.csv', 'known_discontinuities.json']);
    for (const d of downloads.slice(0, 3)) {
        assert.equal(csvHeader(d.body).pop(), 'scenario_kind', `${d.name} carries the column`);
    }
    const register = JSON.parse(downloads[3].body);
    assert.equal(register.appliesTo.length, 3, 'the register names the three tables');
    assert.ok(Array.isArray(register.knownDiscontinuities) && register.knownDiscontinuities.length > 0);
    // Derived at export time: the sessions are not touched, nothing is stored.
    assert.equal(JSON.stringify(records), before, 'the input records are unchanged');
    assert.deepEqual(writes, [], 'no storage write');
    // And the JSON bundle carries the field on all three tables.
    const bundle = JSON.parse(de.exportAllTables('json', injected()));
    for (const t of ['learning_analytics', 'rashomon_sharing', 'session_log']) {
        assert.ok(bundle[t].length > 0 && bundle[t].every((r) => r.scenario_kind === 'sequence' || r.scenario_kind === 'extension'), t);
    }
});

// ── 2b. research-analytics-export.js: the dashboard's research tables ──────

test('sessions and stations: kind appended, week_number and scaffolding_level unchanged', async () => {
    const ex = researchExport({ sessions: SESSIONS, events: EVENTS });
    const sessions = JSON.parse(await ex.exportSessions({ format: 'json' }));
    assert.equal(sessions.length, 4);
    for (const r of sessions) {
        const s = SESSIONS.find((x) => x.sessionId === r.session_id);
        const week = s.weekNumber ?? ex.extractWeekNumber(s.scenarioId);
        assert.equal(r.scenario_kind, KIND[s.participantId], s.scenarioId);
        assert.equal(r.week_number, week, `${s.scenarioId}: week_number is what it was`);
        assert.equal(r.scaffolding_level, ex.getScaffoldingLevel(week));
    }
    appended('sessions', csvHeader(await ex.exportSessions({ format: 'csv' })));

    const stations = JSON.parse(await ex.exportStations({ format: 'json' }));
    assert.equal(stations.length, 4, 'one station per session in the fixture');
    for (const r of stations) {
        const s = SESSIONS.find((x) => x.sessionId === r.session_id);
        assert.equal(r.scenario_kind, KIND[s.participantId], s.scenarioId);
        assert.equal(r.week_number, s.weekNumber ?? ex.extractWeekNumber(s.scenarioId));
    }
    appended('stations', csvHeader(await ex.exportStations({ format: 'csv' })));
    // stations_export and sessions_export (exportResearchData) build the same way.
    appended('stations', csvHeader(await ex.exportStationsCSV()));
    const exported = await ex.exportSessionsCSV();
    appended('sessions_export', csvHeader(exported));
    const kindAt = csvHeader(exported).indexOf('scenario_kind');
    assert.deepEqual(exported.split('\n').slice(1).map((l) => l.split(',')[kindAt]),
        SESSIONS.map((s) => KIND[s.participantId]));
    // validateExportData finds week_number and scaffolding_level by name.
    const checks = await ex.validateExportData({ 'stations_export_x.csv': await ex.exportStationsCSV() });
    assert.ok(checks.passed.includes('Scaffolding levels match week numbers'), JSON.stringify(plain(checks)));
});

test('analysis_longitudinal: session rows carry their kind; the kiosk-only paper rows read sequence', async () => {
    const paper = { id: 'pms1', stationId: 'paper_2A_W3_S1', studentId: 'S090', selfSharedInfo: 3,
        speakingAmount: 4, teamDiscussed: true };
    const ex = researchExport({ sessions: SESSIONS, events: EVENTS, paperSurveys: [paper] });
    const rows = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.equal(rows.length, 5, 'four session rows and one paper row');
    for (const s of SESSIONS) {
        const r = rows.find((x) => x.student_id === s.participantId);
        assert.equal(r.scenario_kind, KIND[s.participantId], s.scenarioId);
        assert.equal(r.week_number, s.weekNumber ?? ex.extractWeekNumber(s.scenarioId), 'week_number is what it was');
    }
    const p = rows.find((x) => x.student_id === 'S090');
    assert.equal(p.week_number, 3);
    assert.equal(p.scenario_kind, 'sequence', 'the kiosk is keyed by week and names no scenario');
    appended('analysis_longitudinal', csvHeader(await ex.exportAnalysisLongitudinal({ format: 'csv' })));
});

test('observer_codes: the kind follows scenario_id and coded_at', () => {
    const ex = researchExport();
    const doc = (teamId, scenarioId) => ({ teacherUid: 'u1', classId: 'C01', teamId, week: 3, station: 1,
        coder: 'teacher', updatedAt: '2026-10-30T09:15:00.000Z', condition: 'PAPER_ASYMMETRIC',
        ...(scenarioId ? { scenarioId } : {}), turns_navigator: 2 });
    const rows = ex.buildObserverCodeRows([doc('T001', 'tourism-03'), doc('T002', 'tourism-x1'), doc('T003', null)]);
    assert.deepEqual(plain(rows.map((r) => r.scenario_kind)), ['sequence', 'extension', 'sequence']);
    assert.deepEqual(plain(rows.map((r) => r.week_number)), [3, 3, 3], 'week_number is the coded week');
    const keys = plain(Object.keys(rows[0]));
    assert.deepEqual(keys.slice(-4), ['scenario_id', 'coded_at', 'scenario_kind', 'study_type'], 'appended after the last column');
    assert.deepEqual(keys.slice(0, 10), ['team_id', 'class_id', 'condition', 'medium', 'mechanism',
        'week_number', 'station_number', 'scaffolding_level', 'data_source', 'coder']);
});

// ── 3. the manipulation check keeps the runs apart ─────────────────────────

test('manipulation_check: an extension run in the same week is its own row, the week row is unchanged', () => {
    const ex = researchExport();
    const team = (kindTag, scenarioId, first) => ['navigator', 'narrator', 'recorder', 'critic'].map((role, i) =>
        session(`sess_${kindTag}_${role}`, `S${String(first + i).padStart(3, '0')}`, scenarioId, 3,
            { role, startTime: `2026-03-0${kindTag === 'w' ? 3 : 4}T09:00:00.000Z` }));
    const weekly = team('w', 'tourism-03', 10);
    const ext = team('x', 'tourism-x1', 10).slice(0, 2);
    const shares = (list) => list.map((s) => ev(s.sessionId, 'cases_info_sharing', { role: s.role, locationIndex: 0 }));
    const alone = ex.buildManipulationCheckRows({ sessions: weekly, events: shares(weekly) });
    const both = ex.buildManipulationCheckRows({ sessions: [...weekly, ...ext], events: [...shares(weekly), ...shares(ext)] });
    assert.equal(alone.length, 1);
    assert.equal(both.length, 2, 'the team-week splits by kind');
    assert.deepEqual(plain(both.map((r) => [r.week_number, r.scenario_kind, r.sessions])),
        [[3, 'sequence', 4], [3, 'extension', 2]]);
    // The week's own row is what it was without the extension run.
    const { scenario_kind: k, ...weekRow } = plain(both[0]);
    const { scenario_kind: k0, ...aloneRow } = plain(alone[0]);
    assert.equal(k, 'sequence');
    assert.equal(k0, 'sequence');
    assert.deepEqual(weekRow, aloneRow);
    assert.equal(both[1].cross_role_shares, 2, 'the extension run keeps its own telemetry');
});

// ── 5. SPSS ────────────────────────────────────────────────────────────────

test('SPSS: analysis_longitudinal labels scenario_kind and both values; analysis_main has no such column', async () => {
    const ex = researchExport({ sessions: SESSIONS, events: EVENTS });
    const syntax = ex.exportSpssSyntax('analysis_longitudinal');
    assert.match(syntax, /^\s+scenario_kind "[^"]+"/m, 'a variable label');
    const at = syntax.indexOf('VALUE LABELS');
    const block = syntax.slice(at, syntax.indexOf('.\n', at) + 1);
    assert.match(block, /^\s+\/scenario_kind 'sequence' '[^']+'\s+'extension' '[^']+'$/m, 'string value labels, both values');
    for (const v of [ex.scenarioKind('tourism-03'), ex.scenarioKind('tourism-x1')]) {
        assert.ok(block.includes(`'${v}' '`), `emitted value '${v}' is labelled`);
    }
    // analysis_main is one row per student and carries no scenario_kind, so
    // its syntax must not name it: SPSS rejects a label for a variable the
    // file does not define.
    const main = ex.exportSpssSyntax('analysis_main');
    assert.ok(!main.includes('scenario_kind'), 'analysis_main declares no scenario_kind');
    const mainRows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.ok(mainRows.length > 0 && mainRows.every((r) => !('scenario_kind' in r)));
});
