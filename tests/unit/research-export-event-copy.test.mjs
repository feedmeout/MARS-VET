/**
 * The research exports keep the events they have read on the device.
 *
 * A term of three classes is about 59,000 events, and production allows 50,000
 * document reads a day for every teacher and student together. The exports read
 * the whole `events` collection on every click more than a minute after the last,
 * so two clicks could stop the platform for the day, and a read that hit the
 * day's limit began again at its first event the next day: one term could never
 * be exported. analytics/events-copy.js keeps each page in the LA dashboard's
 * event store and reads only what was saved since.
 *
 * The figures may not move. Every case compares the tables with those of a
 * device that keeps nothing:
 *   1. a later export, on the same page or on another, reads the events saved
 *      since and no others;
 *   2. a read stopped half way goes on from where it stopped, and an event
 *      saved meanwhile is not lost;
 *   3. a learner's erasure (tagged, tag taken back, deleted) drops the copy, and
 *      nothing of an erased learner stays on the device;
 *   4. another account never gets the copy;
 *   5. two tabs exporting in turn do not mix their pages;
 *   6. with the line cut, half way or before, no file is given out and the copy
 *      is neither closed early nor dropped. A plain get() answers from the
 *      Firestore cache then, with nothing, and the empty page was taken for the
 *      end: the file lacked the rest, and so did every later one;
 *   7. an event of this browser still on its way to the server is not kept;
 *   8. an event's own erasure tag counts, also before its session has one and
 *      when the account does not have its session;
 *   9. events deleted without a tag (a second phone's, sent after the purge)
 *      leave the copy, and one without a savedAt reaches it;
 *  10. a purge between two exports, its session written again by a second
 *      phone, leaves none of the old rows;
 *  11. a teammate's event redacted without a tag is read again, and the
 *      sender's uid is never kept;
 *  12. a tagged learner's events are not kept, and no copy outlives seven days
 *      once the page opens or an export with dates runs;
 *  13. a read that began before a sign-out keeps nothing after it;
 *  14. the server counts the events before a copy is used, and another number
 *      than the copy's gives a whole read: an event put back from a backup with
 *      its old savedAt is in the tables, and so is the day of a class deleted
 *      by hand gone from them;
 *  15. a page that opens leaves nobody else's copy on the device;
 *  16. a store that never answers, or takes nothing, gives a whole read;
 *  17. the hub's Admin export reads through the same copy, as an admin and as a
 *      teacher, and the two pages share it;
 *  18. both pages say why an export stopped and that the next one goes on;
 *  19. an event that a phone sends again, which moves its savedAt, stays one row
 *      and does not cost a whole read.
 *
 * Without the copy, cases 1 and 2 fail on the number of reads, and case 3
 * because there is no copy to look into. Without the check for a write on its
 * way, case 7 fails: the kept copy had no time to go on from, and every later
 * export stopped with an error. Case 8 fails when only the sessions' tags are
 * looked at: the learner's events stayed in the tables until the sessions were
 * tagged too, and a report whose tag was taken back stayed out for good. Case 19
 * fails when the copy keeps the older savedAt: the server counts one event fewer
 * before the time the copy goes on from, and everything was read again.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const FILES = ['ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/erasure-filter.js',
    'ar-app/analytics/firebase-service.js', 'ar-app/analytics/events-copy.js', 'ar-app/analytics/report-credit.js',
    'ar-app/analytics/research-analytics-export.js'].map((f) => [f, read(f)]);

const T0 = Date.parse('2026-03-02T09:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

/** IndexedDB as firebase-service.js _storeRun uses it. */
function fakeIndexedDB() {
    const dbs = new Map();
    const later = (fn) => setTimeout(fn, 0);
    return {
        signOut: () => dbs.clear(),
        meta: () => (dbs.get('marsvet-la-events') || new Map()).get('meta') || new Map(),
        open(name) {
            const req = {};
            later(() => {
                const fresh = !dbs.has(name);
                if (fresh) dbs.set(name, new Map());
                const stores = dbs.get(name);
                req.result = {
                    createObjectStore: (s) => { stores.set(s, new Map()); },
                    close() {},
                    transaction() {
                        const tx = {};
                        let pending = 0;
                        const settle = () => later(() => { if (!pending && tx.oncomplete) { const f = tx.oncomplete; tx.oncomplete = null; f(); } });
                        const request = (fn) => {
                            const r = {};
                            pending++;
                            later(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); pending--; settle(); });
                            return r;
                        };
                        tx.objectStore = (s) => {
                            const m = stores.get(s);
                            return {
                                get: (k) => request(() => structuredClone(m.get(k))),
                                put: (v, k) => { const copy = structuredClone(v); return request(() => { m.set(k, copy); }); },
                                delete: (k) => request(() => { m.delete(k); }),
                                getAllKeys: () => request(() => [...m.keys()]),
                            };
                        };
                        settle();
                        return tx;
                    },
                };
                if (fresh) req.onupgradeneeded();
                req.onsuccess();
            });
            return req;
        },
    };
}

