/**
 * A date-ranged research read reaches Firestore.
 *
 * getSessions({ dateRange }) and getEvents(dateRange) add
 * `where('startTime' | 'timestamp', '>=' / '<=', …)` and then hand the query to
 * _readResearchCollection, which appends `orderBy(FieldPath.documentId())` so that its cursor has a
 * total order.
 *
 * The Firestore SDK the dashboard loaded when this was written (firebase-firestore-compat 9.22.0)
 * validates that combination on the CLIENT and throws:
 *
 *     Invalid query. You have a where filter with an inequality (<, <=, !=, not-in, >, or >=) on
 *     field 'startTime' and so you must also use 'startTime' as your first argument to orderBy(), but
 *     your first orderBy() is on field '__name__' instead.
 *
 * (The string is in the 9.22.0 build; it went when the SDK gained multiple-inequality support in
 * 10.11, so the 12.x build the pages load now sends such a query to the server instead.) The throw would land in each getter's catch, which console.warns and carries
 * on, so a caller passing a range would get an export built from the device's localStorage only,
 * with nothing on screen to say so. So each ranged callback orders by its own range field first; the
 * helper's documentId order is the tiebreaker, and startAfter(doc) pages over both. No live UI passes
 * a range today, so the ranged read is a latent path, but it is the documented option of four public
 * methods.
 *
 * The fake query below enforces the 9.22 rule, so the cases are behavioural. The unranged case pins
 * that nothing else moved. With the SDK now past 10.11 the ordering is belt-and-braces: it keeps the
 * cursor total and is the order the server puts inequality fields in anyway, so it stays (and a
 * rollback to 9.x would need it again).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');

const INEQUALITY = new Set(['<', '<=', '>', '>=', '!=', 'not-in']);

/**
 * A Firestore-compat query fake that applies the 9.x client validation: with
 * an inequality filter, the FIRST orderBy must be on that field.
 */
function fakeDb(docsByCollection, log) {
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
                    throw new Error(`Invalid query. You have a where filter with an inequality on field '${ineq.field}' ` +
                        `and so you must also use '${ineq.field}' as your first argument to orderBy(), ` +
                        `but your first orderBy() is on field '${orders[0]}' instead.`);
                }
                const docs = (docsByCollection[name] || []).map((d) => ({ id: d.id, data: () => d.data }));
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

const DOCS = {
    sessions: [{ id: 'sess-1', data: { participantId: 'S001', startTime: '2026-03-01T09:00:00Z', condition: 'AR_SYMMETRIC' } }],
    events: [{ id: 'ev-1', data: { sessionId: 'sess-1', eventType: 'location_visit', timestamp: '2026-03-01T09:01:00Z' } }],
};

test('a ranged sessions read reaches Firestore instead of the catch', async () => {
    const log = [];
    const ex = loadExporter(fakeDb(DOCS, log));
    const sessions = await ex.getSessions({ dateRange: { start: '2026-02-01', end: '2026-04-01' } });
    assert.equal(sessions.length, 1, `the ranged read was swallowed: ${JSON.stringify(log)}`);
    assert.equal(sessions[0].sessionId, 'sess-1');
});

test('a ranged events read reaches Firestore instead of the catch', async () => {
    const log = [];
    const ex = loadExporter(fakeDb(DOCS, log));
    const events = await ex.getEvents({ start: '2026-02-01' });
    assert.equal(events.length, 1, `the ranged read was swallowed: ${JSON.stringify(log)}`);
    assert.equal(events[0].id, 'ev-1');
});

test('the range field is the first orderBy and documentId the tiebreaker', async () => {
    const log = [];
    const ex = loadExporter(fakeDb(DOCS, log));
    await ex.getSessions({ dateRange: { end: '2026-04-01' } });
    await ex.getEvents({ start: '2026-02-01', end: '2026-04-01' });
    const sessionsQ = log.find((q) => q.name === 'sessions');
    const eventsQ = log.find((q) => q.name === 'events');
    assert.deepEqual(sessionsQ.orders, ['startTime', '__name__']);
    assert.deepEqual(eventsQ.orders, ['timestamp', '__name__']);
    assert.ok(sessionsQ.filters.some((f) => f.field === 'startTime' && f.op === '<='),
        'the range filter itself is unchanged');
});

test('an unranged read still orders by documentId alone', async () => {
    // Nothing else moved: without a range there is no inequality, and the
    // helper's cursor order is exactly what the fix gave it.
    const log = [];
    const ex = loadExporter(fakeDb(DOCS, log));
    await ex.getSessions({});
    await ex.getEvents(null);
    for (const q of log) {
        assert.deepEqual(q.orders, ['__name__'], `${q.name}: ${JSON.stringify(q.orders)}`);
        assert.equal(q.filters.length, 0);
    }
});

test('premise — the dashboard loads the vendored compat SDK, past the 9.x client-side rule', () => {
    // 12.x has multiple-inequality support (10.11 and later), so the ordering
    // above is belt-and-braces; on 9.x it was what kept the read from throwing.
    const page = read('ar-app/analytics/teacher-dashboard.html');
    const m = /vendor\/firebase\/(\d+)\.\d+\.\d+\/firebase-firestore-compat\.js/.exec(page);
    assert.ok(m, 'the dashboard loads the self-hosted Firestore compat SDK');
    assert.ok(Number(m[1]) >= 11, 'a major with multiple-inequality support; on 9.x the ordering is load-bearing again');
});
