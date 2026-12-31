/**
 * The teacher attention queue filters its erasure-tagged reads.
 *
 * The right-to-erasure processor runs MARK, then waits seven days, then
 * PURGE. For those seven days the docs are still in Firestore and still
 * answer queries, so every reader must skip them with the shared predicate. The
 * dashboard, the leaderboard and hub.html's grading/export reads do, and so does
 * attention-queue.js, which is loaded by BOTH teacher-facing pages:
 *
 *   help-requests      -> the student's own free text, on the rail
 *   pendingSubmissions -> the Recorder's submitted text
 *   events             -> keeps driving the team-stuck signal
 *
 * A learner who withdrew must not stay visible to their teacher (by
 * pseudonym, with whatever they typed when they were stuck) for a week after
 * the request was honoured everywhere else.
 *
 * Every read stays filtered, including reports tagged by earlier runs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, fn as fnOf, loadMethod } from './source.mjs';

const read = (rel) => repoSource(rel);
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const CASCADE = read('scripts/process-deletion-requests.mjs');

/** Code only — the doc comments name the collections matter here. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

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
function runSubscribeAll(docsByCollection, { window: win = { MarsErasure: loadFilter() }, lesson = {} } = {}) {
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
        fnOf(AQ, 'authUid'),
        fnOf(AQ, 'chunkTeamIds'),
        fnOf(AQ, 'keepVisible'),
        fnOf(AQ, 'listen'),
        fnOf(AQ, 'subscribeByTeam'),
        fnOf(AQ, 'eventsSince'),
        fnOf(AQ, 'subscribeAll'),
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
        () => ({ ...lesson, classCode: 'CLS1', startTime: '2026-05-01T10:00:00.000Z' }),
        () => ['team_a'],
        (cb) => cb({ uid: 'teacher_1', isAdmin: false })
    );

    return { caches, errors, queries };
}

const ERASING = { _erasurePending: true, purgeAfter: '2026-05-08T00:00:00.000Z' };

// ─── The premise ──────────────────────────────────────────────────────────

test('help requests and events are tagged, shared reports are redacted', () => {
    // The guard is needed only while they are in the cascade.
    for (const name of ['help-requests', 'events']) {
        assert.match(CASCADE, new RegExp(`collection: '${name}',`),
            `${name} must be in the cascade for this guard to be needed`);
    }
    assert.doesNotMatch(CASCADE, /collection: 'pendingSubmissions',/);
    assert.match(CASCADE, /redactReportField\('pendingSubmissions', 'recorderStudentId'/);
    // And client_errors is deliberately NOT — it is filtered anyway, so the check
    // pins that the extra guard is extra, not a silent cascade entry.
    assert.ok(!/collection: 'client_errors'/.test(CASCADE),
        'client_errors is not erasure-tagged; the comment in the fix says so');
});

// ─── The rule, structurally ───────────────────────────────────────────────

test('every snapshot handler routes through the filter', () => {
    const body = code(AQ);
    const handlers = body.match(/= listen\([^;]*?, function \(snap\) \{/g) || [];
    assert.equal((body.match(/\.onSnapshot\(/g) || []).length, 1, 'every listener is opened by listen()');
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
    // rail and look like a quiet dashboard instead of a bug.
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

test('a late report from an earlier story counts on neither the rail nor the new lesson’s progress', () => {
    const startTime = '2026-05-01T10:00:00.000Z';
    const lesson = { startTime, scenarioId: 's2', sessionId: 'live' };
    const after = Date.parse(startTime) + 60000;
    const late = { teamId: 'team_a', scenarioId: 's1', locationIndex: 0,
        updatedAt: after, submitted: true, text: 'Previous report', status: 'final', wordCount: 20 };
    const now = { teamId: 'team_a', scenarioId: 's2', locationIndex: 0, text: 'New draft', updatedAt: after };
    const { caches, errors } = runSubscribeAll({
        teamDrafts: [doc('old', late), doc('draft', now)],
        pendingSubmissions: [doc('late', late)],
        events: [doc('old', { ...late, classSessionId: 'earlier' }), doc('event', { ...now, classSessionId: 'live' })]
    }, { lesson });
    assert.deepEqual(errors, []);
    const source = read('ar-app/teacher-dashboard/dashboard.js');
    const feed = { teamKeys: ['team_a'], drafts: caches.teamDrafts };
    const win = { AttentionQueue: { getTeamDrafts: () => feed } };
    const dashboard = { classSession: lesson, STATIONS_PER_SESSION: 2, _realTeamId: () => 'team_a',
        _teamLessonDrafts: loadMethod(source, '_teamLessonDrafts', { window: win }) };
    const team = { id: 'Team A', hasProgress: true };
    assert.equal(loadMethod(source, '_displayProgress').call(dashboard, team), 0);
    assert.deepEqual(caches.teamDrafts.map(d => d.id), ['draft']);
    assert.equal(caches.submissions.length, 0);
    assert.equal(caches.recentEvents.length, 1);
});
