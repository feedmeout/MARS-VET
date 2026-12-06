/**
 * The teacher attention queue read three erasure-tagged
 * collections and filtered none of them.
 *
 * The right-to-erasure processor runs MARK, then waits seven days, then
 * PURGE. For those seven days the docs are still in Firestore and still
 * answer queries; one fix built the shared predicate and another wired the
 * dashboard, the leaderboard and hub.html's grading/export reads so they
 * skip them. attention-queue.js was missed, and it is loaded by BOTH
 * teacher-facing pages:
 *
 *   help-requests      -> the student's own free text, on the rail
 *   pendingSubmissions -> the Recorder's submitted text
 *   events             -> keeps driving the team-stuck signal
 *
 * So a learner who withdrew was still visible to their teacher — by
 * pseudonym, with whatever they typed when they were stuck — for a week
 * after the request was honoured everywhere else.
 *
 * Half of the leak was self-inflicted: help-requests only became erasure-tagged
 * when the cascade gained it. The events half predates that.
 *
 * The fix is one guard at each of the module's four snapshot handlers, three
 * of which are erasure-tagged and one (client_errors) which is not — the rule
 * is "every read is filtered" precisely so it cannot rot when the cascade
 * grows again.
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
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const CASCADE = read('scripts/process-deletion-requests.mjs');

/** Code only — the doc comments name the collections the fix is about. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Brace-match a function out of the source, skipping strings AND comments.
 * Never a fixed-size window: a comment added above the target moves it.
 */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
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

/** A Firestore doc snapshot: .get() is what the predicate reaches for. */
function doc(id, data) {
    return { id, data: () => data, get: (k) => data[k] };
}

/**
 * Run the module's real subscribeAll against a fake Firestore.
 *
 * Every free identifier the function consults is supplied — a missing one
 * throws inside the handler and would be swallowed by the module's own
 * try/catch, leaving an empty cache that looks exactly like a passing filter.
 */
function runSubscribeAll(docsByCollection, { window: win = { MarsErasure: loadFilter() } } = {}) {
    const caches = {
        helpRequests: [], permissionErrors: [], recentEvents: [],
        submissions: [], teamDrafts: [],
    };
    const errors = [];
    const queries = [];

    function query(name) {
        const q = {
            where(field, op, value) { queries.push({ name, field, op, value }); return q; },
            onSnapshot(cb) {
                const docs = docsByCollection[name] || [];
                cb({ docs, forEach: (fn) => docs.forEach(fn) });
                return () => {};
            },
        };
        return q;
    }
    const db = { collection: (name) => query(name) };

    const src = [
        'var IN_LIMIT = 9;',
        'var warnedNoFilter = false;',
        lift(AQ, 'function authUid() {'),
        lift(AQ, 'function chunkTeamIds(ids) {'),
        lift(AQ, 'function keepVisible(snap) {'),
        lift(AQ, 'function subscribeByTeam(db, collection, chunks, mapDoc, onCache) {'),
        lift(AQ, 'function subscribeAll() {'),
    ].join('\n');

    // eslint-disable-next-line no-new-func
    new Function(
        'window', 'console', 'caches', 'state', 'refresh', 'now',
        'getDb', 'getCurrentSession', 'teamIdsFor', 'waitForTeacherScope',
        `${src}; subscribeAll();`
    )(
        win,
        { warn: (...a) => errors.push(a), error: (...a) => errors.push(a), log() {} },
        caches,
        { mountEl: {}, unsubFns: [] },
        () => {},
        () => Date.parse('2026-05-01T10:30:00.000Z'),
        () => db,
        () => ({ classCode: 'CLS1', startTime: '2026-05-01T10:00:00.000Z' }),
        () => ['team_a'],
        (cb) => cb({ uid: 'teacher_1', isAdmin: false })
    );

    return { caches, errors, queries };
}

const ERASING = { _erasurePending: true, purgeAfter: '2026-05-08T00:00:00.000Z' };

// ─── The premise ──────────────────────────────────────────────────────────

test('the three collections really are in the erasure cascade', () => {
    // If they were not, the finding would not be a bug — verify before fixing.
    for (const name of ['help-requests', 'pendingSubmissions', 'events']) {
        assert.match(CASCADE, new RegExp(`collection: '${name}',`),
            `${name} must be in the cascade for this guard to be needed`);
    }
    // And client_errors is deliberately NOT — it is filtered anyway, so the check
    // pins that the extra guard is extra, not a silent cascade entry.
    assert.ok(!/collection: 'client_errors'/.test(CASCADE),
        'client_errors is not erasure-tagged; the comment in the fix says so');
});

// ─── The rule, structurally ───────────────────────────────────────────────

