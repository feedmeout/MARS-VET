/**
 * Finishing the last station locked a scenario with a skipped report.
 *
 * The AR "Next" button only bounds-checks, and #next-location-btn was disabled
 * ONLY at the last index. So a team could walk past location 0 without writing
 * its report, submit location 1, and proceedAfterWriting would complete the
 * scenario — showCompletion pushes it into marsvet-completed-scenarios
 * unconditionally, and afterwards BOTH submitWritingTask and saveDraft refuse
 * re-entry. The skipped report became unwritable and unrecoverable.
 *
 * The fix must fail OPEN, which is the delicate part. The Recorder ROTATES
 * between locations, so location 0 may have been submitted from a teammate's
 * device and the current device's local `responses` legitimately will not hold it.
 * Team truth is a network read that can time out. Blocking on an unreadable
 * team state would strand a team behind a location they already completed —
 * worse than the bug being fixed.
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

function extractMethod(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(open, i + 1);
}

const PROCEED = extractMethod(APP, 'async proceedAfterWriting() {');
const FIRST_UNFINISHED = extractMethod(APP, 'async _firstUnfinishedWritingLocation() {');

// Build the two methods over a stub app. `submitted` lists the location
// indices that have a resolvable response; `teamTruth` is what the network
// read returns (null = missing, {degraded:true} = unreadable).
function makeApp({ locations, submitted = [], currentLocationIndex = 0,
                   teamTruth = null, fetchThrows = false } = {}) {
    const calls = { completion: 0, render: 0, screens: [], alerts: [] };
    const ctx = {
        window: { i18nT: (k, fallback) => fallback },
        mvAlert: (msg, opts) => calls.alerts.push({ msg, opts }),
        console: { log() {}, warn() {}, error() {} },
        Promise, Array, Object, String, Number,
    };
    vm.createContext(ctx);
    const proceed = vm.runInContext(`(async function () ${PROCEED})`, ctx);
    const firstUnfinished = vm.runInContext(`(async function () ${FIRST_UNFINISHED})`, ctx);

    const self = {
        currentScenario: { id: 'scen-1', locations },
        currentLocationIndex,
        responses: { 'scen-1': {} },
        _unsubscribeTeamDraft() {}, _hideUndoStrips() {},
        _fetchTeamCompletionTruth: async () => {
            if (fetchThrows) throw new Error('offline');
            return teamTruth;
        },
        // Stand-in for the real resolver: a location counts as done when its
        // index is in `submitted`.
        _resolveLocationResponse: (_responses, idx) =>
            (submitted.includes(idx) ? { text: 'work', fromTeam: false } : null),
        showCompletion() { calls.completion++; },
        showScreen(s) { calls.screens.push(s); },
        renderCurrentLocation() { calls.render++; },
        // Moves RashomonNarrative to the new station (app.js); not under test here.
        _advanceNarrativeToStation() {},
    };
    self._firstUnfinishedWritingLocation = firstUnfinished.bind(self);
    return { self, calls, proceed: () => proceed.call(self) };
}

const TWO_WRITING_LOCATIONS = [{ writingTask: {} }, { writingTask: {} }];

test('skipping a report blocks completion and routes back', async () => {
    // The finding: loc 0 skipped, loc 1 submitted, on the last index.
    const a = makeApp({
        locations: TWO_WRITING_LOCATIONS,
        submitted: [1],
        currentLocationIndex: 1,
    });
    await a.proceed();
    assert.equal(a.calls.completion, 0, 'the scenario must NOT be marked complete');
    assert.equal(a.self.currentLocationIndex, 0, 'routed back to the unfinished location');
    assert.deepEqual(a.calls.screens, ['ar-screen'], 'and shown the AR screen');
    assert.equal(a.calls.alerts.length, 1, 'the student must be told why they moved');
});

test('with every report submitted, completion fires exactly once', async () => {
    const a = makeApp({
        locations: TWO_WRITING_LOCATIONS,
        submitted: [0, 1],
        currentLocationIndex: 1,
    });
    await a.proceed();
    assert.equal(a.calls.completion, 1, 'completion must still happen');
    assert.equal(a.calls.alerts.length, 0, 'and without nagging the student');
});

test('a location with no writingTask is never "unfinished"', async () => {
    // An AR-only station has nothing to submit. Treating it as unfinished
    // would make the scenario impossible to complete at all.
    const a = makeApp({
        locations: [{ /* no writingTask */ }, { writingTask: {} }],
        submitted: [1],
        currentLocationIndex: 1,
    });
    await a.proceed();
    assert.equal(a.calls.completion, 1, 'the AR-only station must not block completion');
});

