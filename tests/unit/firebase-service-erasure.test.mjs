/**
 * `firebase-service.js` is the module all the research reads
 * share, and it filtered none of them.
 *
 * The fix wired the consumers: dashboard.js, leaderboard-system.js, hub.html's
 * grading and export reads. But `leaderboard-system.js` has THREE data
 * sources, and only two of them are its own queries. The third is
 *
 *     window.FirebaseService.getAllSessionsWithEvents(500)
 *
 * which hands back plain objects already mapped out of the snapshot — so the
 * filter the fix added to the two local queries never saw them. The same method
 * feeds `analytics/teacher-dashboard.html`, and `subscribeToAllSessions`
 * drives that dashboard live.
 *
 * Both `sessions` and `events` are in the erasure cascade. So for the seven
 * days between MARK and PURGE, a withdrawn learner's sessions and events kept
 * arriving in the leaderboard on hub.html and student-progress.html, in the LA
 * dashboard's tables, and in the research tables built from them.
 *
 * How it was found: enumerate every file that queries an erasure-tagged
 * collection, subtract the files that call `MarsErasure`, and read what is
 * left. `firebase-service.js` was in the difference, and it is loaded by five
 * pages and has live callers.
 *
 * The guard goes in `_visibleDocs`, one method every read routes through,
 * because filtering per consumer is what left the hole in the first place.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const FS_SRC = read('ar-app/analytics/firebase-service.js');
const CASCADE = read('scripts/process-deletion-requests.mjs');

/** Code only — the doc comments quote the reads the fix is about. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a method out of the source, skipping strings AND comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    // When the signature ends with the body's opening brace, match from THAT
    // brace — a default-object parameter (`opts = {}`) would otherwise be the
    // first `{` found and the "body" would be two characters long.
    const open = signature.endsWith('{')
        ? start + signature.length - 1
        : src.indexOf('{', start);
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

/** The real shared predicate, loaded the way a page loads it. */
function loadFilter() {
    const win = {};
    // eslint-disable-next-line no-new-func
    new Function('window', 'module', 'console', read('ar-app/analytics/erasure-filter.js'))(
        win, undefined, console);
    return win.MarsErasure;
}

/** The real _visibleDocs, on an object that stands in for the service. */
function makeService({ window: win = { MarsErasure: loadFilter() } } = {}) {
    const errors = [];
    // _visibleDocs now also drops the e2e suite's probe docs via the static
    // _isE2eProbe — lift the real predicate so the stand-in class carries it
    // (the erasure fixtures have no reserved names, so they all pass it).
    // eslint-disable-next-line no-new-func
    const probeHost = new Function(
        `return { ${lift(FS_SRC, 'static _isE2eProbe(v) {').replace('static ', '')} };`)();
    // eslint-disable-next-line no-new-func
    const factory = new Function('window', 'console', 'FirebaseService',
        `return { ${lift(FS_SRC, '_visibleDocs(snapshot) {')} };`);
    return {
        svc: factory(win, { error: (...a) => errors.push(a), warn() {} }, probeHost),
        errors,
    };
}

const doc = (id, data) => ({ id, data: () => data, get: (k) => data[k] });
const ERASING = { _erasurePending: true, purgeAfter: '2026-05-08T00:00:00.000Z' };

// ─── The premise ──────────────────────────────────────────────────────────

test('sessions and events really are erasure-tagged', () => {
    for (const name of ['sessions', 'events']) {
        assert.match(CASCADE, new RegExp(`collection: '${name}',`),
            `${name} must be in the cascade for this guard to be needed`);
    }
});

