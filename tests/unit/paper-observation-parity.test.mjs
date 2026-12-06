/**
 * The one function written to keep the two arms' data comparable was
 * itself the place they diverged.
 *
 * ARHotspots.markByIdFromPaperForm is how a PAPER student records an
 * observation: they tick it on the writing form instead of tapping a ring in
 * the AR scene. Its own docstring says why it exists — "which keeps the same
 * data schema across all 2x2 arms" — and loadLocation says the same of the
 * paper branch: "we still build the observation set ... which preserves 2x2
 * parity at the data level."
 *
 * Three ways it did not.
 *
 * REACHABILITY. It is tempting to read the defect as a PAPER student who "came
 * back to an empty checklist and had to tick every item again". They
 * cannot: driving a real paper-arm lesson end to end shows the student is
 * routed to student-progress.html?tab=research&paper=1 the moment the arm
 * resolves, and showScreen refuses 'writing-screen' to them outright. The
 * landing page carries no #writing-screen and does not load ARHotspots at all.
 * So markByIdFromPaperForm has NO reachable caller in the shipped flow, and
 * the two paper-path defects below are LATENT, not live.
 *
 * They are still worth fixing and worth pinning: the module, the writing
 * form's paper branch and loadLocation's paper branch all exist and all say
 * the paper arm is meant to produce the data ("preserves 2x2 parity at
 * the data level"). Whichever way that conflict is resolved — wire the
 * instrument up, or retire it — the code should not be wrong while it waits.
 * The third defect, the unmark order, is in the AR tap path too and IS live.
 *
 * 1. IT NEVER PERSISTED. The AR tap path calls persistTappedToStorage() after
 *    every tap, with a comment saying why: "so back/forward navigation
 *    restores progress for the current (scenario, location) pair". The paper
 *    path did not call it at all. Measured by running the real module: after
 *    ticking two items the observation store held NOTHING — zero keys. Were
 *    the checklist reachable, a tick would not survive a navigation.
 *
 * 2. IT NEVER REPORTED A COMPLETED SET. The AR path emits
 *    hotspot_observation_set on the tap that completes the required set. The
 *    paper path emitted nothing, so isObservationComplete() went true while
 *    the event stream showed no completion. hotspot_observation_set was an
 *    event only one arm of a 2x2 could ever produce.
 *
 * 3. AN UNMARK ROW CLAIMED ANOTHER HOTSPOT'S ORDER. Both paths logged
 *    `order: STATE.tapOrder` — the running counter — even when the row was an
 *    UNMARK. Tick h1, tick h2, untick h1, and the third row reads "h1, order
 *    2", which is h2's position. Tap order is a sequencing measure; a row
 *    naming another hotspot's place in the sequence is wrong data. Fixed in
 *    both paths.
 *
 * REPORTED, NOT FIXED: re-entering a station logs a second
 * hotspot_location_start while hotspot_observation_set cannot fire again (the
 * set is restored complete, and only a completing TICK emits it). Measured
 * here as 2 starts against 1 set. Whether a re-visit should open a new
 * denominator is a measurement-definition question, and nothing under
 * ar-app/analytics/ except la-module reads any of the three hotspot event types
 * today — so the stream is interpretable by deduping on locationKey, the same
 * idempotency discipline the fix established for eventId. Left as an open
 * measurement decision.
 *
 * BEHAVIOURAL: the real module is executed.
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
const SRC = read('ar-app/js/ar-hotspots.js');

/**
 * A page holding the real module. `store` is the observation storage and
 * persists across "navigations" — pass the same Map to model one device.
 */
function page(store) {
    const events = [];
    const ctx = {
        window: {
            LA: {
                isActive: true,
                logHotspotLocationStart: (d) => events.push({ t: 'location_start', ...d }),
                logHotspotTap: (d) => events.push({ t: 'tap', ...d }),
                logHotspotObservationSet: (d) => events.push({ t: 'observation_set', ...d }),
                logEvent: () => {},
            },
        },
        document: {
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                                    setAttribute() {}, appendChild() {}, addEventListener() {} }),
            addEventListener() {}, removeEventListener() {},
            body: { appendChild() {} },
        },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
        JSON, Date, Math, Object, String, Number, Array, Map, Set, Boolean,
        CustomEvent: function (n, o) { return { type: n, detail: o && o.detail }; },
        console: { warn() {}, log() {}, error() {} },
    };
    ctx.window.document = ctx.document;
    ctx.window.localStorage = ctx.localStorage;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const H = ctx.window.ARHotspots;
    assert.ok(H, 'ARHotspots must export');
    return { H, events };
}

