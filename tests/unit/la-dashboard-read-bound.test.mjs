/**
 * The LA Dashboard's event read is bounded, so one refresh cannot spend the
 * platform's daily reads.
 *
 * Production runs on the Spark plan: 50,000 document reads a day for the whole
 * platform, after which every read fails until the daily reset. With the
 * per-session events index declared (firestore-index-coverage.test.mjs) each
 * call reads up to EVENTS_PER_SESSION_LIMIT (500) documents, so a 500-session
 * window would cost 250,000 reads per getAllSessionsWithEvents.
 *
 * The read bound at the top of firebase-service.js (_windowEvents) keeps it
 * small: the window's sessions are read newest first, a page of 100 at a time;
 * one pass reads at most 3,000 event documents and passes run one at a time; a
 * page reads at most 3,000 of history (quiet sessions it does not hold) in its
 * life; a session whose doc has not moved is never read again, and a changed one
 * reads only what it logged since; a failed read is retried instead of kept as
 * an empty list; and the LA dashboard reports every entry not read in full yet
 * (eventsComplete: false) as a cut window. Covering the whole window over later
 * visits, and the device store that makes that once per device, are pinned by
 * la-history-fill.test.mjs.
 *
 * The sessions query (its window and cost), the shape the callers receive (an
 * extra eventsComplete key only) and getEventsForSession (the newest N, oldest
 * first, [] on failure) are unchanged.
 *
 * Mutation: raise EVENT_READS_PER_PASS, EVENT_READ_PAGE or
 * EVENT_HISTORY_READS_PER_PAGE and case 1 fails; drop the version check in
 * _nextRead and case 2 fails; drop the `since` branch and case 3 fails.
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

const T0 = Date.UTC(2026, 9, 30, 9, 0, 0);
const iso = (ms) => new Date(ms).toISOString();

/**
 * firebase-service.js in a VM over an in-memory Firestore that answers the
 * queries the service builds (sessionId ==, timestamp > / >=, orderBy, limit) and
 * counts every events document a query returns, a query that returns none
 * counting one (Firestore's minimum charge).
 */
function harness({ sessions = 10, eventsEach = 50 } = {}) {
    const meta = new Map();     // sessionId -> session doc fields
    const store = new Map();    // sessionId -> events, oldest first
    const order = [];
    for (let i = 0; i < sessions; i++) {
        const id = 's' + String(i).padStart(3, '0');
        order.push(id);
        meta.set(id, { sessionId: id, startTime: iso(T0 - i * 60000), savedAt: 1, lastActivityAt: iso(T0) });
        store.set(id, Array.from({ length: eventsEach }, (_, j) =>
            ({ id: `${id}-e${j}`, sessionId: id, eventType: 'x', timestamp: iso(T0 + j * 1000) })));
    }
    const stats = { eventReads: 0, eventQueries: [] };
    const failOnce = new Set();

    const query = (name, st = { where: [] }) => ({
        where: (f, op, v) => query(name, { ...st, where: [...st.where, [f, op, v]] }),
        orderBy: (f, dir = 'asc') => query(name, { ...st, orderBy: [f, dir] }),
        limit: (n) => query(name, { ...st, limit: n }),
        get: async () => {
            if (name === 'sessions') {
                return { docs: order.map((id) => ({ id, data: () => ({ ...meta.get(id) }) })) };
            }
            stats.eventQueries.push(st);
            const sid = (st.where.find((w) => w[0] === 'sessionId') || [])[2];
            if (failOnce.has(sid)) { failOnce.delete(sid); throw new Error('unavailable'); }
            let rows = (store.get(sid) || []).slice();
            const since = st.where.find((w) => w[0] === 'timestamp' && (w[1] === '>=' || w[1] === '>'));
            if (since) rows = rows.filter((e) => (since[1] === '>' ? e.timestamp > since[2] : e.timestamp >= since[2]));
            if (st.orderBy && st.orderBy[1] === 'desc') rows.reverse();
            rows = rows.slice(0, st.limit ?? Infinity);
            stats.eventReads += Math.max(1, rows.length);
            return { docs: rows.map(({ id, ...rest }) => ({ id, data: () => ({ ...rest }) })) };
        },
    });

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
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(`${read('ar-app/analytics/firebase-service.js')}\nthis.__S = FirebaseService;`, ctx);
    const svc = new ctx.__S();
    svc.db = {};
    svc._sessionsDebounceMs = 1;
    svc._scopedCollection = async (name) => query(name);

    return {
        svc, stats, failOnce, order,
        /** A student device heartbeats its session doc after logging `n` events. */
        log(id, n) {
            const evs = store.get(id);
            const from = evs.length;
            for (let j = 0; j < n; j++) {
                evs.push({ id: `${id}-e${from + j}`, sessionId: id, eventType: 'x',
                    timestamp: iso(T0 + (from + j) * 1000) });
            }
            const m = meta.get(id);
            meta.set(id, { ...m, savedAt: m.savedAt + 1, lastActivityAt: iso(T0 + (from + n) * 1000) });
        },
        sessionDocs: () => order.map((id) => ({ id, data: () => ({ ...meta.get(id) }) })),
    };
}

