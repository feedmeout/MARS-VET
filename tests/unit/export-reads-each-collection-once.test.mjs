/**
 * One export click reads each Firestore collection once.
 * MV-C-15 fails against the unmodified tree: 1 of 1 new cases.
 *
 * The project runs on the Spark plan: 50,000 document reads a day, and when they
 * run out every class is locked out until 10:00 Athens time. Without a shared
 * read, one research export click could spend much of that, because every table
 * builder would fetch its own inputs:
 *   - research-analytics-export.js: "Download all tables" (exportAllTables) would
 *     page through `sessions`, `events`, the questionnaire waves, the teachers
 *     list, paper_micro_surveys and paperProgress several times each, and the
 *     dashboard's analysis pair (exportAnalysisMain then
 *     exportAnalysisLongitudinal) would read sessions and events again.
 *   - hub.html Admin Export: Export CSV and Export JSON read the same six
 *     collections whole, so taking both formats (or a double-click; the buttons
 *     have no busy state) would read all of them twice.
 * Each read is remembered for a minute after it lands (and for the whole of an
 * exportAllTables batch): ResearchAnalyticsExport#_memoRead and hub.html
 * adminExportRead. The DOCUMENTS are shared, never rows, so every caller still
 * runs MarsErasure.keep() and its own filters over them.
 *
 * This file pins it against the real module and the real hub functions, run over a
 * fake Firestore that counts every .get() and enforces the owner-or-admin read
 * rule:
 *   1-2. a batch reads each collection once, as an admin and as a teacher (whose
 *        refused teachers list and own teacher doc are asked once);
 *   3.   the batch is byte-identical to the same batch with every read uncached,
 *        and a doc mid-erasure stays out of every table;
 *   4.   the dashboard's analysis pair reads each collection once;
 *   5.   another account, another scope (teacher, admin, the same uid made admin)
 *        or another date range never gets a cached read;
 *   6.   within the minute a second click reuses the read; after it, the next
 *        click reads fresh data;
 *   7.   a batch that outlasts the minute still reads each collection once;
 *   8.   a failed read is retried, a rules refusal is not;
 *   9.   static: callers share documents, never rows, and the key carries the
 *        signed-in account;
 *   10-11. the hub's Export CSV then Export JSON read each collection once, a
 *        teacher is never served the admin's read, and a minute later the hub
 *        reads fresh data;
 *   12-13. with the connection cut, before the export or between two pages of
 *        it, both exports stop and name the collection. Firestore answers a
 *        plain get() from its cache then, with a part of the rows or with none,
 *        and that part went out as the whole file.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const COPY = read('ar-app/analytics/events-copy.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');
const HUB = hubSource();
const DASH = read('ar-app/js/pages/analytics-dashboard/controller.js');
const DE = read('ar-app/analytics/data-export.js');

// Code only — the comments quote the old calls.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a function out of the source. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start + signature.length - 1);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

// ─── A Firestore that counts its reads and enforces the read rules ─────────

const OWNED = new Set(['sessions', 'events', 'questionnaires', 'paper_micro_surveys',
    'observer_codes', 'paperProgress']);

/**
 * Every .get() is logged as { name, filters } (a doc read as name 'teachers/<id>').
 * The rules, as firestore.rules writes them for these collections: an admin
 * reads everything; anyone else reads an owned collection only through a
 * teacherUid == <own uid> filter (rules are not filters, so anything broader
 * is refused whole) and may not list `teachers` at all.
 *
 * `data.cut` names the collections whose connection is gone after that many
 * reads. A read that asks for the server's answer fails then, and any other is
 * answered from the cache, which holds the first row and nothing after it.
 */
function fakeDb(data, whoNow, { onGet = () => {} } = {}) {
    const gets = [];
    const refuse = () => Object.assign(new Error('Missing or insufficient permissions.'),
        { code: 'permission-denied' });
    const allowed = (name, filters) => {
        const who = whoNow();
        if (!who) return false;
        if (who.isAdmin) return true;
        // Owner-or-admin docs: only an admin may list them.
        if (name === 'teachers' || name === 'teacherConditions') return false;
        if (OWNED.has(name)) {
            return filters.some(([f, op, v]) => f === 'teacherUid' && op === '==' && v === who.uid);
        }
        return true;
    };
    const match = (d, [f, op, v]) => {
        if (op === '==') return d[f] === v;
        if (op === '>=') return d[f] >= v;
        if (op === '<=') return d[f] <= v;
        throw new Error(`fake Firestore: no ${op}`);
    };
    // QueryDocumentSnapshot-shaped: data() hands out a fresh copy, get(field)
    // is what MarsErasure.isErasing reads.
    const snap = (rows, fromCache = false) => {
        const docs = rows.map((r) => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)),
            get: (field) => r.data[field] }));
        return { empty: docs.length === 0, size: docs.length, docs, forEach: (fn) => docs.forEach(fn),
            metadata: { fromCache } };
    };
    function query(name, filters, page = {}) {
        const api = {
            where: (f, op, v) => query(name, filters.concat([[f, op, v]]), page),
            orderBy: () => api,
            limit: (n) => query(name, filters, { ...page, limit: n }),
            startAfter: (doc) => query(name, filters, { ...page, after: doc.id }),
            doc: (id) => ({
                get: async () => {
                    gets.push({ name: `${name}/${id}`, filters: [] });
                    await onGet(`${name}/${id}`);
                    const who = whoNow();
                    if (!who || (!who.isAdmin && who.uid !== id)) throw refuse();
                    const row = (data[name] || []).find((r) => r.id === id);
                    return { id, exists: !!row, data: () => (row ? JSON.parse(JSON.stringify(row.data)) : undefined) };
                },
            }),
            get: async ({ source } = {}) => {
                gets.push({ name, filters });
                await onGet(name, filters);
                const cut = data.cut && data.cut[name] !== undefined && data.cut[name]-- <= 0;
                if (cut && source === 'server') {
                    throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
                }
                if (data.failNext && data.failNext[name]) {
                    data.failNext[name]--;
                    throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
                }
                if (!allowed(name, filters)) throw refuse();
                const rows = (data[name] || []).filter((r) => filters.every((c) => match(r.data, c)));
                const from = page.after === undefined ? 0 : rows.findIndex((r) => r.id === page.after) + 1;
                return snap(rows.slice(from, cut ? 1 : page.limit === undefined ? undefined : from + page.limit), cut);
            },
        };
        return api;
    }
    return { gets, collection: (name) => query(name, []) };
}

