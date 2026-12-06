/**
 * collab-trend.js — when a team's collaboration is DROPPING, defined once.
 *
 * Paper 3 (Capacity building): the live-monitoring dashboard "raises alerts
 * when a team stalls or its collaboration deteriorates". The dashboard's old
 * collaboration alert could not do that: it compared the team's collaboration
 * score with a threshold, and the score is a running MAXIMUM over the
 * members' devices (teacher-dashboard/dashboard.js updateGroup), so it can
 * only rise — a team whose collaboration fell never crossed the line again.
 *
 * The signal here is computed from RECENT ACTIVITY instead, and two surfaces
 * read it: the dashboard's per-team alert (checkGroupAlerts) and the
 * attention rail's `collab-dropping` card (attention-queue.js, on the hub and
 * the dashboard). One definition, so the two can never disagree about the
 * same team.
 *
 * THE RULE. Over the last WINDOW_MIN minutes, a role that took part earlier
 * in the session — a logged contribution (the canonical turn set in
 * contribution-types.js: a typing turn, a vote, a share) or an action in the
 * scene (a hotspot tap or observation) — has logged NOTHING, while its
 * teammates logged at least MIN_TEAMMATE_TURNS contributions. A member who
 * was in the joint work and has dropped out of it while the rest carry on:
 * a decline, not a level, so a role the session never heard from is not
 * reported here (the not-joined and team-stuck signals own a team that never
 * started). No reading at all until the session has run a full window.
 *
 * WHAT IT CANNOT SEE. The telemetry logs taps and text, not talk: a member
 * who is talking but not tapping looks quiet. The Recorder alone types the
 * team's text, and the share button exists only in the asymmetric briefing,
 * so the other roles log fewer actions than the Recorder by design — which is
 * why the rule asks for a role to fall silent after taking part rather than
 * for a skewed share. The thresholds are the two constants below.
 *
 * Plain script, no dependencies; reads window.MARSVET_ContributionTypes when
 * loaded and a copy of its list otherwise.
 */
(function (root) {
    'use strict';

    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var WINDOW_MIN = 10;
    var MIN_TEAMMATE_TURNS = 3;
    // A role's own actions in the scene, beside its contributions.
    var SCENE_ACTIONS = ['hotspot_tap', 'hotspot_observation_set'];
    // contribution-types.js, for a page that did not load it.
    var FALLBACK_TURNS = ['cases_collaborative_contribution', 'cases_info_sharing',
        'decision_vote', 'cases_turn_taking', 'collaborative_action',
        'writing_submission', 'writing_event'];

    function isTurn(type) {
        var CT = root.MARSVET_ContributionTypes;
        if (CT && typeof CT.has === 'function') return CT.has(type);
        return FALLBACK_TURNS.indexOf(type) !== -1;
    }

    function isAction(type) {
        return isTurn(type) || SCENE_ACTIONS.indexOf(type) !== -1;
    }

    /**
     * Assess one team.
     *
     * @param {Array<{role: string, eventType: string, tsMs: number}>} events
     *        the team's logged events (any order; events without one of the
     *        four roles or a time are ignored)
     * @param {object} opts
     * @param {number} opts.sinceMs  when the class session started
     * @param {number} [opts.now]    defaults to Date.now()
     * @returns {{reading: boolean, dropping: boolean, quietRoles: string[],
     *            quietMin: number|null, teammateTurns: number, windowMin: number}}
     *   `reading` false means "not measurable yet" (the session has not run a
     *   full window, or the team has fewer than two roles taking part).
     *   `quietMin` is the shortest silence among the quiet roles, so "quiet for
     *   at least quietMin minutes" holds for each of them.
     */
    function assess(events, opts) {
        opts = opts || {};
        var now = Number.isFinite(opts.now) ? opts.now : Date.now();
        var since = Number(opts.sinceMs);
        var windowMs = WINDOW_MIN * 60 * 1000;
        var out = { reading: false, dropping: false, quietRoles: [], quietMin: null,
            teammateTurns: 0, windowMin: WINDOW_MIN };
        if (!Number.isFinite(since) || (now - since) < windowMs) return out;
        var from = now - windowMs;

        // Per role: the last action, and the turns inside the window.
        var last = {};
        var turnsInWindow = {};
        (events || []).forEach(function (e) {
            if (!e || ROLES.indexOf(e.role) === -1) return;
            var t = Number(e.tsMs);
            if (!Number.isFinite(t) || t < since || t > now) return;
            if (!isAction(e.eventType)) return;
            if (!(e.role in last) || t > last[e.role]) last[e.role] = t;
            if (t >= from && isTurn(e.eventType)) {
                turnsInWindow[e.role] = (turnsInWindow[e.role] || 0) + 1;
            }
        });
        var taking = Object.keys(last);
        if (taking.length < 2) return out;
        out.reading = true;

        var quiet = taking.filter(function (r) { return last[r] < from; })
            .sort(function (a, b) { return ROLES.indexOf(a) - ROLES.indexOf(b); });
        var turns = 0;
        taking.forEach(function (r) {
            if (quiet.indexOf(r) === -1) turns += (turnsInWindow[r] || 0);
        });
        out.teammateTurns = turns;
        if (!quiet.length || turns < MIN_TEAMMATE_TURNS) return out;

        var latestQuiet = Math.max.apply(null, quiet.map(function (r) { return last[r]; }));
        out.dropping = true;
        out.quietRoles = quiet;
        out.quietMin = Math.floor((now - latestQuiet) / 60000);
        return out;
    }

    root.MARSVET_CollabTrend = {
        ROLES: ROLES.slice(),
        WINDOW_MIN: WINDOW_MIN,
        MIN_TEAMMATE_TURNS: MIN_TEAMMATE_TURNS,
        isAction: isAction,
        assess: assess
    };
})(typeof window !== 'undefined' ? window : globalThis);
