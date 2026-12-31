/**
 * Every composite index the shipped app needs is declared.
 *
 * Firestore serves a query that filters on one field and orders (or ranges)
 * on another only from a composite index whose fields are the equality
 * fields followed by the ordered field, in the query's direction. Without it
 * the query fails with "The query requires an index". The emulators do not
 * enforce indexes, so a missing one passes every suite here and fails only on
 * a real project. Three that are easy to miss:
 *
 *   - getEventsForSession (firebase-service.js) reads `events` where
 *     sessionId == (and teacherUid ==, via _scopedCollection, for a non-admin
 *     teacher) ordered by timestamp DESC, so it needs the DESCENDING pair as
 *     well as the ASCENDING one; without it the LA Dashboard's per-session
 *     event lists come back empty. The same firestore.indexes.json is
 *     deployed to the ar-vet-px project.
 *   - a teacher's date-ranged research export (research-analytics-export.js
 *     getSessions -> _readResearchCollection: teacherUid ==, a startTime
 *     range, orderBy startTime, then documentId) needs sessions (teacherUid
 *     ASC, startTime ASC) as well as the DESC twin.
 *
 * They are declared: events (sessionId ASC, timestamp DESC), events
 * (teacherUid ASC, sessionId ASC, timestamp DESC) and sessions (teacherUid
 * ASC, startTime ASC). The read cost the indexes unlock is bounded separately
 * (la-dashboard-read-bound.test.mjs).
 *
 * The test file is the audit, kept: SITES lists every ordered, ranged or
 * array-contains Firestore query in the shipped app (ar-app/, vendor
 * excluded), with the file it is in and each composite shape it issues
 * (equality fields, then the ordered field and direction; documentId
 * ordering is implicit in every index and is left out). Each shape must be
 * served by a declared index, and a census counts the .orderBy( calls and the
 * inequality/array-contains .where( calls in every app file against the
 * calls SITES accounts for, so a query shipped tomorrow without its entry
 * here, and therefore without its index, fails CI instead of production.
 * Equality-only queries need no composite index (Firestore merges the
 * single-field ones) and are not listed.
 *
 * Mutation: delete any one of the three indexes and case 1 or 2 fails;
 * add an .orderBy( to any app file and case 4 fails.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, isInlinedPageScript, repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);
const INDEXES = JSON.parse(read('firestore.indexes.json')).indexes;

/** Comments quote old queries; the census must count code only. */
const code = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');

const ASC = 'ASCENDING';
const DESC = 'DESCENDING';

/**
 * Every ordered, ranged or array-contains query site in ar-app/.
 * `site` is the signature of the function the query is built in, `calls`
 * the census of that body, `shapes` the composite shapes it can issue
 * (scoped and admin variants alike), `injected` the fields a helper adds
 * outside the body (teacherUid, from the read scope).
 */