/** How many .get()s each collection took. */
function tally(gets) {
    const out = {};
    for (const g of gets) out[g.name] = (out[g.name] || 0) + 1;
    return out;
}

// ─── The study's data, a little of each kind ───────────────────────────────

const session = (id, participantId, teacherUid, over = {}) => ({ id, data: {
    sessionId: id, participantId, teacherUid, teamId: 'team_a', teamName: 'Team Alpha',
    classId: 'C01', condition: 'AR_ASYMMETRIC', weekNumber: 1, scenarioId: 'week-1',
    startTime: '2026-03-02T09:00:00.000Z', endTime: '2026-03-02T09:40:00.000Z', ...over,
} });
const event = (id, sessionId, teacherUid, eventType, extra = {}) => ({ id, data: {
    eventId: id, sessionId, teacherUid, eventType, timestamp: '2026-03-02T09:05:00.000Z',
    data: { locationIndex: 0, role: 'navigator', ...extra },
} });
const wave = (id, studentId, timepoint, teacherUid, over = {}) => ({ id, data: {
    studentId, timepoint, teacherUid, classId: 'C01', timestamp: '2026-03-01T08:00:00.000Z',
    sflcas_1: 3, sflcas_2: 2, wtc_meaning_1: 4, wtc_form_1: 4, ...over,
} });

function DATA() {
    return {
        teachers: [
            { id: 'teacherA', data: { pseudonymousTeacherId: 'TCH1', pseudonymousSchoolId: 'SCH1', activated: true } },
            { id: 'teacherB', data: { pseudonymousTeacherId: 'TCH2', pseudonymousSchoolId: 'SCH2', activated: true } },
            { id: 'admin1', data: { isAdmin: true, activated: true } },
        ],
        // The hub's class lists and research-arm pins, which the classes table
        // reads (it read a `classes` collection nothing writes).
        teacherClasses: [
            { id: 'teacherA', data: { classes: [{ name: 'Class A', week: 1, specId: 'C01' }], ownerUid: 'teacherA' } },
            { id: 'teacherB', data: { classes: [{ name: 'Class B', week: 1, specId: 'C02' }], ownerUid: 'teacherB' } },
        ],
        teacherConditions: [
            { id: 'teacherA', data: { assignments: { 'Class A': { condition: 'AR_ASYMMETRIC' } }, ownerUid: 'teacherA' } },
        ],
        teams: [{ id: 'team_a', data: { name: 'Team Alpha', classId: 'C01', createdBy: 'teacherA', members: [{}, {}] } }],
        sessions: [
            session('sess_S001_1', 'S001', 'teacherA'),
            session('sess_S002_1', 'S002', 'teacherB', { condition: 'AR_SYMMETRIC' }),
            // A learner mid-erasure: still in Firestore, never in an export.
            session('sess_S003_1', 'S003', 'teacherA', { _erasurePending: true }),
        ],
        events: [
            event('ev1', 'sess_S001_1', 'teacherA', 'location_visit'),
            event('ev2', 'sess_S001_1', 'teacherA', 'cases_info_sharing'),
            event('ev3', 'sess_S001_1', 'teacherA', 'writing_submission', { wordCount: 40 }),
            event('ev4', 'sess_S002_1', 'teacherB', 'location_visit'),
            { id: 'ev5', data: { ...event('ev5', 'sess_S003_1', 'teacherA', 'location_visit').data,
                _erasurePending: true } },
        ],
        questionnaires: [
            wave('q1', 'S001', 'T1', 'teacherA', { age: 16, gender: 'female' }),
            wave('q2', 'S001', 'T2', 'teacherA', { manip_asymmetry: 4 }),
            wave('q3', 'S001', 'T3', 'teacherA'),
            wave('q4', 'S002', 'T1', 'teacherB'),
            wave('q5', 'S003', 'T2', 'teacherA', { _erasurePending: true }),
        ],
        paper_micro_surveys: [{ id: 'pm1', data: { studentId: 'P_1a2b3c4d', stationId: 'w1s1',
            teacherUid: 'teacherA', timestamp: '2026-03-03T09:00:00.000Z',
            selfSharedInfo: true, speakingAmount: 3, teamDiscussed: true } }],
        paperProgress: [{ id: 'teacherA__C02', data: { teacherUid: 'teacherA', classId: 'C02',
            weeks: { 1: { S004: { att: true, s1: true, s2: false } } } } }],
        observer_codes: [{ id: 'oc1', data: { teacherUid: 'teacherA', teamId: 'team_a', week: 1, station: 1 } }],
        pseudonymised_ids: [{ id: 'S001', data: { entityType: 'student', finalId: 'S001' } }],
    };
}

const ADMIN = { uid: 'admin1', isAdmin: true };
const TEACHER_A = { uid: 'teacherA', isAdmin: false };
const TEACHER_B = { uid: 'teacherB', isAdmin: false };

/**
 * The real exporter in a realm over the counting Firestore, with
 * FirebaseService scoping as firebase-service.js writes it. `who.current` is
 * the signed-in account; `advance(ms)` moves the realm's clock.
 */
