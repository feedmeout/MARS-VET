/**
 * In the next lesson, Team Setup does not offer last week's story.
 *
 * A team did not finish the story of Week 1. The next lesson, with the story of
 * Week 2, began while the page was still open, and the student was sent to Team
 * Setup for the week's role. The banner there said "Continue where you left off"
 * with the story of Week 1, although that lesson was over and its button opens
 * the running one. A phone that already had a role was not affected: the new
 * story took the old one's place in the record as it opened.
 *
 * Found 25 Dec 2026. Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const STATION = (id) => ({ id, locations: [{}, {}] });

/** A phone without a role that left `saved` open when a lesson with `live` starts. */
function lessonStarts(saved, live) {
    const store = { 'marsvet-active-scenario': JSON.stringify({ scenarioId: saved, locationIndex: 1 }) };
    const opened = [];
    const scope = {
        SCENARIOS_DATA: { hvac: { scenarios: [STATION('week-1'), STATION('week-2')] } },
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
        window: {}, document: { getElementById: () => null }, console,
    };
    const app = {
        currentSpecialization: 'hvac', _isScenarioCompleted: () => false,
        // Without a role it asks for one and leaves the record as it was.
        loadScenarioById: (id, at) => opened.push(id + ' at ' + at),
    };
    for (const m of ['_openLiveScenario', '_readActiveScenario', '_clearActiveScenario']) app[m] = loadMethod(APP, m, scope);
    app._openLiveScenario({ scenarioId: live, sessionId: 's2' });
    return { opened, left: app._readActiveScenario()?.scenarioId ?? null };
}

test('the story of the lesson before is dropped from the record', () => {
    assert.deepEqual(lessonStarts('week-1', 'week-2'), { opened: ['week-2 at 0'], left: null });
});

test('the lesson\'s own story keeps its station', () => {
    assert.deepEqual(lessonStarts('week-2', 'week-2'), { opened: ['week-2 at 1'], left: 'week-2' });
});
