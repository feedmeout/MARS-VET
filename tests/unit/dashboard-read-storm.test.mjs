/**
 * The LA dashboard's N+1 read storm.
 *
 * `_attachSessionsSnapshot` refetched events for EVERY session doc in the
 * window, serially, on EVERY snapshot:
 *
 *     onSnapshot(async (snap) => {
 *       for (const doc of snap.docs) {
 *         events = await this.getEventsForSession(...)   // unbounded query
 *       }
 *     })
 *
 * Each student's la-module heartbeats its session doc every 60s, and every
 * heartbeat re-fires the snapshot. With ~30 students that is 30 snapshots a
 * minute, each triggering up to 500 sequential unbounded queries — reads
 * scaling as N²·M per minute per open dashboard.
 *
 * The finding is the admin (unscoped) view of the same defect. It is currently latent
 * for non-admin teachers only because their teacherUid scope returns empty, so
 * fixing the fix would expose every teacher to it.
 *
 * The code's own comment defended the old behaviour — "the per-session
 * subcollection is small" — which is wrong twice over: `events` is a top-level
 * collection queried by sessionId, not a subcollection, and the query had no
 * limit.
 *
 * Later bounded further (the read bound at the top of firebase-service.js,
 * pinned by la-dashboard-read-bound.test.mjs): a pass reads at most 3,000
 * event documents. The fixtures below hold one event a session, so every case
 * stays inside it; the refetch cases are driven by docChanges() 'modified',
 * since their docs carry no version fields to move.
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

// Load firebase-service.js and hand back an instance wired to a fake Firestore
// that records every events query. `window.IS_FIREBASE_CONFIGURED` is left
// false so the constructor does not try to init().
function loadService() {
    const eventQueries = [];
    let snapshotHandler = null;
    let errorHandler = null;

    const eventsQuery = (state = {}) => ({
        where: (f, op, v) => eventsQuery({ ...state, where: [f, op, v] }),
        orderBy: (f, dir) => eventsQuery({ ...state, orderBy: [f, dir] }),
        limit: (n) => eventsQuery({ ...state, limit: n }),
        get: async () => {
            eventQueries.push(state);
            return { docs: [{ id: 'e1', data: () => ({ sessionId: state.where[2], t: 1 }) }] };
        },
    });
    const sessionsQuery = {
        orderBy: () => sessionsQuery,
        limit: () => sessionsQuery,
        onSnapshot: (onNext, onErr) => {
            snapshotHandler = onNext;
            errorHandler = onErr;
            return () => { snapshotHandler = null; };
        },
    };

    const ctx = {
        window: {
            IS_FIREBASE_CONFIGURED: false,
            addEventListener() {},
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise, JSON, Date, Map, Set, Array, Object, String, TypeError,
    };
    vm.createContext(ctx);
    // Every page that loads firebase-service.js loads erasure-filter.js first
    // (pinned by firebase-service-erasure.test.mjs), because the module's reads
    // now go through MarsErasure and that guard fails closed. Load it the same
    // way here rather than stubbing it — none of the fixtures below carry the
    // erasure tag, so it is a pass-through for the tests.
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(`${read('ar-app/analytics/firebase-service.js')}\nthis.__S = FirebaseService;`, ctx);

    const svc = new ctx.__S();
    svc.db = {};
    svc._scopedCollection = async (name) => (name === 'events' ? eventsQuery() : sessionsQuery);
    svc._sessionsDebounceMs = 5; // keep the tests fast
    return {
        svc, eventQueries,
        attach: (onChange) => svc._attachSessionsSnapshot(sessionsQuery, onChange, 500),
        fire: (snap) => snapshotHandler && snapshotHandler(snap),
        fail: (err) => errorHandler && errorHandler(err),
    };
}

// A snapshot of `n` sessions where only `changedIds` are reported as changed.
function makeSnap(n, changedIds = []) {
    const docs = Array.from({ length: n }, (_, i) => ({
        id: `sess-${i}`,
        data: () => ({ sessionId: `sess-${i}`, startTime: i }),
    }));
    return {
        docs,
        docChanges: () => docs
            .filter(d => changedIds.includes(d.id))
            .map(doc => ({ type: 'modified', doc })),
    };
}

const settle = () => new Promise((r) => setTimeout(r, 40));

test('the first snapshot fetches every session once', () => {
    // docChanges() reports every doc as 'added' initially, so the cold load is
    // unchanged — the fix must not make the first paint incomplete.
    const h = loadService();
    let got = null;
    h.attach((data) => { got = data; });
    const snap = makeSnap(50, Array.from({ length: 50 }, (_, i) => `sess-${i}`));
    h.fire(snap);
    return settle().then(() => {
        assert.equal(h.eventQueries.length, 50, 'cold load fetches each session once');
        assert.equal(got.length, 50, 'all 50 sessions are delivered');
    });
});

test('a later snapshot refetches ONLY the changed session', async () => {
    // The finding: one student heartbeat used to trigger 50 event queries.
    const h = loadService();
    let got = null;
    h.attach((data) => { got = data; });

    h.fire(makeSnap(50, Array.from({ length: 50 }, (_, i) => `sess-${i}`)));
    await settle();
    const afterCold = h.eventQueries.length;

    h.fire(makeSnap(50, ['sess-7']));
    await settle();

    assert.equal(h.eventQueries.length - afterCold, 1,
        'exactly one refetch for one changed session');
    assert.equal(got.length, 50, 'the other 49 still come back, from cache');
    assert.ok(got.every(entry => entry.events.length === 1),
        'cached sessions keep their events — the output is not degraded');
});

test('the events query is bounded and ordered for recency', () => {
    // It had no .limit() at all. Ordering DESC + reverse keeps the most recent
    // N; ascending + limit would have kept the OLDEST N and hidden live
    // activity from the dashboard.
    const h = loadService();
    h.attach(() => {});
    h.fire(makeSnap(1, ['sess-0']));
    return settle().then(() => {
        const q = h.eventQueries[0];
        assert.ok(q.limit > 0, 'the events query must be limited');
        assert.deepEqual(q.orderBy, ['timestamp', 'desc'],
            'must take the most recent events, not the oldest');
        assert.deepEqual(q.where, ['sessionId', '==', 'sess-0']);
    });
});

test('events are still handed back oldest-first', async () => {
    // Consumers were written against ascending order; the DESC query is an
    // implementation detail that must not leak.
    const h = loadService();
    h.svc._scopedCollection = async () => ({
        where() { return this; }, orderBy() { return this; }, limit() { return this; },
        get: async () => ({ docs: [
            { id: 'newest', data: () => ({ t: 3 }) },
            { id: 'middle', data: () => ({ t: 2 }) },
            { id: 'oldest', data: () => ({ t: 1 }) },
        ] }),
    });
    const events = await h.svc.getEventsForSession('sess-0');
    assert.deepEqual(events.map(e => e.id), ['oldest', 'middle', 'newest'],
        'the DESC fetch must be reversed back to ascending');
});

test('a burst of snapshots collapses into one pass', async () => {
    // 30 students heartbeating produce a drip of snapshots; without debouncing
    // each one walked the whole window.
    const h = loadService();
    let calls = 0;
    h.attach(() => { calls++; });

    for (let i = 0; i < 10; i++) h.fire(makeSnap(5, [`sess-${i % 5}`]));
    await settle();

    assert.equal(calls, 1, `10 snapshots must coalesce into one callback, got ${calls}`);
});

test('no changed session is lost when snapshots coalesce', async () => {
    // The debounce accumulates changed ids across the coalesced snapshots. If
    // it kept only the last snapshot's changes, earlier ones would go stale.
    const h = loadService();
    h.attach(() => {});
    h.fire(makeSnap(3, ['sess-0']));
    h.fire(makeSnap(3, ['sess-1']));
    h.fire(makeSnap(3, ['sess-2']));
    await settle();
    const fetched = h.eventQueries.map(q => q.where[2]).sort();
    assert.deepEqual(fetched, ['sess-0', 'sess-1', 'sess-2'],
        'every session changed during the burst must be refetched');
});

test('unsubscribing cancels a pending flush', async () => {
    // A debounced callback firing after teardown would call into a dashboard
    // that has already gone.
    const h = loadService();
    let calls = 0;
    const unsub = h.attach(() => { calls++; });
    h.fire(makeSnap(3, ['sess-0']));
    unsub();
    await settle();
    assert.equal(calls, 0, 'no callback may fire after unsubscribe');
});

test('one failing session does not lose the rest of the batch', async () => {
    const h = loadService();
    let got = null;
    h.attach((data) => { got = data; });
    let n = 0;
    h.svc._scopedCollection = async () => ({
        where(f, op, v) { this._id = v; return this; },
        orderBy() { return this; }, limit() { return this; },
        get: async () => {
            if (++n === 2) throw new Error('permission denied');
            return { docs: [{ id: 'e1', data: () => ({ t: 1 }) }] };
        },
    });
    h.fire(makeSnap(3, ['sess-0', 'sess-1', 'sess-2']));
    await settle();
    assert.equal(got.length, 3, 'all sessions still delivered');
    assert.equal(got.filter(e => e.events.length === 1).length, 2,
        'the two that succeeded keep their events');
});

test('the poll fallback is concurrent too', () => {
    // getAllSessionsWithEvents had the identical serial loop.
    const src = read('ar-app/analytics/firebase-service.js');
    const fn = src.slice(src.indexOf('async getAllSessionsWithEvents'),
                         src.indexOf('subscribeToAllSessions('));
    assert.ok(!/for \(const doc of sessionDocs\)/.test(fn),
        'the poll fallback must not await events session-by-session');
    assert.match(fn, /Promise\.all/, 'the poll fallback must fetch concurrently');
});
