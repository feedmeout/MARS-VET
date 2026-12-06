/**
 * Five session_log columns were blank on 100% of rows.
 *
 *     session.currentLocationIndex ?? ''
 *     session.progressPercentage ?? ''
 *     session.totalWordsWritten ?? ''
 *     session.collaborationMetrics?.infoSharingEvents ?? ''
 *     session.collaborationMetrics?.interdependenceScore ?? ''
 *
 * la-module's sessionData carries none of those keys, and nothing mutates
 * them onto the doc afterwards — so every one of them exported as '' (CSV) or
 * null (JSON) for every session ever recorded. The export still "succeeded",
 * with an alert naming N sessions, which is what hid it: the file looked
 * complete and the per-session outcome analysis it exists for was impossible.
 *
 * The signal lives in the `events` collection, which the session_log table never joined.
 *
 * Computing at export time rather than stamping at write time is deliberate.
 * A writer-side fix only populates data collected AFTER it ships, and sessions
 * have already been run; aggregating from events fixes the whole dataset. A
 * stamped value still wins where one exists, so the aggregation composes with
 * the heartbeat stamp the fix adds rather than fighting it.
 *
 * collaboration_score is deliberately still blank — see the last test.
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
const DE = read('ar-app/analytics/data-export.js');
const LA = read('ar-app/analytics/la-module.js');
const CONFIG = read('ar-app/js/research-config.js');

/** DataExport in a realm, with ResearchConfig available as it is on the page. */
function realm({ withConfig = true } = {}) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    if (withConfig) vm.runInContext(CONFIG, ctx);
    vm.runInContext(DE, ctx);
    const de = ctx.window.DataExport || ctx.DataExport;
    assert.ok(de, 'DataExport must be exposed');
    return { de, ctx };
}

const session = (over = {}) => ({
    id: 'sess_1', sessionId: 'sess_1',
    participantId: 'S001', teamName: 'Team Alpha', role: 'navigator',
    scenarioId: 'week-1',
    startTime: '2026-03-01T09:00:00.000Z',
    endTime: '2026-03-01T09:45:00.000Z',
    ...over,
});

const ev = (eventType, data = {}, sessionId = 'sess_1') =>
    ({ eventId: 'e' + Math.round(data.n ?? 0), sessionId, eventType, data });

/** Parse the CSV into { column: value } for the single data row. */
function row(csv) {
    const [head, ...rest] = csv.split('\n');
    const cols = head.split(',');
    const vals = rest[0].split(',');
    return Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
}

test('the outcome columns are populated from the events', () => {
    const { de } = realm();
    const csv = de.sessionsToCSV([session()], [
        ev('location_visit', { locationIndex: 0 }),
        ev('writing_submission', { locationIndex: 0, wordCount: 120 }),
        ev('cases_info_sharing', { locationIndex: 0 }),
        ev('cases_info_sharing', { locationIndex: 0 }),
        ev('location_visit', { locationIndex: 1 }),
        ev('writing_submission', { locationIndex: 1, wordCount: 95 }),
        ev('cases_info_sharing', { locationIndex: 1 }),
    ]);
    const r = row(csv);
    assert.equal(r.final_location, '1');
    assert.equal(r.progress_percentage, '100', 'both of the two stations reached');
    assert.equal(r.total_words_written, '215');
    assert.equal(r.info_sharing_events, '3');
});

test('without the events they are blank — the old behaviour, demonstrated', () => {
    // Same session doc, no event join — exactly what shipped: the doc
    // carries none of the fields, so every column empties.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()]));
    for (const col of ['final_location', 'progress_percentage',
                       'total_words_written', 'info_sharing_events']) {
        assert.equal(r[col], '', `${col} was blank on every row`);
    }
});

test('la-module really does not write any of these keys', () => {
    // The premise. If the session doc ever starts carrying them, the stamped
    // value wins and the row is worth re-reading.
    const at = LA.indexOf('this.sessionData = {');
    assert.notEqual(at, -1);
    const body = LA.slice(at, LA.indexOf('this.isActive = true;', at));
    for (const key of ['currentLocationIndex', 'progressPercentage',
                       'totalWordsWritten', 'collaborationMetrics']) {
        assert.ok(!new RegExp(`\\b${key}\\s*:`).test(body),
            `sessionData must still not carry ${key}`);
    }
});

test('a stamped value wins over the computed one', () => {
    // So the computed column composes with the heartbeat stamp instead of overriding it.
    const { de } = realm();
    const r = row(de.sessionsToCSV(
        [session({ currentLocationIndex: 5, progressPercentage: 42 })],
        [ev('location_visit', { locationIndex: 0 })]));
    assert.equal(r.final_location, '5');
    assert.equal(r.progress_percentage, '42');
});