const settle = () => new Promise((r) => setTimeout(r, 30));

test('case 1: the worst-case refresh reads at most 3,000 events, newest sessions first', async () => {
    // 500 sessions x 500 events: unbounded, the single call read 250,000.
    const h = harness({ sessions: 500, eventsEach: 500 });
    const out = await h.svc.getAllSessionsWithEvents(500);
    assert.equal(out.length, 500, 'every session of the window is still delivered');
    assert.ok(h.stats.eventReads <= 3000, `one refresh read ${h.stats.eventReads} event documents`);
    const withEvents = out.filter((e) => e.events.length > 0).map((e) => e.session.sessionId);
    assert.deepEqual(withEvents, h.order.slice(0, withEvents.length), 'the newest sessions are read first');
    assert.ok(out.every((e) => e.eventsComplete === false),
        'each entry is marked short: the ones reached have a first page of 500, the rest nothing yet');
    assert.ok(h.stats.eventQueries.every((q) => q.limit <= 100), 'every read is one page');
    // The page's history is spent: the rest waits for a later visit
    // (la-history-fill.test.mjs), not for the next refresh of the same page.
    const before = h.stats.eventReads;
    await h.svc.getAllSessionsWithEvents(500);
    assert.equal(h.stats.eventReads, before, 'a second refresh on the page reads no more history');
});

test('case 2: a refresh with nothing written reads no events at all', async () => {
    // A finished session's doc never moves again, so its events are read once
    // per page — the second poll, the tab-return reload, the next render.
    const h = harness({ sessions: 10, eventsEach: 50 });
    const first = await h.svc.getAllSessionsWithEvents(500);
    assert.ok(first.every((e) => e.events.length === 50 && e.eventsComplete === true));
    const before = h.stats.eventReads;
    const again = await h.svc.getAllSessionsWithEvents(500);
    assert.equal(h.stats.eventReads - before, 0, 'an unchanged session is not read again');
    assert.deepEqual(again.map((e) => e.events.length), first.map((e) => e.events.length),
        'and still comes back whole, from the cache');
});

test('case 3: a heartbeat reads only what the changed session logged since', async () => {
    const h = harness({ sessions: 10, eventsEach: 50 });
    await h.svc.getAllSessionsWithEvents(500);
    const before = h.stats.eventReads;
    const queriesBefore = h.stats.eventQueries.length;
    h.log('s003', 3);
    const out = await h.svc.getAllSessionsWithEvents(500);
    const q = h.stats.eventQueries.slice(queriesBefore);
    assert.equal(q.length, 1, 'one read, for the one session whose doc moved');
    // Exclusive since the boundary event stopped being re-read on every
    // heartbeat (tests/unit/session-writes-and-replay-settle.test.mjs).
    assert.ok(q[0].where.some((w) => w[0] === 'timestamp' && w[1] === '>'),
        'it reads on from the newest event held, not the whole log');
    assert.ok(h.stats.eventReads - before <= 4, `${h.stats.eventReads - before} reads for 3 new events`);
    const s3 = out.find((e) => e.session.sessionId === 's003');
    assert.equal(s3.events.length, 53, 'the new events are appended once, the boundary one not doubled');
    assert.deepEqual(s3.events.slice(-3).map((e) => e.id), ['s003-e50', 's003-e51', 's003-e52']);
    assert.equal(s3.eventsComplete, true);
});

