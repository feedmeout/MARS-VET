/**
 * The custom-scenario refresh (A3) moved a student off station 1.
 *
 * boot() loads the built-in scenario, then overlays the teacher's
 * customScenarios copies in the background. When that overlay REPLACES the
 * scenario being played (A3), the viewer re-reads the data and re-renders
 * the current station. It picked that station with
 *
 *     loadLocation(currentLocation || startLocation);
 *
 * currentLocation is a 0-based index, so on the first station it is 0 —
 * falsy — and the expression fell back to startLocation, the ?location=
 * deep-link value. app.js always enters the viewer with
 * ?location=<currentLocationIndex>, so a student who came back into station
 * 2, pressed Previous to station 1 while the Firestore .get() was still in
 * flight, and whose teacher has an edited copy of the scenario, was silently
 * moved back to station 2 when the overlay landed.
 *
 * In the same branch initSubsystems() ran BEFORE loadLocation, so the
 * decision system's locationIndex, RashomonNarrative and the teamShares
 * subscription (doc `<team>_<scenario>_loc<index>`) were keyed to the station
 * the student was then taken away from.
 *
 * Fixed: loadLocation(currentLocation) — the index is always valid once the
 * first loadLocation ran — and initSubsystems() after it, the order boot()
 * and the A2 branch already use.
 *
 * NOT changed: the A2 branch (scenario missing from the static bundles, found
 * only after the overlay) still uses startLocation — nothing has been loaded
 * yet there, so the deep link IS the student's station. Pinned below.
 *
 * BEHAVIOURAL: the real boot() is lifted out of scene-viewer.html and run
 * against fakes that record every loadLocation / initSubsystems call.
 *
 * Fails against the unmodified tree: cases 1, 2 and 4 (3 of 5).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const VIEWER = read('ar-app/scene-viewer.html');

/**
 * The real page-level boot(), brace-matched out of the page (no regex
 * literals inside). The Findings module has a boot() of its own higher up, so
 * anchor on the "── Init ──" banner that precedes the page one.
 */
function liftBoot() {
    const init = VIEWER.indexOf('// ── Init ──');
    assert.notEqual(init, -1, 'the Init banner — moved?');
    const at = VIEWER.indexOf('function boot() {', init);
    assert.notEqual(at, -1, 'boot() not found — renamed?');
    let depth = 0, i = VIEWER.indexOf('{', at);
    for (; i < VIEWER.length; i++) {
        if (VIEWER[i] === '{') depth++;
        else if (VIEWER[i] === '}') { depth--; if (depth === 0) break; }
    }
    return VIEWER.slice(at, i + 1);
}

/**
 * One page: boot() over fakes. `scenarios` is the sequence loadScenarioData()
 * resolves on successive calls (built-in first, then whatever the overlay
 * left). Every loadLocation / initSubsystems call is logged with the
 * currentLocation it saw.
 */
function page({ startLocation, scenarios }) {
    const log = [];
    let n = 0;
    const deps = {
        startLocation,
        next: () => scenarios[Math.min(n++, scenarios.length - 1)],
    };
    const api = new Function('deps', 'log', `
        var currentScenario = null, locations = [], currentLocation = 0;
        var startLocation = deps.startLocation;
        function applyChromeLang() {}
        function armLearningAnalytics() {}
        function initObservationTracker() {}
        function setCalloutDock() {}
        function updateDecideButtonState() { log.push(['updateDecideButtonState']); }
        function loadScenarioData() {
            currentScenario = deps.next() || null;
            locations = currentScenario ? currentScenario.locations.slice() : [];
        }
        // The page's own clamp, verbatim.
        function loadLocation(index) {
            if (locations.length === 0) return;
            currentLocation = Math.max(0, Math.min(locations.length - 1, index));
            log.push(['loadLocation', index, currentLocation]);
        }
        function initSubsystems() {
            if (!currentScenario) return;
            log.push(['initSubsystems', currentLocation]);
        }
        function overlayCustomScenarios() { return Promise.resolve(); }
        // goToLocation's clamp + loadLocation, for the Previous press.
        function goToLocation(index) {
            if (!locations.length) return;
            currentLocation = Math.max(0, Math.min(locations.length - 1, index));
            loadLocation(currentLocation);
        }
        ${liftBoot()}
        return { boot: boot, goToLocation: goToLocation, at: function () { return currentLocation; } };
    `)(deps, log);
    return { ...api, log };
}

