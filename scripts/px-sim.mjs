#!/usr/bin/env node
/**
 * PX simulator: four simulated teams (Team A to Team D) working through the
 * Demo class of one sandbox account, so the participant's hub shows a live
 * class whose attention rail stays empty until the moderator cues a stall.
 *
 * Everything is written with the Admin SDK through the collections and
 * document shapes the student devices use (scripts/px-fixtures.mjs cites each
 * writer): events with the la-module envelope, the Recorder's teamDrafts doc,
 * teamShares, the sessions heartbeat, the team docs and the classSessions
 * record the hub starts. Nothing is written to help-requests or
 * client_errors, so no other card can appear. Each Demo session also holds
 * one completed station (Team A's report for station 1, see "The orientation
 * station" in px-fixtures.mjs): a final pendingSubmissions doc, the submitted
 * teamDrafts doc and the commit's writing_submission and location_consensus
 * events, for the researcher to open from the hub's Grading tab. Its word
 * count sits inside the rail's expected range, so it raises no
 * submission-flagged card.
 *
 * Usage, from the repo root (the target comes from px-lib's guard: the
 * emulators, or FIREBASE_PROJECT_ID=ar-vet-px with its key):
 *
 *   node scripts/px-sim.mjs seed    --account PX07   Demo class, teams, a session, starting activity
 *   node scripts/px-sim.mjs run     --account PX07   fresh Demo session, then a tick a minute until
 *                                                    stopped (--resume keeps the current session)
 *   node scripts/px-sim.mjs cue     --account PX07   Team C stalls (--team, --signals stuck,idle)
 *   node scripts/px-sim.mjs uncue   --account PX07   Team C resumes
 *   node scripts/px-sim.mjs restart --account PX07   fresh Demo session, any live earlier one ended
 *   node scripts/px-sim.mjs stop    --account PX07   end `run` and the Demo session (--keep-session)
 *   node scripts/px-sim.mjs reset   --account PX07   back to the seeded start state
 *
 * Every subcommand takes --dry-run; --teacher is an alias of --account. `run`
 * can be stopped with Ctrl-C or `stop` from another terminal; `cue`, `uncue`
 * and `restart` reach a running `run` through its control document,
 * pxSandbox/marker/cues/{uid} (a path no firestore.rules match covers, so no
 * browser can read or write it).
 *
 * Start `run` before the participant signs in: it ends the previous Demo
 * session and publishes a fresh one, so the hub adopts a live lesson rather
 * than one its auto-lock has already closed.
 */

import { pathToFileURL } from 'node:url';
import {
    REPO_ROOT, MARKER_COLLECTION, MARKER_DOC, UsageError,
    guardOrExit, connect, printBanner, parseArgs, parseAccount, runMain,
    docsWhere, docsWhereIn, docsWithIdPrefix, deleteRefs, summariseRefs,
} from './px-lib.mjs';
import {
    slot, SIM_TEAM_LETTERS, SIM_ROLES, SIM_TEAM_SIZE, DEMO_SPEC_ID, DEMO_SESSION_MINUTES,
    DRAFT_LINES, teacherClassesDoc, simTeamId, simTeamDoc, demoSessionDoc, sessionCode,
    simLaSessionId, simParticipantId, eventEnvelope, locationVisitData, locationDurationData,
    hotspotLocationStartData, hotspotTapData, hotspotObservationSetData, infoSharingData,
    draftId, liveDraftDoc, submittedDraftDoc, teamShareId, teamShareDoc, heartbeatDoc,
    loadScenario, simTeamCode, ORIENTATION_TEAM, ORIENTATION_LOCATION, ORIENTATION_MEMBER,
    ORIENTATION_TEXT, ORIENTATION_TIME_SPENT_SEC, pendingSubmissionId, finalPendingSubmissionDoc, vocabUsedIn,
    vocabularyMetrics, writingSubmissionData, locationConsensusData, loadVocabSpec,
} from './px-fixtures.mjs';
import {
    TICK_MS, planTick, parseSignals, backdateEvents, backdateDraft, nextLocation,
    cueSessionStart, missingCueEvents,
} from './px-sim-schedule.mjs';

const SUBCOMMANDS = ['seed', 'run', 'cue', 'uncue', 'restart', 'stop', 'reset'];
// ar-hotspots.js stamps the arm below when no stored arm exists, which is the
// case for a team whose condition is null.
const HOTSPOT_CONDITION = 'AR_ASYM';
// Minutes before the hub's auto-lock at which `run` warns about the Demo session.
const LOCK_WARNING_MIN = 15;
// A seeded lesson is already SEED_SESSION_AGE_MIN minutes in, so a cue straight
// after seeding raises both cards: the rail ignores a draft older than its session,
// and the idle-writer card needs one five minutes idle. `restart` cannot do the
// same, since its session must start after any the participant began.
export const SEED_SESSION_AGE_MIN = 10;
// When, before the seed, the seeded lesson's orientation report committed.
const ORIENTATION_SEED_AGO_MS = 2 * 60000;
// A cue waits CUE_SETTLE_MS before it back-dates (so a tick already in flight
// lands first) and again before it checks for a tick that landed later.
const CUE_SETTLE_MS = 2000;
// The commit transaction runs once the 30-second undo window has passed
// (js/session-lock.js PENDING_WINDOW_MS).
const PENDING_WINDOW_MS = 30000;
// What the orientation station's commit logs; the simulator logs neither
// type anywhere else, so the two types are the ones a fresh session replaces.
export const ORIENTATION_EVENT_TYPES = ['writing_submission', 'location_consensus'];

