/**
 * The first render of another lesson must not flush yesterday's station
 * into the new session. The research export uses the first duration it sees.
 * The same clock still spans the trip to the scene and back.
 *
 * Fails against the unmodified tree: 3 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const src = appSource();
const now = 5000000;
const arrival = now - 900000;

function admit(sessionId, story, reload = false) {
    const store = new Map();
    const localStorage = {
        getItem: k => store.get(k), setItem: (k, v) => store.set(k, v),
        removeItem: k => store.delete(k)
    };
    const window = { SessionJoin: { getActive: () => ({ sessionId: 'first' }) } };
    const scope = {
        localStorage, window, Date: { now: () => now },
        MV_STATION_CLOCK_KEY: 'marsvet-station-clock', MV_STATION_CLOCK_MAX_AGE_MS: 14400000
    };
    const app = {
        _liveSession: reload ? null : { sessionId: 'first' },
        currentLocationIndex: 0, currentScenario: { id: 'one' },
        locationStartTime: reload ? null : arrival, sessionStartTime: reload ? null : arrival,
        _cacheActiveSession() {}, _dropIntoLiveScenario() {}, _endPhaseLog() {}
    };
    for (const name of ['_readStationClock', '_writeStationClock', '_clearStationClock',
        '_stationElapsedSec', '_openStationClock', '_onLiveSessionSnapshot']) {
        app[name] = loadMethod(src, name, scope);
    }
    app._writeStationClock(arrival, 0, 'one');
    app._onLiveSessionSnapshot([{ data: () => ({
        sessionId, state: 'active', scenarioId: story, liveStartTimeMs: now, durationMs: 2700000
    }) }]);
    app.currentScenario = { id: story };
    const before = app.locationStartTime;
    app._openStationClock();
    return { before, lesson: app.sessionStartTime, duration: app._stationElapsedSec(0) };
}

test('another run of the same story gets no previous station or completion time', () => {
    assert.deepEqual(admit('second', 'one'), { before: null, lesson: null, duration: 0 });
});

test('a different story has nothing to flush at its first render', () => {
    assert.equal(admit('second', 'two').before, null);
});

test('the previous lesson’s stored clock also expires after a reload', () => {
    assert.equal(admit('second', 'one', true).duration, 0);
});

test('returning to the same lesson preserves the fifteen minutes', () => {
    assert.equal(admit('first', 'one', true).duration, 900);
});