const SITES = [
    // ── ar-app/analytics/firebase-service.js ──────────────────────────────
    { file: 'ar-app/analytics/firebase-service.js', site: 'onSessionsUpdate(callback) {',
        calls: { orderBy: 1 }, injected: ['teacherUid'],
        shapes: [{ collection: 'sessions', eq: ['teacherUid'], order: ['savedAt', DESC] }] },
    { file: 'ar-app/analytics/firebase-service.js', site: 'onEventsUpdate(callback, sessionId = null) {',
        calls: { orderBy: 1 }, injected: ['teacherUid'],
        shapes: [
            { collection: 'events', eq: ['teacherUid'], order: ['savedAt', DESC] },
            { collection: 'events', eq: ['teacherUid', 'sessionId'], order: ['savedAt', DESC] },
            { collection: 'events', eq: ['sessionId'], order: ['savedAt', DESC] },
        ] },
    { file: 'ar-app/analytics/firebase-service.js', site: 'async getSessionsBySpecialization(specialization) {',
        calls: { orderBy: 1 }, injected: ['teacherUid'],
        shapes: [
            { collection: 'sessions', eq: ['specialization'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'specialization'], order: ['startTime', DESC] },
        ] },
    { file: 'ar-app/analytics/firebase-service.js', site: 'async getAllSessionsWithEvents(limit = 500, opts = {}) {',
        calls: { orderBy: 3 }, injected: ['teacherUid', 'classId'],
        shapes: [
            { collection: 'sessions', eq: ['teacherUid'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'classId'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['className'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'className'], order: ['startTime', DESC] },
        ] },
    // `own` is _ownSessions(classId): both fields come from there.
    { file: 'ar-app/analytics/firebase-service.js', site: 'async getEarlierSessions(classId = null, limit = 2000) {',
        calls: { orderBy: 1, range: 2 }, injected: ['teacherUid', 'classId'],
        shapes: [
            { collection: 'sessions', eq: ['teacherUid', 'classId'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid'], order: ['startTime', DESC] },
        ] },
    // `base` is subscribeToAllSessions's _scopedCollection('sessions').
    { file: 'ar-app/analytics/firebase-service.js', site: '_attachSessionsSnapshot(base, onChange, limit) {',
        calls: { orderBy: 1 }, injected: ['teacherUid'],
        shapes: [{ collection: 'sessions', eq: ['teacherUid'], order: ['startTime', DESC] }] },
    { file: 'ar-app/analytics/firebase-service.js', site: 'async getSessionsByTeam(teamName) {',
        calls: { orderBy: 1 }, injected: ['teacherUid'],
        shapes: [
            { collection: 'sessions', eq: ['teamName'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'teamName'], order: ['startTime', DESC] },
        ] },
    // `base` is the query of the window it goes on from.
    { file: 'ar-app/analytics/firebase-service.js',
        site: "async _olderSessions(base, snap, limit, className = '') {",
        calls: { orderBy: 1, range: 1 }, injected: ['teacherUid', 'className', 'classId'],
        shapes: [
            { collection: 'sessions', eq: ['teacherUid'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'classId'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['className'], order: ['startTime', DESC] },
            { collection: 'sessions', eq: ['teacherUid', 'className'], order: ['startTime', DESC] },
        ] },
    { file: 'ar-app/analytics/firebase-service.js',
        site: 'async _readSessionEvents(sessionId, { limit = EVENTS_PER_SESSION_LIMIT, since = null, sinceInclusive = false, before = null } = {}) {',
        calls: { orderBy: 4, range: 3 }, injected: ['teacherUid'],
        shapes: [
            // newest-first (getEventsForSession, a bulk read's first page),
            // and `before` (the page before the oldest held), the same index
            { collection: 'events', eq: ['sessionId'], order: ['timestamp', DESC] },
            { collection: 'events', eq: ['teacherUid', 'sessionId'], order: ['timestamp', DESC] },
            // `since` (a changed session's later visits; `>` normally, `>=`
            // after a read that filled its page: the same index)
            { collection: 'events', eq: ['sessionId'], order: ['timestamp', ASC] },
            { collection: 'events', eq: ['teacherUid', 'sessionId'], order: ['timestamp', ASC] },
        ] },

    // ── ar-app/analytics/research-analytics-export.js ─────────────────────
    // teacherUid comes from _readResearchCollection's _scopedCollection.
    { file: 'ar-app/analytics/research-analytics-export.js', site: 'async getSessions(options = {}) {',
        calls: { orderBy: 1, range: 2 }, injected: ['teacherUid'],
        shapes: [{ collection: 'sessions', eq: ['teacherUid'], order: ['startTime', ASC] }] },
    { file: 'ar-app/analytics/research-analytics-export.js', site: 'async getEvents(dateRange = null) {',
        calls: { orderBy: 1, range: 2 }, injected: ['teacherUid'],
        shapes: [{ collection: 'events', eq: ['teacherUid'], order: ['timestamp', ASC] }] },
    // orderBy(documentId) only: implicit in every index, so teacherUid ==
    // alone is served by its single-field index.
    { file: 'ar-app/analytics/research-analytics-export.js', site: 'async _readResearchCollection(name, applyRange) {',
        calls: { orderBy: 1 }, shapes: [] },
    // The newest event, and the events saved since the last export (by their
    // timestamp where they have no savedAt).
    { file: 'ar-app/analytics/events-copy.js', site: 'async function readOnce({ uid, admin, events, sessions }, progress) {',
        calls: { orderBy: 1 }, shapes: [] },
    { file: 'ar-app/analytics/events-copy.js', site: 'async function openCopy({ uid, admin, events, sessions }, progress) {',
        calls: { orderBy: 2, range: 1 }, injected: ['teacherUid'],
        shapes: [{ collection: 'events', eq: ['teacherUid'], order: ['savedAt', DESC] },
            { collection: 'events', eq: ['teacherUid'], order: ['timestamp', DESC] }] },

    // ── ar-app/analytics/data-export.js ───────────────────────────────────
    { file: 'ar-app/analytics/data-export.js', site: 'async getEvents(dateRange = null, groupIds = null) {',
        calls: { orderBy: 1, range: 2 }, injected: ['teacherUid'],
        shapes: [{ collection: 'events', eq: ['teacherUid'], order: ['timestamp', DESC] }] },

    // ── ar-app/teacher-dashboard/dashboard.js ─────────────────────────────
    // The events feed asks as attention-queue.js does; the newest 100 without it.
    { file: 'ar-app/teacher-dashboard/dashboard.js', site: 'setupRealtimeListeners() {',
        calls: { orderBy: 1, range: 1 },
        shapes: [
            { collection: 'events', eq: ['teacherUid'], order: ['timestamp', ASC] },
            { collection: 'events', eq: ['teacherUid'], order: ['timestamp', DESC] },
        ] },
    { file: 'ar-app/teacher-dashboard/dashboard.js', site: 'async _initClassSession() {',
        calls: { orderBy: 1 },
        shapes: [{ collection: 'classSessions', eq: ['teacherId', 'state'], order: ['startTime', DESC] }] },
    { file: 'ar-app/teacher-dashboard/dashboard.js', site: '_watchForNextLesson() {',
        calls: { orderBy: 1 },
        shapes: [{ collection: 'classSessions', eq: ['teacherId', 'state'], order: ['startTime', DESC] }] },
    // The hints of the lesson to the chosen team, on the student app's index.
    { file: 'ar-app/teacher-dashboard/dashboard.js', site: 'async _readHintsSent(groupId) {',
        calls: { range: 1 },
        shapes: [{ collection: 'hints', eq: ['teamId'], order: ['createdAt', ASC] }] },
    // The class's newest ended lesson (state == 'ended'), on the same index.
    { file: 'ar-app/teacher-dashboard/dashboard.js', site: 'async _restoreEndedView() {',
        calls: { orderBy: 1 },
        shapes: [{ collection: 'classSessions', eq: ['teacherId', 'state'], order: ['startTime', DESC] }] },

    // ── ar-app/teacher-dashboard/attention-queue.js ───────────────────────
    // client_errors and the events feed: each teacherUid == plus a
    // timestamp range.
    { file: 'ar-app/teacher-dashboard/attention-queue.js', site: 'function subscribeAll() {',
        calls: { range: 2 },
        shapes: [
            { collection: 'client_errors', eq: ['teacherUid'], order: ['timestamp', ASC] },
            { collection: 'events', eq: ['teacherUid'], order: ['timestamp', ASC] },
        ] },

    // ── ar-app/hub.html ───────────────────────────────────────────────────
    { file: 'ar-app/hub.html', site: 'async function loadActiveSession() {',
        calls: { orderBy: 1 },
        shapes: [{ collection: 'classSessions', eq: ['teacherId', 'state'], order: ['startTime', DESC] }] },
    { file: 'ar-app/hub.html', site: 'function watchForNextLesson() {',
        calls: { orderBy: 1 },
        shapes: [{ collection: 'classSessions', eq: ['teacherId', 'state'], order: ['startTime', DESC] }] },
    // Grading reads the sessions saved since its last load, and the newest one.
    { file: 'ar-app/hub.html', site: 'async function mcLoadPendingSubmissions() {',
        calls: { orderBy: 2, range: 1 },
        shapes: [{ collection: 'sessions', eq: ['teacherUid'], order: ['savedAt', DESC] }] },
    // array-contains with nothing else: single-field. The unclaimed students
    // are asked for while recently seen: teacherUids == [] and a lastSeen range.
    { file: 'ar-app/hub.html', site: '_queries(db, uid) {', calls: { range: 2 },
        shapes: [{ collection: 'students', eq: ['teacherUids'], order: ['lastSeen', ASC] }] },
    // remove() matches the roster client-side: array-contains next to the
    // teams owner filter would need a composite index.

    // ── ar-app/app.js ─────────────────────────────────────────────────────
    { file: 'ar-app/app.js', site: '_armRosterWatch(email) {', calls: { range: 1 }, shapes: [] },
    { file: 'ar-app/student-progress.html', site: 'async function leaveCorrectedPaperArm() {', calls: { range: 1 }, shapes: [] },
    { file: 'ar-app/app.js', site: 'async _healTeamIdFromRoster() {', calls: { range: 1 }, shapes: [] },
    // The teacher -> team channels, bounded to today (hints, nudges;
    // interventions while no scaffolding override is cached).
    { file: 'ar-app/app.js', site: '_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {',
        calls: { range: 1 },
        shapes: ['hints', 'nudges', 'interventions'].map((collection) =>
            ({ collection, eq: ['teamId'], order: ['createdAt', ASC] })) },
];

/**
 * Does `index` serve `shape`? Its fields (bar a trailing __name__) must be the
 * shape's equality fields, in any order, then the ordered field with the same
 * direction — no more, no fewer: an extra field between them changes the
 * order ties are broken in, so Firestore will not use it.
 */
function serves(index, shape) {
    if (index.collectionGroup !== shape.collection || index.queryScope !== 'COLLECTION') return false;
    const fields = index.fields.filter((f) => f.fieldPath !== '__name__');
    if (fields.length !== shape.eq.length + 1) return false;
    const prefix = fields.slice(0, shape.eq.length).map((f) => f.fieldPath).sort();
    if (prefix.join(',') !== [...shape.eq].sort().join(',')) return false;
    const last = fields[shape.eq.length];
    return last.fieldPath === shape.order[0] && last.order === shape.order[1];
}
const served = (shape) => INDEXES.some((index) => serves(index, shape));
const label = (s) => `${s.collection} (${s.eq.join(', ')} ; ${s.order.join(' ')})`;

/** A function body, brace-matched from its signature, strings and comments aware. */
function lift(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, `missing: ${sig}`);
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${sig} braces did not balance`);
    return src.slice(at, i + 1);
}

const ORDER_RE = /\.orderBy\(/g;
const RANGE_RE = /\.where\([^,]+,\s*'(<|<=|>|>=|!=|not-in|array-contains|array-contains-any)'/g;
const census = (src) => ({
    orderBy: (code(src).match(ORDER_RE) || []).length,
    range: (code(src).match(RANGE_RE) || []).length,
});

test('case 1: the LA Dashboard\'s newest-first per-session read has both its indexes', () => {
    for (const shape of [
        { collection: 'events', eq: ['sessionId'], order: ['timestamp', DESC] },
        { collection: 'events', eq: ['teacherUid', 'sessionId'], order: ['timestamp', DESC] },
    ]) assert.ok(served(shape), `firestore.indexes.json has no index for ${label(shape)}`);
});

test('case 2: a teacher\'s date-ranged research export has its sessions index', () => {
    const shape = { collection: 'sessions', eq: ['teacherUid'], order: ['startTime', ASC] };
    assert.ok(served(shape), `firestore.indexes.json has no index for ${label(shape)}`);
});

test('case 2b: a teacher\'s sessions of one class, by its id, have their index', () => {
    // Every teacher's first class is C01, so the read names the teacher too.
    const shape = { collection: 'sessions', eq: ['teacherUid', 'classId'], order: ['startTime', DESC] };
    assert.ok(served(shape), `firestore.indexes.json has no index for ${label(shape)}`);
});

test('case 3: every composite shape the shipped app issues has an index serving it', () => {
    const missing = SITES.flatMap((s) => s.shapes.filter((shape) => !served(shape))
        .map((shape) => `${s.file} ${s.site} -> ${label(shape)}`));
    assert.deepEqual(missing, [], 'queries with no index (they fail on a real project, never on the emulators)');
});

test('case 4: SITES is every ordered, ranged or array-contains query in ar-app/', () => {
    // Re-derive the census from the tree, then compare per file with what
    // SITES accounts for. A new query anywhere shows up as a count that no
    // entry explains: add its site and shapes here, and its index to
    // firestore.indexes.json if case 3 then fails.
    const actual = {};
    (function walk(dir) {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (name === 'vendor' || name === 'node_modules') continue;
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(js|mjs|html)$/.test(name) && !isInlinedPageScript(p)) {
                const c = census(readSource(p, 'utf8'));
                if (c.orderBy || c.range) actual[relative(repo, p).replace(/\\/g, '/')] = c;
            }
        }
    })(resolve(repo, 'ar-app'));

    const listed = {};
    for (const s of SITES) {
        const t = (listed[s.file] ??= { orderBy: 0, range: 0 });
        t.orderBy += s.calls.orderBy || 0;
        t.range += s.calls.range || 0;
    }
    assert.deepEqual(actual, listed, 'per-file query census (actual vs listed in SITES)');
});

test('case 5: each listed site is where its file builds the query', () => {
    // The census per body, and every field a shape names (bar the ones a
    // scope helper injects) quoted in that body — so an entry cannot drift to
    // a function that no longer runs the query it describes.
    for (const s of SITES) {
        const body = lift(read(s.file), s.site);
        const c = census(body);
        assert.equal(c.orderBy, s.calls.orderBy || 0, `${s.file} ${s.site}: .orderBy( calls`);
        assert.equal(c.range, s.calls.range || 0, `${s.file} ${s.site}: range/array-contains .where( calls`);
        const fields = new Set(s.shapes.flatMap((shape) => [...shape.eq, shape.order[0]]));
        for (const f of fields) {
            if ((s.injected || []).includes(f)) continue;
            assert.ok(body.includes(`'${f}'`), `${s.file} ${s.site} no longer names '${f}'`);
        }
    }
});

test('case 6: the serving check refuses a wrong direction and an extra field', () => {
    const shape = { collection: 'events', eq: ['sessionId'], order: ['timestamp', DESC] };
    const idx = (fields) => ({ collectionGroup: 'events', queryScope: 'COLLECTION',
        fields: fields.map(([fieldPath, order]) => ({ fieldPath, order })) });
    assert.equal(serves(idx([['sessionId', ASC], ['timestamp', ASC]]), shape), false, 'direction matters');
    assert.equal(serves(idx([['sessionId', ASC], ['eventType', ASC], ['timestamp', DESC]]), shape), false,
        'an extra field in between does not serve');
    assert.equal(serves(idx([['sessionId', ASC], ['timestamp', DESC]]), shape), true);
    assert.equal(serves(idx([['sessionId', ASC], ['timestamp', DESC], ['__name__', ASC]]), shape), true,
        'a trailing __name__ ASC is the implicit tiebreak');
});
