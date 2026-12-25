/**
 * The live lesson page reads each event once.
 *
 * Two readers on the page follow the teacher's events: the feed
 * (dashboard.js) and the "Needs attention" panel (attention-queue.js). Each
 * asked in its own words, so the database delivered, and counted, every event
 * twice: for a class of 28 some 3,300 reads of the day's 50,000 in one
 * lesson, a fifth of all it costs. Both now ask one and the same question,
 * which Firestore answers once, and the time in it goes by ten minutes, so
 * that two readers a moment apart ask the same.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, fn as fnOf, loadMethod } from './source.mjs';

const read = (rel) => readSource(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', rel), 'utf8');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');

/** A database that writes down what each listener asks. */
function database() {
    const asked = {};
    const query = (name, steps = []) => ({
        where: (...step) => query(name, [...steps, step]),
        orderBy: (...step) => query(name, [...steps, step]),
        limit: (n) => query(name, [...steps, ['limit', n]]),
        onSnapshot: () => { (asked[name] = asked[name] || []).push(steps); return () => {}; },
    });
    return { asked, collection: (name) => query(name) };
}

function feed(db, scope, queue) {
    loadMethod(DASH, 'setupRealtimeListeners', { window: { AttentionQueue: queue }, document: {} })
        .call({ db, teacherScope: scope, unsubscribers: [], _armTeamsListener() {}, _refreshClassSessionCutoff() {} });
}

function panel(db, scope, clock) {
    const src = ['chunkTeamIds', 'authUid', 'keepVisible', 'subscribeByTeam', 'eventsSince', 'subscribeAll']
        .map((name) => fnOf(AQ, name)).join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('window', 'console', 'caches', 'state', 'refresh', 'now', 'getDb', 'getCurrentSession', 'teamIdsFor', 'waitForTeacherScope',
        `var IN_LIMIT = 9, warnedNoFilter = false; ${src}; return { eventsSince: eventsSince, open: subscribeAll };`)(
        { MarsErasure: { isErasing: () => false }, firebase: { auth: () => ({ currentUser: { uid: 't1' } }) } }, { warn() {}, error() {}, log() {} }, {},
        { mountEl: {}, unsubFns: [] }, () => {}, clock, () => db,
        () => ({ sessionId: 's1', classCode: 'C', startTime: '2026-05-01T10:00:00.000Z' }), () => ['T001'], (cb) => cb(scope));
}

test('the feed and the panel ask for the events in the same words, for a teacher and for an admin', () => {
    for (const scope of [{ uid: 't1', isAdmin: false }, { uid: 't1', isAdmin: true }]) {
        const db = database();
        let at = Date.parse('2026-05-01T10:31:02.000Z');
        const queue = panel(db, scope, () => at);
        feed(db, scope, queue);
        at += 45 * 1000;                      // the panel opens a moment after the feed
        queue.open();
        assert.equal(db.asked.events.length, 2);
        assert.deepEqual(db.asked.events[0], db.asked.events[1], 'each event is delivered and counted twice');
        assert.deepEqual(db.asked.events[0].at(-1), ['timestamp', '>=', '2026-05-01T09:30:00.000Z'], 'the last hour at least');
    }
});

test('without the panel the feed reads the newest hundred', () => {
    const db = database();
    feed(db, { uid: 't1', isAdmin: false }, undefined);
    assert.deepEqual(db.asked.events, [[['teacherUid', '==', 't1'], ['timestamp', 'desc'], ['limit', 100]]]);
});
