/**
 * Research data belongs to the account that wrote it.
 *
 *   - sessions and events: created only with the writer's own uid as
 *     userId, and a session's userId never changes after, so only its
 *     writer saves it again (a session older than the stamp takes its
 *     first writer's);
 *   - a session's arm (condition) is set while it has none and then changes
 *     only to the current arm of the session's team, which only teachers
 *     write (a teacher's mid-lesson correction);
 *   - the erasure markers are the deletion script's alone: no client sets,
 *     changes or clears them, on a session or an event;
 *   - session_flags are read by the teacher who owns the session, or an
 *     admin.
 *
 * Each payload is the one the app sends: la-module.js sessionData and
 * logEvent's envelope through firebase-service.js (saveSession, _eventDoc),
 * condition-system.js syncConditionToFirebase, and hub.html's
 * condition_assigned event.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, getDoc, getDocs, setDoc, addDoc, collection, serverTimestamp, deleteField,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-research-ownership',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed({
        'teachers/t1': { name: 'T', email: 't1@school.gr', uid: 't1', activated: true },
        'teachers/t2': { name: 'U', email: 't2@school.gr', uid: 't2', activated: true },
        'teachers/admin-uid': { name: 'A', email: 'a@school.gr', uid: 'admin-uid', activated: true, isAdmin: true },
        'teams/T001': { name: 'Team A', createdBy: 't1', classId: 'C01', condition: 'AR_ASYMMETRIC', roster: [] },
        'teams/T002': { name: 'Team B', createdBy: 't1', classId: 'C01', condition: 'AR_SYMMETRIC', roster: [] },
    });
});

async function seed(docs) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        for (const [path, data] of Object.entries(docs)) await setDoc(doc(ctx.firestore(), path), data);
    });
}

const anon = (uid) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const teacher = (uid) => testEnv.authenticatedContext(uid, { email: `${uid}@school.gr`, email_verified: true }).firestore();
const unauth = () => testEnv.unauthenticatedContext().firestore();

// la-module.js sessionData as firebase-service.js saveSession sends it (merge).
function sessionDoc(extra = {}) {
    return {
        sessionId: 'sess_1', participantId: 'S001', startTime: '2026-11-20T09:00:00.000Z', endTime: null,
        teamName: 'Team A', role: 'navigator', scenarioId: 'hvac-refrigeration-01', specialization: 'hvac',
        classCode: 'MARS-ABCD', className: 'B1', teamId: 'T001', classId: 'C01', teacherUid: 't1',
        condition: 'AR_ASYMMETRIC',
        device: { userAgent: 'UA', platform: 'iPad', language: 'el', screenWidth: 1024, screenHeight: 768, touchSupport: true },
        weekNumber: 3, scaffoldingLevelPerSession: null, cefrLevelPerSession: 'B1', scaffoldingIntensityDelivered: [],
        userId: 'stu-1', savedAt: serverTimestamp(), ...extra,
    };
}
// condition-system.js syncConditionToFirebase's merge.
const armMerge = (condition, uid = 'stu-1') => ({
    condition, conditionSetAt: '2026-11-20T09:05:00.000Z', conditionSetBy: 'team_doc_watch', userId: uid,
});
// logEvent's envelope through firebase-service.js _eventDoc.
function eventDoc(extra = {}) {
    return {
        eventId: 'evt_1763629200000_ab12cd', sessionId: 'sess_1', participantId: 'S001', teacherUid: 't1',
        classSessionId: 'session_1763629100000', teamId: 'T001', eventType: 'location_visit',
        timestamp: '2026-11-20T09:00:00.000Z',
        data: { locationIndex: 0, locationName: 'Reception', scenarioId: 'hvac-refrigeration-01', timestamp: '2026-11-20T09:00:00.000Z' },
        userId: 'stu-1', savedAt: serverTimestamp(), ...extra,
    };
}
const MARKERS = { _erasurePending: true, _erasureRequestId: 'req-1', _erasureMarkedAt: '2026-11-21T10:00:00.000Z' };

// ── sessions: the writer's stamp ────────────────────────────────────────────

test('a session is created only with its writer\'s own uid as userId', async () => {
    const db = anon('stu-1');
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ userId: 'stu-2' }), { merge: true }));
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ userId: null }), { merge: true }));
    const { userId, ...unstamped } = sessionDoc();
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), unstamped, { merge: true }));
    await assertFails(setDoc(doc(unauth(), 'sessions/sess_1'), sessionDoc({ userId: null }), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
});

test('condition-system.js may create the session first, stamped with its writer', async () => {
    const db = anon('stu-1');
    const { userId, ...unstamped } = armMerge('AR_ASYMMETRIC');
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), unstamped, { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), armMerge('AR_ASYMMETRIC'), { merge: true }));
    // la-module.js's first save then lands on the same doc.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
});

test('only the writer saves a session again, and its userId never changes', async () => {
    const own = anon('stu-1');
    await assertSucceeds(setDoc(doc(own, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    // The heartbeat and the end.
    await assertSucceeds(setDoc(doc(own, 'sessions/sess_1'),
        sessionDoc({ lastActivityAt: '2026-11-20T09:02:00.000Z', endTime: '2026-11-20T09:40:00.000Z' }), { merge: true }));
    const other = anon('stu-2');
    await assertFails(setDoc(doc(other, 'sessions/sess_1'), sessionDoc({ userId: 'stu-2' }), { merge: true }),
        'another account re-stamps the session');
    const { userId, ...unstamped } = sessionDoc({ endTime: '2026-11-20T09:41:00.000Z' });
    await assertFails(setDoc(doc(other, 'sessions/sess_1'), unstamped, { merge: true }),
        'another account writes under the stored stamp');
    await assertFails(setDoc(doc(own, 'sessions/sess_1'), { userId: null }, { merge: true }),
        'the writer clears its own stamp');
});

test('a session older than the stamp takes its first writer\'s, and keeps it', async () => {
    await seed({ 'sessions/sess_old': { sessionId: 'sess_old', participantId: 'S001', teacherUid: 't1', teamId: 'T001' } });
    await assertSucceeds(setDoc(doc(anon('stu-1'), 'sessions/sess_old'),
        sessionDoc({ sessionId: 'sess_old' }), { merge: true }));
    await assertFails(setDoc(doc(anon('stu-2'), 'sessions/sess_old'),
        sessionDoc({ sessionId: 'sess_old', userId: 'stu-2' }), { merge: true }));
});

// ── sessions: the arm ───────────────────────────────────────────────────────

test('a session\'s arm is set while it has none, from not_assigned or absent', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ condition: 'not_assigned' }), { merge: true }));
    // The authoritative team read at boot (app.js setCondition), any arm.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), armMerge('PAPER_SYMMETRIC'), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_2'), armMerge('AR_SYMMETRIC'), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_3'),
        sessionDoc({ sessionId: 'sess_3', condition: 'AR_SYMMETRIC' }), { merge: true }));
});

test('the heartbeat re-sends the arm unchanged', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), armMerge('AR_ASYMMETRIC'), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ progressPercentage: 40 }), { merge: true }));
});

test('a set arm changes only to the arm its team now has', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    // T001 is AR_ASYMMETRIC: any other arm, or none, is refused.
    for (const arm of ['AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'not_assigned']) {
        await assertFails(setDoc(doc(db, 'sessions/sess_1'), armMerge(arm), { merge: true }), arm);
        await assertFails(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ condition: arm }), { merge: true }), arm);
    }
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), { condition: null, userId: 'stu-1' }, { merge: true }));
    // The teacher corrects the team's arm mid-lesson; the device follows
    // (condition-system.js, then la-module.js's next save).
    await seed({ 'teams/T001': { name: 'Team A', createdBy: 't1', classId: 'C01', condition: 'AR_SYMMETRIC', roster: [] } });
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), armMerge('AR_SYMMETRIC'), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ condition: 'AR_SYMMETRIC' }), { merge: true }));
});

test('a team switch carries the new team\'s arm; a team without a doc moves no arm', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'),
        sessionDoc({ teamId: 'T002', classId: 'C01', condition: 'AR_SYMMETRIC' }), { merge: true }));
    await assertFails(setDoc(doc(db, 'sessions/sess_1'),
        sessionDoc({ teamId: 'T009', condition: 'PAPER_SYMMETRIC' }), { merge: true }));
    await assertFails(setDoc(doc(db, 'sessions/sess_1'),
        sessionDoc({ teamId: 'code_MARS-ABCD', condition: 'PAPER_SYMMETRIC' }), { merge: true }));
});

// ── the erasure markers ─────────────────────────────────────────────────────

test('no client sets, changes or clears the erasure markers on a session', async () => {
    const db = anon('stu-1');
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ _erasurePending: false }), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    await assertFails(setDoc(doc(db, 'sessions/sess_1'), { _erasurePending: true, userId: 'stu-1' }, { merge: true }));
    // A session the deletion script has marked takes no further client write.
    await seed({ 'sessions/sess_m': { ...sessionDoc({ sessionId: 'sess_m', savedAt: null }), ...MARKERS } });
    const m = 'sessions/sess_m';
    await assertFails(setDoc(doc(db, m), sessionDoc({ sessionId: 'sess_m', progressPercentage: 60 }), { merge: true }));
    await assertFails(setDoc(doc(db, m), {
        _erasurePending: deleteField(), _erasureRequestId: deleteField(), _erasureMarkedAt: deleteField(),
    }, { merge: true }));
    await assertFails(setDoc(doc(db, m), sessionDoc({ sessionId: 'sess_m' })), 'a full overwrite drops them');
});

test('no event carries an erasure marker', async () => {
    const db = anon('stu-1');
    await assertSucceeds(addDoc(collection(db, 'events'), eventDoc()));
    for (const [k, v] of Object.entries(MARKERS)) {
        await assertFails(addDoc(collection(db, 'events'), eventDoc({ [k]: v })), k);
    }
    await assertFails(addDoc(collection(db, 'events'), eventDoc({ _erasurePending: false })));
});

// ── events: the writer's stamp ──────────────────────────────────────────────

test('an event is created only with its writer\'s own uid as userId', async () => {
    const db = anon('stu-1');
    await assertSucceeds(addDoc(collection(db, 'events'), eventDoc()));
    await assertFails(addDoc(collection(db, 'events'), eventDoc({ userId: 'stu-2' })));
    await assertFails(addDoc(collection(db, 'events'), eventDoc({ userId: null })));
    const { userId, ...unstamped } = eventDoc();
    await assertFails(addDoc(collection(db, 'events'), unstamped));
});

test('the hub\'s condition_assigned event carries its teacher as the writer', async () => {
    const hubEvent = (extra = {}) => ({
        eventType: 'condition_assigned', className: 'B1', condition: 'AR_SYMMETRIC',
        assignedBy: 't1', teacherUid: 't1', userId: 't1', timestamp: serverTimestamp(), ...extra,
    });
    await assertSucceeds(addDoc(collection(teacher('t1'), 'events'), hubEvent()));
    const { userId, ...unstamped } = hubEvent();
    await assertFails(addDoc(collection(teacher('t1'), 'events'), unstamped));
    await assertFails(addDoc(collection(teacher('t2'), 'events'), hubEvent()));
});

// ── session_flags ───────────────────────────────────────────────────────────

test('a session flag is read by the session\'s teacher or an admin, and listed by an admin', async () => {
    await seed({
        'sessions/sess_1': { sessionId: 'sess_1', teacherUid: 't1', userId: 'stu-1' },
        'session_flags/sess_1': { ar_technical_issue: true, used_backup_paper: null, updatedAt: '2026-11-20T10:00:00.000Z' },
        'session_flags/sess_gone': { ar_technical_issue: false, used_backup_paper: true, updatedAt: '2026-11-20T10:00:00.000Z' },
    });
    await assertSucceeds(getDoc(doc(teacher('t1'), 'session_flags/sess_1')));
    await assertSucceeds(getDoc(doc(teacher('admin-uid'), 'session_flags/sess_1')));
    await assertSucceeds(getDoc(doc(teacher('admin-uid'), 'session_flags/sess_gone')));
    await assertFails(getDoc(doc(teacher('t2'), 'session_flags/sess_1')), 'another teacher');
    await assertFails(getDoc(doc(anon('stu-1'), 'session_flags/sess_1')), 'the session\'s own student');
    await assertFails(getDoc(doc(unauth(), 'session_flags/sess_1')));
    await assertFails(getDoc(doc(teacher('t1'), 'session_flags/sess_gone')), 'a flag with no session');
    await assertFails(getDocs(collection(teacher('t1'), 'session_flags')));
    await assertSucceeds(getDocs(collection(teacher('admin-uid'), 'session_flags')));
});