function realm({ who, data = DATA(), withService = true, onGet } = {}) {
    const db = fakeDb(data, () => who.current, { onGet });
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
        firebase: {
            firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: who.current ? { uid: who.current.uid, isAnonymous: false } : null }),
        },
        __skew: 0,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext('(() => { const now = Date.now; Date.now = () => now() + globalThis.__skew; })();', ctx);
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(ERASURE, ctx);
    vm.runInContext(RAE, ctx);
    if (withService) {
        ctx.window.FirebaseService = {
            resolveTeacherScope: async () => (who.current
                ? { uid: who.current.uid, isAdmin: who.current.isAdmin === true } : null),
            async _scopedCollection(name) {
                const scope = await this.resolveTeacherScope();
                let q = db.collection(name);
                if (scope && !scope.isAdmin) q = q.where('teacherUid', '==', scope.uid);
                return q;
            },
        };
    }
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return { ex, db, ctx, advance: (ms) => { ctx.__skew += ms; } };
}

/** The same exporter with every read made fresh, as each table did before. */
function uncached(r) {
    r.ex._memoRead = (parts, readFn) => Promise.resolve().then(readFn);
    r.ex._holdReads = () => () => {};
    return r;
}

// consentRecords: the teams table's membersNotInStudy (18 Dec 2026), read
// once for the admin; a teacher may not read it and asks nothing.
const ONCE_AS_ADMIN = {
    consentRecords: 1,
    teachers: 1, teacherClasses: 1, teacherConditions: 1, teams: 1, sessions: 1, events: 1,
    questionnaires: 3,            // T1, T2 and T3 are three queries
    paper_micro_surveys: 1, paperProgress: 1, observer_codes: 1,
};

// ─── 1-2. One batch, one read per collection ──────────────────────────────

test('Download all tables, as an admin: each collection is read once', async () => {
    const r = realm({ who: { current: ADMIN } });
    await r.ex.exportAllTables({ format: 'csv' });
    assert.deepEqual(tally(r.db.gets), ONCE_AS_ADMIN,
        'one click must not page through the same collection again for every table');
});

test('Download all tables, as a teacher: her scoped reads, the refused teachers list and her own doc, once each', async () => {
    const r = realm({ who: { current: TEACHER_A } });
    await r.ex.exportAllTables({ format: 'csv' });
    // A teacher's classes table reads her own class list and pins, never the
    // whole collections.
    const lists = { ...ONCE_AS_ADMIN };
    delete lists.teacherClasses;
    delete lists.teacherConditions;
    delete lists.consentRecords;   // the admin's only
    assert.deepEqual(tally(r.db.gets), {
        ...lists,
        'teachers/teacherA': 1,   // the fallback after the refused list
        'teacherClasses/teacherA': 1,
        'teacherConditions/teacherA': 1,
    });
    for (const g of r.db.gets.filter((x) => OWNED.has(x.name))) {
        assert.ok(g.filters.some(([f, , v]) => f === 'teacherUid' && v === 'teacherA'),
            `${g.name} must still be read on her own uid`);
    }
});

// ─── 3. The output did not move ───────────────────────────────────────────

test('the batch is byte-identical to the same batch read uncached, and erasure still filters', async () => {
    for (const who of [ADMIN, TEACHER_A]) {
        const cached = await realm({ who: { current: who } }).ex.exportAllTables({ format: 'csv' });
        const fresh = await uncached(realm({ who: { current: who } })).ex.exportAllTables({ format: 'csv' });
        assert.deepEqual(Object.keys(cached), Object.keys(fresh), `${who.uid}: the same files, in order`);
        for (const file of Object.keys(fresh)) {
            assert.equal(cached[file], fresh[file], `${who.uid}: ${file} changed`);
        }
        const all = Object.values(cached).join('\n');
        assert.match(all, /sess_S001_1/, `${who.uid}: the study is in the export`);
        assert.doesNotMatch(all, /sess_S003_1|S003/, `${who.uid}: a learner mid-erasure is in an export`);
    }
});

// ─── 4. The dashboard's analysis pair ─────────────────────────────────────

test('the analysis pair (main, then longitudinal) reads each collection once', async () => {
    const r = realm({ who: { current: TEACHER_A } });
    await r.ex.exportAnalysisMain({ format: 'csv' });
    await r.ex.exportAnalysisLongitudinal({ format: 'csv' });
    const t = tally(r.db.gets);
    for (const name of ['sessions', 'events', 'paper_micro_surveys', 'paperProgress', 'teachers', 'teachers/teacherA']) {
        assert.equal(t[name], 1, `${name}: ${JSON.stringify(t)}`);
    }
    assert.equal(t.questionnaires, 3, 'T1, T2, T3 once each');
});

// ─── 5. The key: account, scope, constraints ──────────────────────────────

test('another account, scope or date range never gets a cached read', async () => {
    const who = { current: TEACHER_A };
    const r = realm({ who });
    // Array.from: an array of this realm, so deepEqual compares values only.
    const ids = async (opts = {}) => Array.from(await r.ex.getSessions(opts), (s) => s.sessionId).sort();
    const sessionReads = () => r.db.gets.filter((g) => g.name === 'sessions');

    assert.deepEqual(await ids(), ['sess_S001_1'], 'hers, less the learner mid-erasure');
    who.current = TEACHER_B;
    assert.deepEqual(await ids(), ['sess_S002_1'], 'teacher B was handed teacher A\'s sessions');
    who.current = ADMIN;
    assert.deepEqual(await ids(), ['sess_S001_1', 'sess_S002_1'], 'the admin got a teacher\'s subset');
    // The same uid, its admin flag changed: a different scope, a different read.
    who.current = { uid: 'teacherA', isAdmin: true };
    assert.deepEqual(await ids(), ['sess_S001_1', 'sess_S002_1']);
    assert.equal(sessionReads().length, 4, 'each account and scope reads for itself');
    // The same account, a date range: the range is part of the key.
    await ids({ dateRange: { start: '2026-04-01' } });
    assert.equal(sessionReads().length, 5);
    assert.deepEqual(sessionReads()[4].filters, [['startTime', '>=', '2026-04-01T00:00:00.000Z']]);

    // Without FirebaseService (the raw collection), the signed-in uid alone tells two admins apart.
    const who2 = { current: ADMIN };
    const raw = realm({ who: who2, withService: false });
    await raw.ex.getEvents(null);
    who2.current = { uid: 'admin2', isAdmin: true };
    await raw.ex.getEvents(null);
    assert.equal(raw.db.gets.filter((g) => g.name === 'events').length, 2);
});

