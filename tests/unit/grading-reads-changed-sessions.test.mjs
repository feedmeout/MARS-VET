/**
 * Back in the Grading tab, the hub reads the sessions saved since, not the
 * class's whole term again.
 *
 * Grading finds a class's sessions by three queries (the lessons' codes, the
 * class's name, its roster id), and each returned every one of them. After six
 * weeks of a class of 28 that was 1,080 documents for some 360 sessions, on
 * every return to the tab, change of class and change of language: some thirty
 * openings spent the 50,000 reads a day all classes share. The page now keeps
 * the sessions of each class it has opened and reads the ones whose savedAt
 * (the server's time, stamped by every save) is newer; the reports and the
 * grades are read afresh every time, as before.
 *
 * Pinned, against a Firestore that counts documents: the first load reads all,
 * the next only what was saved since; what the list shows stays the same as a
 * whole read's when a session is added, changes class or is saved again, in
 * each class; and the whole read is made where the short one could miss
 * something (the server did not answer, a query failed, an erasure mark, which
 * is put on and taken off without a new savedAt).
 *
 * Fails without the change (the second load reads all again), checked both
 * ways.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV } from './source.mjs';

const T = 'teacher-uid';
const T0 = Date.parse('2026-11-20T09:00:00Z');
const MIN = 60 * 1000;
const at = (ms) => ({ toMillis: () => ms });
const ms = (v) => (v && v.toMillis ? v.toMillis() : v && v.getTime ? v.getTime() : v);

/** A Firestore that counts the documents each query returns. */
function countingDb(store) {
    const state = { reads: {}, fail: null, fromCache: false };
    const query = (name, filters, order, max) => ({
        where: (f, op, v) => query(name, [...filters, [f, op, v]], order, max),
        orderBy: (f) => query(name, filters, f, max),
        limit: (n) => query(name, filters, order, n),
        get: async () => {
            if (state.fail && state.fail(name, filters)) throw new Error('unavailable');
            let rows = Object.entries(store[name] || {}).filter(([, d]) => filters.every(([f, op, v]) =>
                op === '==' ? d[f] === v : op === '>=' ? d[f] !== undefined && ms(d[f]) >= ms(v) : v.includes(d[f])));
            if (order) rows = rows.filter(([, d]) => d[order] !== undefined).sort((a, b) => ms(b[1][order]) - ms(a[1][order]));
            if (max) rows = rows.slice(0, max);
            state.reads[name] = (state.reads[name] || 0) + Math.max(1, rows.length);
            return { metadata: { fromCache: state.fromCache }, docs: rows.map(([id, d]) => ({ id, exists: true, data: () => ({ ...d }) })) };
        },
    });
    return Object.assign(state, { collection: (name) => query(name, []), take() { const r = state.reads; state.reads = {}; return r; } });
}

