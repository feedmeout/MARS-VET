/**
 * One export click reads each Firestore collection once.
 *
 * The project runs on the Spark plan: 50,000 document reads a day, and when
 * they run out every class is locked out until 10:00 Athens time. One
 * research export click could spend much of that, because every table
 * builder fetched its own inputs:
 *
 *   - research-analytics-export.js. One "Download all tables"
 *     (exportAllTables) paged through `sessions` 7 times, `events` 4 times,
 *     the questionnaire waves 10 times (T1 3, T2 4, T3 3), the teachers list
 *     4 times, paper_micro_surveys twice and paperProgress twice (three
 *     times for a teacher, plus her own teacher doc three times). The
 *     dashboard's analysis pair (exportAnalysisMain then
 *     exportAnalysisLongitudinal) read sessions 4 times and events twice.
 *   - hub.html Admin Export. Each button already read each collection once,
 *     but Export CSV and Export JSON read the same six collections whole, so
 *     taking both formats (or a double-click; the buttons have no busy
 *     state) read all of them twice.
 *
 * FIXED by remembering each read for a minute after it lands (and for the
 * whole of an exportAllTables batch): ResearchAnalyticsExport#_memoRead and
 * hub.html adminExportRead. The DOCUMENTS are shared, never rows, so every
 * caller still runs MarsErasure.keep() and its own filters over them.
 *
 * What this file pins, against the real module and the real hub functions
 * run over a fake Firestore that counts every .get() and enforces the
 * owner-or-admin read rule:
 *   1-2. a batch reads each collection once, as an admin and as a teacher
 *        (whose refused teachers list and own teacher doc are asked once);
 *   3.   the batch is byte-identical to the same batch with every read
 *        uncached, and a doc mid-erasure stays out of every table;
 *   4.   the dashboard's analysis pair reads each collection once;
 *   5.   another account, another scope (teacher, admin, the same uid made
 *        admin) or another date range never gets a cached read;
 *   6.   within the minute a second click reuses the read; after it, the
 *        next click reads fresh data;
 *   7.   a batch that outlasts the minute still reads each collection once;
 *   8.   a failed read is retried, a rules refusal is not;
 *   9.   static: callers share documents, never rows, and the key carries
 *        the signed-in account;
 *   10-11. the hub's Export CSV then Export JSON read each collection once,
 *        a teacher is never served the admin's read, and a minute later the
 *        hub reads fresh data.
 *
 * Fails against the unmodified tree: 9 of 11 (cases 3 and 5 hold there,
 * since nothing was shared, and stay as guards on the cache).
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
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');
const HUB = read('ar-app/hub.html');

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
    const snap = (rows) => {
        const docs = rows.map((r) => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)),
            get: (field) => r.data[field] }));
        return { empty: docs.length === 0, size: docs.length, docs, forEach: (fn) => docs.forEach(fn) };
    };
    function query(name, filters) {
        const api = {
            where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
            orderBy: () => api,
            limit: () => api,
            startAfter: () => ({ get: async () => snap([]) }),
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
            get: async () => {
                gets.push({ name, filters });
                await onGet(name, filters);
                if (data.failNext && data.failNext[name]) {
                    data.failNext[name]--;
                    throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
                }
                if (!allowed(name, filters)) throw refuse();
                return snap((data[name] || []).filter((r) => filters.every((c) => match(r.data, c))));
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
    vm.createContext(ctx);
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

const ONCE_AS_ADMIN = {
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
function hubRealm({ who, data = DATA() }) {
    const db = fakeDb(data, () => who.current);
    const merged = [];
    const bundles = [];
    const filterShim = { window: {} };
    new Function('window', 'module', 'console', 'globalThis', ERASURE)(  // eslint-disable-line no-new-func
        filterShim.window, undefined, console, filterShim.window);
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        db,
        firebase: { auth: () => ({ currentUser: who.current ? { uid: who.current.uid } : null }) },
        setTimeout: () => 0,
        mvAlert() {},
        hubT: (key, fallback) => fallback,
        Blob: class { constructor(parts) { bundles.push(JSON.parse(parts.join(''))); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        document: { createElement: () => ({ click() {} }) },
        __skew: 0,
    };
    ctx.window = {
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
    vm.createContext(ctx);
    vm.runInContext('(() => { const now = Date.now; Date.now = () => now() + globalThis.__skew; })();', ctx);
    const consts = HUB.match(/const ADMIN_EXPORT_READ_TTL_MS = [^\n]+\n\s*const adminExportReads = new Map\(\);/);
    assert.ok(consts, 'the Admin Export read memo must exist');
    vm.runInContext([
        consts[0],
        lift(HUB, 'function adminExportRead(query, read) {'),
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
    paperProgress: 1, pseudonymised_ids: 1 };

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
    assert.ok(!h.bundles[0].questionnaires.some((q) => q.studentId === 'S003'));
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
