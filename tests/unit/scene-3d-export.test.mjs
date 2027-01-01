/**
 * A teacher's scene in 3D: ar_scene_3d_time reaches the research export.
 *
 * js/scene-3d.js logs ar_scene_3d_time {scenario, location, role, visit,
 * shown_s, models_s, turn_s, tapped_3d, final} for each visit at which "See in
 * 3D" was offered (a station whose picture is a teacher's scene with objects
 * placed on it): the visit's running totals when the view is turned off and
 * when the page is hidden, and once more at the visit's end (final), with no
 * time where the view was never shown. The stations tables of
 * analytics/research-analytics-export.js append four columns (SCENE-3D):
 *   ar_scene_3d_sec         the seconds the 3D view was shown,
 *   ar_scene_3d_models_sec  of them, the seconds its objects were drawn as
 *                           their 3D models,
 *   ar_scene_3d_turn_sec    of them, the seconds it was being turned,
 *   ar_scene_3d_tapped      whether "See in 3D" had been tapped on the page by
 *                           a visit's last report,
 * per visit its largest report, summed over the station's visits: 0 and false
 * where the view was offered and not used, null where nothing was reported
 * (paper, a station that did not offer it, rows before the event).
 *
 * Like the camera's events, it carries `location` (the 0-based station index)
 * and no `locationIndex`, so groupByStation never files it into a station's
 * events, and a station's duration cannot move.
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

const SCENARIO = 'custom-science-lab-3d';
let seq = 0;
const ev = (sessionId, eventType, data, min) =>
    ({ eventId: 'e' + (++seq), sessionId, eventType, data, timestamp: `2026-12-11T10:${String(min).padStart(2, '0')}:00.000Z` });
const session = (sessionId, participantId, condition) => ({
    sessionId, participantId, teamId: 'T001', classId: 'C01', role: 'navigator', condition,
    scenarioId: SCENARIO, weekNumber: 1,
    startTime: '2026-12-11T10:00:00.000Z', endTime: '2026-12-11T10:45:00.000Z',
});
const AR = session('sess_ar', 'S001', 'AR_ASYMMETRIC');
const PAPER = session('sess_p', 'S002', 'PAPER_ASYMMETRIC');
const report = (s, location, visit, shown_s, models_s, turn_s, tapped_3d, final, min, scenario = SCENARIO) =>
    ev(s.sessionId, 'ar_scene_3d_time', { scenario, location, role: 'navigator', visit, shown_s, models_s, turn_s, tapped_3d, final }, min);
const STATIONS = [
    ev(AR.sessionId, 'writing_submission', { locationIndex: 0, wordCount: 30, responseText: 'a' }, 10),
    ev(AR.sessionId, 'writing_submission', { locationIndex: 1, wordCount: 30, responseText: 'b' }, 25),
    ev(AR.sessionId, 'writing_submission', { locationIndex: 2, wordCount: 30, responseText: 'c' }, 40),
    ev(PAPER.sessionId, 'writing_submission', { locationIndex: 0, wordCount: 25, responseText: 'd' }, 12),
];
const EVENTS = [...STATIONS,
    // Station 1: the view turned off once and the visit left (its last report
    // counts), then a second visit that did not use it, after the page's tap.
    report(AR, 0, 'v1', 6, 5, 2, true, false, 4), report(AR, 0, 'v1', 14.5, 12, 9.5, true, true, 8),
    report(AR, 0, 'v2', 0, 0, 0, true, true, 9),
    // Another scenario's report at the same index must not count.
    report(AR, 0, 'x', 50, 50, 50, true, true, 9, 'some-other-scenario'),
    // Station 2: offered, never used.
    report(AR, 1, 'v3', 0, 0, 0, false, true, 24),
    // Station 3: nothing (a scene without placed objects).
    // Paper: cannot happen (paper never opens the screen view) and must not count.
    report(PAPER, 0, 'p', 5, 5, 5, true, true, 11),
];

test('each station row carries its 3D scene time: per visit its largest report, summed over visits', async () => {
    const ex = researchExport({ sessions: [AR, PAPER], events: EVENTS });
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid, n) => rows.find((r) => r.session_id === sid && r.station_number === n);
    assert.deepEqual([row('sess_ar', 1).ar_scene_3d_sec, row('sess_ar', 1).ar_scene_3d_models_sec, row('sess_ar', 1).ar_scene_3d_turn_sec,
        row('sess_ar', 1).ar_scene_3d_tapped], [14.5, 12, 9.5, true]);
    assert.deepEqual([row('sess_ar', 2).ar_scene_3d_sec, row('sess_ar', 2).ar_scene_3d_models_sec, row('sess_ar', 2).ar_scene_3d_turn_sec,
        row('sess_ar', 2).ar_scene_3d_tapped], [0, 0, 0, false], 'offered and not used: a measured 0 and false');
    for (const k of ['ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped']) {
        assert.equal(row('sess_ar', 3)[k], null, `${k}: not offered, so no value`);
        assert.equal(row('sess_p', 1)[k], null, `${k}: paper, no screen view`);
    }
    // The camera's columns are untouched by the scene's events.
    assert.equal(row('sess_ar', 1).ar_camera_live_sec, null);

    const header = (await ex.exportStations({ format: 'csv' })).replace(/^﻿/, '').split('\n')[0].split(',');
    // Appended after every earlier column; the other stations' cards
    // (CARD-PICTURES) and the study type came after them.
    assert.deepEqual(header.slice(-8, -3), ['ar_camera_tapped_3d', 'ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec',
        'ar_scene_3d_tapped'], 'appended after every earlier column');
    const exported = (await ex.exportStationsCSV()).replace(/^﻿/, '').split('\n')[0].split(',');
    assert.deepEqual(exported.slice(-7, -3), ['ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped'],
        'stations_export too');
});

test('a visit\'s largest report counts, even when an earlier one arrives later', async () => {
    const events = [...STATIONS, report(AR, 0, 'v1', 20, 15, 10, true, true, 8), report(AR, 0, 'v1', 7, 5, 3, true, false, 9)];
    const ex = researchExport({ sessions: [AR], events });
    const r = JSON.parse(await ex.exportStations({ format: 'json' })).find((x) => x.station_number === 1);
    assert.deepEqual([r.ar_scene_3d_sec, r.ar_scene_3d_models_sec, r.ar_scene_3d_turn_sec], [20, 15, 10]);
});

test('the scene\'s event never joins a station\'s own events, so a station\'s duration cannot move', async () => {
    const ex = researchExport();
    const ar = EVENTS.filter((e) => e.sessionId === 'sess_ar');
    for (const list of Object.values(ex.groupByStation(ar))) {
        assert.ok(!list.some((e) => e.eventType === 'ar_scene_3d_time'));
    }
    const without = researchExport();
    assert.deepEqual(Object.keys(ex.groupByStation(ar)), Object.keys(without.groupByStation(STATIONS.filter((e) => e.sessionId === 'sess_ar'))));
});

// The seam's id is pinned with the others, on a real load, in
// export-seams-reachable.test.mjs; here, what it says.
test('the SCENE-3D seam names the event and the four columns', () => {
    const src = read('ar-app/analytics/export-seams.js');
    const at = src.indexOf("id: 'SCENE-3D'");
    assert.ok(at > 0, 'the seam is listed');
    const block = src.slice(at, src.indexOf('}]', at) + 2);
    for (const w of ['ar_scene_3d_time', 'ar_scene_3d_sec', 'ar_scene_3d_models_sec', 'ar_scene_3d_turn_sec', 'ar_scene_3d_tapped',
        'js/scene-3d.js', '10 December 2026']) {
        assert.ok(block.includes(w), `the seam names ${w}`);
    }
    assert.ok(block.includes("affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned']"), 'AR arms only');
});
