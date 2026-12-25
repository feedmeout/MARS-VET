/**
 * MARS-VET team-size resolver — ONE source, TWO questions.
 * ---------------------------------------------------------------------------
 *
 * Four defects all came from "what is the team's size?", and one source
 * had to be decided before any of them could be fixed. The module is that
 * decision.
 *
 * THE DECISION IS NOT "ONE NUMBER". Chasing one number is what created the
 * cluster: the four fixes pull in opposite directions, and each is right
 * about its own consumer.
 *
 *   capacity()  what the team was DESIGNED as — the captain's declared
 *               `maxSize`. Stable for the whole study; does not flap as
 *               students join, leave, or miss a lesson.
 *
 *   present()   how many are ACTUALLY on the roster right now.
 *
 * THE RULE, and it is short enough to remember:
 *
 *     CAPACITY FOR SCORING.  PRESENCE FOR GATING.
 *
 * The role cards ask a third question, answered from the two by seats():
 * over how many places are the four roles shared?
 *
 * Scoring must use capacity, because an absent teammate has to count against
 * the team. A four-person team where one never spoke is not "perfectly
 * balanced", and re-normalising to whoever showed up would flatter exactly the
 * teams that collaborated least (the turn-balance fix makes the point in its own words,
 * and it was re-established across three files).
 *
 * Gating must use presence, because a gate that waits for a person who does
 * not exist is a deadlock, not a rule. Those are the failures behind:
 *
 *   -  maxSize 4 with 3 students → a Critic slot is offered, three students
 *        take Navigator/Narrator/Critic, and NOBODY holds Recorder. The
 *        recorder gate then blocks the team's submission for the whole week.
 *   -  discuss-hold sized from a stale roster lifts before the team has
 *        actually discussed.
 *   -  consensus computed against a device-local default of 3, so a
 *        four-person team "reaches consensus" on two votes.
 *
 * The fourth is the same rule read the other way: combined-role ANALYTICS is scoring,
 * so it takes capacity, not the live member count it was using.
 *
 * WHY A SEPARATE FILE. scene-viewer.html loads neither team-composition.js nor
 * role-rotation.js, which is why the decision system grew its own roster
 * reader and the scene viewer parses `marsvet-team` inline. Both pages can
 * load team-size.js, so the answer stops depending on which page is asking.
 *
 * The underlying source is unchanged: `localStorage['marsvet-team']`, written
 * by the student shell and readable same-origin from the scene viewer. The
 * module adds no new storage — only one place that reads it.
 */
