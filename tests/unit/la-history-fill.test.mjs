/**
 * Every session of the leaderboard's window gets its events, not just the newest 30.
 *
 * The hub's leaderboard reads the selected class's window
 * (getAllSessionsWithEvents(500, { className })) and pools every device session
 * of a team run (_aggregateTeamsFromSessions); a run counts as Done only once
 * scenario_completion is in its pooled log. One session per student per lesson
 * makes a class of 30 about 30 sessions a lesson, so by week 3 the window holds
 * ~90 sessions, and a bound that gave events to the newest 30 only would score
 * weeks 1-2 as Done 0 and publish those standings to students
 * (publishClassSnapshots).
 *
 * The read bound at the top of firebase-service.js (see
 * la-dashboard-read-bound.test.mjs) therefore gives every session of the window
 * its events, newest first, a page at a time, never more than 3,000 event reads
 * in a pass nor 3,000 reads of history (sessions quiet for 10 minutes that the
 * device does not hold) in a page's life. A quiet session read whole is kept on
 * the device (IndexedDB, at its doc version), so each finished session is read
 * once per device and a later visit picks up where the last one stopped. What a
 * visit does not reach comes back eventsComplete: false; the leaderboard counts
 * such a run as still loading (loadingRuns) instead of scoring it or calling it
 * not done, the hub says how many, and the dashboard does not publish a class
 * with runs still loading. A live lesson costs the pass only and is never
 * starved by history; the device store goes at sign-out with the Firestore
 * cache.
 *
 * Mutation: drop `pool.loading` in _aggregateTeamsFromSessions and cases 1,
 * 7 and 8 fail (a run read in part is scored, or called not done); charge
 * live reads to the history budget and case 4 fails; drop the deferral in
 * publishClassSnapshots and case 7 fails; turn the device store off and
 * cases 2-5, 7 and 8 fail (every visit starts the history again).
 *
 * Case 11: an index still building must not charge its refusals to the page's
 * history budget, or a tab left open across the build never reads the history.
 *
 * Case 12: a visit that loses the connection between the sessions and their
 * events must not take the empty cache for the lessons. Without
 * `source: 'server'` in _readSessionEvents the case fails: every session comes
 * back whole with no events, is kept so on the device, and the exports and the
 * standings hold nothing of it until the teacher signs out. Case 13: without
 * the `rec.events.length` check in _loadFromStore a device that already kept
 * such an empty copy goes on serving it, and the case fails.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const T0 = Date.now() - 30 * DAY;           // week 1's lesson, a month ago
const iso = (ms) => new Date(ms).toISOString();
const stamp = (ms) => ({ toMillis: () => ms, seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const quiet = { log() {}, info() {}, warn() {}, error() {} };

/**
 * IndexedDB, in memory, as far as firebase-service.js uses it: open (with an
 * upgrade on first open), one transaction over named stores, get/put/delete
 * requests whose callbacks may queue more, and deleteDatabase. Values are
 * structured-cloned like the real thing.
 */
function fakeIndexedDB() {
    const dbs = new Map();
    const deleted = [];
    const later = (fn) => setTimeout(fn, 0);
    const transaction = (stores, mode) => {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        let pending = 0;
        let finished = false;
        const settle = () => {
            if (pending || finished) return;
            finished = true;
            later(() => tx.oncomplete && tx.oncomplete());
        };
        const request = (fn) => {
            const req = { onsuccess: null, onerror: null, result: undefined };
            pending++;
            later(() => {
                req.result = fn();
                if (req.onsuccess) req.onsuccess();
                pending--;
                later(settle);
            });
            return req;
        };
        tx.objectStore = (name) => {
            const m = stores.get(name);
            return {
                get: (k) => request(() => (m.has(k) ? structuredClone(m.get(k)) : undefined)),
                put: (v, k) => {
                    if (mode !== 'readwrite') throw new Error('ReadOnlyError');
                    return request(() => { m.set(k, structuredClone(v)); return k; });
                },
                delete: (k) => request(() => { m.delete(k); }),
            };
        };
        later(settle);
        return tx;
    };
    return {
        deleted,
        sessionKeys: (name = 'marsvet-la-events') =>
            [...((dbs.get(name) || new Map()).get('sessions') || new Map()).keys()],
        open(name) {
            const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
            later(() => {
                let stores = dbs.get(name);
                const fresh = !stores;
                if (fresh) { stores = new Map(); dbs.set(name, stores); }
                req.result = {
                    createObjectStore: (s) => { stores.set(s, new Map()); },
                    transaction: (names, mode) => transaction(stores, mode),
                    close() {},
                };
                if (fresh && req.onupgradeneeded) req.onupgradeneeded();
                if (req.onsuccess) req.onsuccess();
            });
            return req;
        },
        deleteDatabase(name) {
            deleted.push(name);
            dbs.delete(name);
            const req = { onsuccess: null, onerror: null, onblocked: null };
            later(() => req.onsuccess && req.onsuccess());
            return req;
        },
    };
}

