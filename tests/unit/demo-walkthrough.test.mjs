/**
 * The walkthrough (ar-app/js/demo-walkthrough.js) of the teachers' evaluation
 * session promises two things to whoever shows it.
 *
 * It is the session the teachers had. Its documents are the ones the evaluation's
 * scripts wrote (scripts/px-fixtures.mjs builds them, scripts/px-sim.mjs moves the
 * teams on and cues the stall), so each shape is compared here with the builder it
 * copies: the class, the teams, the session, the event envelope, Team A's finished
 * report (its vocabulary figures included) and the simulator's timing.
 *
 * Its class behaves as the teachers saw it. The verdicts come from the real
 * evalTeamStuck and evalIdleWriter, lifted out of
 * ar-app/teacher-dashboard/attention-queue.js with the snapshot mappers that feed
 * them: no card for an hour of the class at work, both of Team C's cards at once
 * after "Make a team need attention" and for as long as it stays, none again after
 * "Let Team C carry on".
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const imp = (rel) => import(pathToFileURL(resolve(repo, rel)).href);
const fx = await imp('scripts/px-fixtures.mjs');
const sched = await imp('scripts/px-sim-schedule.mjs');

// The walkthrough as demo.html loads it: no demonstration database, so it
// only defines its functions.
function loadWalkthrough() {
    const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('ar-app/js/demo-walkthrough.js'), sandbox);
    assert.ok(sandbox.MarsvetWalkthrough, 'the walkthrough must export MarsvetWalkthrough');
    return sandbox.MarsvetWalkthrough;
}
const W = loadWalkthrough();

const sector = (() => {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/scenarios-tourism.js'), ctx);
    return ctx.window.SCENARIOS_DATA.tourism;
})();
const vocabSpec = JSON.parse(read('ar-app/js/vocab-spec.json'));

const MIN = 60000;
const T0 = Date.parse('2026-10-30T09:00:00.000Z');
// A copy through JSON, as the demo store keeps it.
const plain = (x) => JSON.parse(JSON.stringify(x));

function seeded(nowMs = T0) {
    let r = 0;
    const built = W.seed({ nowMs, sector, vocabSpec, random: () => ((r = (r * 9301 + 49297) % 233280) / 233280) });
    return { store: plain(built.store), state: plain(built.state), classes: plain(built.classes) };
}

const slot = fx.slot(1);
const keys = (o) => Object.keys(o).sort();

// ─── The documents the evaluation's scripts wrote ───────────────────────────

test('the class, its teams and its session have the evaluation’s shapes', () => {
    const { store, state, classes } = seeded();
    const fxClass = fx.demoClassEntry(slot);
    assert.deepEqual(classes, [{ ...fxClass, ownerUid: W.TEACHER_UID }]);
    assert.deepEqual(store.teacherClasses[W.TEACHER_UID].classes, classes);

    const session = store.classSessions[state.sessionId];
    const fxSession = fx.demoSessionDoc(slot, T0 - 15 * MIN, 'MARS-TEST');
    assert.deepEqual(keys(session), keys(fxSession));
    for (const k of ['className', 'classId', 'scenarioId', 'durationMs', 'autoLockAfterMinutes', 'state', 'endTime']) {
        assert.deepEqual(session[k], fxSession[k], k);
    }
    assert.equal(session.teacherId, W.TEACHER_UID);
    assert.equal(session.liveStartTimeMs, T0 - 15 * MIN, 'the session has run for 15 minutes');

    assert.deepEqual(Object.values(store.teams).map((t) => t.name).sort(), ['Team A', 'Team B', 'Team C', 'Team D']);
    for (const letter of fx.SIM_TEAM_LETTERS) {
        const team = store.teams[W.teamId(letter)];
        const fxTeam = fx.simTeamDoc(slot, letter, session.startTime);
        assert.deepEqual(keys(team), keys(fxTeam), letter);
        for (const k of ['name', 'classId', 'condition', 'maxSize', 'isConfigured', 'isFull', 'isActive']) {
            assert.deepEqual(team[k], fxTeam[k], `${letter} ${k}`);
        }
        assert.deepEqual(team.members.map((m) => m.name), fxTeam.members.map((m) => m.name));
        assert.deepEqual(team.members.map((m) => m.id), fxTeam.members.map((m) => m.id));
        assert.deepEqual(keys(team.members[0]), keys(fxTeam.members[0]));
        assert.equal(team.captainId, team.members[0].id);
        assert.deepEqual(team.roster, team.members.map((m) => m.email));
        assert.match(team.code, /^MARS-[A-HJ-NP-Z2-9]{4}$/);
    }
    assert.equal(new Set(Object.values(store.teams).map((t) => t.code)).size, 4, 'one code per team');
});

test('eight sample students wait to be placed, under the demonstration account', () => {
    const { store } = seeded();
    const students = Object.values(store.students);
    const fxStudents = fx.studentDocs(slot, 'x');
    assert.equal(students.length, fx.STUDENTS_PER_ACCOUNT);
    assert.deepEqual(students.map((s) => s.name).sort(), fxStudents.map((s) => s.data.name).sort());
    for (const s of students) {
        assert.deepEqual(keys(s), keys(fxStudents[0].data).filter((k) => k !== 'px'));
        assert.deepEqual(s.teacherUids, [W.TEACHER_UID]);
        assert.match(s.email, /^student\.a[1-8]@example\.org$/);
    }
});

test('nothing on screen names a slot, a participant code or a real address', () => {
    const { store, state } = seeded();
    const text = JSON.stringify({ store, state });
    assert.doesNotMatch(text, /\bpx\d{2}\b|PX\d{2}|PX Teacher|ar-vet-px/i);
    const addresses = text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || [];
    for (const a of new Set(addresses)) {
        assert.ok(a === 'demo@classroom.local' || a.endsWith('@example.org'), a);
    }
});

test('Team A’s finished report is the one the evaluation showed, with the one invoice of the story', () => {
    const { store, state } = seeded();
    // The evaluation's report spoke of three unpaid suppliers; the story has one
    // disputed invoice. The fixture stays as it was shown.
    const shown = fx.ORIENTATION_TEXT.replace('Three suppliers are still waiting for payment.', 'One supplier invoice, €4,700, is still disputed.');
    assert.notEqual(shown, fx.ORIENTATION_TEXT);
    assert.equal(W.ORIENTATION_TEXT, shown);
    const pendings = Object.entries(store.pendingSubmissions);
    assert.equal(pendings.length, 1);
    const [pendingId, pending] = pendings[0];
    const teamA = W.teamId('A');
    assert.equal(pendingId, fx.pendingSubmissionId(teamA, 'tourism-04', 0));
    const scenario = fx.loadScenario(repo);
    const fxPending = fx.finalPendingSubmissionDoc({
        teamId: teamA, recorderStudentId: 'S903', scenarioId: 'tourism-04', locationIndex: 0,
        text: shown, timeSpentSec: fx.ORIENTATION_TIME_SPENT_SEC,
        vocabUsed: fx.vocabUsedIn(scenario.locations[0].vocabulary, shown),
        recordedAt: 'r', pendingUntilMs: 0, finalizedAt: 'f', finalizedBy: 'S903',
    });
    assert.deepEqual(keys(pending), keys(fxPending));
    for (const k of ['recorderStudentId', 'submittedByRole', 'wordCount', 'timeSpentSec', 'vocabUsed', 'status', 'finalizedBy', 'responseText']) {
        // plain(): loadScenario builds its arrays in another realm.
        assert.deepEqual(pending[k], plain(fxPending[k]), k);
    }
    assert.equal(pending.wordCount, 126);

    const events = Object.values(store.events);
    const submission = events.filter((e) => e.eventType === 'writing_submission');
    assert.equal(submission.length, 1);
    const metrics = fx.vocabularyMetrics(vocabSpec, shown, 'tourism');
    const fxData = fx.writingSubmissionData({ pending: fxPending, pendingId, metrics });
    assert.deepEqual(keys(submission[0].data), keys(fxData));
    for (const k of Object.keys(metrics).filter((m) => m in fxData)) {
        assert.deepEqual(submission[0].data[k], fxData[k], k);
    }
    assert.equal(events.filter((e) => e.eventType === 'location_consensus').length, 1);
    assert.equal(submission[0].classSessionId, state.sessionId);
    // The report's draft is submitted, so the rail never reads it as idle.
    assert.equal(store.teamDrafts[fx.draftId(teamA, 'tourism-04', 0)].submitted, true);
});

test('the event envelope and the drafts are the simulator’s', () => {
    const { store, state } = seeded();
    const e = Object.values(store.events).find((x) => x.eventType === 'location_visit');
    const fxEnvelope = fx.eventEnvelope({ s: slot, letter: 'B', memberIndex: 0, classSessionId: state.sessionId,
        eventType: 'location_visit', data: {}, atMs: T0 });
    assert.deepEqual(keys(e), keys({ ...fxEnvelope, savedAt: 'x' }));
    assert.equal(e.teacherUid, W.TEACHER_UID);
    assert.match(e.sessionId, /^sess_walk_[A-D][1-4]$/, 'never a demo_ session, which the LA views drop');
    const live = Object.values(store.teamDrafts).filter((d) => !d.submitted);
    assert.equal(live.length, 4, 'one open draft per team');
    for (const d of live) {
        assert.deepEqual(keys(d), keys(fx.liveDraftDoc('t', 's', 0, 'x', 0)));
        assert.equal(d.text, fx.DRAFT_LINES[0]);
        assert.equal(typeof d.updatedAt, 'number', 'the rail reads updatedAt as milliseconds');
    }
});

test('the timing is the simulator’s, tick for tick', () => {
    assert.equal(W.TICK_MS, sched.TICK_MS);
    for (let tick = 0; tick < 48; tick++) {
        for (let team = 0; team < 4; team++) {
            assert.deepEqual(plain(W.planTick(tick, team, false)), sched.planTick(tick, team), `tick ${tick} team ${team}`);
        }
    }
    assert.deepEqual(plain(W.planTick(5, 1, true)), sched.planTick(5, 1, { warm: true }));
    const events = [
        { id: 'a', eventType: 'location_visit', timestamp: new Date(T0 - 2 * MIN).toISOString() },
        { id: 'b', eventType: 'hotspot_tap', timestamp: new Date(T0 - 1 * MIN).toISOString() },
        { id: 'c', eventType: 'location_visit', timestamp: new Date(T0 - 30 * MIN).toISOString() },
        { id: 'd', eventType: 'cases_info_sharing', timestamp: new Date(T0).toISOString() },
    ];
    assert.deepEqual(plain(W.backdateEvents(events, T0)), sched.backdateEvents(events, T0));
});

// ─── The rail, as shipped ───────────────────────────────────────────────────

const AQ = read('ar-app/teacher-dashboard/attention-queue.js');

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature, from = 0) {
    const start = src.indexOf(signature, from);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start + signature.length - 1);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const IDLE_CONST = AQ.match(/var IDLE_WRITER_THRESHOLD_MIN = \d+;/);
assert.ok(IDLE_CONST, 'the idle-writer threshold moved');
const evaluators = new Function('caches', 'Date', 'Math', [
    'var window = {};',
    lift(AQ, 'function sessionIsLive(session) {'),
    lift(AQ, 'function timeRanOut(session, now) {'),
    lift(AQ, 'function sessionIsOpen(session, now) {'),
    lift(AQ, 'function isPaperArmTeam(team) {'),
    lift(AQ, 'function isHelpFixedTeam(team) {'),
    IDLE_CONST[0],
    lift(AQ, 'function evalTeamStuck(session, teams, now) {'),
    lift(AQ, 'function evalIdleWriter(session, teams, now) {'),
    'return { evalTeamStuck: evalTeamStuck, evalIdleWriter: evalIdleWriter };',
].join('\n'));
const eventsMapper = (() => {
    const start = AQ.indexOf('caches.recentEvents = [];');
    const end = AQ.indexOf('refresh();', start);
    assert.ok(start !== -1 && end > start, 'the events listener mapping moved');
    return new Function('snap', 'caches', 'keepVisible', 'session', AQ.slice(start, end));
})();
const draftMapper = (() => {
    const at = AQ.indexOf("subscribeByTeam(db, 'teamDrafts'");
    assert.notEqual(at, -1, 'the teamDrafts subscription moved');
    return new Function('return (' + lift(AQ, 'function (doc) {', at) + ');')();
})();

/** The rail's cards for the store at `now`, as their ids. */
function cards(store, state, now) {
    const caches = { recentEvents: [], teamDrafts: [] };
    // The rail's listener asks for the last hour of events.
    const since = new Date(now - 60 * MIN).toISOString();
    const docs = Object.entries(store.events).filter(([, d]) => d.timestamp >= since)
        .map(([id, d]) => ({ id, data: () => d, get: (k) => d[k] }));
    const session = { ...store.classSessions[state.sessionId], sessionId: state.sessionId };
    eventsMapper({ docs, forEach: (fn) => docs.forEach(fn) }, caches, (snap) => snap.docs, session);
    caches.teamDrafts = Object.entries(store.teamDrafts).map(([id, d]) => draftMapper({ id, data: () => d }));
    const ev = evaluators(caches, Date, Math);
    const teams = Object.values(store.teams);
    return [...ev.evalTeamStuck(session, teams, now), ...ev.evalIdleWriter(session, teams, now)].map((c) => c.id).sort();
}