// ─── 6. About a minute ────────────────────────────────────────────────────

test('within the minute a second click reuses the read; after it, the next click reads fresh data', async () => {
    const data = DATA();
    const r = realm({ who: { current: ADMIN }, data });
    const reads = () => r.db.gets.filter((g) => g.name === 'events').length;
    await r.ex.exportStations({ format: 'csv' });
    assert.equal(reads(), 1);
    data.events.push(event('ev6', 'sess_S002_1', 'teacherB', 'location_visit'));
    r.advance(30 * 1000);
    await r.ex.exportManipulationCheck({ format: 'csv' });
    assert.equal(reads(), 1, 'a click 30 s later is answered from the first read');
    r.advance(31 * 1000);
    const events = await r.ex.getEvents(null);
    assert.equal(reads(), 2, 'a click after the minute reads again');
    assert.ok(events.some((e) => e.eventId === 'ev6'), 'and sees what was written meanwhile');
});

// ─── 7. A long batch ──────────────────────────────────────────────────────

test('a batch that outlasts the minute still reads each collection once', async () => {
    let r;
    // Every events page takes a minute and a half.
    r = realm({ who: { current: ADMIN }, onGet: (name) => { if (name === 'events') r.advance(90 * 1000); } });
    await r.ex.exportAllTables({ format: 'csv' });
    assert.deepEqual(tally(r.db.gets), ONCE_AS_ADMIN);
    // The batch over, its reads are as old as they look: the next click reads again.
    await r.ex.getSessions({});
    assert.equal(tally(r.db.gets).sessions, 2);
});

// ─── 8. Failures ──────────────────────────────────────────────────────────

test('a failed read is retried by the next caller; a rules refusal is not asked again', async () => {
    const data = DATA();
    data.failNext = { sessions: 1 };
    const r = realm({ who: { current: TEACHER_A }, data });
    assert.equal((await r.ex.getSessions({})).length, 0, 'the failure is reported as before');
    const again = await r.ex.getSessions({});
    assert.equal(again.length, 1, 'the second caller is not handed the first one\'s failure');
    assert.equal(tally(r.db.gets).sessions, 2);

    await r.ex.getTeachers();
    await r.ex.getTeachers();
    await r.ex.exportSchools({ format: 'csv' });
    assert.equal(tally(r.db.gets).teachers, 1, 'the teacher\'s refused list is asked once');
});

// ─── 9. Static: documents are shared, never rows ──────────────────────────

test('every caller still filters the shared documents itself, and the key carries the account', () => {
    const src = code(RAE);
    for (const [sig, call] of [
        ['async getSessions(options = {}) {', "_readResearchCollection('sessions'"],
        ['async getEvents(dateRange = null) {', "_readResearchCollection('events'"],
        ['async getObserverCodes() {', "_readResearchCollection('observer_codes')"],
    ]) {
        const fn = lift(src, sig);
        assert.ok(fn.includes(call), `${sig} reads through the shared reader`);
        assert.match(fn, /window\.MarsErasure\.keep\(docs\)/, `${sig} filters what it was handed`);
    }
    const memo = lift(src, '_memoRead(parts, read) {');
    assert.match(memo, /JSON\.stringify\(\[uid\]\.concat\(parts\)\)/, 'the signed-in uid is in every key');
    assert.match(memo, /this\._readMemoUid !== uid/, 'and another account drops the memo');
    assert.match(lift(src, 'set db(value) {'), /this\._readMemo = null/, 'and so does another database');
    assert.match(src, /const READ_MEMO_TTL_MS = 60 \* 1000;/);
});

// ─── 10-11. The hub's Admin Export ─────────────────────────────────────────

