/**
 * "Continue →" after a station's report did not move the narrative engine to
 * the next station in real classes (the demo review, decision 1,
 * the student-path review, P6).
 *
 * proceedAfterWriting raised currentLocationIndex but RashomonNarrative stayed
 * on the previous station until the next page load, so in the AR + Asymmetric
 * arm a share made there was logged with the previous station's number, and a
 * role that had shared before showed "✓ Shared!" and logged nothing. Only the
 * open demo moved the engine (_advanceNarrativeInDemo, demo-guarded). Next and
 * Previous (navigateLocation) always did.
 *
 * FIX: the same move for every class (_advanceNarrativeToStation). The cut-off
 * date for the analysis is in the owner's note on the fault.
 *
 * Fails against the unmodified tree: 3 of 3 (only the demo-guarded
 * _advanceNarrativeInDemo moved the engine; real classes had no move).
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
const APP = readFileSync(resolve(here, '..', '..', 'ar-app/app.js'), 'utf8');

/** The body of a class method, by its definition line (braces balanced, strings skipped). */
function body(signature) {
    const start = APP.indexOf(signature);
    if (start === -1) return null;
    const open = APP.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return APP.slice(open, i + 1);
}

/**
 * proceedAfterWriting and the station move over a stub app, in a REAL class
 * (no MARSVET_DEMO_SIMULATED_TEAM) with the AR + Asymmetric engine active.
 */
function realClass({ index = 0, stations = 3, engineActive = true } = {}) {
    const moves = [];
    let staleRemoved = 0;
    const ctx = {
        window: {
            i18nT: (k, f) => f,
            RashomonNarrative: { isActive: () => engineActive, advanceLocation: (n) => moves.push(n) },
        },
        document: { getElementById: (id) => (id === 'rashomon-timeline-panel' ? { remove() { staleRemoved++; } } : null) },
        mvAlert() {},
        console: { log() {}, warn() {}, error() {} },
        Promise, Array, Object, String, Number,
    };
    vm.createContext(ctx);
    const proceedSrc = body('async proceedAfterWriting() {');
    const advanceSrc = body('    _advanceNarrativeToStation() {');
    assert.ok(proceedSrc, 'proceedAfterWriting not found');
    assert.ok(advanceSrc, '_advanceNarrativeToStation not found: the move is not shared with real classes');
    const proceed = vm.runInContext(`(async function () ${proceedSrc})`, ctx);
    const advance = vm.runInContext(`(function () ${advanceSrc})`, ctx);
    const self = {
        currentScenario: { id: 's', locations: Array.from({ length: stations }, () => ({ writingTask: {} })) },
        currentLocationIndex: index,
        _flushDraftPublish() {}, _unsubscribeTeamDraft() {}, _hideUndoStrips() {},
        _firstUnfinishedWritingLocation: async () => null,
        showScreen() {}, renderCurrentLocation() {}, showCompletion() {},
    };
    self._advanceNarrativeToStation = advance.bind(self);
    return { self, moves, run: () => proceed.call(self), stale: () => staleRemoved };
}

test('Continue after station 1 moves the engine to station 2 in a real class', async () => {
    const c = realClass({ index: 0 });
    await c.run();
    assert.equal(c.self.currentLocationIndex, 1);
    assert.deepEqual(c.moves, [1], 'shares at station 2 must be recorded as station 2');
    assert.equal(c.stale(), 1, 'the previous station\'s Story Timeline goes');
});

test('Continue after station 2 moves it to station 3', async () => {
    const c = realClass({ index: 1 });
    await c.run();
    assert.deepEqual(c.moves, [2]);
});

test('unchanged: no engine (every other arm) means no move, and the last station completes', async () => {
    const c = realClass({ index: 0, engineActive: false });
    await c.run();
    assert.equal(c.self.currentLocationIndex, 1);
    assert.deepEqual(c.moves, []);
    const last = realClass({ index: 2 });
    await last.run();
    assert.deepEqual(last.moves, [], 'completion moves nothing');
});
