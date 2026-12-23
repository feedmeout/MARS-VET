/**
 * Info-sharing does not double-count on a location revisit.
 *
 * The (role, locationIndex) guard closes the revisit case as well, because that is
 * exactly what a revisit repeats. The O-07 file tests the double-call-per-CLICK case,
 * not the revisit and not the properties a revisit depends on. Three are load-bearing:
 *   1. The dedupe memory is SCENARIO-scoped (reset only in initializeScenario), so it
 *      survives navigating away and back. If it were reset per location (a plausible
 *      "tidying") the revisit would count again.
 *   2. The guard sits BEFORE both the array push and logResearchEvent, so the research
 *      row is suppressed too. A guard that only protected the in-memory array would
 *      still double the exported dataset.
 *   3. A new scenario legitimately DOES re-count. That is the boundary; a dedupe that
 *      never forgets would under-report across a lesson.
 * The guard is load-bearing, not belt-and-braces, because the UI does not protect
 * against a revisit: app.js re-creates the share button in its default ENABLED state
 * on every station render, and the only thing that repaints it as done,
 * _refreshShareButton, returns early unless RashomonNarrative is active, i.e. only in
 * the AR_ASYMMETRIC arm. In the control arm a revisit is freely re-pressable with no UI
 * guard whatsoever.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();

function loadCases() {
    const logged = [];
    const ctx = {
        window: {}, document: { addEventListener() {}, dispatchEvent() {} },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o); } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, isFinite,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/answer-match.js')}\n${read('ar-app/js/cases-framework.js')}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    C.logResearchEvent = (type, data) => { logged.push({ type, data }); };
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', ['navigator', 'critic']);
    return { C, logged };
}

const sharingRows = (logged) => logged.filter((r) => r.type === 'info_sharing');

/** One press of "Mark shared with my team", as app.js issues it. */
const press = (C, role, locationIndex) =>
    C.trackInfoSharing(role, 'described_it', `exclusive_${role}`, locationIndex);

const between = (src, head, end) => {
    const at = src.indexOf(head);
    assert.notEqual(at, -1, head);
    return src.slice(at + head.length, src.indexOf(end, at));
};

test('leaving a location and coming back does not count a second time', () => {
    // The finding, as a student actually produces it: share at station 2, walk
    // to station 3, walk back, press the (re-enabled) button again.
    const { C, logged } = loadCases();
    press(C, 'navigator', 2);
    press(C, 'navigator', 3);
    press(C, 'navigator', 2);          // revisit

    assert.equal(C.infoSharing.infoSharingEvents.length, 2,
        'station 2 must contribute one event, not two');
    assert.deepEqual(sharingRows(logged).map((r) => r.data.locationIndex).join(','), '2,3');
});

test('the RESEARCH row is suppressed too, not just the in-memory array', () => {
    // The half that reaches the dataset. `cases_info_sharing` rows are what
    // the export and the hub read; a guard that only protected the array would
    // have left the study data doubled.
    const { C, logged } = loadCases();
    press(C, 'navigator', 1);
    press(C, 'navigator', 1);
    press(C, 'navigator', 1);
    assert.equal(sharingRows(logged).length, 1);
});

test('the dedupe survives an arbitrary walk across stations', () => {
    // Scenario-scoped memory, not location-scoped. If it were reset when the
    // student moved on, every revisit would count again: the dedupe would fix the
    // per-click double and leave the revisit wide open.
    const { C } = loadCases();
    const walk = [0, 1, 2, 3, 2, 1, 0, 3, 0, 1];
    walk.forEach((loc) => press(C, 'navigator', loc));
    assert.equal(C.infoSharing.infoSharingEvents.length, 4,
        'four distinct stations visited, however many times each');
    assert.deepEqual(
        C.infoSharing.infoSharingEvents.map((e) => e.locationIndex).sort().join(','),
        '0,1,2,3');
});

test('each role is deduped independently on the same revisited station', () => {
    // A combined-role student holds several roles; app.js loops _getEffectiveRoles
    // and presses once per role. The revisit must suppress all of them, and
    // suppress them per role instead of after the first.
    const { C } = loadCases();
    ['navigator', 'critic'].forEach((r) => press(C, r, 4));
    ['navigator', 'critic'].forEach((r) => press(C, r, 4));   // revisit
    assert.equal(C.infoSharing.infoSharingEvents.length, 2);
    assert.deepEqual(C.infoSharing.infoSharingEvents.map((e) => e.role).sort().join(','),
        'critic,navigator');
});