/**
 * One class, three weekly lessons, ten teams of three devices: 90 session
 * docs (each lesson an hour long, a month ago), 40 events each. Device 0 of
 * every team run submits the writing and completes the scenario.
 */
function threeLessons() {
    const sessions = new Map();
    const events = new Map();
    const ROLES = ['navigator', 'narrator', 'recorder'];
    for (let w = 0; w < 3; w++) {
        for (let t = 1; t <= 10; t++) {
            for (let d = 0; d < 3; d++) {
                const id = `w${w + 1}-t${t}-d${d}`;
                const start = T0 + w * 7 * DAY + (t * 3 + d) * 1000;
                const end = start + 45 * MIN;
                sessions.set(id, {
                    sessionId: id, teamName: `Team ${t}`, className: 'Year 2A',
                    scenarioId: `hvac-week${w + 1}`, teacherUid: 'T1',
                    startTime: iso(start), lastActivityAt: iso(end), endTime: iso(end), savedAt: stamp(end),
                });
                events.set(id, Array.from({ length: 40 }, (_, j) => {
                    let eventType = 'cases_collaborative_contribution';
                    let data = { role: ROLES[d], locationIndex: 0 };
                    if (d === 0 && j === 37) { eventType = 'writing_submission'; data = { wordCount: 120, locationIndex: 0 }; }
                    if (d === 0 && j === 39) { eventType = 'scenario_completion'; data = { scenarioId: `hvac-week${w + 1}` }; }
                    return { id: `${id}-e${j}`, eventId: `${id}-e${j}`, sessionId: id, eventType, data,
                        timestamp: iso(start + j * 20000) };
                }));
            }
        }
    }
    return { sessions, events };
}

/**
 * One page: firebase-service.js in a VM over an in-memory Firestore holding
 * `data`, the device's IndexedDB, and a clock. Every events document a query
 * returns is counted, a query that returns none counting one.
 */
function visit(data, idb, { now = Date.now() } = {}) {
    const stats = { eventReads: 0, readsBySession: new Map() };
    const query = (name, st = { where: [] }) => ({
        where: (f, op, v) => query(name, { ...st, where: [...st.where, [f, op, v]] }),
        orderBy: (f, dir = 'asc') => query(name, { ...st, orderBy: [f, dir] }),
        limit: (n) => query(name, { ...st, limit: n }),
        get: async (options) => {
            if (name === 'sessions') {
                const docs = [...data.sessions.values()]
                    .sort((a, b) => (a.startTime < b.startTime ? 1 : -1))
                    .map((s) => ({ id: s.sessionId, data: () => ({ ...s }) }));
                return { docs };
            }
            if (data.indexBuilding) {
                throw Object.assign(new Error('The query requires an index. That index is currently building.'),
                    { code: 'failed-precondition' });
            }
            if (data.offline) {
                // The SDK with no connection: a plain get() answers from a
                // cache that holds none of these events; source 'server' refuses.
                if (options && options.source === 'server') {
                    throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
                }
                return { docs: [], metadata: { fromCache: true } };
            }
            const sid = st.where.find((w) => w[0] === 'sessionId')[2];
            let rows = (data.events.get(sid) || []).slice();
            for (const [f, op, v] of st.where) {
                if (f === 'timestamp' && op === '>=') rows = rows.filter((e) => e.timestamp >= v);
                if (f === 'timestamp' && op === '>') rows = rows.filter((e) => e.timestamp > v);
                if (f === 'timestamp' && op === '<=') rows = rows.filter((e) => e.timestamp <= v);
            }
            if (st.orderBy && st.orderBy[1] === 'desc') rows.reverse();
            rows = rows.slice(0, st.limit ?? Infinity);
            const cost = Math.max(1, rows.length);
            stats.eventReads += cost;
            stats.readsBySession.set(sid, (stats.readsBySession.get(sid) || 0) + cost);
            return { docs: rows.map(({ id, ...rest }) => ({ id, data: () => ({ ...rest }) })) };
        },
    });
    const store = { getItem: () => null, setItem() {}, removeItem() {} };
    const clock = { now };
    const Clock = class extends Date { static now() { return clock.now; } };
    const ctx = {
        window: { IS_FIREBASE_CONFIGURED: false, addEventListener() {}, localStorage: store },
        localStorage: store, indexedDB: idb, console: quiet,
        setTimeout, clearTimeout, Promise, JSON, Date: Clock, Map, Set, Array, Object, String, TypeError, Math,
    };
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(`${read('ar-app/analytics/firebase-service.js')}\nthis.__S = FirebaseService;`, ctx);
    const svc = new ctx.__S();
    svc.db = {};
    svc._sessionsDebounceMs = 1;
    svc._scopedCollection = async (name) => query(name);
    svc.resolveTeacherScope = async () => ({ uid: 'T1', isAdmin: false });
    return { svc, stats, clock, feed: () => svc.getAllSessionsWithEvents(500, { className: 'Year 2A' }) };
}

