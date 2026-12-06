/**
 * The live LA branch of exportLearningAnalytics exported session_number
 * null for week 0 while session_log, in the same bundle, exported 0.
 *
 * The fix passed _weekFromSession(window.LA.sessionData) into
 * window.LA.assembleAllLocationMetrics and said the live branch now carried
 * the week "as on the stored branch". It did for weeks 1-6. But la-module's
 * assembleLocationMetrics builds the row as
 * `session_number: sessionNumber || this.sessionData?.sessionNumber || null`,
 * and `||` treats 0 as absent — so the training mission's week fell through
 * both alternatives to null. The spread `...m` then carried that null into
 * the export, and the comment beside the call promised an agreement the two
 * branches did not have.
 *
 * OBSERVED by loading research-config.js, la-module.js and data-export.js
 * into one vm, setting marsvet-current-week to 0, driving the real
 * LA.startSession('Team A', 'navigator', 'week0-ministry-01', ...), pushing
 * one hint_usage event at location 0 and calling both exporters with no
 * injected sessions: learning_analytics session_number null, session_log
 * session_number 0. At week 3 both said 3.
 *
 * FIXED in data-export.js only: the live branch restates
 * `session_number: this._weekFromSession(window.LA.sessionData)` after the
 * spread, so the exporter owns the column on both branches. The argument is
 * still passed to la-module (an earlier case 8 pins that), and la-module's own
 * `||` is untouched — getSessionSummary().coreLocationMetrics is its other
 * consumer and its behaviour is out of scope for the change pinned here.
 *
 * The second case pins the companion comment in _getScaffoldingLevel, which
 * still said in the present tense that nothing writes weekNumber onto a
 * session doc — la-module's startSession has stamped it since the fix, and the
 * _weekFromSession docblock a screen below said so.
 *
 * DELIBERATELY NOT CHANGED: a live session with no week information anywhere
 * still exports null rather than a guessed 1, on both branches (case 3).
 *
 * No shipping page loads la-module.js and data-export.js together today
 * (index/scene-viewer load the former, hub/teacher-dashboard the latter), so
 * the live branch is dormant in production; the defect was a comment and a
 * test header asserting an agreement the code did not have.
 *
 * Fails against the unmodified tree: cases 1 and 4 (2 of 4).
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
const DE = read('ar-app/analytics/data-export.js');
const LA = read('ar-app/analytics/la-module.js');
const CONFIG = read('ar-app/js/research-config.js');

// Loads the REAL la-module alongside data-export so the live branch runs
// against the genuine assembleLocationMetrics, not a fake copy of it.
function realm(week) {
    const store = new Map();
    if (week != null) store.set('marsvet-current-week', String(week));
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
            key: () => null, length: 0,
        },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, Error,
        isFinite, parseInt, parseFloat, isNaN,
        setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {},
            hidden: false, visibilityState: 'visible', querySelector: () => null },
        navigator: { userAgent: 'node', language: 'en', onLine: true, hardwareConcurrency: 2 },
        screen: { width: 800, height: 600 },
        performance: { now: () => 0 },
        crypto: { getRandomValues: (a) => a, randomUUID: () => 'u' },
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(CONFIG, ctx);
    vm.runInContext(LA, ctx);
    vm.runInContext(DE, ctx);
    return ctx.window;
}

function liveSession(week, scenarioId = 'week0-ministry-01') {
    const w = realm(week);
    w.LA.startSession('Team A', 'navigator', scenarioId, 'HVAC', 'AR_ASYMMETRIC');
    if (!w.LA.participantId) w.LA.participantId = 'S001';
    w.LA.events.push({
        eventId: 'e1', eventType: 'hint_usage', sessionId: w.LA.sessionId,
        timestamp: '2026-03-01T09:10:00.000Z', data: { locationIndex: 0 },
    });
    assert.equal(w.LA.isActive, true, 'fixture sanity: LA is live');
    return w;
}
const liveRows = (w) => ({
    la: JSON.parse(w.DataExport.exportLearningAnalytics('json')),
    log: JSON.parse(w.DataExport.exportSessionLog('json')),
});

test('case 1: live week 0 exports session_number 0 in learning_analytics, as session_log does', () => {
    const w = liveSession(0);
    assert.equal(w.LA.sessionData.weekNumber, 0, 'fixture sanity: startSession stamped week 0');
    const { la, log } = liveRows(w);
    assert.equal(la.length, 1, 'fixture sanity: one live location row');
    assert.equal(log[0].session_number, 0, 'session_log already carried 0');
    assert.equal(la[0].session_number, 0, 'learning_analytics must agree — not null');
});

test('case 2: a non-zero live week still passes through unchanged', () => {
    const { la, log } = liveRows(liveSession(3, 'hvac-refrigeration-03'));
    assert.equal(la[0].session_number, 3);
    assert.equal(log[0].session_number, 3);
});

test('case 3: a live session with no week anywhere stays null on both branches', () => {
    const w = liveSession(0, 'custom-scenario');
    // Remove the stamped week so _weekFromSession has nothing to resolve from.
    delete w.LA.sessionData.weekNumber;
    const { la, log } = liveRows(w);
    assert.equal(la[0].session_number, null);
    assert.equal(log[0].session_number, null);
});

test('case 4: _getScaffoldingLevel no longer claims nothing writes the week', () => {
    const at = DE.indexOf('_getScaffoldingLevel(weekNumber) {');
    assert.notEqual(at, -1);
    const body = DE.slice(at, at + 600);
    assert.ok(!/Nothing writes\s*\n?\s*\/\/\s*sessionNumber\/weekNumber onto a session doc/.test(body),
        'stale present-tense claim; la-module startSession stamps weekNumber');
    assert.match(body, /At one time nothing/, 'the history is kept, in the past tense');
    assert.match(LA, /weekNumber: this\._currentWeekNumber\(\),/, 'the writer the comment must not deny');
});