const SPEC = {
    flags: {
        'dry-run': 'boolean', account: 'string', team: 'string', signals: 'string',
        'keep-session': 'boolean', resume: 'boolean', 'tick-seconds': 'int', ticks: 'int',
    },
    aliases: { teacher: 'account' },
};

function usage() {
    return `usage: node scripts/px-sim.mjs <${SUBCOMMANDS.join('|')}> --account PXnn [--dry-run]
  cue/uncue: [--team C] [--signals stuck,idle]   stop: [--keep-session]
  run: [--resume] [--tick-seconds 60] [--ticks N]`;
}

export function simControlRef(ctx, s) {
    return ctx.db.collection(MARKER_COLLECTION).doc(MARKER_DOC).collection('cues').doc(s.uid);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (ms) => new Date(ms).toISOString();

/** A write list that is either applied or, on a dry run, printed. */
function writePlan(ctx, dryRun) {
    const ops = [];
    return {
        set(ref, data, opts) { ops.push({ kind: opts && opts.merge ? 'merge' : 'set', ref, data, opts }); },
        update(ref, data) { ops.push({ kind: 'update', ref, data }); },
        delete(ref) { ops.push({ kind: 'delete', ref }); },
        add(collection, data) { ops.push({ kind: 'add', ref: ctx.db.collection(collection).doc(), data }); },
        get size() { return ops.length; },
        async commit(log = console.log) {
            if (dryRun) {
                const counts = new Map();
                for (const op of ops) {
                    const parts = op.ref.path.split('/');
                    const key = (parts.length > 2 ? parts.slice(0, -1).join('/') : parts[0]);
                    counts.set(key, (counts.get(key) || 0) + 1);
                }
                for (const [c, n] of [...counts.entries()].sort()) log(`  would write ${String(n).padStart(4)} ${c}`);
                const deletes = ops.filter((op) => op.kind === 'delete').length;
                if (deletes) log(`  (${deletes} of them deletions of an earlier session's orientation events)`);
                return;
            }
            for (let i = 0; i < ops.length; i += 400) {
                const batch = ctx.db.batch();
                for (const op of ops.slice(i, i + 400)) {
                    if (op.kind === 'update') batch.update(op.ref, op.data);
                    else if (op.kind === 'delete') batch.delete(op.ref);
                    else batch.set(op.ref, op.data, op.opts || {});
                }
                await batch.commit();
            }
        },
    };
}

function eventWrite(ctx, plan, args) {
    plan.add('events', { ...eventEnvelope(args), savedAt: ctx.FieldValue.serverTimestamp() });
}

/** Fresh per-team simulation state, as seed leaves it. */
export function initialTeamState(nowMs, index) {
    return { loc: 0, order: 0, line: 0, observed: false, arrivedAtMs: nowMs - (index + 1) * 20000 };
}

/** Prior Demo sessions of the account: classId C90 is unreachable by a
 *  participant's own classes, so the matches are always the simulator's. */
async function demoSessionRefs(ctx, s) {
    const snap = await ctx.db.collection('classSessions').where('teacherId', '==', s.uid).get();
    return snap.docs.filter((d) => (d.data() || {}).classId === DEMO_SPEC_ID);
}

async function publishSession(ctx, s, plan, nowMs) {
    const code = sessionCode();
    const doc = demoSessionDoc(s, nowMs, code);
    plan.set(ctx.db.collection('classSessions').doc(doc.sessionId), doc);
    return doc;
}

/** When the hub auto-locks a session that starts at `startMs`. */
export function lockAtFor(startMs) {
    return startMs + DEMO_SESSION_MINUTES * 60000;
}

/**
 * The auto-lock time of the control document's session. The hub arms its
 * timer from the start it read when it adopted the session, and a cue that
 * later moves the start back does not re-arm it, so the time is the one
 * recorded when the session was published; a control document written
 * without it falls back to the session's current start.
 */
export function sessionLockAtMs(control, session) {
    if (control && Number.isFinite(control.lockAtMs) && control.sessionId === session.sessionId) return control.lockAtMs;
    return lockAtFor(new Date(session.startTime).getTime());
}

/**
 * The writes one team makes on one tick. Mutates `ts` (the team's state) to
 * where the team is afterwards.
 */
export function teamTick(ctx, plan, { s, letter, index, ts, tick, warm, scenario, session, nowMs }) {
    const p = planTick(tick, index, { warm });
    const teamId = simTeamId(s, letter);
    const classSessionId = session.sessionId;
    const ev = (memberIndex, eventType, data, atMs = nowMs) => eventWrite(ctx, plan, {
        s, letter, memberIndex, classSessionId, eventType, data, atMs,
    });
    const locCount = scenario.locations.length;

    // The orientation team has submitted its report for the orientation
    // station; a state that still has it there (a slot seeded before the
    // station existed, or a fresh seed) moves it on to the next station.
    if (letter === ORIENTATION_TEAM && ts.loc === ORIENTATION_LOCATION && locCount > 1) {
        ts.loc = stationAfter(letter, ts.loc, locCount);
        ts.order = 0;
        ts.line = 0;
        ts.observed = false;
        ts.arrivedAtMs = nowMs;
        p.arrive = true;
    }
    if (p.move) {
        // Leaving a station: its time, and the Recorder's report submitted
        // so only the open station's draft is ever evaluated.
        const seconds = Math.max(3, Math.round((nowMs - ts.arrivedAtMs) / 1000));
        for (let m = 0; m < SIM_TEAM_SIZE; m++) ev(m, 'location_duration', locationDurationData(ts.loc, seconds));
        const text = draftText(ts.line);
        plan.set(ctx.db.collection('teamDrafts').doc(draftId(teamId, scenario.id, ts.loc)),
            submittedDraftDoc(teamId, scenario.id, ts.loc, text || DRAFT_LINES[0], nowMs - 1000));
        ts.loc = stationAfter(letter, ts.loc, locCount);
        ts.order = 0;
        ts.line = 0;
        ts.observed = false;
        ts.arrivedAtMs = nowMs;
    }
    if (p.arrive || p.move) {
        // Every device logs its own arrival and loads the station's hotspots.
        for (let m = 0; m < SIM_TEAM_SIZE; m++) {
            ev(m, 'location_visit', locationVisitData(scenario, ts.loc, nowMs));
            ev(m, 'hotspot_location_start', hotspotLocationStartData(scenario, ts.loc, SIM_ROLES[m], HOTSPOT_CONDITION));
        }
    }
    if (p.hotspot) {
        const hotspots = scenario.locations[ts.loc].hotspots;
        const member = ts.order % SIM_TEAM_SIZE;
        const h = ts.order % Math.max(1, hotspots.length);
        ts.order += 1;
        ev(member, 'hotspot_tap', hotspotTapData(scenario, ts.loc, h, ts.order, SIM_ROLES[member], HOTSPOT_CONDITION));
        const required = hotspots.filter((x) => x.required).length;
        if (!ts.observed && ts.order >= hotspots.length && required > 0) {
            ts.observed = true;
            ev(member, 'hotspot_observation_set', hotspotObservationSetData(
                scenario, ts.loc, hotspots.length, nowMs - ts.arrivedAtMs, SIM_ROLES[member], HOTSPOT_CONDITION));
        }
    }
    if (p.draft) {
        ts.line += 1;
        plan.set(ctx.db.collection('teamDrafts').doc(draftId(teamId, scenario.id, ts.loc)),
            liveDraftDoc(teamId, scenario.id, ts.loc, draftText(ts.line), nowMs));
    }
    if (p.share) {
        const m = (tick + index) % SIM_TEAM_SIZE;
        const role = SIM_ROLES[m];
        ev(m, 'cases_info_sharing', infoSharingData(role, ts.loc, nowMs));
        plan.set(ctx.db.collection('teamShares').doc(teamShareId(teamId, scenario.id, ts.loc)),
            teamShareDoc(teamId, scenario.id, ts.loc, role, simParticipantId(SIM_TEAM_LETTERS.indexOf(letter), m), iso(nowMs)),
            { merge: true });
    }
    if (p.heartbeat) {
        for (let m = 0; m < SIM_TEAM_SIZE; m++) {
            plan.set(ctx.db.collection('sessions').doc(simLaSessionId(s, letter, m)), {
                ...heartbeatDoc({
                    s, letter, memberIndex: m, classCode: session.classCode, startIso: session.startTime,
                    nowIso: iso(nowMs), locationIndex: ts.loc, scenario,
                }),
                savedAt: ctx.FieldValue.serverTimestamp(),
            }, { merge: true });
        }
    }
    return p;
}

/**
 * The station a team moves to. Teams revisit stations in turn, but the
 * orientation team never returns to the one it submitted for the
 * orientation (with two stations it revisits its other one).
 */
export function stationAfter(letter, current, count) {
    let next = nextLocation(current, count);
    if (letter === ORIENTATION_TEAM && next === ORIENTATION_LOCATION && count > 1) next = nextLocation(next, count);
    return next;
}

// ─── The orientation station ────────────────────────────────────────────────

/**
 * Queue the orientation station's documents for `session`: the final
 * pendingSubmissions doc, the submitted teamDrafts doc and the commit's two
 * events, the report committed at `atMs`. Any earlier session's two events
 * are deleted in the same plan, so the Grading tab lists one report.
 */
export async function orientationWrites(ctx, plan, { s, scenario, session, atMs }) {
    const letter = ORIENTATION_TEAM;
    const teamId = simTeamId(s, letter);
    const loc = ORIENTATION_LOCATION;
    const earlier = await ctx.db.collection('events').where('teamId', '==', teamId).get();
    for (const d of earlier.docs) {
        if (ORIENTATION_EVENT_TYPES.includes((d.data() || {}).eventType)) plan.delete(d.ref);
    }
    const recorder = simParticipantId(SIM_TEAM_LETTERS.indexOf(letter), ORIENTATION_MEMBER);
    const submittedAtMs = atMs - PENDING_WINDOW_MS;
    const pendingId = pendingSubmissionId(teamId, scenario.id, loc);
    const pending = finalPendingSubmissionDoc({
        teamId,
        recorderStudentId: recorder,
        scenarioId: scenario.id,
        locationIndex: loc,
        text: ORIENTATION_TEXT,
        timeSpentSec: ORIENTATION_TIME_SPENT_SEC,
        vocabUsed: vocabUsedIn(scenario.locations[loc].vocabulary, ORIENTATION_TEXT),
        recordedAt: ctx.Timestamp.fromMillis(submittedAtMs),
        pendingUntilMs: submittedAtMs + PENDING_WINDOW_MS,
        finalizedAt: ctx.Timestamp.fromMillis(atMs),
        finalizedBy: recorder,
    });
    plan.set(ctx.db.collection('pendingSubmissions').doc(pendingId), pending);
    plan.set(ctx.db.collection('teamDrafts').doc(draftId(teamId, scenario.id, loc)),
        submittedDraftDoc(teamId, scenario.id, loc, ORIENTATION_TEXT, submittedAtMs));
    const metrics = vocabularyMetrics(loadVocabSpec(REPO_ROOT), ORIENTATION_TEXT, 'tourism');
    eventWrite(ctx, plan, {
        s, letter, memberIndex: ORIENTATION_MEMBER, classSessionId: session.sessionId, atMs,
        eventType: 'writing_submission', data: writingSubmissionData({ pending, pendingId, metrics }),
    });
    eventWrite(ctx, plan, {
        s, letter, memberIndex: ORIENTATION_MEMBER, classSessionId: session.sessionId, atMs,
        eventType: 'location_consensus', data: locationConsensusData(loc, atMs),
    });
}

/**
 * `run --resume` keeps the current session, which may predate the
 * orientation station (a slot seeded before the simulator wrote one): queue
 * the station for that session, committed at `atMs`, unless its report is
 * already logged there. Returns whether it queued anything.
 */
export async function orientationOnResume(ctx, plan, { s, scenario, control, atMs }) {
    const teamId = simTeamId(s, ORIENTATION_TEAM);
    const events = await ctx.db.collection('events').where('teamId', '==', teamId).get();
    const logged = events.docs.some((d) => {
        const e = d.data() || {};
        return e.eventType === 'writing_submission' && e.classSessionId === control.sessionId;
    });
    if (logged) return false;
    await orientationWrites(ctx, plan, { s, scenario, session: { sessionId: control.sessionId }, atMs });
    return true;
}

function draftText(lines) {
    const out = [];
    for (let i = 0; i < lines; i++) out.push(DRAFT_LINES[i % DRAFT_LINES.length]);
    return out.join(' ');
}

// ─── seed / reset ───────────────────────────────────────────────────────────

/**
 * Seed (or re-seed) the Demo class for one account: its teacherClasses entry,
 * the four teams, a fresh active session (earlier Demo sessions removed) and
 * a healthy starting state, so a hub opened before `run` starts already shows
 * a class with nothing to flag.
 */
export async function seedAccount(ctx, s, { dryRun = false, log = console.log, nowMs = Date.now() } = {}) {
    const scenario = loadScenario(REPO_ROOT);
    const plan = writePlan(ctx, dryRun);
    const tcRef = ctx.db.collection('teacherClasses').doc(s.uid);
    const tcSnap = await tcRef.get();
    plan.set(tcRef, teacherClassesDoc(s, tcSnap.exists ? tcSnap.data().classes : [], iso(nowMs)));
    const startMs = nowMs - SEED_SESSION_AGE_MIN * 60000;
    // Teams formed, and their members joined, before the lesson began.
    for (const letter of SIM_TEAM_LETTERS) {
        plan.set(ctx.db.collection('teams').doc(simTeamId(s, letter)), simTeamDoc(s, letter, iso(startMs - 5 * 60000)));
    }
    const prior = await demoSessionRefs(ctx, s);
    const session = await publishSession(ctx, s, plan, startMs);
    const teams = {};
    SIM_TEAM_LETTERS.forEach((letter, index) => {
        const ts = initialTeamState(nowMs, index);
        teams[letter] = ts;
        teamTick(ctx, plan, { s, letter, index, ts, tick: 0, warm: true, scenario, session, nowMs });
    });
    // Team A submitted station 1 a few minutes into the seeded lesson.
    await orientationWrites(ctx, plan, { s, scenario, session, atMs: nowMs - ORIENTATION_SEED_AGO_MS });
    plan.set(simControlRef(ctx, s), {
        uid: s.uid,
        sessionId: session.sessionId,
        classCode: session.classCode,
        sessionStartMs: startMs,
        lockAtMs: lockAtFor(startMs),
        cue: {},
        teams,
        running: false,
        runId: null,
        stopRequested: false,
        seededAt: iso(nowMs),
    });
    log(`  ${s.label}: Demo class, ${SIM_TEAM_LETTERS.length} teams, session ${session.sessionId}` +
        (prior.length ? ` (replacing ${prior.length} earlier Demo session(s))` : ''));
    if (!dryRun && prior.length) {
        const failed = await deleteRefs(ctx, prior.map((d) => d.ref));
        if (failed) throw new Error(`${failed} earlier Demo session(s) could not be removed`);
    }
    await plan.commit(log);
    return session;
}

/** Every document the simulator wrote for the account's sim teams. */
export async function simDataRefs(ctx, s) {
    const teamIds = SIM_TEAM_LETTERS.map((l) => simTeamId(s, l));
    const refs = [];
    refs.push(...await docsWhereIn(ctx, 'events', 'teamId', teamIds));
    refs.push(...await docsWithIdPrefix(ctx, 'sessions', `sess_px_${s.uid}_`));
    for (const id of teamIds) {
        refs.push(...await docsWithIdPrefix(ctx, 'teamDrafts', `${id}__`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamShares', `${id}_`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamDecisions', `${id}__`));
        refs.push(...await docsWithIdPrefix(ctx, 'teamSeats', `${id}__`));
        refs.push(...await docsWithIdPrefix(ctx, 'roleRotationHistory', `${id}_w`));
        refs.push(...await docsWithIdPrefix(ctx, 'pendingSubmissions', `${id}__`));
    }
    for (const c of ['hints', 'nudges', 'interventions', 'help-requests']) {
        refs.push(...await docsWhereIn(ctx, c, 'teamId', teamIds));
    }
    refs.push(...(await demoSessionRefs(ctx, s)).map((d) => d.ref));
    return refs;
}

export async function resetSim(ctx, s, { dryRun = false, log = console.log } = {}) {
    const refs = await simDataRefs(ctx, s);
    for (const [c, n] of summariseRefs(refs)) log(`  ${s.label}: ${dryRun ? 'would delete' : 'deleting'} ${String(n).padStart(4)} ${c}`);
    if (!dryRun) {
        const failed = await deleteRefs(ctx, refs);
        if (failed) throw new Error(`${failed} simulator document(s) could not be deleted`);
    }
    return seedAccount(ctx, s, { dryRun, log });
}

// ─── cue / uncue / restart / stop ───────────────────────────────────────────

async function readControl(ctx, s) {
    const snap = await simControlRef(ctx, s).get();
    if (!snap.exists) throw new UsageError(`${s.label} has no simulator state; run: node scripts/px-sim.mjs seed --account ${s.label}`);
    return snap.data();
}

function teamLetter(value) {
    const letter = String(value || 'C').trim().toUpperCase();
    if (!SIM_TEAM_LETTERS.includes(letter)) throw new UsageError(`--team must be one of ${SIM_TEAM_LETTERS.join(', ')}`);
    return letter;
}

export async function cue(ctx, s, { letter, signals, dryRun, settleMs = CUE_SETTLE_MS }) {
    const control = await readControl(ctx, s);
    const teamId = simTeamId(s, letter);
    const index = SIM_TEAM_LETTERS.indexOf(letter);
    const scenario = loadScenario(REPO_ROOT);
    const sessionRef = control.sessionId ? ctx.db.collection('classSessions').doc(control.sessionId) : null;
    const sessionSnap = sessionRef ? await sessionRef.get() : null;
    const session = sessionSnap && sessionSnap.exists ? sessionSnap.data() : null;
    if (!session || session.state !== 'active') {
        console.log(`  warning: the Demo session is ${session ? session.state : 'missing'}; the rail only raises ` +
            'these cards for an active session. Run `px-sim restart` and reload the hub.');
    } else if (Date.now() >= sessionLockAtMs(control, { ...session, sessionId: sessionRef.id })) {
        console.log(`  warning: the Demo session is over ${DEMO_SESSION_MINUTES} minutes old, so the hub has ` +
            'auto-locked it. Run `px-sim restart` and reload the hub.');
    }
    if (dryRun) {
        console.log(`  would mark Team ${letter} cued (${signals.join(', ')}) and back-date its events and draft`);
        return;
    }
    // Stop `run` from writing for the team first, then let an in-flight
    // tick settle, so nothing fresh lands after the rewrite below.
    await simControlRef(ctx, s).update({ [`cue.${letter}`]: { signals, at: iso(Date.now()) } });
    await sleep(settleMs);
    const now = Date.now();

    // A session younger than the stall is moved back so the stall fits in
    // it (the hub follows the change through its session listener).
    let startMs = session ? Date.parse(session.startTime) : control.sessionStartMs;
    const movedStart = session && session.state === 'active' ? cueSessionStart(now, startMs) : null;
    if (movedStart !== null) {
        await sessionRef.update({ startTime: iso(movedStart), liveStartTimeMs: movedStart });
        await simControlRef(ctx, s).update({ sessionStartMs: movedStart });
        console.log(`  Demo session start moved back to ${iso(movedStart)} so the stall fits inside it`);
        startMs = movedStart;
    }

    const plan = writePlan(ctx, false);
    const { events, rewrites } = await queueEventBackdates(ctx, plan, teamId, now, signals);
    // Read the team's station again: a tick under way when the cue landed
    // may have moved the team and written `teams` after the read above, and
    // a draft re-opened at the station it left would stay idle after uncue.
    const settled = await readControl(ctx, s);
    // Nothing to back-date for a kind (the team never ran): insert one,
    // already old.
    const ts = (settled.teams && settled.teams[letter]) || initialTeamState(now, index);
    const inserted = missingCueEvents(events, now, signals);
    for (const m of inserted) {
        const data = m.eventType === 'location_visit'
            ? locationVisitData(scenario, ts.loc, m.atMs)
            : hotspotTapData(scenario, ts.loc, 0, 1, SIM_ROLES[0], HOTSPOT_CONDITION);
        eventWrite(ctx, plan, { s, letter, memberIndex: 0, classSessionId: control.sessionId, eventType: m.eventType, data, atMs: m.atMs });
    }
    // The stuck rule reads the draft too (3 Dec 2026): a stuck team's
    // Recorder has stopped as well.
    const draftTarget = (signals.includes('idle') || signals.includes('stuck')) ? backdateDraft(now, startMs) : null;
    if (draftTarget) {
        const ref = ctx.db.collection('teamDrafts').doc(draftId(teamId, scenario.id, ts.loc));
        const draft = await ref.get();
        const { updatedAt, raisesAtMs } = draftTarget;
        if (draft.exists && !draft.data().submitted) plan.update(ref, { updatedAt });
        else plan.set(ref, liveDraftDoc(teamId, scenario.id, ts.loc, draftText(Math.max(1, ts.line)), updatedAt));
        const wait = Math.max(0, Math.ceil((raisesAtMs - now) / 60000));
        console.log(`  Team ${letter}: open draft idle since ${iso(updatedAt)}` +
            (wait ? ` (the idle-writer card can appear in about ${wait} min)` : ''));
    }
    await plan.commit();
    console.log(`  Team ${letter}: ${rewrites} event(s) back-dated` +
        (inserted.length ? `, ${inserted.length} inserted` : ''));

    // A tick that read the control document just before the cue can still
    // commit after the rewrite above (a slow link). A second pass a moment
    // later moves whatever it wrote back too; both passes use the same cut,
    // so the second touches only writes that landed after the first.
    await sleep(settleMs);
    const late = await settleCue(ctx, teamId, now, signals, draftTarget && draftTarget.updatedAt);
    if (late) console.log(`  Team ${letter}: ${late} later write(s) from a tick under way back-dated as well`);
    console.log(`  Expect a "${signals.includes('stuck') ? 'team-stuck' : 'idle-writer'}" card for Team ${letter} ` +
        `(${simTeamCode(s, letter)}) on the hub rail within about 30 seconds.`);
}

/** Queue the rewrites a cue applies to the team's events; returns the
 *  events read and how many were queued. */
async function queueEventBackdates(ctx, plan, teamId, nowMs, signals) {
    const snap = await ctx.db.collection('events').where('teamId', '==', teamId).get();
    const events = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const rewrites = backdateEvents(events, nowMs, signals);
    for (const r of rewrites) {
        const update = { timestamp: r.timestamp };
        if (r.dataTimestamp) update['data.timestamp'] = r.timestamp;
        plan.update(ctx.db.collection('events').doc(r.id), update);
    }
    return { events, rewrites: rewrites.length };
}

/**
 * The cue's second pass: events newer than the cut, and any open draft of
 * the team updated after the idle time the cue set (a tick that moved the
 * team opens a draft at the next station), are moved back again.
 */
async function settleCue(ctx, teamId, nowMs, signals, draftUpdatedAt) {
    const plan = writePlan(ctx, false);
    const { rewrites } = await queueEventBackdates(ctx, plan, teamId, nowMs, signals);
    let drafts = 0;
    if (Number.isFinite(draftUpdatedAt)) {
        for (const ref of await docsWithIdPrefix(ctx, 'teamDrafts', `${teamId}__`)) {
            const d = (await ref.get()).data() || {};
            if (d.submitted || !(Number(d.updatedAt) > draftUpdatedAt)) continue;
            plan.update(ref, { updatedAt: draftUpdatedAt });
            drafts++;
        }
    }
    await plan.commit();
    return rewrites + drafts;
}

async function uncue(ctx, s, { letter, dryRun }) {
    const control = await readControl(ctx, s);
    const scenario = loadScenario(REPO_ROOT);
    const session = { sessionId: control.sessionId, classCode: control.classCode, startTime: iso(control.sessionStartMs) };
    const plan = writePlan(ctx, dryRun);
    const index = SIM_TEAM_LETTERS.indexOf(letter);
    const ts = (control.teams && control.teams[letter]) || initialTeamState(Date.now(), index);
    // A warm tick: an arrival, a hotspot and a draft update, all now.
    teamTick(ctx, plan, { s, letter, index, ts, tick: 0, warm: true, scenario, session, nowMs: Date.now() });
    plan.update(simControlRef(ctx, s), {
        [`cue.${letter}`]: ctx.FieldValue.delete(),
        [`teams.${letter}`]: ts,
    });
    await plan.commit();
    if (dryRun) return;
    console.log(`  Team ${letter} resumed; its card clears on the rail's next refresh`);
}

/**
 * Republish the Demo session as the newest active one. An earlier Demo
 * session still active or locked is ended, as `run` does, so the slot never
 * holds two; the participant's own class sessions are left alone.
 */
export async function restart(ctx, s, { dryRun }) {
    await readControl(ctx, s);
    const { session, ended } = await freshSession(ctx, s, { dryRun, reason: 'px-sim-restart' });
    if (dryRun) return;
    console.log(`  Demo session republished as ${session.sessionId} (the newest active session)` +
        (ended ? `; ${ended} earlier one(s) ended.` : '.') +
        '\n  Reload the hub (it follows the newest active session when it loads), then open the Demo class' +
        '\n  and its Teams tab once: that loads its teams now; the rail alone refreshes them within a minute.');
}

async function stop(ctx, s, { keepSession, dryRun }) {
    await readControl(ctx, s);
    const plan = writePlan(ctx, dryRun);
    const nowIso = iso(Date.now());
    plan.update(simControlRef(ctx, s), { stopRequested: true, stoppedAt: nowIso });
    let ended = 0;
    if (!keepSession) {
        for (const d of await demoSessionRefs(ctx, s)) {
            const st = (d.data() || {}).state;
            if (st !== 'active' && st !== 'locked') continue;
            plan.update(d.ref, { state: 'ended', endTime: nowIso, endedReason: 'px-sim-stop' });
            ended++;
        }
    }
    await plan.commit();
    if (dryRun) return;
    console.log(`  stop requested${keepSession ? '' : `; ${ended} Demo session(s) ended`}`);
}

// ─── run ────────────────────────────────────────────────────────────────────

/**
 * End the account's active Demo sessions and publish a fresh one starting
 * now, so the hub that loads next adopts a live lesson.
 */
async function freshSession(ctx, s, { dryRun, reason }) {
    const plan = writePlan(ctx, dryRun);
    const nowMs = Date.now();
    let ended = 0;
    for (const d of await demoSessionRefs(ctx, s)) {
        const st = (d.data() || {}).state;
        if (st !== 'active' && st !== 'locked') continue;
        plan.update(d.ref, { state: 'ended', endTime: iso(nowMs), endedReason: reason });
        ended++;
    }
    const session = await publishSession(ctx, s, plan, nowMs);
    await orientationWrites(ctx, plan, { s, scenario: loadScenario(REPO_ROOT), session, atMs: nowMs });
    plan.update(simControlRef(ctx, s), {
        sessionId: session.sessionId,
        classCode: session.classCode,
        sessionStartMs: session.liveStartTimeMs,
        lockAtMs: lockAtFor(session.liveStartTimeMs),
    });
    await plan.commit();
    return { session, ended };
}

export async function run(ctx, s, { tickSeconds, ticks, resume, dryRun }) {
    const scenario = loadScenario(REPO_ROOT);
    const controlRef = simControlRef(ctx, s);
    let control = await readControl(ctx, s);
    if (!resume) {
        const { session, ended } = await freshSession(ctx, s, { dryRun, reason: 'px-sim-run' });
        if (!dryRun) {
            console.log(`  fresh Demo session ${session.sessionId}` + (ended ? ` (${ended} earlier one(s) ended)` : ''));
            control = await readControl(ctx, s);
        }
    } else {
        const plan = writePlan(ctx, dryRun);
        if (await orientationOnResume(ctx, plan, { s, scenario, control, atMs: Date.now() })) {
            await plan.commit();
            if (!dryRun) console.log(`  orientation station added to Demo session ${control.sessionId}`);
        }
    }
    const teams = {};
    SIM_TEAM_LETTERS.forEach((l, i) => { teams[l] = (control.teams && control.teams[l]) || initialTeamState(Date.now(), i); });

    if (dryRun) {
        const session = { sessionId: control.sessionId, classCode: control.classCode, startTime: iso(control.sessionStartMs) };
        const plan = writePlan(ctx, true);
        SIM_TEAM_LETTERS.forEach((letter, index) => {
            if (control.cue && control.cue[letter]) return;
            teamTick(ctx, plan, { s, letter, index, ts: teams[letter], tick: 0, warm: true, scenario, session, nowMs: Date.now() });
        });
        console.log(`  first tick (${plan.size} writes):`);
        await plan.commit();
        return;
    }

    const runId = `${process.pid}-${Date.now()}`;
    await controlRef.update({ runId, running: true, stopRequested: false, runStartedAt: iso(Date.now()) });
    let stopping = false;
    let wake = null;
    // A wake asked for while a tick is under way is kept, so the loop does
    // not then sleep through it.
    let wakeRequested = false;
    const interrupt = () => { wakeRequested = true; if (wake) wake(); };
    // The session the last tick ran in. When `restart` publishes another,
    // the loop wakes at once and its next tick is a warm start, so every
    // team has fresh activity in the new session before the participant
    // reloads the hub. Waiting for the next minute instead left the rail
    // reading the teams' activity from before the pause, which can flag
    // Team A, B or D as stuck beside the cued Team C.
    let tickedSessionId = null;
    const unsubscribe = controlRef.onSnapshot((snap) => {
        if (!snap.exists) { stopping = true; interrupt(); return; }
        control = snap.data();
        if (control.stopRequested || control.runId !== runId) { stopping = true; interrupt(); }
        else if (tickedSessionId && control.sessionId !== tickedSessionId) interrupt();
    }, (err) => console.warn('  control listener:', err.message));
    const onSignal = () => { console.log('\n  stopping after this tick…'); stopping = true; interrupt(); };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);

    // The simulated devices: print what the teacher sends them.
    const startedIso = iso(Date.now());
    const teamIds = SIM_TEAM_LETTERS.map((l) => simTeamId(s, l));
    const seen = new Set();
    const listeners = ['hints', 'nudges', 'interventions'].map((c) =>
        ctx.db.collection(c).where('teamId', 'in', teamIds).onSnapshot((snap) => {
            snap.docChanges().forEach((ch) => {
                if (ch.type !== 'added' || seen.has(c + ch.doc.id)) return;
                seen.add(c + ch.doc.id);
                const d = ch.doc.data() || {};
                if (String(d.createdAt || '') < startedIso) return;
                const letter = String(d.teamId).slice(-1);
                console.log(`  [Team ${letter} device] ${c.replace(/s$/, '')} received: ${d.text || d.kind || ''}`);
            });
        }, (err) => console.warn(`  ${c} listener:`, err.message)));

    console.log(`  running for ${s.label} (tick ${tickSeconds} s). Ctrl-C or \`px-sim stop\` ends it.`);
    let tick = 0;
    let paused = null;
    let warnedLock = false;
    try {
        while (!stopping && (ticks === undefined || tick < ticks)) {
            const nowMs = Date.now();
            const sessionSnap = control.sessionId
                ? await ctx.db.collection('classSessions').doc(control.sessionId).get() : null;
            const session = sessionSnap && sessionSnap.exists ? { ...sessionSnap.data(), sessionId: sessionSnap.id } : null;
            const lockAtMs = session ? sessionLockAtMs(control, session) : 0;
            if (!session || session.state !== 'active' || nowMs >= lockAtMs) {
                if (paused !== true) {
                    console.log(`  ${iso(nowMs)} Demo session ${session ? session.state : 'missing'}: teams wait. ` +
                        'Republish it with: node scripts/px-sim.mjs restart --account ' + s.label);
                }
                paused = true;
            } else {
                const newSession = tickedSessionId !== null && session.sessionId !== tickedSessionId;
                const warm = paused === true || newSession;
                // A new session is named first: after T3 `run` has usually
                // seen the old one end (paused), and the runbook tells the
                // moderator to wait for the "new Demo session" line before cueing.
                if (newSession) console.log(`  ${iso(nowMs)} new Demo session ${session.sessionId}: teams start afresh`);
                else if (paused === true) console.log(`  ${iso(nowMs)} Demo session active again: teams resume`);
                paused = false;
                if (!warnedLock && lockAtMs - nowMs < LOCK_WARNING_MIN * 60000) {
                    warnedLock = true;
                    console.log(`  note: the hub auto-locks this Demo session at ${iso(lockAtMs)}; ` +
                        '`px-sim restart` republishes it.');
                }
                // Read the cues fresh just before planning. A tick already
                // past the read when a cue lands still writes for the cued
                // team; the cue waits for it before back-dating and checks
                // again a moment later, so those writes are moved back too.
                control = (await controlRef.get()).data() || control;
                const plan = writePlan(ctx, false);
                const done = [];
                SIM_TEAM_LETTERS.forEach((letter, index) => {
                    if (control.cue && control.cue[letter]) return;
                    teamTick(ctx, plan, { s, letter, index, ts: teams[letter], tick, warm, scenario, session, nowMs });
                    done.push(letter);
                });
                await plan.commit(() => {});
                tickedSessionId = session.sessionId;
                await controlRef.update({ teams, lastTickAt: iso(nowMs), tick });
                console.log(`  ${iso(nowMs)} tick ${tick}: ${done.map((l) => 'Team ' + l).join(', ') || 'no team'} ` +
                    `(${plan.size} writes)${Object.keys(control.cue || {}).length ? `; cued: ${Object.keys(control.cue).join(', ')}` : ''}`);
                tick++;
            }
            if (stopping || (ticks !== undefined && tick >= ticks)) break;
            if (!wakeRequested) {
                await new Promise((r) => {
                    const timer = setTimeout(r, tickSeconds * 1000);
                    wake = () => { clearTimeout(timer); r(); };
                });
            }
            wake = null;
            wakeRequested = false;
        }
    } finally {
        unsubscribe();
        listeners.forEach((u) => u());
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
        const latest = (await controlRef.get()).data() || {};
        if (latest.runId === runId) await controlRef.update({ running: false, runId: null, stoppedAt: iso(Date.now()) });
        console.log('  simulator stopped');
    }
}

