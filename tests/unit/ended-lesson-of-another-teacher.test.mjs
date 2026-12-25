/**
 * The live page keeps the last lesson that ended on it in this browser, so that a reload can say how many teams took
 * part. On a school computer that two teachers use, the record is the lesson of whoever pressed End: every teacher has
 * a "Default Class", and two schools' or two teachers' classes are both called "Α1".
 *
 * Without the fix the second teacher, whose class of that name has had no lesson, opens the live page on "Session ended
 * at …" with the first teacher's teams, and without the button that starts a lesson.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadMethod, repoSource } from './source.mjs';

const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');

/** The live page of one teacher on the shared computer. */
function page(store, uid, { selected = 'Α1', docs = [], offline = false } = {}) {
    const localStorage = {
        getItem: (k) => (k === 'marsvet-selected-class' ? selected : store.get(k) ?? null),
        setItem: (k, v) => store.set(k, String(v)),
    };
    const query = {
        where: () => query, orderBy: () => query, limit: () => query,
        get: async () => { if (offline) throw new Error('unavailable'); return { docs: docs.map((d) => ({ id: d.id, data: () => d })) }; },
    };
    const bindings = { localStorage, window: {}, document: { getElementById: () => null } };
    const d = {
        ENDED_RECORD_KEY: 'marsvet-ended-session', WRITE_TIMEOUT_MS: 1000,
        classSession: null, _endSummary: null,
        teacherScope: uid ? { uid, isAdmin: false } : null,
        db: { collection: () => query },
        _withTimeout: (p) => p,
        _activityMs: (t) => Number(t) || 0,
    };
    for (const name of ['_dashboardClassName', '_loadEndedRecord', '_restoreEndedView', '_showEndSummary']) {
        d[name] = loadMethod(DASH, name, bindings);
    }
    return d;
}

function firstTeachersEnd() {
    const store = new Map();
    page(store, 'teacherA')._showEndSummary({ sessionId: 's_a', className: 'Α1', endedMs: 1000, teams: 4 });
    assert.ok(store.get('marsvet-ended-session'), 'the End left its record');
    return store;
}

test('another teacher with a class of the same name does not open on the first teacher\'s ended lesson', async () => {
    for (const offline of [false, true]) {
        for (const selected of ['Α1', null]) {
            const d = page(firstTeachersEnd(), 'teacherB', { offline, selected });
            await d._restoreEndedView();
            assert.equal(d._endSummary, null, `offline: ${offline}, class chosen: ${selected}`);
        }
    }
});

test('the teacher who ended it still finds it after a reload, with its teams, offline too', async () => {
    const own = page(firstTeachersEnd(), 'teacherA', { offline: true });
    await own._restoreEndedView();
    assert.equal(own._endSummary.teams, 4);
    const online = page(firstTeachersEnd(), 'teacherA', { docs: [{ id: 's_a', className: 'Α1', endTime: 1000 }] });
    await online._restoreEndedView();
    assert.equal(online._endSummary.teams, 4);
});

test('the other teacher\'s own ended lesson is shown as before', async () => {
    const d = page(firstTeachersEnd(), 'teacherB', { docs: [{ id: 's_b', className: 'Α1', endTime: 2000 }] });
    await d._restoreEndedView();
    assert.equal(d._endSummary.sessionId, 's_b');
    assert.equal(d._endSummary.teams, null, 'no count from another lesson');
});
