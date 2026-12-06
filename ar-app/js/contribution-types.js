/**
 * The event types that count as A STUDENT TAKING A TURN.
 *
 * turn_balance is 1 − Gini over per-role contribution counts, and it is an
 * exported outcome variable. Three places computed it and all three kept
 * their own copy of the list:
 *
 *   analytics/la-module.js          calculateTurnBalance()
 *   analytics/research-analytics-export.js   the stations_export row
 *   js/leaderboard-system.js        the weekly standings
 *
 * They had already drifted. The first two counted six types, of which
 * `cases_turn_taking` and `collaborative_action` have NO caller anywhere in
 * the tree, and `writing_submission` / `writing_event` carry no `role` in
 * their payload — so of the six, only `cases_info_sharing` and
 * `decision_vote` could ever contribute. `cases_info_sharing` comes from the
 * share button, which exists only in the ASYMMETRIC briefing. The two arms
 * were therefore measured on different instruments.
 *
 * The turn stream that actually exists in BOTH arms is
 * `cases_collaborative_contribution`, emitted once per typing turn with a
 * role by collaboration-ui → cases-framework. leaderboard-system already
 * counted it and its comment said why ("so real sessions don't flatline at
 * 0"); the two research-facing aggregators never learned.
 *
 * Measured on the emulator: a student types three separate turns into the
 * team report, three cases_collaborative_contribution events are recorded
 * with their role — and calculateTurnBalance(0) returns 0.
 *
 * The zero-caller and role-less types are KEPT. They cost nothing (an event
 * with no role is not counted), and a producer that later starts stamping a
 * role should start counting without anyone having to remember contribution-types.js.
 * What must not happen again is three lists.
 */
(function () {
    'use strict';

    var TYPES = [
        // The live one. Both arms, once per typing turn, role-tagged.
        'cases_collaborative_contribution',
        // The share button. ASYMMETRIC only — that is a property of the
        // design, not of the TYPES list.
        'cases_info_sharing',
        // Voting on a decision point. Both arms, role-tagged.
        'decision_vote',
        // Currently role-less or unproduced; see the note above.
        'cases_turn_taking',
        'collaborative_action',
        'writing_submission',
        'writing_event'
    ];

    window.MARSVET_ContributionTypes = {
        /** @returns {string[]} a copy, so a caller cannot mutate the canon. */
        list: function () { return TYPES.slice(); },
        /** @returns {boolean} does the event type count as a turn? */
        has: function (eventType) { return TYPES.indexOf(eventType) !== -1; }
    };
})();
