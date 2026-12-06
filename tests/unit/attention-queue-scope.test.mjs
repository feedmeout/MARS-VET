/**
 * The teacher attention queue subscribed to the ENTIRE
 * pendingSubmissions and teamDrafts collections, with no where clause.
 *
 *     db.collection('pendingSubmissions').onSnapshot(...)
 *     db.collection('teamDrafts').onSnapshot(...)
 *
 * The doc comment even said "Filtered per class/session in the evaluator" —
 * client-side, after the unbounded read.
 *
 * teamDrafts is rewritten on every debounced Recorder keystroke (app.js
 * _publishDraft, 350ms). pendingSubmissions is never pruned on commit — the
 * finalize transaction updates status to 'final' and only Undo deletes — so it
 * holds one doc per submission ever made, across every class and school,
 * growing all semester.
 *
 * So every open teacher hub downloaded both collections in full and then
 * received a live snapshot, re-materialised the arrays and re-rendered, for
 * every keystroke of every Recorder in the whole deployment. A cross-tenant
 * read storm with nothing to do with the class in front of that teacher.
 *
 * The same function's help-requests listener was already scoped
 * (.where('classCode','==',...)), and so was the student side
 * (session-lock.js .where('teamId','==', ctx.teamId)). The two unscoped
 * listeners were the outliers.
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
const LOCK = read('ar-app/js/session-lock.js');
const APP = read('ar-app/app.js');

// Code only — the fix quotes the old unscoped calls in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a function out of the source. */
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

/** The real chunker and scoped subscriber, composed. */
const { chunkTeamIds, subscribeByTeam } = (() => {
    const limitLine = AQ.match(/var IN_LIMIT = \d+;/);
    assert.ok(limitLine, 'var IN_LIMIT = <n>; must still exist');
    // IN_LIMIT is a bare var, so lift the two functions directly.
    // keepVisible comes along because subscribeByTeam now routes every
    // snapshot through the erasure filter (see attention-queue-erasure.test.mjs);
    // its warn-once flag is a bare var like IN_LIMIT.
    const src = [
        limitLine[0],
        'var warnedNoFilter = false;',
        lift(AQ, 'function chunkTeamIds(ids) {'),
        lift(AQ, 'function keepVisible(snap) {'),
        lift(AQ, 'function subscribeByTeam(db, collection, chunks, mapDoc, onCache) {'),
    ].join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('console', 'state', 'refresh', 'Array', 'window',
        `${src}; return { chunkTeamIds, subscribeByTeam };`)(
        { warn() {}, error() {} }, { unsubFns: [] }, () => {}, Array,
        { MarsErasure: loadFilter() });
})();

/** The real shared predicate, so the tests filter the way production does. */
function loadFilter() {
    const shim = { window: {}, module: undefined, console };
    // eslint-disable-next-line no-new-func
    new Function('window', 'module', 'console', 'globalThis',
        read('ar-app/analytics/erasure-filter.js'))(
        shim.window, undefined, console, shim.window);
    return shim.window.MarsErasure;
}

/**
 * A fake Firestore that records the queries it was asked for.
 * The snapshot exposes `.docs` — the shape the erasure filter consumes — as
 * well as `forEach`, which is what the compat SDK hands back.
 */
function fakeDb(docsByCollection = {}) {
    const queries = [];
    return {
        queries,
        collection: (name) => ({
            where: (field, op, value) => {
                queries.push({ collection: name, field, op, value });
                return {
                    onSnapshot: (cb) => {
                        const docs = (docsByCollection[name] || [])
                            .filter(d => value.includes(d.data().teamId));
                        cb({ docs, forEach: (fn) => docs.forEach(fn) });
                        return () => {};
                    },
                };
            },
            onSnapshot: () => { throw new Error('unscoped subscribe'); },
        }),
    };
}

const doc = (id, data) => ({ id, data: () => data });