test('a NEW scenario re-counts — the dedupe has a boundary', () => {
    // The other side of the guarantee. initializeScenario is the only reset;
    // a dedupe that never forgot would under-report a second scenario in the
    // same lesson, which is the opposite failure and just as wrong.
    const { C } = loadCases();
    press(C, 'navigator', 0);
    assert.equal(C.infoSharing.infoSharingEvents.length, 1);

    C.initializeScenario('tourism-1', ['navigator', 'critic']);
    assert.equal(C.infoSharing.infoSharingEvents.length, 0, 'the new scenario starts clean');
    press(C, 'navigator', 0);
    assert.equal(C.infoSharing.infoSharingEvents.length, 1, 'and counts again');
});

test('the exported total does not move on a revisit', () => {
    // totalSharingEvents feeds the student-facing tile and the research
    // summary, which is where a revisit double-count was visible.
    const { C } = loadCases();
    press(C, 'navigator', 0);
    press(C, 'critic', 0);
    const before = C.exportResearchData().summary.totalSharingEvents;

    press(C, 'navigator', 0);
    press(C, 'critic', 0);
    assert.equal(C.exportResearchData().summary.totalSharingEvents, before);
    assert.equal(before, 2);
});

test('interdependence is untouched by a revisit', () => {
    // It counts DISTINCT roles, so it was never the thing at risk — pinned so
    // that stays true if the sharing term is ever reworked.
    const { C } = loadCases();
    press(C, 'navigator', 0);
    press(C, 'critic', 1);
    const before = C.calculateInterdependenceScore();
    press(C, 'navigator', 0);
    press(C, 'critic', 1);
    assert.equal(C.calculateInterdependenceScore(), before);
});

test('the UI is NOT what prevents this — the guard is load-bearing', () => {
    // app.js re-creates the share button ENABLED on every station render. It
    // is repainted as done from the Rashomon engine or, in a class without an
    // arm, from the team's record. Until that record arrives, or where it
    // never does (offline, no team), a revisit is freely re-pressable, so
    // removing the dedupe would reopen the revisit double-count.
    const button = () => ({ disabled: false, style: {} });
    const refresh = (engine, record) => {
        const btn = button();
        new Function('document', 'window', 'return function () {' + between(APP, '    _refreshShareButton() {', '\n    }\n') + '}')(
            { getElementById: () => btn },
            { RashomonNarrative: engine, i18nT: (k, f) => f }
        ).call({ currentLocationIndex: 0, _getEffectiveRoles: () => ['critic', 'recorder'], _pendingRemoteShares: record });
        return btn.disabled;
    };
    const engine = (roles) => ({ isActive: () => true, isPerspectiveShared: (r) => roles.includes(r) });
    assert.equal(refresh(engine(['critic', 'recorder']), null), true);
    assert.equal(refresh(engine(['critic']), { recorder: {} }), false, 'the engine speaks where it runs');
    assert.equal(refresh({ isActive: () => false }, { critic: {}, recorder: {} }), true, 'the team record speaks where it does not');
    assert.equal(refresh({ isActive: () => false }, { critic: {} }), false, 'both roles of a pair');
    assert.equal(refresh(null, null), false, 'no record yet');
    assert.match(APP, /the button is re-created in its default state on every station render/,
        'and the re-enable on revisit is the documented behaviour, not an accident');
});

test('no live caller bypasses the deduped entry point', () => {
    // LA has its own trackInfoSharing that emits cases_info_sharing with NO
    // dedupe. It has no callers — every live path goes through CASES — but if
    // one were ever wired up it would reopen the double-count through the back
    // door, so the absence is pinned instead of assumed.
    const la = read('ar-app/analytics/la-module.js');
    assert.match(la, /trackInfoSharing\(role, method, infoId, locationIndex\) \{/,
        'the un-deduped LA method still exists');
    const callers = [appSource(), read('ar-app/js/collaboration-ui.js'),
                     read('ar-app/js/rashomon-narrative.js')].join('\n');
    assert.ok(!/LA\.trackInfoSharing\(/.test(callers),
        'nothing may call the LA tracker directly — CASES.trackInfoSharing is the one entry point');
    // The fourth is the open demo's
    // simulated teammates (app.js _trackDemoTeammateShares), through the
    // same deduped entry point.
    const viaCases = callers.match(/CASES\.trackInfoSharing\(/g) || [];
    assert.equal(viaCases.length, 4, 'the four known call sites, all deduped');
});