test('the leaderboard really does source through this module', () => {
    // The reason a per-consumer filter was not enough. If the leaderboard's
    // getAllSessionsWithEvents call ever goes away the finding changes shape, and
    // the assertion should be revisited rather than deleted.
    const lb = code(read('ar-app/js/leaderboard-system.js'));
    assert.match(lb, /window\.FirebaseService\.getAllSessionsWithEvents\(\s*500, \{ className: this\.className \|\| undefined \}\)/,
        'leaderboard-system.js takes its third data source from here');
    const td = code(read('ar-app/analytics/teacher-dashboard.html'));
    assert.match(td, /window\.FirebaseService\.subscribeToAllSessions\(/,
        'the LA dashboard drives itself from here');
});

// ─── The rule, structurally ───────────────────────────────────────────────

/** The methods that read an erasure-tagged collection. */
const TAGGED_READERS = [
    'onSessionsUpdate(callback) {',
    'onEventsUpdate(callback, sessionId = null) {',
    'onActiveSessionsUpdate(callback) {',
    'getSessionsBySpecialization(specialization) {',
    'getAllSessionsWithEvents(limit = 500, opts = {}) {',
    '_attachSessionsSnapshot(base, onChange, limit) {',
    'getSessionsByTeam(teamName) {',
    // getEventsForSession wraps _readSessionEvents (it only adds the catch); the
    // bulk reads call it directly, so the read and its guard live here.
    '_readSessionEvents(sessionId, { limit = EVENTS_PER_SESSION_LIMIT, since = null, sinceInclusive = false, before = null } = {}) {',
    'getAggregatedStats() {',
];

test('no read of sessions or events walks a raw snapshot', () => {
    // Per method, not per file: the two `teachers` reads legitimately take
    // `snapshot.docs` — that collection is NOT in the cascade, and filtering
    // it would be a claim that it is.
    for (const sig of TAGGED_READERS) {
        const body = code(lift(FS_SRC, sig));
        assert.match(body, /this\._visibleDocs\(/,
            `${sig} reads a tagged collection and must go through the guard`);
        for (const raw of [/\.docs\b/, /\bsnapshot\.forEach\(/]) {
            assert.ok(!raw.test(body),
                `${sig} still names ${raw} directly — that read is unfiltered`);
        }
    }
    assert.ok(!/collection: 'teachers'/.test(CASCADE),
        'the unguarded reads are teachers reads, and teachers is not tagged');
});

test('that method list is every tagged reader, not a subset', () => {
    // A tenth read added tomorrow must not slip past by being absent from the
    // list above. Every scoped query over a tagged collection has to land
    // inside one of the listed bodies.
    // subscribeToAllSessions holds a scoped query but materialises nothing —
    // it hands the query to _attachSessionsSnapshot, which guards. Listing it
    // here and NOT in TAGGED_READERS is the distinction: own the query, or own
    // the read, and only the read needs the filter.
    const bodies = [...TAGGED_READERS, 'subscribeToAllSessions(onChange, limit = 500) {']
        .map(sig => lift(FS_SRC, sig));
    for (const name of ['sessions', 'events']) {
        const needle = `_scopedCollection('${name}')`;
        const total = (FS_SRC.split(needle).length - 1);
        const covered = bodies.reduce((n, b) => n + (b.split(needle).length - 1), 0);
        assert.equal(covered, total,
            `${total - covered} scoped ${name} quer(ies) live outside the guarded methods`);
        assert.ok(total > 0, `the premise: something must query ${name}`);
    }
});

test('every sessions/events read routes through the guard', () => {
    const body = code(FS_SRC);
    // One guarded read per tagged reader, plus one: getAllSessionsWithEvents
    // reads twice — the class-scoped query and its unscoped fallback (taken
    // when the composite index is missing) each route through the guard.
    const calls = body.match(/this\._visibleDocs\(/g) || [];
    assert.equal(calls.length, TAGGED_READERS.length + 1,
        `expected ${TAGGED_READERS.length + 1} guarded reads, found ${calls.length}`);
});

test('the predicate is not re-implemented here', () => {
    assert.ok(!FS_SRC.includes('_erasurePending'),
        'firebase-service.js must go through MarsErasure, not name the field');
});

// ─── The rule, behaviourally ──────────────────────────────────────────────

test('a withdrawn learner\'s docs do not come back', () => {
    const { svc } = makeService();
    const docs = [
        doc('s1', { sessionId: 'S1', teamName: 'Alpha' }),
        doc('s2', Object.assign({ sessionId: 'S2', teamName: 'Beta' }, ERASING)),
        doc('s3', { sessionId: 'S3', teamName: 'Gamma' }),
    ];
    assert.deepEqual(svc._visibleDocs({ docs }).map(d => d.id), ['s1', 's3']);
});

test('untagged docs are all returned — the filter is not a mute', () => {
    const { svc } = makeService();
    const docs = [
        doc('s1', { sessionId: 'S1' }),
        doc('s2', { sessionId: 'S2', _erasurePending: false }),
    ];
    assert.deepEqual(svc._visibleDocs({ docs }).map(d => d.id), ['s1', 's2']);
});

test('a snapshot with no docs is not a crash', () => {
    const { svc } = makeService();
    assert.deepEqual(svc._visibleDocs(undefined), []);
    assert.deepEqual(svc._visibleDocs({}), []);
});

test('a missing filter returns nothing, loudly', () => {
    const { svc, errors } = makeService({ window: {} });
    assert.deepEqual(svc._visibleDocs({ docs: [doc('s1', { sessionId: 'S1' })] }), [],
        'fail closed, not open');
    assert.ok(errors.some(a => String(a[0]).includes('MarsErasure missing')),
        'a silent empty dashboard is undebuggable');
});

// ─── The ordering the fail-closed guard depends on ────────────────────────

test('every page loading firebase-service loads the filter first', () => {
    // Five pages, three of them student-facing. The invariant is per page, not
    // a list of the pages that happened to be checked — a stale exception list
    // is what let the LA dashboard load the filter AFTER the module using it.
    const pages = [
        ['ar-app/hub.html', 'analytics/'],
        ['ar-app/index.html', 'analytics/'],
        ['ar-app/scene-viewer.html', 'analytics/'],
        ['ar-app/analytics/teacher-dashboard.html', ''],
    ];
    for (const [page, prefix] of pages) {
        const src = read(page);
        const svcAt = src.indexOf(`<script src="${prefix}firebase-service.js"`);
        assert.notEqual(svcAt, -1, `${page} must load firebase-service.js`);
        const filterAt = src.indexOf(`<script src="${prefix}erasure-filter.js"></script>`);
        assert.notEqual(filterAt, -1, `${page} must load erasure-filter.js`);
        assert.ok(filterAt < svcAt,
            `${page} must load the filter BEFORE firebase-service.js`);
    }
});

test('that page list is every page, not a subset', () => {
    // The list above rots the moment a sixth page loads the module. Derive the
    // real set from the pages themselves and compare.
    const pages = ['ar-app/hub.html', 'ar-app/index.html', 'ar-app/scene-viewer.html',
                   'ar-app/student-progress.html', 'ar-app/paper-survey.html',
                   'ar-app/research-questionnaire.html', 'ar-app/student-login.html',
                   'ar-app/teacher-login.html', 'ar-app/teacher-dashboard/index.html',
                   'ar-app/analytics/teacher-dashboard.html'];
    const loaders = pages.filter(p => /<script src="[^"]*firebase-service\.js"/.test(read(p)));
    assert.deepEqual(loaders.sort(), [
        'ar-app/analytics/teacher-dashboard.html',
        'ar-app/hub.html',
        'ar-app/index.html',
        'ar-app/scene-viewer.html',
    ], 'a page started loading firebase-service.js — add it to the ordering check');
});
