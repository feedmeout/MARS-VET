/**
 * analysis_longitudinal's paper proxies were dead, and their failure
 * mode was a fabricated negative.
 *
 * The join was:
 *
 *     const sessionSurveys = paperSurveys.filter(s =>
 *         s.stationId && s.stationId.startsWith(session.sessionId));
 *
 * The paper kiosk has no session. paper-survey.html:207 stamps
 * `paper_<class>_W<week>_S<station>`, so no stationId can ever begin with a
 * sessionId and the filter returned [] for every row of the study.
 *
 * Being empty was not the harmful part. `[].some(s => s.teamDiscussed)` is
 * FALSE, and the column was gated only on "not AR" — so every non-AR row
 * exported `team_discussed = FALSE`, a confident claim that a team did not
 * discuss, for students nobody had ever surveyed. speaking_amount escaped by
 * luck: calculateMean of an empty list returns null.
 *
 * Fixed by joining on (student, week) — the id space the questionnaire and
 * the sessions already share, since paper-survey.html derives its studentId
 * through the same PseudonymisedIds derivation — and by making an absent
 * measurement missing rather than negative.
 *
 * The test file also pins the corrected info-sharing columns, which existed
 * at station grain but had never been aggregated up to the two files the 2x2
 * is actually run on. That mattered because the pre-fix double-count happened
 * ONLY in AR_ASYMMETRIC: the error is condition-correlated, so it lands
 * exactly on the between-arm comparison.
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
const SRC = read('ar-app/analytics/research-analytics-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const SURVEY_PAGE = read('ar-app/paper-survey.html');

function exporter({ sessions = [], events = [], paperSurveys = [] } = {}) {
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
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(SRC, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPaperMicroSurveys = async () => paperSurveys;
    ex.getStationMetrics = async () => [];
    return { ex, ctx };
}

const rows = async (ex) => JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));

/** A session doc, as la-module writes one. */
const session = (participantId, over = {}) => ({
    sessionId: 'sess_' + participantId + '_w' + (over.weekNumber ?? 3),
    participantId, startTime: '2026-04-01T09:00:00.000Z',
    teamName: 'Team Alpha', classId: 'class_a',
    condition: 'PAPER_SYMMETRIC', weekNumber: 3, scenarioId: 'week-3',
    ...over,
});

/** A micro-survey, as the kiosk writes one. */
const survey = (studentId, week, over = {}) => ({
    id: 'pms_' + studentId + '_' + week,
    stationId: 'paper_2A_W' + week + '_S1',
    studentId, selfSharedInfo: 3, speakingAmount: 4, teamDiscussed: true,
    ...over,
});

test('the kiosk really stamps the id this join parses', () => {
    // Anchored on the producer, so a change to the stamp breaks here rather
    // than silently emptying the join again.
    assert.match(SURVEY_PAGE, /`paper_\$\{cls\}_W\$\{week\}_S\$\{station\}`/,
        'paper-survey.html must still mint paper_<class>_W<week>_S<station>');
});

test('the OLD prefix join could not match — demonstrated', () => {
    const sessionId = 'sess_S050_w3';
    const stationId = 'paper_2A_W3_S1';
    assert.equal(stationId.startsWith(sessionId), false,
        'this is the whole bug: the two id spaces share no prefix');
});

test('a paper survey joins to that student\'s week', () => {
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S050')],
            paperSurveys: [survey('S050', 3)],
        });
        const out = await rows(ex);
        assert.equal(out.length, 1);
        assert.equal(out[0].team_discussed, true, 'the measured answer must reach the row');
        assert.equal(out[0].speaking_amount, 4);
    })();
});

test('no survey means MISSING, never a fabricated FALSE', () => {
    // The harmful half of the finding.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S050')], paperSurveys: [] });
        const out = await rows(ex);
        assert.equal(out[0].team_discussed, null,
            'an unsurveyed student must not be reported as not having discussed');
        assert.equal(out[0].speaking_amount, null);
    })();
});

test('…and the CSV shows it as blank, not FALSE', () => {
    // formatExport writes booleans as TRUE/FALSE and nulls as empty, so blank
    // versus FALSE is the difference an analyst actually sees.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S050')], paperSurveys: [] });
        const csv = await ex.exportAnalysisLongitudinal({ format: 'csv' });
        const header = csv.split('\n')[0].split(',');
        const line = csv.split('\n')[1].split(',');
        const at = header.indexOf('team_discussed');
        assert.notEqual(at, -1);
        assert.equal(line[at], '', 'blank, not FALSE');
    })();
});