/** The class at work from `from` to `until`: the tab's pump checks every 5 s and ticks once a minute. */
function run(store, state, from, until, onCheck) {
    for (let t = from; t <= until; t += 5000) {
        if (t - (state.lastTickAt || 0) >= W.TICK_MS) {
            W.tick(store, state, t);
            W.prune(store, t);
        }
        if (onCheck && (t - from) % 15000 === 0) onCheck(t, cards(store, state, t));
    }
}

const TEAM_C = W.teamId('C');

test('an hour of the class at work never raises a card', () => {
    const { store, state } = seeded();
    let checks = 0;
    run(store, state, T0, T0 + 60 * MIN, (t, c) => {
        checks++;
        assert.deepEqual(c, [], `card(s) at +${(t - T0) / MIN} min: ${c.join(', ')}`);
    });
    assert.ok(checks > 200);
});

test('the alert raises both of Team C’s cards at once, for as long as it stays, and only Team C’s', () => {
    const { store, state } = seeded();
    run(store, state, T0, T0 + 20 * MIN);
    const cueAt = T0 + 20 * MIN + 2000;
    W.cue(store, state, cueAt);
    let checks = 0;
    run(store, state, cueAt, cueAt + 15 * MIN, (t, c) => {
        checks++;
        assert.deepEqual(c.filter((x) => x.startsWith('team-stuck:')), [`team-stuck:${TEAM_C}`]);
        const idle = c.filter((x) => x.startsWith('idle-writer:'));
        assert.equal(idle.length, 1, idle.join(', '));
        assert.ok(idle[0].startsWith(`idle-writer:${TEAM_C}__`), idle[0]);
        assert.equal(c.length, 2, c.join(', '));
    });
    assert.ok(checks > 50);
    // A second pass (the tab repeats the cue a moment later) changes nothing.
    const before = JSON.stringify(store);
    W.cue(store, state, cueAt + 2500);
    assert.equal(JSON.stringify(store), before);
});

