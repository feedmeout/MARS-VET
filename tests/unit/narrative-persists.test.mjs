/**
 * The decision record now crosses the page boundary it dies on.
 *
 * The fix built recordDecision() and subscribed it to 'decision-made' — but the
 * subscription lived on index.html, and the only page that ever DISPATCHES
 * the event is scene-viewer.html (decision-system's UI exists only there).
 * The module also held its state purely in memory, so even with the script
 * on the AR page, everything it recorded evaporated on the navigation back
 * to the shell — before the completion screen or any export could read it.
 * Net effect in production: getNarrativeSummary() still returned the exact
 * constant the earlier header says it fixed — totalDecisions 0, reputation 50,
 * narrativeOutcome 'satisfactory' — for every student, every session.
 *
 * The fix mirrors role-compliance's saveState/loadState: recordDecision
 * persists (guest-guarded), initialize() rehydrates the SAME scenario's
 * fresh record and resets otherwise, and scene-viewer.html now loads the
 * script and initializes it (pinned below).
 *
 * Fails against the unmodified tree: cases 1, 2, 7 and 8 (4 of 10).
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
const NB = read('ar-app/js/narrative-branching.js');
const VIEWER = read('ar-app/scene-viewer.html');
const SW = read('ar-app/sw.js');

/** A localStorage that behaves like the browser's, shared across realms. */
function makeStorage(seed = {}) {
    const store = { ...seed };
    return {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
        _dump: () => ({ ...store }),
    };
}

/**
 * The real module in a realm — one "page load". Passing the same storage to
 * two realms is the navigation the finding is about: scene-viewer records,
 * index.html reads.
 */
function realm({ storage, guest = false, now } = {}) {
    const listeners = {};
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, Number, Object, Array, JSON, String,
        module: undefined,
    };
    // A controllable clock so staleness is testable without waiting 2h.
    ctx.Date = now == null ? Date : Object.assign(
        function (...a) { return new Date(...a); },
        { now: () => now, parse: Date.parse, UTC: Date.UTC });
    if (storage) ctx.localStorage = storage;
    ctx.window = ctx;
    ctx.window.MARSVET_isGuestMode = () => guest;
    ctx.window.addEventListener = (type, fn) => {
        (listeners[type] = listeners[type] || []).push(fn);
    };
    vm.createContext(ctx);
    vm.runInContext(NB, ctx);
    return {
        nb: ctx.window.NarrativeBranch,
        fire: (detail) => (listeners['decision-made'] || []).forEach(fn => fn({ detail })),
    };
}

const made = (id, isOptimal, over = {}) => ({
    decision: { id },
    option: { id: 'opt-' + id, points: isOptimal ? 10 : 2 },
    points: isOptimal ? 10 : 2,
    isOptimal,
    remote: false,
    ...over,
});

test('case 1: what the AR page records, the shell reads back', () => {
    const storage = makeStorage();
    // Page load 1 — scene-viewer: initialized for the lesson, two decisions.
    const ar = realm({ storage });
    ar.nb.initialize('hvac-refrigeration-01');
    ar.fire(made('d1', true));
    ar.fire(made('d2', false));
    // Page load 2 — index.html: a DIFFERENT realm, same device storage.
    const shell = realm({ storage });
    shell.nb.initialize('hvac-refrigeration-01');
    const s = shell.nb.getNarrativeSummary();
    assert.equal(s.totalDecisions, 2, 'the record survived the navigation');
    assert.equal(s.optimalDecisions, 1);
    assert.equal(s.narrativeState.reputation, 50, '+10 then -10');
});

test('case 2: two stations continue ONE record', () => {
    const storage = makeStorage();
    const st1 = realm({ storage });
    st1.nb.initialize('week-1');
    st1.fire(made('d1', true));
    // Station 2 is another scene-viewer load, same scenario.
    const st2 = realm({ storage });
    st2.nb.initialize('week-1');
    st2.fire(made('d2', true));
    assert.equal(st2.nb.getNarrativeSummary().totalDecisions, 2);
});

test('case 3: a different scenario starts clean — the reset pin still holds', () => {
    const storage = makeStorage();
    const a = realm({ storage });
    a.nb.initialize('week-1');
    a.fire(made('d1', true));
    const b = realm({ storage });
    b.nb.initialize('week-2');
    assert.equal(b.nb.getNarrativeSummary().totalDecisions, 0);
    assert.equal(b.nb.getNarrativeSummary().narrativeState.reputation, 50);
});

test('case 4: yesterday\'s record does not leak into today\'s replay', () => {
    const storage = makeStorage();
    const y = realm({ storage, now: 1000000000000 });
    y.nb.initialize('week-1');
    y.fire(made('d1', true));
    // Same scenario, 3 hours later — past the 2h lesson window.
    const t = realm({ storage, now: 1000000000000 + 3 * 60 * 60 * 1000 });
    t.nb.initialize('week-1');
    assert.equal(t.nb.getNarrativeSummary().totalDecisions, 0);
});

test('case 5: guest mode persists nothing', () => {
    const storage = makeStorage();
    const g = realm({ storage, guest: true });
    g.nb.initialize('week-1');
    g.fire(made('d1', true));
    assert.deepEqual(storage._dump(), {}, 'no key written for a declined student');
    // The in-page summary still works — the refusal is about STORAGE.
    assert.equal(g.nb.getNarrativeSummary().totalDecisions, 1);
});

test('case 6: a corrupt stored record is ignored, not fatal', () => {
    const storage = makeStorage({ 'marsvet-narrative-branching': '{not json' });
    const r = realm({ storage });
    assert.doesNotThrow(() => r.nb.initialize('week-1'));
    assert.equal(r.nb.getNarrativeSummary().totalDecisions, 0);
});

test('case 7: scene-viewer loads the module and initializes it', () => {
    // The other half of the finding: the listener has to exist on the page
    // that dispatches the event.
    assert.match(VIEWER, /<script src="js\/narrative-branching\.js"><\/script>/,
        'the script must ship on the page where decisions happen');
    assert.match(VIEWER, /window\.NarrativeBranch\.initialize\(currentScenario\.id\)/,
        'and be armed for the current scenario');
});

test('case 8: the classroom entry path arms it too', () => {
    // startScenario() was the only initialize() call site, and live classes
    // do not enter through startScenario — same gap CASES/LA/LivingStory had.
    const APP = read('ar-app/app.js');
    const calls = APP.match(/window\.NarrativeBranch(\.|\s*&&[\s\S]{0,400}?)initialize\(/g) || [];
    assert.ok(calls.length >= 2,
        'both entry paths must initialize the record (found ' + calls.length + ')');
});

test('case 9: the module stays precached for the AR page', () => {
    assert.match(SW, /'\/js\/narrative-branching\.js',/);
});

test('case 10: a realm with NO storage still records in memory', () => {
    // The suite runs its realms without localStorage; persistence must
    // degrade to exactly the old in-memory behaviour there.
    const r = realm({});
    r.nb.initialize('week-1');
    r.fire(made('d1', true));
    assert.equal(r.nb.getNarrativeSummary().totalDecisions, 1);
});