test('case 4: concurrent refreshes share one read per session', async () => {
    // The hub's leaderboard render calls getAllTeams and generateHealthAlerts
    // together, and each one reads the window.
    const h = harness({ sessions: 10, eventsEach: 50 });
    const [a, b] = await Promise.all([
        h.svc.getAllSessionsWithEvents(500), h.svc.getAllSessionsWithEvents(500)]);
    assert.equal(h.stats.eventQueries.length, 10, 'each session read once between the two');
    assert.deepEqual(a.map((e) => e.events.length), b.map((e) => e.events.length));
});

test('case 5: opening the dashboard (poll, then the realtime listener) reads each log once', async () => {
    // teacher-dashboard.html runs loadData() and subscribeToAllSessions at
    // DOMContentLoaded; the listener's first snapshot reports every doc as
    // 'added'. Unbounded, it re-read every session in full.
    const h = harness({ sessions: 10, eventsEach: 50 });
    await h.svc.getAllSessionsWithEvents(500);
    const before = h.stats.eventReads;
    let snapHandler = null;
    const base = { orderBy: () => base, limit: () => base,
        onSnapshot: (next) => { snapHandler = next; return () => {}; } };
    let got = null;
    h.svc._attachSessionsSnapshot(base, (data) => { got = data; }, 500);
    const docs = h.sessionDocs();
    snapHandler({ docs, docChanges: () => docs.map((doc) => ({ type: 'added', doc })) });
    await settle();
    assert.equal(got.length, 10);
    assert.ok(got.every((e) => e.events.length === 50), 'the listener renders the full logs');
    assert.equal(h.stats.eventReads - before, 0,
        'the listener\'s first snapshot reports every doc as added, and reads none the poll just read');
});

test('case 6: a failed read is retried on the next pass, not kept as an empty list', async () => {
    const h = harness({ sessions: 3, eventsEach: 5 });
    h.failOnce.add('s001');
    const first = await h.svc.getAllSessionsWithEvents(500);
    const s1 = first.find((e) => e.session.sessionId === 's001');
    assert.equal(s1.events.length, 0);
    assert.equal(s1.eventsComplete, false, 'a failed read is reported as short');
    const again = await h.svc.getAllSessionsWithEvents(500);
    const s1b = again.find((e) => e.session.sessionId === 's001');
    assert.equal(s1b.events.length, 5, 'the next pass reads it again although its doc did not move');
    assert.equal(s1b.eventsComplete, true);
});

test('case 7: the events cache is bounded by sessions', async () => {
    // A hub left open while windows move on (a leaderboard per class) must
    // not keep every session it ever showed.
    const h = harness({ sessions: 1200, eventsEach: 1 });
    for (let w = 0; w < 12; w++) {
        const slice = h.sessionDocs().slice(w * 100, w * 100 + 100)
            .map((d) => ({ id: d.id, ...d.data() }));
        await h.svc._windowEvents(slice);
    }
    assert.ok(h.svc._eventsCache.size <= 600, `the cache holds ${h.svc._eventsCache.size} sessions`);
});

test('case 8: the LA dashboard reports an entry the bound left short as a cut window', () => {
    const TD = read('ar-app/analytics/teacher-dashboard.html');
    const at = TD.indexOf('function noteRemoteWindow(remote) {');
    assert.notEqual(at, -1);
    const end = TD.indexOf('\n        }\n', at);
    // eslint-disable-next-line no-new-func
    const note = new Function(
        `const LA_SESSION_WINDOW = 500; const LA_EVENTS_WINDOW = 500; let _remoteWindowFull = false;
         ${TD.slice(at, end + 10)}
         return (r) => { noteRemoteWindow(r); return _remoteWindowFull; };`)();
    const entry = (complete) => ({ session: { sessionId: 'x' }, events: [], eventsComplete: complete });
    assert.equal(note([entry(true), entry(true)]), false, 'a whole window is not flagged');
    assert.equal(note([entry(true), entry(false)]), true, 'one short entry flags the window');
    assert.match(TD, /'td\.research\.truncated': 'Only the newest 500 sessions \(and the newest 500 events of each\) are loaded here, and the events of older sessions load a few lessons at a time on each visit, so the three tables leave out data\./,
        'and the notice says what the bound leaves out');
});

