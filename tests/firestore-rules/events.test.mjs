/**
 * Firestore rules: `events`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    collection,
    addDoc,
    writeBatch,
    query,
    where,
    orderBy,
    serverTimestamp,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    designatedAdmin,
    TEACHER_A,
    TEACHER_B,
    seedTeacher,
    seedIsolationFixtures,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-events');

// =====================================================================
// sessions / events — research data, anonymous-friendly create, auth read
// =====================================================================

test('events: a signed-in session posts an event-shaped doc; anything else is refused', async () => {
    // The hub's condition_assigned event carries a server timestamp; the
    // student stream an ISO string. Both stay valid.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'scenario_started', timestamp: serverTimestamp(), userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventId: 'evt_1_abc', sessionId: 'sess_1', participantId: 'S001', teacherUid: null,
        classSessionId: null, teamId: 'T001', eventType: 'location_visit',
        timestamp: '2026-11-19T09:00:00.000Z', data: { locationIndex: 2 }, userId: 'stu-1',
        savedAt: serverTimestamp(),
    }));
    // No sign-in; no event type; script in the event type (the dashboard
    // rendered it); a foreign userId; an over-long id.
    await assertFails(addDoc(collection(unauth(), 'events'), { eventType: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'), { type: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: '<img src=x onerror=alert(1)>' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', userId: 'someone-else' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', participantId: 'S'.repeat(200) }));
});

test('events: unauth read denied', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `events/${id}`)));
});

// =====================================================================
// sessions / events — SERVER-SIDE PER-TEACHER ISOLATION.
// Every session/event is stamped with the owning teacher's uid
// (`teacherUid`, resolved from the classSessions doc at class-join time).
// A teacher reads only their own stamp; admins read everything; legacy
// docs without the stamp are admin-only. Anonymous students keep full
// create ability but gain NO read access — not to their own class's
// data, and especially not to other classes'.
// =====================================================================

test('events isolation: teacher A CAN read own event, CANNOT read teacher B\'s', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-b')));
});

test('events isolation: a revoked teacher cannot get or list their own stamped events', async () => {
    await seedIsolationFixtures();
    await seedTeacher(TEACHER_A, { activated: false });
    const db = authed(TEACHER_A);
    await assertFails(getDoc(doc(db, 'events/evt-a')));
    await assertFails(getDocs(query(collection(db, 'events'), where('teacherUid', '==', TEACHER_A))));
});

test('events isolation: anonymous-authed student CANNOT read events', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
});

test('events isolation: admin CAN read all; legacy event is admin-only', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-b')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-legacy')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
});

test('events isolation: teacher\'s scoped per-session LIST query succeeds', async () => {
    await seedIsolationFixtures();
    // The exact getEventsForSession shape for non-admins.
    const snap = await assertSucceeds(getDocs(query(
        collection(authed(TEACHER_A), 'events'),
        where('teacherUid', '==', TEACHER_A),
        where('sessionId', '==', 'sess-a'),
        orderBy('timestamp', 'asc')
    )));
    assert.equal(snap.size, 1);
});

test('events isolation: UNSCOPED events list by non-admin teacher is denied; admin OK', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(collection(authed(TEACHER_A), 'events')));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'events')));
});

test('events isolation: anonymous create still allowed (stamped and unstamped)', async () => {
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: TEACHER_A,
        timestamp: '2026-06-02T09:05:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: null,
        timestamp: '2026-06-02T09:06:00Z',
        userId: 'stu-1',
    }));
});

test('events isolation: the event log stays immutable — updates denied for everyone', async () => {
    await seedIsolationFixtures();
    await assertFails(updateDoc(doc(unauth(), 'events/evt-a'), { eventType: 'tampered' }));
    await assertFails(updateDoc(doc(authed(TEACHER_A), 'events/evt-a'), { teacherUid: TEACHER_B }));
    await assertFails(updateDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'tampered' }));
    // Nor its time alone, which only the account that sent it may move.
    for (const who of [unauth(), anonymous('stu-1'), authed(TEACHER_A), authed('admin-uid')]) {
        await assertFails(updateDoc(doc(who, 'events/evt-a'), { savedAt: serverTimestamp() }));
    }
});

// ── the same event sent again ───────────────────────────────────────────────
//
// A phone that is not sure that an event arrived sends it again (the page closed
// or the line dropped before the answer came). Each copy used to go under a
// random id: in a trial lesson of 8 phones on 1 January 2027, 915 events were
// 1,046 documents. Now an event is stored under its own id, and the second copy
// lands on the first, which the rules refused (there was no update rule): the
// phone could not tell "it is there" from a refusal and tried on every load.
const sent = (extra = {}) => ({
    eventId: 'evt_1_abc', sessionId: 'sess_1', participantId: 'S001', teacherUid: TEACHER_A,
    classSessionId: 'session_1', teamId: 'T001', eventType: 'decision_made', timestamp: '2026-11-19T09:00:00.000Z',
    data: { locationIndex: 1, optionId: 'b', correct: true, seconds: 41.5, votes: { navigator: 'b', critic: 'a' }, missing: [], note: null },
    userId: 'stu-1', savedAt: serverTimestamp(), ...extra,
});
const again = (who, payload, id = 'evt_1_abc') => setDoc(doc(who, 'events/' + id), payload);
const stored = async (id = 'evt_1_abc') => {
    let data;
    await testEnv.withSecurityRulesDisabled(async (ctx) => { data = (await getDoc(doc(ctx.firestore(), 'events/' + id))).data(); });
    return data;
};

test('events: the same event sent again is taken, stays one document and says the same', async () => {
    const db = anonymous('stu-1');
    await assertSucceeds(again(db, sent()));
    const first = await stored();
    await assertSucceeds(again(db, sent()));
    // And in the batch of a replay, beside events that are new.
    const batch = writeBatch(db);
    batch.set(doc(db, 'events/evt_0_new'), sent({ eventId: 'evt_0_new' }));
    batch.set(doc(db, 'events/evt_1_abc'), sent());
    batch.set(doc(db, 'events/evt_2_new'), sent({ eventId: 'evt_2_new' }));
    await assertSucceeds(batch.commit());
    const { savedAt: then, ...before } = first;
    const { savedAt: now, ...after } = await stored();
    assert.deepEqual(after, before);
    assert.ok(now.toMillis() >= then.toMillis(), 'only the time of saving moves on');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        assert.equal((await getDocs(collection(ctx.firestore(), 'events'))).size, 3);
    });
});

test('events: what an event says cannot be changed by sending it again', async () => {
    const db = anonymous('stu-1');
    await assertSucceeds(again(db, sent()));
    const changed = {
        'another answer': { data: { ...sent().data, optionId: 'c' } },
        'a value deep in the data': { data: { ...sent().data, votes: { navigator: 'b', critic: 'b' } } },
        'another type': { eventType: 'location_visit' },
        'another time': { timestamp: '2026-11-19T09:00:01.000Z' },
        'another student': { participantId: 'S002' },
        'another team': { teamId: 'T002' },
        'another teacher': { teacherUid: TEACHER_B },
        'one field more': { className: 'HVAC 2B' },
        'an erasure marker': { _erasurePending: true },
    };
    for (const [what, extra] of Object.entries(changed)) await assertFails(again(db, sent(extra))).catch((e) => { throw new Error(what + ': ' + e.message); });
    const { data, ...less } = sent();
    await assertFails(again(db, less));
    // The time is the server's.
    await assertFails(again(db, sent({ savedAt: '2026-11-19T09:00:02.000Z' })));
    await assertFails(again(db, sent({ savedAt: null })));
    const { savedAt, ...timeless } = sent();
    await assertFails(again(db, timeless));
    assert.equal((await stored()).data.optionId, 'b');
});

test('events: only the account that sent an event sends it again', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(again(anonymous('stu-1'), sent()));
    // A phone that changed hands, the class's teacher, an admin: as
    // themselves, or under the first student's stamp.
    for (const [uid, who] of [['stu-2', anonymous('stu-2')], [TEACHER_A, authed(TEACHER_A)], ['admin-uid', authed('admin-uid')]]) {
        await assertFails(again(who, sent({ userId: uid })));
        await assertFails(again(who, sent()));
        await assertFails(updateDoc(doc(who, 'events/evt_1_abc'), { userId: uid, savedAt: serverTimestamp() }));
    }
    await assertFails(again(unauth(), sent()));
    assert.equal((await stored()).userId, 'stu-1');
});

test('events: an event the erasure marked or rewrote does not come back from a phone', async () => {
    const db = anonymous('stu-1');
    const at = new Date('2026-11-19T09:00:02.000Z');
    const { userId, participantId, ...unnamed } = sent({ savedAt: at });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const fs = ctx.firestore();
        await setDoc(doc(fs, 'events/evt_marked'), sent({ eventId: 'evt_marked', savedAt: at, _erasurePending: true }));
        await setDoc(doc(fs, 'events/evt_record'), { ...unnamed, eventId: 'evt_record', teamRecord: true });
        // A teammate's event whose sender's account was taken out.
        await setDoc(doc(fs, 'events/evt_mate'), { ...unnamed, eventId: 'evt_mate', participantId: 'S002' });
    });
    await assertFails(again(db, sent({ eventId: 'evt_marked' }), 'evt_marked'));
    await assertFails(again(db, sent({ eventId: 'evt_record' }), 'evt_record'));
    await assertFails(again(db, sent({ eventId: 'evt_mate', participantId: 'S002' }), 'evt_mate'));
});

// The event stream is APPEND-ONLY for every client: "The behavioural
// telemetry is held as an immutable event stream ... an append-only stream
// can be audited and replayed." No client deletes an event, admins
// included (the LA Dashboard has no Clear Data). The right to erasure runs through the Admin SDK
// processor, which rules do not govern.
test('events: append-only — no client deletes an event, the admins included', async () => {
    await seedIsolationFixtures();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        // The designated admin, signed in with the admin claim, isAdmin set.
        await setDoc(doc(ctx.firestore(), 'teachers/designated-admin'), { activated: true, isAdmin: true });
    });
    await assertFails(deleteDoc(doc(unauth(), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
    // The owning teacher.
    await assertFails(deleteDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    // An admin teacher (isAdmin), on a stamped and on an unstamped event.
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
    // The designated admin (the claim).
    await assertFails(deleteDoc(doc(designatedAdmin('designated-admin'), 'events/evt-b')));
    // A batch is no way round it.
    const db = authed('admin-uid');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'events/evt-a'));
    batch.delete(doc(db, 'events/evt-b'));
    await assertFails(batch.commit());
    // The stream still takes new events, and the admin still reads them all.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'hint_usage', sessionId: 'sess-x', teacherUid: TEACHER_A, timestamp: '2026-06-02T09:07:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-a')));
    // Overwriting an event with set() is an update: denied too.
    await assertFails(setDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'replaced' }));
});

test('events: unauth client CANNOT delete', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(unauth(), `events/${id}`)));
});

test('events: authed non-admin teacher CANNOT delete (admin gate)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/regular-uid'),
            { isAdmin: false });
    });
    await assertFails(deleteDoc(doc(authed('regular-uid'), `events/${id}`)));
});

// Was "admin teacher CAN delete (Clear Data path)". The manuscript's
// append-only stream replaces it: no client deletes an event, admins included
// (see "events: append-only" above).
test('events: admin teacher CANNOT delete either (append-only)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertFails(deleteDoc(doc(authed('admin-uid'), `events/${id}`)));
});
