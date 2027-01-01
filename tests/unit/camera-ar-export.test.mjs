/**
 * Camera AR mode: ar_camera_fallback reaches the research export.
 *
 * The camera mode logs one event when a station falls back to the screen
 * view: ar_camera_fallback {scenario, location, role, reason}, the same
 * scenario / location / role fields as ar_overlay_activated (location is the
 * 0-based station index). The stations tables of
 * analytics/research-analytics-export.js (stations, stations_export and the
 * station metrics) append two columns:
 *   ar_camera_fallbacks         how many fallbacks the station had (AR rows),
 *   ar_camera_fallback_reasons  their reasons in order, ';'-separated,
 * and both are null on paper rows, like every other AR-view measure.
 *
 * The event deliberately carries no `locationIndex`, so groupByStation never
 * files it into a station's events: a station's duration (taken from its
 * events when no location_duration exists) cannot move because the camera
 * fell back. The columns read the session's events instead.
 *
 * BEHAVIOURAL: the shipped module runs in node:vm with stubbed reads.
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

function researchExport({ sessions = [], events = [] } = {}) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() { throw new Error('the export wrote to storage'); }, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/js/research-config.js', 'ar-app/js/pseudonymised-ids.js', 'ar-app/js/contribution-types.js',
        'ar-app/js/observer-codes.js', 'ar-app/analytics/erasure-filter.js', 'ar-app/analytics/research-analytics-export.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = null;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPaperMicroSurveys = async () => [];
    ex.getStationMetrics = async () => [];
    ex.getPretestSurveys = async () => [];
    ex.getPosttestSurveys = async () => [];
    ex.getDelayedSurveys = async () => [];
    return ex;
}

let seq = 0;
const ev = (sessionId, eventType, data, min) =>
    ({ eventId: 'e' + (++seq), sessionId, eventType, data, timestamp: `2026-03-08T10:${String(min).padStart(2, '0')}:00.000Z` });
const session = (sessionId, participantId, condition) => ({
    sessionId, participantId, teamId: 'T001', classId: 'C01', role: 'navigator', condition,
    scenarioId: 'hvac-refrigeration-01', weekNumber: 1,
    startTime: '2026-03-08T10:00:00.000Z', endTime: '2026-03-08T10:45:00.000Z',
});
const AR = session('sess_ar', 'S001', 'AR_ASYMMETRIC');
const PAPER = session('sess_p', 'S002', 'PAPER_ASYMMETRIC');
const fb = (s, location, reason, min) => ev(s.sessionId, 'ar_camera_fallback',
    { scenario: 'hvac-refrigeration-01', location, role: 'navigator', reason }, min);
const EVENTS = [
    // Station 1: the camera was refused, then the card was not found after a retry.
    ev(AR.sessionId, 'writing_submission', { locationIndex: 0, wordCount: 30, responseText: 'a' }, 10),
    fb(AR, 0, 'denied', 5),
    fb(AR, 0, 'no_lock', 7),
    ev(AR.sessionId, 'writing_submission', { locationIndex: 1, wordCount: 30, responseText: 'b' }, 30),
    // Station 2: locked, no fallback. Station 2 of the paper session.
    ev(PAPER.sessionId, 'writing_submission', { locationIndex: 0, wordCount: 25, responseText: 'c' }, 12),
    fb(PAPER, 0, 'error', 3),   // cannot happen (paper never opens the AR view), and must not count
];

test('each station row carries its camera fallbacks, appended at the end', async () => {
    const ex = researchExport({ sessions: [AR, PAPER], events: EVENTS });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.equal(row('sess_ar', 1).ar_camera_fallbacks, 2);
    assert.equal(row('sess_ar', 1).ar_camera_fallback_reasons, 'denied;no_lock');
    assert.equal(row('sess_ar', 2).ar_camera_fallbacks, 0, 'a station that locked: a measured 0');
    assert.equal(row('sess_ar', 2).ar_camera_fallback_reasons, '');
    assert.equal(row('sess_p', 1).ar_camera_fallbacks, null, 'paper: no AR view, so no value');
    assert.equal(row('sess_p', 1).ar_camera_fallback_reasons, null);

    const header = (await ex.exportStations({ format: 'csv' })).replace(/^﻿/, '').split('\n')[0].split(',');
    // study_type was appended after them (same-tool-study.test.mjs).
    assert.deepEqual(header.slice(-17, -1), ['scenario_kind', 'ar_camera_fallbacks', 'ar_camera_fallback_reasons', 'ar_camera_live_sec', 'ar_camera_held_sec',
        'ar_camera_room_sec', 'ar_camera_picture_sec', 'ar_camera_models_sec', 'ar_camera_tilt_sec', 'ar_camera_tapped_3d',
        'ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped',
        'ar_camera_other_cards', 'ar_camera_other_card_stations'], 'appended after every earlier column');
    const exported = (await ex.exportStationsCSV()).replace(/^﻿/, '').split('\n')[0].split(',');
    assert.deepEqual(exported.slice(-16, -1), ['ar_camera_fallbacks', 'ar_camera_fallback_reasons', 'ar_camera_live_sec', 'ar_camera_held_sec',
        'ar_camera_room_sec', 'ar_camera_picture_sec', 'ar_camera_models_sec', 'ar_camera_tilt_sec', 'ar_camera_tapped_3d',
        'ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped',
        'ar_camera_other_cards', 'ar_camera_other_card_stations'], 'stations_export too');
});

// How much of the camera view was live AR. ar_camera_time reports each visit's running totals; the last counts.
const camTime = (s, location, visit, live_s, held_s, search_s, final, min) => ev(s.sessionId, 'ar_camera_time',
    { scenario: 'hvac-refrigeration-01', location, role: 'navigator', visit, live_s, held_s, search_s, final }, min);
test('each station row carries its camera view time, live and held: per visit its last report, summed over visits', async () => {
    const events = [...EVENTS,
        camTime(AR, 0, 'v1', 12.5, 3, 1, false, 6), camTime(AR, 0, 'v1', 20.5, 30, 2, true, 9),   // one visit, two reports
        camTime(AR, 0, 'v2', 4, 1.5, 0, true, 20),                                                  // a second visit
        camTime(PAPER, 0, 'x', 5, 5, 5, true, 4)];                                                  // cannot happen; must not count
    const ex = researchExport({ sessions: [AR, PAPER], events });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.equal(row('sess_ar', 1).ar_camera_live_sec, 24.5);
    assert.equal(row('sess_ar', 1).ar_camera_held_sec, 31.5);
    assert.equal(row('sess_ar', 2).ar_camera_live_sec, null, 'nothing reported: no value, not a measured 0');
    assert.equal(row('sess_ar', 2).ar_camera_held_sec, null);
    assert.equal(row('sess_p', 1).ar_camera_live_sec, null, 'paper: no AR view');
    assert.equal(row('sess_p', 1).ar_camera_held_sec, null);
    for (const list of Object.values(ex.groupByStation(events.filter((x) => x.sessionId === 'sess_ar')))) {
        assert.ok(!list.some((x) => x.eventType === 'ar_camera_time'), 'never in a station\'s own events');
    }
    // Reports from before the live picture carry no room_s or picture_s: no value, not a measured 0.
    assert.equal(row('sess_ar', 1).ar_camera_room_sec, null);
    assert.equal(row('sess_ar', 1).ar_camera_picture_sec, null);
});

// With the live picture (DEPTH-ALL): of that time, the seconds the 3D room was
// shown, and of those the seconds it was cut from the camera's picture of the card.
test('each station row carries the seconds its 3D room was shown and cut from the camera\'s picture', async () => {
    const withRoom = (location, visit, live_s, held_s, room_s, picture_s, min) => ev(AR.sessionId, 'ar_camera_time',
        { scenario: 'hvac-refrigeration-01', location, role: 'navigator', visit, live_s, held_s, search_s: 1, room_s, picture_s, final: true }, min);
    const events = [...EVENTS,
        withRoom(0, 'v1', 10, 5, 9, 4, 6), withRoom(0, 'v1', 20, 8, 26, 15, 9),    // one visit, two reports: the last counts
        withRoom(0, 'v2', 6, 0, 6, 5.5, 20),                                       // a second visit
        // An older build's report at another station: no room fields.
        ev(AR.sessionId, 'ar_camera_time', { scenario: 'hvac-refrigeration-01', location: 1, role: 'navigator', visit: 'w', live_s: 3, held_s: 1, search_s: 0, final: true }, 30)];
    const ex = researchExport({ sessions: [AR, PAPER], events });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.equal(row('sess_ar', 1).ar_camera_room_sec, 32);
    assert.equal(row('sess_ar', 1).ar_camera_picture_sec, 20.5);
    assert.equal(row('sess_ar', 1).ar_camera_live_sec, 26, 'the live and held sums as before');
    assert.equal(row('sess_ar', 2).ar_camera_live_sec, 3);
    assert.equal(row('sess_ar', 2).ar_camera_room_sec, null, 'reported before the fields: no value, not a measured 0');
    assert.equal(row('sess_ar', 2).ar_camera_picture_sec, null);
    assert.equal(row('sess_p', 1).ar_camera_room_sec, null, 'paper: no AR view');
});

// The 3D models and the tilt (MODELS-3D): of the room's time, the seconds its
// parts were drawn as their models and turned by the motion sensors, and
// whether "Tap to see in 3D" had been tapped by a visit's last report.
test('each station row carries the seconds the 3D models showed and the sensors turned the room, and the 3D tap', async () => {
    const withModels = (location, visit, live_s, room_s, models_s, tilt_s, tapped_3d, min) => ev(AR.sessionId, 'ar_camera_time',
        { scenario: 'hvac-refrigeration-01', location, role: 'navigator', visit, live_s, held_s: 0, search_s: 1, room_s, picture_s: 0, models_s, tilt_s, tapped_3d, final: true }, min);
    const events = [...EVENTS,
        withModels(0, 'v1', 10, 9, 0, 0, false, 6), withModels(0, 'v1', 20, 18, 7.5, 12, true, 9),   // tapped during the visit: its last report counts
        withModels(0, 'v2', 6, 6, 5, 6, true, 20),                                                  // a second visit
        // Before the logging build: room time, none of the three.
        ev(AR.sessionId, 'ar_camera_time', { scenario: 'hvac-refrigeration-01', location: 1, role: 'navigator', visit: 'w', live_s: 3, held_s: 1, search_s: 0, room_s: 3, picture_s: 0, final: true }, 30)];
    const ex = researchExport({ sessions: [AR, PAPER], events });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.equal(row('sess_ar', 1).ar_camera_models_sec, 12.5);
    assert.equal(row('sess_ar', 1).ar_camera_tilt_sec, 18);
    assert.equal(row('sess_ar', 1).ar_camera_tapped_3d, true);
    assert.equal(row('sess_ar', 1).ar_camera_room_sec, 24, 'the room as before');
    assert.equal(row('sess_ar', 2).ar_camera_room_sec, 3);
    assert.equal(row('sess_ar', 2).ar_camera_models_sec, null, 'reported before the fields: no value, not a measured 0');
    assert.equal(row('sess_ar', 2).ar_camera_tilt_sec, null);
    assert.equal(row('sess_ar', 2).ar_camera_tapped_3d, null);
    assert.equal(row('sess_p', 1).ar_camera_models_sec, null, 'paper: no AR view');
    assert.equal(row('sess_p', 1).ar_camera_tapped_3d, null);
    // Reported, and never tapped: a measured false and 0.
    const ex2 = researchExport({ sessions: [AR], events: [...EVENTS, withModels(0, 'u', 5, 5, 0, 0, false, 6)] });
    const r2 = JSON.parse(await ex2.exportStations({ format: 'json' })).find((r) => r.station_number === 1);
    assert.equal(r2.ar_camera_tapped_3d, false);
    assert.equal(r2.ar_camera_models_sec, 0);
});

test('the fallback event never joins a station\'s own events', async () => {
    const ex = researchExport();
    const grouped = ex.groupByStation(EVENTS.filter((e) => e.sessionId === 'sess_ar'));
    for (const list of Object.values(grouped)) {
        assert.ok(!list.some((e) => e.eventType === 'ar_camera_fallback'), 'so a station\'s duration cannot move');
    }
    // The station's duration from its own events is what it was without the camera.
    const ex2 = researchExport({ sessions: [AR], events: EVENTS.filter((e) => e.eventType !== 'ar_camera_fallback') });
    const without = JSON.parse(await ex2.exportStations({ format: 'json' }));
    const ex3 = researchExport({ sessions: [AR], events: EVENTS });
    const withFb = JSON.parse(await ex3.exportStations({ format: 'json' }));
    for (const r of without) {
        const w = withFb.find((x) => x.station_number === r.station_number);
        for (const k of Object.keys(r)) {
            if (k === 'ar_camera_fallbacks' || k === 'ar_camera_fallback_reasons') continue;
            assert.deepEqual(w[k], r[k], `${k} changed because of a camera fallback`);
        }
    }
});

test('the camera mode logs the event with the fields ar_overlay_activated carries', () => {
    const MODE = read('ar-app/js/camera-mode.js');
    const OV = read('ar-app/js/ar-overlay.js');
    assert.match(MODE, /global\.LA\.logEvent\('ar_camera_fallback', \{\s*scenario: info\.scenarioId, location: info\.locationIndex, role: info\.role, reason: reason\s*\}\);/);
    assert.match(OV, /logEvent\('ar_overlay_activated', \{ scenario: ctx\.scenarioId, location: ctx\.locationIndex, role: ctx\.role,/);
    // ...and no other event but where the view's time went (ar_camera_time, below),
    // the student's camera button (ar_camera_choice) and another station's card
    // in the camera (ar_camera_other_card).
    assert.deepEqual([...MODE.matchAll(/logEvent\('([a-z_]+)'/g)].map((m) => m[1]).sort(),
        ['ar_camera_choice', 'ar_camera_fallback', 'ar_camera_other_card', 'ar_camera_time']);
    assert.match(MODE, /global\.LA\.logEvent\('ar_camera_other_card', \{\s*scenario: info\.scenarioId, location: info\.locationIndex, role: info\.role,\s*card_scenario: t\.scenarioId, card_location: t\.locationIndex\s*\}\);/);
    assert.match(MODE, /global\.LA\.logEvent\('ar_camera_choice', \{\s*scenario: info\.scenarioId, location: info\.locationIndex, role: info\.role, on: !!on\s*\}\);/);
    assert.match(MODE, /global\.LA\.logEvent\('ar_camera_time', \{\s*scenario: c\.info\.scenarioId, location: c\.info\.locationIndex, role: c\.info\.role, visit: c\.visit,/);
    assert.match(MODE, /room_s: \+\(t\.room \/ 1000\)\.toFixed\(1\), picture_s: \+\(t\.picture \/ 1000\)\.toFixed\(1\),\s*models_s: \+\(t\.models \/ 1000\)\.toFixed\(1\), tilt_s: \+\(t\.tilt \/ 1000\)\.toFixed\(1\),\s*tapped_3d: tapped3d\(\), final: !!final/);
    assert.ok(!/logEvent\(/.test(read('ar-app/js/station-cards.js')) && !/logEvent\(/.test(read('ar-app/js/camera-ar-config.js')));
});

// Another station's card in the camera (CARD-PICTURES): one event per
// sighting, two columns appended at the end.
const other = (s, location, card_location, min) => ev(s.sessionId, 'ar_camera_other_card',
    { scenario: 'hvac-refrigeration-01', location, role: 'navigator', card_scenario: 'hvac-refrigeration-01', card_location }, min);
test('each station row carries the other stations\' cards the camera saw there', async () => {
    const events = [...EVENTS, other(AR, 0, 1, 4), other(AR, 0, 1, 6), other(AR, 1, 0, 20), other(PAPER, 0, 1, 2)];
    const ex = researchExport({ sessions: [AR, PAPER], events });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.equal(row('sess_ar', 1).ar_camera_other_cards, 2);
    assert.equal(row('sess_ar', 1).ar_camera_other_card_stations, '2;2', 'the cards\' stations, 1-based');
    assert.equal(row('sess_ar', 2).ar_camera_other_cards, 1);
    assert.equal(row('sess_ar', 2).ar_camera_other_card_stations, '1');
    assert.equal(row('sess_p', 1).ar_camera_other_cards, null, 'paper: no AR view, so no value');
    assert.equal(row('sess_p', 1).ar_camera_other_card_stations, null);
    // None seen: a measured 0.
    const none = JSON.parse(await researchExport({ sessions: [AR], events: EVENTS }).exportStations({ format: 'json' }));
    assert.deepEqual(none.map((r) => [r.ar_camera_other_cards, r.ar_camera_other_card_stations]), none.map(() => [0, '']));
    // The event never joins a station's own events, so no other column moves.
    for (const list of Object.values(ex.groupByStation(events.filter((e) => e.sessionId === 'sess_ar')))) {
        assert.ok(!list.some((e) => e.eventType === 'ar_camera_other_card'));
    }
    for (const r of none) {
        const w = rows.find((x) => x.session_id === 'sess_ar' && x.station_number === r.station_number);
        for (const k of Object.keys(r)) {
            if (k === 'ar_camera_other_cards' || k === 'ar_camera_other_card_stations') continue;
            assert.deepEqual(w[k], r[k], `${k} changed because of another card`);
        }
    }
});

test('the CARD-PICTURES seam names the event, the columns and the date', () => {
    const src = read('ar-app/analytics/export-seams.js');
    const at = src.indexOf("id: 'CARD-PICTURES'");
    assert.ok(at > 0, 'the seam is listed');
    const block = src.slice(at, src.indexOf('}]', at) + 2);
    for (const w of ['ar_camera_other_card', 'ar_camera_other_cards', 'ar_camera_other_card_stations', 'no QR code',
        'js/camera-mode.js', 'js/station-cards.js', '11 December 2026', 'no_lock']) {
        assert.ok(block.includes(w), `the seam names ${w}`);
    }
    assert.ok(block.includes("affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned']"), 'AR arms only');
    assert.ok(block.includes("fixCommittedUtc: '2026-12-11'"));
});