test('every snapshot handler routes through the filter', () => {
    const body = code(AQ);
    const handlers = body.match(/\.onSnapshot\(function \(snap\) \{/g) || [];
    // Call sites only — the definition `function keepVisible(snap)` is not a
    // guard, and counting it would let a handler go unguarded unnoticed.
    const guards = body.match(/(?<!function\s)keepVisible\(snap\)/g) || [];
    assert.equal(handlers.length, 4,
        `expected 4 snapshot handlers, found ${handlers.length} — a new one needs a guard`);
    assert.equal(guards.length, handlers.length,
        'every snapshot handler must read through keepVisible');
    assert.ok(!/\bsnap\.forEach\(/.test(body),
        'no handler may walk the raw snapshot');
});

test('the predicate is not re-implemented here', () => {
    // The field name belongs to erasure-filter.js and nowhere else.
    assert.ok(!AQ.includes('_erasurePending'),
        'attention-queue.js must go through MarsErasure, not name the field');
    assert.match(code(AQ), /window\.MarsErasure/,
        'the guard must resolve the shared helper');
});

// ─── The rule, behaviourally ──────────────────────────────────────────────

test('a withdrawn student\'s help note never reaches the rail', () => {
    const { caches } = runSubscribeAll({
        'help-requests': [
            doc('h1', { classCode: 'CLS1', teamId: 'team_a', studentId: 'ok_01',
                        note: { en: 'stuck on step 3', el: '' },
                        createdAt: '2026-05-01T10:20:00.000Z' }),
            doc('h2', Object.assign({
                classCode: 'CLS1', teamId: 'team_a', studentId: 'withdrew_02',
                note: { en: 'i dont understand any of this', el: '' },
                createdAt: '2026-05-01T10:21:00.000Z',
            }, ERASING)),
        ],
    });
    assert.deepEqual(caches.helpRequests.map(r => r.studentId), ['ok_01']);
    const serialised = JSON.stringify(caches.helpRequests);
    assert.ok(!serialised.includes('withdrew_02'), 'the pseudonym must be gone');
    assert.ok(!serialised.includes('i dont understand'), 'the free text must be gone');
});

test('their events stop driving the stuck-team signal', () => {
    const { caches } = runSubscribeAll({
        events: [
            doc('e1', { teamId: 'team_a', eventType: 'hotspot_tap',
                        timestamp: '2026-05-01T10:25:00.000Z', teacherUid: 'teacher_1' }),
            doc('e2', Object.assign({
                teamId: 'team_b', eventType: 'hotspot_tap',
                timestamp: '2026-05-01T10:26:00.000Z', teacherUid: 'teacher_1',
            }, ERASING)),
        ],
    });
    assert.deepEqual(caches.recentEvents.map(r => r.teamId), ['team_a']);
});

test('the by-team chokepoint filters too', () => {
    // pendingSubmissions and teamDrafts share subscribeByTeam. One guard
    // there covers both, and covers any collection added to it later.
    const { caches } = runSubscribeAll({
        pendingSubmissions: [
            doc('p1', { teamId: 'team_a', scenarioId: 's1', locationIndex: 0,
                        wordCount: 40, status: 'final' }),
            doc('p2', Object.assign({
                teamId: 'team_a', scenarioId: 's1', locationIndex: 1,
                wordCount: 55, status: 'final',
            }, ERASING)),
        ],
    });
    assert.deepEqual(caches.submissions.map(r => r.id), ['p1']);
});

test('an untagged doc is still shown — the filter is not a mute', () => {
    // The `!=` footgun in reverse: over-filtering would empty every teacher's
    // rail and look like a quiet dashboard rather than a bug.
    const { caches } = runSubscribeAll({
        'help-requests': [
            doc('h1', { classCode: 'CLS1', teamId: 'team_a', studentId: 'a',
                        createdAt: '2026-05-01T10:20:00.000Z' }),
            doc('h2', { classCode: 'CLS1', teamId: 'team_a', studentId: 'b',
                        _erasurePending: false,
                        createdAt: '2026-05-01T10:21:00.000Z' }),
        ],
    });
    assert.deepEqual(caches.helpRequests.map(r => r.studentId), ['a', 'b']);
});

// ─── The fallback ─────────────────────────────────────────────────────────

test('a missing filter empties the rail rather than leaking', () => {
    const { caches, errors } = runSubscribeAll({
        'help-requests': [
            doc('h1', { classCode: 'CLS1', teamId: 'team_a', studentId: 'ok_01',
                        createdAt: '2026-05-01T10:20:00.000Z' }),
        ],
        pendingSubmissions: [doc('p1', { teamId: 'team_a', status: 'final' })],
    }, { window: {} });          // erasure-filter.js never loaded
    assert.deepEqual(caches.helpRequests, [], 'fail closed, not open');
    assert.deepEqual(caches.submissions, []);
    assert.ok(errors.some(a => String(a[0]).includes('MarsErasure missing')),
        'and it must say so loudly — a silent empty rail is undebuggable');
});

test('both host pages load the filter before this module', () => {
    // The fallback above is unreachable only while the load order holds.
    // hub.html is already pinned in consumer-erasure-filter.test.mjs; the
    // dashboard page loads attention-queue.js too and was not.
    for (const [page, filterSrc] of [
        ['ar-app/hub.html', 'analytics/erasure-filter.js'],
        ['ar-app/teacher-dashboard/index.html', '../analytics/erasure-filter.js'],
    ]) {
        const src = read(page);
        const filterAt = src.indexOf(`<script src="${filterSrc}"></script>`);
        assert.ok(filterAt !== -1, `${page} must load ${filterSrc}`);
        const queueAt = src.indexOf('attention-queue.js"');
        assert.ok(queueAt !== -1, `${page} must load attention-queue.js`);
        assert.ok(filterAt < queueAt,
            `${page} must load the filter before attention-queue.js`);
    }
});