test('case 9: the lesson a full window cuts part way is marked, and only that one', async () => {
    // The dashboard reads the newest 500 sessions. The oldest lesson among them had
    // lost its earlier sessions, with their reports, so the whole class was graded
    // as if it had left those stations out (12/20 instead of 14/20).
    const HOUR = 3600 * 1000;
    const session = (id, classId, scenarioId, at) => ({ id, data: () =>
        ({ sessionId: id, teacherUid: 'T1', classId, scenarioId, startTime: iso(T0 - at), savedAt: 1 }) });
    const docs = [session('new', 'C01', 'w3', 0), session('other', 'C02', 'w2', 24 * HOUR),
        session('again', 'C01', 'w2', 100 * HOUR), session('late', 'C01', 'w2', 120 * HOUR), session('oldest', 'C01', 'w2', 121 * HOUR)];
    const cut = async (limit, rows = docs) => {
        const h = harness({ sessions: 0 });
        const q = { orderBy: () => q, limit: () => q, get: async () => ({ docs: rows, size: rows.length }) };
        const events = h.svc._scopedCollection;
        h.svc._scopedCollection = async (name) => (name === 'sessions' ? q : events(name));
        return Array.from(await h.svc.getAllSessionsWithEvents(limit)).filter((e) => e.cut).map((e) => e.session.sessionId);
    };
    assert.deepEqual(await cut(5), ['late', 'oldest'], 'the class and story of the oldest session, on its day');
    assert.deepEqual(await cut(6), [], 'a window that is not full cuts nothing');
    assert.deepEqual(await cut(2, docs.slice(3)), [], 'a single lesson that fills the window stays');
});

/**
 * A page over `all`, a teacher's sessions newest first as [id, classId, hours
 * before T0] or [id, classId, hours, scenarioId]: each read of the newest
 * `limit` gives the ids marked as cut.
 */
function lessons(all, { broken = false } = {}) {
    const h = harness({ sessions: 0 });
    const reads = [];
    const tries = [];
    const docs = () => all.map(([id, classId, hours, scenarioId = 'w2']) => ({ id, data: () =>
        ({ sessionId: id, teacherUid: 'T1', classId, scenarioId, startTime: iso(T0 - hours * 3600 * 1000), savedAt: 1 }) }));
    const q = (st) => ({
        where: (field, op, value) => { assert.deepEqual([field, op], ['startTime', '>']); return q({ ...st, since: value }); },
        orderBy: (field, dir) => { assert.deepEqual([field, dir], ['startTime', 'desc']); return q(st); },
        startAfter: (doc) => q({ ...st, after: doc.id }),
        limit: (n) => q({ ...st, limit: n }),
        get: async () => {
            if (st.after) tries.push(st.limit);
            if (st.after && broken) throw new Error('unavailable');
            let rows = docs();
            if (st.after) rows = rows.slice(rows.findIndex((d) => d.id === st.after) + 1);
            if (st.since) rows = rows.filter((d) => d.data().startTime > st.since);
            rows = rows.slice(0, st.limit);
            if (st.after) reads.push(rows.length);
            return { docs: rows, size: rows.length };
        },
        onSnapshot: (next) => { q(st).get().then(next); return () => {}; },
    });
    const events = h.svc._scopedCollection;
    h.svc._scopedCollection = async (name) => (name === 'sessions' ? q({}) : events(name));
    const marked = (entries) => Array.from(entries).filter((e) => e.cut).map((e) => e.session.sessionId);
    return { all, reads, tries,
        cut: async (limit, opts) => marked(await h.svc.getAllSessionsWithEvents(limit, opts)),
        live: (limit) => new Promise((done) => { const stop = h.svc.subscribeToAllSessions((e) => { stop(); done(marked(e)); }, limit); }) };
}