/** Two classes, a term of finished sessions with a report each, and the real loader. */
function grading() {
    const store = { classSessions: {}, sessions: {}, events: {}, gradingDecisions: {} };
    const add = (id, cls, savedAt, extra = {}) => {
        store.sessions[id] = { classCode: `MARS-${cls}`, className: `Class ${cls}`, classId: `C-${cls}`, teacherUid: T,
            teamId: `team_${id}`, teamName: `Team ${id}`, scenarioId: 'hvac-refrigeration-01', savedAt: at(savedAt), ...extra };
        store.events[`e-${id}`] = { eventType: 'writing_submission', sessionId: id, teacherUid: T, eventId: `id-${id}`,
            timestamp: '2026-11-20T09:00:00Z', data: { locationIndex: 0, responseText: 'Report', wordCount: 1 } };
    };
    for (const cls of ['A', 'B']) {
        store.classSessions[`cs${cls}`] = { className: `Class ${cls}`, teacherId: T, classCode: `MARS-${cls}` };
        for (let i = 0; i < 20; i++) add(`${cls}${i}`, cls, T0 - (i + 5) * 60 * MIN);
    }
    const db = countingDb(store);
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    let open = 'A';
    const AppState = { getSelectedClassName: () => `Class ${open}`, getSelectedClassSpecId: () => `C-${open}` };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: (id) => els[id] || null },
        AppState, db, firebase: { firestore: {} },
        hubT: (k, f) => f, mcRenderAnswerMirror: (t) => t, mcScenarioDisplayName: (id) => id,
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d.filter((x) => !x.data()._erasurePending) } },
    };
    withMV(vm.createContext(ctx));
    const HUB = hubSource();
    const decl = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    const escapeFn = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];
    vm.runInContext(`let _mcGradingLoadGen = 0;\n${decl}\n${escapeFn}\n${fn(HUB, 'mcLoadPendingSubmissions')}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    return {
        store, db, add,
        /** Open Grading for a class: the documents read and the teams listed. */
        async load(cls) {
            open = cls;
            db.take();
            await ctx.run();
            const teams = [...new Set(els['mc-pending-submissions'].innerHTML.match(/Team [A-Z]+\d+/g) || [])].sort();
            return { sessions: db.take().sessions, teams };
        },
    };
}

test('a second look at a class reads only the sessions saved since', async () => {
    const g = grading();
    const first = await g.load('A');
    assert.equal(first.teams.length, 20);
    assert.ok(first.sessions >= 60, `the first load reads the class whole (${first.sessions})`);
    const again = await g.load('A');
    assert.ok(again.sessions <= 2, `the next read ${again.sessions} sessions`);
    assert.deepEqual(again.teams, first.teams);
});

test('a report handed in since shows, and so do a session of either single key and one whose class changed', async () => {
    const g = grading();
    await g.load('A');
    g.add('N1', 'A', T0);
    g.add('N2', 'A', T0, { classCode: null, className: null });
    g.add('N3', 'B', T0);
    g.store.sessions.A3 = { ...g.store.sessions.A3, classCode: 'MARS-B', className: 'Class B', classId: 'C-B', savedAt: at(T0) };
    const a = await g.load('A');
    assert.ok(a.sessions <= 6, `${a.sessions} sessions read`);
    assert.deepEqual(a.teams.filter((t) => /N/.test(t)), ['Team N1', 'Team N2']);
    assert.ok(!a.teams.includes('Team A3'), 'the session that went to the other class left the list');
    // Each class is held on its own.
    const b = await g.load('B');
    assert.ok(b.teams.includes('Team N3') && b.teams.includes('Team A3') && !b.teams.includes('Team N1'));
    // A session saved again moments later than the last one read is not missed.
    g.add('N4', 'A', T0 - MIN);
    assert.ok((await g.load('A')).teams.includes('Team N4'));
});

test('where the short read could miss something the class is read whole', async () => {
    // The server did not answer the first time: nothing is kept from the device's copy.
    const cached = grading();
    cached.db.fromCache = true;
    await cached.load('A');
    cached.db.fromCache = false;
    assert.ok((await cached.load('A')).sessions >= 60);

    // One of the three queries failed: what it would have added is not taken as known.
    const failed = grading();
    failed.db.fail = (name, f) => name === 'sessions' && f.some(([k]) => k === 'classId');
    await failed.load('A');
    failed.db.fail = null;
    assert.ok((await failed.load('A')).sessions >= 60);

    // The short read itself fails.
    const short = grading();
    await short.load('A');
    short.db.fail = (name, f) => name === 'sessions' && f.some(([k]) => k === 'savedAt');
    assert.equal((await short.load('A')).teams.length, 20);

    // An erasure request marks a session, and its cancelling takes the mark off, without a new savedAt.
    const g = grading();
    g.store.sessions.A5._erasurePending = true;
    assert.ok(!(await g.load('A')).teams.includes('Team A5'));
    delete g.store.sessions.A5._erasurePending;
    assert.ok((await g.load('A')).teams.includes('Team A5'));
});
