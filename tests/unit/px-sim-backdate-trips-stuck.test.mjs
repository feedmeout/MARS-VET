/**
 * The PX simulator's promise to the moderator: before the cue, no card for any
 * simulated team; after `px-sim cue`, Team C raises "stuck at the same location" (team-stuck)
 * and "no writing activity" (idle-writer), and nobody else does.
 *
 * Nothing here is a model of either side. The writes come from the real scripts/px-sim.mjs
 * teamTick (seed tick, then a `run` minute by minute), captured by a fake write plan; the cue
 * applies the real back-date helpers from scripts/px-sim-schedule.mjs; and the verdicts come from
 * the real evalTeamStuck and evalIdleWriter, brace-lifted out of
 * ar-app/teacher-dashboard/attention-queue.js together with the real snapshot mappers that turn
 * events and teamDrafts docs into the caches they read. If either side drifts (a threshold, a
 * field type, a timestamp format), the test fails here instead of in front of a participant.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AQ = readFileSync(resolve(repo, 'ar-app/teacher-dashboard/attention-queue.js'), 'utf8');
const imp = (rel) => import(pathToFileURL(resolve(repo, rel)).href);
const sim = await imp('scripts/px-sim.mjs');
const fx = await imp('scripts/px-fixtures.mjs');
const sched = await imp('scripts/px-sim-schedule.mjs');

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

// ─── The rail, as shipped ───────────────────────────────────────────────────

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

// The events listener body: fills caches.recentEvents from a snapshot.
const eventsMapper = (() => {
    const start = AQ.indexOf('caches.recentEvents = [];');
    const end = AQ.indexOf('refresh();', start);
    assert.ok(start !== -1 && end > start, 'the events listener mapping moved');
    return new Function('snap', 'caches', 'keepVisible', 'session', AQ.slice(start, end));
})();
// The teamDrafts row mapper passed to subscribeByTeam.
const draftMapper = (() => {
    const at = AQ.indexOf("subscribeByTeam(db, 'teamDrafts'");
    assert.notEqual(at, -1, 'the teamDrafts subscription moved');
    return new Function('return (' + lift(AQ, 'function (doc) {', at) + ');')();
})();

// ─── The simulator, as shipped ──────────────────────────────────────────────

const s = fx.slot(1);
const scenario = fx.loadScenario(repo);
const teams = fx.SIM_TEAM_LETTERS.map((l) => fx.simTeamDoc(s, l, '2026-05-01T09:40:00.000Z'));
const TEAM_C = fx.simTeamId(s, 'C');

/** A Firestore stand-in that keeps what teamTick writes. */
function store() {
    const events = new Map();
    const drafts = new Map();
    let n = 0;
    const ctx = {
        db: { collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}`, id }) }) },
        FieldValue: { serverTimestamp: () => '__server__' },
    };
    const plan = {
        add(collection, data) { if (collection === 'events') events.set(`e${++n}`, { ...data }); },
        set(ref, data) { if (ref.path.startsWith('teamDrafts/')) drafts.set(ref.id, { ...data }); },
        update() {},
    };
    return { ctx, plan, events, drafts };
}

function verdict(st, session, now) {
    const caches = { recentEvents: [], teamDrafts: [] };
    const docs = [...st.events.entries()].map(([id, d]) => ({ id, data: () => d, get: (k) => d[k] }));
    eventsMapper({ docs, forEach: (fn) => docs.forEach(fn) }, caches, (snap) => snap.docs, session);
    caches.teamDrafts = [...st.drafts.entries()].map(([id, d]) => draftMapper({ id, data: () => d }));
    const ev = evaluators(caches, Date, Math);
    return [...ev.evalTeamStuck(session, teams, now), ...ev.evalIdleWriter(session, teams, now)]
        .map((c) => c.id).sort();
}

const MIN = 60000;
const T0 = Date.parse('2026-05-01T10:00:00.000Z');

/** Seed at T0, `run` from T0 + 30 s, a tick a minute; Team C cued at `cueAt`. */
function scenarioRun({ cueAt = Infinity, signals = sched.SIGNALS, until, checkEvery = 15000, onCheck,
    sessionStart = T0 - sim.SEED_SESSION_AGE_MIN * MIN, events = true }) {
    const st = store();
    const session = fx.demoSessionDoc(s, sessionStart, 'MARS-TEST');
    const state = {};
    fx.SIM_TEAM_LETTERS.forEach((letter, index) => {
        state[letter] = sim.initialTeamState(T0, index);
        sim.teamTick(st.ctx, st.plan, { s, letter, index, ts: state[letter], tick: 0, warm: true, scenario, session, nowMs: T0 });
    });
    let cued = false;
    let nextTick = T0 + 30000;
    let tick = 0;
    for (let t = T0; t <= until; t += checkEvery) {
        while (nextTick <= t) {
            if (!cued && nextTick >= cueAt) applyCue();
            fx.SIM_TEAM_LETTERS.forEach((letter, index) => {
                if (cued && letter === 'C') return;
                sim.teamTick(st.ctx, st.plan, { s, letter, index, ts: state[letter], tick, warm: false, scenario, session, nowMs: nextTick });
            });
            tick++;
            nextTick += MIN;
        }
        if (!cued && t >= cueAt) applyCue();
        onCheck(t, verdict(st, session, t), cued);
    }
    function applyCue() {
        cued = true;
        // As px-sim cue does: a session younger than the stall moves back.
        const moved = sched.cueSessionStart(cueAt, session.liveStartTimeMs);
        if (moved !== null) {
            session.startTime = new Date(moved).toISOString();
            session.liveStartTimeMs = moved;
        }
        if (!events) {
            for (const [id, d] of [...st.events.entries()]) if (d.teamId === TEAM_C) st.events.delete(id);
        }
        const cEvents = [...st.events.entries()].filter(([, d]) => d.teamId === TEAM_C)
            .map(([id, d]) => ({ id, eventType: d.eventType, timestamp: d.timestamp }));
        for (const m of sched.missingCueEvents(cEvents, cueAt, signals)) {
            st.events.set(`ins-${m.eventType}`, fx.eventEnvelope({ s, letter: 'C', memberIndex: 0,
                classSessionId: session.sessionId, eventType: m.eventType, data: {}, atMs: m.atMs }));
        }
        for (const r of sched.backdateEvents(cEvents, cueAt, signals)) {
            const doc = st.events.get(r.id);
            doc.timestamp = r.timestamp;
            if (r.dataTimestamp) doc.data = { ...doc.data, timestamp: r.timestamp };
        }
        // As px-sim cue does: the stuck rule reads the draft too.
        if (signals.includes('idle') || signals.includes('stuck')) {
            const id = fx.draftId(TEAM_C, scenario.id, state.C.loc);
            st.drafts.get(id).updatedAt = sched.backdateDraft(cueAt, session.liveStartTimeMs).updatedAt;
        }
    }
    return st;
}

test('pre-cue: a seeded class running for 45 minutes never raises a card', () => {
    let checks = 0;
    scenarioRun({
        until: T0 + 45 * MIN,
        onCheck(t, cards) {
            checks++;
            assert.deepEqual(cards, [], `card(s) at +${(t - T0) / 60000} min: ${cards.join(', ')}`);
        },
    });
    assert.ok(checks > 150);
});

test('post-cue: Team C alone raises team-stuck and idle-writer, at once and for as long as it stays cued', () => {
    const cueAt = T0 + 20 * MIN + 10000;
    let after = 0;
    scenarioRun({
        cueAt,
        until: cueAt + 12 * MIN,
        onCheck(t, cards, cued) {
            if (!cued) {
                assert.deepEqual(cards, [], `pre-cue card at +${(t - T0) / 60000} min`);
                return;
            }
            after++;
            assert.deepEqual(cards.filter((c) => c.startsWith('team-stuck:')), [`team-stuck:${TEAM_C}`]);
            const idle = cards.filter((c) => c.startsWith('idle-writer:'));
            assert.equal(idle.length, 1, `one idle-writer card, got ${idle.join(', ')}`);
            assert.ok(idle[0].startsWith(`idle-writer:${TEAM_C}__`), idle[0]);
            assert.equal(cards.length, 2, cards.join(', '));
        },
    });
    assert.ok(after > 40);
});

test('a cue three minutes into a fresh session (run just launched) still raises both cards', () => {
    const cueAt = T0 + 3 * MIN;
    let after = 0;
    scenarioRun({
        sessionStart: T0, cueAt, until: cueAt + 4 * MIN,
        onCheck(t, cards, cued) {
            if (!cued) { assert.deepEqual(cards, []); return; }
            after++;
            assert.equal(cards.length, 2, cards.join(', '));
            assert.ok(cards.includes(`team-stuck:${TEAM_C}`));
        },
    });
    assert.ok(after > 10);
});

test('a cue for a team with no events at all inserts what it needs', () => {
    const cueAt = T0 + 15 * MIN;
    scenarioRun({
        cueAt, events: false, until: cueAt + 2 * MIN,
        onCheck(t, cards, cued) {
            if (cued) assert.ok(cards.includes(`team-stuck:${TEAM_C}`), cards.join(', '));
        },
    });
});

test('a stuck-only cue raises team-stuck at once; the Recorder stops with the team, so its card comes too', () => {
    // The stuck rule reads any activity, the Recorder's draft included: a team
    // still writing is not stuck.
    const cueAt = T0 + 15 * MIN;
    scenarioRun({
        cueAt, signals: ['stuck'], until: cueAt + 3 * MIN,
        onCheck(t, cards, cued) {
            if (!cued) return;
            assert.ok(cards.includes(`team-stuck:${TEAM_C}`), cards.join(', '));
            assert.equal(cards.length, 2, cards.join(', '));
        },
    });
});

test('an idle-only cue raises idle-writer and not team-stuck', () => {
    const cueAt = T0 + 15 * MIN;
    scenarioRun({
        cueAt, signals: ['idle'], until: cueAt + 3 * MIN,
        onCheck(t, cards, cued) {
            if (!cued) return;
            assert.equal(cards.length, 1, cards.join(', '));
            assert.ok(cards[0].startsWith(`idle-writer:${TEAM_C}__`));
        },
    });
});

test('the schedule keeps every healthy team inside the rail thresholds, with margin', () => {
    for (let i = 0; i < fx.SIM_TEAM_LETTERS.length; i++) {
        assert.ok(sched.maxGapTicks('hotspot', i, 240) <= sched.HOTSPOT_QUIET_MIN - 2);
        assert.ok(sched.maxGapTicks('draft', i, 240) <= sched.IDLE_WRITER_MIN - 2);
        assert.ok(sched.maxGapTicks('advance', i, 240) <= sched.STUCK_ADVANCE_MIN - 2);
    }
    // The thresholds are the rail's own: a team at work writes inside the
    // stuck rule's five idle minutes too.
    assert.match(AQ, /var IDLE_MIN = 5;/);
    assert.ok(sched.IDLE_WRITER_MIN <= 5);
    assert.equal(Number(IDLE_CONST[0].match(/\d+/)[0]), sched.IDLE_WRITER_MIN);
});

test('back-dating moves every recent event of the team, and only backwards', () => {
    const now = T0;
    const rows = [
        { id: 'a', eventType: 'location_visit', timestamp: new Date(now - 1 * MIN).toISOString() },
        { id: 'b', eventType: 'location_visit', timestamp: new Date(now - 30 * MIN).toISOString() },
        { id: 'c', eventType: 'hotspot_tap', timestamp: new Date(now - 2 * MIN).toISOString() },
        { id: 'd', eventType: 'cases_info_sharing', timestamp: new Date(now - 1 * MIN).toISOString() },
        { id: 'e', eventType: 'location_duration', timestamp: new Date(now).toISOString() },
    ];
    const out = Object.fromEntries(sched.backdateEvents(rows, now).map((r) => [r.id, r]));
    assert.deepEqual(Object.keys(out).sort(), ['a', 'c', 'd', 'e']);
    // A share is activity too (the stuck rule reads any).
    assert.equal(out.d.timestamp, new Date(now - 6 * MIN).toISOString());
    assert.equal(out.a.timestamp, new Date(now - 11 * MIN).toISOString());
    assert.equal(out.a.dataTimestamp, true, 'location_visit carries its time in data too');
    assert.equal(out.c.timestamp, new Date(now - 6 * MIN).toISOString());
    assert.equal(out.e.dataTimestamp, false);
    assert.deepEqual(sched.backdateEvents(rows, now, ['idle']), []);
    // Never before the session start: the rail ignores an older draft.
    assert.equal(sched.backdateDraft(now, now - 2 * MIN).updatedAt, now - 2 * MIN + 1000);
    assert.equal(sched.backdateDraft(now, now - 30 * MIN).updatedAt, now - 6 * MIN);
    // A session younger than the stall moves back to twelve minutes; an older one stays.
    assert.equal(sched.cueSessionStart(now, now - 1 * MIN), now - 12 * MIN);
    assert.equal(sched.cueSessionStart(now, now - 40 * MIN), null);
    // Nothing to back-date: one arrival and one tap are inserted, already old.
    assert.deepEqual(sched.missingCueEvents([], now), [
        { eventType: 'location_visit', atMs: now - 11 * MIN },
        { eventType: 'hotspot_tap', atMs: now - 6 * MIN },
    ]);
    assert.deepEqual(sched.missingCueEvents(rows, now), []);
    assert.deepEqual(sched.missingCueEvents([], now, ['idle']), []);
});
