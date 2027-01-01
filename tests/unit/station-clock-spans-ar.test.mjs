/**
 * station_duration_sec spans the AR trip.
 *
 * locationStartTime is an in-memory field, re-stamped on every render, and the trip into the AR view is a FULL PAGE NAVIGATION:
 * openARCameraView ends in window.location.href, and scene-viewer's "Begin inspection report" navigates back. scene-viewer emits no
 * location_duration, so without a flush on the way out the pre-launch briefing and the whole AR segment would be dropped and only
 * the post-return remainder would reach the time-on-task column. That would give ONE exported column two meanings: where a
 * location_duration event exists research-analytics-export prefers it, and where it does not it falls back to max-minus-min over
 * the station's events, the full span.
 *
 * Measured in a browser across the real round trip (4 s briefing, 5 s in the AR viewer, 5 s after returning), the in-memory clock
 * after the return reads 0 s while the flush records 14 s.
 *
 * The stored record is scoped to scenario + station, so another station cannot inherit it, and ages out at four hours, because a
 * clock somebody left open is not a student who has been standing at the condenser since yesterday.
 *
 * The ordering matters. The resume path renders BEFORE the scenario id is known, so a restore at render time never fires and a
 * scenario-less write at that moment would destroy the real record. The elapsed time is read from storage at FLUSH time, and the
 * scenario-less render leaves the stored record alone.
 *
 * Behavioural: the real methods are lifted and run.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, loadMethod, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const KEY = 'marsvet-station-clock';

/** An app carrying the four real clock methods over a stubbed localStorage. */
function shell({ stored = null, scenarioId = 'hvac-refrigeration-01', locationIndex = 0, clock = Date } = {}) {
    const store = new Map();
    if (stored) store.set(KEY, JSON.stringify(stored));
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        JSON, Date: clock, Math, Object, console: { warn() {}, log() {} },
        MV_STATION_CLOCK_KEY: KEY,
        MV_STATION_CLOCK_MAX_AGE_MS: 4 * 60 * 60 * 1000,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n'
        + method(APP, '_openStationClock') + ',\n'
        + method(APP, '_stationElapsedSec') + ',\n'
        + method(APP, '_writeStationClock') + ',\n'
        + method(APP, '_readStationClock') + ',\n'
        + method(APP, '_clearStationClock') + '\n};', ctx);
    Object.assign(ctx.app, {
        currentLocationIndex: locationIndex,
        currentScenario: scenarioId ? { id: scenarioId } : null,
        locationStartTime: null,
        _timedLocationIndex: null,
    });
    return { app: ctx.app, stored: () => (store.has(KEY) ? JSON.parse(store.get(KEY)) : null) };
}

test('the constants are the ones the shell uses', () => {
    assert.match(APP, /const MV_STATION_CLOCK_KEY = 'marsvet-station-clock';/);
    assert.match(APP, /const MV_STATION_CLOCK_MAX_AGE_MS = 4 \* 60 \* 60 \* 1000;/);
});

// ── the round trip ───────────────────────────────────────────────────────────

test('arriving at a station persists when the student got there', () => {
    const s = shell();
    s.app._openStationClock();
    const rec = s.stored();
    assert.equal(rec.locationIndex, 0);
    assert.equal(rec.scenarioId, 'hvac-refrigeration-01');
    assert.ok(Math.abs(Date.now() - rec.startedAt) < 2000);
});

