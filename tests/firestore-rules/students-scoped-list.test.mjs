/**
 * `/students` must not be listable by ANY teacher, in full (a bare
 * `allow list: if isTeacher();`).
 *
 * /students is the one collection in the study holding a real name and a real
 * email address, so an open list would let any signed-in teacher enumerate
 * every participant, including learners who had already withdrawn (the docs
 * are erasure-tagged).
 *
 * `students-scoping-feasibility.test.mjs` shows that rules CAN scope a list.
 * Scoping needs a field naming the owner, and an answer to "what about a
 * student nobody owns yet?". Both exist:
 *
 *   - `js/session-join.js` stamps `teacherUids` via arrayUnion when a student
 *     joins a class;
 *   - `student-login.html` initialises it to `[]` when it creates the doc.
 *
 * The suite guards the SHIPPED rules — unlike the feasibility probe, which
 * loads a hypothetical rules string.
 *
 * The two facts everything rests on, both asserted below against the real
 * emulator rather than assumed:
 *
 *   1. `where('teacherUids','==',[])` matches an empty array. Without the match the
 *      unclaimed query returns nothing and team-building breaks.
 *   2. It does NOT match a document missing the field, which is why
 *      student-login.html has to initialise it, and the test that would
 *      otherwise pass while production quietly hid every pre-existing student.
 *
 * An unclaimed student is listable only while seen in the last 30 days
 * (studentSeenRecently): the hub's team-building needs the students signing
 * in now, not every account nobody has claimed. The hub asks for 14 days
 * (hub.html MCStudentQuery), as the queries below do.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds }
    from '@firebase/rules-unit-testing';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');

const T1 = 'teacher-scoped-1';
const T2 = 'teacher-scoped-2';
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY);

let env;
test('setup', async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-students-scoped',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc(`teachers/${T1}`).set({ activated: true });
        await db.doc(`teachers/${T2}`).set({ activated: true });
        await db.doc('students/mine-a').set({ name: 'Alpha', email: 'a@s.gr', teacherUids: [T1] });
        await db.doc('students/mine-b').set({ name: 'Beta', email: 'b@s.gr', teacherUids: [T1, T2] });
        await db.doc('students/theirs').set({ name: 'Gamma', email: 'c@s.gr', teacherUids: [T2] });
        await db.doc('students/unclaimed').set({ name: 'Delta', email: 'd@s.gr', teacherUids: [], lastSeen: daysAgo(1) });
        // Nobody claimed them, and they have not signed in for 40 days.
        await db.doc('students/unclaimed-old').set({ name: 'Eta', email: 'g@s.gr', teacherUids: [], lastSeen: daysAgo(40) });
        // Written by a build that predates the initialisation: NO field at all.
        await db.doc('students/fieldless').set({ name: 'Epsilon', email: 'e@s.gr' });
        // A student with devtools putting a non-list where a list belongs.
        await db.doc('students/hostile').set({ name: 'Zeta', email: 'f@s.gr', teacherUids: 'T1' });
    });
});

const asT1 = () => env.authenticatedContext(T1).firestore();
// hub.html MCStudentQuery's unclaimed question.
const unclaimedQuery = (db) => db.collection('students').where('teacherUids', '==', [])
    .where('lastSeen', '>=', daysAgo(14));

// ---------------------------------------------------------------------------
// The scoped-list rule.
// ---------------------------------------------------------------------------

test('an UNFILTERED list is refused', async () => {
    await assertFails(asT1().collection('students').get());
});

test('a teacher CAN list the students they own', async () => {
    const snap = await assertSucceeds(
        asT1().collection('students').where('teacherUids', 'array-contains', T1).get());
    assert.deepEqual(snap.docs.map(d => d.id).sort(), ['mine-a', 'mine-b']);
});

test('a teacher CANNOT list another teacher\'s students', async () => {
    await assertFails(
        asT1().collection('students').where('teacherUids', 'array-contains', T2).get());
});

// ---------------------------------------------------------------------------
// The unclaimed half — the reason the list could not be one query.
// ---------------------------------------------------------------------------

test('a teacher CAN list students nobody owns yet', async () => {
    // Teachers build teams BEFORE students join, and joining is what stamps
    // the owner. Without the unclaimed case the panel that feeds team-building
    // by email is empty exactly when it is needed.
    const snap = await assertSucceeds(unclaimedQuery(asT1()).get());
    assert.deepEqual(snap.docs.map(d => d.id), ['unclaimed']);
});

test('but not every unclaimed student: only the ones seen lately', async () => {
    await assertFails(asT1().collection('students').where('teacherUids', '==', []).get());
    await assertFails(asT1().collection('students').where('teacherUids', '==', [])
        .where('lastSeen', '>=', daysAgo(31)).get());
    await assertFails(asT1().doc('students/unclaimed-old').get());
});

test('`== []` does NOT reach a document with no field — why the seed exists', async () => {
    // The whole reason student-login.html initialises `teacherUids: []`. If
    // the query ever starts returning `fieldless`, the seed is redundant; while it
    // does not, a student without it is invisible to every teacher.
    const snap = await assertSucceeds(unclaimedQuery(asT1()).get());
    assert.ok(!snap.docs.map(d => d.id).includes('fieldless'),
        'Firestore matched a missing field — the initialisation assumption has changed');
});

test('the two queries together are the whole panel', async () => {
    const db = asT1();
    const [mine, unclaimed] = await Promise.all([
        db.collection('students').where('teacherUids', 'array-contains', T1).get(),
        unclaimedQuery(db).get(),
    ]);
    const ids = [...new Set([...mine.docs, ...unclaimed.docs].map(d => d.id))].sort();
    assert.deepEqual(ids, ['mine-a', 'mine-b', 'unclaimed']);
    assert.ok(!ids.includes('theirs'), 'another teacher\'s student must never appear');
});

// ---------------------------------------------------------------------------
// The type guard — a denial-of-service a single student could have caused.
// ---------------------------------------------------------------------------

test('a student writing a non-list cannot blank a teacher\'s roster', async () => {
    // A student owns write on their own doc. Without `is list` in the rule the
    // `in` operator raises on a string, and a raised rule denies the WHOLE
    // query — one student's devtools would empty every teacher's panel.
    //
    // `array-contains` on a string field returns nothing, so the hostile doc
    // never enters the result set and both real queries still succeed.
    const db = asT1();
    await assertSucceeds(db.collection('students').where('teacherUids', 'array-contains', T1).get());
    const unclaimed = await assertSucceeds(unclaimedQuery(db).get());
    assert.ok(!unclaimed.docs.map(d => d.id).includes('hostile'));
});

// ---------------------------------------------------------------------------
// get() is scoped like delete, and the second door is shut.
// ---------------------------------------------------------------------------

test('a teacher gets a student by id only on the terms of deleting one', async () => {
    // Not any teacher, any student: a uid may look "unguessable", but a draft
    // carries its writer's uid (teamDrafts.writerUid), so any teacher could
    // take it and read the name and e-mail. No hub path needs more: Remove
    // and Restore are batch writes, the own-account read is a self-get.
    await assertSucceeds(asT1().doc('students/mine-a').get());
    await assertSucceeds(asT1().doc('students/unclaimed').get());
    await assertFails(asT1().doc('students/theirs').get());
});

test('/users can no longer be LISTED — the uid enumeration door', async () => {
    // Scoping /students alone is worth nothing if a teacher can list /users,
    // take every auth uid out of it, and get students/{uid} one at a time.
    await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc('users/some-student').set({ currentRole: 'critic' });
    });
    await assertFails(asT1().collection('users').get());
    // ...while every access the app actually makes — by document id — still works.
    await assertSucceeds(asT1().doc('users/some-student').get());
});

test('teardown', async () => { await env.cleanup(); });