/** leaderboard-system.js and leaderboard-ui.js in a realm with no DOM. */
function leaderboard(extra = {}) {
    const store = { getItem: () => null, setItem() {}, removeItem() {} };
    const win = { localStorage: store, ...extra };
    const ctx = {
        window: win, localStorage: store, console: quiet,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        ...extra,
    };
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/leaderboard-system.js'), ctx);
    vm.runInContext(read('ar-app/js/leaderboard-ui.js'), ctx);
    vm.runInContext('globalThis.LeaderboardSystem = window.LeaderboardSystem;', ctx);
    return { LB: win.LeaderboardSystem, UI: win.LeaderboardUI };
}

/** The hub's board for the class: getAllTeams' Firestore branch. */
const board = (LB, feed) => LB.processTeamsForLeaderboard(LB._aggregateTeamsFromSessions(feed));

test('case 1: a first visit reads at most 3,000 events and never calls an unread run not done', async () => {
    const data = threeLessons();
    const v = visit(data, fakeIndexedDB());
    const feed = await v.feed();
    assert.equal(feed.length, 90, 'every session of the class is delivered');
    assert.ok(v.stats.eventReads <= 3000, `the visit read ${v.stats.eventReads} event documents`);
    const { LB } = leaderboard();
    const teams = board(LB, feed);
    assert.equal(teams.length, 10);
    for (const team of teams) {
        assert.equal(team.sessionCount + (team.loadingRuns || 0), 3,
            `${team.teamName}: each of its three runs is Done or still loading, never silently missing`);
        assert.ok(team.sessionCount >= 2, `${team.teamName}: weeks 2 and 3 (newest first) are Done`);
    }
    assert.ok(teams.some((t) => t.loadingRuns > 0), 'week 1 is still loading on this device, and says so');
    // The page's history budget is spent: another refresh on it reads nothing
    // more, and the rest waits for a later visit.
    const before = v.stats.eventReads;
    await v.feed();
    assert.equal(v.stats.eventReads, before, 'a second refresh on the same page reads no more history');
});

test('case 2: the next visit reads only what the first did not, and every run of the term is Done', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const first = visit(data, idb);
    await first.feed();
    const second = visit(data, idb);
    const feed = await second.feed();
    assert.ok(feed.every((e) => e.eventsComplete === true && e.events.length === 40),
        'by the second visit every session of the three lessons carries its 40 events');
    assert.equal(first.stats.eventReads + second.stats.eventReads, 90 * 40,
        'between the two visits each event was read exactly once');
    for (const [sid] of second.stats.readsBySession) {
        assert.ok(!first.stats.readsBySession.has(sid), `${sid} was read on both visits`);
    }
    const { LB } = leaderboard();
    for (const team of board(LB, feed)) {
        assert.equal(team.sessionCount, 3, `${team.teamName}: Done for all three lessons`);
        assert.equal(team.loadingRuns, undefined, `${team.teamName}: nothing left loading`);
    }
});

