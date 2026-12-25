/**
 * The teacher moves a student to another team in the lesson, and the student opens the same story there. The station's
 * clock belongs to the visit with the team that was left (the end page's story clock starts anew already).
 *
 * Without the fix the first station with the new team holds the minutes with the old one, or, when the student had come
 * as far as the second station, the new team's session gets a row for that station, which it has not reached.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const src = appSource();
const ARRIVED = 5_000_000;
const MIN = 60_000;

/** What a station page does with the clocks as it opens (showARScreen), as shipped. */
const from = src.indexOf('const continuing = this.locationStartTime && this._timedScenarioId');
const END = 'if (!continuing) this._openStationClock();\n        }';
const arrival = src.slice(from, src.indexOf(END, from) + END.length);

function moved(station) {
    let now = ARRIVED;
    const rows = [];
    const store = new Map();
    const localStorage = {
        getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
    };
    const window = { LA: { trackLocationDuration: (loc, sec) => rows.push([loc, sec]), endSession() {} } };
    const scope = {
        localStorage, window, console: { warn() {} }, Date: { now: () => now },
        firebase: { auth: () => ({ currentUser: null }) },
        MV_STATION_CLOCK_KEY: 'marsvet-station-clock', MV_STATION_CLOCK_MAX_AGE_MS: 14400000,
    };
    const app = { teamId: 'T001', currentScenario: { id: 'one' }, currentLocationIndex: station, _clearLiveSessionEnded() {}, _endHandedIn() {} };
    for (const name of ['_readStationClock', '_writeStationClock', '_clearStationClock', '_stationElapsedSec',
        '_openStationClock', '_onTeamMembershipLost']) app[name] = loadMethod(src, name, scope);
    // eslint-disable-next-line no-new-func
    const open = new Function('window', arrival);
    open.call(app, window);
    now += 20 * MIN;                                   // twenty minutes with the old team
    app._onTeamMembershipLost('removed-from-team');
    assert.equal(app.teamId, null);
    now += MIN;                                        // the new team, and the same story from its start
    Object.assign(app, { teamId: 'T002', currentScenario: { id: 'one' }, currentLocationIndex: 0, locationStartTime: now });
    open.call(app, window);
    now += 5 * MIN;
    return { rows, seconds: app._stationElapsedSec(0) };
}

test('the first station with the new team counts from its opening there', () => {
    assert.equal(from > 0 && arrival.length < 3000, true, 'the station page moved: re-point this test');
    assert.deepEqual(moved(0), { rows: [], seconds: 300 });
});

test('the new team gets no row for a station that only the old team reached', () => {
    assert.deepEqual(moved(1), { rows: [], seconds: 300 });
});