// ─── main ───────────────────────────────────────────────────────────────────

async function main() {
    const target = guardOrExit(process.env);
    const { opts, positional } = parseArgs(process.argv.slice(2), SPEC);
    const sub = positional[0];
    if (!SUBCOMMANDS.includes(sub) || positional.length !== 1) throw new UsageError(usage());
    const n = parseAccount(opts.account);
    if (!n) throw new UsageError(`--account PXnn is required\n${usage()}`);
    const s = slot(n);
    const dryRun = !!opts['dry-run'];
    const letter = teamLetter(opts.team);
    let signals;
    try { signals = parseSignals(opts.signals); } catch (e) { throw new UsageError(`--signals: ${e.message} (stuck, idle)`); }
    const tickSeconds = opts['tick-seconds'] === undefined ? TICK_MS / 1000 : opts['tick-seconds'];
    if (tickSeconds < 5) throw new UsageError('--tick-seconds must be at least 5');

    printBanner(target, `px-sim ${sub}`, dryRun);
    console.log(`Account: ${s.label}`);
    const ctx = await connect(target);
    const teacher = await ctx.db.collection('teachers').doc(s.uid).get();
    if (!teacher.exists || teacher.data().px !== true) {
        throw new UsageError(`refusing: teachers/${s.uid} is not a provisioned PX account`);
    }

    if (sub === 'seed') await seedAccount(ctx, s, { dryRun });
    else if (sub === 'reset') await resetSim(ctx, s, { dryRun });
    else if (sub === 'cue') await cue(ctx, s, { letter, signals, dryRun });
    else if (sub === 'uncue') await uncue(ctx, s, { letter, dryRun });
    else if (sub === 'restart') await restart(ctx, s, { dryRun });
    else if (sub === 'stop') await stop(ctx, s, { keepSession: !!opts['keep-session'], dryRun });
    else if (sub === 'run') await run(ctx, s, { tickSeconds, ticks: opts.ticks, resume: !!opts.resume, dryRun });
    process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runMain(main);
}
