/**
 * station_duration_sec measured only the fragment after the AR trip.
 *
 * locationStartTime was an in-memory field, re-stamped on every render, and
 * the trip into the AR view is a FULL PAGE NAVIGATION: openARCameraView ends
 * in window.location.href, and scene-viewer's "Begin inspection report"
 * navigates back. Nothing flushed on the way out, and scene-viewer emits no
 * location_duration at all — so the pre-launch briefing and the entire AR
 * segment were dropped, and only the post-return remainder reached the study's
 * time-on-task column.
 *
 * That left ONE exported column meaning two different things: where a
 * location_duration event exists research-analytics-export prefers it, and
 * where one does not it falls back to max-minus-min over the station's events
 * — the full span, AR included. The truncated number is the one that shipped.
 *
 * MEASURED in a browser across the real round trip (4s briefing, 5s in the AR
 * viewer, 5s after returning):
 *
 *   in-memory clock after the return .......  0s
 *   what the flush now records ............. 14s
 *
 * The stored record is scoped to scenario + station, so another station cannot
 * inherit it, and aged out at four hours, because a clock somebody left open
 * is not a student who has been standing at the condenser since yesterday.
 *
 * THE ORDERING IS THE FIX. The resume path renders BEFORE the scenario id is
 * known, so a restore at render time never fires and a scenario-less write at
 * that moment destroys the real record. The elapsed time is therefore read
 * from storage at FLUSH time, and the scenario-less render leaves the stored
 * record alone.
 *
 * BEHAVIOURAL: the real methods are lifted and run.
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
const APP = read('ar-app/app.js');
const KEY = 'marsvet-station-clock';

function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let d = 0, i = at + 5 + sig.length - 1;
    for (; i < src.length; i++) {
        if (src[i] === '{') d++;
        else if (src[i] === '}') { d--; if (d === 0) break; }
    }
    assert.equal(d, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/** An app carrying the four real clock methods over a stubbed localStorage. */
function shell({ stored = null, scenarioId = 'hvac-refrigeration-01', locationIndex = 0 } = {}) {
    const store = new Map();
    if (stored) store.set(KEY, JSON.stringify(stored));
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        JSON, Date, Math, Object, console: { warn() {}, log() {} },
        MV_STATION_CLOCK_KEY: KEY,
        MV_STATION_CLOCK_MAX_AGE_MS: 4 * 60 * 60 * 1000,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n'
        + method(APP, '_openStationClock() {') + ',\n'
        + method(APP, '_stationElapsedSec(locationIndex) {') + ',\n'
        + method(APP, '_writeStationClock(startedAt, locationIndex, scenarioId) {') + ',\n'
        + method(APP, '_readStationClock() {') + ',\n'
        + method(APP, '_clearStationClock() {') + '\n};', ctx);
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
