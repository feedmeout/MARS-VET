/**
 * The analytics page lays the learning sessions kept in this browser over the teacher's own from the database. On a
 * school computer a student who did not log out leaves theirs. When the next teacher who signs in is not their teacher,
 * the database refuses the rest of a session begun online (it names its writer), so the copy stays here unsent.
 *
 * Without the fix that student's team, role and texts stand in the other teacher's panels and in the files they export,
 * on every visit.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';

const LA = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');

/** A top-level function of the page, from its signature to its closing brace at the same indent. */
function lift(signature) {
    const at = LA.indexOf(signature);
    assert.notEqual(at, -1, 'moved: ' + signature);
    return LA.slice(at, LA.indexOf('\n        }\n', at) + 10);
}

const copy = (sessionId, teacherUid) => JSON.stringify({ session: { sessionId, teacherUid, startTime: '2027-01-11T08:00:00Z' }, events: [] });

/** What the page shows and exports for the signed-in teacher: this browser's sessions merged with the database's. */
function shown({ uid, admin = false, remote = [] }) {
    const store = new Map([
        ['la_sessions', JSON.stringify(['of-a', 'of-b', 'no-teacher', 'demo_1'])],
        ['la_session_of-a', copy('of-a', 'teacherA')],
        ['la_session_of-b', copy('of-b', 'teacherB')],
        ['la_session_no-teacher', copy('no-teacher', null)],
        ['la_session_demo_1', copy('demo_1', undefined)],
    ]);
    if (admin) store.set('marsvet-admin', '1');
    const localStorage = { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k) };
    const safeParseStored = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch { return d; } };
    const firebase = { auth: () => ({ currentUser: uid ? { uid } : null }) };
    // eslint-disable-next-line no-new-func
    const run = new Function('window', 'localStorage', 'safeParseStored', 'firebase', 'mergeEventArrays', [
        lift('function visibleLocalSessionIds()'), lift('function readLocalSessionData()'),
        lift('function mergeLocalAndRemote(localAllData, remote)'),
        'return (remote) => mergeLocalAndRemote(readLocalSessionData(), remote);'].join('\n'));
    return run({}, localStorage, safeParseStored, firebase, (a, b) => a.concat(b))(remote).map((e) => e.session.sessionId).sort();
}

test('a session that names another teacher is not in this teacher\'s panels or files', () => {
    assert.deepEqual(shown({ uid: 'teacherB' }), ['demo_1', 'no-teacher', 'of-b']);
    assert.deepEqual(shown({ uid: 'teacherB', remote: [{ session: { sessionId: 'of-b2', teacherUid: 'teacherB' }, events: [] }] }),
        ['demo_1', 'no-teacher', 'of-b', 'of-b2']);
});

test('their own teacher and the admin still see it', () => {
    assert.ok(shown({ uid: 'teacherA' }).includes('of-a'));
    assert.deepEqual(shown({ uid: 'admin', admin: true }), ['demo_1', 'no-teacher', 'of-a', 'of-b']);
});

test('the page draws again once it knows who is signed in', () => {
    assert.match(LA, /onAuthStateChanged\(\(\) => \{ gateClearDataButton\(\); scheduleCacheRender\(\); \}\)/);
});
