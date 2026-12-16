/**
 * Study-data integrity: the documents students and teachers write are the
 * shape their writers produce, and no bigger.
 *
 * A rule that caps only the fields it names would let every other key, or
 * the contents of a named list, through at any size, so one write could
 * park ~1 MiB (the Spark plan holds 1 GiB in all). Each key list below is
 * the writers' own, derived from the code (the file:line is beside each
 * rule in firestore.rules), so no legitimate field is refused:
 *   - sessions: a key list, bounded device / metrics / scaffolding fields;
 *     the participant, the start and the doc's own id are write-once (a
 *     provisional S001-xxxx may still become its reserved S001);
 *   - conditions: condition-system.js's keys and a server timestamp;
 *   - events: savedAt and a Timestamp `timestamp` are server time (the
 *     backup reads events incrementally by them);
 *   - users/{self} and teachers/{self}: the keys their writers use;
 *   - pendingSubmissions.vocabUsed, teamDrafts.role / fields / checks, and
 *     finalizedBy are bounded;
 *   - pseudonymised_ids_meta holds only `studentCounter` and `latest`;
 *   - customScenarios ids belong to their creator (`${uid}__...`).
 *
 * Case 11 pins kiosk sign-in: the questionnaire and micro-survey writes need
 * a signed-in caller, and the same writes without a sign-in are refused.
 *
 * Run via:  cd tests && npm run test:rules
 *
 * --test-concurrency=1 IS REQUIRED — see the note in
 * student-readable-secrets.test.mjs.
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
import { doc, setDoc, updateDoc, addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-test',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/t1'), { name: 'T', email: 't@school.gr', uid: 't1', activated: true });
    });
});

const anon = (uid) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const person = (uid) => testEnv.authenticatedContext(uid, { email: `${uid}@school.gr`, email_verified: true }).firestore();
const teacher = () => testEnv.authenticatedContext('t1', { email: 't@school.gr', email_verified: true }).firestore();
const big = 'x'.repeat(20000);

// What la-module.js + firebase-service.js send on the first heartbeat.
function sessionDoc(extra = {}) {
    return {
        sessionId: 'sess_1', participantId: 'S001', startTime: '2026-11-20T09:00:00.000Z', endTime: null,
        teamName: 'Team A', role: 'navigator', scenarioId: 'hvac-01', specialization: 'hvac',
        classCode: 'MARS-ABCD', className: 'B1', teamId: 'T001', classId: 'C01', teacherUid: 't1',
        condition: 'AR_ASYMMETRIC',
        device: { userAgent: 'UA', platform: 'iPad', language: 'el', screenWidth: 1024, screenHeight: 768, touchSupport: true },
        weekNumber: 3, scaffoldingLevelPerSession: null, cefrLevelPerSession: 'B1',
        scaffoldingIntensityDelivered: [{ locationIndex: 0, intensityScore: 2 }],
        lastActivityAt: '2026-11-20T09:01:00.000Z', currentLocationIndex: 0, progressPercentage: 50,
        collaborationMetrics: { interdependenceScore: 0.4, infoSharingEvents: 2 },
        userId: 'stu-1', savedAt: serverTimestamp(), ...extra,
    };
}

test('case 1: the session the app writes is accepted, created and re-saved', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc(), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'),
        sessionDoc({ lastActivityAt: '2026-11-20T09:02:00.000Z', endTime: '2026-11-20T09:40:00.000Z' }), { merge: true }));
    // condition-system.js merges its fields onto the same doc: here the
    // team's arm, which the teacher has just corrected.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T001'), { name: 'Team A', createdBy: 't1', condition: 'AR_SYMMETRIC' });
    });
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'),
        { condition: 'AR_SYMMETRIC', conditionSetAt: '2026-11-20T09:03:00.000Z', conditionSetBy: 'teacher', userId: 'stu-1' }, { merge: true }));
    // A localStorage replay may carry _truncated.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ _truncated: true, condition: 'AR_SYMMETRIC' }), { merge: true }));
    // condition-system.js may create the doc first, with only its fields.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_2'),
        { condition: 'AR_SYMMETRIC', conditionSetAt: '2026-11-20T09:03:00.000Z', conditionSetBy: 'teacher', userId: 'stu-1' }, { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_2'), sessionDoc({ sessionId: 'sess_2', condition: 'AR_SYMMETRIC' }), { merge: true }));
});

test('case 2: a session takes no unnamed key and no oversized device, metrics or list', async () => {
    const db = anon('stu-1');
    await assertFails(setDoc(doc(db, 'sessions/s'), sessionDoc({ padding: big })));
    await assertFails(setDoc(doc(db, 'sessions/s'), sessionDoc({ device: { userAgent: 'UA', blob: big } })));
    await assertFails(setDoc(doc(db, 'sessions/s'), sessionDoc({ collaborationMetrics: { interdependenceScore: 1, blob: big } })));
    await assertFails(setDoc(doc(db, 'sessions/s'), sessionDoc({
        scaffoldingIntensityDelivered: Array.from({ length: 401 }, (_, i) => ({ locationIndex: i })),
    })));
    await assertFails(setDoc(doc(db, 'sessions/s'), sessionDoc({ savedAt: Timestamp.fromMillis(Date.parse('2030-01-01')) })),
        'savedAt is the server\'s time');
});

test('case 3: a session\'s participant, start and id are write-once', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc()));
    const other = anon('stu-2');
    for (const change of [{ participantId: 'S002' }, { startTime: '2026-01-01T00:00:00.000Z' }, { sessionId: 'sess_9' }]) {
        await assertFails(setDoc(doc(other, 'sessions/sess_1'), sessionDoc({ userId: 'stu-2', ...change }), { merge: true }),
            `changed ${Object.keys(change)[0]}`);
    }
    // A team switch before a resume re-sends teamId / classId: still fine.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_1'), sessionDoc({ teamId: 'T002', classId: 'C02' }), { merge: true }));
    // A provisional id becomes the reserved one.
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_p'), sessionDoc({ sessionId: 'sess_p', participantId: 'S004-k3f9x2q' })));
    await assertSucceeds(setDoc(doc(db, 'sessions/sess_p'), sessionDoc({ sessionId: 'sess_p', participantId: 'S007' }), { merge: true }));
    await assertFails(setDoc(doc(db, 'sessions/sess_p'), sessionDoc({ sessionId: 'sess_p', participantId: 'S008' }), { merge: true }));
});

test('case 4: conditions are condition-system.js\'s keys and a server timestamp', async () => {
    const db = anon('stu-1');
    const c = { condition: 'AR_ASYMMETRIC', setAt: '2026-11-20T09:00:00.000Z', teamName: 'A', setBy: 'class_assignment',
        sessionId: 'sess_1', teamId: 'T001', specialization: 'hvac', timestamp: serverTimestamp() };
    await assertSucceeds(addDoc(collection(db, 'conditions'), c));
    await assertFails(addDoc(collection(db, 'conditions'), { ...c, padding: big }));
    await assertFails(addDoc(collection(db, 'conditions'), { ...c, timestamp: Timestamp.fromMillis(0) }));
});

test('case 5: an event\'s server-time fields are the server\'s', async () => {
    const db = anon('stu-1');
    const e = { eventType: 'tap', sessionId: 's', participantId: 'S001', timestamp: '2026-11-20T09:00:00.000Z', data: {}, userId: 'stu-1', savedAt: serverTimestamp() };
    await assertSucceeds(addDoc(collection(db, 'events'), e));
    await assertSucceeds(addDoc(collection(db, 'events'), { eventType: 'condition_assigned', timestamp: serverTimestamp(), userId: 'stu-1' }));
    await assertFails(addDoc(collection(db, 'events'), { ...e, savedAt: Timestamp.fromMillis(Date.parse('2030-01-01')) }));
    await assertFails(addDoc(collection(db, 'events'), { eventType: 'tap', timestamp: Timestamp.fromMillis(0) }));
});

test('case 6: users/{self} takes its writer\'s keys only', async () => {
    const db = anon('u1');
    await assertSucceeds(setDoc(doc(db, 'users/u1'), { email: 'a@b.gr', displayName: 'A', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/u1'), { padding: big }, { merge: true }));
    await assertFails(setDoc(doc(db, 'users/u1'), { displayName: big }, { merge: true }));
});

test('case 7: teachers/{self} takes the profile fields, and a legacy field on the doc blocks nothing', async () => {
    const db = teacher();
    await assertSucceeds(setDoc(doc(db, 'teachers/t1'), { name: 'T', email: 't@school.gr', uid: 't1', createdAt: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(doc(db, 'teachers/t1'), { padding: big }, { merge: true }));
    await assertFails(setDoc(doc(db, 'teachers/t1'), { name: big }, { merge: true }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/t1'), { lastLoginFromAnOlderBuild: 'x' }, { merge: true });
    });
    await assertSucceeds(setDoc(doc(db, 'teachers/t1'), { pseudonymousTeacherId: 'TCH1' }, { merge: true }));
    // A new profile holds only the profile fields (and is made by a
    // verified account under its sign-in e-mail: teacher-gating.test.mjs).
    const fresh = testEnv.authenticatedContext('t2', { email: 't2@school.gr', email_verified: true }).firestore();
    await assertSucceeds(setDoc(doc(fresh, 'teachers/t2'), { name: 'N', email: 't2@school.gr', uid: 't2', activated: false, createdAt: serverTimestamp() }));
    const fresh3 = testEnv.authenticatedContext('t3', { email: 't3@school.gr', email_verified: true }).firestore();
    await assertFails(setDoc(doc(fresh3, 'teachers/t3'), { name: 'N', email: 't3@school.gr', uid: 't3', activated: false, padding: big }));
});

test('case 8: a pending submission\'s vocabulary and a draft\'s fields are bounded', async () => {
    const db = person('stu-1');
    const p = { teamId: 'code_ABCD', recorderStudentId: 'S001', submittedByRole: 'recorder', scenarioId: 'hvac-01',
        locationIndex: 0, responseText: 'text', userText: 'text', wordCount: 1, timeSpentSec: 30.5,
        vocabUsed: ['valve', 'pump'], recordedAt: serverTimestamp(), pendingUntilMs: Date.now() + 30000,
        status: 'pending', version: 1 };
    await assertSucceeds(setDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc0'), p));
    await assertFails(setDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc1'), { ...p, locationIndex: 1, vocabUsed: [big, big] }));
    await assertFails(setDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc1'), { ...p, locationIndex: 1, status: 'whatever' }));
    // The commit stamps a short S###.
    await assertSucceeds(updateDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc0'),
        { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: 'S002' }));
    await assertSucceeds(setDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc2'), { ...p, locationIndex: 2 }));
    await assertFails(updateDoc(doc(db, 'pendingSubmissions/code_ABCD__hvac-01__loc2'),
        { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: big }));

    const d = { teamId: 'code_ABCD', scenarioId: 'hvac-01', locationIndex: 0, text: 'draft', role: 'recorder',
        updatedAt: Date.now(), writerUid: 'stu-1', fields: ['a', 'b'], checks: [true, false], fieldCount: 2, checkCount: 2 };
    await assertSucceeds(setDoc(doc(db, 'teamDrafts/code_ABCD__hvac-01__loc0'), d));
    await assertFails(setDoc(doc(db, 'teamDrafts/code_ABCD__hvac-01__loc0'), { ...d, role: big }));
    await assertFails(setDoc(doc(db, 'teamDrafts/code_ABCD__hvac-01__loc0'), { ...d, fields: [big, big, big, big] }));
    await assertFails(setDoc(doc(db, 'teamDrafts/code_ABCD__hvac-01__loc0'), { ...d, checks: [big] }));
});

test('case 9: pseudonymised_ids_meta holds studentCounter and latest, nothing else', async () => {
    const db = anon('stu-1');
    await assertSucceeds(setDoc(doc(db, 'pseudonymised_ids_meta/latest'),
        { updatedAt: '2026-11-20T09:00:00.000Z', counts: { students: 3, teams: 1, classrooms: 1 } }, { merge: true }));
    await assertFails(setDoc(doc(db, 'pseudonymised_ids_meta/anything'), { padding: big }));
    await assertFails(setDoc(doc(db, 'pseudonymised_ids_meta/latest'), { counts: { students: big } }, { merge: true }));
    await assertFails(setDoc(doc(db, 'pseudonymised_ids_meta/latest'), { padding: big }, { merge: true }));
});

test('case 10: a custom scenario id belongs to the teacher who creates it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/t2'), { name: 'U', email: 'u@school.gr', uid: 't2', activated: true });
    });
    const db = teacher();
    await assertSucceeds(setDoc(doc(db, 'customScenarios/t1__hvac-01'), { id: 'hvac-01', ownerUid: 't1' }));
    await assertFails(setDoc(doc(db, 'customScenarios/t2__hvac-01'), { id: 'hvac-01', ownerUid: 't1' }),
        'a colleague\'s id, squatted');
    await assertFails(setDoc(doc(db, 'customScenarios/hvac-01'), { id: 'hvac-01', ownerUid: 't1' }));
    await assertFails(setDoc(doc(db, 'customScenarios/t1__'), { id: '', ownerUid: 't1' }));
});

test('case 11: the paper arm and the questionnaire write signed in, anonymously will do', async () => {
    // research-questionnaire.html and paper-survey.html sign in anonymously
    // before they write (js/kiosk-auth.js), so these two collections need a
    // signed-in caller (and keep their shape checks). The same documents
    // sent without a sign-in are refused.
    const wave = { id: 'q_T1_S001_1', timepoint: 'T1', studentId: 'S001', classId: 'B1', timestamp: '2026-11-20T09:00:00.000Z',
        age: 16, gender: 'female', l1: 'greek', years_english: 8, prior_ar_experience: 0, prior_vr_experience: 1 };
    for (let i = 1; i <= 8; i++) wave[`sflcas_${i}`] = 3;
    for (let i = 1; i <= 5; i++) { wave[`wtc_meaning_${i}`] = 4; wave[`wtc_form_${i}`] = 4; }
    const micro = { id: 'micro_1', stationId: 'paper_B1_W1_S1', studentId: 'P_1f4a9c22', timestamp: '2026-11-20T09:00:00.000Z',
        selfSharedInfo: true, speakingAmount: 3, teamDiscussed: false };
    const unauthenticated = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(unauthenticated, 'questionnaires/q_T1_S001_1'), wave));
    await assertFails(setDoc(doc(unauthenticated, 'paper_micro_surveys/micro_1'), micro));
    const kiosk = anon('kiosk-1');
    await assertSucceeds(setDoc(doc(kiosk, 'questionnaires/q_T1_S001_1'), wave));
    await assertSucceeds(setDoc(doc(kiosk, 'paper_micro_surveys/micro_1'), micro));
});
