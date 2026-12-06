/**
 * Pressing "Start Live Session" could END A DIFFERENT TEACHER'S live
 * class, mid-writing-task, with no recovery from either UI.
 *
 *     const priorSnap = await db.collection('classSessions')
 *         .where('classId', '==', classId).get();
 *     ...filter(state === ACTIVE).filter(id !== ours)
 *        .map(d => d.ref.update({ state: ENDED, endedReason: 'superseded' }))
 *
 * No teacher scope, and firestore.rules had `allow write: if isTeacher()` —
 * not owner-scoped — so the cross-teacher update succeeded.
 *
 * Two ways that fired, both reachable at real scale:
 *
 *   COLLISION. Classroom pseudo-ids are allocated DEVICE-LOCALLY by
 *   nextClassroomNum, so Teacher A's first class and Teacher B's first class
 *   are both C01. B pressing Start ended A's ACTIVE session and locked A's
 *   whole class out of a timed task.
 *
 *   NULL. classId resolves to null for a class absent from the device's
 *   localStorage, or past MAX_CLASSROOMS. `where('classId','==', null)`
 *   matches every OTHER null-classId session and ends all of them — while the
 *   new session, being unscopable, admits nobody, so its own class sits on
 *   "Waiting for your teacher".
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
const HUB = read('ar-app/hub.html');
const RULES = read('firestore.rules');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');

// Code only — the fix quotes the old sweep in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real sweep, lifted from startClassSession and executed against a fake
 * Firestore. Reports which session ids were ended and what was queried.
 */
async function sweep({ uid = 'teacher-1', classId = 'C01', docs = [] } = {}) {
    const start = HUB.indexOf('const _ownerUid = window.currentTeacher?.uid || null;');
    assert.notEqual(start, -1, 'the scoped sweep must still exist');
    const end = HUB.indexOf("} catch (error) {\n                    console.error('Error saving session to Firebase:'", start);
    assert.notEqual(end, -1);
    const body = HUB.slice(start, end);
    assert.ok(body.length > 400, 'the extracted sweep must not be truncated');

    const queries = [];
    const ended = [];
    const db = {
        collection: () => ({
            where: (field, op, value) => {
                queries.push({ field, op, value });
                return { get: async () => ({
                    docs: docs
                        .filter(d => d.data[field] === value)
                        .map(d => ({
                            id: d.id,
                            data: () => d.data,
                            ref: { update: async (patch) => { ended.push({ id: d.id, patch }); } },
                        })),
                }) };
            },
        }),
    };
    // The fix bounded the sweep's updates with hubWithTimeout (an offline update
    // never settles). The budget is not under test here — the fakes settle
    // at once — so it is a pass-through; start-sweep-bounded.test.mjs
    // runs the real one.
    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'classId', 'session', 'window', 'console',
        'SESSION_STATES', 'Promise', 'hubWithTimeout', 'HUB_SAVE_TIMEOUT_MS',
        `return (async function () { ${body} })();`);
    await fn(db, classId, { sessionId: 'sess-new' },
        { currentTeacher: uid ? { uid } : null },
        { warn() {}, error() {} },
        { ACTIVE: 'ACTIVE', ENDED: 'ENDED' }, Promise, (p) => p, 10000);
    return { queries, ended: ended.map(e => e.id), patches: ended };
}

const session = (id, data) => ({ id, data });