const builtIn = { id: 'hvac-refrigeration-01', locations: [{ id: 'l1' }, { id: 'l2' }] };
const custom = { id: 'hvac-refrigeration-01', locations: [{ id: 'l1' }, { id: 'l2' }] };
const customOneStation = { id: 'hvac-refrigeration-01', locations: [{ id: 'l1' }] };

const settle = () => new Promise((r) => setTimeout(r, 0));

test('case 1: a student who went back to station 1 stays on station 1 when the overlay lands', async () => {
    const p = page({ startLocation: 1, scenarios: [builtIn, custom] });
    p.boot();
    assert.equal(p.at(), 1, 'entered on the deep-link station');
    p.goToLocation(0);                 // Previous, while the .get() is in flight
    assert.equal(p.at(), 0);
    await settle();                    // overlay resolves → A3 refresh
    const refresh = p.log.filter((e) => e[0] === 'loadLocation').pop();
    assert.deepEqual(refresh, ['loadLocation', 0, 0],
        'the refresh must re-render the station the student is ON, not the deep link');
    assert.equal(p.at(), 0, 'student was moved off station 1');
});

test('case 2: the per-station subsystems are keyed to the station actually shown', async () => {
    // The teacher's copy has ONE station; the student is on the second of
    // the built-in's two. loadLocation clamps to 0 — initSubsystems must
    // run after that clamp, or it arms teamShares/decisions for _loc1.
    const p = page({ startLocation: 1, scenarios: [builtIn, customOneStation] });
    p.boot();
    await settle();
    const a3 = p.log.slice(p.log.findIndex((e) => e[0] === 'updateDecideButtonState') - 2);
    const load = a3.find((e) => e[0] === 'loadLocation');
    const init = a3.find((e) => e[0] === 'initSubsystems');
    assert.ok(load && init, 'the A3 branch runs both');
    assert.ok(a3.indexOf(load) < a3.indexOf(init), 'loadLocation before initSubsystems (boot / A2 order)');
    assert.equal(init[1], 0, 'initSubsystems saw the clamped station');
});

test('case 3: the A2 branch (scenario only in the overlay) still enters on the deep link', async () => {
    const p = page({ startLocation: 1, scenarios: [null, custom] });
    p.boot();
    assert.equal(p.log.length, 0, 'nothing loaded while the scenario is missing');
    await settle();
    assert.deepEqual(p.log[0], ['loadLocation', 1, 1], 'first load is the deep-link station');
    assert.deepEqual(p.log[1], ['initSubsystems', 1]);
});

test('case 4: the A3 branch reads currentLocation, not `currentLocation || startLocation`', () => {
    const src = liftBoot();
    assert.ok(!/loadLocation\(currentLocation \|\| startLocation\)/.test(src), 'station 0 is falsy — the || fallback is the bug');
    const a3 = src.slice(src.indexOf('currentScenario !== before'));
    assert.match(a3, /loadLocation\(currentLocation\);/);
    assert.ok(a3.indexOf('loadLocation(currentLocation);') < a3.indexOf('initSubsystems();'),
        'initSubsystems() after loadLocation in the A3 branch');
});

test('case 5: a refresh with no station change is a same-index re-render (no forced move)', async () => {
    const p = page({ startLocation: 0, scenarios: [builtIn, custom] });
    p.boot();
    p.goToLocation(1);
    await settle();
    assert.equal(p.at(), 1);
    assert.deepEqual(p.log.filter((e) => e[0] === 'loadLocation').pop(), ['loadLocation', 1, 1]);
});