(function (global) {
    'use strict';

    var STORAGE_KEY = 'marsvet-team';
    var FULL_TEAM = 4;
    var MIN_TEAM = 2;

    function blob() {
        try {
            var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return (parsed && typeof parsed === 'object') ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    function clamp(n) {
        var v = parseInt(n, 10);
        if (!isFinite(v)) return null;
        if (v < MIN_TEAM || v > FULL_TEAM) return null;
        return v;
    }

    /**
     * What the team was designed as. Falls back to a FULL team, deliberately:
     * scoring an unknown team as smaller would flatter it, and "we could not
     * read the roster" must never become a better grade.
     *
     * TeamManager is consulted first where it exists (index.html) because it
     * holds the live team record; the stored blob is the same value mirrored
     * for pages that do not load it.
     *
     * THE BLOB KEY IS `teamMaxSize`. The blob read was `clamp(b.maxSize)`, a key
     * app.js saveTeamData() — the only writer of `marsvet-team` in the app —
     * has never written. So the fallback never once fired, and every page
     * without TeamManager silently scored every team as a full four.
     *
     * That is not hypothetical. The module was added to student-progress.html
     * specifically because "_giniTurnBalance pads the turn counts out to
     * TeamSize.capacity()" and a perfectly even three-person team was being
     * scored against a fourth seat nobody held. Loading the module could not
     * fix it while the module was reading the wrong key: measured on a real
     * three-seat team, index.html answered 3 and both scene-viewer.html and
     * student-progress.html answered 4. Turn balance is study data, and the
     * distortion ran one way — every team smaller than four looked less
     * balanced than it was. `maxSize` is still accepted so a caller passing a
     * team-shaped record keeps working.
     *
     * @param {string} [teamId]
     * @returns {number} 2..4
     */
    function capacity(teamId) {
        try {
            var TM = global.TeamManager;
            var id = teamId || (blob() || {}).teamId;
            if (TM && typeof TM.getTeamById === 'function' && id) {
                var t = TM.getTeamById(id);
                var fromTM = t && clamp(t.maxSize);
                if (fromTM) return fromTM;
            }
        } catch (e) { /* fall through to the stored blob */ }
        var b = blob();
        var stored = b && (clamp(b.teamMaxSize) || clamp(b.maxSize));
        if (stored) return stored;
        return FULL_TEAM;
    }

    /**
     * How many are on the roster right now, or null when it cannot be read.
     *
     * NULL RATHER THAN A GUESS. Every caller of present() is a gate, and a gate
     * given a wrong number either deadlocks the team or releases early. A
     * caller that cannot get a real answer should fall back to capacity and
     * say so, not act on a default — which is precisely what the old consensus code did with its
     * device-local `teamSize = 3`.
     *
     * @param {Array} [liveMembers] an in-memory roster the caller already
     *   holds; preferred over storage when non-empty.
     * @returns {number|null}
     */
    function present(liveMembers) {
        if (Array.isArray(liveMembers) && liveMembers.length > 0) {
            return Math.min(liveMembers.length, FULL_TEAM);
        }
        var b = blob();
        var members = b && b.teamMembers;
        if (Array.isArray(members) && members.length > 0) {
            return Math.min(members.length, FULL_TEAM);
        }
        return null;
    }

    /**
     * How many students the TEACHER has assigned to the team — the roster of
     * emails on the team record. Null when unknowable.
     *
     * Presence by JOINED members alone deadlocked the role picker for exactly
     * the students it exists to serve. A 4-seat team where two students had
     * already claimed roles sized teammate #3's picker at 2; in the 2-person
     * pairing those two claims cover all four seats, so every option rendered
     * "taken by a teammate" — the 3rd and 4th students could never join, and
     * nothing would ever change that (they are not counted until they join,
     * and they cannot join until they are counted). A student the teacher has
     * placed on the roster is real presence before their first role claim:
     * the gate must count them.
     *
     * TeamManager first, then the stored mirror — the same two-tier lookup
     * capacity() has always used, and for the same reason. Only index.html
     * loads TeamManager, so on the SCENE VIEWER assigned() returned null and
     * forGating() fell back to present(). Measured on a real four-seat team
     * with a full roster and one member joined so far: index.html answered 4,
     * the scene viewer answered 1, and the decision system took the 1 — so the
     * discuss hold and the consensus majority ran as if the student were
     * alone. The blob carries teamRosterSize for exactly that page.
     *
     * @param {string} [teamId]
     * @returns {number|null}
     */
    function assigned(teamId) {
        try {
            var TM = global.TeamManager;
            var id = teamId || (blob() || {}).teamId;
            if (TM && typeof TM.getTeamById === 'function' && id) {
                var t = TM.getTeamById(id);
                if (t && Array.isArray(t.roster) && t.roster.length > 0) {
                    return Math.min(t.roster.length, FULL_TEAM);
                }
                if (t && t.teamRosterSize > 0) return Math.min(t.teamRosterSize, FULL_TEAM);
            }
        } catch (e) { /* fall through to the stored mirror */ }
        var b = blob();
        var stored = b && parseInt(b.teamRosterSize, 10);
        // No lower clamp, matching the live path above: a one-student roster
        // must not be inflated into a gate that waits for someone who is not
        // on it.
        if (isFinite(stored) && stored > 0) return Math.min(stored, FULL_TEAM);
        return null;
    }

    /**
     * Presence when it is knowable, capacity otherwise. The shape almost every
     * gate wants: never null, never a bare default.
     *
     * Presence is the LARGER of who has joined and who the teacher assigned:
     * joined-only recreated the lockout above, assigned-only would shrink the
     * gate when a student joins by code on top of a rostered team.
     *
     * ONE, not two, is the floor. present() and assigned() both refuse a lower
     * clamp on purpose — a one-student team must not become a gate waiting for
     * someone who is not on it — so a lone student reads 1 here and every gate
     * sized from forGating() reads 1 with them. That is right for gating and
     * wrong for measurement, so anything that SCORES from the gating number
     * carries its own floor; see the consensus quorum in decision-system.js.
     * The docstring said 2..4, which is how the assumption got made twice.
     *
     * @param {Array} [liveMembers]
     * @param {string} [teamId]
     * @returns {number} 1..4
     */
    function forGating(liveMembers, teamId) {
        var p = present(liveMembers);
        var a = assigned(teamId);
        if (p === null && a === null) return capacity(teamId);
        if (p === null) return a;
        if (a === null) return p;
        return Math.max(p, a);
    }

    /**
     * How many places the four roles are shared over: the size that the role
     * cards, the clues and the shares follow.
     *
     * The declared size, unless the teacher's list is shorter. A team formed
     * as four that has lost a student for good is a team of three: its role
     * list offers three places, the Navigator's together with the Narrator's,
     * and the role history credits both. The cards counted the declared four,
     * so the student got the Navigator's card alone and nobody on the team
     * could reach the Narrator's.
     *
     * A student on the list who is away still holds a place, so an absent
     * teammate's piece is never handed over. And the declared size stands
     * where the roles were given out in the bigger team: the Navigator and the
     * Narrator on two students, or a Critic in a team that has come down to
     * two (the pair would open the team's report for the Critic too).
     *
     * @param {string} [teamId]
     * @param {Object} [claims] role -> student id, from the week's record.
     *   index.html has it and stores the answer with the team (teamSeats) for
     *   the pages that do not: without claims the stored answer is given.
     * @returns {number} 2..4
     */
    function seats(teamId, claims) {
        var declared = capacity(teamId);
        if (!claims) {
            var b = blob() || {};
            var stored = (!teamId || b.teamId === teamId) ? clamp(b.teamSeats) : null;
            return stored ? Math.min(stored, declared) : declared;
        }
        if (assigned(teamId) === null) return declared;
        var size = forGating(null, teamId);
        if (size < MIN_TEAM || size >= declared) return declared;
        var fromBiggerTeam = (claims.navigator && claims.narrator) || (size === 2 && claims.critic);
        return fromBiggerTeam ? declared : size;
    }

    /**
     * Does the team give the Critic a seat of its own?
     *
     * app.js asked `_getTeamSize() === 3`, which is wrong twice over:
     * it read CAPACITY (so a 3-student team declared as 4 was offered a Critic,
     * and the Recorder went unclaimed), and the exact `=== 3` left a 2-person
     * team being offered a Critic as well.
     *
     * Mirrors TeamComposition.seatsFor: four roles operate in every team. A
     * team of four or three seats the Critic on its own (a team of three
     * pairs Navigator+Narrator instead); a team of two pairs Recorder+Critic,
     * so a 2-person team does hold the critic role — through the pairing,
     * not as its own seat. Role-slot questions therefore go through
     * RoleRotation.cycleGroups, and the helper answers only "should the
     * picker offer a standalone Critic option".
     *
     * @param {Array} [liveMembers]
     * @param {string} [teamId]
     * @returns {boolean}
     */
    function usesStandaloneCritic(liveMembers, teamId) {
        return forGating(liveMembers, teamId) >= 3;
    }

    var TeamSize = {
        STORAGE_KEY: STORAGE_KEY,
        FULL_TEAM: FULL_TEAM,
        MIN_TEAM: MIN_TEAM,
        capacity: capacity,
        present: present,
        assigned: assigned,
        forGating: forGating,
        seats: seats,
        usesStandaloneCritic: usesStandaloneCritic
    };

    global.TeamSize = TeamSize;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = TeamSize;
    }
})(typeof window !== 'undefined' ? window : globalThis);