/** Two classes' sessions with `perSession` events each, for teachers T1 and T2. */
function term(perSession = 3) {
    const data = { sessions: new Map(), events: new Map() };
    for (let i = 0; i < 6; i++) session(data, `s${i}`, `S00${i}`, i < 5 ? 'T1' : 'T2', perSession);
    return data;
}
function session(data, id, student, teacherUid, events, at = T0) {
    data.sessions.set(id, { participantId: student, teacherUid, teamId: 'team_' + teacherUid, teamName: 'Team Alpha',
        role: 'navigator', scenarioId: 'hvac-refrigeration-01', classId: 'C01', weekNumber: 1, condition: 'AR_ASYMMETRIC',
        startTime: iso(at), endTime: iso(at + 1800000), savedAt: at + 1800000 });
    for (let j = 0; j < events; j++) event(data, `${id}_e${String(j).padStart(4, '0')}`, id, at + j * 1000, j % 3 ? 'cases_info_sharing' : 'location_visit');
}
function event(data, id, sessionId, at, eventType, extra = {}) {
    const s = data.sessions.get(sessionId);
    data.events.set(id, { eventId: id, sessionId, participantId: s.participantId, teacherUid: s.teacherUid, eventType,
        timestamp: iso(at), savedAt: at, data: { locationIndex: 0, scenarioId: s.scenarioId, ...extra } });
}

/** Firestore over `data`, counting the event documents it returns. */
function firestore(data, bill) {
    const query = (name, st) => ({
        where: (f, op, v) => query(name, { ...st, where: [...st.where, [f, op, v]] }),
        orderBy: (f, d = 'asc') => query(name, { ...st, order: [f, d] }),
        limit: (n) => query(name, { ...st, limit: n }),
        startAfter: (after) => query(name, { ...st, after: typeof after === 'string' ? after : after.id }),
        async get({ source } = {}) {
            if (bill.offline || bill.cutAfter === 0) {
                if (source === 'server') throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
                return { docs: [], size: 0, empty: true, metadata: { fromCache: true }, forEach() {} };
            }
            // A write on its way has a savedAt of null; the SDK sorts it after every saved one.
            const value = (row, f) => (f === '__name__' ? row[0] : f === 'savedAt' && row[1][f] === null ? Infinity : f.split('.').reduce((v, k) => (v || {})[k], row[1]));
            // The SDK writes the time into its request as an ISO string.
            for (const [f, , v] of st.where) if (f === 'savedAt') new Date(v).toISOString();
            const [field, dir] = st.order || ['__name__', 'asc'];
            const sign = dir === 'desc' ? -1 : 1;
            let rows = [...(data[name] || new Map()).entries()].filter((row) => value(row, field) !== undefined &&
                st.where.every(([f, op, v]) => (op === '==' ? value(row, f) === v : op === 'in' ? v.includes(value(row, f))
                    : op === '>=' && value(row, f) >= (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]' ? v.getTime() : v))));
            const key = (row) => [value(row, field), row[0]];
            rows.sort((a, b) => { const x = key(a), y = key(b); return sign * (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : 1); });
            if (st.after) rows = rows.slice(rows.findIndex((r) => r[0] === st.after) + 1);
            rows = rows.slice(0, st.limit ?? Infinity);
            if (name === 'events') {
                if (bill.left !== undefined && bill.events + rows.length > bill.left) {
                    throw Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' });
                }
                bill.events += rows.length;
                if (bill.cutAfter && rows.length > 1) bill.cutAfter--;
            }
            const docs = rows.map(([id, d]) => { const own = structuredClone(d); return { id, data: () => ({ ...own }), get: (f) => own[f] }; });
            return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: rows.some(([, d]) => d.savedAt === null) }, forEach: (f) => docs.forEach(f) };
        },
        doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }),
    });
    return { collection: (n) => query(n, { where: [] }) };
}

