/**
 * MARS-VET Role Rotation helpers
 * ------------------------------
 * Pure, unit-testable logic behind the weekly role rotation:
 *
 *   - Teams are FIXED for the 6-week study, but the four roles (Navigator,
 *     Narrator, Recorder, Critic) rotate weekly. Across the cycle every
 *     student must visit every role slot at least once before repeating one,
 *     so the picker "marks out" roles the student already played.
 *   - Four roles operate in every team of two, three or four. A 3-member
 *     team seats one student on Navigator+Narrator; a 2-member team pairs
 *     Navigator+Narrator and Recorder+Critic. A paired slot is one slot, and
 *     holding it holds both roles: it counts as visited for both. Claims
 *     record the team size they were made in (`teamSize` on the claims doc),
 *     so buildRoleHistory credits both roles of a pair even if the team's
 *     size changes later.
 *   - Once every slot has been visited the cycle resets and all roles open
 *     up again. A safety valve guarantees rotation marks can never leave a
 *     student with zero pickable roles.
 *   - Balance by construction (checkClaim): a claim is refused when it would
 *     leave a rostered, still-unclaimed teammate without a slot they have not
 *     visited, so first-come-first-served picking cannot force a repeat that
 *     another pick would have avoided. A repeat that still happens (a missed
 *     week) is the safety valve firing, and app.js logs it as
 *     `role_repeat_forced`.
 *
 * Claim storage (written by app.js): one Firestore doc per team+week in
 * `roleRotationHistory`, id `{teamId}_w{week}`, holding a `roles` map of
 * role → studentId. The module never touches Firestore — app.js feeds it
 * plain doc data.
 */
