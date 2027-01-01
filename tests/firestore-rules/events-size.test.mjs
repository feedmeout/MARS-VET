/**
 * Event size caps, so one event stays small.
 *
 *   - outside data, an event holds plain values and server times, 4096
 *     characters in all, under key names of 600 characters in all;
 *   - data of plain values holds at most 110000 characters, under key names
 *     of 2000 characters in all;
 *   - data that also holds lists or maps has at most 32 values: a writing
 *     submission's two texts under 50000 characters each, every other value
 *     small, and lists and maps one level deep at most.
 *
 * Every event the app writes still saves, at its largest and with its data
 * in either field order. Each payload is the one the app sends: logEvent's
 * envelope (analytics/la-module.js) through firebase-service.js _eventDoc,
 * with the data its writer builds (named beside each), and hub.html's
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
    addDoc, collection, doc, serverTimestamp, setDoc, writeBatch, Timestamp, Bytes,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-events-size',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => { await testEnv.clearFirestore(); });

const UID = 'stu-1';
const anon = () => testEnv.authenticatedContext(UID, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const teacher = () => testEnv.authenticatedContext('t1', { email: 't1@school.gr', email_verified: true }).firestore();
const post = (db, payload) => addDoc(collection(db, 'events'), payload);

// A pupil's report text, n characters long.
const text = (n) => 'The compressor trips after ten minutes and the customer says it smells hot. '
    .repeat(Math.ceil(n / 76)).slice(0, n);
const ISO = '2026-12-09T10:15:30.123Z';

// logEvent's envelope, as _eventDoc sends it.
function envelope(eventType, data) {
    return {
        eventId: 'evt_1765275330123_k3j9x2m7q', sessionId: 'sess_1765275000000_a1b2c3d4e',
        participantId: 'S014', teacherUid: 'teacher-uid-0123456789abcdef',
        classSessionId: 'session_1765274400000', teamId: 'team_1765274400000_q8w7e6',
        eventType, timestamp: ISO, data, userId: UID, savedAt: serverTimestamp(),
    };
}

// la-module.js trackWritingSubmission, with the metrics each caller adds.
const vocab = {
    responseLength: 49999, wordCount: 8800, timeSpentSeconds: 1200,
    professionalVocabCount: 64, professionalVocabRatio: 0.0073,
    // At most the sector wordlist (24 terms) or the fallback set (42 words).
    professionalTermsUsed: Array.from({ length: 42 }, (_, i) => 'refrigerant charge ' + i),
    typeTokenRatio: 0.1834, avgWordLength: 4.87, uniqueWords: 1614,
};
const writingFinalized = { // app.js, finalize through the pending window
    locationIndex: 3, responseText: text(49999), ...vocab,
    pendingSubmissionId: 'team_1765274400000_q8w7e6__hvac-refrigeration-01__loc3',
    finalizedVia: 'pending-window', recorderStudentId: 'S014',
    teamId: 'team_1765274400000_q8w7e6', userText: text(49999).replace('compressor', 'condenser'),
};
const writingOffline = { // app.js _localSubmitFallback
    locationIndex: 3, responseText: text(49999), ...vocab, userText: text(49999),
    teamId: 'team_1765274400000_q8w7e6',
    pendingSubmissionId: 'team_1765274400000_q8w7e6__hvac-refrigeration-01__loc3',
    finalizedVia: 'local-offline',
};
const writingAuto = { // app.js, timer auto-submit
    locationIndex: 3, responseText: text(49999), ...vocab, userText: text(49999), teamId: null,
};

const PAYLOADS = {
    writing_submission_finalized: envelope('writing_submission', writingFinalized),
    writing_submission_offline: envelope('writing_submission', writingOffline),
    writing_submission_auto: envelope('writing_submission', writingAuto),
    // la-module.js trackDecisionWithConsensus, from decision-system.js.
    decision_made: envelope('decision_made', {
        decisionId: 'hvac_loc2_customer_priority', locationIndex: 2, selectedOption: 'option_b',
        optionPoints: 3, isOptimal: true, reflection: false, discussionDurationSeconds: 41,
        timeToDecideSeconds: 57, discussionWindowSeconds: 60, consensusReached: true,
        isUnanimous: false, isMajority: true, timeToConsensusSeconds: 38,
        votingPattern: { navigator: 'option_b', narrator: 'option_a', recorder: 'option_b', critic: 'option_c' },
        voteCounts: { option_a: 1, option_b: 2, option_c: 1 }, expectedVotes: 4, totalVotes: 4,
        dissenterRoles: ['narrator', 'critic'], isTie: false, tiedOptions: ['option_a', 'option_c'],
        researchRelevant: true, casesResearchQuestion: 'RQ2',
    }),
    consensus_reached: envelope('consensus_reached', {
        decisionId: 'hvac_loc2_customer_priority', winningOption: 'option_b', isUnanimous: false,
        isMajority: true, timeToConsensusSeconds: 38, totalVotes: 4,
        voteCounts: { option_a: 1, option_b: 2, option_c: 1 }, researchRelevant: true,
    }),
    // la-module.js logHotspotsAtSubmission; the tap log is ar-hotspots.js
    // getTapLog, at most 8 hotspots a location (custom scenes cap 8).
    hotspot_submission_snapshot: envelope('hotspot_submission_snapshot', {
        locationKey: 'hvac-refrigeration-01:2', role: 'navigator', condition: 'AR_ASYMMETRIC',
        requiredTotal: 5, markedRequired: 5, markedTotal: 8, complete: true, wordCount: 120,
        tapSequence: Array.from({ length: 8 }, (_, i) => ({
            id: 'hotspot_condenser_fan_' + i, timestamp: 1765275330123 + i, role: 'navigator',
            order: i + 1, msSinceLocationStart: 61234 + i, ...(i % 2 ? { source: 'paper_form' } : {}),
        })),
        isAutoSubmit: false,
    }),
    // phase-timer.js endLocation.
    location_phase_summary: envelope('location_phase_summary', {
        scenarioId: 'hvac-refrigeration-01', locationIndex: 2, totalElapsedSec: 912,
        phaseLog: ['read', 'discuss', 'write'].map((id, i) => ({
            phaseId: id, phaseIndex: i, enteredAt: 1765275000 + i * 300, exitedAt: 1765275300 + i * 300,
            plannedSec: 300, actualSec: 300, warned: i === 2,
        })),
    }),
    // cases-framework.js, graded answers.
    cases_info_integration_validation: envelope('cases_info_integration_validation', {
        locationIndex: 2, score: 0.62, graded: 'answers', factualCorrect: 3, factualTotal: 4,
        openEarned: 2, openTotal: 3, integrationMatched: 2, integrationTotal: 4,
        missingElements: [
            { role: 'critic', element: 'key_information' },
            { role: 'narrator', element: 'key_information' },
        ],
    }),
    // cases-framework.js initializeScenario (app.js passes a map).
    cases_cases_session_start: envelope('cases_cases_session_start', {
        scenarioId: 'hvac-refrigeration-01',
        teamRoles: { currentRole: 'navigator', teamName: 'Team Polar', specialization: 'hvac-refrigeration' },
        teamSize: 4, timestamp: ISO,
    }),
    // session-lock.js, a submission after the lock.
    late_submission_attempt: envelope('late_submission_attempt', {
        sessionId: 'session_1765274400000', attemptTime: ISO, lockTime: '2026-12-09T10:15:00.000Z',
        timeSinceLock: 30123, locationIndex: 2, scenarioId: 'hvac-refrigeration-01',
        isAutoSubmit: true, dataPreview: { wordCount: 120, hasContent: true },
    }),
    // team-composition.js.
    team_composition: envelope('team_composition', {
        teamSize: 3, assignedRoles: ['navigator', 'narrator', 'recorder'], missingRoles: ['critic'],
        isComplete: false, contingencyApplied: 'Navigator also takes the Critic perspective', timestamp: ISO,
    }),
    // living-story.js.
    living_story_health: envelope('living_story_health', {
        scenario_id: 'hvac-refrigeration-01', overall: 72,
        breakdown: { infoSharingProgress: 75, timeOnTask: 65 }, trend: 'rising',
    }),
    // app.js roster placement and role coordination.
    roster_placement_ambiguous: envelope('roster_placement_ambiguous', {
        matches: 2, classIds: ['class_1765274400000', null], liveClassId: 'class_1765274400000',
    }),
    role_repeat_forced: envelope('role_repeat_forced', {
        role: 'recorder', week: 4, teamSize: 3, playedRoles: ['navigator', 'narrator', 'critic'], freshSeats: 0,
    }),
    // la-module.js, plain data.
    scaffolding_intensity_delivered: envelope('scaffolding_intensity_delivered', {
        locationIndex: 2, timestamp: ISO, wordBankShown: true, sentenceStartersShown: true,
        templateShown: false, checklistShown: true, examplesShown: false, hintsShown: true,
        scaffoldingMode: 'collapsed', autoExpanded: false, userExpanded: true, hintsCount: 3,
        wordBankTermsCount: 12, sentenceStartersCount: 4, fadeLevel: 'HIGH', cefrLevel: 'B1',
        intensityScore: 64, researchRelevant: true,
    }),
    station_content_delivered: envelope('station_content_delivered', {
        locationIndex: 2, locationName: 'Ψυκτικός θάλαμος', contentType: 'role-specific',
        condition: 'AR_ASYMMETRIC', visibility: 'role', role: 'navigator', brief: 'v3',
        reading: 'cut4', text: 2, timestamp: ISO, researchRelevant: true,
    }),
    language_changed: envelope('language_changed', {
        from: 'en', to: 'el', surface: 'app', screen: 'scenario-screen', scenario: null,
        location: null, role: null, condition: null,
    }),
    research_consent: envelope('research_consent', {
        dataCollection: true, anonymizedPublication: true, audioRecording: false,
        timestamp: ISO, version: '1.0',
    }),
    paper_micro_survey: envelope('paper_micro_survey', {
        id: 'micro_1765275330123_x7k2pq', stationId: 'station_2', studentId: 'S014', timestamp: ISO,
        selfSharedInfo: true, speakingAmount: 3, teamDiscussed: true, teacherUid: 'teacher-uid-0123456789abcdef',
    }),
    ar_overlay_cta: envelope('ar_overlay_cta', {}),
    // hub.html, when a teacher assigns a class's arm.
    condition_assigned: {
        eventType: 'condition_assigned', className: 'Β2 Τετάρτη - Ψύξη και κλιματισμός',
        condition: 'PAPER_SYMMETRIC', assignedBy: UID, teacherUid: UID, userId: UID,
        timestamp: serverTimestamp(),
    },
};

// The same event with its data fields in key order, the other order the
// store may hand them to the rules in.
const sortedData = (p) => (p.data ? {
    ...p, data: Object.fromEntries(Object.keys(p.data).sort().map((k) => [k, p.data[k]])),
} : p);

test('every event the app writes is kept, at its largest', async () => {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
        await assertSucceeds(post(anon(), payload)).catch((err) => {
            throw new Error(`${name}: ${err.message}`);
        });
    }
});

test('the same events are kept with their data in key order', async () => {
    for (const [name, payload] of Object.entries(PAYLOADS)) {
        await assertSucceeds(post(anon(), sortedData(payload))).catch((err) => {
            throw new Error(`${name}: ${err.message}`);
        });
    }
});

test('an offline replay of 450 events commits as one batch', async () => {
    // firebase-service.js saveEventsBatch commits the queue in chunks of 450.
    const db = anon();
    const batch = writeBatch(db);
    const all = Object.values(PAYLOADS)
        .filter((p) => !['condition_assigned', 'writing_submission'].includes(p.eventType));
    for (let i = 0; i < 450; i++) batch.set(doc(collection(db, 'events')), all[i % all.length]);
    await assertSucceeds(batch.commit());
});

test('every event the app writes is taken a second time, one by one and as a batch', async () => {
    // A phone sends an event again under the same id when the answer to the
    // first did not reach it (events.test.mjs). The rules refused such a batch,
    // of one event or ten, with the message of a batch that is too large.
    const db = anon();
    const all = Object.entries(PAYLOADS).filter(([, p]) => p.eventType !== 'condition_assigned');
    for (const round of ['first', 'second']) {
        for (const [name, payload] of all) {
            await assertSucceeds(setDoc(doc(db, 'events', 'evt_' + name.replace(/\W/g, '_')), payload)).catch((err) => {
                throw new Error(`${name}, the ${round} time: ${err.message}`);
            });
        }
    }
    const plain = all.map(([, p]) => p).filter((p) => p.eventType !== 'writing_submission');
    for (let round = 0; round < 2; round++) {
        const batch = writeBatch(db);
        for (let i = 0; i < 450; i++) batch.set(doc(db, 'events', 'evt_again_' + i), plain[i % plain.length]);
        await assertSucceeds(batch.commit());
    }
});

test('the costliest events keep room to grow', async () => {
    // Rules may take 1000 steps an event, and the value-by-value check of
    // data with lists or maps is the dearest part: a decision or a hotspot
    // snapshot with more fields, a list among them, must still be kept.
    const more = Object.fromEntries(Array.from({ length: 6 }, (_, i) => ['extra' + i, i * 1.5]));
    for (const name of ['decision_made', 'hotspot_submission_snapshot']) {
        const p = PAYLOADS[name];
        const grown = { ...p, data: { ...p.data, ...more, extraRoles: ['navigator', 'critic'] } };
        await assertSucceeds(post(anon(), grown));
        await assertSucceeds(post(anon(), sortedData(grown)));
    }
});

test('a teacher\'s condition_assigned event is kept', async () => {
    await assertSucceeds(post(teacher(), { ...PAYLOADS.condition_assigned, assignedBy: 't1', teacherUid: 't1', userId: 't1' }));
});

test('outside data, an event holds plain values of 4096 characters at most', async () => {
    const base = PAYLOADS.scaffolding_intensity_delivered;
    await assertSucceeds(post(anon(), { ...base, note: 'x'.repeat(3000) }));
    await assertFails(post(anon(), { ...base, note: 'x'.repeat(4000) }));
    // No list or map but data, and no time but the server's.
    await assertFails(post(anon(), { ...base, extra: ['a'] }));
    await assertFails(post(anon(), { ...base, extra: { a: 1 } }));
    await assertFails(post(anon(), { ...base, stamp: Timestamp.fromMillis(1765275330123) }));
    await assertFails(post(anon(), { ...base, timestamp: Timestamp.fromMillis(1765275330123) }));
    // Key names count too.
    await assertFails(post(anon(), { ...base, ['k'.repeat(600)]: 1 }));
});

test('data of plain values holds 110000 characters at most', async () => {
    await assertSucceeds(post(anon(), envelope('notes', { a: 'x'.repeat(60000), b: 'y'.repeat(50000) })));
    await assertFails(post(anon(), envelope('notes', { a: 'x'.repeat(60000), b: 'y'.repeat(50001) })));
    // Data must be a map, and its key names are capped as well as counted.
    await assertFails(post(anon(), { ...PAYLOADS.ar_overlay_cta, data: 'x' }));
    await assertFails(post(anon(), { ...PAYLOADS.ar_overlay_cta, data: ['x'] }));
    const longKeys = Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['k'.repeat(30) + i, i]));
    await assertFails(post(anon(), envelope('notes', longKeys)));
    const manyKeys = Object.fromEntries(Array.from({ length: 81 }, (_, i) => ['k' + i, i]));
    await assertFails(post(anon(), envelope('notes', manyKeys)));
});

test('beside a list or map, the writing texts stay under 50000 characters', async () => {
    const w = PAYLOADS.writing_submission_finalized;
    await assertFails(post(anon(), envelope('writing_submission', { ...w.data, responseText: text(50000) })));
    await assertFails(post(anon(), envelope('writing_submission', { ...w.data, userText: text(50000) })));
    // Each text counts once: a third copy is not measured apart.
    await assertFails(post(anon(), envelope('writing_submission', { ...w.data, copy: w.data.responseText })));
    // And a text that is not a string is not a text.
    await assertFails(post(anon(), envelope('writing_submission', { ...w.data, userText: ['x'.repeat(5000)] })));
});

test('beside a list or map, other plain values stay short', async () => {
    const w = PAYLOADS.writing_submission_finalized;
    await assertFails(post(anon(), envelope('writing_submission', { ...w.data, note: 'x'.repeat(20000) })));
    const d = PAYLOADS.decision_made;
    await assertSucceeds(post(anon(), envelope('decision_made', { ...d.data, note: 'x'.repeat(1500) })));
    await assertFails(post(anon(), envelope('decision_made', {
        ...d.data, a: 'x'.repeat(6000), b: 'x'.repeat(6000), c: 'x'.repeat(6000),
    })));
});

test('data that holds a list or map has 32 values at most', async () => {
    const values = (n) => Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => ['v' + i, i]));
    await assertSucceeds(post(anon(), envelope('wide', { ...values(32), roles: ['navigator'] })));
    await assertFails(post(anon(), envelope('wide', { ...values(33), roles: ['navigator'] })));
});

test('lists and maps in data are capped', async () => {
    const e = (data) => envelope('nested', { locationIndex: 2, ...data });
    await assertSucceeds(post(anon(), e({ l: Array.from({ length: 300 }, (_, i) => i) })));
    await assertFails(post(anon(), e({ l: Array.from({ length: 301 }, (_, i) => i) })));
    await assertFails(post(anon(), e({ l: ['x'.repeat(2500), 'y'.repeat(2500)] })));
    await assertSucceeds(post(anon(), e({ m: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['k' + i, i])) })));
    await assertFails(post(anon(), e({ m: Object.fromEntries(Array.from({ length: 41 }, (_, i) => ['k' + i, i])) })));
    await assertFails(post(anon(), e({ m: { a: 'x'.repeat(4001) } })));
    const maps = (n) => Array.from({ length: n }, (_, i) => ({ id: 'h' + i, order: i }));
    await assertSucceeds(post(anon(), e({ taps: maps(16) })));
    await assertFails(post(anon(), e({ taps: maps(17) })));
    await assertFails(post(anon(), e({ taps: [{ note: 'x'.repeat(4001) }] })));
});

test('data nests one level of lists and maps, two for maps in a list', async () => {
    const e = (data) => envelope('nested', { locationIndex: 2, ...data });
    await assertFails(post(anon(), e({ m: { inner: { a: 1 } } })));
    await assertFails(post(anon(), e({ m: { inner: [1, 2] } })));
    await assertFails(post(anon(), e({ taps: [{ inner: { a: 1 } }] })));
    await assertFails(post(anon(), e({ taps: [{ inner: [1] }] })));
    await assertFails(post(anon(), e({ mixed: [{ a: 1 }, 'x'] })));
});

test('data holds no raw bytes; a time is kept', async () => {
    await assertFails(post(anon(), envelope('notes', { blob: Bytes.fromUint8Array(new Uint8Array(8)) })));
    await assertSucceeds(post(anon(), envelope('notes', { at: Timestamp.fromMillis(1765275330123) })));
});