/** A page of `uid` on the device `idb`; `idb` null keeps nothing. */
function page(data, idb, { uid = 'T1', isAdmin = false, later = 0 } = {}) {
    const bill = { events: 0 };
    let skew = later;
    class Clock extends Date { static now() { return Date.now() + skew; } }
    const none = { getItem: () => null, setItem() {}, removeItem() {} };
    const db = firestore(data, bill);
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, Date: Clock, setTimeout, clearTimeout,
        localStorage: none, sessionStorage: none, indexedDB: idb || undefined, IS_FIREBASE_CONFIGURED: false,
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        addEventListener() {}, navigator: { onLine: true },
        firebase: {
            apps: [{}],
            firestore: Object.assign(() => db, { FieldPath: { documentId: () => '__name__' } }),
            auth: () => ({ currentUser: { uid, isAnonymous: false } }),
        },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const [filename, src] of FILES) vm.runInContext(src, ctx, { filename });
    ctx.FirebaseService.db = db;
    ctx.FirebaseService.resolveTeacherScope = async () => ({ uid, isAdmin });
    const ex = ctx.ResearchAnalyticsExport;
    return {
        bill, ex, ctx,
        /** The tables that read events, with the event documents they cost. */
        async tables() {
            skew += 2 * 60 * 1000;      // past the minute a read is shared for
            const before = bill.events;
            const files = await ex.checkedExport(async () => [await ex.exportStations({ format: 'csv' }),
                await ex.exportSessionsCSV(), await ex.exportManipulationCheck({ format: 'csv' })].map((t) => String(t && t.content !== undefined ? t.content : JSON.stringify(t))));
            return { text: files.join('\n'), reads: bill.events - before };
        },
    };
}
/** The server's count of the events saved before a time (events-copy.js count()), for a page's fetch. */
function counting(data, p, asked = []) {
    p.ctx.firebase.app = () => ({ options: { projectId: 'demo-test' } });
    const { currentUser } = p.ctx.firebase.auth();
    p.ctx.firebase.auth = () => ({ currentUser: { ...currentUser, getIdToken: async () => 'token-of-' + currentUser.uid } });
    p.ctx.fetch = async (url, { headers, body }) => {
        asked.push({ url, headers });
        const { where } = JSON.parse(body).structuredAggregationQuery.structuredQuery;
        const is = Object.fromEntries(where.compositeFilter.filters.map(({ fieldFilter: f }) => [f.field.fieldPath, f]));
        const before = Date.parse(is.savedAt.value.timestampValue);
        const n = [...data.events.values()].filter((e) => e.savedAt < before &&
            (!is.teacherUid || e.teacherUid === is.teacherUid.value.stringValue)).length;
        return { json: async () => [{ result: { aggregateFields: { n: { integerValue: String(n) } } } }] };
    };
    return p;
}
const whole = async (data, who) => (await page(data, null, who).tables()).text;
const kept = (idb) => JSON.stringify([...idb.meta()]);

