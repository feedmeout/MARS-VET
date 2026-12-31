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
 * And they go on asking it: a team made in the middle of the lesson has the
 * panel ask again, from a later time, which was another question (that test
 * fails without `eventsFrom`).
 *
 * And they ask from ten minutes before the lesson, not from an hour back: a
 * lesson that followed another one had the whole of the other delivered and
 * counted first, on the hub and again on the live page, though neither shows
 * an event of it. The time is then the same for every page opened in the
 * lesson, so the live page opened again asks the question the browser already
 * holds the answer to. With the hour alone, 4 of the 5 tests fail.
 *
 * In a double period too: a page loaded again 80 minutes in had only the last
 * hour, so the reports and the help of the first part were gone from its
 * counts, and it asked a new question every ten minutes, paid in full.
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
        .call({ db, teacherScope: scope, unsubscribers: [], _armTeamsListener() {}, _refreshClassSessionCutoff() {},
            _listen: loadMethod(DASH, '_listen', { window: {}, console }) });
}

function panel(db, scope, clock, lesson = () => 's1', started = () => '2026-05-01T10:00:00.000Z', length = {}) {
    const src = ['chunkTeamIds', 'authUid', 'keepVisible', 'listen', 'subscribeByTeam', 'eventsSince', 'subscribeAll']
        .map((name) => fnOf(AQ, name)).join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('window', 'console', 'caches', 'state', 'refresh', 'now', 'getDb', 'getCurrentSession', 'teamIdsFor', 'waitForTeacherScope',
        `var IN_LIMIT = 9, warnedNoFilter = false; ${src}; return { eventsSince: eventsSince, open: subscribeAll };`)(
        { MarsErasure: { isErasing: () => false }, firebase: { auth: () => ({ currentUser: { uid: 't1' } }) } }, { warn() {}, error() {}, log() {} }, {},
        { mountEl: {}, unsubFns: [] }, () => {}, clock, () => db,
        () => ({ sessionId: lesson(), classCode: 'C', startTime: started(), ...length }), () => ['T001'], (cb) => cb(scope));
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
        assert.deepEqual(db.asked.events[0].at(-1), ['timestamp', '>=', '2026-05-01T09:50:00.000Z'], 'the lesson so far, and ten minutes for a slow clock');
    }
});

test('a team made twenty minutes later does not have the lesson read twice', () => {
    const db = database();
    const scope = { uid: 't1', isAdmin: false };
    let at = Date.parse('2026-05-01T10:01:00.000Z'), lesson = 's1', started = '2026-05-01T10:00:00.000Z';
    const queue = panel(db, scope, () => at, () => lesson, () => started);
    feed(db, scope, queue);
    queue.open();
    at += 20 * 60 * 1000;
    queue.open();                         // the class's teams changed
    assert.deepEqual(db.asked.events[2], db.asked.events[0]);
    lesson = 's2';                        // the next lesson starts from its own time
    started = new Date(at).toISOString();
    feed(db, scope, queue);
    queue.open();
    assert.deepEqual(db.asked.events[3].at(-1), ['timestamp', '>=', '2026-05-01T10:10:00.000Z']);
    assert.deepEqual(db.asked.events[4], db.asked.events[3]);
});

const since = (clock, started, length) => panel(database(), null, () => Date.parse(clock), undefined, () => started, length).eventsSince();

test('a lesson that follows another does not read the other one, and a page opened again asks the same', () => {
    const start = '2026-05-01T10:55:00.000Z';                  // the lesson before: 10:00 to 10:45
    assert.equal(since('2026-05-01T10:55:30.000Z', start), '2026-05-01T10:40:00.000Z');
    for (const opened of ['11:05', '11:20', '11:39']) {
        assert.equal(since(`2026-05-01T${opened}:00.000Z`, start), '2026-05-01T10:40:00.000Z', `opened at ${opened}`);
    }
});

test('a double period is read from its start, whenever the page opens', () => {
    const start = '2026-05-01T09:00:00.000Z';
    for (const length of [{ durationMs: 90 * 60000 }, { autoLockAfterMinutes: 90 }]) {
        for (const opened of ['09:05', '10:20', '10:31', '11:15']) {
            assert.equal(since(`2026-05-01T${opened}:00.000Z`, start, length), '2026-05-01T08:50:00.000Z', `opened at ${opened}`);
        }
    }
});

test('an hour back where the lesson was over long ago, its start is not known, or lies ahead by a wrong clock', () => {
    const hourBack = '2026-05-01T11:20:00.000Z';
    assert.equal(since('2026-05-01T12:24:00.000Z', '2026-05-01T09:00:00.000Z', { durationMs: 90 * 60000 }), hourBack, 'nobody ended it');
    assert.equal(since('2026-05-01T12:24:00.000Z', '2026-05-01T09:00:00.000Z'), hourBack);
    assert.equal(since('2026-05-01T12:24:00.000Z', undefined), hourBack);
    assert.equal(since('2026-05-01T12:24:00.000Z', '2026-05-01T13:00:00.000Z'), '2026-05-01T12:10:00.000Z', 'never from later than ten minutes ago');
});

test('without the panel the feed reads the newest hundred', () => {
    const db = database();
    feed(db, { uid: 't1', isAdmin: false }, undefined);
    assert.deepEqual(db.asked.events, [[['teacherUid', '==', 't1'], ['timestamp', 'desc'], ['limit', 100]]]);
});