test('both listeners are scoped by teamId', () => {
    // The finding.
    const body = code(AQ);
    assert.match(body, /subscribeByTeam\(db, 'pendingSubmissions', teamChunks,/);
    assert.match(body, /subscribeByTeam\(db, 'teamDrafts', teamChunks,/);
    assert.match(code(lift(AQ, 'function subscribeByTeam(db, collection, chunks, mapDoc, onCache) {')),
        /\.where\('teamId', 'in', chunk\)/);
});

test('the unscoped collection reads are gone', () => {
    const body = code(AQ);
    assert.ok(!/db\.collection\('pendingSubmissions'\)\s*\.onSnapshot/.test(body));
    assert.ok(!/db\.collection\('teamDrafts'\)\s*\.onSnapshot/.test(body));
});

test('only this class\'s docs reach the cache', () => {
    const db = fakeDb({
        teamDrafts: [
            doc('d1', { teamId: 'team_mine', text: 'ours' }),
            doc('d2', { teamId: 'team_other_class', text: 'theirs' }),
        ],
    });
    let cache = null;
    subscribeByTeam(db, 'teamDrafts', chunkTeamIds(['team_mine']),
        (d) => ({ id: d.id, teamKey: d.data().teamId }),
        (rows) => { cache = rows; });
    assert.deepEqual(db.queries, [
        { collection: 'teamDrafts', field: 'teamId', op: 'in', value: ['team_mine'] },
    ]);
    assert.deepEqual(cache, [{ id: 'd1', teamKey: 'team_mine' }]);
});

test('no teams means no listener at all, not an unscoped one', () => {
    // An empty cache is the honest answer. The old code read the whole
    // deployment to arrive at the same place.
    const db = fakeDb();
    subscribeByTeam(db, 'teamDrafts', chunkTeamIds([]), (d) => d, () => {});
    assert.deepEqual(db.queries, [], 'nothing may be subscribed');
});

test('more than 9 teams chunks rather than truncating', () => {
    // 9, not Firestore\'s 30: firestore.rules look up each team\'s owner
    // (teacherOwnsTeam), and a request reads at most 10 documents, the
    // caller\'s teachers doc being one (an `in` of 10 teams is refused in
    // the emulator). Silently dropping the rest would make the queue quietly
    // blind to them.
    const ids = Array.from({ length: 19 }, (_, i) => `t${i}`);
    const chunks = chunkTeamIds(ids);
    assert.equal(chunks.length, 3);
    assert.equal(chunks[0].length, 9);
    assert.equal(chunks[2].length, 1);
    assert.deepEqual(chunks.flat(), ids, 'every id must be covered');
});

test('one chunk\'s delivery cannot wipe another\'s', () => {
    // Each chunk owns its slice. A shared `caches.x = []` at the top of each
    // handler would make the last snapshot to arrive the only one that counts.
    const db = fakeDb({
        teamDrafts: [doc('a', { teamId: 't0' }), doc('b', { teamId: 't30' })],
    });
    let cache = null;
    const ids = Array.from({ length: 31 }, (_, i) => `t${i}`);
    subscribeByTeam(db, 'teamDrafts', chunkTeamIds(ids),
        (d) => ({ id: d.id }), (rows) => { cache = rows; });
    assert.deepEqual(cache.map(r => r.id).sort(), ['a', 'b'],
        'both chunks must survive in the merged cache');
});

test('a failing chunk does not take the others down', () => {
    const db = {
        queries: [],
        collection: () => ({
            where: () => ({ onSnapshot: () => { throw new Error('denied'); } }),
        }),
    };
    assert.doesNotThrow(() =>
        subscribeByTeam(db, 'teamDrafts', chunkTeamIds(['a', 'b']), (d) => d, () => {}));
});

test('the listeners re-arm when a team joins mid-lesson', () => {
    // A team can join after the queue mounted. Keying only on sessionId would
    // leave that team invisible for the rest of the lesson.
    const body = code(AQ);
    const fn = body.slice(body.indexOf('function syncSubscriptions() {'));
    assert.match(fn.slice(0, 700), /var nextTeamKey = nextId \? teamScopeKey\(session\) : null;/);
    assert.match(fn.slice(0, 700), /nextTeamKey === state\.subscribedTeamKey/);
    assert.match(fn.slice(0, 700), /state\.subscribedTeamKey = nextTeamKey;/);
});

test('the scope key is order-independent', () => {
    // TeamManager\'s order is not guaranteed. An unsorted key would look like
    // a change every tick and thrash the listeners.
    const teamIdsFor = new Function('getTeams', 'session', 'String',
        `function authUid() { return 'me'; } ${lift(AQ, 'function teamIdsFor(session) {')}; return teamIdsFor(session);`);
    const a = teamIdsFor(() => [{ id: 'b' }, { id: 'a' }], {}, String);
    const b = teamIdsFor(() => [{ id: 'a' }, { id: 'b' }], {}, String);
    assert.deepEqual(a, b);
    assert.deepEqual(a, ['a', 'b']);
});

test('a colleague\'s team in the device cache is left out; unowned and own teams stay', () => {
    // Every teacher has a C01, so a shared device's cache can hold a
    // colleague's team for the same class. Its id in an `in` chunk would make
    // the rules (teacherOwnsTeam) refuse the whole chunk.
    const teamIdsFor = new Function('getTeams', 'session', 'String',
        `function authUid() { return 'me'; } ${lift(AQ, 'function teamIdsFor(session) {')}; return teamIdsFor(session);`);
    assert.deepEqual(teamIdsFor(() => [
        { id: 'T001', createdBy: 'me' }, { id: 'T002', createdBy: 'someone-else' },
        { id: 'T003', createdBy: 'teacher' }, { id: 'T004' },
    ], {}, String), ['T001', 'T003', 'T004']);
});

test('duplicate and empty team ids are dropped', () => {
    const teamIdsFor = new Function('getTeams', 'session', 'String',
        `function authUid() { return 'me'; } ${lift(AQ, 'function teamIdsFor(session) {')}; return teamIdsFor(session);`);
    assert.deepEqual(
        teamIdsFor(() => [{ id: 'a' }, { id: 'a' }, { id: null }, {}], {}, String),
        ['a']);
});

test('both collections really do carry teamId — the premise', () => {
    // No schema change and no new index were needed, and that is only true
    // because both writers already stamp it.
    assert.match(LOCK, /const doc = \{\s*teamId: data\.teamId,/);
    const at = APP.indexOf("db.collection('teamDrafts').doc(this._teamDraftId()).set(payload)");
    assert.notEqual(at, -1, 'the draft publish must still exist');
    assert.match(APP.slice(Math.max(0, at - 900), at), /teamId: String\(this\._teamChannelKey\(\)\)/);
});

test('the scope covers the CHANNEL-KEY form too — the trap', () => {
    // teamDrafts.teamId is NOT the team doc id. It is
    // marsvetTeamChannelKey(teamId, teamCode), which falls back to
    // 'code_<CODE>' when the device has not resolved its team doc — an
    // anonymous student, or one whose roster read was denied. Scoping on doc
    // ids alone would have made every one of those drafts invisible, which is
    // precisely why the idle-writer evaluator matches "either" today.
    assert.match(APP, /function marsvetTeamChannelKey\(teamId, teamCode\) \{/);
    const key = APP.slice(APP.indexOf('function marsvetTeamChannelKey'), APP.indexOf('function marsvetTeamChannelKey') + 300);
    assert.match(key, /if \(code\) return 'code_' \+ code;/);

    const teamIdsFor = new Function('getTeams', 'session', 'String',
        `function authUid() { return 'me'; } ${lift(AQ, 'function teamIdsFor(session) {')}; return teamIdsFor(session);`);
    assert.deepEqual(
        teamIdsFor(() => [{ id: 'team_a', code: 'abcd' }], {}, String),
        ['code_ABCD', 'team_a'],
        'both the doc id and the upper-cased channel key must be scoped');
});

test('the sibling that was already scoped is untouched', () => {
    // help-requests has filtered by classCode all along — it is the reference.
    assert.match(code(AQ), /\.where\('classCode', '==', session\.classCode \|\| '__none__'\)/);
    assert.match(code(LOCK), /\.where\('teamId', '==', ctx\.teamId\)/);
});

test('the evaluator\'s own per-class filters are kept', () => {
    // Deliberate belt and braces. They are cheap, they still guard the
    // id-vs-code cases, and removing them alongside a query change would make
    // one mistake able to reintroduce cross-class alerts.
    const body = code(AQ);
    assert.match(body, /teams\.filter\(function \(t\) \{ return t\.id === req\.teamId; \}\)/);
    assert.match(body, /teams\.filter\(function \(t\) \{ return t\.id === sub\.teamId; \}\)/);
});