test('another student\'s survey does not join', () => {
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S050')],
            paperSurveys: [survey('S051', 3, { teamDiscussed: true })],
        });
        const out = await rows(ex);
        assert.equal(out[0].team_discussed, null);
    })();
});

test('a different week does not join', () => {
    // The week is what makes each row a per-session row rather than a
    // per-student one; without it a week-1 survey would answer for week 5.
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S050', { weekNumber: 3, scenarioId: 'week-3' })],
            paperSurveys: [survey('S050', 5)],
        });
        const out = await rows(ex);
        assert.equal(out[0].team_discussed, null);
    })();
});

test('two unmappable ids do not join to each other', () => {
    // anonymizeId fails closed to null. If null were allowed to compare
    // equal, every unmappable survey would join to every unmappable session
    // — the worst possible outcome, and silent.
    return (async () => {
        const { ex } = exporter({
            sessions: [session('not-a-pseudonym-xyz')],
            paperSurveys: [survey('also-not-a-pseudonym', 3)],
        });
        const out = await rows(ex);
        assert.equal(out[0].team_discussed, null);
    })();
});

test('an AR row still reports nothing for the paper proxies', () => {
    return (async () => {
        const { ex } = exporter({
            sessions: [session('S001', { condition: 'AR_ASYMMETRIC' })],
            paperSurveys: [survey('S001', 3)],
        });
        const out = await rows(ex);
        assert.equal(out[0].medium, 'AR');
        assert.equal(out[0].team_discussed, null, 'the proxies are for the paper arm only');
    })();
});

test('the station-id parser rejects what it should', () => {
    const { ex } = exporter({});
    assert.equal(ex._parsePaperStationId('sess_123_S1'), null);
    assert.equal(ex._parsePaperStationId(''), null);
    assert.equal(ex._parsePaperStationId(null), null);
    assert.equal(ex._parsePaperStationId('paper_2A_WX_S1'), null);
    const ok = ex._parsePaperStationId('paper_2A_W3_S1');
    assert.equal(ok.week, 3);
    assert.equal(ok.station, 1);
    assert.equal(ok.classToken, '2A');
});

test('a class token containing underscores still parses', () => {
    // Class names are teacher-typed; `B2_Mechanics_A` is ordinary.
    const { ex } = exporter({});
    const p = ex._parsePaperStationId('paper_B2_Mechanics_A_W4_S2');
    assert.ok(p, 'the greedy class group must not lose the week');
    assert.equal(p.week, 4);
    assert.equal(p.station, 2);
    assert.equal(p.classToken, 'B2_Mechanics_A');
});

test('both analysis files carry the O-07 corrected info-sharing count', () => {
    // The correction existed at station grain and stopped there — the two
    // files the 2x2 is run on aggregated only the raw count, and the
    // double-count was AR_ASYMMETRIC-only, so the error was
    // condition-correlated.
    assert.match(SRC, /avg_info_sharing_deduped: avgInfoSharingDeduped/,
        'analysis_main needs the corrected mean');
    assert.match(SRC, /info_sharing_events_deduped: totalInfoSharingDeduped/,
        'analysis_longitudinal needs the corrected total');
    assert.match(SRC, /avg_info_sharing: avgInfoSharing/,
        'and the raw column must stay, so the original record is not lost');
});

test('the corrected columns are APPENDED, not inserted', () => {
    // formatExport derives the CSV header from Object.keys(records[0]), so
    // position in the literal is column order — inserting would silently
    // shift every downstream column in an analyst's existing scripts.
    return (async () => {
        const { ex } = exporter({ sessions: [session('S050')] });
        const csv = await ex.exportAnalysisLongitudinal({ format: 'csv' });
        const header = csv.split('\n')[0].split(',');
        // scenario_kind (sequence or library extension) was appended after
        // the two, by the same rule; export-scenario-kind.test.mjs pins it.
        assert.equal(header[header.length - 1], 'scenario_kind');
        assert.equal(header[header.length - 2], 'info_sharing_double_counted');
        assert.equal(header[header.length - 3], 'info_sharing_events_deduped');
        assert.ok(header.indexOf('team_discussed') < header.length - 3,
            'the pre-existing columns keep their positions');
    })();
});