test('the elapsed time spans the AR trip, not the fragment after it', () => {
    // The shape the browser produced: stored start is 14s old, the in-memory
    // one was re-stamped at boot a moment ago.
    const s = shell({ stored: { startedAt: Date.now() - 14000, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' } });
    s.app.locationStartTime = Date.now() - 200;
    const secs = s.app._stationElapsedSec(0);
    assert.ok(secs >= 13 && secs <= 16, 'expected ~14s, got ' + secs);
});

test('a render before the scenario is known leaves the record alone', () => {
    // What destroyed the record: the resume path renders on boot with no
    // scenario id, and a scenario-less write overwrote the real arrival time.
    const good = { startedAt: Date.now() - 14000, locationIndex: 0,
                   scenarioId: 'hvac-refrigeration-01' };
    const s = shell({ stored: good, scenarioId: null });
    s.app._openStationClock();
    assert.deepEqual(s.stored(), good, 'the pre-AR arrival time must survive');
    assert.ok(s.app.locationStartTime, 'but the page still gets a working in-memory clock');
});

test('and once the scenario IS known, the stored start is adopted', () => {
    const started = Date.now() - 9000;
    const s = shell({ stored: { startedAt: started, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' } });
    s.app._openStationClock();
    assert.equal(s.app.locationStartTime, started);
    assert.equal(s.app._timedLocationIndex, 0);
});

// ── it must not over-report ──────────────────────────────────────────────────

test('another station does not inherit this one', () => {
    const s = shell({ stored: { startedAt: Date.now() - 600000, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' },
                      locationIndex: 1 });
    s.app._openStationClock();
    assert.equal(s.app._timedLocationIndex, 1);
    assert.ok(Date.now() - s.app.locationStartTime < 2000, 'station 1 starts now');
    assert.equal(s.stored().locationIndex, 1);
});

test('nor another scenario', () => {
    const s = shell({ stored: { startedAt: Date.now() - 600000, locationIndex: 0,
                                scenarioId: 'tourism-01' } });
    s.app._openStationClock();
    assert.ok(Date.now() - s.app.locationStartTime < 2000);
    assert.equal(s.stored().scenarioId, 'hvac-refrigeration-01');
});

test('a clock left open yesterday is ignored', () => {
    const s = shell({ stored: { startedAt: Date.now() - 26 * 60 * 60 * 1000, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' } });
    s.app._openStationClock();
    assert.ok(Date.now() - s.app.locationStartTime < 2000,
        'a ten-hour station is a stale clock, not a measurement');
});

test('a start in the future is ignored too', () => {
    const s = shell({ stored: { startedAt: Date.now() + 60000, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' } });
    s.app._openStationClock();
    assert.ok(Math.abs(Date.now() - s.app.locationStartTime) < 2000);
});

test('corrupt storage falls back to a fresh clock', () => {
    const s = shell();
    s.app._writeStationClock(Date.now(), 0, 'hvac-refrigeration-01');
    // Overwrite with junk the way a quota-truncated write would.
    s.app.locationStartTime = null;
    const ctxStore = s.stored();
    assert.ok(ctxStore, 'precondition');
    const s2 = shell({ stored: { locationIndex: 0, scenarioId: 'hvac-refrigeration-01' } });
    s2.app._openStationClock();
    assert.ok(Date.now() - s2.app.locationStartTime < 2000, 'no startedAt means no clock');
});

test('with neither clock, the elapsed time is zero, not NaN', () => {
    const s = shell();
    assert.equal(s.app._stationElapsedSec(0), 0);
});

test('closing the station clears the record', () => {
    const s = shell({ stored: { startedAt: Date.now() - 5000, locationIndex: 0,
                                scenarioId: 'hvac-refrigeration-01' } });
    s.app._clearStationClock();
    assert.equal(s.stored(), null);
});

test('resuming a paused lesson leaves one visit and the full duration for the next arrival', () => {
    let now = 100000;
    const { app } = shell({ clock: { now: () => now } });
    const events = [];
    const window = {
        LA: {
            trackLocationVisit: i => events.push(['visit', i]),
            trackLocationDuration: (i, seconds) => events.push(['duration', i, seconds])
        },
        i18nT: (_, fallback) => fallback
    };
    const document = { getElementById: () => ({ style: {} }) };
    const location = { content: {} };
    app.currentScenario.locations = [location, location];
    Object.assign(app, {
        renderCurrentLocation: loadMethod(APP, 'renderCurrentLocation', { window, document }),
        _persistActiveScenario() {}, _armTeamShareSync() {}, _enterSeat() {}, _renderTrainingGuide() {},
        _renderLocationScene() {}, getText() {}, _renderScenarioText() {}, renderKeyInformation() {},
        renderInfoOverlay() {}, renderVocabulary() {}, _refreshLocationNav() {}, _renderLocationDots() {},
        showRoleActions() {}
    });
    app.renderCurrentLocation();
    now += 15000;
    app.renderCurrentLocation(); // The teacher resumes, still at station 1.
    assert.deepEqual(events, [['visit', 0]]);
    now += 30000;
    app.currentLocationIndex = 1;
    app.renderCurrentLocation();
    assert.deepEqual(events, [['visit', 0], ['duration', 0, 45], ['visit', 1]]);
});

// ── the wiring ───────────────────────────────────────────────────────────────

test('both flush sites read the persisted clock', () => {
    // renderCurrentLocation on arrival at the next station, and showCompletion
    // for the last one. If either goes back to subtracting locationStartTime
    // directly, that station loses its AR segment again.
    const uses = (APP.match(/this\._stationElapsedSec\(this\._timedLocationIndex\)/g) || []).length;
    assert.equal(uses, 2, 'expected both flush sites, found ' + uses);
    assert.ok(!/Math\.round\(\(Date\.now\(\) - this\.locationStartTime\) \/ 1000\);\s*\n\s*if \(duration > 2\)/
        .test(APP), 'the old in-memory subtraction must be gone from the flush paths');
});

test('the clock is swept by the handover and erasure wipes', () => {
    // Both sweep the keyspace and keep a PRESERVE set, so a new key is removed
    // by default. The test pins that nobody adds it to either allowlist: a station
    // clock surviving a device handover would attribute one student's time to
    // the next.
    const app = APP.slice(APP.indexOf('const preserve = new Set('));
    const preserveLine = app.slice(0, app.indexOf('\n'));
    assert.ok(!preserveLine.includes('station-clock'), 'erasure must remove it');
    assert.ok(!read('ar-app/firebase-config.js').includes('marsvet-station-clock'),
        'the handover sweep must remove it too');
});