const HOTSPOTS = [
    { id: 'h1', requiredFor: ['navigator'], label: { en: 'coil' } },
    { id: 'h2', requiredFor: ['navigator'], label: { en: 'gasket' } },
];
const openPaperStation = (H) =>
    H.loadLocation('hvac-refrigeration-01', 'loc0', HOTSPOTS, 'navigator', 'PAPER_ASYM');

// ── 1. the ticks survive a navigation ────────────────────────────────────────

test('a paper student\'s ticks are written down', () => {
    const store = new Map();
    const { H } = page(store);
    openPaperStation(H);
    H.markByIdFromPaperForm('h1');
    const keys = [...store.keys()].filter((k) => k.startsWith('mvet:tapped:'));
    assert.equal(keys.length, 1, 'nothing was persisted: ' + JSON.stringify([...store.keys()]));
});

test('and are still there after the student navigates and comes back', () => {
    const store = new Map();
    const first = page(store);
    openPaperStation(first.H);
    first.H.markByIdFromPaperForm('h1');
    first.H.markByIdFromPaperForm('h2');
    assert.equal(first.H.isObservationComplete(), true, 'precondition');

    const second = page(store);          // a real page load
    openPaperStation(second.H);
    assert.equal(second.H.isObservationComplete(), true,
        'the checklist came back empty and the student must re-tick every item');
});

test('an untick is remembered as an untick, not lost', () => {
    const store = new Map();
    const first = page(store);
    openPaperStation(first.H);
    first.H.markByIdFromPaperForm('h1');
    first.H.markByIdFromPaperForm('h2');
    first.H.markByIdFromPaperForm('h2');   // changed their mind
    const second = page(store);
    openPaperStation(second.H);
    assert.equal(second.H.isObservationComplete(), false);
});

// ── 2. the completed set is reported in both arms ────────────────────────────

test('completing the set on the form emits the completion event', () => {
    const store = new Map();
    const { H, events } = page(store);
    openPaperStation(H);
    H.markByIdFromPaperForm('h1');
    assert.equal(events.filter((e) => e.t === 'observation_set').length, 0,
        'not until the set is actually complete');
    H.markByIdFromPaperForm('h2');
    const done = events.filter((e) => e.t === 'observation_set');
    assert.equal(done.length, 1);
    assert.equal(done[0].totalTapped, 2);
    assert.equal(done[0].condition, 'PAPER_ASYM');
    assert.equal(done[0].source, 'paper_form', 'so an analyst can tell the arms apart');
});