/** The hub's Admin Export functions, lifted into a realm over the counting Firestore. */
function hubRealm({ who, data = DATA(), onGet }) {
    const db = fakeDb(data, () => who.current, { onGet });
    const merged = [];
    const bundles = [];
    const filterShim = { window: {} };
    new Function('window', 'module', 'console', 'globalThis', ERASURE)(  // eslint-disable-line no-new-func
        filterShim.window, undefined, console, filterShim.window);
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        db,
        firebase: { auth: () => ({ currentUser: who.current ? { uid: who.current.uid } : null }),
            firestore: { FieldPath: { documentId: () => '__name__' } } },
        setTimeout: () => 0,
        mvAlert() {},
        hubT: (key, fallback) => fallback,
        Blob: class { constructor(parts) { bundles.push(JSON.parse(parts.join(''))); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        document: { createElement: () => ({ click() {} }) },
        __skew: 0,
    };
    ctx.window = {
        firebase: ctx.firebase,
        get currentTeacher() { return who.current; },
        MarsErasure: filterShim.window.MarsErasure,
        MARSVET_downloadDiscontinuityRegister() {},
        DataExport: {
            exportAllTables: (format, rows) => {
                merged.push(rows);
                return format === 'json' ? JSON.stringify({ exportMetadata: { tables: [] } }) : undefined;
            },
            downloadFile() {},
            flattenPaperProgress: (rows) => rows,
            flattenIdCrosswalk: (rows) => rows,
        },
    };
    withMV(vm.createContext(ctx));
    vm.runInContext('(() => { const now = Date.now; Date.now = () => now() + globalThis.__skew; })();', ctx);
    const stub = ctx.window.DataExport;
    vm.runInContext(DE, ctx);
    Object.assign(ctx.window.DataExport, stub);
    vm.runInContext(COPY, ctx);
    const consts = HUB.match(/const ADMIN_EXPORT_READ_TTL_MS = [^\n]+\n\s*const adminExportReads = new Map\(\);/);
    assert.ok(consts, 'the Admin Export read memo must exist');
    vm.runInContext([
        consts[0],
        HUB.slice(HUB.indexOf('function adminExportRead(query, read) {'), HUB.indexOf('async function exportDataCSV() {')),
        lift(HUB, 'function scopeResearchQuery(query) {'),
        lift(HUB, 'async function fetchOwnedPaperProgress(db) {'),
        lift(HUB, 'async function fetchIdCrosswalk(db) {'),
        lift(HUB, 'function buildMergedSessionsForExport(sessions, events) {'),
        lift(HUB, 'function dropE2eProbesForExport(sessions, events) {'),
        lift(HUB, 'async function exportDataCSV() {'),
        lift(HUB, 'async function exportDataJSON() {'),
        'globalThis.exportDataCSV = exportDataCSV; globalThis.exportDataJSON = exportDataJSON;',
    ].join('\n'), ctx);
    return { ctx, db, merged, bundles, advance: (ms) => { ctx.__skew += ms; } };
}

const HUB_ONCE = { sessions: 1, events: 1, questionnaires: 1, paper_micro_surveys: 1,
    paperProgress: 1, pseudonymised_ids: 1, teachers: 1 };

test('hub: Export CSV then Export JSON read each collection once, and build from the same documents', async () => {
    const h = hubRealm({ who: { current: ADMIN } });
    await h.ctx.exportDataCSV();
    await h.ctx.exportDataJSON();
    assert.deepEqual(tally(h.db.gets), HUB_ONCE);
    assert.equal(h.merged.length, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(h.merged[1])), JSON.parse(JSON.stringify(h.merged[0])),
        'both formats carry the same sessions and events');
    const ids = Array.from(h.merged[0], (m) => m.session.sessionId).sort();
    assert.deepEqual(ids, ['sess_S001_1', 'sess_S002_1'], 'the learner mid-erasure stays out');
    assert.deepEqual(h.bundles[0].questionnaires.map((q) => q.student_id), ['S001', 'S001', 'S001', 'S002']);
});

test('hub: a teacher is never served the admin\'s read, and a minute later the hub reads fresh data', async () => {
    const who = { current: ADMIN };
    const h = hubRealm({ who });
    await h.ctx.exportDataCSV();
    who.current = TEACHER_A;
    await h.ctx.exportDataCSV();
    const sessions = h.db.gets.filter((g) => g.name === 'sessions');
    assert.equal(sessions.length, 2, 'the teacher read for herself');
    assert.deepEqual(sessions[1].filters, [['teacherUid', '==', 'teacherA']]);
    assert.deepEqual(Array.from(h.merged[1], (m) => m.session.sessionId), ['sess_S001_1']);

    who.current = ADMIN;
    h.advance(61 * 1000);
    await h.ctx.exportDataJSON();
    assert.equal(h.db.gets.filter((g) => g.name === 'sessions').length, 3, 'past the minute the admin reads again');
});

test('MV-C-28: only the scoped Firestore rows survive on a shared browser, even on an id collision', async () => {
    const { ex, ctx } = realm({ who: { current: TEACHER_A } });
    const local = {
        la_sessions: '["stale"]',
        la_session_stale: JSON.stringify({ session: { sessionId: 'sess_S001_1', teacherUid: 'other' },
            events: [{ eventId: 'ev1', teacherUid: 'other' }, { eventId: 'withdrawn' }] }),
    };
    ctx.localStorage.getItem = (key) => local[key] || null;
    const sessions = await ex.getSessions();
    const events = await ex.getEvents();
    assert.deepEqual(Array.from(sessions, (s) => s.teacherUid), ['teacherA']);
    assert.deepEqual(Array.from(events, (e) => e.teacherUid), ['teacherA', 'teacherA', 'teacherA']);
    ex.db = null;
    assert.equal((await ex.getSessions())[0].teacherUid, 'other');
    assert.equal((await ex.getEvents()).length, 2);
});

test('MV-C-40: station writing uses the last timestamp with eventId breaking ties', async () => {
    const data = DATA();
    const writing = (id, time, words) => {
        const row = event(id, 'sess_S001_1', 'teacherA', 'writing_submission', { wordCount: words });
        row.data.timestamp = '2026-03-02T09:' + time + ':00.000Z';
        return row;
    };
    data.events = [writing('b', '15', 30), writing('a', '15', 20), writing('z', '05', 10)];
    const { ex } = realm({ who: { current: ADMIN }, data });
    assert.deepEqual(Array.from(await ex.getEvents(), (e) => e.eventId), ['z', 'a', 'b']);
    assert.equal(JSON.parse(await ex.exportStations({ format: 'json' }))[0].word_count, 30);
});

test('MV-C-13: a shared P_ code keeps separate waves, stations and teams per teacher', async () => {
    const data = DATA();
    const code = 'P_11223344';
    data.sessions = [session('sa', code, 'teacherA', { teamId: 'T001' }),
        session('sb', code, 'teacherB', { teamId: 'T002' })];
    data.events = [event('a', 'sa', 'teacherA', 'writing_submission', { wordCount: 10 }),
        event('b', 'sb', 'teacherB', 'writing_submission', { wordCount: 20 })];
    data.questionnaires = [wave('a', code, 'T2', 'teacherA', { manip_sharing: 1 }),
        wave('b', code, 'T2', 'teacherB', { manip_sharing: 5 }), wave('c', code, 'T2', 'teacherA'),
        wave('d', code, 'T2', undefined)];
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.student_id, r.teacher_id, r.avg_word_count, r.duplicate_waves_post]),
        [[code, 'TCH1', 10, 2], [code, 'TCH2', 20, 1], [code, null, null, 1]]);
    assert.doesNotMatch(await ex.exportStations({ format: 'json' }), /teacherA|teacherB|participantKey/);
    const teams = JSON.parse(await ex.exportManipulationCheck({ format: 'json' }));
    assert.deepEqual(teams.map((r) => [r.team_id, r.t2_manip_sharing]), [['T001', 1], ['T002', 5]]);
});