test('1. a later export reads only the events saved since, and its tables are those of a whole read', async () => {
    const data = term(400);
    const idb = fakeIndexedDB();
    const first = page(data, idb);
    const a = await first.tables();
    assert.equal(a.reads, 2001, 'the first reads the term: 2,000 events, and the newest one to know where to go on from');
    assert.equal(a.text, await whole(data));
    assert.match(a.text, /s4/, 'the tables have rows');

    const again = await first.tables();
    assert.ok(again.reads < 400, `the same page read ${again.reads} events again`);
    assert.equal(again.text, a.text);

    session(data, 'a_new', 'S001', 'T1', 30, T0 + 7 * 86400000);      // sorts before every id held
    event(data, 's1_late', 's1', T0 + 5000, 'cases_info_sharing');     // an old phone's event, saved a week late
    data.events.get('s1_late').savedAt = T0 + 7 * 86400000;
    const next = await page(data, idb).tables();
    assert.ok(next.reads < 400, `another page, a lesson later, read ${next.reads} events`);
    assert.equal(next.text, await whole(data), 'with the new lesson and the late event');
    assert.notEqual(next.text, a.text);
    const last = await page(data, idb).tables();
    assert.ok(last.reads <= 31, `${last.reads}: the new lesson is not read twice`);
    assert.equal(last.text, next.text);
});

test('2. a read stopped by the day\'s limit goes on from where it stopped', async () => {
    const data = term(1200);                       // 6,000 events of T1: three pages
    const idb = fakeIndexedDB();
    const today = page(data, idb);
    today.bill.left = 4500;
    await assert.rejects(today.tables(), /Export read failed: events/, 'no half table is given out');
    event(data, 's0_a', 's0', T0 + 90000000, 'cases_info_sharing');     // sorts before the page it stopped at
    const tomorrow = await page(data, idb).tables();
    assert.ok(tomorrow.reads < 2400, `the next day reads the page that was missing and the last minute again, not ${tomorrow.reads} events`);
    assert.equal(tomorrow.text, await whole(data));
});

test('3. an erasure drops the copy at every step, and leaves nothing of the learner on the device', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    const mark = (on) => {
        for (const d of [data.sessions.get('s2'), ...[...data.events.values()].filter((e) => e.sessionId === 's2')]) {
            if (on) d._erasurePending = true; else delete d._erasurePending;
        }
    };
    const exported = async (why) => {
        const t = await page(data, idb).tables();
        assert.equal(t.text, await whole(data), why);
        return t;
    };
    await exported('before');
    mark(true);
    assert.doesNotMatch((await exported('tagged')).text, /s2/);
    mark(false);
    await exported('the tag taken back: the learner is in the tables again');
    mark(true);
    await exported('tagged again');
    data.sessions.delete('s2');
    for (const [id, e] of data.events) if (e.sessionId === 's2') data.events.delete(id);
    await exported('deleted');
    assert.match(kept(idb), /s1_e0001/, 'there is a copy');
    assert.doesNotMatch(kept(idb), /s2/, 'without the learner');

    // The script at work: the session is tagged, its events not yet.
    data.sessions.get('s3')._erasurePending = true;
    await exported('half tagged');
    for (const e of data.events.values()) if (e.sessionId === 's3') e._erasurePending = true;
    await exported('all tagged');
    assert.doesNotMatch(kept(idb), /"_erasurePending":false/);
});

test('4. the copy is one account\'s', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    for (const who of [{ uid: 'T2' }, { uid: 'T1', isAdmin: true }]) {
        const other = await page(data, idb, who).tables();
        assert.equal(other.text, await whole(data, who));
    }
});

test('5. two tabs that export in turn keep whole copies', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    const [a, b] = [page(data, idb), page(data, idb)];
    for (let i = 0; i < 3; i++) {
        session(data, 'n' + i, 'S001', 'T1', 4, T0 + (i + 1) * 86400000);
        const both = await Promise.all([a.tables(), b.tables()]);
        const expected = await whole(data);
        both.forEach((t) => assert.equal(t.text, expected));
    }
    assert.equal((await page(data, idb).tables()).text, await whole(data));
});

test('6. with the line cut no file is given out, and the copy is as good as before', async () => {
    const data = term(1200);                       // three pages
    const idb = fakeIndexedDB();
    const first = page(data, idb);
    first.bill.cutAfter = 2;
    await assert.rejects(first.tables(), /Export read failed: .*events/, 'cut after two pages');
    const back = await page(data, idb).tables();
    assert.equal(back.text, await whole(data), 'the line back, the third page is read');
    assert.ok(back.reads < 2400, `and only that one, not ${back.reads} events`);

    const later = page(data, idb);
    later.bill.offline = true;
    await assert.rejects(later.tables(), /Export read failed: .*events/);
    const again = await page(data, idb).tables();
    assert.equal(again.text, back.text);
    assert.ok(again.reads < 400, `the copy is still there: ${again.reads} events`);
});