(function (global) {
    'use strict';

    const ALL_ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

    /**
     * Effective role SLOTS (seats) for a team size, as groups of roles one
     * student holds together. Mirrors TeamComposition.seatsFor — four roles
     * operate in every team:
     *   4+ (or unknown) → four singleton slots
     *   3              → [navigator, narrator], [recorder], [critic]
     *   2              → [navigator, narrator] and [recorder, critic]
     * A slot of two roles counts as ONE slot, and holding it is holding both
     * roles: visiting it covers both for the cycle.
     *
     * @param {number} teamSize
     * @param {string[]} [allRoles] - selectable roles (defaults to ALL_ROLES)
     * @returns {string[][]} groups of roles; every returned role ∈ allRoles
     */
    function cycleGroups(teamSize, allRoles) {
        const roles = (Array.isArray(allRoles) && allRoles.length) ? allRoles : ALL_ROLES;
        const size = parseInt(teamSize, 10);
        const pick = (candidates) => candidates.filter((r) => roles.indexOf(r) !== -1);

        if (size === 3) {
            // One student holds the Navigator+Narrator pair (the same pair a
            // team of two uses); the Recorder and the Critic keep a seat each.
            return [pick(['navigator', 'narrator']), pick(['recorder']), pick(['critic'])]
                .filter((g) => g.length);
        }
        if (size === 2) {
            const g1 = pick(['navigator', 'narrator']);
            const g2 = pick(['recorder', 'critic']);
            return [g1, g2].filter((g) => g.length);
        }
        // Full team (or size unknown): every role is its own slot.
        return roles.map((r) => [r]);
    }

    /**
     * Roles the student held in EARLIER weeks of the cycle. Only weeks
     * strictly before currentWeek count — the current week's claim is the
     * student's live pick, not history.
     *
     * A claim made on a paired seat holds both roles of the pair. The claims
     * doc records the role picked and, since teams of two and three seat a
     * pair, the `teamSize` the claim was made in; when it is there, the held
     * role is widened to its whole seat, so a student who held
     * Navigator+Narrator in a team of three is not sent back to the Narrator
     * if the team later grows to four. A doc with no `teamSize` (written
     * before the field) counts the picked role only, as it always did; the
     * cycle's own slot check still treats the pair as visited.
     *
     * @param {Array<{week:number, roles:Object, teamSize:number}>} docs - roleRotationHistory doc data
     * @param {string} studentId
     * @param {number} currentWeek
     * @returns {string[]} unique roles held before currentWeek
     */
    function buildRoleHistory(docs, studentId, currentWeek) {
        const held = [];
        if (!studentId) return held;
        const add = (role) => { if (held.indexOf(role) === -1) held.push(role); };
        (docs || []).forEach((d) => {
            if (!d || typeof d !== 'object') return;
            const week = parseInt(d.week, 10);
            // week < 1: Week 0 is the practice/onboarding session — roles
            // picked there are a free trial and never consume a slot of the
            // 6-week rotation cycle.
            if (!Number.isFinite(week) || week < 1 || week >= currentWeek) return;
            const roles = (d.roles && typeof d.roles === 'object') ? d.roles : {};
            const size = parseInt(d.teamSize, 10);
            const seats = (size === 2 || size === 3) ? cycleGroups(size) : null;
            Object.keys(roles).forEach((role) => {
                if (roles[role] !== studentId) return;
                const seat = seats && seats.find((g) => g.indexOf(role) !== -1);
                (seat || [role]).forEach(add);
            });
        });
        return held;
    }

    /**
     * Has the student visited every role slot at least once?
     *
     * @param {string[]} history - roles held so far (buildRoleHistory output)
     * @param {string[][]} groups - cycleGroups output
     * @returns {boolean}
     */
    function cycleComplete(history, groups) {
        if (!groups || !groups.length) return true;
        const held = history || [];
        return groups.every((g) => g.some((r) => held.indexOf(r) !== -1));
    }

    /**
     * Roles to grey out ("already played") in the picker for the current week.
     * A covered slot marks out ALL of its (merged) roles, steering the
     * student toward slots not yet visited. Returns [] once the cycle is
     * complete — the rotation then restarts with every role open — and
     * never marks out every selectable role (safety valve).
     *
     * @param {string[]} history - roles held in earlier weeks
     * @param {number} teamSize
     * @param {string[]} [allRoles] - selectable roles (defaults to ALL_ROLES)
     * @returns {string[]}
     */
    function rolesToMarkOut(history, teamSize, allRoles) {
        const roles = (Array.isArray(allRoles) && allRoles.length) ? allRoles : ALL_ROLES;
        const held = (history || []).filter((r) => roles.indexOf(r) !== -1);
        if (!held.length) return [];
        const groups = cycleGroups(teamSize, roles);
        if (cycleComplete(held, groups)) return [];               // full cycle → reset
        const marked = [];
        groups.forEach((g) => {
            if (!g.some((r) => held.indexOf(r) !== -1)) return;   // slot not visited yet
            g.forEach((r) => { if (marked.indexOf(r) === -1) marked.push(r); });
        });
        // Safety valve: rotation marks alone must never disable everything
        // (better a repeated role than a student who cannot start).
        if (marked.length >= roles.length) return [];
        return marked;
    }

    /**
     * Combined picker state for one role option.
     *
     * @param {string} role
     * @param {Object} opts - { claims: {role → studentId}, myId, markedOut: string[] }
     * @returns {'taken'|'played'|'free'} taken = a teammate holds it in the
     *   current week; played = the student held it earlier in the cycle
     */
    function roleState(role, opts) {
        const claims = (opts && opts.claims) || {};
        const myId = opts && opts.myId;
        const markedOut = (opts && opts.markedOut) || [];
        if (claims[role] && claims[role] !== myId) return 'taken';
        if (markedOut.indexOf(role) !== -1) return 'played';
        return 'free';
    }

    // ── The constrained picker: a claim may not strand a teammate ──────────
    //
    // rolesToMarkOut only looks at ONE student's history. First-come-first-
    // served picking could still take the last role a teammate had not played,
    // and the picker's safety valve then let that teammate repeat a role with
    // nothing logged. The helpers below look at the whole team: a claim is
    // refused when it lowers the number of still-unseated teammates who can
    // each be given a slot they have not visited yet. The check is a small
    // bipartite matching (at most four students against at most four slots).

    /**
     * Index of the slot (cycleGroups entry) a role belongs to, or -1.
     *
     * @param {string} role
     * @param {string[][]} groups - cycleGroups output
     * @returns {number}
     */
    function slotOf(role, groups) {
        for (let i = 0; i < (groups || []).length; i++) {
            if (groups[i].indexOf(role) !== -1) return i;
        }
        return -1;
    }

    /**
     * Claims widened to whole slots. In a team of two or three the Navigator
     * holds the Navigator+Narrator pair, so the Narrator option is held by
     * the same teammate; a second student on the other half of a pair would
     * leave another seat empty. A team of four uses singleton slots, so the
     * map comes back with the same entries.
     *
     * @param {Object} claims - role → studentId for the current week
     * @param {number} teamSize
     * @param {string[]} [allRoles]
     * @returns {Object} role → studentId, every role of an occupied slot filled
     */
    function slotClaims(claims, teamSize, allRoles) {
        const out = Object.assign({}, claims || {});
        cycleGroups(teamSize, allRoles).forEach((g) => {
            const holder = g.map((r) => out[r]).filter(Boolean)[0];
            if (!holder) return;
            g.forEach((r) => { if (!out[r]) out[r] = holder; });
        });
        return out;
    }

    /**
     * Largest number of the given students who can each take a DIFFERENT
     * open slot they have not visited in the current cycle (augmenting-path
     * matching, so the order of `people` does not change the answer).
     *
     * @param {string[]} people - student ids
     * @param {number[]} openSlots - slot indexes nobody holds in the current week
     * @param {function(string, number): boolean} isFresh - true when the
     *   student has not visited the slot in the current cycle
     * @returns {number}
     */
    function freshSeatCount(people, openSlots, isFresh) {
        const holderOf = {};
        function seat(person, seen) {
            for (let i = 0; i < openSlots.length; i++) {
                const s = openSlots[i];
                if (seen[s] || !isFresh(person, s)) continue;
                seen[s] = true;
                if (holderOf[s] === undefined || seat(holderOf[s], seen)) {
                    holderOf[s] = person;
                    return true;
                }
            }
            return false;
        }
        let n = 0;
        (people || []).forEach((p) => { if (seat(p, {})) n++; });
        return n;
    }

    /**
     * Each student's marked-out roles (rolesToMarkOut, BEFORE the picker's
     * own safety valve) from the team's history docs.
     *
     * @param {Array<{week:number, roles:Object}>} docs - roleRotationHistory doc data
     * @param {string[]} ids - student ids
     * @param {number} currentWeek
     * @param {number} teamSize
     * @param {string[]} [allRoles]
     * @returns {Object} studentId → roles
     */
    function markedOutByStudent(docs, ids, currentWeek, teamSize, allRoles) {
        const out = {};
        (ids || []).forEach((id) => {
            if (!id) return;
            out[id] = rolesToMarkOut(buildRoleHistory(docs, id, currentWeek), teamSize, allRoles);
        });
        return out;
    }

    /**
     * Would claiming `role` keep the rotation balanced for the whole team?
     *
     * - 'slot-taken': a teammate already holds a role of the same slot (the
     *   other half of a 2-member pair; for teams of 3 and 4 the claims
     *   transaction's own taken check says the same thing first).
     * - 'strands-teammate': the claim lowers the number of rostered,
     *   still-unclaimed teammates (with the claimer) who can each get a slot
     *   they have not visited. The claimer always has an option that keeps
     *   the number (see the unit tests), so the refusal never locks anyone out.
     * - `repeat` is true when the claimer revisits a slot of the current
     *   cycle, a claim the picker only offers when its safety valve let
     *   it through: no unvisited slot was open to them.
     *
     * @param {Object} opts
     * @param {string} opts.role
     * @param {string} opts.myId
     * @param {Object} opts.claims - role → studentId for the current week
     * @param {string[]} opts.roster - the team's student ids
     * @param {Object} opts.markedOut - studentId → rolesToMarkOut output
     * @param {number} opts.teamSize
     * @param {string[]} [opts.roles] - selectable roles (defaults to ALL_ROLES)
     * @returns {{ok:boolean, reason:(string|null), repeat:boolean, before:number, after:number}}
     */
    function checkClaim(opts) {
        const o = opts || {};
        const roles = (Array.isArray(o.roles) && o.roles.length) ? o.roles : ALL_ROLES;
        const groups = cycleGroups(o.teamSize, roles);
        const g = slotOf(o.role, groups);
        const res = { ok: true, reason: null, repeat: false, before: 0, after: 0 };
        // Not a slot role (the Critic of a team below four): the other
        // guards in the picker decide.
        if (g === -1) return res;
        const myId = o.myId;
        const claims = o.claims || {};
        const marked = o.markedOut || {};
        const isFresh = (id, s) => !groups[s].some((r) => (marked[id] || []).indexOf(r) !== -1);
        res.repeat = !isFresh(myId, g);
        const occupied = groups.map((grp) => grp.some((r) => claims[r] && claims[r] !== myId));
        if (occupied[g]) {
            res.ok = false;
            res.reason = 'slot-taken';
            return res;
        }
        const seated = {};
        Object.keys(claims).forEach((r) => { if (claims[r] && claims[r] !== myId) seated[claims[r]] = true; });
        const waiting = [];
        (o.roster || []).forEach((id) => {
            if (id && id !== myId && !seated[id] && waiting.indexOf(id) === -1) waiting.push(id);
        });
        const open = groups.map((_, i) => i).filter((i) => !occupied[i]);
        res.before = freshSeatCount([myId].concat(waiting), open, isFresh);
        res.after = (res.repeat ? 0 : 1)
            + freshSeatCount(waiting, open.filter((i) => i !== g), isFresh);
        if (res.after < res.before) {
            res.ok = false;
            res.reason = 'strands-teammate';
        }
        return res;
    }

    const RoleRotation = {
        ALL_ROLES,
        cycleGroups,
        buildRoleHistory,
        cycleComplete,
        rolesToMarkOut,
        roleState,
        slotOf,
        slotClaims,
        freshSeatCount,
        markedOutByStudent,
        checkClaim
    };

    global.RoleRotation = RoleRotation;

    // Export for module usage (unit tests)
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = RoleRotation;
    }
})(typeof window !== 'undefined' ? window : globalThis);