test('only this session\'s events count', () => {
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()], [
        ev('writing_submission', { locationIndex: 0, wordCount: 100 }),
        ev('writing_submission', { locationIndex: 0, wordCount: 999 }, 'other_session'),
        ev('cases_info_sharing', {}, 'other_session'),
    ]));
    assert.equal(r.total_words_written, '100');
    assert.equal(r.info_sharing_events, '0');
});

test('a location-less event does not report station 1 as reached', () => {
    // The shape: defaulting a missing locationIndex to 0 would say every
    // session with any event at all got to the first station.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()], [
        ev('session_start', {}),
        ev('research_condition', {}),
    ]));
    assert.equal(r.final_location, '', 'no station was demonstrably reached');
    assert.equal(r.progress_percentage, '');
});

test('zero info-sharing is exported as 0, not as blank', () => {
    // A team that shared nothing is an observation. Blank would make it
    // indistinguishable from a session that was never joined.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()],
        [ev('location_visit', { locationIndex: 0 })]));
    assert.equal(r.info_sharing_events, '0');
});

test('a revised submission counts once, at its final length', () => {
    // Summing every writing_submission would double-count a student who
    // revised. research-data-export already treats the latest submission at a
    // location as the finished artifact.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()], [
        ev('writing_submission', { locationIndex: 0, wordCount: 40 }),
        ev('writing_submission', { locationIndex: 0, wordCount: 130 }),
        ev('writing_submission', { locationIndex: 1, wordCount: 70 }),
    ]));
    assert.equal(r.total_words_written, '200', '130 + 70, not 40 + 130 + 70');
});

test('progress reads the shared constant rather than hardcoding it', () => {
    // The finding: a hardcoded 3 locations/scenario when all 14 ship 2. Reading
    // ResearchConfig is what keeps that defect from being reintroduced here.
    assert.match(CONFIG, /STATIONS_PER_SESSION: 2,/);
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()],
        [ev('location_visit', { locationIndex: 0 })]));
    assert.equal(r.progress_percentage, '50', '1 of 2 stations');
});

test('progress can never exceed 100%', () => {
    // A scenario with more locations than the constant must not export 150%.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()],
        [ev('location_visit', { locationIndex: 3 })]));
    assert.equal(r.final_location, '3');
    assert.equal(r.progress_percentage, '100');
});

test('it degrades rather than throwing when ResearchConfig is absent', () => {
    // data-export.js is loaded on pages that may not include the config.
    const { de } = realm({ withConfig: false });
    const r = row(de.sessionsToCSV([session()],
        [ev('location_visit', { locationIndex: 0 })]));
    assert.equal(r.progress_percentage, '50', 'falls back to 2 stations');
});

test('the JSON/parquet variant is fixed too', () => {
    // It read the same absent field, so progress_percentage was null on
    // every row there as well.
    const { de } = realm();
    const out = de.normalizeSessionsForParquet([session()],
        [ev('location_visit', { locationIndex: 1 })]);
    assert.equal(out[0].progress_percentage, 100);
    assert.equal(de.normalizeSessionsForParquet([session()])[0].progress_percentage, null,
        'and without the events it is still null, unchanged');
});

test('both bundle builders now pass the events through', () => {
    // The wiring. Computing the aggregate is useless if the full-export path
    // still calls the one-argument form.
    assert.match(DE, /this\.sessionsToCSV\(data\.sessions, data\.events\)/);
    assert.match(DE, /this\.normalizeSessionsForParquet\(data\.sessions, data\.events\)/);
});

test('an empty event list behaves exactly as before', () => {
    // exportAll can be called with includeEvents:false. That must leave the
    // columns blank, not throw and not invent zeros.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()], []));
    assert.equal(r.final_location, '');
    assert.equal(r.info_sharing_events, '');
});

test('collaboration_score is deliberately NOT reconstructed', () => {
    // It is interdependenceScore, a 0-100 composite of four sub-metrics held
    // in cases-framework's live memory: roles-who-shared and turn balance are
    // derivable from events, negotiation has no emitter at all, and the
    // fourth is infoIntegrationScore — whose value across unvalidated
    // locations is an open measurement decision. Rebuilding three
    // quarters and guessing the rest would replace a blank column with a
    // wrong number. Its writer arrives with an earlier fix.
    const { de } = realm();
    const r = row(de.sessionsToCSV([session()], [
        ev('cases_info_sharing', { locationIndex: 0, role: 'navigator' }),
        ev('cases_turn_taking', { locationIndex: 0, role: 'recorder' }),
    ]));
    assert.equal(r.collaboration_score, '', 'still blank, on purpose');

    // And it populates the moment a writer exists.
    const stamped = row(de.sessionsToCSV(
        [session({ collaborationMetrics: { interdependenceScore: 73 } })], []));
    assert.equal(stamped.collaboration_score, '73');
});
