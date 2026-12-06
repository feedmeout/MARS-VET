/**
 * The PX simulator's timing, as pure functions: what each simulated team does
 * on each tick, and how a cue back-dates Team C so the hub's attention rail
 * raises its cards.
 *
 * The thresholds mirror ar-app/teacher-dashboard/attention-queue.js:
 *   evalTeamStuck   fires when the newest location_visit/location_duration is
 *                   >= 10 min old AND no hotspot_* event is < 5 min old;
 *   evalIdleWriter  fires when an unsubmitted draft's updatedAt is >= 5 min
 *                   old (and not older than the session start).
 * A healthy team therefore taps a hotspot at least every 3 min, updates its
 * draft at least every 2 min and moves station at least every 8 min, so every
 * margin is two minutes or more. tests/unit/px-sim-backdate-trips-stuck.test.mjs
 * runs the real evaluators against both states.
 */

export const TICK_MS = 60 * 1000;
export const STUCK_ADVANCE_MIN = 10;
export const HOTSPOT_QUIET_MIN = 5;
export const IDLE_WRITER_MIN = 5;

// Where a cue puts Team C: one minute past each threshold, so the card is
// raised on the rail's next evaluation rather than a minute later.
export const CUE_ADVANCE_AGO_MIN = STUCK_ADVANCE_MIN + 1;
export const CUE_HOTSPOT_AGO_MIN = HOTSPOT_QUIET_MIN + 1;
export const CUE_DRAFT_AGO_MIN = IDLE_WRITER_MIN + 1;

export const HOTSPOT_EVERY = 3;
export const DRAFT_EVERY = 2;
export const MOVE_EVERY = 8;
export const SHARE_EVERY = 6;

export const LOCATION_EVENTS = ['location_visit', 'location_duration'];
export const HOTSPOT_EVENTS = ['hotspot_tap', 'hotspot_observation_set', 'hotspot_submission_snapshot'];
export const SIGNALS = ['stuck', 'idle'];

/**
 * What one team does on one tick. Tick 0 (and the first tick after a pause)
 * is a warm start: every signal is refreshed at once, so a session seeded or
 * paused long ago never shows a stale team. Teams are offset by their index so
 * the class does not move in lockstep.
 */
export function planTick(tick, teamIndex, { warm = false } = {}) {
    const t = tick + teamIndex;
    const fresh = warm || tick === 0;
    return {
        arrive: fresh,
        hotspot: fresh || t % HOTSPOT_EVERY === 0,
        draft: fresh || t % DRAFT_EVERY === 0,
        move: !fresh && t % MOVE_EVERY === 0,
        share: fresh || t % SHARE_EVERY === 0,
        heartbeat: true,
    };
}

/**
 * The largest gap, in ticks, between two consecutive occurrences of `key`
 * over `ticks` ticks (a move or an arrival both count as an advance).
 */
export function maxGapTicks(key, teamIndex, ticks) {
    let last = null;
    let worst = 0;
    for (let tick = 0; tick < ticks; tick++) {
        const p = planTick(tick, teamIndex);
        const hit = key === 'advance' ? (p.move || p.arrive) : p[key];
        if (hit) {
            if (last !== null) worst = Math.max(worst, tick - last);
            last = tick;
        }
    }
    return worst;
}

export function parseSignals(value) {
    const list = String(value || SIGNALS.join(',')).split(',').map((x) => x.trim()).filter(Boolean);
    for (const s of list) if (!SIGNALS.includes(s)) throw new RangeError(`unknown signal: ${s}`);
    return [...new Set(list)];
}

/**
 * The timestamp rewrites a cue applies to one team's events. Location events
 * newer than (now - 11 min) move to that instant and every other event newer
 * than (now - 6 min) moves to that one (the rail's stuck rule reads any
 * activity since 3 Dec 2026, a share as much as a hotspot tap); older events
 * keep their time, so the history stays in order. A location_visit's data
 * copy of its timestamp moves with it.
 *
 * @param {Array<{id: string, eventType: string, timestamp: string}>} events
 * @returns {Array<{id: string, timestamp: string, dataTimestamp: boolean}>}
 */
export function backdateEvents(events, nowMs, signals = SIGNALS) {
    if (!signals.includes('stuck')) return [];
    const advanceCut = nowMs - CUE_ADVANCE_AGO_MIN * 60000;
    const hotspotCut = nowMs - CUE_HOTSPOT_AGO_MIN * 60000;
    const out = [];
    for (const e of events) {
        const ts = new Date(e.timestamp).getTime();
        if (!Number.isFinite(ts)) continue;
        let cut = null;
        if (LOCATION_EVENTS.includes(e.eventType)) cut = advanceCut;
        else cut = hotspotCut;
        if (ts <= cut) continue;
        out.push({
            id: e.id,
            timestamp: new Date(cut).toISOString(),
            dataTimestamp: e.eventType === 'location_visit',
        });
    }
    return out;
}

/**
 * The updatedAt a cue gives the team's open draft: six minutes ago, but never
 * before the session start, because the rail ignores a draft older than its
 * session. `raisesAtMs` is when the idle-writer card can first appear.
 */
export function backdateDraft(nowMs, sessionStartMs) {
    const wanted = nowMs - CUE_DRAFT_AGO_MIN * 60000;
    const updatedAt = Number.isFinite(sessionStartMs) ? Math.max(wanted, sessionStartMs + 1000) : wanted;
    return { updatedAt, raisesAtMs: updatedAt + IDLE_WRITER_MIN * 60000 };
}

/**
 * The session start a cue needs. A session younger than the stall (twelve
 * minutes) is moved back to that age, so Team C's back-dated arrival falls
 * inside it and its draft can be idle for six minutes since the start; an
 * older session keeps its start. Returns null when nothing has to move.
 */
export function cueSessionStart(nowMs, sessionStartMs) {
    const needed = nowMs - (CUE_ADVANCE_AGO_MIN + 1) * 60000;
    return Number.isFinite(sessionStartMs) && sessionStartMs > needed ? needed : null;
}

/**
 * The events a cue inserts when the team has none of a kind to back-date
 * (a session the simulator has not run in yet): one arrival at the stall's
 * age and one hotspot tap at the quiet window's.
 */
export function missingCueEvents(events, nowMs, signals = SIGNALS) {
    if (!signals.includes('stuck')) return [];
    const has = (types) => events.some((e) => types.includes(e.eventType));
    const out = [];
    if (!has(LOCATION_EVENTS)) out.push({ eventType: 'location_visit', atMs: nowMs - CUE_ADVANCE_AGO_MIN * 60000 });
    if (!has(HOTSPOT_EVENTS)) out.push({ eventType: 'hotspot_tap', atMs: nowMs - CUE_HOTSPOT_AGO_MIN * 60000 });
    return out;
}

/** Next station, wrapping, as a team that finished the last one revisits. */
export function nextLocation(current, count) {
    return count > 0 ? (current + 1) % count : 0;
}