test('case 3: once the device holds the term, a visit reads no events at all', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    await visit(data, idb).feed();
    await visit(data, idb).feed();
    const third = visit(data, idb);
    const feed = await third.feed();
    assert.equal(third.stats.eventReads, 0, 'a finished session is read once per device');
    assert.ok(feed.every((e) => e.eventsComplete && e.events.length === 40));
    assert.equal(idb.sessionKeys().length, 90, 'each kept under the teacher and session');
    assert.ok(idb.sessionKeys().every((k) => k.startsWith('T1|')));
});

test('case 4: a lesson in progress is read even when the history budget is spent, and kept only once quiet', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const now = Date.now();
    const v = visit(data, idb, { now });
    await v.feed();                                   // spends the page's history
    // A student starts the current week's lesson while the page is open.
    const id = 'w5-t1-d0';
    data.sessions.set(id, { sessionId: id, teamName: 'Team 1', className: 'Year 2A', scenarioId: 'hvac-week5',
        teacherUid: 'T1', startTime: iso(now - 20 * MIN), lastActivityAt: iso(now - MIN), endTime: null,
        savedAt: stamp(now - MIN) });
    data.events.set(id, Array.from({ length: 30 }, (_, j) => ({ id: `${id}-e${j}`, eventId: `${id}-e${j}`,
        sessionId: id, eventType: 'cases_collaborative_contribution', data: { role: 'navigator' },
        timestamp: iso(now - 20 * MIN + j * 30000) })));
    const live = (await v.feed()).find((e) => e.session.sessionId === id);
    assert.equal(live.events.length, 30, 'the live session is read although the page has no history left');
    assert.equal(live.eventsComplete, true);
    assert.ok(!idb.sessionKeys().includes('T1|' + id), 'a live session is not kept: it may still be written');

    // Twenty minutes later it has gone quiet: the next visit reads it whole
    // and keeps it, and the one after takes it from the device.
    const later = visit(data, idb, { now: now + 20 * MIN });
    await later.feed();
    assert.equal(later.stats.readsBySession.get(id), 30);
    assert.ok(idb.sessionKeys().includes('T1|' + id));
    const after = visit(data, idb, { now: now + 40 * MIN });
    await after.feed();
    assert.equal(after.stats.readsBySession.get(id), undefined, 'read from the device');
});

test('case 5: a session that moved since it was kept is read again, not served stale', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    await visit(data, idb).feed();
    await visit(data, idb).feed();                     // the whole term is kept
    // A tablet replays its offline queue into week 3's session: the doc is
    // written again (syncLocalStorageToFirebase) and an event lands.
    const id = 'w3-t4-d1';
    const s = data.sessions.get(id);
    const at = Date.parse(s.endTime) + 7 * DAY;
    data.sessions.set(id, { ...s, savedAt: stamp(at) });
    data.events.get(id).push({ id: `${id}-late`, eventId: `${id}-late`, sessionId: id,
        eventType: 'cases_info_sharing', data: { role: 'narrator' }, timestamp: iso(Date.parse(s.startTime) + 5 * MIN) });
    data.events.get(id).sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
    const v = visit(data, idb);
    const entry = (await v.feed()).find((e) => e.session.sessionId === id);
    assert.equal(entry.events.length, 41, 'the replayed event, older than the newest held, is there');
    assert.equal(v.stats.eventReads, 41, 'and only that session was read');
});