// Two classes at work at the end of the window: only the class of the oldest
// session was marked, so the other was graded without its first reports; and a
// lesson that began at the end was left out whole. Fails against the
// unmodified tree: ['a2', 'a1'] in the first check.
test('case 10: every lesson that goes on past a full window is marked, and none that is whole', async () => {
    const both = [['new', 'C03', 0], ['b2', 'C02', 100], ['a2', 'C01', 100.1], ['a1', 'C01', 100.2], ['b1', 'C02', 100.3], ['a0', 'C01', 100.4]];
    assert.deepEqual(await lessons(both).cut(4), ['b2', 'a2', 'a1'], 'two classes at the same time');
    assert.deepEqual(await lessons(both).live(4), ['b2', 'a2', 'a1'], 'and in the live view');
    const begins = [['new', 'C03', 0], ['b2', 'C02', 100], ['b1', 'C02', 100.1], ['a1', 'C01', 101], ['a0', 'C01', 101.1]];
    assert.deepEqual(await lessons(begins).cut(3), [], 'a lesson that begins at the end is whole');
    assert.deepEqual(await lessons(begins).cut(4), ['a1'], 'nor is a whole lesson after it marked');
    assert.deepEqual(await lessons(begins).cut(5), [], 'a window that ends with the first session of all cuts nothing');
    const story = [['new', 'C03', 0], ['b', 'C01', 100, 'w3'], ['a1', 'C01', 100.1], ['a0', 'C01', 100.2]];
    assert.deepEqual(await lessons(story).cut(3), ['a1'], 'another story of the same class is another lesson');
});

// Fails against the unmodified tree: 'next' is marked in both.
test('case 11: a lesson that begins half a day after the one the window cuts is whole', async () => {
    const day = [['new', 'C03', 0], ['next', 'C01', 88], ['late', 'C01', 88.1], ['a1', 'C01', 100], ['a0', 'C01', 100]];
    assert.deepEqual(await lessons(day).cut(4), ['late', 'a1']);
    assert.deepEqual(await lessons(day, { broken: true }).cut(4), ['late', 'a1'],
        'and where the earlier sessions cannot be read, the lesson of the oldest one is marked as before');
});

test('case 12: the sessions before the window are read once a page, and at most 200', async () => {
    const many = Array.from({ length: 400 }, (_, i) => ['s' + i, i % 2 ? 'C01' : 'C02', 90 + i / 100]);
    const page = lessons([['new', 'C03', 0], ...many]);
    await page.cut(10);
    assert.deepEqual(page.reads, [200]);
    page.all.unshift(['newer', 'C03', -1], ['newest', 'C03', -2]);
    page.all.sort((a, b) => a[2] - b[2]);
    assert.equal((await page.cut(10)).length, 7, 'the window has moved on, and both lessons are still marked');
    assert.deepEqual(page.reads, [200], 'with no other read');
});

// Fails against the unmodified tree: the leaderboard's call read the 200 too.
test('case 13: the leaderboard, which never asks what is cut, does not pay for the read', async () => {
    const page = lessons([['new', 'C03', 0], ['a1', 'C01', 100], ['a0', 'C01', 100.1]]);
    assert.deepEqual(await page.cut(2, { markCut: false }), []);
    assert.deepEqual(page.tries, []);
    assert.deepEqual(await page.cut(2), ['a1'], 'the dashboard still reads it');
    assert.match(read('ar-app/js/leaderboard-system.js'),
        /getAllSessionsWithEvents\(\s*500, \{[^}]*\bmarkCut: false \}/);
});

// Fails against the unmodified tree: a try at every call, five in all.
test('case 14: a read that failed is not tried again at every snapshot, only after ten minutes', async () => {
    const page = lessons([['new', 'C03', 0], ['a1', 'C01', 100], ['a0', 'C01', 100.1]], { broken: true });
    const realNow = Date.now;
    try {
        let now = realNow();
        Date.now = () => now;
        assert.deepEqual(await Promise.all([page.cut(2), page.live(2)]), [['a1'], ['a1']]);
        for (let i = 0; i < 3; i++) { now += 60000; assert.deepEqual(await page.live(2), ['a1'], 'the oldest lesson stays marked'); }
        assert.equal(page.tries.length, 1);
        now += 10 * 60000;
        await page.cut(2);
        assert.equal(page.tries.length, 2);
    } finally { Date.now = realNow; }
});