test('MV-C-13: paper attendance and team membership cannot cross teacher boundaries', async () => {
    const data = DATA();
    data.sessions = [];
    data.questionnaires = [wave('a', 'S004', 'T1', 'teacherA'), wave('b', 'S004', 'T1', 'teacherB'),
        wave('c', 'S004', 'T1', undefined)];
    data.teams[0].data.members = [{ id: 'S004' }];
    const { ex } = realm({ who: { current: { uid: 'teacherA', isAdmin: true } }, data });
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.attendance_rate, r.never_joined_class]), [[1, false], [null, true], [null, true]]);
});

test('MV-C-13: one teacher’s session cannot absorb another’s paper week or supply its condition', async () => {
    const data = DATA();
    const code = 'P_11223344';
    data.sessions = [session('sa', code, 'teacherA', { condition: 'PAPER_SYMMETRIC' })];
    data.questionnaires = [wave('a', code, 'T1', 'teacherA', { condition: 'PAPER_SYMMETRIC' }),
        wave('b', code, 'T1', 'teacherB', { condition: 'PAPER_ASYMMETRIC' })];
    data.paper_micro_surveys = ['teacherA', 'teacherB'].map((teacherUid, i) => ({
        id: 'm' + i, data: { teacherUid, studentId: code, stationId: 'paper_C01_W1_S1', speakingAmount: i + 2 },
    }));
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = JSON.parse(await ex.exportAnalysisLongitudinal({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.condition, r.speaking_amount]), [['PAPER_SYM', 2], ['PAPER_ASYM', 3]]);
});

test('MV-C-15: micro-surveys count repeats and keep the first answer per teacher, station and student', async () => {
    const data = DATA();
    const row = (id, day, extra = {}) => ({ id, data: {
        teacherUid: 'teacherA', studentId: 'P_11223344', stationId: 'paper_C01_W1_S1',
        timestamp: '2026-10-0' + day + 'T09:00:00.000Z', speakingAmount: day, ...extra,
    } });
    data.paper_micro_surveys = [
        row('a', 3), row('c', 2), row('b', 2), row('erased', 1, { _erasurePending: true }),
        row('teacher', 1, { teacherUid: 'teacherB' }), row('station', 1, { stationId: 'paper_C01_W1_S2' }),
        row('student', 1, { studentId: 'P_55667788' }), row('loose1', 1, { studentId: '' }), row('loose2', 2, { studentId: '' }),
    ];
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = await ex.getPaperMicroSurveys();
    assert.deepEqual(Object.fromEntries(rows.map(r => [r.id, r.duplicate_survey_count])),
        { b: 3, teacher: 1, station: 1, student: 1, loose1: 1, loose2: 1 });
    assert.equal(rows.find(r => r.id === 'b').speakingAmount, 2);
    const exported = JSON.parse(await ex.exportPaperMicroSurveys({ format: 'json' }));
    assert.equal(exported.find(r => r.micro_survey_id === 'b').duplicate_survey_count, 3);
    assert.match(await ex.exportPaperMicroSurveysCSV(), /duplicate_survey_count/);
});

test('MV-C-37: reopening the export panel cannot erase an in-flight read error', async () => {
    const { ex } = realm({ who: { current: ADMIN } });
    let finish;
    const first = ex.checkedExport(() => new Promise(resolve => {
        ex._readErrors.add('sessions');
        finish = resolve;
    }));
    let started = false;
    await assert.rejects(ex.checkedExport(() => { started = true; }));
    assert.equal(started, false);
    finish();
    await assert.rejects(first, /sessions/);
    assert.equal(await ex.checkedExport(() => 'retry'), 'retry');
});

test('MV-C-38: attendance without a class counts only the owning teacher’s weeks', async () => {
    const data = DATA();
    data.sessions[0].data.classId = null;
    data.sessions.push(session('sa2', 'S003', 'teacherA', { weekNumber: 2 }));
    data.sessions.push(session('sb2', 'S002', 'teacherB', { weekNumber: 3 }));
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.equal(rows[0].sessions_expected, 2);
    assert.equal(rows[0].attendance_rate, 0.5);
});

test('MV-C-38: two teachers’ C01 classes have independent attendance denominators', async () => {
    const data = DATA();
    data.sessions.push(session('sb2', 'S002', 'teacherB', { weekNumber: 2 }));
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows.map((r) => [r.sessions_expected, r.attendance_rate]), [[1, 1], [2, 1]]);
});

test('MV-C-39: any single questionnaire wave supplies class, condition and both owner stamps', async () => {
    const data = DATA();
    data.sessions = [];
    data.questionnaires = ['T1', 'T2', 'T3'].map((tp, i) =>
        wave(tp, 'S00' + (i + 1), tp, 'teacherB', { classId: 'C02', condition: 'PAPER_SYMMETRIC' }));
    const { ex } = realm({ who: { current: ADMIN }, data });
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.equal(rows.length, 3);
    for (const r of rows) {
        assert.deepEqual([r.teacher_id, r.school_id, r.class_id, r.condition], ['TCH2', 'SCH2', 'C02', 'PAPER_SYM']);
    }
});