test('7. an event on its way to the server is not kept', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    event(data, 's1_mine', 's1', T0 + 90000000, 'cases_info_sharing');
    data.events.get('s1_mine').savedAt = null;
    assert.equal((await page(data, idb).tables()).text, await whole(data), 'it is in the tables, as in a whole read');
    assert.doesNotMatch(kept(idb), /s1_mine/);
    data.events.get('s1_mine').savedAt = T0 + 90000000;
    assert.equal((await page(data, idb).tables()).text, await whole(data), 'and once it is saved');
    assert.match(kept(idb), /s1_mine/);

    // The first read of a device, and the server refuses the event.
    const device = fakeIndexedDB();
    event(data, 's2_mine', 's2', T0 + 90000000, 'cases_info_sharing');
    data.events.get('s2_mine').savedAt = null;
    await page(data, device).tables();
    data.events.delete('s2_mine');
    assert.equal((await page(data, device).tables()).text, await whole(data));
    assert.doesNotMatch(kept(device), /s2_mine/);
});

test('8. the erasure tag of an event counts without that of its session', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    const before = await page(data, idb).tables();
    // The script tags the events first. If it stops there, it goes on the next day.
    for (const e of data.events.values()) if (e.sessionId === 's2') e._erasurePending = true;
    const half = await page(data, idb).tables();
    assert.equal(half.text, await whole(data), 'tagged, and the session not yet');
    assert.notEqual(half.text, before.text);
    data.sessions.get('s2')._erasurePending = true;
    await page(data, idb).tables();

    // S001's report, sent by a teammate whose session is not among T1's.
    const report = { eventId: 'r1', sessionId: 'elsewhere', participantId: 'S900', teacherUid: 'T1', eventType: 'writing_submission',
        timestamp: iso(T0 + 60000), savedAt: T0 + 60000, _erasurePending: true,
        data: { locationIndex: 1, recorderStudentId: 'S001', pendingSubmissionId: 'team_T1__hvac-refrigeration-01__loc1', responseText: 'The coil is iced.' } };
    data.events.set('r1', report);
    const device = fakeIndexedDB();
    const without = await page(data, device).tables();
    assert.equal(without.text, await whole(data));
    delete report._erasurePending;
    const withIt = await page(data, device).tables();
    assert.equal(withIt.text, await whole(data), 'the tag taken back, the report is in the tables');
    assert.notEqual(withIt.text, without.text);
});

/** S001's phone committed the report that `sender` wrote; `owner` wrote the event. */
function report(data, id, sessionId, owner, sender, savedAt = T0 + 60000) {
    data.events.set(id, { eventId: id, sessionId, participantId: owner, teacherUid: 'T1', eventType: 'writing_submission', userId: 'uid_' + owner,
        timestamp: iso(T0 + 60000), savedAt, data: { locationIndex: 1, recorderStudentId: sender, pendingSubmissionId: 'team_T1__hvac-refrigeration-01__loc1', responseText: 'The coil is iced.' } });
}
const erase = (data, sessionId) => { for (const [id, e] of data.events) if (e.sessionId === sessionId) data.events.delete(id); };
const DAY = 24 * 60 * 60 * 1000;

test('9. events deleted without a tag leave the copy, and one without a savedAt reaches it', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    report(data, 'late', 'gone', 'S077', 'S001', T0 + DAY);       // its session was purged before
    const there = await page(data, idb).tables();
    assert.equal(there.text, await whole(data));
    assert.doesNotMatch(kept(idb), /S077/, 'an event no session vouches for is not kept');
    data.events.delete('late');
    const gone = await page(data, idb).tables();
    assert.notEqual(gone.text, there.text);
    assert.equal(gone.text, await whole(data), 'the daily job deleted it');

    data.events.set('arm', { eventType: 'condition_assigned', className: 'A1', teacherUid: 'T1', userId: 'T1', timestamp: T0 + 2 * DAY });
    await page(data, idb).tables();
    const docs = await page(data, idb).ex._readResearchCollection('events');
    assert.equal(docs.length, [...data.events.values()].filter((e) => e.teacherUid === 'T1').length);
});