test('case 6: a session longer than a page is read whole, and one past 500 events keeps its newest 500', async () => {
    const data = { sessions: new Map(), events: new Map() };
    const add = (id, n, minute) => {
        const start = T0 + minute * MIN;
        data.sessions.set(id, { sessionId: id, teamName: 'Team L', className: 'Year 2A', scenarioId: 'hvac-week1',
            startTime: iso(start), lastActivityAt: iso(start + 50 * MIN), endTime: iso(start + 50 * MIN),
            savedAt: stamp(start + 50 * MIN) });
        data.events.set(id, Array.from({ length: n }, (_, j) => ({ id: `${id}-e${j}`, eventId: `${id}-e${j}`,
            sessionId: id, eventType: 'x', timestamp: iso(start + j * 1000) })));
    };
    add('long', 250, 2);
    add('huge', 650, 1);
    const v = visit(data, fakeIndexedDB());
    const feed = await v.feed();
    const long = feed.find((e) => e.session.sessionId === 'long');
    assert.equal(long.events.length, 250);
    assert.deepEqual(long.events.map((e) => e.id), data.events.get('long').map((e) => e.id), 'in order, none twice');
    assert.equal(long.eventsComplete, true);
    const huge = feed.find((e) => e.session.sessionId === 'huge');
    assert.equal(huge.events.length, 500);
    assert.equal(huge.events[0].id, 'huge-e150', 'its newest 500, as getEventsForSession always kept');
    assert.equal(huge.eventsComplete, true, 'the cap is the view, not a load still to finish');
});

test('case 7: the dashboard does not publish a class whose runs are still loading', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const partial = await visit(data, idb).feed();
    const whole = await visit(data, idb).feed();

    // The dashboard's merge keeps the flag for the publisher.
    const TD = read('ar-app/analytics/teacher-dashboard.html');
    const lift = (sig) => {
        const at = TD.indexOf(sig);
        assert.notEqual(at, -1, sig);
        return TD.slice(at, TD.indexOf('\n        }\n', at) + 10);
    };
    // eslint-disable-next-line no-new-func
    const merge = new Function('localStorage',
        `${lift('function mergeEventArrays(a, b) {')}\n${lift('function mergeLocalAndRemote(localAllData, remote) {')}
         return mergeLocalAndRemote;`)({ getItem: () => null, removeItem() {} });
    const merged = merge([], partial);
    assert.equal(merged.filter((e) => e.eventsComplete === false).length,
        partial.filter((e) => e.eventsComplete === false).length);

    const writes = [];
    const reads = [];
    const db = {
        collection: (col) => ({
            doc: (id) => ({
                get: async () => { reads.push(col); return { exists: false, data: () => ({}) }; },
                set: async (doc) => { writes.push({ col, id, doc }); },
            }),
            where: () => ({ get: async () => { reads.push(col); return { docs: [], forEach() {} }; } }),
            get: async () => ({ docs: [], forEach() {} }),
        }),
    };
    const firebase = { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid: 'T1', isAnonymous: false } }) };
    const { LB } = leaderboard({ firebase });
    assert.equal(await LB.publishClassSnapshots(merged), false, 'nothing published while week 1 loads');
    assert.deepEqual(writes, [], 'the students keep the last standings');
    const readsAfterDeferral = reads.length;
    assert.equal(await LB.publishClassSnapshots(merged), false);
    assert.equal(reads.length, readsAfterDeferral,
        'a deferral waits out the throttle, so its reads run no more often than a publish');

    const { LB: next } = leaderboard({ firebase });
    assert.equal(await next.publishClassSnapshots(merge([], whole)), true);
    const doc = writes.find((w) => w.col === 'classLeaderboards').doc;
    assert.equal(doc.teams.length, 10);
    assert.ok(doc.teams.every((t) => t.sessionCount === 3), 'published once every run is in');
});

test('case 8: the hub says how many runs are still loading, in English and Greek', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const { LB, UI } = leaderboard();
    const teams = board(LB, await visit(data, idb).feed());
    const loading = teams.reduce((n, t) => n + (t.loadingRuns || 0), 0);
    assert.ok(loading > 0);
    const html = UI._buildTeacherView(teams, [], false);
    assert.ok(html.includes(`Earlier team sessions still to load: ${loading}`), 'the notice, with the count');
    assert.ok(!UI._buildTeacherView(board(LB, await visit(data, idb).feed()), [], false).includes('Earlier team sessions still to load:'),
        'and none once everything is in');
    for (const table of ['ar-app/js/hub-i18n.js', 'ar-app/js/login-i18n.js']) {
        assert.match(read(table), /'leaderboard\.loading\.runs':\s*\{ en: 'Earlier team sessions still to load: \{n\}[^']*',\s*el: '[^']*\{n\}[^']*' \}/,
            `${table} carries the notice in both languages`);
    }
});