test('the AR path still emits its own, unchanged', () => {
    // The paper emitter is a copy of the AR one; if the AR one is ever
    // removed or renamed, the test file should be reread rather than trusted.
    const ar = SRC.slice(SRC.indexOf('function handleTap('));
    assert.match(ar, /logHotspotObservationSet\(\{/);
    assert.match(ar, /totalTapped: STATE\.tapped\.size,/);
});

// ── 3. the order on an unmark row ────────────────────────────────────────────

test('an unmark row carries its OWN order, not the last tick\'s', () => {
    const store = new Map();
    const { H, events } = page(store);
    openPaperStation(H);
    H.markByIdFromPaperForm('h1');   // order 1
    H.markByIdFromPaperForm('h2');   // order 2
    H.markByIdFromPaperForm('h1');   // untick h1
    const rows = events.filter((e) => e.t === 'tap');
    assert.deepEqual(rows.map((r) => [r.hotspotId, r.marked, r.order]),
        [['h1', true, 1], ['h2', true, 2], ['h1', false, 1]]);
});

test('and re-ticking takes the next position, not the old one', () => {
    // The counter must still advance: an untick then a re-tick is a later
    // observation, and the sequence has to say so.
    const store = new Map();
    const { H, events } = page(store);
    openPaperStation(H);
    H.markByIdFromPaperForm('h1');
    H.markByIdFromPaperForm('h1');
    H.markByIdFromPaperForm('h1');
    const rows = events.filter((e) => e.t === 'tap');
    assert.deepEqual(rows.map((r) => [r.marked, r.order]), [[true, 1], [false, 1], [true, 2]]);
});

test('both paths compute the row order the same way', () => {
    // They held the same bug and must not drift apart while fixing it.
    const uses = (SRC.match(/order: rowOrder,/g) || []).length;
    assert.equal(uses, 2, 'expected the AR and paper tap rows, found ' + uses);
    assert.ok(!/marked: STATE\.tapped\.has\(hotspotId\),\s*\n\s*order: STATE\.tapOrder,/.test(SRC),
        'a tap row must not be stamped from the running counter');
});

// ── the premise, and what is deliberately left ───────────────────────────────

test('the paper path exists for parity, and still says so', () => {
    const at = SRC.indexOf('function markByIdFromPaperForm(');
    const doc = SRC.slice(Math.max(0, at - 400), at);
    // The phrase wraps mid-sentence onto the next comment line, so flatten
    // the leading-asterisk continuations before matching.
    const flat = doc.replace(/\s+\*\s+/g, ' ');
    assert.match(flat, /same data schema across all 2x2 arms/);
});

test('a re-entry still opens a second start with no second completion', () => {
    // NOT fixed — recorded so the next reader knows it was measured and left.
    // Whether a re-visit should open a new denominator is a measurement
    // decision, and nothing under ar-app/analytics/ except la-module reads
    // the hotspot event types, so the stream stays interpretable by deduping on
    // locationKey.
    const store = new Map();
    const first = page(store);
    openPaperStation(first.H);
    first.H.markByIdFromPaperForm('h1');
    first.H.markByIdFromPaperForm('h2');
    const second = page(store);
    openPaperStation(second.H);
    const starts = [first, second].reduce(
        (n, p) => n + p.events.filter((e) => e.t === 'location_start').length, 0);
    const sets = [first, second].reduce(
        (n, p) => n + p.events.filter((e) => e.t === 'observation_set').length, 0);
    assert.equal(starts, 2);
    assert.equal(sets, 1, 'if this becomes 2, the asymmetry was addressed — update the note');
    assert.equal(second.H.isObservationComplete(), true);
});

test('and no shipping export reads them, which is why that can wait', () => {
    for (const f of ['ar-app/analytics/data-export.js',
                     'ar-app/analytics/research-analytics-export.js']) {
        const src = read(f);
        for (const t of ['hotspot_location_start', 'hotspot_observation_set']) {
            assert.ok(!src.includes(t),
                f + ' now reads ' + t + ' — the re-entry asymmetry is no longer only in the raw stream');
        }
    }
});

// ── the reachability, pinned ─────────────────────────────────────────────────

test('a paper student is routed off every AR-gated screen', () => {
    // Measured in a browser: a student on a PAPER_ASYMMETRIC team lands on
    // student-progress.html?tab=research&paper=1, which has no #writing-screen
    // and never loads ARHotspots, which is why the two paper-path fixes above
    // are latent. If the gate ever changes, they become live and the header's
    // reachability note must be reread.
    const app = read('ar-app/app.js');
    const at = app.indexOf('const AR_GATED = new Set([');
    assert.notEqual(at, -1, 'the AR-gated screen list must still exist');
    const block = app.slice(at, at + 400);
    assert.match(block, /'writing-screen'/, 'the writing screen is gated for paper students');
    assert.match(block, /if \(AR_GATED\.has\(screenId\) && this\._isPaperStudent\(\)\) \{/);
    assert.match(app, /_routeToPaperLanding\(\);/);
    assert.match(app, /student-progress\.html\?tab=research&paper=1/);
});

test('and the landing page carries no observation instrument', () => {
    // The other half of the same fact: even if a paper student got there, the
    // page they are sent to does not load the module.
    const landing = read('ar-app/student-progress.html');
    assert.ok(!/<script src="[^"]*ar-hotspots\.js"/.test(landing));
});

test('the paper branch still claims it produces the data, though', () => {
    // The conflict worth reporting rather than resolving here: three places
    // say the paper arm produces observation data, and the routing says the
    // student never reaches the surface that would.
    const hs = SRC.slice(SRC.indexOf('function loadLocation('));
    assert.match(hs.replace(/\s+\/\/\s+/g, ' '), /preserves 2x2 parity at the data level/);
    assert.match(read('ar-app/app.js'), /markByIdFromPaperForm\(/,
        'the writing form still wires the paper checklist to it');
});
