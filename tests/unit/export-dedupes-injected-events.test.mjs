/**
 * The eventId dedupe never reached the export a teacher downloads.
 *
 * Measured: 47 event documents for 42 distinct eventIds after one lesson
 * (the replay race across a page navigation) and added _dedupeByEventId to
 * data-export.js — inside getEvents(). But getEvents is reachable only
 * through exportAll / exportEvents / exportSessions / exportFor*, which no
 * page calls. Every export the app ships — hub.html exportDataCSV/JSON and
 * the LA dashboard's export buttons — passes pre-fetched { session, events }
 * records into exportAllTables, and those reach the metrics through
 * _resolveSessionRecords, which handed rec.events through untouched. The hub's
 * buildMergedSessionsForExport pushes every event document as-is.
 *
 * OBSERVED by running data-export.js in a vm with an injected session holding
 * two cases_info_sharing docs sharing eventId 'e1' and two hint_usage docs
 * sharing 'e2': info_sharing_events 2, hints_used 2 — and, worse,
 * info_sharing_double_counted TRUE, because the two copies carry the same
 * role, location and timestamp, which is exactly the signature. A
 * storage-layer replay duplicate was being filed as the condition-correlated
 * defect the seam column exists to isolate.
 *
 * FIXED by applying _dedupeByEventId in _resolveSessionRecords, on both the
 * injected and the localStorage branch, so every table built from those
 * records (learning_analytics, session_log, rashomon_sharing) counts each
 * event once. getEvents keeps its own call for the generic family.
 *
 * DELIBERATELY NOT CHANGED: the dedupe rule itself (first occurrence wins,
 * a record with no eventId passes through), the seam (two DISTINCT
 * events with the same role/location/timestamp are still flagged — that is
 * its job), and the callers in hub.html and the dashboard, which are now
 * covered by the shared path rather than by a third copy of the rule.
 *
 * Fails against the unmodified tree: cases 1, 2, 3, 6 and 8 (5 of 8).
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
const CONFIG = read('ar-app/js/research-config.js');

/** DataExport in a realm, with a fake localStorage the stored branch reads. */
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
    vm.createContext(ctx);
    vm.runInContext(CONFIG, ctx);
    vm.runInContext(DE, ctx);
    const de = ctx.window.DataExport;
    assert.ok(de, 'DataExport must be exposed');
    return { de, store };
}

const SESSION = {
    sessionId: 's1', participantId: 'S001', teamId: 'T1',
    condition: 'AR_ASYMMETRIC', weekNumber: 2, startTime: '2026-03-01T09:00:00Z',
};
const T = '2026-03-01T09:10:00.000Z';
const ev = (eventId, eventType, data, timestamp = T) =>
    ({ eventId, eventType, sessionId: 's1', timestamp, data });

// The shape measured: one event written twice under a fresh document id,
// identical in every field an export column reads.
const REPLAYED = [
    ev('e1', 'cases_info_sharing', { locationIndex: 0, role: 'navigator' }),
    ev('e1', 'cases_info_sharing', { locationIndex: 0, role: 'navigator' }),
    ev('e2', 'hint_usage', { locationIndex: 0 }),
    ev('e2', 'hint_usage', { locationIndex: 0 }),
];

const la = (de, events, session = SESSION) =>
    JSON.parse(de.exportLearningAnalytics('json', [{ session, events }]));

test('case 1: the injected (hub / dashboard) path counts a replayed event once', () => {
    const { de } = realm();
    const [row] = la(de, REPLAYED);
    assert.equal(row.info_sharing_events, 1, 'one share, two documents');
    assert.equal(row.hints_used, 1, 'one hint, two documents');
});

test('case 2: a replay duplicate is no longer filed as the O-07 double count', () => {
    // Same role, same location, same timestamp is the signature — but
    // the pair is one event stored twice, not one action logged twice.
    const { de } = realm();
    const [row] = la(de, REPLAYED);
    assert.equal(row.info_sharing_double_counted, false);
    assert.equal(row.info_sharing_events_deduped, 1);
    // And the bundle the hub's Export JSON builds agrees, table by table.
    const bundle = JSON.parse(de.exportAllTables('json', [{ session: SESSION, events: REPLAYED }]));
    assert.equal(bundle.learning_analytics[0].info_sharing_events, 1);
    assert.equal(bundle.learning_analytics[0].info_sharing_double_counted, false);
});

test('case 3: the localStorage branch dedupes too', () => {
    const { de, store } = realm();
    store.set('la_sessions', JSON.stringify(['s1']));
    store.set('la_session_s1', JSON.stringify({ session: SESSION, events: REPLAYED }));
    const [row] = JSON.parse(de.exportLearningAnalytics('json'));
    assert.equal(row.info_sharing_events, 1);
    assert.equal(row.hints_used, 1);
});

test('case 4: two DISTINCT shares with the O-07 signature are still counted and flagged', () => {
    // The seam keeps its job: different eventIds are different events.
    const { de } = realm();
    const [row] = la(de, [
        ev('e1', 'cases_info_sharing', { locationIndex: 0, role: 'navigator' }),
        ev('e9', 'cases_info_sharing', { locationIndex: 0, role: 'navigator' }),
    ]);
    assert.equal(row.info_sharing_events, 2, 'raw count is never altered');
    assert.equal(row.info_sharing_events_deduped, 1);
    assert.equal(row.info_sharing_double_counted, true);
});

test('case 5: records with no eventId pass through, never collapsed', () => {
    // Pre-eventId builds. Merging them on some other guess would lose rows.
    const { de } = realm();
    const [row] = la(de, [
        { eventType: 'hint_usage', sessionId: 's1', timestamp: T, data: { locationIndex: 0 } },
        { eventType: 'hint_usage', sessionId: 's1', timestamp: T, data: { locationIndex: 0 } },
    ]);
    assert.equal(row.hints_used, 2);
});

test('case 6: _resolveSessionRecords applies the dedupe on both of its branches', () => {
    const at = DE.indexOf('\n    _resolveSessionRecords(injectedSessions) {');
    assert.notEqual(at, -1, '_resolveSessionRecords not found — renamed?');
    const body = DE.slice(at, DE.indexOf('\n    }\n', at));
    const calls = body.match(/this\._dedupeByEventId\(/g) || [];
    assert.equal(calls.length, 2, 'injected branch and localStorage branch');
    assert.ok(!/events: \(rec && rec\.events\) \|\| \[\],/.test(body), 'injected events must not pass through raw');
    assert.ok(!/events: parsed\.events \|\| \[\],/.test(body), 'stored events must not pass through raw');
});

test('case 7: getEvents keeps its own dedupe for the generic family', () => {
    const at = DE.indexOf('async getEvents(dateRange = null, groupIds = null) {');
    assert.notEqual(at, -1);
    assert.match(DE.slice(at, DE.indexOf('\n    }\n', at)), /return this\._dedupeByEventId\(events\);/);
});

test('case 8: the caller\'s array is left alone and order is preserved', () => {
    const { de } = realm();
    const input = REPLAYED.map((e) => ({ ...e }));
    const before = JSON.stringify(input);
    la(de, input);
    assert.equal(JSON.stringify(input), before, 'exporters must not mutate injected data');
    const [rec] = de._resolveSessionRecords([{ session: SESSION, events: input }]);
    assert.deepEqual(JSON.parse(JSON.stringify(rec.events.map((e) => e.eventId))), ['e1', 'e2']);
});