test('case 9: signing out deletes the device store with the Firestore cache', async () => {
    const name = read('ar-app/analytics/firebase-service.js').match(/const EVENT_STORE_DB = '([^']+)';/);
    assert.ok(name, 'firebase-service.js names its store');
    const idb = fakeIndexedDB();
    const calls = [];
    const db = { terminate: async () => { calls.push('terminate'); }, clearPersistence: async () => { calls.push('clear'); } };
    const ctx = { window: {}, firebase: { apps: [{}], firestore: () => db }, indexedDB: idb,
        console: quiet, setTimeout, clearTimeout, Promise, Date, String };
    ctx.window.firebase = ctx.firebase;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/firebase-config.js'), ctx);
    assert.equal(await ctx.window.MARSVET_clearFirestoreCache(), true);
    assert.deepEqual(idb.deleted, [name[1]], 'the store firebase-service.js writes, by that name');
    assert.deepEqual(calls, ['terminate', 'clear'], 'and the Firestore cache as before');
});

test('case 10: the hub and the dashboard in its frame pick up what the other kept', async () => {
    // Two pages on one device, each with its own history budget: the hub's
    // leaderboard and the LA dashboard in the hub's frame.
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const now = Date.now();
    const hub = visit(data, idb, { now });
    await hub.feed();                                  // spends the hub page's history
    const frame = visit(data, idb, { now });
    const framed = await frame.feed();                 // takes the hub's, reads the rest
    assert.ok(framed.every((e) => e.eventsComplete));
    assert.equal(hub.stats.eventReads + frame.stats.eventReads, 90 * 40, 'no session read by both');
    const before = hub.stats.eventReads;
    hub.clock.now = now + 61 * 1000;                   // a minute on, the leaderboard opens again
    const again = await hub.feed();
    assert.ok(again.every((e) => e.eventsComplete), 'the hub now has the sessions the frame kept');
    assert.equal(hub.stats.eventReads, before, 'and took them from the device, not the server');
});

test('case 11: an index still building spends none of the page\'s history, so the same page reads it once the index is ready', async () => {
    const data = threeLessons();
    data.indexBuilding = true;
    const v = visit(data, fakeIndexedDB());
    const during = await v.feed();
    assert.equal(during.length, 90, 'the sessions are delivered while the events index builds');
    assert.ok(during.every((s) => s.eventsComplete === false), 'nothing read yet, and each says so');
    assert.equal(v.stats.eventReads, 0, 'refused queries return no documents');
    data.indexBuilding = false;                 // the index finishes building; the tab stays open
    const after = await v.feed();
    assert.ok(v.stats.eventReads > 0, 'the open page reads the history once the index is ready');
    assert.ok(v.stats.eventReads <= 3000, `still within the page's history budget (${v.stats.eventReads})`);
    assert.ok(after.some((s) => s.eventsComplete !== false), 'sessions come back with their events');
});

test('case 12: a lesson read with no connection is not kept as an empty one', async () => {
    const data = threeLessons();
    data.offline = true;                        // the sessions arrived; the connection goes
    const idb = fakeIndexedDB();
    const v = visit(data, idb);
    const during = await v.feed();
    assert.equal(during.length, 90, 'the sessions are delivered');
    assert.ok(during.every((s) => s.eventsComplete === false), 'no session passes for read in full');
    assert.equal(idb.sessionKeys().length, 0, 'nothing is kept on the device');
    data.offline = false;                       // the connection is back; the tab stays open
    const after = await v.feed();
    assert.ok(after.some((s) => s.events.length === 40 && s.eventsComplete), 'the same page reads the lessons');
    const next = await visit(data, idb).feed();
    assert.ok(next.every((s) => s.events.length === 40), 'and the next visit holds every one');
});

test('case 13: an empty copy kept by an earlier version is read again', async () => {
    const data = threeLessons();
    const idb = fakeIndexedDB();
    const events = data.events;
    data.events = new Map();                    // what the empty cache answered
    await visit(data, idb).feed();
    assert.equal(idb.sessionKeys().length, 90, 'the device holds ninety empty lessons');
    data.events = events;
    await visit(data, idb).feed();
    const next = await visit(data, idb).feed();
    assert.ok(next.every((s) => s.events.length === 40), 'every lesson comes back with its events');
});