test('MV-C-29: no typed class leaves the three waves or either research paper export', async () => {
    const data = DATA();
    data.questionnaires.forEach((q) => { q.data.classId = 'Typed_Class'; });
    data.paper_micro_surveys = ['paper_Typed_Class_W3_S2', 'paper_C02_W2_S1', 'bad_Typed_Class'].map(
        (stationId, i) => ({ id: 'm' + i, data: { stationId, studentId: 'S001' } }));
    const { ex } = realm({ who: { current: ADMIN }, data });
    for (const fn of ['exportPretestSurveys', 'exportPosttestSurveys', 'exportDelayedSurveys']) {
        assert.equal(JSON.parse(await ex[fn]({ format: 'json' }))[0].class_id, null);
    }
    for (const file of [await ex.exportPaperMicroSurveys({ format: 'json' }), await ex.exportPaperMicroSurveysCSV()]) {
        assert.doesNotMatch(file, /Typed_Class/);
        assert.match(file, /W3_S2/);
        assert.match(file, /paper_C02_W2_S1/);
    }
});

test('MV-C-29 and MV-C-13: hub JSON and CSV share safe columns and teacher-specific duplicate counts', async () => {
    const data = DATA();
    data.questionnaires = ['teacherA', 'teacherB'].map((uid, i) =>
        wave('q' + i, 'P_11223344', 'T1', uid, { classId: 'Typed_Class', extra: 'private' }));
    Object.assign(data.paper_micro_surveys[0].data, { stationId: 'paper_Typed_Class_W4_S1', extra: 'private' });
    const { ctx, bundles } = hubRealm({ who: { current: ADMIN }, data });
    await ctx.exportDataJSON();
    const de = ctx.window.DataExport;
    const q = de.questionnairesToCSV(data.questionnaires.map((r) => r.data));
    const m = de.paperMicroSurveysToCSV(data.paper_micro_surveys.map((r) => r.data));
    const { questionnaires, paper_micro_surveys } = bundles[0];
    assert.doesNotMatch(JSON.stringify([questionnaires, paper_micro_surveys, q, m]), /teacherUid|Typed_Class|private/);
    assert.deepEqual(Object.keys(questionnaires[0]), q.split('\n')[0].split(','));
    assert.deepEqual(Object.keys(paper_micro_surveys[0]), m.split('\n')[0].split(','));
    assert.deepEqual(questionnaires.map((r) => r.duplicate_wave_count), [1, 1]);
    assert.match(paper_micro_surveys[0].station_id, /W4_S1$/);
    assert.match(m, /W4_S1/);
    assert.equal(paper_micro_surveys[0].speaking_amount, 3);
});

test('MV-C-36: an obsolete condition option cannot narrow or label the full batch', async () => {
    const { ex } = realm({ who: { current: ADMIN } });
    const files = await ex.exportAllTables({ format: 'json', conditionFilter: 'AR_ASYM' });
    assert.ok(Object.keys(files).some((f) => f.startsWith('MARSVET_paper_progress_')));
    for (const name of Object.keys(files)) assert.match(name, /_\d{4}-\d{2}-\d{2}\.json$/);
    const stations = Object.entries(files).find(([name]) => name.startsWith('MARSVET_stations_'));
    assert.deepEqual(JSON.parse(stations[1]).map((r) => r.condition), ['AR_ASYM', 'AR_SYM']);
});

for (const action of ['exportDataCSV', 'exportDataJSON']) {
    test('MV-C-37: ' + action + ' reports all failed collections before saving any file', async () => {
        const data = DATA();
        const failed = ['questionnaires', 'paper_micro_surveys', 'paperProgress', 'pseudonymised_ids'];
        if (action === 'exportDataJSON') failed.push('sessions', 'events');
        data.failNext = Object.fromEntries(failed.map((name) => [name, 1]));
        const { ctx, bundles, merged } = hubRealm({ who: { current: ADMIN }, data });
        const alerts = [];
        ctx.mvAlert = (message) => alerts.push(message);
        await ctx[action]();
        assert.equal(merged.length, 0, 'all reads must succeed before building either format');
        assert.equal(bundles.length, 0);
        assert.equal(alerts.length, 1);
        for (const name of failed) assert.ok(alerts[0].includes(name), name);
        // The events wait for the sessions, so with those refused they were never asked for.
        data.failNext = {};
        await ctx[action]();
        assert.equal(merged.length, 1, 'a successful retry can download');
    });
}

test('MV-C-37: a failed three-file export withholds the register and a retry starts clean', async () => {
    const data = DATA();
    data.failNext = { paper_micro_surveys: 1 };
    const { ctx, ex } = realm({ who: { current: TEACHER_A }, data });
    const saved = [];
    ctx.setTimeout = (fn, delay) => { if (delay < 60000) fn(); };
    ex.downloadFile = (_, name) => saved.push(name);
    ctx.MARSVET_downloadDiscontinuityRegister = () => saved.push('register');
    await assert.rejects(ex.downloadResearchExports(), /paper_micro_surveys/);
    assert.deepEqual(saved, []);
    await ex.downloadResearchExports();
    assert.equal(saved.length, 4);
});

test('MV-C-37: a denied admin list is a failed read even when the own document is readable', async () => {
    const { ex } = realm({ who: { current: ADMIN }, onGet(name) {
        if (name === 'teachers') throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    } });
    await assert.rejects(ex.downloadAllExports(), /teachers/);
});

test('MV-C-37: corrupt local data cannot be downloaded as a complete offline batch', async () => {
    const { ctx, ex } = realm({ who: { current: null } });
    ex.db = null;
    ctx.localStorage.getItem = (key) => key === 'marsvet_teams' ? '{broken' : null;
    await assert.rejects(ex.downloadAllExports(), /teams/);
});