test('"Let Team C carry on" clears both cards at once, and the class stays clear', () => {
    const { store, state } = seeded();
    run(store, state, T0, T0 + 20 * MIN);
    W.cue(store, state, T0 + 20 * MIN);
    run(store, state, T0 + 20 * MIN, T0 + 25 * MIN);
    assert.equal(cards(store, state, T0 + 25 * MIN).length, 2);
    W.uncue(store, state, T0 + 25 * MIN + 1000);
    run(store, state, T0 + 25 * MIN + 1000, T0 + 50 * MIN, (t, c) => {
        assert.deepEqual(c, [], `card(s) at +${(t - T0) / MIN} min: ${c.join(', ')}`);
    });
});

test('an alert raised the moment the walkthrough starts still shows both cards', () => {
    const { store, state } = seeded();
    W.cue(store, state, T0 + 1000);
    assert.equal(cards(store, state, T0 + 1000).length, 2);
    assert.ok(cards(store, state, T0 + 1000).includes(`team-stuck:${TEAM_C}`));
});

test('the teams wait while the session is ended, then start afresh', () => {
    const { store, state } = seeded();
    run(store, state, T0, T0 + 5 * MIN);
    // Task 3 ends the Demo class's session ("End it and start").
    store.classSessions[state.sessionId].state = 'ended';
    const events = Object.keys(store.events).length;
    assert.equal(W.tick(store, state, T0 + 7 * MIN), false);
    assert.equal(Object.keys(store.events).length, events, 'no writes while the session is ended');
    store.classSessions[state.sessionId].state = 'active';
    assert.equal(W.tick(store, state, T0 + 30 * MIN), true);
    assert.deepEqual(cards(store, state, T0 + 30 * MIN), [], 'a warm start: nobody reads as stalled');
});

