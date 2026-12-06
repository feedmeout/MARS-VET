/**
 * Pure document builders for the PX usability sandbox: the generic teacher
 * slots, their demo students, the Demo class and the simulated teams, and the
 * shapes the simulator writes on those teams' behalf.
 *
 * Anonymity: a slot is a numbered account (px01 … px99), never a person. Every
 * name below is generic ("PX Teacher 01", "Student A1", "Sim A1") and every
 * address is on example.org, so nothing the sandbox stores can identify a
 * participant. Simulated team members have no students/ documents: they exist
 * only on their team's roster, as on a device that joined by code.
 *
 * Every builder mirrors the writer it stands in for, cited beside it, so the
 * hub reads the built documents exactly as it reads real ones. Nothing here
 * imports firebase-admin; timestamps are passed in by the caller.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { PX_EMAIL_DOMAIN } from './px-lib.mjs';

export { PX_EMAIL_DOMAIN };
export const MAX_SLOT = 99;
export const STUDENTS_PER_ACCOUNT = 8;

// The Demo class sits on a spec id the per-device classroom counter cannot
// reach (it mints C01..C30, js/pseudonymised-ids.js MAX_CLASSROOMS), so a
// class the participant creates can never share its id, its teams or its
// session sweep.
export const DEMO_CLASS_NAME = 'Demo class (Tourism)';
export const DEMO_SPEC_ID = 'C90';
export const DEMO_TRACK = 'tourism';
export const DEMO_WEEK = 4;
export const DEMO_SCENARIO_ID = 'tourism-04';
// The longest timer the Session tab offers; the hub auto-locks an adopted
// session once the timer has elapsed since startTime (hub.html
// _armAdoptedSessionClock).
export const DEMO_SESSION_MINUTES = 90;

export const SIM_TEAM_LETTERS = ['A', 'B', 'C', 'D'];
export const SIM_ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
export const SIM_TEAM_SIZE = 4;

const pad2 = (n) => String(n).padStart(2, '0');

/** The generic identity of slot n. */
export function slot(n) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_SLOT) throw new RangeError(`slot out of range: ${n}`);
    const uid = `px${pad2(n)}`;
    return {
        n,
        uid,
        label: `PX${pad2(n)}`,
        email: `${uid}@${PX_EMAIL_DOMAIN}`,
        displayName: `PX Teacher ${pad2(n)}`,
    };
}

/** A teachers/{uid} doc that passes the activation gate: isTeacher() in
 *  firestore.rules, hub.html's `activated !== true` redirect and
 *  teacher-login.html's routing all read `activated`. Never isAdmin (that
 *  would unscope every read to all 25 sandboxes) and never
 *  activationRequested. `px` is the scripts' selection flag only. */
export function teacherDoc(s, ts) {
    return {
        uid: s.uid,
        name: s.displayName,
        email: s.email,
        role: 'teacher',
        activated: true,
        activatedAt: ts,
        createdAt: ts,
        px: true,
    };
}

/** teacherConditions/{uid} with no pins. An existing doc is what stops the
 *  hub's first sign-in from importing the legacy global pin map
 *  (settings/conditionAssignments), which is keyed by class NAME, so a pin
 *  one participant set on "Demo class (Tourism)" would reach every later
 *  slot. Same shape as saveConditionAssignments writes. */
export function teacherConditionsDoc(s, nowIso) {
    return { assignments: {}, ownerUid: s.uid, updatedAt: nowIso };
}

/** Eight students the slot's Teams panel lists. MCStudentQuery (hub.html)
 *  finds them by `teacherUids array-contains uid`; `[]` would list them for
 *  every teacher and a missing field for none; an email is required to
 *  appear in the assignment panel. */
export function studentDocs(s, ts) {
    const out = [];
    for (let i = 1; i <= STUDENTS_PER_ACCOUNT; i++) {
        const id = `${s.uid}-a${i}`;
        out.push({
            id,
            data: {
                uid: id,
                name: `Student A${i}`,
                email: `${s.uid}.a${i}@${PX_EMAIL_DOMAIN}`,
                role: 'student',
                teacherUids: [s.uid],
                createdAt: ts,
                lastSeen: ts,
                px: true,
            },
        });
    }
    return out;
}