test('a single-location scenario still completes', async () => {
    // The edge case: index 0 is both first and last.
    const a = makeApp({
        locations: [{ writingTask: {} }],
        submitted: [0],
        currentLocationIndex: 0,
    });
    await a.proceed();
    assert.equal(a.calls.completion, 1);
});

test('FAILS OPEN when team truth is degraded', async () => {
    // The Recorder rotates, so loc 0 may live only on a teammate's device. If
    // the team read is unreliable we must not trap the team behind work they
    // have already done.
    const a = makeApp({
        locations: TWO_WRITING_LOCATIONS,
        submitted: [1],
        currentLocationIndex: 1,
        teamTruth: { degraded: true, drafts: [] },
    });
    await a.proceed();
    assert.equal(a.calls.completion, 1,
        'a degraded team read must let the scenario complete');
    assert.equal(a.self.currentLocationIndex, 1, 'and must not move the student');
});

test('FAILS OPEN when the team read throws', async () => {
    const a = makeApp({
        locations: TWO_WRITING_LOCATIONS,
        submitted: [1],
        currentLocationIndex: 1,
        fetchThrows: true,
    });
    await a.proceed();
    assert.equal(a.calls.completion, 1, 'an offline read must not block completion');
});

test('a non-final location still just advances', async () => {
    // The gate is only on the completion branch — mid-scenario navigation is
    // untouched and must not pay for a network read.
    const a = makeApp({
        locations: TWO_WRITING_LOCATIONS,
        submitted: [0],
        currentLocationIndex: 0,
    });
    await a.proceed();
    assert.equal(a.self.currentLocationIndex, 1, 'advanced to the next location');
    assert.equal(a.calls.completion, 0);
});

test('Next is disabled while the current report is unsubmitted', () => {
    // Companion fix — the button was disabled only at the last index, which is
    // how a location got skipped in the first place.
    //
    // The rule now lives in _refreshLocationNav() rather than inline in
    // renderCurrentLocation. It was moved because computing it ONLY during the
    // render meant a student who submitted the report and pressed "Back to
    // Location" came back to a Next button still disabled from before they
    // wrote anything — the guard below outliving the condition it guards. The
    // rule itself is unchanged, and the assertions below still pin it.
    const at = APP.indexOf('_refreshLocationNav() {');
    assert.notEqual(at, -1, '_refreshLocationNav not found — renamed?');
    const nav = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(nav, /needsReport/, 'the Next button must consider the unwritten report');
    assert.match(nav, /loc\.writingTask/,
        'only locations that HAVE a writing task may block Next');
    assert.match(nav, /isLast \|\| needsReport/,
        'the last-index rule must survive alongside the new one');
});

test('the routed-back message exists in both languages', () => {
    const i18n = read('ar-app/js/login-i18n.js');
    for (const key of ['app.reportStillMissing', 'app.reportStillMissingTitle']) {
        assert.ok(i18n.includes(`'${key}'`), `${key} must be defined`);
    }
    const entry = i18n.slice(i18n.indexOf("'app.reportStillMissing':"),
                             i18n.indexOf("'app.scenarioLockedUntilWeek'"));
    assert.match(entry, /el:/, 'the Greek twin must exist — students see this mid-lesson');
});
