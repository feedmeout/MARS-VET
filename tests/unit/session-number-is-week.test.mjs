/**
 * session_number carries the week on every learning_analytics and session_log row.
 *
 * Nothing in the app writes sessionNumber onto a session document, so the column resolves the week at export time with
 * data-export's _weekFromSession(session) (weekNumber, else the scenario id). That is used in
 * _assembleLocationMetricsFromEvents, in both branches of exportSessionLog, and in the live LA branch, the same resolution
 * rashomon_sharing's week already has, so the study's time key is joinable across all three tables. Week 0 (the training
 * mission) exports as 0, not null.
 *
 * A session with no week information anywhere exports null and not a guessed 1: a blank cell reads as missing, and a
 * fabricated 1 is indistinguishable from a real week-1 row. The rashomon_sharing column keeps its own `|| null`.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DE = read('ar-app/analytics/data-export.js');
const LA = read('ar-app/analytics/la-module.js');
const CONFIG = read('ar-app/js/research-config.js');

function realm() {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise,
        isFinite, parseInt, parseFloat,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(CONFIG, ctx);
    vm.runInContext(DE, ctx);
    return ctx.window.DataExport;
}

const T = '2026-03-01T09:10:00.000Z';
const session = (over = {}) => ({
    sessionId: 's1', participantId: 'S001', teamId: 'T1',
    condition: 'AR_ASYMMETRIC', startTime: '2026-03-01T09:00:00Z', ...over,
});
const EVENTS = [
    { eventId: 'e1', eventType: 'hint_usage', sessionId: 's1', timestamp: T, data: { locationIndex: 0 } },
];
const laRow = (de, sd) => JSON.parse(de.exportLearningAnalytics('json', [{ session: sd, events: EVENTS }]))[0];
const logRow = (de, sd) => JSON.parse(de.exportSessionLog('json', [{ session: sd, events: EVENTS }]))[0];

test('case 1: learning_analytics carries the stamped week as session_number', () => {
    const de = realm();
    assert.equal(laRow(de, session({ weekNumber: 3 })).session_number, 3);
});

test('case 2: session_log carries it too — the week scaffolding_level came from', () => {
    const de = realm();
    const row = logRow(de, session({ weekNumber: 3 }));
    assert.equal(row.session_number, 3);
    assert.equal(row.scaffolding_level, 'HIGH', 'derived from the same week 3');
});

test('case 3: an older session with only a scenario id resolves the week the same way', () => {
    // Data already in Firestore was written before startSession stamped
    // weekNumber; the id encodes the week and the export repairs it.
    const de = realm();
    const sd = session({ scenarioId: 'hvac-refrigeration-03' });
    assert.equal(laRow(de, sd).session_number, 3);
    assert.equal(logRow(de, sd).session_number, 3);
});

test('case 4: week 0 is a real week and exports as 0, not null', () => {
    const de = realm();
    const sd = session({ weekNumber: 0, scenarioId: 'week0-ministry-01' });
    assert.equal(laRow(de, sd).session_number, 0);
    assert.equal(logRow(de, sd).session_number, 0);
});

test('case 5: no week information anywhere stays null — never a guessed 1', () => {
    const de = realm();
    const sd = session({ scenarioId: 'custom-scenario' });
    assert.equal(laRow(de, sd).session_number, null);
    assert.equal(logRow(de, sd).session_number, null);
});

test('case 6: the three tables of one bundle now agree on the time key', () => {
    const de = realm();
    const sd = session({ weekNumber: 2 });
    const events = [
        ...EVENTS,
        { eventId: 'e2', eventType: 'rashomon_sharing', sessionId: 's1', timestamp: T, data: {
            team_id: 'T1', session_number: 2, location_index: 0, role_shared: 'navigator',
            sharing_timestamp: T, sharing_order: 1, sharing_method: 'described_it', story_completeness: 0.25,
        } },
    ];
    const b = JSON.parse(de.exportAllTables('json', [{ session: sd, events }]));
    assert.equal(b.rashomon_sharing.length, 1, 'fixture sanity: one share row');
    assert.equal(b.rashomon_sharing[0].session_number, 2);
    assert.equal(b.learning_analytics[0].session_number, 2, 'joinable to rashomon_sharing');
    assert.equal(b.session_log[0].session_number, 2, 'joinable to rashomon_sharing');
});

test('case 7: the CSV cell is the week, and 0 is written as 0', () => {
    const de = realm();
    const cell = (csv) => {
        const [head, first] = csv.split('\n');
        return first.split(',')[head.split(',').indexOf('session_number')];
    };
    assert.equal(cell(de.exportLearningAnalytics('csv', [{ session: session({ weekNumber: 3 }), events: EVENTS }])), '3');
    assert.equal(cell(de.exportSessionLog('csv', [{ session: session({ weekNumber: 3 }), events: EVENTS }])), '3');
    assert.equal(cell(de.exportSessionLog('csv', [{ session: session({ weekNumber: 0 }), events: EVENTS }])), '0');
});

test('case 8: the live LA branch is handed the same resolution', () => {
    // The stored branch and the live branch must not disagree on one column.
    const at = DE.indexOf('const liveMetrics = window.LA.assembleAllLocationMetrics(');
    assert.notEqual(at, -1);
    assert.match(DE.slice(at, at + 300), /this\._weekFromSession\(window\.LA\.sessionData\)/);
    assert.ok(!/session_number: sd\.sessionNumber \|\| null/.test(DE), 'session_log must not read the never-written field alone');
    assert.ok(!/session_number: sessionData\.sessionNumber \|\| null/.test(DE));
});

test('case 9: the docblock tells the truth about who writes the week', () => {
    // la-module stamps it, so the docblock must not say no writer exists.
    assert.match(LA, /weekNumber: this\._currentWeekNumber\(\),/, 'startSession stamps weekNumber');
    assert.ok(!/have no writer anywhere in the app/.test(DE), 'stale claim');
    assert.match(DE, /la-module startSession stamps/);
});

test('a share logged without its week takes the week of its session', () => {
    const de = realm();
    const share = { eventId: 'e2', eventType: 'rashomon_sharing', sessionId: 's1', timestamp: T, data: {
        team_id: null, session_number: null, location_index: 0, role_shared: 'navigator', sharing_timestamp: T,
    } };
    for (const [over, week] of [[{ weekNumber: 3 }, 3], [{ weekNumber: 0, scenarioId: 'tourism-x1' }, 0], [{}, null]]) {
        const b = JSON.parse(de.exportAllTables('json', [{ session: session(over), events: [...EVENTS, share] }]));
        assert.equal(b.rashomon_sharing[0].session_number, week);
        assert.equal(b.learning_analytics[0].session_number, week);
    }
});

test('the time in the id of a teacher\'s own story is not a week', () => {
    const de = realm();
    const share = { eventId: 'e2', eventType: 'rashomon_sharing', sessionId: 's1', timestamp: T, data: {
        location_index: 0, role_shared: 'navigator', sharing_timestamp: T,
    } };
    for (const [scenarioId, week] of [['custom-1766650000000', null], ['hvac-refrigeration-53', null],
        ['hvac-refrigeration-03', 3], ['week-52', 52]]) {
        const b = JSON.parse(de.exportAllTables('json', [{ session: session({ scenarioId }), events: [...EVENTS, share] }]));
        for (const t of ['rashomon_sharing', 'learning_analytics', 'session_log']) assert.equal(b[t][0].session_number, week, `${t} ${scenarioId}`);
    }
});
