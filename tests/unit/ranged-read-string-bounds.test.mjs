/**
 * A date-ranged research read reached Firestore and matched nothing.
 *
 * The fix corrected the orderBy so that getSessions({ dateRange }) and
 * getEvents(dateRange) no longer throw into their catch. The range itself was
 * still dead: both compared the field against `new Date(bound)`, a Firestore
 * Timestamp, while every writer stamps the field as an ISO-8601 STRING —
 * la-module's `startTime: new Date().toISOString()` and
 * `timestamp: new Date().toISOString()`, spread verbatim into the documents by
 * FirebaseService.saveSession and _eventDoc. A Firestore inequality only
 * matches values of the filter's own type, so `startTime >= <Date>` matched no
 * string-valued document and the Firestore leg of every ranged export
 * contributed nothing — now without even the console.warn the old throw
 * produced. Observed against the Firestore emulator (a string-stamped session
 * is returned for ISO-string bounds and not for Date bounds) and reproduced
 * below with a query fake that applies the same type rule.
 *
 * The bounds are now built as ISO strings (`new Date(x).toISOString()`), the
 * same form the writers store, so string is compared with string.
 *
 * NOT changed: an end bound is still the instant the option names — a
 * date-only `end: '2026-04-01'` is midnight at the start of that day, exactly
 * what the Date bound meant and what data-export.js's own range does. Making
 * the end inclusive of the whole day would be a new semantic, not a repair.
 * No live UI passes a range today; it remains the documented option of four
 * public methods.
 *
 * Fails against the unmodified tree: 3 of 5
 * (the unranged case and the writer premise hold either way).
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
const RAE = read('ar-app/analytics/research-analytics-export.js');

/**
 * A Firestore-compat query fake with the type rule that matters here: an
 * inequality matches only values of the same type as the bound, so a string
 * field is compared lexicographically with a string bound and never with a
 * Date. The orderBy rule is enforced too, so a regression there shows up
 * as a throw rather than a false pass.
 */
function typedDb(docsByCollection, log) {
    const INEQUALITY = new Set(['<', '<=', '>', '>=']);
    function matches(fieldValue, op, bound) {
        if (typeof fieldValue !== typeof bound) return false;
        if (typeof fieldValue === 'object') return false;   // a Date never equals a string
        switch (op) {
            case '>=': return fieldValue >= bound;
            case '<=': return fieldValue <= bound;
            case '>': return fieldValue > bound;
            case '<': return fieldValue < bound;
            default: return fieldValue === bound;
        }
    }
    function query(name, filters, orders) {
        return {
            where: (field, op, value) => query(name, filters.concat([{ field, op, value }]), orders),
            orderBy: (field) => query(name, filters, orders.concat([String(field)])),
            limit: () => query(name, filters, orders),
            startAfter: () => ({ get: async () => ({ empty: true, size: 0, docs: [] }) }),
            get: async () => {
                log.push({ name, filters, orders });
                const ineq = filters.find((f) => INEQUALITY.has(f.op));
                if (ineq && orders[0] !== ineq.field) {
                    throw new Error(`Invalid query: first orderBy must be '${ineq.field}'`);
                }
                const docs = (docsByCollection[name] || [])
                    .filter((d) => filters.every((f) => matches(d.data[f.field], f.op, f.value)))
                    .map((d) => ({ id: d.id, data: () => d.data }));
                return { empty: docs.length === 0, size: docs.length, docs };
            },
        };
    }
    return { collection: (name) => query(name, [], []) };
}

function loadExporter(db) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        firebase: { firestore: { FieldPath: { documentId: () => '__name__' } } },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    ctx.window = ctx;   // no FirebaseService on it: the helper falls back to db.collection
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return ex;
}

// Stamped exactly as la-module stamps them: toISOString() strings.
const DOCS = {
    sessions: [
        { id: 'sess-in', data: { participantId: 'S001', startTime: '2026-03-01T09:00:00.000Z' } },
        { id: 'sess-out', data: { participantId: 'S002', startTime: '2026-06-01T09:00:00.000Z' } },
    ],
    events: [
        { id: 'ev-in', data: { sessionId: 'sess-in', eventType: 'location_visit', timestamp: '2026-03-01T09:01:00.000Z' } },
        { id: 'ev-out', data: { sessionId: 'sess-out', eventType: 'location_visit', timestamp: '2026-01-01T09:01:00.000Z' } },
    ],
};

test('a ranged sessions read matches the string-stamped session', async () => {
    const log = [];
    const ex = loadExporter(typedDb(DOCS, log));
    const sessions = await ex.getSessions({ dateRange: { start: '2026-02-01', end: '2026-04-01' } });
    // Spread: the module's arrays come from the vm realm, and strict
    // deepEqual compares prototypes.
    assert.deepEqual([...sessions.map((s) => s.sessionId)], ['sess-in'],
        `the range matched nothing it should have: ${JSON.stringify(log)}`);
});

test('a ranged events read matches the string-stamped event', async () => {
    const log = [];
    const ex = loadExporter(typedDb(DOCS, log));
    const events = await ex.getEvents({ start: '2026-02-01' });
    assert.deepEqual([...events.map((e) => e.id)], ['ev-in'],
        `the range matched nothing it should have: ${JSON.stringify(log)}`);
});

test('the bounds sent to Firestore are ISO strings, the form the writers store', async () => {
    const log = [];
    const ex = loadExporter(typedDb(DOCS, log));
    await ex.getSessions({ dateRange: { start: '2026-02-01', end: '2026-04-01T12:00:00Z' } });
    await ex.getEvents({ start: '2026-02-01', end: '2026-04-01T12:00:00Z' });
    for (const q of log) {
        assert.equal(q.filters.length, 2, `${q.name}: both bounds applied`);
        for (const f of q.filters) {
            assert.equal(typeof f.value, 'string', `${q.name} ${f.op} bound must be a string, got ${typeof f.value}`);
        }
        assert.equal(q.filters[0].value, new Date('2026-02-01').toISOString());
        assert.equal(q.filters[1].value, new Date('2026-04-01T12:00:00Z').toISOString());
    }
});

test('an unranged read still sends no filter and orders by documentId alone', async () => {
    const log = [];
    const ex = loadExporter(typedDb(DOCS, log));
    const sessions = await ex.getSessions({});
    const events = await ex.getEvents(null);
    assert.equal(sessions.length, 2);
    assert.equal(events.length, 2);
    for (const q of log) {
        assert.equal(q.filters.length, 0);
        assert.deepEqual(q.orders, ['__name__']);
    }
});

test('premise — the writers really do store startTime and timestamp as ISO strings', () => {
    const la = read('ar-app/analytics/la-module.js');
    assert.match(la, /startTime: \(resumed && resumed\.startTime\) \|\| new Date\(\)\.toISOString\(\)/,
        'la-module stamps the session start as an ISO string');
    assert.ok((la.match(/timestamp: new Date\(\)\.toISOString\(\)/g) || []).length >= 5,
        'and every event timestamp likewise');
    const fs = read('ar-app/analytics/firebase-service.js');
    assert.match(fs, /collection\('sessions'\)\.doc\(sessionData\.sessionId\)\.set\(\{\s*\.\.\.sessionData,/,
        'saveSession spreads the session document without converting startTime');
    assert.match(fs, /_eventDoc\(event\) \{[\s\S]*?return \{\s*\.\.\.rest,/,
        '_eventDoc spreads the event without converting timestamp');
});