for (const [action, failed] of [
    ['exportAnalysisDataset', ['sessions', 'events', 'paperProgress', 'paper_micro_surveys']],
    ['exportManipulationCheckDataset', ['questionnaires']],
    ['exportObserverCodingDataset', ['observer_codes']],
    ['downloadAllResearchTables', ['sessions', 'events', 'questionnaires', 'paper_micro_surveys', 'paperProgress',
        'teacherClasses', 'teacherConditions', 'teachers', 'teams']],
]) {
    for (const how of ['failed', 'cut off']) test('MV-C-37: ' + action + ' names ' + how + ' collections and saves nothing', async () => {
        const data = DATA();
        data[how === 'failed' ? 'failNext' : 'cut'] = Object.fromEntries(failed.map((name) => [name, how === 'failed' ? 1 : 0]));
        const { ctx, ex, db } = realm({ who: { current: ADMIN }, data });
        const alerts = [], saved = [];
        ctx.document.querySelectorAll = () => [];
        ctx.mvAlert = (message) => alerts.push(message);
        ctx.closeResearchExportPanel = () => {};
        ctx.setTimeout = (fn, delay) => { if (delay < 60000) fn(); };
        ctx.downloadFile = ex.downloadFile = (_, name) => saved.push(name);
        ctx.MARSVET_downloadDiscontinuityRegister = () => saved.push('register');
        vm.runInContext(DASH.slice(DASH.indexOf('let TD_LANG ='), DASH.indexOf('// The table joins')) +
            lift(DASH, 'function tdT(key, fallbackEn) {') +
            DASH.slice(DASH.indexOf('async function exportAnalysisDataset('), DASH.indexOf('// Load submissions on page load')), ctx);
        await ctx[action]('json');
        assert.deepEqual(saved, []);
        assert.equal(alerts.length, 1);
        // Cut off, the class lists never come, and the pins that are read after them are not asked for.
        const asked = failed.filter((name) => how === 'failed' || db.gets.some((g) => g.name === name));
        assert.ok(asked.length >= failed.length - 1);
        for (const name of asked) assert.ok(alerts[0].includes(name), alerts[0]);
    });
}

test('an administrator\'s files hold every teacher\'s paper logs; where the rules refuse that, the own alone, and the export says so', async () => {
    const data = DATA();
    const log = (uid, student) => ({ id: uid + '__C02', data: { teacherUid: uid, classId: 'C02', students: [student],
        weeks: { 1: { [student]: { att: true, s1: true, s2: true, grade: '15' } } } } });
    data.paperProgress.push(log('teacherB', 'S007'), log('admin1', 'S009'));
    const rowsOf = (rows) => rows.map((r) => [r.teacher_id, r.class_id, r.student_id]).sort();
    const every = [['TCH1', 'C02', 'S004'], ['TCH2', 'C02', 'S007'], [null, 'C02', 'S009']].sort();
    const refuse = (name, filters) => {
        if (name === 'paperProgress' && !filters.length) throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    };
    for (const [who, onGet, expected, own] of [[ADMIN, undefined, every, false],
        [ADMIN, refuse, [[null, 'C02', 'S009']], true], [TEACHER_B, undefined, [['TCH2', 'C02', 'S007']], false]]) {
        const { ex } = realm({ who: { current: who }, data, onGet });
        const [json, main] = await ex.checkedExport(async () => [await ex.exportPaperProgress({ format: 'json' }), await ex.exportAnalysisMain({ format: 'json' })]);
        assert.deepEqual(rowsOf(JSON.parse(json)), expected);
        assert.equal(!!ex.paperLogsRefused, own, 'said on the dashboard for an administrator alone');
        const attended = JSON.parse(main).filter((r) => r.attendance_source === 'paper').map((r) => r.student_id);
        assert.ok(attended.every((id) => expected.some((r) => r[2] === id)));

        const h = hubRealm({ who: { current: who }, data, onGet });
        const alerts = [];
        h.ctx.mvAlert = (message) => alerts.push(message);
        delete h.ctx.window.DataExport.flattenPaperProgress;   // the realm's stub, over the class's own
        await h.ctx.exportDataJSON();
        assert.equal(h.bundles.length, 1, 'the file is made either way');
        // Only an administrator may read the teachers' codes.
        assert.deepEqual(rowsOf(h.bundles[0].paper_progress).map((r) => r[0]), who === ADMIN ? expected.map((r) => r[0]) : [null]);
        assert.equal(/holds only the classes of your own account/.test(alerts[0]), own || who !== ADMIN);
    }
});

// ─── 12-13. The connection cut on the way ─────────────────────────────────

test('a connection cut between two pages of events gives no file, and the next click has them all', async () => {
    const data = DATA();
    for (let i = 0; i < 2100; i++) {
        data.events.push(event('evt' + String(i).padStart(5, '0'), 'sess_S001_1', 'teacherA', 'location_visit'));
    }
    const { ex } = realm({ who: { current: ADMIN }, data });
    data.cut = { events: 1 };
    await assert.rejects(ex.checkedExport(() => ex.exportAllTables({ format: 'csv' })), /Export read failed: events/,
        'the first page of 2,000 is not the whole collection');
    delete data.cut;
    const events = await ex.getEvents();
    assert.equal(events.length, 2104, 'the line back, all of them, less the one mid-erasure');
});

test('hub: with the connection cut the Admin Export names what it could not read and saves nothing', async () => {
    for (const [run, out] of [['exportDataCSV', 'merged'], ['exportDataJSON', 'bundles']]) {
        const data = DATA();
        data.cut = { events: 0, paperProgress: 0 };
        const h = hubRealm({ who: { current: ADMIN }, data });
        const alerts = [];
        h.ctx.mvAlert = (message) => alerts.push(message);
        await h.ctx[run]();
        assert.deepEqual(h[out], [], run);
        assert.equal(alerts.length, 1);
        assert.match(alerts[0], /^Export stopped\. No file was saved\. Could not read events, paperProgress\.\n\nCheck the connection\. /);
        delete data.cut;
        await h.ctx[run]();
        assert.equal(h[out].length, 1, 'the line back, the same click exports');
        assert.equal(tally(h.db.gets).sessions, 1, 'and what the server had answered is not read again');
    }
});