test('10. a purge between two exports leaves none of the old rows, its session written again or not', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    erase(data, 's2');                                            // tagged and purged; s2 is back, from a second phone
    const next = await page(data, idb, { later: 8 * DAY }).tables();
    assert.equal(next.text, await whole(data));
    assert.doesNotMatch(kept(idb), /s2_e0001/);
});

test('11. a teammate\'s event redacted without a tag is read again, and the uid of its sender is not kept', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    report(data, 'r1', 's1', 'S001', 'S002');
    data.sessions.delete('s2');                                   // the purge stopped before the redactions
    erase(data, 's2');
    await page(data, idb).tables();
    assert.match(kept(idb), /S002/);
    assert.doesNotMatch(kept(idb), /uid_/);
    data.events.get('r1').data.recorderStudentId = 'erased';
    assert.equal((await page(data, idb).tables()).text, await whole(data));
    assert.doesNotMatch(kept(idb), /S002/);
    assert.ok((await page(data, idb).tables()).reads < 30, 'once: the redacted event is kept as it now is');
});

test('12. a tagged learner\'s events are not kept, and no copy outlives seven days', async () => {
    const data = term();
    const idb = fakeIndexedDB();
    await page(data, idb).tables();
    for (const d of [data.sessions.get('s2'), ...[...data.events.values()].filter((e) => e.sessionId === 's2')]) d._erasurePending = true;
    assert.equal((await page(data, idb).tables()).text, await whole(data));
    assert.match(kept(idb), /cases_info_sharing/, 'there is a copy');
    assert.doesNotMatch(kept(idb), /S002/, 'without the tagged learner');

    page(data, idb, { later: 6 * DAY });
    await new Promise((r) => setTimeout(r, 50));
    assert.match(kept(idb), /cases_info_sharing/);
    page(data, idb, { later: 7 * DAY + 180000 });                 // the page opens, and nobody exports
    await new Promise((r) => setTimeout(r, 50));
    assert.doesNotMatch(kept(idb), /cases_info_sharing|export/);

    const open = page(data, idb);
    await open.tables();
    const dated = page(data, null, { later: 8 * DAY });             // left open for a week, then an export with dates
    dated.ctx.indexedDB = idb;
    await dated.ex.getEvents({ start: iso(T0), end: iso(T0 + DAY) });
    assert.doesNotMatch(kept(idb), /cases_info_sharing|export/);
});

test('13. a read that began before a sign-out keeps nothing after it', async () => {
    for (const cut of ['another tab', 'this tab']) {
        const data = term();
        const idb = fakeIndexedDB();
        const p = page(data, idb);
        const scoped = p.ctx.FirebaseService._scopedCollection.bind(p.ctx.FirebaseService);
        let n = 0;
        p.ctx.FirebaseService._scopedCollection = async (name) => {
            const query = await scoped(name);
            const { orderBy } = query;
            // The newest event is asked for once the copy is open, before the first page.
            query.orderBy = (field, dir) => {
                if (name === 'events' && field === 'savedAt') {
                    n++;
                    idb.signOut();
                    if (cut === 'this tab') p.ctx.firebase.auth = () => ({ currentUser: null });
                }
                return orderBy(field, dir);
            };
            return query;
        };
        await p.tables();
        assert.ok(n >= 1);
        assert.doesNotMatch(kept(idb), /cases_info_sharing/, cut);
    }
});