test('old events leave the store, the finished report’s stay', () => {
    const { store, state } = seeded();
    run(store, state, T0, T0 + 4 * 60 * MIN);
    const cut = new Date(T0 + 4 * 60 * MIN - 2 * 60 * MIN - MIN).toISOString();
    const events = Object.values(store.events);
    assert.ok(events.every((e) => e.timestamp >= cut || ['writing_submission', 'location_consensus'].includes(e.eventType)));
    assert.equal(events.filter((e) => e.eventType === 'writing_submission').length, 1);
    assert.ok(JSON.stringify(store).length < 600000, `the store stays small: ${JSON.stringify(store).length} bytes`);
});

test('the session never runs past its auto-lock: the teams wait', () => {
    const { store, state } = seeded();
    const lockAt = state.lockAtMs;
    assert.equal(lockAt, T0 - 15 * MIN + 90 * MIN);
    state.lastTickAt = lockAt - 30000;
    assert.equal(W.tick(store, state, lockAt + 1000), false);
});

test('a hidden hub tab whose timers slow to a tick every two minutes still raises no card', () => {
    // Chrome throttles the timers of a tab left in the background (the hub
    // behind the learner station tab, or behind slides): ticks then fall a
    // minute or two apart, and at that pace a team at work crossed the rail's
    // thresholds. A late tick is a warm start instead.
    const { store, state } = seeded();
    for (let t = T0 + 119000; t <= T0 + 45 * MIN; t += 119000) {
        assert.equal(W.tick(store, state, t), true);
        W.prune(store, t);
        for (const at of [t, t + 60000, t + 118000]) {
            const c = cards(store, state, at);
            assert.deepEqual(c, [], `card(s) at +${((at - T0) / MIN).toFixed(1)} min: ${c.join(', ')}`);
        }
    }
});
