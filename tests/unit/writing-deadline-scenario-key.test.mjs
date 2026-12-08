/**
 * The writing deadline was keyed by location index alone, so another
 * scenario's parked deadline resumed as the live station's.
 *
 * One fix made the deadline absolute and another made it survive a reload, both by
 * resuming "the same location's deadline": start() compared
 * deadlineLocation === locationIndex and nothing else, and the sessionStorage
 * record held only { deadlineAt, locationIndex }. But a location index is not
 * an identity — every scenario has a location 0 — and nothing stops the timer
 * on a scenario switch: showScreen() only suspend()s (deliberately keeping the
 * deadline), and startScenario / loadScenarioById / _dropIntoLiveScenario
 * never call stop(). stop() runs only on submit and proceedAfterWriting.
 *
 * The classroom route is ordinary: a student in the waiting room taps the
 * Week-0 training mission (loadScenarioById(practiceId, 0); the practice
 * scenario carries a location-0 writing task in both subject buckets), opens
 * its writing screen, and a 10-minute deadline is parked. The teacher goes
 * live; the snapshot handler drops the device into the live scenario at
 * location 0; the first live writing task inherits whatever was left of the
 * practice deadline. The study's fixed time-on-task for that station is
 * shortened by however long the practice screen sat open — in the worst case
 * the live report is force-submitted seconds after it opens, with nothing in
 * the data saying why. PhaseTimer's sibling snapshot already refuses a
 * scenario mismatch (_readSnapshot: `s.scenarioId !== scenarioId → null`);
 * the writing-task timer never had the same guard.
 *
 * Observed by loading the real module in a vm: start(loc 0, practice) →
 * suspend → start(loc 0, live) resumed the practice deadline both in-page and
 * across a simulated reload.
 *
 * FIX: start() takes options.scenarioId (showWritingTask passes
 * currentScenario.id), the deadline remembers the scenario it belongs to in
 * memory and in the sessionStorage record, and resume requires location AND
 * scenario to match. Deliberately NOT done: a WritingTaskTimer.stop() on
 * every scenario switch in app.js — the scenario key already makes a foreign
 * deadline unresumable, and stop() would also drop a same-scenario deadline
 * on the re-entry paths startScenario resumes on purpose.
 *
 * Fails against the unmodified tree: 6 of 7.
 *
 * Since the owner's test of 7 Dec 2026 (second round) the app starts no report
 * clock, so no practice deadline is parked for a live station to inherit, and
 * showWritingTask drops any parked one on entry (case 4). The module's own
 * key is pinned as it stands.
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
const SRC = read('ar-app/js/writing-task-timer.js');
const APP = read('ar-app/app.js');
const KEY = 'marsvet-writing-deadline';

/** A fresh page holding the real module; `session` is the tab's sessionStorage. */
function page(session) {
    const store = session;
    const ctx = {
        window: {},
        document: {
            getElementById: () => null,
            querySelector: () => null,
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                                    appendChild() {}, setAttribute() {}, addEventListener() {} }),
            body: { appendChild() {} },
            addEventListener() {},
            removeEventListener() {},
        },
        sessionStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
        JSON, Date, Math, Object, String, Number, Array,
        console: { warn() {}, log() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const T = ctx.window.WritingTaskTimer;
    assert.ok(T, 'the module must export WritingTaskTimer');
    T.createTimerUI = () => {};
    return T;
}

const MIN = 60 * 1000;
const TEN = 10 * MIN;
const PRACTICE = 'week0-ministry-01';
const LIVE = 'hvac-refrigeration-01';

/** Age the tab's stored deadline, as minutes spent on the practice screen would. */
function age(tab, ms) {
    const rec = JSON.parse(tab.get(KEY));
    tab.set(KEY, JSON.stringify({ ...rec, deadlineAt: rec.deadlineAt - ms }));
    return rec.deadlineAt - ms;
}

// ── the finding ──────────────────────────────────────────────────────────────

test('in-page, the live scenario does not inherit the practice deadline', () => {
    // The waiting-room route: practice location 0, then the drop-in at
    // location 0 of the live scenario, both in one page life.
    const tab = new Map();
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN, scenarioId: PRACTICE });
    t.deadlineAt -= 4 * MIN;               // four minutes on the practice screen
    t._persistDeadline();
    const practiceDeadline = t.deadlineAt;
    t.suspend();                           // showScreen away — deadline kept, as designed

    t.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    assert.notEqual(t.deadlineAt, practiceDeadline,
        'the live station resumed the practice mission\'s countdown');
    const remainingMin = (t.deadlineAt - Date.now()) / MIN;
    assert.ok(remainingMin > 9.5, 'the live station starts with its full window, got ' + remainingMin.toFixed(1));
});

test('across a reload, neither', () => {
    const tab = new Map();
    page(tab).start({ locationIndex: 0, timeLimit: TEN, scenarioId: PRACTICE });
    const practiceDeadline = age(tab, 4 * MIN);

    const after = page(tab);
    after.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    assert.notEqual(after.deadlineAt, practiceDeadline);
    assert.ok((after.deadlineAt - Date.now()) / MIN > 9.5);
});

test('the stored record carries the scenario, so a reload can tell them apart', () => {
    const tab = new Map();
    page(tab).start({ locationIndex: 2, timeLimit: TEN, scenarioId: LIVE });
    const rec = JSON.parse(tab.get(KEY));
    assert.equal(rec.scenarioId, LIVE);
    assert.equal(rec.locationIndex, 2);
});

test('showWritingTask parks no deadline to inherit, and drops one left by an older page', () => {
    // The key was only as good as the caller that supplied it; there is no
    // caller now (owner's test of 7 Dec 2026, second round: the report is
    // untimed), and the entry clears what a tab parked before the change.
    assert.equal(APP.indexOf('window.WritingTaskTimer.start({'), -1);
    const at = APP.indexOf('\n    showWritingTask() {');
    const show = APP.slice(at, APP.indexOf('\n    }\n', at));
    assert.match(show, /window\.WritingTaskTimer\.stop\(\);/);
});

// ── what must NOT change: the fix still hold for the same station ────────

test('the same scenario\'s station still resumes — in page and across a reload', () => {
    const tab = new Map();
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    const first = t.deadlineAt;
    t.suspend();
    t.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    assert.equal(t.deadlineAt, first, 'an in-page Back and return resumes');

    const aged = age(tab, 4 * MIN);
    const after = page(tab);
    after.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    assert.equal(after.deadlineAt, aged, 'a reload resumes the same station');
});

test('a different station of the SAME scenario still gets its own window', () => {
    const tab = new Map();
    page(tab).start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    const after = page(tab);
    after.start({ locationIndex: 1, timeLimit: TEN, scenarioId: LIVE });
    assert.ok((after.deadlineAt - Date.now()) / MIN > 9.5);
    assert.equal(after.deadlineLocation, 1);
    assert.equal(after.deadlineScenario, LIVE);
});

test('stop() forgets the scenario with the rest of the deadline', () => {
    const tab = new Map();
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN, scenarioId: LIVE });
    t.stop();
    assert.equal(t.deadlineScenario, null);
    assert.equal(tab.has(KEY), false);
});