test('14. the server counts the events before a copy is used', async () => {
    for (const isAdmin of [false, true]) {
        const who = { uid: 'T1', isAdmin };
        const data = term(400);
        const idb = fakeIndexedDB();
        const asked = [];
        await counting(data, page(data, idb, who), asked).tables();
        assert.equal(asked.length, 0, 'a whole read needs no count');
        const same = await counting(data, page(data, idb, who), asked).tables();
        assert.equal(asked.length, 1);
        assert.match(asked[0].url, /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/demo-test\/databases\/\(default\)\/documents:runAggregationQuery$/);
        assert.equal(asked[0].headers.Authorization, 'Bearer token-of-T1');
        assert.ok(same.reads < 400, 'the same number: the copy is used');

        // Put back from a backup, with the time it was first saved.
        event(data, 's1_back', 's1', T0 + 5000, 'cases_info_sharing');
        const back = await counting(data, page(data, idb, who)).tables();
        assert.equal(back.text, await whole(data, who));
        assert.notEqual(back.text, same.text);
        assert.ok(back.reads >= 2001, 'read whole');
        assert.ok((await counting(data, page(data, idb, who)).tables()).reads < 400, 'and kept again');

        for (const id of [...data.events.keys()]) if (/^s3_e00/.test(id)) data.events.delete(id);
        assert.equal((await counting(data, page(data, idb, who)).tables()).text, await whole(data, who), 'deleted by hand, its session left');
        assert.doesNotMatch(kept(idb), /s3_e00/);
    }
});

test('19. an event that a phone sends again is read with the news, and the copy stays in use', async () => {
    for (const isAdmin of [false, true]) {
        const who = { uid: 'T1', isAdmin };
        const data = term(400);
        const idb = fakeIndexedDB();
        await counting(data, page(data, idb, who)).tables();
        // A week later: the same events once more, beside a new lesson.
        session(data, 's_new', 'S001', 'T1', 30, T0 + 7 * 86400000);
        for (const id of ['s1_e0010', 's2_e0399', 's3_e0000']) data.events.get(id).savedAt = T0 + 7 * 86400000;
        const next = await counting(data, page(data, idb, who)).tables();
        assert.equal(next.text, await whole(data, who));
        assert.ok(next.reads < 400, `${next.reads}: the new lesson and the three, not the term`);
        const last = await counting(data, page(data, idb, who)).tables();
        assert.equal(last.text, next.text);
        assert.ok(last.reads < 50, `${last.reads}: kept with their newer time`);
    }
});

test('15. a page that opens leaves nobody else\'s copy on the device', async () => {
    const data = term();
    for (const [who, stays] of [['T1', true], ['T2', false], [null, false]]) {
        const idb = fakeIndexedDB();
        await page(data, idb).tables();
        const ctx = page(data, null, { uid: 'T1' }).ctx;
        // As firebase-service.js init() leaves the service, once the sign-in is restored.
        ctx.indexedDB = idb;
        ctx.FirebaseService._authReady = Promise.resolve();
        ctx.FirebaseService.auth = { currentUser: who && { uid: who } };
        vm.runInContext(read('ar-app/analytics/events-copy.js'), ctx);
        await new Promise((r) => setTimeout(r, 50));
        assert.equal(/cases_info_sharing/.test(kept(idb)), stays, String(who));
    }
});

test('16. a store that never answers, or takes nothing, gives a whole read', async () => {
    const data = term();
    const expected = await whole(data);
    for (const _storeRun of [() => new Promise(() => {}), async () => false]) {
        const p = page(data, fakeIndexedDB());
        p.ctx.setTimeout = (fn, ms) => setTimeout(fn, Math.min(ms, 20));
        p.ctx.FirebaseService._storeRun = _storeRun;
        assert.equal((await p.tables()).text, expected);
    }
    // A disk that fills up after the first page.
    const big = term(1200);
    const idb = fakeIndexedDB();
    const p = page(big, idb);
    const run = p.ctx.FirebaseService._storeRun.bind(p.ctx.FirebaseService);
    let n = 0;
    p.ctx.FirebaseService._storeRun = async (...args) => (++n > 4 ? false : run(...args));
    assert.equal((await p.tables()).text, await whole(big));
    const next = await page(big, idb).tables();
    assert.equal(next.text, await whole(big), 'and the next export goes on from the page that was kept');
    assert.ok(next.reads < 4400, String(next.reads));
});

