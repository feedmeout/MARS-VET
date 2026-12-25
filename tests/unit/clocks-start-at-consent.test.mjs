/**
 * A consent given in the middle of a lesson records no time from before it.
 *
 * A student who continued without the research reads that nothing they do is collected. The clocks of the story, the station and
 * its phase run for them all the same, and nothing is sent while they are outside. After "Give Consent" the first events held the
 * whole time: 140 s of the first phase, with the moment it began, though the consent was two seconds old.
 *
 * The cases run the app's own acceptConsent, clocks and phase timer over one storage.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadFn, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();
const PHASES = [{ id: 'discovery', duration: 4 }, { id: 'sharing', duration: 11 }];

function phone() {
    let now = 1_798_000_000_000;
    const kept = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const localStorage = kept(), sessionStorage = kept();
    const sent = [];
    // As the analytics module: nothing leaves the phone while it is not active.
    const LA = { isActive: false, logEvent(type, data) { if (this.isActive) sent.push({ type, data }); } };
    const Clock = class extends Date { static now() { return now; } };
    const page = loadUmd(['ar-app/js/phase-timer.js'], { LA, localStorage, sessionStorage, Date: Clock, setInterval: () => 1, clearInterval() {}, console });
    const app = { currentScenario: { id: 's1' }, currentLocationIndex: 0, showScreen() {} };
    const window = { app, LA, PhaseTimer: page.PhaseTimer };
    const scope = { window, localStorage, Date: Clock, console, MV_STATION_CLOCK_KEY: 'station', MV_STORY_CLOCK_KEY: 'story', MV_STATION_CLOCK_MAX_AGE_MS: 14400000 };
    for (const name of ['_openStationClock', '_readStationClock', '_writeStationClock', '_clearStationClock', '_stationElapsedSec',
        '_openStoryClock', '_readStoryClock', '_clearStoryClock', '_storyElapsedSec', '_endPhaseLog', '_restartClocks']) {
        try { app[name] = loadMethod(APP, name, scope); } catch (e) { assert.equal(name, '_restartClocks', 'only the fix is missing in the unmodified tree'); }
    }
    let stored = null;
    const accept = loadFn(APP, 'acceptConsent', { window, console, document: { getElementById: () => ({ checked: true }) },
        ConsentManager: { storeConsent: (c) => { stored = c; } }, updateConsentManagementUI() {}, maybeStartTour() {}, mvAlert() {} });
    /** The station opens, as loadScenario and renderCurrentLocation do. */
    const open = () => {
        app._openStoryClock('s1');
        if (page.PhaseTimer.isActive()) page.PhaseTimer.endLocation();
        app._openStationClock();
        page.PhaseTimer.startLocation('s1', 0, PHASES);
    };
    return { app, sent, open, after: (sec) => { now += sec * 1000; }, consent: () => { accept(); assert.equal(stored.dataCollection, true); LA.isActive = true; },
        times: () => ({ story: app._storyElapsedSec(), station: app._stationElapsedSec(0) }), leave: () => page.PhaseTimer.endLocation() };
}

test('the story, the station and the phase are timed from the consent on', () => {
    const p = phone();
    p.open();
    p.after(140);
    p.consent();
    p.open();
    p.after(20);
    assert.deepEqual(p.times(), { story: 20, station: 20 });
    p.leave();
    assert.deepEqual(p.sent.filter((e) => e.type === 'location_phase_summary').map((e) => e.data.totalElapsedSec), [20], 'one summary, of the time after the consent');
    assert.deepEqual(p.sent.filter((e) => e.type === 'phase_complete').map((e) => e.data.actualSec), [20]);
});

test('without a new consent the clocks go on when the station opens again', () => {
    const p = phone();
    p.consent();
    p.open();
    p.after(140);
    p.open();
    p.after(20);
    assert.deepEqual(p.times(), { story: 160, station: 160 });
});