test('another teacher\'s live session is no longer ended', async () => {
    // The collision case. Both classes are C01 because the ids are allocated
    // device-locally.
    const r = await sweep({
        uid: 'teacher-B', classId: 'C01',
        docs: [
            session('sess-A', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-A' }),
            session('sess-B-old', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-B' }),
        ],
    });
    assert.deepEqual(r.ended, ['sess-B-old'], 'only this teacher\'s own prior session');
});

test('the OLD sweep really did end it — demonstrated', () => {
    const docs = [
        { id: 'sess-A', data: { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-A' } },
        { id: 'sess-B-old', data: { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-B' } },
    ];
    const ended = docs
        .filter(d => d.data.classId === 'C01')     // the whole old query
        .filter(d => d.data.state === 'ACTIVE')
        .filter(d => d.id !== 'sess-new')
        .map(d => d.id);
    assert.deepEqual(ended, ['sess-A', 'sess-B-old'], 'A\'s live class went with it');
});

test('the query is scoped by teacherId', async () => {
    const r = await sweep({ uid: 'teacher-1' });
    assert.deepEqual(r.queries, [{ field: 'teacherId', op: '==', value: 'teacher-1' }]);
});

test('a null classId ends nothing', async () => {
    // `where('classId','==', null)` used to match every other unresolvable
    // class and end all of them.
    const r = await sweep({
        uid: 'teacher-1', classId: null,
        docs: [
            session('other-null', { classId: null, state: 'ACTIVE', teacherId: 'teacher-1' }),
            session('mine-c01', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' }),
        ],
    });
    assert.deepEqual(r.ended, [], 'a null classId is not a match, even against itself');
});

test('two of ONE teacher\'s unresolvable classes do not end each other', async () => {
    // The null guard is on both sides, not just the query.
    const r = await sweep({
        uid: 'teacher-1', classId: 'C02',
        docs: [session('null-one', { classId: null, state: 'ACTIVE', teacherId: 'teacher-1' })],
    });
    assert.deepEqual(r.ended, []);
});

test('the same teacher\'s prior session for the SAME class is still ended', async () => {
    // The behaviour the sweep exists for: one active session per class, so an
    // orphaned doc cannot keep admitting students.
    const r = await sweep({
        uid: 'teacher-1', classId: 'C01',
        docs: [session('prior', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' })],
    });
    assert.deepEqual(r.ended, ['prior']);
    assert.deepEqual(r.patches[0].patch, { state: 'ENDED', endedReason: 'superseded' });
});

test('an ENDED prior session is left alone', async () => {
    const r = await sweep({
        uid: 'teacher-1', classId: 'C01',
        docs: [session('done', { classId: 'C01', state: 'ENDED', teacherId: 'teacher-1' })],
    });
    assert.deepEqual(r.ended, []);
});

test('the session being started is never ended by its own sweep', async () => {
    const r = await sweep({
        uid: 'teacher-1', classId: 'C01',
        docs: [session('sess-new', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' })],
    });
    assert.deepEqual(r.ended, []);
});

test('with no teacher uid the sweep is SKIPPED, not run unscoped', async () => {
    // Ending sessions we cannot attribute is the bug. Doing nothing is the
    // safe failure.
    const r = await sweep({
        uid: null, classId: 'C01',
        docs: [session('someone', { classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-9' })],
    });
    assert.deepEqual(r.queries, [], 'nothing may be queried');
    assert.deepEqual(r.ended, []);
});

test('the classId equality query is gone', () => {
    const body = code(HUB);
    assert.ok(!/\.where\('classId', '==', classId\)/.test(body),
        'the unscoped sweep must not survive');
    assert.match(body, /\.where\('teacherId', '==', _ownerUid\)/);
});

test('classroom ids really are allocated device-locally — the premise', () => {
    // Why two teachers both get C01. If allocation ever becomes global, the
    // collision half of the row changes shape.
    assert.match(PSEUDO, /mappings\.nextClassroomNum = num \+ 1;/);
    assert.match(PSEUDO, /'C' \+ String\(num\)\.padStart\(2, '0'\)/);
});

test('getClassroomPseudoId really can return null — the other premise', () => {
    assert.match(PSEUDO, /if \(!internalClassId\) return null;/);
    assert.match(PSEUDO, /if \(num > this\.MAX_CLASSROOMS\)/);
});

test('firestore.rules now owner-scopes classSessions writes', () => {
    // Defence in depth: even a mis-scoped client query is rejected at the
    // database. Behaviour is covered by the rules suite; the test pins that the
    // blanket write is gone.
    const at = RULES.indexOf('match /classSessions/{sessionId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('}', RULES.indexOf('allow delete', at)));
    assert.ok(!/allow write: if isTeacher\(\);/.test(block),
        'the un-scoped blanket write must be gone');
    assert.match(block, /allow create: if isTeacher\(\) &&\s*request\.resource\.data\.teacherId == request\.auth\.uid/);
    assert.match(block, /resource\.data\.teacherId == request\.auth\.uid/);
});
