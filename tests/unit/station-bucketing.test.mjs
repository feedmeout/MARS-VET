/**
 * Every location-less event was filed under station 2.
 *
 *     const locationIndex = event.data?.locationIndex ?? event.locationIndex ?? 1;
 *     const stationNum = locationIndex + 1;   // Convert 0-indexed to 1-indexed
 *
 * The default was 1, and the very next line adds 1 — so session_start,
 * research_condition, consent, week assignment and the scaffolding events all
 * landed on STATION 2. The `1` reads like the 0-indexed and 1-indexed
 * conventions being confused in the one line that converts between them.
 *
 * Every caller turns the station map into one CSV ROW PER STATION, so it ran both
 * ways: station 2's metrics were polluted with session-level events that had
 * nothing to do with it, and a session whose events were ALL location-less
 * produced a phantom station-2 row for a station the team never visited.
 *
 * All 14 scenarios ship two locations, so station 2 is a REAL station. The
 * phantom data landed on top of genuine rows rather than in an obviously bogus
 * bucket — which is why it stayed invisible.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'ar-app/analytics/research-analytics-export.js'), 'utf8');

// The real grouper, lifted so the test cannot drift from what ships.
const groupByStation = (() => {
    const start = SRC.indexOf('groupByStation(events) {');
    assert.notEqual(start, -1, 'groupByStation must still exist');
    const open = SRC.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < SRC.length; i++) {
        const c = SRC[i], next = SRC[i + 1];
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
    const method = SRC.slice(start, i + 1);
    assert.ok(method.length > 200, 'the extracted grouper must not be empty');
    // eslint-disable-next-line no-new-func
    const obj = new Function(`return ({ ${method} });`)();
    return obj.groupByStation.bind(obj);
})();

// The event shapes the exporter actually receives.
const atStation = (locationIndex, type = 'writing_submission') =>
    ({ eventType: type, data: { locationIndex } });
const sessionLevel = (type) => ({ eventType: type, data: {} });

test('session-level events no longer land on station 2', () => {
    // The finding. None of the session-level events belong to any station.
    const grouped = groupByStation([
        sessionLevel('session_start'),
        sessionLevel('research_condition'),
        sessionLevel('week_number_assigned'),
        sessionLevel('scaffolding_level_per_session'),
    ]);
    assert.deepEqual(grouped, {}, 'no station rows should exist at all');
});

test('the OLD default really did produce station 2 — demonstrated', () => {
    const oldIndex = (e) => e.data?.locationIndex ?? e.locationIndex ?? 1;
    assert.equal(oldIndex(sessionLevel('session_start')) + 1, 2);
});

test('a session of only session-level events invents no phantom row', () => {
    // Every caller does Object.entries(...) and emits one CSV row per key, so
    // an empty map is the difference between a phantom station and none.
    const grouped = groupByStation([sessionLevel('session_start'), sessionLevel('consent_given')]);
    assert.equal(Object.keys(grouped).length, 0);
});

test('location 0 is station 1 — NOT dropped as falsy', () => {
    // The load-bearing detail. `||` instead of `??` would discard the first
    // station of every scenario, which is a worse bug than the one being fixed.
    const grouped = groupByStation([atStation(0), atStation(0)]);
    assert.deepEqual(Object.keys(grouped), ['1']);
    assert.equal(grouped['1'].length, 2);
});

test('real station events still group correctly', () => {
    const grouped = groupByStation([atStation(0), atStation(1), atStation(1), atStation(0)]);
    assert.deepEqual(Object.keys(grouped).sort(), ['1', '2']);
    assert.equal(grouped['1'].length, 2);
    assert.equal(grouped['2'].length, 2);
});

test('station 2 keeps its own events and gains nobody else\'s', () => {
    // The pollution half, stated directly: the same input that used to make
    // station 2 look like four events now reports the two that are real.
    const grouped = groupByStation([
        atStation(1, 'writing_submission'),
        atStation(1, 'location_duration'),
        sessionLevel('session_start'),
        sessionLevel('research_condition'),
    ]);
    assert.equal(grouped['2'].length, 2);
    assert.deepEqual(grouped['2'].map((e) => e.eventType),
        ['writing_submission', 'location_duration']);
});

test('a top-level locationIndex is still honoured', () => {
    // Some events carry it outside `data`. That fallback must survive.
    const grouped = groupByStation([{ eventType: 'x', locationIndex: 1 }]);
    assert.deepEqual(Object.keys(grouped), ['2']);
});

test('nonsense indices are dropped rather than bucketed', () => {
    // A negative or non-integer index cannot name a station; filing it under
    // one would be the same class of error as the `?? 1` default.
    const grouped = groupByStation([
        atStation(-1), atStation(1.5), atStation('abc'), atStation(NaN),
    ]);
    assert.deepEqual(grouped, {});
});

test('a numeric string index still works', () => {
    // Firestore round-trips and CSV re-imports can stringify it.
    const grouped = groupByStation([{ eventType: 'x', data: { locationIndex: '0' } }]);
    assert.deepEqual(Object.keys(grouped), ['1']);
});

test('empty and malformed input do not throw', () => {
    assert.deepEqual(groupByStation([]), {});
    assert.deepEqual(groupByStation(null), {});
    assert.deepEqual(groupByStation([null, undefined]), {});
});

test('the bad default is gone from the source', () => {
    // Scanned over code only — the fix's own comment quotes the old default.
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const at = code.indexOf('groupByStation(events) {');
    const body = code.slice(at, at + 900);
    assert.ok(!/locationIndex \?\?\s*\n?\s*1;/.test(body), 'the `?? 1` default must be gone');
    assert.match(body, /if \(raw === null \|\| raw === undefined\) return;/);
    assert.match(body, /const stationNum = locationIndex \+ 1;/,
        'the 0-to-1 conversion itself is correct and must stay');
});

test('every caller still turns the map into one row per station', () => {
    // Why an empty map matters. If a caller ever started defaulting a missing
    // station itself, the phantom row would come back one layer up.
    const callers = SRC.match(/const stationEvents = this\.groupByStation\(sessionEvents\);/g) || [];
    assert.ok(callers.length >= 4, `expected the station exporters, saw ${callers.length}`);
    assert.match(SRC, /for \(const \[stationNum, stationData\] of Object\.entries\(stationEvents\)\)/);
});