const HUB = hubSource();
const hubPart = (from, to) => { const a = HUB.indexOf(from), b = HUB.indexOf(to, a); assert.ok(a > -1 && b > a, from); return HUB.slice(a, b); };
/** The hub's Admin export reads on `p`'s page: what readAdminExport gives, and what it says. */
function hub(p, { uid, isAdmin = false }) {
    p.ctx.currentTeacher = { uid, isAdmin };
    p.alerts = [];
    p.ctx.mvAlert = (m) => p.alerts.push(m);
    p.ctx.hubT = (key, en) => en;
    p.ctx.fetchOwnedPaperProgress = p.ctx.fetchIdCrosswalk = async () => ({ docs: [] });
    vm.runInContext(hubPart('function scopeResearchQuery(query)', '// The studies the Admin export can be cut to'), p.ctx);
    p.read = async () => {
        const before = p.bill.events;
        const all = await vm.runInContext('readAdminExport(window.FirebaseService.db)', p.ctx);
        // The document less the sender's account id, which no table holds and the copy leaves out.
        return { events: all && Array.from(all[1].docs, (d) => { const { userId, ...e } = d.data(); return d.id + JSON.stringify(e); }), reads: p.bill.events - before };
    };
    return p;
}

test('17. the hub\'s Admin export reads through the same copy', async () => {
    for (const who of [{ uid: 'T1' }, { uid: 'T1', isAdmin: true }]) {
        const data = term(1200);
        const fresh = () => hub(page(data, null, who), who).read();
        const idb = fakeIndexedDB();
        const today = hub(page(data, idb, who), who);
        today.bill.left = 4500;
        assert.equal((await today.read()).events, null, 'the day\'s limit: nothing is exported');
        const tomorrow = await hub(page(data, idb, who), who).read();
        assert.equal(tomorrow.events.length, 6000 + (who.isAdmin ? 1200 : 0));
        assert.equal(tomorrow.events.join('\n'), (await fresh()).events.join('\n'));
        assert.ok(tomorrow.reads < (who.isAdmin ? 3600 : 2400), `${tomorrow.reads}: it went on from where it stopped`);
        event(data, 's0_new', 's0', T0 + 90000000, 'cases_info_sharing');
        const later = await hub(page(data, idb, who), who).read();
        assert.equal(later.events.join('\n'), (await fresh()).events.join('\n'));
        assert.ok(later.reads < 1500, String(later.reads));
        const dashboard = await page(data, idb, who).tables();
        assert.equal(dashboard.text, await whole(data, who));
        assert.ok(dashboard.reads < 100, 'the dashboard takes what the hub has read');
    }
});

test('18. both pages say why an export stopped, and that the next one goes on', async () => {
    const dash = read('ar-app/js/pages/analytics-dashboard/controller.js');
    const said = (error, el) => {
        const ctx = vm.createContext({ alerts: [], tdT: (key) => dash.split(`'${key}': '`)[el ? 2 : 1].split("',")[0] });
        vm.runInContext('mvAlert = (m) => alerts.push(m);' + dash.slice(dash.indexOf('function reportResearchExportError('), dash.indexOf('// The manipulation check (research-analytics-export.js)')), ctx);
        ctx.reportResearchExportError(error, 'td.alert.researchExportFailed');
        return ctx.alerts[0];
    };
    const LIMIT = 'The app has reached its limit for today. It works again at 10:00 in the morning (Greek time).';
    const LINE = 'Check the connection. If it works, the app may have reached its limit for today. It then works again at 10:00 in the morning (Greek time).';
    const KEPT = 'The events read so far are kept on your device. The next export goes on from there.';
    for (const [stop, words] of [[{ left: 4500 }, [LIMIT, KEPT]], [{ cutAfter: 2 }, [LINE, KEPT]], [{ left: 1500 }, [LIMIT]]]) {
        const data = term(1200);
        const p = page(data, fakeIndexedDB());
        Object.assign(p.bill, stop);
        const error = await p.tables().then(() => null, (e) => e);
        assert.deepEqual(said(error).split('\n\n').slice(1), words);
        assert.match(said(error), /^Export stopped\. No file was saved\. Could not read [^.]*events/);
        assert.equal(said(error, true).split('\n\n').length, 1 + words.length);

        const h = hub(page(data, fakeIndexedDB(), { uid: 'T1' }), { uid: 'T1' });
        Object.assign(h.bill, stop);
        await h.read();
        assert.deepEqual(h.alerts[0].split('\n\n').slice(1), words);
    }
});