/** The class entry, in the shape saveClasses persists (hub.html). */
export function demoClassEntry(s) {
    return {
        name: DEMO_CLASS_NAME,
        week: DEMO_WEEK,
        track: DEMO_TRACK,
        specId: DEMO_SPEC_ID,
        ownerUid: s.uid,
    };
}

/**
 * teacherClasses/{uid} with the Demo class present exactly once. Classes the
 * participant made are kept, in order; a stale Demo entry is replaced.
 */
export function teacherClassesDoc(s, existing, nowIso) {
    const others = (Array.isArray(existing) ? existing : [])
        .filter((c) => !(c && (c.specId === DEMO_SPEC_ID || c.name === DEMO_CLASS_NAME)));
    return {
        classes: [demoClassEntry(s)].concat(others),
        ownerUid: s.uid,
        updatedAt: nowIso,
    };
}

export function simTeamId(s, letter) {
    return `px-${s.uid}-${letter}`;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** MARS-XXXX from team-manager.js's alphabet, unique per slot and letter. */
export function simTeamCode(s, letter) {
    return `MARS-${letter}${CODE_CHARS[Math.floor(s.n / 32)]}${CODE_CHARS[s.n % 32]}9`;
}

/** Research-style participant ids above the student counter's 500 cap, so
 *  the central allocator can never hand one out. */
export function simParticipantId(letterIndex, memberIndex) {
    return `S9${pad2(letterIndex * SIM_TEAM_SIZE + memberIndex + 1)}`;
}

export function simMembers(s, letter, joinedIso) {
    const li = SIM_TEAM_LETTERS.indexOf(letter);
    const out = [];
    for (let i = 0; i < SIM_TEAM_SIZE; i++) {
        out.push({
            id: simParticipantId(li, i),
            name: `Sim ${letter}${i + 1}`,
            email: `${s.uid}.sim.${letter.toLowerCase()}${i + 1}@${PX_EMAIL_DOMAIN}`,
            joinedAt: joinedIso,
            // team-manager.js joinTeam writes role: null; roles are claimed
            // per week in roleRotationHistory, not on the member.
            role: null,
        });
    }
    return out;
}

/**
 * teams/{id}: the teacher's createTeam shape (team-manager.js) after four
 * rostered students joined (the membership keys joinTeam updates). A full
 * team with a non-PAPER arm: not-joined and the paper exclusion stay quiet,
 * so only what the simulator does decides whether a card appears.
 */
export function simTeamDoc(s, letter, createdIso) {
    const members = simMembers(s, letter, createdIso);
    return {
        id: simTeamId(s, letter),
        name: `Team ${letter}`,
        code: simTeamCode(s, letter),
        classId: DEMO_SPEC_ID,
        condition: null,
        createdAt: createdIso,
        createdBy: s.uid,
        maxSize: SIM_TEAM_SIZE,
        isConfigured: true,
        roster: members.map((m) => m.email),
        members,
        captainId: members[0].id,
        isFull: true,
        isActive: true,
        updatedAt: createdIso,
    };
}

/** classSessions/session_<ms>: hub.html startClassSession's record. */
export function demoSessionDoc(s, startMs, classCode) {
    return {
        sessionId: `session_${startMs}`,
        classCode,
        className: DEMO_CLASS_NAME,
        classId: DEMO_SPEC_ID,
        scenarioId: DEMO_SCENARIO_ID,
        teacherId: s.uid,
        startTime: new Date(startMs).toISOString(),
        liveStartTimeMs: startMs,
        durationMs: DEMO_SESSION_MINUTES * 60 * 1000,
        endTime: null,
        autoLockAfterMinutes: DEMO_SESSION_MINUTES,
        state: 'active',
        submissions: [],
    };
}

/** hub.html generateSessionCode, with an injectable random source. */
export function sessionCode(random = Math.random) {
    let code = 'MARS-';
    for (let i = 0; i < 4; i++) code += CODE_CHARS.charAt(Math.floor(random() * CODE_CHARS.length));
    return code;
}

/** One LA session id per simulated device. Never `demo_` (exports and the
 *  LA views drop those) and never an "E2E " name. */
export function simLaSessionId(s, letter, memberIndex) {
    return `sess_px_${s.uid}_${letter}${memberIndex + 1}`;
}

function eventId(atMs, random) {
    return 'evt_' + atMs + '_' + Math.floor(random() * 2176782336).toString(36).padStart(6, '0').slice(0, 6);
}

/**
 * events/<auto>: la-module.js logEvent's envelope as FirebaseService._eventDoc
 * stores it. `timestamp` is an ISO string (the rail queries
 * `timestamp >= <ISO>`) and `teamId` sits at the top level (the rail drops
 * events without one). The caller adds savedAt (a server timestamp).
 */
export function eventEnvelope({ s, letter, memberIndex, classSessionId, eventType, data, atMs, random = Math.random }) {
    const li = SIM_TEAM_LETTERS.indexOf(letter);
    return {
        eventId: eventId(atMs, random),
        sessionId: simLaSessionId(s, letter, memberIndex),
        participantId: simParticipantId(li, memberIndex),
        teacherUid: s.uid,
        classSessionId,
        teamId: simTeamId(s, letter),
        eventType,
        timestamp: new Date(atMs).toISOString(),
        data,
        userId: null,
    };
}

/** location_visit data (la-module.js trackLocationVisit). */
export function locationVisitData(scenario, locationIndex, atMs) {
    const loc = scenario.locations[locationIndex];
    return {
        locationIndex,
        locationName: loc.name,
        scenarioId: scenario.id,
        timestamp: new Date(atMs).toISOString(),
    };
}

/** location_duration data (la-module.js trackLocationDuration). */
export function locationDurationData(locationIndex, durationSeconds) {
    return { locationIndex, durationSeconds };
}

export function locationKey(scenario, locationIndex) {
    return `${scenario.id}::${scenario.locations[locationIndex].id}`;
}

/** hotspot_location_start data (ar-hotspots.js loadLocation). */
export function hotspotLocationStartData(scenario, locationIndex, role, condition) {
    return {
        locationKey: locationKey(scenario, locationIndex),
        hotspotCount: scenario.locations[locationIndex].hotspots.length,
        role,
        condition,
    };
}

/** hotspot_tap data (ar-hotspots.js toggle → la-module.js logHotspotTap). */
export function hotspotTapData(scenario, locationIndex, hotspotIndex, order, role, condition) {
    const h = scenario.locations[locationIndex].hotspots[hotspotIndex];
    return {
        locationKey: locationKey(scenario, locationIndex),
        hotspotId: h.id,
        marked: true,
        order,
        role,
        condition,
        expectedDiagnosis: h.expectedDiagnosis || null,
        source: 'ar_tap',
    };
}

/** hotspot_observation_set data, once every required hotspot is marked. */
export function hotspotObservationSetData(scenario, locationIndex, totalTapped, durationMs, role, condition) {
    return { locationKey: locationKey(scenario, locationIndex), totalTapped, durationMs, role, condition };
}

/** cases_info_sharing data (app.js markInfoShared → CASES.trackInfoSharing). */
export function infoSharingData(role, locationIndex, atMs) {
    return { role, method: 'described_it', infoId: `exclusive_${role}`, locationIndex, timestamp: atMs };
}

/** teamDrafts id: app.js _teamDraftIdFor, keyed by the team doc id. */
export function draftId(teamId, scenarioId, locationIndex) {
    return `${teamId}__${scenarioId}__loc${locationIndex}`;
}

/** The Recorder's live draft (app.js _publishDraft). updatedAt is ms. */
export function liveDraftDoc(teamId, scenarioId, locationIndex, text, updatedAtMs) {
    return { teamId, scenarioId, locationIndex, text, role: 'recorder', updatedAt: updatedAtMs };
}

/** The same doc finalised on submit (app.js _finalizeTeamDraft). */
export function submittedDraftDoc(teamId, scenarioId, locationIndex, text, atMs) {
    return {
        teamId,
        scenarioId,
        locationIndex,
        text,
        role: 'recorder',
        updatedAt: atMs,
        submitted: true,
        wordCount: wordCount(text),
        integrationScore: null,
        submittedByRole: 'recorder',
        submittedAt: atMs,
    };
}

export function wordCount(text) {
    return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

/** teamShares/{team}_{scenario}_loc{N}, merged per role (app.js _publishTeamShares). */
// The id app.js _teamShareDocRef builds: `__` between the parts, which
// firestore.rules split on to bind the id to its team.
export function teamShareId(teamId, scenarioId, locationIndex) {
    return `${teamId}__${scenarioId}__loc${locationIndex}`;
}

export function teamShareDoc(teamId, scenarioId, locationIndex, role, by, atIso) {
    return {
        teamId,
        scenarioId,
        locationIndex,
        updatedAt: atIso,
        shares: { [role]: { method: 'described_it', at: atIso, by } },
    };
}

/** sessions/{sess_…}: la-module.js sessionData as the 60 s heartbeat merges
 *  it (FirebaseService.saveSession adds userId; the caller adds savedAt). */
export function heartbeatDoc({ s, letter, memberIndex, classCode, startIso, nowIso, locationIndex, scenario }) {
    const li = SIM_TEAM_LETTERS.indexOf(letter);
    return {
        sessionId: simLaSessionId(s, letter, memberIndex),
        participantId: simParticipantId(li, memberIndex),
        startTime: startIso,
        endTime: null,
        teamName: `Team ${letter}`,
        role: SIM_ROLES[memberIndex],
        scenarioId: scenario.id,
        specialization: 'tourism',
        classCode,
        className: DEMO_CLASS_NAME,
        teamId: simTeamId(s, letter),
        classId: DEMO_SPEC_ID,
        teacherUid: s.uid,
        condition: 'not_assigned',
        weekNumber: DEMO_WEEK,
        currentLocationIndex: locationIndex,
        lastActivityAt: nowIso,
        userId: null,
    };
}

// ─── The orientation station ────────────────────────────────────────────────
//
// Every Demo session holds one completed station, so the researcher can open
// a team's final text from the teacher side before the tasks: Team A's report
// for station 1. It is written with the documents a real final submission
// leaves behind, each built below beside the writer it stands in for:
//
//   pendingSubmissions  js/session-lock.js writePendingSubmission, then
//                       commitSubmission's status 'final' (the 30 s undo
//                       window has passed);
//   teamDrafts          app.js _finalizeTeamDraft (submittedDraftDoc above);
//   events              the commit winner's LA.trackWritingSubmission and
//                       LA.trackLocationConsensus (app.js
//                       _onPendingSubmissionFinalized), which the hub's
//                       Grading tab lists.
//
// The simulated Team A never returns to the orientation station, so nothing the
// simulator writes later turns it back into a live draft.

export const ORIENTATION_TEAM = 'A';
export const ORIENTATION_LOCATION = 0;
// The Recorder's seat: simMembers index 2, as SIM_ROLES has it.
export const ORIENTATION_MEMBER = SIM_ROLES.indexOf('recorder');
export const ORIENTATION_TIME_SPENT_SEC = 540;

/**
 * Team A's handover notes for station 1 ("Front Desk and Reservations
 * Handover"), from that station's hotspots and panel. Low scaffolding
 * (tourism-04's level), so the report is free text and the user text is the
 * whole response. Its length clears the submit review's recommended 80 words
 * (app.js targetWords) and sits inside the rail's expected 60 to 250
 * (attention-queue.js evalSubmissionFlagged).
 */
export const ORIENTATION_TEXT = [
    'Handover notes for Front Desk and Reservations.',
    'Status: the summer reservation system at reception is still active, but bookings have dropped every week since September.',
    'Most guest records are complete.',
    'Open issues: a wedding party of 45 guests arrives on 18 October and needs a room block and help from Food and Beverage.',
    'A corporate retreat for 30 people is booked for 15 to 17 November and needs meeting rooms and AV equipment.',
    'Three suppliers are still waiting for payment.',
    'Priorities: train the winter staff on the reservation system before the summer team leaves, so check-in stays smooth, and give the VIP and loyalty programme records to the winter crew.',
    'Warning: if nobody confirms the wedding rooms soon, the guests may arrive with no rooms ready.',
].join(' ');

/** pendingSubmissions id: session-lock.js _pendingDocIdFor. */
export function pendingSubmissionId(teamId, scenarioId, locationIndex) {
    return `${teamId}__${scenarioId}__loc${locationIndex}`;
}

/**
 * The scenario vocabulary a report uses: app.js's vocabUsed, the location's
 * terms matched whole-word and case-insensitively in the user text.
 */
export function vocabUsedIn(terms, userText) {
    return (terms || []).filter((term) => new RegExp('\\b' + String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
        .test(userText));
}

/**
 * pendingSubmissions/{id} once the commit transaction has finalised it:
 * writePendingSubmission's keys, then status 'final', finalizedAt and
 * finalizedBy (commitSubmission). The caller passes recordedAt and
 * finalizedAt (server timestamps).
 */
export function finalPendingSubmissionDoc({
    teamId, recorderStudentId, scenarioId, locationIndex, text, timeSpentSec, vocabUsed,
    recordedAt, pendingUntilMs, finalizedAt, finalizedBy,
}) {
    return {
        teamId,
        recorderStudentId,
        submittedByRole: 'recorder',
        scenarioId,
        locationIndex,
        responseText: text,
        userText: text,
        wordCount: wordCount(text),
        timeSpentSec,
        vocabUsed,
        recordedAt,
        pendingUntilMs,
        status: 'final',
        version: 1,
        finalizedAt,
        finalizedBy,
    };
}

/**
 * la-module.js analyzeVocabulary for a sector, against the wordlist
 * js/vocab-spec.json gives that sector's locations (the spec app.js loads
 * into window.__vocabSpec on boot).
 */
export function vocabularyMetrics(spec, text, specialization) {
    const words = String(text || '').toLowerCase().match(/\b[a-z]+\b/g) || [];
    if (!words.length) {
        return { wordCount: 0, uniqueWords: 0, typeTokenRatio: 0, avgWordLength: 0,
            professionalVocabCount: 0, professionalVocabRatio: 0, professionalTermsUsed: [] };
    }
    const prefix = specialization === 'tourism' ? 'tourism-' : (specialization === 'hvac-refrigeration' ? 'hvac-' : null);
    const slugs = new Set();
    for (const key of Object.keys(spec['location-targets'] || {})) {
        if (prefix && key.indexOf(prefix) === 0) (spec['location-targets'][key] || []).forEach((x) => slugs.add(x));
    }
    if (!slugs.size) throw new Error(`no ${specialization} wordlist in the vocabulary spec`);
    const single = new Set();
    const phrases = [];
    slugs.forEach((slug) => {
        const entry = spec.dict[slug];
        const surface = (entry && entry.en ? entry.en : slug).toLowerCase().trim();
        if (!surface) return;
        const normalised = surface.replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (normalised.indexOf(' ') >= 0) phrases.push(normalised);
        else single.add(normalised);
    });
    const unique = new Set(words);
    const used = [];
    let count = 0;
    // Phrases first, longest first; a match uses up its words (as la-module).
    const tokens = String(text).toLowerCase().replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const taken = tokens.map(() => false);
    const phraseHits = {};
    phrases.map((p) => p.split(' ')).sort((x, y) => y.length - x.length).forEach((parts) => {
        let hits = 0;
        for (let i = 0; i + parts.length <= tokens.length; i++) {
            if (parts.every((part, k) => !taken[i + k] && tokens[i + k] === part)) {
                hits++;
                parts.forEach((_, k) => { taken[i + k] = true; });
                i += parts.length - 1;
            }
        }
        phraseHits[parts.join(' ')] = hits;
    });
    const takenCount = {};
    tokens.forEach((t, i) => { if (taken[i]) takenCount[t] = (takenCount[t] || 0) + 1; });
    single.forEach((term) => {
        const hits = Math.max(0, words.filter((w) => w === term).length - (takenCount[term] || 0));
        if (hits > 0) { count += hits; used.push(term); }
    });
    phrases.forEach((phrase) => {
        const hits = phraseHits[phrase] || 0;
        if (hits > 0) { count += hits; used.push(phrase); }
    });
    return {
        wordCount: words.length,
        uniqueWords: unique.size,
        typeTokenRatio: Math.round((unique.size / words.length) * 10000) / 10000,
        avgWordLength: Math.round((words.reduce((n, w) => n + w.length, 0) / words.length) * 100) / 100,
        professionalVocabCount: count,
        professionalVocabRatio: Math.round((count / words.length) * 10000) / 10000,
        professionalTermsUsed: used,
    };
}

/**
 * writing_submission data: la-module.js trackWritingSubmission with the
 * metrics _onPendingSubmissionFinalized passes from the final pending doc.
 */
export function writingSubmissionData({ pending, pendingId, metrics }) {
    return {
        locationIndex: pending.locationIndex,
        responseText: pending.responseText,
        responseLength: pending.responseText.length,
        wordCount: pending.wordCount,
        timeSpentSeconds: pending.timeSpentSec,
        professionalVocabCount: metrics.professionalVocabCount,
        professionalVocabRatio: metrics.professionalVocabRatio,
        professionalTermsUsed: metrics.professionalTermsUsed,
        typeTokenRatio: metrics.typeTokenRatio,
        avgWordLength: metrics.avgWordLength,
        uniqueWords: metrics.uniqueWords,
        pendingSubmissionId: pendingId,
        finalizedVia: 'pending-window',
        recorderStudentId: pending.recorderStudentId,
        teamId: pending.teamId,
        userText: pending.userText,
    };
}

/** location_consensus data (la-module.js trackLocationConsensus). */
export function locationConsensusData(locationIndex, atMs) {
    return { locationIndex, consensus_reached: true, timestamp: new Date(atMs).toISOString() };
}

export function loadVocabSpec(repoRoot) {
    return JSON.parse(readFileSync(join(repoRoot, 'ar-app', 'js', 'vocab-spec.json'), 'utf8'));
}

/** Lines the simulated Recorders type, a few words per draft update. */
export const DRAFT_LINES = [
    'The summer booking system is still running.',
    'Volume is dropping each week.',
    'The winter crew needs training before the summer staff leave.',
    'There is a wedding for 45 guests on 18 October.',
    'We need a room block and help from food and beverage.',
    'A corporate retreat for 30 people is booked for November.',
    'They need meeting rooms and AV equipment.',
    'Loyalty records must be handed over too.',
];

/**
 * The scenario the Demo class runs, read from the generated sector file the
 * app ships (ar-app/scenarios-tourism.js), reduced to what the simulator
 * writes: location ids and names, each location's hotspots and its
 * vocabulary terms.
 */
export function loadScenario(repoRoot, scenarioId = DEMO_SCENARIO_ID) {
    const src = readFileSync(join(repoRoot, 'ar-app', 'scenarios-tourism.js'), 'utf8');
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    const sector = ctx.window.SCENARIOS_DATA && ctx.window.SCENARIOS_DATA.tourism;
    const sc = sector && (sector.scenarios || []).find((x) => x.id === scenarioId);
    if (!sc) throw new Error(`scenario ${scenarioId} not found in scenarios-tourism.js`);
    return {
        id: sc.id,
        locations: (sc.locations || []).map((l) => ({
            id: l.id,
            name: (l.name && (l.name.en || l.name)) || l.id,
            hotspots: ((l.content && l.content.hotspots) || []).map((h) => ({
                id: h.id,
                required: h.required !== false,
                expectedDiagnosis: (h.expectedDiagnosis && (h.expectedDiagnosis.en || h.expectedDiagnosis)) || null,
            })),
            vocabulary: ((l.content && l.content.vocabulary) || l.vocabulary || []).map((v) => v && v.term).filter(Boolean),
        })),
    };
}
