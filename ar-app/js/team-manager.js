/**
 * MARS-VET Team Management System
 * Handles team creation, joining, and size management
 *
 * Flow:
 * 1. Teacher creates teams (auto-generated neutral names + codes)
 * 2. Teacher gives codes to student groups
 * 3. First student (captain) enters code, selects team size
 * 4. Other students enter code to join
 * 5. System marks team as full when capacity reached
 *
 * Size constraints (from the study design): teams of 2, 3 or 4 students in
 * every condition. Four roles operate in every team; a smaller team holds
 * roles in pairs (TeamComposition.seatsFor).
 *
 * Storage: localStorage (local cache) + Firebase Firestore (shared state)
 * When Firebase is available, teams are synced so students on different
 * devices can look up team codes created by the teacher.
 */

// Join/result messages render verbatim in the STUDENT app (showTeamError),
// so they must come out localized — i18nT when a table is loaded, the
// English literal otherwise (hub, tests).
function TM_T(key, fallback) {
    return (typeof window !== 'undefined' && typeof window.i18nT === 'function')
        ? window.i18nT(key, fallback) : fallback;
}

const TeamManager = {
    STORAGE_KEY: 'marsvet_teams',

    // ------------------------------------------------------------
    // VERIFICATION / TEST TEAM (sandbox seed)
    // ------------------------------------------------------------
    // The Default Class testing sandbox is seeded with one recognisable
    // team carrying TEST_TEAM_CODE (see ensureSandboxTeam) so the project owner
    // can smoke-test the full student flow without creating teams first.
    // The seed condition is the class pin when one is set, else
    // TEST_TEAM_CONDITION. (getTeamByCode has no student-side MARS-1234
    // bootstrap: students are roster-placed and an unknown code is a genuine
    // not-found.)
    TEST_TEAM_CODE: 'MARS-1234',
    TEST_TEAM_CONDITION: 'AR_ASYMMETRIC', // seed fallback when the class has no pinned condition
    TEST_TEAM_CLASS_ID: 'verification',

    // The assignable research conditions (ResearchConfig.CLASS_CONDITIONS):
    // the 2×2 of "AR vs paper" (medium × symmetry), then the two of "Same tool".
    // Used to validate a class pin before it overrides a team's condition.
    CLASS_CONDITIONS: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC',
        'AR_ASYMMETRIC_SCAFFOLDED', 'AR_ASYMMETRIC_UNSCAFFOLDED'],

    // The captain slot of a team the TEACHER formed at a known size (the
    // hub's "Form teams", createTeam's `size` option). Its first student is
    // not asked for a team size (in every class):
    // the student app offers the size question only to the first member of a
    // team with no captain (app.js, `!team.captainId`), and so does the join
    // transaction below, so a team carrying this mark takes the plain member
    // path with the teacher's size. No student is its captain.
    FORMED_BY_TEACHER: 'teacher',

    // Neutral team names (not subject-specific)
    TEAM_NAMES: [
        // Greek mythology inspired (culturally relevant for Greece)
        'Team Phoenix', 'Team Odyssey', 'Team Atlas', 'Team Olympus',
        'Team Titan', 'Team Apollo', 'Team Athena', 'Team Hercules',
        // Nature/Space themed (universal)
        'Team Horizon', 'Team Summit', 'Team Aurora', 'Team Zenith',
        'Team Eclipse', 'Team Nebula', 'Team Nova', 'Team Cosmos',
        // Abstract positive concepts
        'Team Spark', 'Team Quest', 'Team Voyage', 'Team Pioneer',
        'Team Unity', 'Team Synergy', 'Team Momentum', 'Team Apex',
        // Additional neutral names
        'Team Trailblazers', 'Team Pathfinders', 'Team Explorers', 'Team Navigators',
        'Team Innovators', 'Team Visionaries', 'Team Champions', 'Team Achievers'
    ],

    // Used names tracker to avoid duplicates within a class
    usedNames: new Set(),

    /**
     * Generate a unique team code
     * Format: MARS-XXXX (4 alphanumeric characters)
     */
    generateTeamCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Removed confusing chars (0,O,1,I)
        let code = 'MARS-';
        for (let i = 0; i < 4; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }

        // Check if code already exists
        const teams = this.getAllTeams();
        if (teams.some(t => t.code === code)) {
            return this.generateTeamCode(); // Regenerate if duplicate
        }

        return code;
    },

    /**
     * Get a random unused team name
     */
    getRandomTeamName() {
        const teams = this.getAllTeams();
        const usedNames = new Set(teams.map(t => t.name));

        const availableNames = this.TEAM_NAMES.filter(name => !usedNames.has(name));

        if (availableNames.length === 0) {
            // All names used, generate numbered name. After a team is deleted
            // the count points at a number that another team still has.
            let num = teams.length + 1;
            while (usedNames.has(`Team ${num}`)) num++;
            return `Team ${num}`;
        }

        return availableNames[Math.floor(Math.random() * availableNames.length)];
    },

    /**
     * Create a new team (teacher action)
     * @param {Object} options - { classId, condition }
     * @returns {Object} - Created team object
     */
    createTeam(options = {}) {
        // Every team carries its owner: firestore.rules refuse a team without
        // the signed-in teacher's uid, and one made before the sign-in has
        // restored would stay on this device only. Checked first, so no
        // T### id is minted for a team that is not made.
        const owner = options.teacherId || TeamManager._currentTeacherUid();
        if (!owner) {
            console.warn('[TeamManager] No signed-in teacher yet: no team created.');
            return null;
        }

        // Resolve classroom to spec format C##. The canonical resolver is
        // AppState.getClassSpecId: it prefers the SYNCED cls.specId from the
        // teacher's class record (teacherClasses/{uid}), which is identical on
        // every device — unlike the device-local PseudonymisedIds map, which
        // hands out different C## ids per browser and made teams created here
        // invisible (and overwritable) elsewhere.
        const rawClassId = options.classId || 'default';
        let specClassId = null;
        if (window.AppState && typeof window.AppState.getClassSpecId === 'function') {
            try { specClassId = window.AppState.getClassSpecId(rawClassId); } catch (e) { specClassId = null; }
        }
        // Fallback for contexts without AppState / a class record (student
        // app, 'default'/'verification' sandbox ids): the local pseudonym
        // map. Allocation here is intentional — createTeam is a deliberate
        // write, not a hot render path.
        if (!specClassId) {
            specClassId = rawClassId;
            if (window.PseudonymisedIds) {
                specClassId = window.PseudonymisedIds.isSpecFormat(rawClassId)
                    ? rawClassId
                    : window.PseudonymisedIds.getClassroomPseudoId(rawClassId) || rawClassId;
            }
        }

        // Mint a spec-format team ID (T###) via the pseudonymisation module.
        // Fall back to the legacy ID format only if the module is unavailable
        // (e.g. teacher dashboard loading without the script), in which case
        // the caller should migrate via tools/migrate-pseudonymised-ids.
        let teamId;
        if (window.PseudonymisedIds) {
            // Advance past cached teams before checking the candidate in Firestore.
            if (typeof window.PseudonymisedIds.bumpTeamCounterTo === 'function') {
                const maxNum = this._maxSpecTeamNum(this.getAllTeams());
                if (maxNum > 0) window.PseudonymisedIds.bumpTeamCounterTo(maxNum + 1);
            }
            teamId = window.PseudonymisedIds.mintTeamId(specClassId);

            // The counter is strictly monotonic and deleteTeam never
            // lowered it, so every Create/Delete-All cycle BURNED numbers that
            // nothing was using. After ~150 total mints on one device
            // (≈25 cycles of the setup churn a QA pass does) mintTeamId
            // returned null and createTeam fell through to a legacy
            // `team_<ts>_<rand>` id — which works in the app and is INVISIBLE
            // to the whole research pipeline: _maxSpecTeamNum stops
            // recognising it, and every export keyed on T### loses the team.
            // The teacher was still told "Created N teams!".
            //
            // Reclaiming (syncTeamCounterFromCloud) makes the cap practically
            // unreachable. If it happens anyway, the honest answer is to
            // refuse: a team the analysis cannot see is worse than a team
            // that was not created.
            if (!teamId) {
                console.error('[TeamManager] Team id space exhausted (' +
                    window.PseudonymisedIds.MAX_TEAMS + ') — refusing to mint a ' +
                    'legacy id that the research export cannot see.');
                return null;
            }
        }
        if (!teamId) {
            // Module genuinely absent (e.g. a dashboard loading without the
            // script). Distinct from exhaustion above: there is no T### space
            // to be out of, and the caller migrates via
            // tools/migrate-pseudonymised-ids.
            console.warn('[TeamManager] Falling back to legacy team ID: ' +
                'PseudonymisedIds unavailable');
            teamId = 'team_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        }

        // Honour a caller-supplied name/code (used to seed the testing
        // sandbox's recognisable MARS-1234 team). Fall back to generated
        // values, and never mint a code that already exists anywhere.
        const requestedCode = options.code
            && !this.getAllTeams().some(t => t.code === options.code)
            ? options.code : this.generateTeamCode();

        const team = {
            id: teamId,
            name: options.name || this.getRandomTeamName(),
            code: requestedCode,
            classId: specClassId,
            condition: options.condition || null, // one of CLASS_CONDITIONS, or none
            createdAt: new Date().toISOString(),
            // The signed-in teacher's uid, so cross-teacher ownership
            // can be enforced (two teachers' first classes both mint the
            // colliding id C01, so classId alone cannot scope a team).
            createdBy: owner,

            // Team configuration (set by captain on first join)
            maxSize: null, // 2, 3, or 4 - set by captain
            isConfigured: false,

            // Roster: student emails the teacher pre-adds. A student who logs in
            // with one of the emails is auto-placed into the team (Stage 2),
            // so they never type a join code.
            roster: [],

            // Members
            members: [],
            captainId: null,

            // Status
            isFull: false,
            isActive: true
        };

        // A team the teacher forms at a known size (the hub's "Form teams
        // of N") is configured here, so nobody is asked for its size: see
        // FORMED_BY_TEACHER. A team made without a size ("+ Add Teams")
        // still waits for its first student's answer, as before.
        const formedSize = this._formedSize(options.size);
        if (formedSize) {
            team.maxSize = formedSize;
            team.isConfigured = true;
            team.captainId = this.FORMED_BY_TEACHER;
        }

        // Save to localStorage
        const stored = this.getStoredData();
        stored.teams.push(team);
        this.setStoredData(stored);

        // Keep the result off the stored and exported team record.
        const save = this.syncToFirebase(team, true);
        const result = typeof hubWithTimeout === 'function' ? hubWithTimeout(save, HUB_SAVE_TIMEOUT_MS) : save;
        Object.defineProperty(team, 'synced', { value: result.catch(() => false) });

        return team;
    },

    /**
     * Add a student email to a team's roster (teacher action). The email is
     * lower-cased + de-duplicated. Persists locally and to Firebase so the
     * student's device can match it on login (Stage 2 auto-placement).
     *
     * `synced` resolves to whether the cloud write landed. The cloud copy is
     * the ONLY one the student's device can see (their roster listener), so
     * callers that paint an "assigned" state should await it and warn the
     * teacher on failure instead of showing a placement that never left the
     * browser. The write counts the seats on the server's own copy
     * (_seatInCloud): when it is refused or lost, the local copy goes back to
     * what it was, and `reason` ('full', 'gone') or `error` says why.
     * `reason` names a refusal, for the hub to say in the teacher's language.
     * `fromCode` is the team the student leaves for this one. Both rosters
     * change in one write, so a team that filled up meanwhile does not cost
     * the student the place they had.
     * @returns {Object} - { success, message, reason?, team?, error?, synced?: Promise<boolean> }
     */
    addToRoster(code, email, fromCode = null) {
        const e = (email || '').trim().toLowerCase();
        if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
            return { success: false, message: 'Enter a valid email address.' };
        }
        const stored = this.getStoredData();
        const team = stored.teams.find(t => t.code === (code || '').toUpperCase());
        if (!team) return { success: false, reason: 'gone', message: 'Team not found.' };
        if (!Array.isArray(team.roster)) team.roster = [];
        const from = (fromCode && fromCode !== team.code && stored.teams.find(t => t.code === fromCode)) || null;
        // Don't roster the same email onto two teams in the same class.
        const clash = stored.teams.find(t => t.classId === team.classId && t.code !== team.code && t !== from
            && Array.isArray(t.roster) && t.roster.includes(e));
        if (clash) return { success: false, reason: 'onTeam', team: clash.name, message: `That email is already on team ${clash.name}.` };
        if (team.roster.includes(e)) return { success: false, reason: 'onTeam', team: team.name, message: 'Already on the team.' };
        team.roster.push(e);
        if (from && Array.isArray(from.roster)) from.roster = from.roster.filter(x => x !== e);
        this.setStoredData(stored);
        // Field-scoped: a roster edit must not carry the device's
        // stale members[] over the students who have since joined.
        // And entry-scoped for the same reason: sending the whole cached
        // roster could resurrect an address an erasure had removed server-side.
        const res = { success: true, message: `Added ${e}.` };
        res.synced = this._seatInCloud(team, e, from).then((out) => {
            if (out.ok) return true;
            if (out.reason) res.reason = out.reason;
            if (out.error) res.error = out.error;
            return false;
        });
        return res;
    },

    /** The e-mails that hold a seat of a team: its roster and its members together. */
    _seated(team) {
        const seen = new Set();
        ((team && team.roster) || []).forEach(x => { if (x) seen.add(String(x).trim().toLowerCase()); });
        ((team && team.members) || []).forEach(m => { if (m && m.email) seen.add(String(m.email).trim().toLowerCase()); });
        return seen;
    },

    /**
     * Give a student a seat in the CLOUD, counted there. This device's copy
     * may be older than what the teacher's other device wrote a moment ago,
     * and by an old copy each of the two put a student in the fourth seat.
     *
     * Students placed in the same moment (the bulk move, Form teams) go in
     * one transaction, and the next one starts when it has settled: a second
     * choice for the same student must land after the first.
     * @returns {Promise<{ok: boolean, reason?: string, error?: *}>}
     */
    _seatInCloud(team, email, from) {
        const seat = { to: team.id, from: from ? from.id : null, email, copies: from ? [team, from] : [team] };
        if (!this._seatsAsked) {
            const asked = this._seatsAsked = [];
            this._seatsWritten = (this._seatsWritten || Promise.resolve()).catch(() => {}).then(() => {
                this._seatsAsked = null;
                return this._writeSeats(asked);
            });
        }
        this._seatsAsked.push(seat);
        return this._seatsWritten.then((outs) => outs.get(seat));
    },

    /** The write of _seatInCloud. Never rejects; a Map of seat -> outcome. */
    async _writeSeats(asked) {
        const all = (out) => new Map(asked.map((seat) => [seat, out]));
        const db = this._getDb();
        if (!db) return all({ ok: false });
        const fv = window.firebase && window.firebase.firestore
            && window.firebase.firestore.FieldValue;
        // No FieldValue (an unexpected SDK shape): the whole-array write, as
        // in syncRosterRemovalToFirebase.
        if (!fv || !fv.arrayUnion || !fv.arrayRemove) {
            const oks = await Promise.all(asked.flatMap((seat) => seat.copies).map(t => this.syncTeacherFieldsToFirebase(t)));
            return all({ ok: oks.every(Boolean) });
        }
        let outs;
        try {
            if (window.FirebaseService && window.FirebaseService.ensureAuth) {
                await window.FirebaseService.ensureAuth();
            }
            const ref = (id) => db.collection('teams').doc(id);
            outs = await db.runTransaction(async (tx) => {
                // The old teams too: one that another device deleted would stop
                // the whole write, for every student in it.
                const ids = [...new Set(asked.flatMap((seat) => (seat.from ? [seat.to, seat.from] : [seat.to])))];
                const cloud = new Map();
                (await Promise.all(ids.map((id) => tx.get(ref(id))))).forEach((snap, i) => {
                    if (snap.exists) cloud.set(ids[i], { team: snap.data() || {}, seated: this._seated(snap.data()) });
                });
                const updatedAt = new Date().toISOString();
                return new Map(asked.map((seat) => {
                    const { to, from, email } = seat;
                    const there = cloud.get(to);
                    if (!there) return [seat, { ok: false, reason: 'gone' }];
                    if (!there.seated.has(email) && there.seated.size >= 4) {
                        return [seat, { ok: false, reason: 'full', team: there.team }];
                    }
                    there.seated.add(email);
                    // Already there: an earlier run of this same write whose
                    // answer was lost, or the other device.
                    if (!(there.team.roster || []).includes(email)) {
                        tx.update(ref(to), { roster: fv.arrayUnion(email), updatedAt });
                    }
                    if (cloud.has(from)) {
                        tx.update(ref(from), { roster: fv.arrayRemove(email), updatedAt });
                        cloud.get(from).seated.delete(email);
                    }
                    return [seat, { ok: true }];
                }));
            });
        } catch (error) {
            // No line: a transaction is not kept for later, so nothing was changed.
            console.warn('[TeamManager] Seat write failed:', error);
            outs = all({ ok: false, error });
        }
        this._takeSeatsBack(asked.filter((seat) => !outs.get(seat).ok), outs);
        return outs;
    },

    /** Seats that were not given leave this device's copy too: it is what the hub's list shows. */
    _takeSeatsBack(seats, outs) {
        if (!seats.length) return;
        const stored = this.getStoredData();
        seats.forEach((seat) => {
            const { to, from, email } = seat;
            const cloud = outs.get(seat).team;
            const team = stored.teams.find(t => t.id === to);
            if (team && cloud) {   // a full team: show who sits there
                team.roster = cloud.roster || [];
                team.members = cloud.members || [];
            } else if (team && Array.isArray(team.roster)) {
                team.roster = team.roster.filter(x => x !== email);
            }
            const old = from && stored.teams.find(t => t.id === from);
            if (old && Array.isArray(old.roster) && !old.roster.includes(email)) old.roster.push(email);
        });
        this.setStoredData(stored);
    },

    /**
     * Remove a student email from a team's roster (teacher action).
     * @returns {Object} - { success, synced?: Promise<boolean> } (see addToRoster)
     */
    removeFromRoster(code, email) {
        const e = (email || '').trim().toLowerCase();
        const stored = this.getStoredData();
        const team = stored.teams.find(t => t.code === (code || '').toUpperCase());
        if (!team || !Array.isArray(team.roster)) return { success: false };
        team.roster = team.roster.filter(x => x !== e);
        this.setStoredData(stored);
        // Field- and entry-scoped (see addToRoster).
        return { success: true, synced: this.syncRosterRemovalToFirebase(team, e) };
    },

    /**
     * Remove a JOINED member from a team in the LOCAL cache (teacher action —
     * student removal). roster[] is the pre-assignment list; members[] is the
     * claimed seat that counts toward "team is full". Removing a student must
     * free both, or the ghost seat blocks a replacement from ever joining.
     *
     * Deliberately cache-only: the hub's removal flow strips the cloud
     * members[] from FRESH team docs it just read. Re-syncing the local cache's
     * members[] wholesale would overwrite students who joined from their own
     * phones after the browser last hydrated — the caller owns the cloud
     * write.
     * @returns {Object} - { success }
     */
    removeMemberByEmail(code, email) {
        const e = (email || '').trim().toLowerCase();
        const stored = this.getStoredData();
        const team = stored.teams.find(t => t.code === (code || '').toUpperCase());
        if (!team || !Array.isArray(team.members)) return { success: false };
        const before = team.members.length;
        team.members = team.members.filter(m => !(m && (m.email || '').toLowerCase() === e));
        if (team.members.length === before) return { success: false };
        if (team.isFull && (!team.maxSize || team.members.length < team.maxSize)) team.isFull = false;
        this.setStoredData(stored);
        return { success: true };
    },

    /**
     * Remove a JOINED student from ONE team in the CLOUD, from fresh reads:
     * their roster entry, their member seat, the isFull flag, the captaincy
     * if it was theirs — and their weekly role claims, so the freed seat's
     * role is claimable by a replacement. A freed seat also retires the
     * team's T### (PseudonymisedIds.retireTeamId), because the student's data
     * stays keyed on it.
     *
     * The method is the strip the teacher removal paths share (the team card's
     * member ×, the roster panel's move/unassign; account removal in the
     * hub's MCAllStudents runs its own writes and retires the id of each
     * team whose seat it frees, the same way).
     * The student's own device follows through its team-doc membership
     * watch, so the cloud write here IS the removal — which is why it reads
     * fresh instead of trusting any cache.
     * `toId` is the team the student moves to: their seat there is taken in
     * the same write, and when it is full ('full') or deleted ('gone') they
     * keep the one they have.
     * @returns {Promise<{success: boolean, changed: boolean, reason?: string}>}
     */
    async stripMemberFromTeamCloud(teamId, email, toId = null) {
        const db = this._getDb();
        const e = (email || '').trim().toLowerCase();
        if (!teamId || !e) return { success: false, changed: false };
        // Local-only mode (no Firebase): mirror deleteFromFirebase's
        // contract — the local strip is the whole operation.
        if (!db) return { success: true, changed: false };
        try {
            const ref = db.collection('teams').doc(teamId);
            // Transactional, not get()-then-update(): a student's
            // joinTeamTransactional committing between the read and the
            // blind whole-array overwrite was silently erased (their device
            // believed it joined while the cloud doc excluded them, their
            // seat read as free, and nothing ever re-added them). The
            // transaction recomputes against the exact snapshot it replaces.
            // Firestore runs it again when the answer to a write is lost, and
            // finds the student gone: `done` is what that write took out.
            let done = null;
            const fv = window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue;
            const to = toId && fv && fv.arrayUnion ? db.collection('teams').doc(toId) : null;
            const txr = await db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                const there = to ? await tx.get(to) : null;
                if (there && !there.exists) return { refused: 'gone' };
                const seated = there ? this._seated(there.data()) : new Set();
                if (!seated.has(e) && seated.size >= 4) return { refused: 'full' };
                if (!snap.exists) return { changed: false, gone: [] };   // gone is gone
                const t = snap.data() || {};
                const roster = Array.isArray(t.roster) ? t.roster : [];
                const members = Array.isArray(t.members) ? t.members : [];
                const keepRoster = roster.filter((x) => String(x || '').trim().toLowerCase() !== e);
                const gone = members.filter((m) => m && String(m.email || '').trim().toLowerCase() === e);
                const keep = members.filter((m) => !(m && String(m.email || '').trim().toLowerCase() === e));
                if (keepRoster.length === roster.length && keep.length === members.length) {
                    return done || { changed: false, gone: [] };
                }
                const upd = { roster: keepRoster, members: keep, updatedAt: new Date().toISOString() };
                if (t.isFull && (!t.maxSize || keep.length < t.maxSize)) upd.isFull = false;
                // Captain leaving hands the captaincy on — the same rule the
                // student-side leaveTeam applies.
                if (t.captainId && gone.some((m) => m.id === t.captainId)) {
                    upd.captainId = keep.length ? keep[0].id : null;
                    if (!keep.length) { upd.isConfigured = false; upd.maxSize = null; }
                }
                tx.update(ref, upd);
                if (to) tx.update(to, { roster: fv.arrayUnion(e), updatedAt: upd.updatedAt });
                return done = { changed: true, gone };
            });
            if (txr.refused) return { success: false, changed: false, reason: txr.refused };
            if (!txr.changed) return { success: true, changed: false };
            const gone = txr.gone;
            // A freed seat takes the record's trace of the student with it
            // (roster entry, seat, and the captaincy once the last one goes),
            // so a team emptied seat by seat looks to deleteTeam as if nobody
            // ever sat on it, and the census would reclaim its T### while the
            // departed device's events, sessions and drafts still carry it.
            // Retire the id here instead. On a team that still exists the
            // mark changes nothing (the census counts it like a live
            // number); it only matters once the team is deleted. After the
            // commit, not inside the transaction: a registry write that
            // failed there would fail the teacher's removal with it. Best
            // effort, like the role release below.
            if (gone.length) {
                try {
                    const P = window.PseudonymisedIds;
                    if (P && typeof P.retireTeamId === 'function') await P.retireTeamId(teamId);
                } catch (err) {
                    console.warn('[TeamManager] Could not retire team id ' + teamId + ' (seat is freed):', err);
                }
            }
            // Release the removed student's role claims for the team. Best
            // effort AFTER the seat is freed: a failed release blocks one
            // role, not the seat — but the OUTCOME is reported, so the
            // teacher isn't told everything succeeded while a replacement
            // will find the role greyed out all week.
            let rolesReleased = true;
            try {
                const ids = gone.map((m) => m && m.id).filter(Boolean);
                if (ids.length) {
                    const claims = await db.collection('roleRotationHistory')
                        .where('teamId', '==', teamId).get();
                    // Free the CURRENT week's claim, and ONLY that one.
                    //
                    // The query above has no week filter and the doc ids are
                    // `{teamId}_w{week}`, so stripping every match would also empty
                    // w1, w2, w3 … of the departing student. Those are retained
                    // research data — the role -> S### record the rotation
                    // analysis runs on, kept until a participant withdraws
                    // consent (the erasure script has a redaction path
                    // written for exactly that). Every ordinary teacher
                    // correction runs this: the card's member ×, the roster
                    // panel's move/unassign, and account removal. Weeks already
                    // completed must keep that student.
                    //
                    // The week is derived from the docs rather than passed in:
                    // claims accumulate as the study advances, so the highest
                    // week present IS the live one. A doc whose id carries no
                    // parseable week is the unconfirmed-week coordination doc —
                    // also live, also released.
                    const weekOf = (docId) => {
                        const m = /_w(\d+)$/.exec(String(docId || ''));
                        return m ? Number(m[1]) : null;
                    };
                    let liveWeek = -1;
                    claims.docs.forEach((d) => {
                        const w = weekOf(d.id);
                        if (w !== null && w > liveWeek) liveWeek = w;
                    });
                    await Promise.all(claims.docs.map((d) => {
                        const w = weekOf(d.id);
                        // Past weeks are history — leave them exactly as they were.
                        if (w !== null && w !== liveWeek) return null;
                        const roles = Object.assign({}, (d.data() || {}).roles || {});
                        let changed = false;
                        Object.keys(roles).forEach((r) => {
                            if (ids.indexOf(roles[r]) !== -1) { delete roles[r]; changed = true; }
                        });
                        return changed ? d.ref.update({ roles }) : null;
                    }));
                }
            } catch (err) {
                rolesReleased = false;
                console.warn('[TeamManager] role-claim release failed (seat is freed):', err);
            }
            return { success: true, changed: true, rolesReleased };
        } catch (error) {
            console.warn('[TeamManager] cloud member strip failed:', error);
            return { success: false, changed: false };
        }
    },

    /**
     * Create multiple teams at once (teacher action)
     * @param {number} count - Number of teams to create
     * @param {Object} options - { classId, condition }
     * @returns {Array} - Array of created teams
     */
    createMultipleTeams(count, options = {}) {
        const teams = [];
        for (let i = 0; i < count; i++) {
            // createTeam returns null when the T### space is exhausted
            // rather than minting a legacy id the research export cannot see.
            // Stop at the first refusal: the rest would refuse identically,
            // and the caller reports the real count.
            // `sizes` (the hub's "Form teams"): the i-th team's size.
            const team = this.createTeam(Array.isArray(options.sizes)
                ? Object.assign({}, options, { size: options.sizes[i] }) : options);
            if (!team) break;
            teams.push(team);
        }
        return teams;
    },

    /**
     * Ensure the testing sandbox (Default Class) always has at least one
     * ready-to-use team, so a teacher can assign logged-in students the
     * moment they open it — no "create a team first" detour. Seeds a single
     * team carrying the familiar MARS-1234 testing code. Idempotent: returns
     * the existing team if the class already has one.
     * @param {string} specClassId - the C## id of the Default Class
     * @param {string} [classCondition] - the class's pinned research condition,
     *        when the caller knows it. The pin OUTRANKS the hardcoded test
     *        default: the student app trusts team.condition, so a sandbox team
     *        seeded AR_ASYMMETRIC into a class pinned to a PAPER_* arm walks a
     *        paper-arm student straight into the AR experience.
     * @returns {Object|null} the existing or newly-seeded team
     */
    ensureSandboxTeam(specClassId, classCondition) {
        if (!specClassId) return null;
        const pin = this.CLASS_CONDITIONS.includes(classCondition) ? classCondition : null;

        // Heal any pre-existing MARS-1234 sandbox team whose classId no longer
        // matches the deterministic Default Class id. A team seeded under an
        // older per-device mapping can carry a stale C## (e.g. C01) while
        // the live session resolves to the fixed C00, and that mismatch leaves
        // students on the waiting screen. Re-point the existing
        // team instead of seeding a second one (avoids duplicate sandbox teams).
        // The same pass heals a condition that contradicts the class pin.
        const stored = this.getStoredData();
        const byCode = (stored.teams || []).find(t => t && t.code === this.TEST_TEAM_CODE);
        if (byCode) {
            let dirty = false;
            if (byCode.classId !== specClassId) {
                byCode.classId = specClassId;
                dirty = true;
            }
            if (pin && byCode.condition !== pin) {
                byCode.condition = pin;
                dirty = true;
            }
            if (dirty) {
                this.setStoredData(stored);
                // Field-scoped: the heal changed classId/condition
                // only, and a whole-doc sync here overwrote cloud members.
                this.syncHealFieldsToFirebase(byCode);
            }
            return byCode;
        }

        const existingIdx = (stored.teams || []).findIndex(t => t && t.classId === specClassId);
        if (existingIdx !== -1) {
            const existing = stored.teams[existingIdx];
            if (pin && existing.condition !== pin) {
                existing.condition = pin;
                this.setStoredData(stored);
                // Field-scoped, same as the sandbox heal above.
                this.syncHealFieldsToFirebase(existing);
            }
            return existing;
        }
        return this.createTeam({
            classId: specClassId,
            code: this.TEST_TEAM_CODE,                 // 'MARS-1234'
            // Plain name — the join code is an internal identifier, so it
            // does not belong in the display name (it would print twice on the
            // team card). Legacy docs that still carry "(MARS-1234)" in the
            // stored name are stripped at render by TeamManagerUI._displayName.
            name: 'Test Team',
            condition: pin || this.TEST_TEAM_CONDITION
        });
    },

    /**
     * Set the research condition for every team in a class. A class has ONE
     * condition all its teams inherit, but the student app reads team.condition
     * FIRST (see app.js _resolveCondition), so flipping only the class-level
     * conditionAssignments map left existing teams — including the hardcoded
     * AR_ASYMMETRIC sandbox team — stuck on their old condition. Call the method when
     * the teacher changes the condition so the team cards' badge AND the
     * students' experience actually switch (e.g. to test AR_SYMMETRIC).
     * @param {string} classNameOrId - class name or its C## spec id
     * @param {string} condition - AR_ASYMMETRIC | AR_SYMMETRIC | PAPER_*
     * @returns {{changed: number, synced: Promise<boolean>}} how many teams
     *          were restamped, and whether EVERY cloud write landed. The
     *          cloud copy is the ONLY one students read (their roster
     *          listener + authoritative team read), so callers that tell the
     *          teacher "condition applied" must await `synced` and warn on
     *          false — a local-only restamp leaves students on the old arm.
     */
    setClassCondition(classNameOrId, condition) {
        if (!classNameOrId || !condition) return { changed: 0, synced: Promise.resolve(true) };
        let classId = null;
        // Canonical resolution first (synced cls.specId — identical on every
        // device); the local pseudonym map only as a legacy fallback.
        if (window.AppState && typeof window.AppState.getClassSpecId === 'function') {
            try { classId = window.AppState.getClassSpecId(classNameOrId); } catch (e) { classId = null; }
        }
        if (!classId) {
            classId = classNameOrId;
            if (window.PseudonymisedIds) {
                try {
                    // LOOKUP ONLY — never getClassroomPseudoId, which allocates.
                    //
                    // The call is a reconcile, reached from the Teams sub-tab render.
                    // createTeam's own fallback allows allocation and says why:
                    // it is "a deliberate write, not a hot render path". The call is
                    // the hot render path, and allocating here was wrong twice
                    // over. A freshly minted C## matches no existing team, so the
                    // restamp found nothing and silently reported zero changes —
                    // while permanently repointing the class NAME at an id none
                    // of its data carries, which is the orphaning the rename path
                    // goes to some length to prevent. It also burns one of the
                    // ninety-nine ids the C## format can hold.
                    //
                    // With lookup only, an unmapped name falls through to itself
                    // and matches nothing — the same zero-change outcome, minus
                    // the corrupted mapping.
                    classId = PseudonymisedIds.isSpecFormat(classNameOrId)
                        ? classNameOrId
                        : (PseudonymisedIds.lookupClassroomPseudoId(classNameOrId)
                            || classNameOrId);
                } catch (e) { classId = classNameOrId; }
            }
        }
        const stored = this.getStoredData();
        let changed = 0;
        const syncs = [];
        (stored.teams || []).forEach(t => {
            if (t && t.classId === classId && t.condition !== condition) {
                t.condition = condition;
                changed++;
                // Field-scoped: a whole-document sync would wipe membership
                // across EVERY team in the class in one action.
                syncs.push(this.syncTeacherFieldsToFirebase(t));
            }
        });
        if (changed) this.setStoredData(stored);
        return {
            changed,
            synced: Promise.all(syncs).then(rs => rs.every(Boolean)).catch(() => false)
        };
    },

    /**
     * Get team by code — checks localStorage first, then Firebase
     *
     * Verification shortcut: if the code is `MARS-1234` and no such
     * team exists yet in localStorage, a synthetic test team is
     * bootstrapped on the fly and persisted so the normal join flow
     * can take over. See the TEST_TEAM_CODE block above.
     */
    getTeamByCode(code) {
        const upper = (code || '').toUpperCase();
        const stored = this.getStoredData();
        const existing = stored.teams.find(t => t.code === upper);
        if (existing) return existing;

        // No MARS-1234 auto-bootstrap. The Default Class is a real
        // class: students join with real teacher-created team codes, not a
        // hardcoded synthetic team. An unknown code is a genuine not-found.
        return null;
    },

    /**
     * Get team by code — async version that falls back to Firebase
     * when team is not found in localStorage.
     */
    async getTeamByCodeAsync(code) {
        const upperCode = code.toUpperCase();

        // Check localStorage first
        const local = this.getTeamByCode(upperCode);
        if (local) return local;

        // Fallback: query Firebase
        return await this.fetchTeamFromFirebase(upperCode);
    },

    /**
     * Get team by ID
     */
    getTeamById(teamId) {
        const stored = this.getStoredData();
        return stored.teams.find(t => t.id === teamId);
    },

    /**
     * Get all teams (optionally filtered by classId)
     */
    getAllTeams(classId = null) {
        const stored = this.getStoredData();
        if (classId) {
            return stored.teams.filter(t => t.classId === classId);
        }
        return stored.teams;
    },

    /**
     * Join a team (student action)
     * @param {string} code - Team code
     * @param {Object} student - { id, name, email }
     * @param {number} teamSize - Team size (only used by captain, 2/3/4)
     * @returns {Object} - { success, team, message, isCaptain }
     */
    joinTeam(code, student, teamSize = null) {
        const team = this.getTeamByCode(code);

        if (!team) {
            return { success: false, message: TM_T('team-code.err.invalid', 'Invalid team code. Please check and try again.') };
        }

        if (!team.isActive) {
            return { success: false, message: TM_T('team-code.err.inactive', 'The team is no longer active.') };
        }

        // Check if student already in the team
        if (team.members.some(m => m.id === student.id || (m.email && m.email === student.email))) {
            return { success: true, team, message: TM_T('team.join.already', 'You are already in the team.'), isCaptain: team.captainId === student.id };
        }

        // Check if team is full
        if (team.isFull) {
            return { success: false, message: TM_T('team-code.err.full', 'The team is already full.') };
        }

        // First member becomes captain and must set team size. Gate on captainId
        // too (not just an empty members array): if a captain already claimed the
        // team but the local device hasn't synced their membership yet, treat the
        // arrival as a normal join rather than asking for a team size again.
        if (team.members.length === 0 && !team.captainId) {
            if (!teamSize) {
                return {
                    success: false,
                    needsSize: true,
                    team,
                    message: TM_T('team.join.pickSize', 'As the first member, please select your team size.'),
                    allowedSizes: this.getAllowedSizes(team.condition)
                };
            }

            // Validate team size based on condition
            const allowedSizes = this.getAllowedSizes(team.condition);
            if (!allowedSizes.includes(teamSize)) {
                return {
                    success: false,
                    message: `Team size ${teamSize} is not allowed for the team's condition. Allowed: ${allowedSizes.join(', ')}`
                };
            }

            // Set captain and team size
            team.captainId = student.id;
            team.maxSize = teamSize;
            team.isConfigured = true;
        }

        // Capacity. A team reached via the "captain already set" branch above has
        // its maxSize from the captain's choice; fall back to 4 only if a partial
        // sync left it unset so a late joiner is never wrongly blocked.
        const maxSize = team.maxSize || 4;

        // Check capacity
        if (team.members.length >= maxSize) {
            team.isFull = true;
            this.updateTeam(team);
            return { success: false, message: TM_T('team-code.err.full', 'The team is already full.') };
        }

        // Add member
        const joined = {
            id: student.id,
            name: student.name,
            email: student.email,
            joinedAt: new Date().toISOString(),
            role: null // Assigned per session
        };
        team.members.push(joined);

        // Check if now full
        if (team.members.length >= maxSize) {
            team.isFull = true;
        }

        this.updateTeam(team, joined);

        const isCaptain = team.captainId === student.id;
        return {
            success: true,
            team,
            isCaptain,
            message: isCaptain
                ? TM_T('team.join.createdCaptain', 'Team created! You are the captain.')
                : TM_T('team.join.joined', 'Successfully joined the team!') + ` (${team.members.length}/${team.maxSize})`
        };
    },

    /**
     * Async version of joinTeam that resolves the team from Firebase
     * when it isn't found locally.
     *
     * No caller in the app: the student path is joinTeamTransactional
     * below (the cloud doc is the arbiter there). Kept as API; it still
     * decides against the LOCAL cache, so it must not be reintroduced on a
     * concurrent join path.
     */
    async joinTeamAsync(code, student, teamSize = null) {
        // First try sync (localStorage)
        let result = this.joinTeam(code, student, teamSize);
        // The "not found locally" signal is joinTeam's LOCALIZED invalid-code
        // message — compared against the English literal, a Greek UI never
        // reached the Firebase lookup below.
        const notFoundLocally = TM_T('team-code.err.invalid', 'Invalid team code. Please check and try again.');
        if (result.success || result.needsSize || result.message !== notFoundLocally) {
            return result;
        }

        // Team not in localStorage — try Firebase
        const team = await this.fetchTeamFromFirebase(code.toUpperCase());
        if (!team) {
            return { success: false, message: TM_T('team-code.err.invalid', 'Invalid team code. Please check and try again.') };
        }

        // Cache it locally and retry
        const stored = this.getStoredData();
        // Avoid duplicate
        if (!stored.teams.some(t => t.id === team.id)) {
            stored.teams.push(team);
            this.setStoredData(stored);
        }

        return this.joinTeam(code, student, teamSize);
    },

    /**
     * Transactional join (student action) — the CLOUD team doc is the arbiter.
     *
     * joinTeam/joinTeamAsync decide against the LOCAL cache and then blind-write
     * the whole membership block (last writer wins). With two students joining
     * at once, both devices read a fresh/stale "no captain, no members" team,
     * BOTH were offered the captain flow, and the second commit wiped the
     * first student's membership. joinTeamTransactional re-reads the team doc inside a
     * Firestore transaction and applies the join rules to that FRESH state, so:
     *   - only one student can ever claim the captaincy (the loser's commit
     *     retries, sees captainId set, and lands as a normal member);
     *   - concurrent joins append to the members array instead of clobbering it.
     * Writes exactly the student-writable membership keys (see the `teams`
     * update rule in firestore.rules). Falls back to the legacy local join
     * when Firestore is unavailable.
     *
     * @returns {Promise<Object>} same shape as joinTeam:
     *   { success, team?, message, isCaptain?, needsSize?, allowedSizes? }
     */
    async joinTeamTransactional(code, student, teamSize = null) {
        const db = this._getDb();
        if (!db) return this.joinTeam(code, student, teamSize);

        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }

        // Resolve the doc id first — transactions can only read by reference.
        // The local hit is remembered separately: it decides whether a
        // missing cloud doc means "never synced" (local fallback is the
        // designed path) or "deleted server-side" (see below).
        const localTeam = this.getTeamByCode(code);
        const team = localTeam
            || await this.fetchTeamFromFirebase((code || '').toUpperCase());
        if (!team) {
            return { success: false, message: TM_T('team-code.err.invalid', 'Invalid team code. Please check and try again.') };
        }

        const ref = db.collection('teams').doc(team.id);
        let result;
        try {
            result = await this._runOnFreshTeam(db, async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists) {
                    // Created locally but never synced (offline teacher device):
                    // fall back outside the transaction.
                    return { _fallback: true };
                }
                const t = snap.data();
                // Reclaimed T### id: after Delete All + Create Teams
                // the doc at the reclaimed id belongs to a DIFFERENT team with a
                // fresh code, and a stale local cache can resolve an OLD
                // code to it. Bind the join to the CODE the student typed,
                // not to the doc id the cache produced — every other check
                // (isActive, membership, capacity) passes on the wrong team.
                if (String(t.code || '').trim().toUpperCase() !== (code || '').trim().toUpperCase()) {
                    return { _staleCode: true };
                }
                if (t.isActive === false) {
                    return { success: false, message: TM_T('team-code.err.inactive', 'The team is no longer active.') };
                }
                t.members = Array.isArray(t.members) ? t.members : [];

                // Idempotent re-join.
                if (t.members.some(m => m && (m.id === student.id || (m.email && m.email === student.email)))) {
                    return { success: true, team: t, message: TM_T('team.join.already', 'You are already in the team.'), isCaptain: t.captainId === student.id };
                }

                // Genuinely fresh team → captain flow. Checked against the
                // FRESH doc: a captain claimed milliseconds ago is visible here.
                // A team the teacher formed carries FORMED_BY_TEACHER and its
                // size, so its first student joins as a member, unasked.
                if (t.members.length === 0 && !t.captainId) {
                    if (!teamSize) {
                        return {
                            success: false,
                            needsSize: true,
                            team: t,
                            message: TM_T('team.join.pickSize', 'As the first member, please select your team size.'),
                            allowedSizes: this.getAllowedSizes(t.condition)
                        };
                    }
                    const allowedSizes = this.getAllowedSizes(t.condition);
                    if (!allowedSizes.includes(teamSize)) {
                        return {
                            success: false,
                            message: `Team size ${teamSize} is not allowed for the team's condition. Allowed: ${allowedSizes.join(', ')}`
                        };
                    }
                    t.captainId = student.id;
                    t.maxSize = teamSize;
                    t.isConfigured = true;
                }

                // The TEACHER's roster outranks the first arrival's guess.
                //
                // maxSize is chosen by whichever student opens the app first,
                // from a picker whose first radio is the SMALLEST size ("3
                // Students" asymmetric, "2 (Dyad)" symmetric), and it can never
                // grow again. So a teenager tapping the first option locked a
                // rostered classmate out for the whole study and quietly turned
                // a four-role team into a three-role one — a different
                // experimental unit in a 2x2 design. Nothing surfaced it: the
                // hub card showed a green "Ready" beside a four-email roster,
                // the attention queue computes `missing` from maxSize so it
                // never raised the absent student, and the turn-balance
                // denominator followed maxSize too.
                //
                // A student the teacher PUT on the team is never refused for
                // that reason. Raising it here rather than at pick time is
                // deliberate: the hub assigns students one at a time and only
                // after they have logged in, so a partial roster at
                // first-arrival is the normal case — deriving capacity then
                // would latch the same lockout with no human in the loop. The raise
                // also heals late rostering, needs no new teacher UI, and
                // touches only keys the non-teacher rule already allows.
                let maxSize = t.maxSize || 4;
                const _mail = String(student.email || '').trim().toLowerCase();
                const _onRoster = Array.isArray(t.roster) && t.roster
                    .some((x) => String(x || '').trim().toLowerCase() === _mail);
                if (_onRoster && t.members.length >= maxSize && maxSize < 4) {
                    maxSize = Math.min(4, t.members.length + 1);
                    t.maxSize = maxSize;      // persisted by the tx.update below
                    t.isFull = false;
                }
                if (t.members.length >= maxSize) {
                    return { success: false, message: TM_T('team-code.err.full', 'The team is already full.') };
                }

                t.members = t.members.concat([{
                    id: student.id,
                    name: student.name,
                    email: student.email,
                    joinedAt: new Date().toISOString(),
                    role: null
                }]);
                if (t.members.length >= maxSize) t.isFull = true;

                // Exactly the membership keys a non-teacher may touch.
                tx.update(ref, {
                    members: JSON.parse(JSON.stringify(t.members)),
                    captainId: t.captainId || null,
                    maxSize: t.maxSize || null,
                    isConfigured: !!t.isConfigured,
                    isFull: !!t.isFull,
                    updatedAt: new Date().toISOString()
                });

                const isCaptain = t.captainId === student.id;
                return {
                    success: true,
                    team: t,
                    isCaptain,
                    message: isCaptain
                        ? `Team "${t.name}" created! You are the captain. Share code ${t.code} with your teammates.`
                        : `Successfully joined "${t.name}"! (${t.members.length}/${maxSize} members)`
                };
            });
        } catch (error) {
            // Only genuine unreachability justifies the LOCAL
            // fallback: joinTeam decides on the device's own copy of the team,
            // which may miss a teammate's join, and the size and the captain
            // are what the transaction exists to arbitrate. A transaction that
            // still failed on contention (aborted/failed-precondition after
            // the SDK's internal retries) means Firestore is healthy and
            // busy — surface a retryable failure; nobody's join is erased.
            const ecode = error && error.code;
            const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
            if (offline || ecode === 'unavailable' || ecode === 'deadline-exceeded') {
                console.warn('[TeamManager] Firestore unreachable — using local join:', error);
                return this.joinTeam(code, student, teamSize);
            }
            console.warn('[TeamManager] Transactional join failed:', error);
            return { success: false, message: TM_T('team-code.err.busy', 'Could not join just now — please try again.') };
        }

        if (result && result._fallback) {
            // The cloud doc is missing. A team the local device only ever
            // saw locally (offline teacher seeding) takes the designed local
            // fallback; but a team we just FETCHED from Firestore that has
            // no doc inside the transaction was deleted server-side —
            // reporting success from a local join would mint a membership
            // that exists nowhere but the local device (its follow-up sync write
            // rejects on the missing doc with only a console warning).
            if (!localTeam) {
                return { success: false, message: TM_T('team-code.err.gone', 'The team no longer exists — ask your teacher for a new code.') };
            }
            return this.joinTeam(code, student, teamSize);
        }

        if (result && result._staleCode) {
            // The doc id the cache resolved now belongs to a different
            // team (re-seed reclaimed the number). Evict the stale entry so
            // a retry resolves freshly by CODE — landing on the honest
            // "Invalid team code" (or the real team, if one carries it).
            // Outside the transaction body, which Firestore may retry.
            const stored = this.getStoredData();
            stored.teams = (stored.teams || []).filter(x => !(x && x.id === team.id));
            this.setStoredData(stored);
            return { success: false, message: TM_T('team-code.err.gone', 'The team no longer exists — ask your teacher for a new code.') };
        }

        // Mirror the committed cloud state into the local cache so the sync
        // readers (getTeamByCode / getStudentTeam / role coordination) agree
        // with what teammates see.
        if (result && result.team) {
            const stored = this.getStoredData();
            const idx = stored.teams.findIndex(x => x && x.id === result.team.id);
            if (idx !== -1) stored.teams[idx] = result.team; else stored.teams.push(result.team);
            this.setStoredData(stored);
        }
        return result;
    },

    /**
     * A student's transaction on the team's record, run again when a teammate
     * was faster. "Form teams" places a whole team at once, so its phones join
     * in the same second: the first join lands, and firestore.rules judge the
     * others' member lists, made from the older copy, against the new one and
     * refuse them before the version check. A transaction does not retry a
     * refusal, so it starts over here from a fresh copy, each phone after a
     * wait of its own. Four more tries: at most three teammates are ahead, and
     * the waits stay under the six seconds a paper student's page holds for
     * the join (app.js _routeToPaperLanding).
     * @private
     */
    async _runOnFreshTeam(db, body) {
        for (let left = 4, wait = 150; ; left--, wait *= 2) {
            try {
                return await db.runTransaction(body);
            } catch (error) {
                if (!error || error.code !== 'permission-denied' || left === 0) throw error;
                await new Promise((done) => setTimeout(done, wait + Math.random() * wait));
            }
        }
    },

    /**
     * Get allowed team sizes: 2, 3 or 4 in every condition.
     */
    getAllowedSizes(condition) {
        // Teams of two, three or four in every arm: four roles operate in
        // every team (TeamComposition.seatsFor), so a smaller team pairs
        // roles rather than dropping one, and the asymmetric arms no longer
        // refuse a team of two. The condition argument is kept for callers
        // that pass it; it no longer changes the answer.
        return [2, 3, 4];
    },

    /**
     * A size the teacher gave a team (createTeam's `size`), or null for none
     * or one outside the allowed sizes.
     */
    _formedSize(size) {
        const n = parseInt(size, 10);
        return this.getAllowedSizes().includes(n) ? n : null;
    },

    /**
     * Get size descriptions for UI
     */
    getSizeDescriptions(condition) {
        const allowedSizes = this.getAllowedSizes(condition);
        const descriptions = {
            4: {
                value: 4,
                label: '4 Students (Standard)',
                description: 'Each student assumes one distinct role: Navigator, Narrator, Recorder, Critic'
            },
            3: {
                value: 3,
                label: '3 Students',
                description: 'One student is Navigator + Narrator, the others Recorder and Critic. The pair moves to another student each week.'
            },
            2: {
                value: 2,
                label: '2 Students (Dyad)',
                description: 'One student is Navigator + Narrator, the other Recorder + Critic'
            }
        };

        return allowedSizes.map(size => descriptions[size]);
    },

    /**
     * Update a team in localStorage and sync to Firebase
     */
    // Student membership change (join / leave / size-set). Persists locally and
    // syncs ONLY the membership fields to Firebase — never the roster or other
    // teacher-owned fields — so it passes the non-teacher `teams` update rule.
    // (The only callers are joinTeam and leaveTeam, both student actions.)
    updateTeam(team, joined = null) {
        const stored = this.getStoredData();
        const index = stored.teams.findIndex(t => t.id === team.id);
        if (index !== -1) {
            stored.teams[index] = team;
            this.setStoredData(stored);
        }
        this.syncMembershipToFirebase(team, joined);
    },

    /**
     * Delete a team (teacher action)
     */
    deleteTeam(teamId) {
        const stored = this.getStoredData();
        const localTeam = stored.teams.find(t => t.id === teamId) || null;
        stored.teams = stored.teams.filter(t => t.id !== teamId);
        this.setStoredData(stored);
        // The cloud delete must not be fire-and-forget: a network blip would leave
        // the Firestore doc alive — students kept auto-placing onto a team
        // the hub showed gone, and the next cloud refresh resurrected the
        // card with no explanation. Return the promise so the confirm flow
        // can await it and tell the teacher the truth.
        //
        // The id is retired BEFORE the team doc goes, so a delete that lands
        // can never be left without its mark. A mark on a team whose delete
        // then fails costs nothing: a live team holds its number anyway.
        //
        // A student placed on it a moment ago counts too: their write lands
        // (or fails) first.
        return Promise.resolve(this._seatsWritten).catch(() => {})
            .then(() => this._retireTeamIdIfPlayed(teamId, localTeam))
            .then(() => this.deleteFromFirebase(teamId))
            .then((ok) => {
                // The rail reads the class's teams once a minute in a lesson,
                // here and on the live page. A read that came back before the
                // delete landed had put the team in the copy again.
                if (ok !== false) {
                    const now = this.getStoredData();
                    const left = now.teams.filter(t => t.id !== teamId);
                    if (left.length !== now.teams.length) this.setStoredData({ ...now, teams: left });
                }
                return ok;
            });
    },

    /**
     * Retire a team's T### in the registry when the team had members, so the
     * census (syncTeamCounterFromCloud) never mints it again — its events,
     * sessions and drafts outlive the team doc, still keyed on the id. Best
     * effort and never rejects: the failures left once a missing registry doc
     * is handled (offline, denied) fail the delete too, and refusing a delete
     * over a bookkeeping write would strand a team the teacher cannot remove.
     *
     * The local copy decides when it already shows members. Otherwise the
     * cloud doc is read fresh, because the hub has no live listener on teams:
     * students who joined from their own phones after the browser last
     * hydrated are only there.
     * @returns {Promise<boolean>} true when the id was retired
     */
    async _retireTeamIdIfPlayed(teamId, localTeam) {
        const P = window.PseudonymisedIds;
        if (!P || typeof P.retireTeamId !== 'function') return false;
        if (!/^T\d{3,}$/.test(teamId || '')) return false;   // only T### ids come from the counter
        const db = this._getDb();
        if (!db) return false;   // local-only mode: no registry, no census to fool
        try {
            if (!this._teamHadMembers(localTeam)) {
                const snap = await db.collection('teams').doc(teamId).get();
                if (!(snap && snap.exists && this._teamHadMembers(snap.data()))) return false;
            }
            return await P.retireTeamId(teamId);
        } catch (error) {
            console.warn('[TeamManager] Could not check whether team ' + teamId +
                ' had members; its id stays reclaimable:', error);
            return false;
        }
    },

    /**
     * Did any student ever sit on the team, as far as its record shows?
     * Decides whether deleting the team retires its T### or leaves it free
     * for the census to reclaim (setup churn: teams created and deleted
     * before anyone was placed, the case the reclaim exists for).
     *
     * The record keeps three traces of students, and any one is enough:
     *   - members[]: the seats claimed by the students' own devices
     *     (joinTeamTransactional) — the joined devices, which key their
     *     events, sessions and drafts on the team's id;
     *   - captainId: the first joiner, set in the same write, for a copy
     *     whose members[] lags;
     *   - roster[]: the emails the teacher placed. A rostered device binds to
     *     the team on placement — a paper-arm student records the team's
     *     condition against the id (ConditionSystem.setCondition) and goes to
     *     their profile whether or not the best-effort membership write lands
     *     — and a student who leaves from their own device (leaveTeam) keeps
     *     their roster entry.
     *
     * Not visible here: a team whose joined students were all removed
     * through the hub before it was deleted, because stripMemberFromTeamCloud
     * takes the roster entry and the seat together. That strip retires the
     * id itself when it frees a seat, so the id is already marked by then.
     */
    _teamHadMembers(team) {
        if (!team) return false;
        // The teacher's mark (FORMED_BY_TEACHER) is no student's trace.
        return (Array.isArray(team.members) && team.members.length > 0)
            || (!!team.captainId && team.captainId !== this.FORMED_BY_TEACHER)
            || (Array.isArray(team.roster) && team.roster.length > 0);
    },

    /**
     * Get student's current team
     */
    getStudentTeam(studentId) {
        const stored = this.getStoredData();
        return stored.teams.find(t => t.members.some(m => m.id === studentId));
    },

    /**
     * Leave a team (student action)
     */
    leaveTeam(teamId, studentId) {
        const team = this.getTeamById(teamId);
        if (!team) return { success: false, message: 'Team not found' };

        const memberIndex = team.members.findIndex(m => m.id === studentId);
        if (memberIndex === -1) {
            return { success: false, message: 'You are not in the team' };
        }

        // Remove member
        team.members.splice(memberIndex, 1);

        // If captain left, assign new captain
        if (team.captainId === studentId && team.members.length > 0) {
            team.captainId = team.members[0].id;
        }

        // Update full status
        if (team.maxSize && team.members.length < team.maxSize) {
            team.isFull = false;
        }

        // If no members left, reset configuration. A team the teacher formed
        // keeps the teacher's size, so its next first student is not asked
        // for one either (FORMED_BY_TEACHER).
        if (team.members.length === 0 && team.captainId !== this.FORMED_BY_TEACHER) {
            team.isConfigured = false;
            team.maxSize = null;
            team.captainId = null;
        }

        this.updateTeam(team);
        return { success: true, message: 'Left the team successfully' };
    },

    /**
     * Get team statistics for teacher dashboard
     */
    getTeamStats(classId = null) {
        const teams = this.getAllTeams(classId);

        return {
            total: teams.length,
            configured: teams.filter(t => t.isConfigured).length,
            full: teams.filter(t => t.isFull).length,
            empty: teams.filter(t => t.members.length === 0).length,
            partial: teams.filter(t => t.isConfigured && !t.isFull && t.members.length > 0).length,
            totalStudents: teams.reduce((sum, t) => sum + t.members.length, 0),
            bySize: {
                size2: teams.filter(t => t.maxSize === 2).length,
                size3: teams.filter(t => t.maxSize === 3).length,
                size4: teams.filter(t => t.maxSize === 4).length
            }
        };
    },

    // ========================================
    // STORAGE HELPERS
    // ========================================

    getStoredData() {
        try {
            const data = localStorage.getItem(this.STORAGE_KEY);
            return data ? JSON.parse(data) : { teams: [] };
        } catch (error) {
            console.error('[TeamManager] Error reading storage:', error);
            return { teams: [] };
        }
    },

    setStoredData(data) {
        try {
            // A student's device keeps no classmate's address. The teacher's
            // copy stays whole on the hub (currentTeacher) and on the live
            // lesson page (MARSVET_TEACHER_SCOPE), which share this storage.
            const teacher = window.currentTeacher || window.MARSVET_TEACHER_SCOPE;
            if (!(teacher && teacher.uid)) {
                data = { ...data, teams: data.teams.map(team => {
                    if (!team) return team;
                    const { roster, ...copy } = team;
                    if (Array.isArray(roster)) copy.teamRosterSize = roster.length;
                    if (Array.isArray(copy.members)) {
                        copy.members = copy.members.map(m => {
                            if (!m) return m;
                            const { email, ...member } = m;
                            return member;
                        });
                    }
                    return copy;
                }) };
            }
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
        } catch (error) {
            console.error('[TeamManager] Error writing storage:', error);
        }
    },

    // ========================================
    // FIREBASE SYNC
    // ========================================

    /**
     * Get the Firestore database reference.
     * Works with both hub.html (window.db not set, but firebase.firestore() available)
     * and the student app (where firebase-service.js may set window.db).
     */
    _getDb() {
        if (window.db) return window.db;
        try {
            if (window.firebase && firebase.apps.length) {
                return firebase.firestore();
            }
        } catch (e) { /* ignore */ }
        return null;
    },

    /**
     * The signed-in teacher's Firebase uid, or null.
     *
     * Team ownership. Class pseudo-ids are minted from a DEVICE-LOCAL
     * counter, so two teachers' first classes are both C01 and every
     * sandbox is C00. A classId-only query therefore hydrated a
     * colleague's teams into the current hub, where rename / roster assignment /
     * Delete All then operated on their documents. Teams now carry the
     * owning uid in `createdBy`, which both the hydration filter and
     * firestore.rules key on. Students never have a teacher uid, so the lookup
     * returns null for them and the student write path is unaffected.
     */
    /**
     * Give a team that has no real owner (createdBy missing or the legacy
     * 'teacher') to the signed-in, non-anonymous account, in the cache too.
     * Returns true when it did.
     */
    _claimUnownedTeam(team) {
        if (!team || (team.createdBy && team.createdBy !== 'teacher')) return false;
        let user = null;
        try {
            user = (window.firebase && firebase.auth && firebase.apps && firebase.apps.length)
                ? firebase.auth().currentUser : null;
        } catch (e) { user = null; }
        if (!user || !user.uid || user.isAnonymous) return false;
        team.createdBy = user.uid;
        try {
            const stored = this.getStoredData();
            const local = (stored.teams || []).find((t) => t && t.id === team.id);
            if (local && (!local.createdBy || local.createdBy === 'teacher')) {
                local.createdBy = user.uid;
                this.setStoredData(stored);
            }
        } catch (e) { /* the cloud copy is the one the rules read */ }
        return true;
    },

    _currentTeacherUid() {
        try {
            const u = (window.firebase && firebase.auth && firebase.apps && firebase.apps.length)
                ? firebase.auth().currentUser : null;
            return (u && u.uid) ? u.uid : null;
        } catch (e) { return null; }
    },

    /**
     * The teams the signed-in teacher may read: their own, and legacy
     * unowned ones (createdBy 'teacher'). firestore.rules refuse a teacher's
     * teams list that does not filter on createdBy (a team holds its
     * students' names and e-mails), so each teacher-side query runs once per
     * owner value and the results are merged by id. `refine(query)` adds the
     * caller's own filters. Signed out there is nothing a teacher may read.
     * `getOptions` goes to each get(), e.g. { source: 'server' } for a check
     * that must not be answered from the offline cache.
     * @returns {Promise<Array>} query document snapshots
     */
    async _ownedTeamDocs(db, refine, getOptions) {
        const uid = this._currentTeacherUid();
        if (!db) return [];
        // Signed out (auth not restored yet) a teacher may read nothing.
        // Refuse the way the rules would, rather than answer "no teams":
        // a caller that replaces its cache with the answer must keep it.
        if (!uid) throw Object.assign(new Error('not signed in as a teacher'), { code: 'permission-denied' });
        const run = (owner) => {
            const q = db.collection('teams').where('createdBy', '==', owner);
            const ref = refine ? refine(q) : q;
            return getOptions ? ref.get(getOptions) : ref.get();
        };
        const [mine, legacy] = await Promise.all([
            run(uid),
            // Legacy docs are a bonus: a failure there must not hide the
            // teacher's own teams.
            run('teacher').catch(() => ({ docs: [] })),
        ]);
        const byId = new Map();
        for (const d of [...((mine && mine.docs) || []), ...((legacy && legacy.docs) || [])]) byId.set(d.id, d);
        return [...byId.values()];
    },

    /**
     * Sync a single team to Firebase Firestore.
     * @returns {Promise<boolean>} true when the cloud write landed, false when
     *   it was skipped (no Firestore) or denied/failed — callers that promise
     *   the student's device will see the change (roster assignment) must
     *   check the result instead of assuming the write happened.
     */
    async syncToFirebase(team, creating = false) {
        const db = this._getDb();
        if (!db) return false;

        // The teams collection requires auth to write. Ensure an anonymous
        // session first, otherwise the write is denied (and we keep the local copy).
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }

        // The owner, stamped now on a team an older build cached without one
        // (the legacy 'teacher', which every teacher can read, students'
        // names and e-mails included). Only by a real account: never an
        // anonymous session, and never over a uid already there.
        // firestore.rules let the teacher whose class the team is in take it.
        this._claimUnownedTeam(team);

        try {
            if (creating) {
                for (;;) {
                    const ref = db.collection('teams').doc(team.id);
                    const saved = await db.runTransaction(async tx => {
                        try {
                            // Its own code there: this very team, saved by a
                            // write whose answer got lost.
                            const there = await tx.get(ref);
                            if (there.exists) return there.data?.().code === team.code;
                        } catch (err) {
                            if (err.code === 'permission-denied') return false;
                            throw err;
                        }
                        tx.set(ref, JSON.parse(JSON.stringify(team)));
                        return true;
                    });
                    if (saved) return true;
                    const stored = this.getStoredData();
                    const cached = stored.teams.find(t => t.id === team.id && t.code === team.code);
                    if (!cached) return false;
                    const next = window.PseudonymisedIds && window.PseudonymisedIds.mintTeamId(team.classId);
                    if (!next) return false;
                    cached.id = team.id = next;
                    this.setStoredData(stored);
                }
            }
            // Use a sanitized copy (Firestore doesn't like undefined values)
            const data = JSON.parse(JSON.stringify(team));
            await db.collection('teams').doc(team.id).set(data, { merge: true });
            return true;
        } catch (error) {
            console.warn('[TeamManager] Firebase sync failed:', error);
            return false;
        }
    },

    /**
     * Student-side write: persist ONLY the membership-related fields of a team.
     *
     * The full-document sync above is a teacher operation (create / roster /
     * config). A student joining or leaving must not be able to touch the
     * roster (the auto-placement trust anchor), code, classId, name, condition
     * or isActive — so the firestore.rules `teams` update rule restricts a
     * non-teacher to exactly the membership keys, and the writer sends exactly
     * the same keys (an `update`, not a full `set`, so no other field is rewritten).
     */
    /**
     * Teacher-side counterpart to syncMembershipToFirebase.
     *
     * syncToFirebase writes the WHOLE local team object with
     * set(data, { merge: true }). Firestore merges maps but REPLACES array
     * fields, so that write would carry the teacher's stale `members` — hydrated
     * once per hub load and latched by window.__mcTeamsHydrated — straight
     * over whatever students had since written from their own phones. Adding
     * one roster email, or changing a class condition, would silently delete every
     * student who had joined in the meantime, along with `captainId`.
     *
     * The student side already avoids the mirror-image bug by updating only
     * its own fields. The method is the reciprocal guard: teacher edits write ONLY
     * roster/condition/name-shaped fields and never `members`, `captainId`,
     * `maxSize` or `isFull`.
     *
     * update() rather than set() is deliberate, matching
     * syncMembershipToFirebase: the doc already exists (a teacher created it),
     * so the method must never create a team and never resurrect one that was
     * deleted server-side. If the doc is missing the update rejects, and the
     * caller keeps its local copy exactly as syncToFirebase would.
     */
    /**
     * The sandbox/class heals change only classId and condition, so
     * their sync carries exactly those. They must not go through
     * syncToFirebase, a whole-document merge set() that would carry the
     * browser's cached members and roster over the cloud copy, so a stale localStorage relic on a teacher device could
     * drop students who had joined the team since. update(), never set: a
     * heal must not create or resurrect a team either.
     */
    async syncHealFieldsToFirebase(team) {
        const db = this._getDb();
        if (!db) return false;
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }
        try {
            const payload = { updatedAt: new Date().toISOString() };
            if (team.classId !== undefined) payload.classId = team.classId;
            if (team.condition !== undefined) payload.condition = team.condition;
            await db.collection('teams').doc(team.id).update(payload);
            return true;
        } catch (error) {
            console.warn('[TeamManager] Heal field sync failed:', error);
            return false;
        }
    },

    /**
     * Write a roster removal as a DELTA, never as the whole array. (An
     * addition is one too, in the transaction that counts the seats:
     * _writeSeats.)
     *
     * addToRoster / removeFromRoster mutate the browser's cached copy of the
     * team and then handing the entire cached `roster` to
     * syncTeacherFieldsToFirebase would overwrite the cloud array with it.
     * Field scoping keeps a stale `members[]` from clobbering students who
     * joined from their own phones; the same argument applies to `roster[]`.
     *
     * The case that makes it more than a lost-update bug: the erasure cascade
     * strips a leaver's address out of `teams.roster` server-side
     * (process-deletion-requests.mjs redactTeams). A teacher whose hub has been
     * open since before that ran still holds the pre-erasure array, so the very
     * next roster edit — on any team, for any student — would write the erased
     * address back into Firestore.
     *
     * arrayUnion / arrayRemove touch only the one entry that actually changed,
     * so nothing the browser never knew about can be resurrected or dropped,
     * and two teachers editing different students on one team no longer race.
     * Demo mode materialises both sentinels (js/demo-mode.js), so the shopfront
     * journeys keep working.
     */
    async syncRosterRemovalToFirebase(team, email) {
        const db = this._getDb();
        if (!db) return false;
        const fv = window.firebase && window.firebase.firestore
            && window.firebase.firestore.FieldValue;
        // No FieldValue (an unexpected SDK shape) — fall back to the whole-array
        // write rather than silently not syncing the teacher's edit at all.
        if (!fv || !fv.arrayRemove) {
            return this.syncTeacherFieldsToFirebase(team);
        }
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }
        try {
            await db.collection('teams').doc(team.id).update({
                roster: fv.arrayRemove(email),
                updatedAt: new Date().toISOString()
            });
            return true;
        } catch (error) {
            console.warn('[TeamManager] Roster delta sync failed:', error);
            return false;
        }
    },

    async syncTeacherFieldsToFirebase(team) {
        const db = this._getDb();
        if (!db) return false;
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }
        try {
            const payload = {
                roster: JSON.parse(JSON.stringify(team.roster || [])),
                updatedAt: new Date().toISOString()
            };
            // A copy stored without its roster (setStoredData) does not know
            // who is on the team: [] would take every student out of it.
            if (!Array.isArray(team.roster)) delete payload.roster;
            // Only send the fields the edit actually owns. `condition` is
            // undefined on a pure roster edit and Firestore rejects undefined,
            // so it is added conditionally rather than nulled — a null would
            // wipe the class condition from a roster change.
            if (team.condition !== undefined) payload.condition = team.condition;
            if (team.name !== undefined) payload.name = team.name;
            await db.collection('teams').doc(team.id).update(payload);
            return true;
        } catch (error) {
            console.warn('[TeamManager] Teacher field sync failed:', error);
            return false;
        }
    },

    async syncMembershipToFirebase(team, joined = null) {
        const db = this._getDb();
        if (!db) return;
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }
        try {
            const payload = {
                members: JSON.parse(JSON.stringify(team.members || [])),
                captainId: team.captainId || null,
                maxSize: team.maxSize || null,
                isConfigured: !!team.isConfigured,
                isFull: !!team.isFull,
                updatedAt: new Date().toISOString()
            };
            // A join adds the student's own entry and no more. A student's
            // device keeps no teammate's address (setStoredData), so its list
            // is not the record's, and the rules refuse a join that changes
            // another entry. The team's settings are the first student's.
            const fv = window.firebase && window.firebase.firestore
                && window.firebase.firestore.FieldValue;
            if (joined && fv && fv.arrayUnion) {
                payload.members = fv.arrayUnion(JSON.parse(JSON.stringify(joined)));
                delete payload.isFull;
                if (team.captainId !== joined.id) {
                    ['captainId', 'maxSize', 'isConfigured'].forEach((k) => delete payload[k]);
                }
            }
            // update() (not set) — the team doc already exists (a teacher created
            // it); the update never creates a team and never rewrites another field.
            await db.collection('teams').doc(team.id).update(payload);
        } catch (error) {
            // A teammate was first after all and set the size: this student
            // joins as a member.
            if (joined && team.captainId === joined.id && error && error.code === 'permission-denied') {
                return this.syncMembershipToFirebase({ ...team, captainId: null }, joined);
            }
            console.warn('[TeamManager] Membership sync failed:', error);
        }
    },

    /**
     * Delete a team from Firebase
     */
    async deleteFromFirebase(teamId) {
        const db = this._getDb();
        // Local-only mode: the team never existed in the cloud, so there is
        // nothing to orphan — deleting the local copy IS the whole job.
        if (!db) return true;

        try {
            // The team's role claims go with it.
            //
            // T### ids are RECLAIMED: syncTeamCounterFromCloud lowers the
            // counter to the highest team that exists or was retired, so after
            // Delete All + Create Teams a new team is minted onto a dead team's
            // id — one that never had members, or whose students were all
            // removed through the hub before the delete (_teamHadMembers).
            // Its roleRotationHistory docs were left behind, and app.js binds
            // the claims listener by `{teamId}_w{week}` — so the new team
            // inherited a stranger's claims. roleState returns 'taken' for any
            // claim that is not yours and, unlike the rotation marks, teammate
            // claims have NO safety valve: with four ghost claims every option
            // in the picker is disabled and Start never enables. The team
            // cannot start the lesson at all, and nothing on screen explains
            // why. (The file already knows ids come back — the note on the
            // team doc says so — but that guard protected only the team doc.)
            //
            // Best effort, so a failure here leaves stale claims, never an
            // undeleted team. And BEFORE the team delete: firestore.rules let a
            // teacher reach a team's claims through the team's owner
            // (teacherOwnsTeam), which a deleted T### team no longer has, so
            // the cleanup run after the delete was refused.
            try {
                const claims = await db.collection('roleRotationHistory')
                    .where('teamId', '==', teamId).get();
                await Promise.all(claims.docs.map((d) => d.ref.delete()));
            } catch (claimErr) {
                console.warn('[TeamManager] role-claim cleanup failed for deleted team:',
                    teamId, claimErr);
            }
            await db.collection('teams').doc(teamId).delete();
            // Its T### leaves the registry too, unless it was retired (the
            // team had members, whose data still keys on it). The census
            // counts the registry, so an id left there could never be
            // reclaimed. Best effort: a failure keeps the number burned, the
            // safe direction.
            if (/^T\d{3,}$/.test(teamId || '')) {
                try {
                    const reg = db.collection('pseudonymised_ids').doc('team_' + teamId);
                    const regSnap = await reg.get();
                    if (regSnap.exists && (regSnap.data() || {}).retired !== true) await reg.delete();
                } catch (regErr) {
                    console.warn('[TeamManager] could not free the id of deleted team', teamId, regErr);
                }
            }
            return true;
        } catch (error) {
            console.warn('[TeamManager] Firebase delete failed:', error);
            return false;
        }
    },

    /**
     * Fetch a team from Firebase by its code.
     * Used when a student enters a code that isn't in their localStorage
     * (i.e., the team was created on the teacher's device).
     */
    async fetchTeamFromFirebase(code) {
        const db = this._getDb();
        if (!db) return null;

        try {
            const snapshot = await db.collection('teams')
                .where('code', '==', code.toUpperCase())
                .where('isActive', '==', true)
                .limit(1)
                .get();

            if (snapshot.empty) return null;

            const team = snapshot.docs[0].data();

            // Cache locally
            const stored = this.getStoredData();
            if (!stored.teams.some(t => t.id === team.id)) {
                stored.teams.push(team);
                this.setStoredData(stored);
            }

            return team;
        } catch (error) {
            console.warn('[TeamManager] Firebase fetch failed:', error);
            return null;
        }
    },

    /**
     * Highest numeric suffix of any spec-format (T###) team id in the list.
     * Used to keep the device-local mint counter ahead of the cloud state.
     * @param {Array<Object>} teams
     * @returns {number} 0 when no spec-format ids are present
     */
    _maxSpecTeamNum(teams) {
        let max = 0;
        (teams || []).forEach(t => {
            const m = /^T(\d{3,})$/.exec((t && t.id) || '');
            if (m) {
                const n = parseInt(m[1], 10);
                if (n > max) max = n;
            }
        });
        return max;
    },

    /**
     * Teacher-side hydration: make the CLOUD authoritative for one class.
     * Replaces the local cache of the class's teams with the Firestore
     * state — teams created on another device appear, teams deleted on
     * another device disappear (loadTeamsFromFirebase below is merge-only
     * and skips empty snapshots, so it can neither remove stale local teams
     * nor represent a legitimately emptied class). Also advances the T###
     * mint counter past everything seen, so a subsequent create on the
     * device can never re-mint (and overwrite) an existing cloud id.
     *
     * Local state is kept untouched when the query fails (offline, rules).
     *
     * @param {string} classId - spec-format class id (C##)
     * @returns {Promise<{ok: boolean, teams: Array<Object>}>} ok=true when
     *   the cloud read landed; teams = the class's teams after the refresh.
     */
    async refreshClassTeamsFromCloud(classId) {
        if (!classId) return { ok: false, teams: [] };
        const db = this._getDb();
        if (!db) return { ok: false, teams: this.getAllTeams(classId) };

        try {
            // Owner-scoped in the query (firestore.rules), and still filtered
            // below: the predicate is the one the dashboard and the
            // leaderboard apply too.
            // An empty offline query cannot replace the roster or tell Start there are no teams.
            const snapshot = { docs: await this._ownedTeamDocs(db, (q) => q.where('classId', '==', classId), { source: 'server' }) };
            // Keep only teams the SIGNED-IN teacher owns (or legacy/unowned
            // docs). Class pseudo-ids are device-local and collide across
            // teachers (C01 for everyone's first class; C00 for every
            // sandbox), so an unfiltered classId query hydrated a
            // colleague's teams into the current hub — where rename, roster
            // assignment and Delete All then operated on their docs. The
            // query is owner-scoped now (the rules require it); the filter
            // stays as the same predicate the dashboard and leaderboard apply.
            const _uid = TeamManager._currentTeacherUid();
            const cloudTeams = snapshot.docs.map(doc => doc.data())
                .filter((t) => {
                    if (!_uid) return true;                       // signed out — no basis to filter
                    const owner = t && t.createdBy;
                    return !owner || owner === 'teacher' || owner === _uid;
                });

            // A team with NO owner field at all (written before owner
            // stamping) cannot be found by an owner-scoped query, so the
            // refresh below would drop it from the cache. Keep the ones this
            // device already knows: read each by id (the rules allow it for an
            // unowned team) and give it to the signed-in teacher, whose
            // device made it; only without one, the legacy 'teacher', so that
            // every teacher's next query still finds it.
            const known = new Set(cloudTeams.map((t) => t && t.id));
            const unowned = (this.getStoredData().teams || []).filter((t) =>
                t && t.classId === classId && t.id && !known.has(t.id) && !t.createdBy);
            for (const local of unowned) {
                try {
                    const ref = db.collection('teams').doc(local.id);
                    const snap = await ref.get();
                    if (!snap.exists) continue;                   // deleted elsewhere: let it go
                    const team = snap.data() || {};
                    if (team.createdBy) continue;                 // someone else's now: not ours to keep
                    const owner = (_uid && !(firebase.auth().currentUser || {}).isAnonymous) ? _uid : 'teacher';
                    await ref.update({ createdBy: owner }).catch(() => {});
                    cloudTeams.push({ ...team, createdBy: owner });
                } catch (e) {
                    cloudTeams.push(local);                       // unreadable right now: keep what we had
                }
            }

            const stored = this.getStoredData();
            stored.teams = (stored.teams || [])
                .filter(t => !(t && t.classId === classId))
                .concat(cloudTeams);
            this.setStoredData(stored);

            if (window.PseudonymisedIds &&
                typeof window.PseudonymisedIds.bumpTeamCounterTo === 'function') {
                const maxNum = this._maxSpecTeamNum(stored.teams);
                if (maxNum > 0) window.PseudonymisedIds.bumpTeamCounterTo(maxNum + 1);
            }

            return { ok: true, teams: cloudTeams };
        } catch (error) {
            console.warn('[TeamManager] Cloud team refresh failed:', error);
            return { ok: false, teams: this.getAllTeams(classId) };
        }
    },

    /**
     * Advance the device-local T### mint counter past every team id that
     * exists ANYWHERE in Firestore (all classes — team ids are global).
     * Called by the teacher UI right before creating teams so a fresh
     * device can never mint an id that would overwrite a cloud team of
     * another class it hasn't hydrated. Teacher-only read (rules).
     *
     * @returns {Promise<boolean>} true when the cloud read landed
     */
    async syncTeamCounterFromCloud() {
        const db = this._getDb();
        if (!db) return false;
        try {
            // The census does not read the teams themselves: reading the
            // WHOLE collection would let every teacher read every
            // team (names, rosters, e-mails). It counts what holds a
            // number without reading a team's contents:
            //   - the T### registry, pseudonymised_ids/team_T### (opaque by
            //     rule): every minted id writes one, and deleting a team that
            //     never played removes it again (deleteFromFirebase), so the
            //     registry is the live teams plus the retired ids;
            //   - the teacher's own and legacy teams, the reads they may make,
            //     which also cover an id whose registry write was lost.
            const [registry, ownDocs] = await Promise.all([
                db.collection('pseudonymised_ids').where('entityType', '==', 'team').get(),
                this._ownedTeamDocs(db),
            ]);
            let max = 0;
            ownDocs.forEach(doc => {
                const m = /^T(\d{3,})$/.exec(doc.id || '');
                if (m) max = Math.max(max, parseInt(m[1], 10));
            });
            // The registry has entries that outlived their team: before
            // deletes pruned it, every id ever minted kept its doc, and counted
            // as-is they would pin the counter near the cap. So walk it from
            // the TOP. An id whose team doc is gone and that was never retired
            // is dead: prune it and keep going. The first id that is retired,
            // or whose team still exists (or is a colleague's, which the rules
            // refuse to show), is the registry's max. A get of a missing team
            // is allowed and reveals nothing; usually the walk stops at once.
            const entries = registry.docs.map((doc) => {
                const m = /^team_T(\d{3,})$/.exec(doc.id || '');
                return m ? { n: parseInt(m[1], 10), doc } : null;
            }).filter(Boolean).sort((a, b) => b.n - a.n);
            for (const { n, doc } of entries) {
                if (n <= max) break;                          // own teams already count higher
                if ((doc.data() || {}).retired === true) { max = n; break; }
                let live = true;
                try {
                    const team = await db.collection('teams').doc(doc.id.slice('team_'.length)).get();
                    live = !!(team && team.exists);
                } catch (e) {
                    live = true;                              // refused: a colleague's team
                }
                if (live) { max = n; break; }
                try { await doc.ref.delete(); } catch (e) { /* a lingering doc is harmless */ }
            }
            // RECLAIM, not just advance. The registry, walked as above, gives
            // the highest id that is live or retired, and with the local store
            // that is everything that holds a number; any number above that max
            // is genuinely free. bumpTeamCounterTo only ever raised, so each
            // Create/Delete-All cycle burned numbers permanently and a device
            // used for setup churn eventually ran out of T### ids altogether.
            //
            // Local teams are folded in because a team created offline has no
            // cloud doc yet — lowering past it would re-mint its id and
            // syncToFirebase's set() would silently overwrite it, which is the
            // collision the monotonic bump was added to prevent. Reclaiming is
            // safe only because BOTH sides are counted here.
            const localMax = this._maxSpecTeamNum(this.getAllTeams());
            // A RETIRED number counts as live too: deleteTeam retires the id
            // of a team that had members, whose events, sessions and drafts
            // are still keyed on it, so handing it to a new team would merge
            // two groups in every export. Only the retired docs are counted,
            // not the whole registry, so the ids of teams that never played
            // are still reclaimed. null means the registry could not be
            // read: without the floor the pass may only raise the counter.
            const retiredMax = (window.PseudonymisedIds &&
                typeof window.PseudonymisedIds.highestRetiredTeamNum === 'function')
                ? await window.PseudonymisedIds.highestRetiredTeamNum() : null;
            const liveMax = Math.max(max, localMax, retiredMax || 0);
            if (retiredMax !== null && window.PseudonymisedIds &&
                typeof window.PseudonymisedIds.setTeamCounterFromLiveSet === 'function') {
                window.PseudonymisedIds.setTeamCounterFromLiveSet(liveMax + 1);
            } else if (liveMax > 0 && window.PseudonymisedIds &&
                typeof window.PseudonymisedIds.bumpTeamCounterTo === 'function') {
                window.PseudonymisedIds.bumpTeamCounterTo(liveMax + 1);
            }
            return true;
        } catch (error) {
            console.warn('[TeamManager] Cloud team-counter sync failed:', error);
            return false;
        }
    },

    /**
     * Merge active teams from Firebase into localStorage.
     *
     * No caller in the app: teacher hydration goes through
     * refreshClassTeamsFromCloud above, which makes the cloud authoritative
     * for a class. The method is merge-only (it can neither remove a stale local
     * team nor represent an emptied class) and is kept as API. It applies
     * the same owner filter as its sibling — class pseudo-ids collide
     * across teachers, so an unfiltered classId query would hydrate a
     * colleague's teams.
     */
    async loadTeamsFromFirebase(classId) {
        const db = this._getDb();
        if (!db) return;

        try {
            const snapshot = { docs: await this._ownedTeamDocs(db, (q) => {
                q = q.where('isActive', '==', true);
                return classId ? q.where('classId', '==', classId) : q;
            }) };

            if (snapshot.docs.length === 0) return;

            // Keep only teams the SIGNED-IN teacher owns (or legacy/unowned docs);
            // signed out there is no basis to filter. Same rule as
            // refreshClassTeamsFromCloud.
            const _uid = TeamManager._currentTeacherUid();
            const stored = this.getStoredData();
            let merged = 0;
            snapshot.docs.forEach(doc => {
                const team = doc.data();
                const owner = team && team.createdBy;
                if (_uid && owner && owner !== 'teacher' && owner !== _uid) return;
                merged++;
                const idx = stored.teams.findIndex(t => t.id === team.id);
                if (idx !== -1) {
                    stored.teams[idx] = team; // Update existing
                } else {
                    stored.teams.push(team); // Add new
                }
            });
            this.setStoredData(stored);
            // Counts what was merged, not the snapshot: the owner filter above
            // skips a colleague's teams and they must not be reported as loaded.
        } catch (error) {
            console.warn('[TeamManager] Firebase load failed:', error);
        }
    },

    /**
     * Clear all teams (admin/testing)
     */
    clearAllTeams() {
        localStorage.removeItem(this.STORAGE_KEY);
    }
};

// Make available globally
window.TeamManager = TeamManager;
