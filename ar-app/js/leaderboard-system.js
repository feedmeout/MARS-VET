/**
 * MARS-VET Team-Based Collaborative Leaderboard System
 * Vanilla JavaScript implementation for integration with ar-app
 *
 * Follows "coopetition" principle: intra-group cooperation + inter-group competition
 * Students see only the two teams adjacent to their own (±1), pseudonymised
 * Teachers get full analytics dashboard
 */

const LeaderboardSystem = {
    // Configuration
    STORAGE_KEY: 'marsvet_leaderboard',

    // Scoring weights per MARS-VET Implementation Guide
    // Uses only the 6 core LA metrics
    //
    // `default` is the study's formula. It is what a class that never
    // touches the setting scores with, and what every team with a research
    // arm scores with whatever its class chose (_presetForSession). The other
    // two are the per-class choices of the hub's Settings row "Leaderboard
    // scoring", stored as teacherClasses/{uid}.classes[i].leaderboardWeights
    // (firestore.rules accepts exactly the three ids). In every preset the
    // three weights add up to 0.85 and the bonus is 15, so each scores out of
    // the same 100 and the student's "+15" chip stays true. A new preset is
    // one line here, in the rules list, in the hub's option list and in the
    // ids app.js caches (_applyClassSettings).
    WEIGHT_PRESETS: Object.freeze({
        default: Object.freeze({
            wordCount: 0.35,        // Normalized word_count (20-150)
            turnBalance: 0.25,      // turn_balance (0.5-1.0)
            infoSharing: 0.25,      // info_sharing_events (0-8)
            consensusBonus: 15      // Fixed bonus if consensus_reached
        }),
        writing: Object.freeze({ wordCount: 0.45, turnBalance: 0.20, infoSharing: 0.20, consensusBonus: 15 }),
        collaboration: Object.freeze({ wordCount: 0.25, turnBalance: 0.30, infoSharing: 0.30, consensusBonus: 15 })
    }),

    // The study's default weights: the same object as WEIGHT_PRESETS.default.
    get METRICS_WEIGHTS() {
        return this.WEIGHT_PRESETS.default;
    },

    // Where app.js caches the matched class's preset id for pages that score
    // without the class record (student-progress.html). See resolveClassPreset.
    WEIGHTS_STORAGE_KEY: 'marsvet-leaderboard-weights',

    // Anonymous team names for student view
    ANONYMOUS_NAMES: [
        'Team Alpha', 'Team Beta', 'Team Gamma', 'Team Delta',
        'Team Epsilon', 'Team Zeta', 'Team Eta', 'Team Theta',
        'Team Iota', 'Team Kappa', 'Team Lambda', 'Team Mu'
    ],

    // Achievement definitions - updated for 6 core LA metrics
    ACHIEVEMENTS: {
        balanced_team: {
            id: 'balanced_team',
            name: 'Balanced Team',
            description: 'Team achieved high turn balance (>0.8)',
            icon: '<span class="micon micon-scale" aria-hidden="true"></span>',
            condition: (metrics) => (metrics.turnBalance || 0) >= 0.8
        },
        vocabulary_champions: {
            id: 'vocabulary_champions',
            name: 'Vocabulary Champions',
            description: 'Professional vocabulary ratio >25%',
            icon: '<span class="micon micon-book-open-text" aria-hidden="true"></span>',
            condition: (metrics) => (metrics.professionalVocabRatio || 0) >= 0.25
        },
        consensus_builders: {
            id: 'consensus_builders',
            name: 'Consensus Builders',
            description: 'Team achieved consensus on decisions',
            icon: '<span class="micon micon-handshake" aria-hidden="true"></span>',
            condition: (metrics) => metrics.consensusReached === true
        },
        improvement_stars: {
            id: 'improvement_stars',
            name: 'Improvement Stars',
            description: 'Team progress improved by >15%',
            icon: '<span class="micon micon-star" aria-hidden="true"></span>',
            condition: (metrics) => (metrics.progressDelta || 0) >= 15
        },
        sharing_champions: {
            id: 'sharing_champions',
            name: 'Sharing Champions',
            description: 'Team shared information 6+ times',
            icon: '<span class="micon micon-link" aria-hidden="true"></span>',
            condition: (metrics) => (metrics.infoSharingEvents || 0) >= 6
        },
        prolific_writers: {
            id: 'prolific_writers',
            name: 'Prolific Writers',
            description: 'Team wrote 100+ words in a station',
            icon: '<span class="micon micon-square-pen" aria-hidden="true"></span>',
            condition: (metrics) => (metrics.wordCount || 0) >= 100
        },
        first_session: {
            id: 'first_session',
            name: 'First Steps',
            description: 'Completed your first collaborative session',
            icon: '<span class="micon micon-target" aria-hidden="true"></span>',
            condition: (metrics) => metrics.sessionId >= 1
        },
        three_sessions: {
            id: 'three_sessions',
            name: 'Consistent Learners',
            description: 'Completed 3 sessions with score >70%',
            icon: '<span class="micon micon-chart-column" aria-hidden="true"></span>',
            condition: (metrics, history) => {
                if (!history || history.length < 3) return false;
                const lastThree = history.slice(-3);
                return lastThree.every(m => m.compositeScore >= 70);
            }
        }
    },

    // Alert thresholds for teachers - updated for core metrics
    ALERT_THRESHOLDS: {
        critical: {
            turnBalance: 0.3,       // Very low turn balance
            progressDelta: -20,     // Significant decline
            infoSharingEvents: 1    // Almost no info sharing
        },
        warning: {
            turnBalance: 0.5,       // Below expected balance
            progressDelta: -5,      // Some decline
            infoSharingEvents: 3    // Low info sharing
        }
    },

    // The score's own bands, as the teacher's table colours it
    // (LeaderboardUI: green from 70, red below 50). The health rule reads
    // them (assessTeamHealth).
    SCORE_BANDS: { good: 70, low: 50 },

    // State
    isInitialized: false,
    currentTeamId: null,
    classId: null,
    className: null,
    // The scoring preset in force for the page's class (a WEIGHT_PRESETS
    // id), set by init(). Null before init: scoring then follows the
    // device (resolveClassPreset).
    classPreset: null,

    /**
     * Initialize the leaderboard system
     */
    init(options = {}) {
        this.classId = options.classId || 'default-class';
        // The real-mode session feed (getAllSessionsWithEvents) is scoped to the
        // teacher, not to one class — so a teacher with several classes would see
        // every class's teams pooled into one board. Sessions are stamped with a
        // `className` (the same key the hub filters on elsewhere via
        // `.where('className','==',selected)`), so we scope by it. Null = no
        // class selected → no filter (unchanged behaviour).
        this.className = options.className || null;
        this.currentTeamId = options.teamId || null;
        // Owning teacher's uid (from the student's class session). When a
        // className-scoped read is used WITHOUT a signed-in teacher (the paper
        // student's class standings), teacherUid scopes the classLeaderboards lookup
        // to the right teacher — two teachers can name a class the same thing,
        // and matching on name alone would leak another class's standings.
        this.teacherUid = options.teacherUid || null;
        // The hub names the selected class's preset (options.weights, already
        // 'default' for a research-pinned class); a page that names none
        // follows the device. A team with a research arm scores with the
        // default either way (_presetForSession).
        this.classPreset = this.presetId(options.weights) || this.resolveClassPreset();
        this.isInitialized = true;
        // The published-standings cache is keyed off teamId/className — a
        // re-init (e.g. the hub re-scoping to another class) must refetch.
        this._classSnapshotPromise = null;

        // One-time sanity cleanup: stale mock teams may be left in
        // localStorage. Those mocks have the signature teamId pattern
        // `team_<digit>` (1-8) from generateMockTeams(). If demo mode is
        // currently OFF but localStorage still contains such teams, they
        // cannot be legitimate real-team records (real teams mint longer IDs
        // via PseudonymisedIds.mintTeamId or a Date.now() + random suffix),
        // so drop them so the dashboard renders the correct empty state.
        if (!this.isDemoModeEnabled()) {
            const stored = this.getStoredData();
            const teamIds = Object.keys(stored.teams || {});
            const mockLike = teamIds.filter(id => /^team_[1-9]$/.test(id));
            // The purge is per team, not all-or-nothing (every stored team a
            // mock): a database wipe clears the server but not localStorage, so
            // the next real session has one real team sitting alongside the
            // leftover mocks, and "Team Alpha" must not render next to
            // the real team or be counted in "Your Standing (Teams 1-2 of 2)".
            //
            //
            // Remove them per team. The signature is safe to key on
            // for exactly the reason the all-or-nothing version relied on:
            // real teams mint longer ids (PseudonymisedIds.mintTeamId, or
            // Date.now() + a random suffix), so `team_<single digit>` cannot
            // collide with one.
            if (mockLike.length > 0) {
                mockLike.forEach((id) => {
                    delete stored.teams[id];
                    if (stored.achievements) delete stored.achievements[id];
                });
                this.setStoredData(stored);
            }
        }

        return this;
    },

    // ========================================
    // SCORE CALCULATIONS
    // ========================================

    /**
     * Normalize a value to 0-100 scale
     * @param {number} value - Raw value
     * @param {number} min - Minimum expected value
     * @param {number} max - Maximum expected value
     * @returns {number} Normalized value 0-100
     */
    normalize(value, min, max) {
        if (value === null || value === undefined) return 0;
        return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    },

    /**
     * Calculate composite team collaboration score
     * Uses ONLY the 6 core LA metrics per MARS-VET Implementation Guide:
     * - word_count (35%)
     * - turn_balance (25%)
     * - info_sharing_events (25%)
     * - consensus_reached (bonus 15 points)
     * Those are the default weights; a class can pick another preset (see
     * WEIGHT_PRESETS), which the callers pass as `weights`.
     *
     * @param {Object} rawMetrics - Raw metrics from LA system
     * @param {Object} [weights] - a WEIGHT_PRESETS entry; the default when absent
     * @returns {number} Composite score 0-100
     */
    calculateCompositeScore(rawMetrics, weights) {
        const w = weights || this.METRICS_WEIGHTS;
        // Extract the 6 core metrics
        const wordCount = rawMetrics.wordCount || rawMetrics.word_count || 0;
        const turnBalance = rawMetrics.turnBalance || rawMetrics.turn_balance || 0;
        const infoSharingEvents = rawMetrics.infoSharingEvents || rawMetrics.info_sharing_events || 0;
        const consensusReached = rawMetrics.consensusReached || rawMetrics.consensus_reached || false;

        // Calculate normalized scores per Implementation Guide formula
        const wordScore = this.normalize(wordCount, 20, 150) * w.wordCount;
        const balanceScore = this.normalize(turnBalance, 0.5, 1.0) * w.turnBalance;
        const consensusBonus = consensusReached ? w.consensusBonus : 0;

        // Renormalise over what the session's arm can actually score.
        // The "Mark shared with my team" button exists only in
        // renderAsymmetricConditionContent, so a `cases_info_sharing` event
        // can never be recorded in AR_SYMMETRIC (cases-framework says the same
        // in its own comment), nor in a class on Shared information
        // (_shareButtonShown decides). Scoring the resulting 0 capped the symmetric
        // arm's composite at 75 against the asymmetric arm's 100 — an
        // arm-correlated gap in the number teams are ranked by, on exactly the
        // contrast the symmetry factor exists to test. Same treatment
        // calculateInterdependenceScore already applies: drop the component
        // and shrink the denominator with it.
        // With all three present the renormalisation is the identity
        // (0.85/0.85), so no asymmetric or paper score moves.
        // `total` is the preset's three weights summed in the same order as
        // `applicable`, so with all three present the ratio is exactly 1 for
        // every preset, and for the default `total` is exactly the 0.85 the
        // formula holds (the symmetric ratio 0.85/0.60 is unchanged too).
        const sharingMeasurable = rawMetrics.infoSharingMeasurable !== false;
        const sharingScore = sharingMeasurable
            ? this.normalize(infoSharingEvents, 0, 8) * w.infoSharing
            : 0;
        const applicable = w.wordCount + w.turnBalance +
            (sharingMeasurable ? w.infoSharing : 0);
        const total = w.wordCount + w.turnBalance + w.infoSharing;
        const weighted = applicable > 0
            ? (wordScore + balanceScore + sharingScore) * (total / applicable)
            : 0;

        // Composite score (max 100). Leaderboard and its file only — the composite
        // appears nowhere under analytics/, so no research export is rescaled.
        const composite = weighted + consensusBonus;

        return Math.round(Math.min(100, Math.max(0, composite)));
    },

    // ========================================
    // SCORING PRESET (per class)
    // ========================================

    /** `id` when it names a WEIGHT_PRESETS entry, else null. */
    presetId(id) {
        return (typeof id === 'string' &&
            Object.prototype.hasOwnProperty.call(this.WEIGHT_PRESETS, id)) ? id : null;
    },

    /**
     * The preset the local DEVICE follows when the page names none (the student
     * progress page, which runs without app.js and without the class
     * record): the default on a device that carries a research arm,
     * otherwise the class preset app.js cached (_applyClassSettings),
     * otherwise the default. An unknown id or unreadable storage is the
     * default. Reads only.
     */
    resolveClassPreset() {
        if (this._deviceResearchArm()) return 'default';
        let raw = null;
        try { raw = localStorage.getItem(this.WEIGHTS_STORAGE_KEY); } catch (e) { raw = null; }
        return this.presetId(raw) || 'default';
    },

    /**
     * The research arm the device carries (any AR_* or PAPER_* value), or
     * null: ConditionSystem's in-memory arm first, then the copy it persists
     * as marsvet-condition (the same reads as
     * DecisionSystem._deviceResearchArm). Reads only; never sets or changes
     * a condition.
     */
    _deviceResearchArm() {
        const isArm = (c) => typeof c === 'string' && /^(AR|PAPER)_/.test(c);
        try {
            const cs = (typeof window !== 'undefined') ? window.ConditionSystem : null;
            const live = (cs && typeof cs.getCondition === 'function') ? cs.getCondition() : null;
            if (isArm(live)) return live;
        } catch (e) { /* no ConditionSystem here — the stored copy decides */ }
        try {
            const stored = JSON.parse(localStorage.getItem('marsvet-condition') || 'null');
            if (stored && isArm(stored.condition)) return stored.condition;
        } catch (e) { /* unreadable or corrupt — no arm */ }
        return null;
    },

    /**
     * The preset one scored session (or pooled team run) uses. A session
     * stamped with any resolved arm (AR_*, PAPER_*, or a pool's 'mixed')
     * scores with the default, because the leaderboard is part of the study
     * design; only a session with no arm ('not_assigned', or no stamp)
     * follows the class preset. The arm is the session's own stamp, the same
     * one the symmetric sharing gate reads, so a cached class preset never
     * reaches a research team on any surface. `classPreset` names the
     * class's preset when the caller knows it; otherwise the page's
     * (init), otherwise the device's.
     */
    _presetForSession(session, classPreset) {
        const arm = session ? session.condition : null;
        if (arm && arm !== 'not_assigned') return 'default';
        return this.presetId(classPreset) || this.classPreset || this.resolveClassPreset();
    },

    /**
     * The weights a score was computed with, recorded beside it on the team
     * record (and so in the published classLeaderboards standings and the
     * CSV): the preset id, the three weights in whole points of 100, and the
     * consensus bonus.
     */
    weightsRecord(preset) {
        const id = this.presetId(preset) || 'default';
        const w = this.WEIGHT_PRESETS[id];
        return {
            preset: id,
            wordCount: Math.round(w.wordCount * 100),
            turnBalance: Math.round(w.turnBalance * 100),
            infoSharing: Math.round(w.infoSharing * 100),
            consensusBonus: w.consensusBonus
        };
    },

    // Show the points that apply when every student receives the same brief.
    effectiveWeights(weights, breakdown) {
        if (!weights || breakdown?.infoSharingMeasurable !== false) return weights;
        const applicable = weights.wordCount + weights.turnBalance;
        if (!applicable) return weights;
        const scale = (applicable + weights.infoSharing) / applicable;
        return {
            ...weights,
            wordCount: Math.round(weights.wordCount * scale * 100) / 100,
            turnBalance: Math.round(weights.turnBalance * scale * 100) / 100,
            infoSharing: 0
        };
    },

    /**
     * Calculate breakdown of scores for display
     * Uses only the 6 core LA metrics
     */
    calculateScoreBreakdown(rawMetrics) {
        const wordCount = rawMetrics.wordCount || rawMetrics.word_count || 0;
        const turnBalance = rawMetrics.turnBalance || rawMetrics.turn_balance || 0;
        const infoSharingEvents = rawMetrics.infoSharingEvents || rawMetrics.info_sharing_events || 0;
        const consensusReached = rawMetrics.consensusReached || rawMetrics.consensus_reached || false;
        const hintsUsed = rawMetrics.hintsUsed || rawMetrics.hints_used || 0;
        const timeToFirstInput = rawMetrics.timeToFirstInputSec ?? rawMetrics.time_to_first_input_sec ?? null;

        return {
            // Core 4 scoring metrics
            wordCount: Math.round(this.normalize(wordCount, 20, 150)),
            turnBalance: Math.round(this.normalize(turnBalance, 0.5, 1.0)),
            // The raw 0–1 balance too: ALERT_THRESHOLDS are authored on the raw
            // scale, and the normalized score floors at raw 0.5 — comparing
            // thresholds against it flagged every team between raw 0.30 and
            // 0.65 as Critical (see assessTeamHealth).
            turnBalanceRaw: Math.max(0, Math.min(1, turnBalance)),
            infoSharing: Math.round(this.normalize(infoSharingEvents, 0, 8)),
            // Is that 0 evidence, or is it architectural? The symmetric
            // arm has no share affordance at all, so its 0 says nothing about
            // the team. Surfaced on the breakdown for the same reason
            // turnBalanceRaw is: the health thresholds below need it, and they
            // only see the breakdown. Defaults to measurable, so a cached
            // breakdown from before the flag existed behaves exactly as it did.
            infoSharingMeasurable: rawMetrics.infoSharingMeasurable !== false,
            consensusReached: consensusReached,
            // Additional research metrics (not in score, but displayed)
            hintsUsed: hintsUsed,
            timeToFirstInput: timeToFirstInput,
            // Professional vocab for reference
            professionalVocabRatio: Number.isFinite(rawMetrics.professionalVocabRatio)
                ? Math.round(rawMetrics.professionalVocabRatio * 100) : null
        };
    },

    /**
     * Calculate progress delta from previous session
     */
    calculateProgressDelta(currentScore, previousScore) {
        if (previousScore === null || previousScore === undefined) return 0;
        return Math.round(currentScore - previousScore);
    },

    /**
     * The ONE standings comparator.
     *
     * A provisional entry is attendance-only: `(boxes done / boxes) * 100`,
     * with no writing grade behind it. That is not comparable to a graded
     * 0-100, and a fully-present ungraded team scored 100 and outranked every
     * graded team in the class.
     *
     * publishClassSnapshots already knew the rule and sorted provisional entries
     * last. The student-side merge then RE-SORTED the combined list on
     * compositeScore alone and threw the rule away — so the published doc was
     * ordered correctly and the student saw it reordered wrongly. One
     * comparator, used by both, is the only thing that stops that recurring.
     */
    compareStandings(a, b) {
        if (!!a?.pending !== !!b?.pending) return a?.pending ? 1 : -1;
        const ap = (a && a.provisional) ? 1 : 0;
        const bp = (b && b.provisional) ? 1 : 0;
        if (ap !== bp) return ap - bp;
        return ((b && b.compositeScore) || 0) - ((a && a.compositeScore) || 0);
    },

    // Tied scores share the place after the teams ahead of them.
    _assignRanks(teams) {
        teams.forEach((team, i) => {
            const previous = teams[i - 1];
            if (team.pending) team.rank = null;
            else team.rank = previous && this.compareStandings(team, previous) === 0 ? previous.rank : i + 1;
        });
    },

    /**
     * Get trend indicator (↑ ↓ →)
     */
    getTrendIndicator(delta) {
        if (delta > 2) return { symbol: '↑', class: 'trend-up', label: 'improving' };
        if (delta < -2) return { symbol: '↓', class: 'trend-down', label: 'declining' };
        return { symbol: '→', class: 'trend-stable', label: 'stable' };
    },

    // ========================================
    // DATA MANAGEMENT
    // ========================================

    /**
     * Get team metrics from localStorage/Firebase
     */
    async getTeamMetrics(teamId, sessionId = null) {
        // Try to get from LA system first
        if (window.LA) {
            const summary = window.LA.getSessionSummary();
            if (summary) {
                // With the session's events, which say whether its stations
                // showed the share button (_shareButtonShown).
                return this.normalizeMetrics(summary, teamId, sessionId, window.LA.events);
            }
        }

        // Fallback to localStorage
        const stored = this.getStoredData();
        const teamData = stored.teams?.[teamId];

        if (!teamData) return null;

        if (sessionId) {
            return teamData.sessions?.[sessionId] || null;
        }

        // Return latest session
        const sessions = Object.values(teamData.sessions || {});
        return sessions.sort((a, b) => b.sessionId - a.sessionId)[0] || null;
    },

    /**
     * Normalize metrics from LA system to leaderboard format
     * Uses only the 6 core LA metrics
     */
    normalizeMetrics(laData, teamId, sessionId, events) {
        // Extract the 6 core LA metrics per Implementation Guide
        const rawMetrics = {
            // Core scoring metrics (4 for scoring)
            wordCount: laData.totalWordsWritten || laData.wordCount || 0,
            turnBalance: laData.casesMetrics?.turnTakingCount
                ? this.calculateTurnBalanceFromEvents(laData)
                : (laData.turnBalance || 0),
            infoSharingEvents: laData.casesMetrics?.infoSharingCount || laData.infoSharingEvents || 0,
            // Carried through so the health thresholds can tell an
            // architectural zero from a measured one. See _deriveSessionMetrics.
            // getSessionSummary() emits the ARM (`condition`) and never
            // infoSharingMeasurable, so read the arm here too or the entry
            // point (getTeamMetrics → the team-comparison panel) hands the
            // symmetric arm the same false Critical removed elsewhere. The
            // same test as _deriveSessionMetrics, so a class on Shared
            // information is not scored for a button it never had.
            infoSharingMeasurable: laData.infoSharingMeasurable !== false &&
                this._shareButtonShown(laData.condition, events),
            consensusReached: laData.decisionMetrics?.consensusRate > 0.5 || laData.consensusReached || false,
            // Additional research metrics (not in score)
            hintsUsed: laData.engagementMetrics?.hintUsageCount || laData.hintsUsed || 0,
            timeToFirstInputSec: laData.engagementMetrics?.avgTimeToFirstInputMs
                ? Math.round(laData.engagementMetrics.avgTimeToFirstInputMs / 1000)
                : (laData.timeToFirstInputSec || 0),
            // Written output metric (for reference)
            professionalVocabRatio: laData.professionalVocabularyMetrics?.avgProfessionalVocabRatio ||
                                    laData.professionalVocabRatio || 0
        };

        // The summary's arm decides the preset, as it decides sharing above.
        const preset = this._presetForSession({ condition: laData.condition });
        const compositeScore = this.calculateCompositeScore(rawMetrics, this.WEIGHT_PRESETS[preset]);

        return {
            teamId: teamId,
            teamName: laData.teamName || 'Unknown Team',
            sessionId: sessionId || laData.sessionNumber || 1,
            timestamp: new Date(),
            ...rawMetrics,
            compositeScore: compositeScore,
            breakdown: this.calculateScoreBreakdown(rawMetrics),
            weights: this.weightsRecord(preset)
        };
    },

    /**
     * Calculate turn balance from LA turn-taking events
     */
    calculateTurnBalanceFromEvents(laData) {
        // Use Gini-based turn balance if available
        if (laData.turnBalance) return laData.turnBalance;

        // Calculate from turn counts if available
        const turnTakingCount = laData.casesMetrics?.turnTakingCount || 0;
        const rolesActive = laData.casesMetrics?.rolesWhoShared || 1;

        // Simplified balance calculation
        if (turnTakingCount === 0 || rolesActive === 0) return 0;

        // Assume 4 roles, calculate balance
        const expectedPerRole = turnTakingCount / 4;
        const balance = Math.min(1, rolesActive / 4);

        return Math.round(balance * 100) / 100;
    },

    /**
     * Save team metrics
     */
    saveTeamMetrics(metrics) {
        const stored = this.getStoredData();

        if (!stored.teams) stored.teams = {};
        if (!stored.teams[metrics.teamId]) {
            stored.teams[metrics.teamId] = { sessions: {} };
        }

        stored.teams[metrics.teamId].sessions[metrics.sessionId] = metrics;
        stored.teams[metrics.teamId].latestScore = metrics.compositeScore;
        stored.teams[metrics.teamId].teamName = metrics.teamName;

        this.setStoredData(stored);

        // NOTE: saveTeamMetrics writes no doc to a `team_metrics`
        // Firestore collection: nothing in the app (leaderboard UI, hub,
        // exports) reads such a collection back, so it would be a write-only path
        // that silently grows research-irrelevant data. The leaderboard's
        // real cross-device source is sessions+events via
        // FirebaseService.getAllSessionsWithEvents (see getAllTeams).

        return metrics;
    },

    /**
     * The lessons of one teacher's own classes. An admin reads every teacher's
     * lessons, and two teachers can have a class of the same name with teams
     * of the same name (both come from short lists), so the class name alone
     * put another teacher's teams in the admin's class. A lesson with no
     * teacher stamp stays.
     */
    _ownLessons(entries, uid) {
        return (entries || []).filter((e) => {
            const owner = e && e.session && e.session.teacherUid;
            return !uid || !owner || owner === uid;
        });
    },

    /**
     * The id of the class on show, or null when it can only go by its name:
     * none chosen, or the testing sandbox (C00), whose sessions can carry
     * another id.
     */
    _classSpec() {
        return (this.className && this.classId && this.classId !== 'default-class' && this.classId !== this.SANDBOX_CLASS_ID)
            ? this.classId : null;
    },

    /**
     * Is the session of the class on show? By the class's id, which survives a
     * rename and which no later class gets; a name comes back. By its name
     * where either has no id.
     */
    _inClass(session) {
        const spec = this._classSpec();
        return (spec && session.classId) ? session.classId === spec : session.className === this.className;
    },

    /**
     * Get all teams for leaderboard
     */
    async getAllTeams() {
        // Demo mode must be strictly isolated from any real Firebase data.
        // Mock teams live only in localStorage (loaded by loadMockData()),
        // and any real teams that happen to exist in Firebase for the same
        // classId must not leak into the demo display — otherwise Exit Demo
        // appears broken because the Firebase-sourced teams keep rendering
        // after localStorage has been cleared.
        if (this.isDemoModeEnabled()) {
            const stored = this.getStoredData();
            const teams = Object.entries(stored.teams || {}).map(([id, data]) => ({
                id,
                ...data
            }));
            return this.processTeamsForLeaderboard(teams);
        }

        // On surfaces WITHOUT FirebaseService (student progress page, hub) we
        // take the published-snapshot fallback below. Kick that fetch off NOW
        // so it runs concurrently with primeTeamSubmissionTruth — the two 5s
        // network caps were otherwise stacking to ~10s of spinner on a slow
        // connection. Both are memoized, so awaiting them later is free.
        const noServiceFallback = !(window.FirebaseService &&
            typeof window.FirebaseService.getAllSessionsWithEvents === 'function');
        const publishedPromise = noServiceFallback ? this.fetchPublishedClassTeams() : null;

        // Best-effort: fetch the shared team-submission truth once so the
        // local completed sessions merged below carry the team's real
        // submitted words/quality even on non-writer devices. Defensive —
        // resolves to an empty map without an SDK/network/docs.
        try { await this.primeTeamSubmissionTruth(); } catch (e) { /* local only */ }

        // Real mode: aggregate from sessions+events the student app wrote
        // to Firestore. Same data source the LA Dashboard uses.
        // The legacy `teams` collection only ever held team definitions,
        // not session data, so it always produced empty leaderboards.
        if (window.FirebaseService &&
            typeof window.FirebaseService.getAllSessionsWithEvents === 'function') {
            try {
                // Scope the 500-session fetch budget to the class being
                // viewed (when one is selected) — otherwise every class the
                // teacher runs shares one window and the selected class's
                // history shrinks over the term. By its id: a session keeps
                // the name the class had that day, so by name the lessons
                // from before a rename were missing. No figure here asks which
                // lesson the window cuts, so the read that finds it is left out.
                const sessionsWithEvents = await window.FirebaseService.getAllSessionsWithEvents(
                    500, { classId: this._classSpec() || undefined, className: this.className || undefined, markCut: false });
                let uid = null;
                try { uid = (firebase.auth().currentUser || {}).uid || null; } catch (e) { /* no sign-in: every lesson read */ }
                const teams = this._aggregateTeamsFromSessions(
                    this.className ? this._ownLessons(sessionsWithEvents, uid) : sessionsWithEvents);
                if (teams.length > 0) {
                    return this.processTeamsForLeaderboard(
                        this._mergeLocalCompletedSessions(teams));
                }
            } catch (error) {
                console.warn('[Leaderboard] Firestore fetch failed, using localStorage:', error);
            }
        }

        // Fallback to localStorage + the teacher-published class snapshot.
        // On the student progress page there is no FirebaseService — and the
        // firestore.rules scope sessions/events reads to the owning teacher's
        // uid, so a student device could never aggregate the class itself.
        // localStorage supplies the LOCAL device's evidence; the classLeaderboards
        // snapshot (written by the LA dashboard, see publishClassSnapshots)
        // supplies the REST of the class so students can finally see how
        // their team compares to others.
        const stored = this.getStoredData();
        const teams = Object.entries(stored.teams || {}).map(([id, data]) => ({
            id,
            ...data
        }));

        const localTeams = this.processTeamsForLeaderboard(
            this._mergeLocalCompletedSessions(teams));

        // Already in flight (started above, concurrent with primeTeamSubmissionTruth).
        let published = null;
        try { published = await (publishedPromise || this.fetchPublishedClassTeams()); } catch (e) { /* local only */ }
        if (!published || !Array.isArray(published.teams) || published.teams.length === 0) {
            return localTeams;
        }

        // The merge does not pick, per team, whichever side has seen
        // more completed sessions:
        //
        //     if (!pub || (lt.sessionCount || 0) >= (pub.sessionCount || 0))
        //         byName.set(lt.teamName, lt);
        //
        // because the two horns pull opposite ways and neither is right.
        //   Local wins  → the student's OWN team is scored from the LOCAL DEVICE's
        //                 localStorage while every neighbour comes from the
        //                 teacher's snapshot. Two different evidence bases in
        //                 one ranked list, so the rank is meaningless.
        //   Published wins → the student's own card shows the teacher's last
        //                 publish, which can be a week old. Their own progress
        //                 is frozen while they watch.
        //
        // The two are different questions and are answered separately.
        // RANKING uses the published snapshot for EVERY team including our
        // own. One basis, so the comparison means something — that is the only
        // way the rank can mean anything.
        //
        // THE STUDENT'S OWN CARD carries their live local evidence alongside,
        // as `liveScore`/`liveSessionCount`, plus `localAhead` when the local device
        // has completed more than the snapshot knows about. Nothing is frozen,
        // and nothing is silently substituted into a rank it did not earn —
        // the UI can show the fresher number and say it is not in the
        // standings yet.
        // `fromPublished` marks an entry whose score and `weights` are the
        // teacher's last publish rather than the page's own scoring, so the
        // hub's scoring line can tell an older publish's preset from a
        // research team's defaults (LeaderboardUI._scoringLine).
        const byName = new Map();
        published.teams.forEach(t => {
            if (t && t.teamName) byName.set(t.teamName, { ...t, fromPublished: true });
        });
        localTeams.forEach(lt => {
            const pub = byName.get(lt.teamName);
            if (!pub) {
                // A team the teacher has never published — usually our own,
                // before the first publish. Local is the only evidence there
                // is, so it ranks on that and says so.
                byName.set(lt.teamName, { ...lt, fromLocalOnly: true });
                return;
            }
            const ahead = (lt.sessionCount || 0) > (pub.sessionCount || 0);
            byName.set(lt.teamName, Object.assign(pub, {
                liveScore: (typeof lt.compositeScore === 'number') ? lt.compositeScore : null,
                liveSessionCount: lt.sessionCount || 0,
                localAhead: ahead
            }));
        });
        const combined = Array.from(byName.values());
        // The shared comparator: sorting on compositeScore alone would
        // reinstate the ungraded-team-on-top bug the publish side already avoids.
        combined.sort((a, b) => this.compareStandings(a, b));
        this._assignRanks(combined);
        return combined;
    },

    // ========================================
    // PUBLISHED CLASS STANDINGS (classLeaderboards)
    // ========================================
    // Students cannot read the sessions/events collections (reads are scoped
    // to the owning teacher's uid), so the LA dashboard — the surface that CAN
    // read them — publishes one compact, PII-free standings doc per class:
    // team display names + metric percentages only. The student progress page
    // reads it back (public read, same posture as teamDrafts) and merges its
    // own device-local evidence on top.

    // The testing sandbox: PseudonymisedIds.DEFAULT_CLASSROOM_ID and _NAME.
    SANDBOX_CLASS_ID: 'C00',
    SANDBOX_CLASS_NAME: 'Default Class',
    // The device's record of the standings it published for a class with lessons
    // before the window: { snapshot doc id: what they were computed from }.
    PUBLISHED_KEY: 'marsvet-published-standings',
    PUBLISH_THROTTLE_MS: 5 * 60 * 1000,
    _lastPublishedAt: 0,
    _classSnapshotPromise: null,

    /**
     * Publish per-class standings snapshots from a [{session, events}] feed
     * (the teacher dashboard's merged Firestore data). Teacher surfaces only:
     * firestore.rules gates the write to isTeacher(). Throttled; best-effort.
     */
    async publishClassSnapshots(sessionsWithEvents) {
        try {
            // An empty session feed no longer bails: a teacher running an
            // all-paper study has no AR sessions at all, yet their paper
            // teams still need a published snapshot (built further down from
            // the paper progress log alone).
            if (!Array.isArray(sessionsWithEvents)) sessionsWithEvents = [];
            if (Date.now() - this._lastPublishedAt < this.PUBLISH_THROTTLE_MS) return false;
            if (typeof firebase === 'undefined' || !firebase.firestore ||
                !firebase.apps || !firebase.apps.length) return false;
            const user = (firebase.auth && firebase.auth().currentUser) || null;
            // Only a real signed-in (teacher) session may publish — an
            // anonymous student session would be denied by rules anyway.
            if (!user || user.isAnonymous) return false;

            // Drop the LA dashboard's Demo-mode sessions before anything else:
            // enableLADemoMode injects fake `demo_`-prefixed la_session_*
            // records (Team Alpha/Beta/…) into the same localStorage the
            // dashboard's feed is built from. Without the filter those fake
            // teams get published to the world-readable classLeaderboards and
            // students would see themselves ranked against teams that don't
            // exist. The prefix is the demo contract (buildLADemoSessions).
            const feed = this._ownLessons(sessionsWithEvents, user.uid).filter(entry => {
                const sid = entry && entry.session && (entry.session.sessionId || entry.session.id);
                return !(sid && String(sid).indexOf('demo_') === 0);
            });

            const db = firebase.firestore();
            // Each class scores with its own preset, read from the teacher's
            // class list; a class with a research pin scores with the default,
            // the same lock its Settings row shows. Each session's own arm is
            // checked on top of that (_presetForSession).
            const { presets: presetByClass, names, gone } = await this._fetchClassPresets(db, user.uid);

            // A run keeps the name its class had that day. The class's id
            // survives a rename and no other class gets it, so the runs before
            // and after a rename stand on one board, under today's name.
            const nameOf = (s) => (s && s.teacherUid === user.uid && names.get(s.classId)) || (s && s.className) || null;
            // A deleted class's runs keep its name too, and make no board: it
            // would wait there for the next class that gets the name.
            const ofDeleted = (s) => !!s && s.teacherUid === user.uid && gone(s.classId, s.className);

            const byClass = new Map();
            for (const entry of feed) {
                const s = entry && entry.session;
                if (ofDeleted(s)) continue;
                const cn = nameOf(s);
                const key = cn || 'default';
                if (!byClass.has(key)) byClass.set(key, { className: cn, entries: [], ids: new Set() });
                const group = byClass.get(key);
                group.entries.push(entry);
                if (s && s.teacherUid === user.uid && s.classId && cn !== names.get(this.SANDBOX_CLASS_ID)) group.ids.add(s.classId);
            }

            // Paper teams have no AR sessions, so the session feed alone can
            // never rank them. Their evidence lives in the hub's paper
            // progress log (paperProgress/{classId}, teacher-only): overlay
            // one entry per paper team so they rank alongside AR teams — and
            // make sure a class that is ENTIRELY paper (the usual case: one
            // condition per class) still gets its snapshot published.
            const paperByClass = await this._fetchPaperTeamEntries(db, user.uid, names, gone);
            for (const [key] of paperByClass) {
                if (!byClass.has(key)) {
                    byClass.set(key, { className: key === 'default' ? null : key, entries: [], ids: new Set() });
                }
            }

            // The feed is the account's newest sessions. Once those are not all
            // of them, the class's earlier ones are read by its id, or its board
            // would lose the first weeks. They are read only for a class with
            // something new since this device last published it: the board of
            // any other stands, so opening the page costs what it did.
            const FS = window.FirebaseService;
            const windowIsFull = !!(FS && FS.windowIsFull);
            let published = {};
            try { published = JSON.parse(localStorage.getItem(this.PUBLISHED_KEY) || '{}') || {}; } catch (e) { published = {}; }
            const basis = {};

            const writes = [];
            let deferred = 0;
            const idOf = new Map([...names].map(([id, name]) => [name, id]));
            for (const [key, group] of byClass) {
                const preset = (group.className && presetByClass.get(group.className)) || 'default';
                const docId = this._snapshotDocId(user.uid, key === 'default' ? null : key);
                const score = (entries) => this._aggregateTeamsFromSessions(entries, null, preset);
                let aggregated = score(group.entries);
                // A class with runs still loading on the local device is not
                // published: its students keep the last snapshot rather than
                // standings that leave those runs out (a lower Done count, a
                // score from an earlier run).
                const loading = () => aggregated.some((t) => t.loadingRuns > 0);
                if (loading()) { deferred++; continue; }
                let from = null;
                if (windowIsFull && group.ids.size) {
                    from = JSON.stringify([this._newestSave(group.entries), preset, paperByClass.get(key) || []]);
                    if (published[docId] === from) { deferred++; continue; }
                    try {
                        const read = await Promise.all([...group.ids].map((id) => FS.getEarlierSessions(id)));
                        if (read.includes(null)) from = null;   // no index yet: the window alone, as before
                        const held = new Set(group.entries.map(({ session: s }) => s.sessionId || s.id));
                        aggregated = score(group.entries.concat(read.flat()
                            .filter((entry) => entry && !held.has(entry.session.sessionId || entry.session.id))));
                    } catch (e) {
                        console.warn('[Leaderboard] earlier lessons could not be read, the last standings stay:', e);
                        deferred++;
                        continue;
                    }
                    if (loading()) { deferred++; continue; }
                }
                let classTeams = this.processTeamsForLeaderboard(aggregated);
                // Merge the class's paper teams; an AR entry wins a duplicate
                // (a team reassigned mid-study has richer AR evidence).
                const paperEntries = (paperByClass.get(key) || []).filter(p =>
                    !classTeams.some(t => (t.teamId && t.teamId === p.teamId)
                        || (t.teamName && t.teamName === p.teamName)));
                if (paperEntries.length) {
                    classTeams = classTeams.concat(paperEntries);
                    // Provisional (attendance-only) paper entries rank below
                    // every graded/AR entry regardless of raw score — see
                    // _fetchPaperTeamEntries.
                    classTeams.sort((a, b) => this.compareStandings(a, b));
                    this._assignRanks(classTeams);
                }
                if (classTeams.length === 0) continue;
                // Doc id is scoped to the publishing teacher so two teachers
                // with an identically-named class (or unstamped 'default'
                // sessions) can never clobber each other's snapshot. Doc ids
                // may not contain '/'; keep the rest readable (_snapshotDocId).
                if (from) basis[docId] = from;
                const classId = idOf.get(group.className);
                writes.push(db.collection('classLeaderboards').doc(docId).set({
                    className: group.className,
                    ...(classId ? { classId } : {}),
                    teams: JSON.parse(JSON.stringify(classTeams)),
                    updatedAt: new Date().toISOString(),
                    publishedBy: user.uid
                }));
            }
            // A deferred class is tried again after the throttle, like a
            // published one, so the reads above (paper progress, presets) run
            // no more often while the history loads than they did before.
            if (deferred > 0) this._lastPublishedAt = Date.now();
            if (writes.length === 0) return false;
            await Promise.all(writes);
            this._lastPublishedAt = Date.now();
            try {
                if (windowIsFull) localStorage.setItem(this.PUBLISHED_KEY, JSON.stringify({ ...published, ...basis }));
            } catch (e) { /* a full or blocked store: they are published again next time */ }
            return true;
        } catch (e) {
            console.warn('[Leaderboard] Standings publish failed:', e);
            return false;
        }
    },

    /** When the newest of these sessions was last written, in ms. */
    _newestSave(entries) {
        return entries.reduce((newest, { session: s }) => {
            const at = s.savedAt;
            return Math.max(newest, (at && typeof at.toMillis === 'function' ? at.toMillis() : 0)
                || Date.parse(s.lastActivityAt || s.startTime) || 0);
        }, 0);
    },

    /**
     * { presets, names, gone } of the signed-in teacher's classes. `names` is
     * Map<classId, today's class name>. `gone(classId, className)` tells a
     * class that is no longer in the list; the sandbox's runs can carry any
     * id, and nothing is gone while the list could not be read. `presets` is
     * Map<className, presetId> of the classes that chose a non-default leaderboard preset and carry no
     * research pin. The class list is teacherClasses/{uid}; the pins are teacherConditions/{uid}
     * plus the ones the browser holds (marsvet-condition-assignments, the
     * hub's map on the same origin), and a class pinned in either scores
     * with the default. Reads only. Best-effort: if either cloud read fails
     * the maps are empty, so every class publishes with the default.
     */
    async _fetchClassPresets(db, uid) {
        const out = new Map();
        const names = new Map();
        const withoutId = [this.SANDBOX_CLASS_NAME];
        let listed = false;
        const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC',
            'AR_ASYMMETRIC_SCAFFOLDED', 'AR_ASYMMETRIC_UNSCAFFOLDED'];
        const pinned = (map, name) => !!(map && map[name] && ARMS.indexOf(map[name].condition) !== -1);
        try {
            const [classesSnap, pinsSnap] = await Promise.all([
                db.collection('teacherClasses').doc(uid).get(),
                db.collection('teacherConditions').doc(uid).get()
            ]);
            const cloudPins = (pinsSnap && pinsSnap.exists && (pinsSnap.data() || {}).assignments) || {};
            let localPins = {};
            try { localPins = JSON.parse(localStorage.getItem('marsvet-condition-assignments') || '{}') || {}; } catch (e) { localPins = {}; }
            const classes = (classesSnap && classesSnap.exists && (classesSnap.data() || {}).classes) || [];
            listed = Array.isArray(classes) && classes.length > 0;
            (Array.isArray(classes) ? classes : []).forEach((c) => {
                if (!c || typeof c.name !== 'string') return;
                if (c.specId && c.name) names.set(c.specId, c.name);
                else withoutId.push(c.name);
                if (out.has(c.name)) return;
                const preset = this.presetId(c.leaderboardWeights);
                if (!preset || preset === 'default') return;
                if (pinned(cloudPins, c.name) || pinned(localPins, c.name)) return;
                out.set(c.name, preset);
            });
        } catch (e) {
            console.warn('[Leaderboard] class scoring presets unavailable, publishing with the default:', e);
            out.clear();
        }
        const gone = (id, name) => listed && !!id && !names.has(id) && !withoutId.includes(name);
        return { presets: out, names, gone };
    },

    /**
     * Build leaderboard entries for PAPER-arm teams from the hub's paper
     * progress log. Returns Map<classNameKey, entry[]> ('default' when the
     * class has no name). Score model: the mean of the team's numeric
     * writing grades on a 0–100 scale; before any grade is entered, the
     * participation rate (attendance + station ticks) stands in so a team
     * appears on the board from week 1. Best-effort: any failure returns
     * what was collected so the AR publish is never blocked.
     */
    async _fetchPaperTeamEntries(db, uid, names, gone) {
        const out = new Map();
        try {
            // Owner-scoped. paperProgress docs are keyed {uid}__{classId}
            // now (both teachers' first paper class collides on the bare
            // classId); the unscoped collection read is also refused by the
            // tightened rules for a doc owned by someone else. Legacy
            // bare-id docs still resolve through the teacherUid check below.
            const ppSnap = uid
                ? await db.collection('paperProgress').where('teacherUid', '==', uid).get()
                : await db.collection('paperProgress').get();
            for (const doc of ppSnap.docs) {
                const pp = doc.data() || {};
                // Only the teacher's own classes — the snapshot doc is scoped to
                // the publishing teacher, so foreign classes don't belong.
                if (pp.teacherUid && uid && pp.teacherUid !== uid) continue;
                const docIdClass = String(doc.id).indexOf('__') !== -1
                    ? String(doc.id).split('__')[1] : doc.id;
                const classId = pp.classId || docIdClass;
                // An old progress log can carry the class's name for its id.
                if (gone && classId !== pp.className && gone(classId, pp.className)) continue;

                // Per-student aggregates across every logged week.
                const byStudent = {};
                const weeks = pp.weeks || {};
                Object.keys(weeks).forEach((wk) => {
                    // W0 is the training session, excluded from all scoring
                    // as the AR arm's training scenario is (isPracticeScenario).
                    if (wk === 'W0') return;
                    const rows = weeks[wk] || {};
                    Object.keys(rows).forEach((sid) => {
                        const r = rows[sid] || {};
                        const agg = byStudent[sid] || (byStudent[sid] = { grades: [], done: 0, boxes: 0 });
                        // The form accepts fractions such as 8/10. A bare mark is out of 100.
                        const grade = /^(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+)|%)?$/.exec(String(r.grade ?? '').trim());
                        if (grade) {
                            const points = Number(grade[1].replace(',', '.'));
                            const scale = Number(grade[2] || 100);
                            if (scale > 0 && points <= scale) agg.grades.push(points * 100 / scale);
                        }
                        ['att', 's1', 's2'].forEach((k) => { agg.boxes++; if (r[k]) agg.done++; });
                    });
                });
                if (!Object.keys(byStudent).length) continue;   // nothing logged yet

                // Owner-scoped in the query (firestore.rules let a teacher
                // list only their own teams and legacy unowned ones).
                const teamDocs = [];
                if (uid) {
                    const seen = new Set();
                    for (const owner of [uid, 'teacher']) {
                        const snap = await db.collection('teams').where('classId', '==', classId)
                            .where('createdBy', '==', owner).get().catch(() => null);
                        (snap ? snap.docs : []).forEach((d) => { if (!seen.has(d.id)) { seen.add(d.id); teamDocs.push(d); } });
                    }
                }
                const entries = [];
                teamDocs.forEach((td) => {
                    const team = td.data() || {};
                    if (team.isActive === false) return;
                    // classId collides across teachers, so drop teams
                    // the teacher does not own (legacy/unowned still count).
                    const owner = team.createdBy;
                    if (uid && owner && owner !== 'teacher' && owner !== uid) return;
                    if (String(team.condition || '').indexOf('PAPER_') !== 0) return;
                    let grades = [], done = 0, boxes = 0;
                    (team.members || []).forEach((m) => {
                        const a = m && m.id && byStudent[m.id];
                        if (!a) return;
                        grades = grades.concat(a.grades);
                        done += a.done; boxes += a.boxes;
                    });
                    if (!grades.length && !boxes) return;        // no evidence for the team
                    const graded = grades.length > 0;
                    const score = graded
                        ? grades.reduce((s, g) => s + g, 0) / grades.length
                        : (done / boxes) * 100;
                    entries.push({
                        teamId: td.id,
                        teamName: team.name || td.id,
                        compositeScore: Math.round(score),
                        // Attendance-only fallback (no writing grades yet) is
                        // not comparable to a graded 0-100: a fully-present
                        // ungraded team scored 100 and outranked every graded
                        // team. Publish sorts provisional entries BELOW every
                        // graded/AR entry instead.
                        provisional: !graded,
                        previousScore: null,
                        progressDelta: null,
                        breakdown: {},
                        sessionCount: 0,
                        lastSession: 0,
                        paper: true
                    });
                });
                if (!entries.length) continue;
                const key = (names && names.get(classId)) || pp.className || 'default';
                out.set(key, (out.get(key) || []).concat(entries));
            }
        } catch (e) {
            console.warn('[Leaderboard] paper standings unavailable:', e);
        }
        return out;
    },

    /**
     * Read back the published standings doc that belongs to US. Two contexts,
     * disambiguated by how init() was called (student → teamId, hub → className):
     *   - STUDENT (currentTeamId set): among the docs published by the class
     *     link's teacher, the one under the linked class name that holds our
     *     team; else the one that carries our class's id, which a rename
     *     leaves alone. Never a guess by a team NAME, which every class has:
     *     a student of a deleted class saw the teacher's other class.
     *   - HUB/TEACHER (className set): return the snapshot for the selected
     *     class among the signed-in teacher's own published docs — never a lone-doc
     *     guess, which previously surfaced another class's teams on the hub.
     * Defensive like primeTeamSubmissionTruth: no SDK / no network / no docs → null.
     */
    /**
     * The published snapshot's doc id: {teacherUid}__{class}, the class
     * sanitised for a doc id ('default' when the sessions carry no class).
     * The one place both the publisher and the readers build it.
     */
    _snapshotDocId(teacherUid, className) {
        const key = className || 'default';
        const safeClass = key === 'default'
            ? 'default'
            : (String(key).replace(/[\/\\#?%]+/g, '_').slice(0, 100) || 'default');
        return teacherUid + '__' + safeClass;
    },

    /**
     * The published standings of a class that was deleted or renamed. Left
     * under the old name, they would be shown to the students of the next
     * class that gets it. A renamed class takes its own along to the new name,
     * so its students have them until they are published again. Best-effort:
     * the class itself is saved by then.
     */
    async retireClassSnapshot(oldName, newName = null) {
        try {
            if (typeof firebase === 'undefined' || !firebase.firestore ||
                !firebase.apps || !firebase.apps.length) return;
            const user = (firebase.auth && firebase.auth().currentUser) || null;
            if (!user || user.isAnonymous) return;
            const boards = firebase.firestore().collection('classLeaderboards');
            const from = this._snapshotDocId(user.uid, oldName);
            const to = newName && this._snapshotDocId(user.uid, newName);
            const snap = await boards.doc(from).get();
            // 'A/B' and 'A_B' share a doc: it can be the other class's.
            if (!snap.exists || (snap.data() || {}).className !== oldName) return;
            if (to) await boards.doc(to).set({ ...snap.data(), className: newName });
            if (to !== from) await boards.doc(from).delete();
        } catch (e) {
            console.warn('[Leaderboard] the standings under the old class name could not be removed:', e);
        }
    },

    fetchPublishedClassTeams() {
        if (this._classSnapshotPromise) return this._classSnapshotPromise;
        this._classSnapshotPromise = (async () => {
            try {
                if (typeof firebase === 'undefined' || !firebase.firestore) return null;
                // The app made when there is none and the page is configured
                // (null otherwise), with App Check only if this call made it.
                const fb = MV.fb.ensure({ appCheck: 'ifCreated', onMissingConfig: 'null' });
                if (!fb) return null;
                const db = fb.db;
                // BY ID, or one teacher's at a time, never a scan. The
                // collection holds every teacher's classes, so firestore.rules
                // allow a get by id ({teacherUid}__{class}, which the student
                // has from the class link and the hub from its own sign-in)
                // and, signed in, a list of one teacher's snapshots.
                const withTimeout = (p) => Promise.race([
                    p.catch(() => null),
                    new Promise(resolve => setTimeout(() => resolve(null), 5000))
                ]);
                const read = async (teacherUid, className) => {
                    const snap = await withTimeout(db.collection('classLeaderboards')
                        .doc(this._snapshotDocId(teacherUid, className)).get());
                    if (!snap || !snap.exists) return null;
                    // Defensive: classLeaderboards is not in the erasure
                    // cascade today, so the filter drops nothing now.
                    if (window.MarsErasure.keep([snap]).length === 0) return null;
                    const d = snap.data() || {};
                    // Two class names can share a doc id once sanitised
                    // ('A/B', 'A_B'): the stored name must be the one asked for.
                    if ((d.className || null) !== (className || null)) return null;
                    return Array.isArray(d.teams) ? d : null;
                };
                const teacherDocs = async (teacherUid) => {
                    const snap = await withTimeout(db.collection('classLeaderboards')
                        .where('publishedBy', '==', teacherUid).get());
                    if (!snap || !snap.docs) return [];
                    return window.MarsErasure.keep(snap.docs)
                        .map(doc => doc.data() || {})
                        .filter(d => Array.isArray(d.teams));
                };
                const pick = (d) => (d && Array.isArray(d.teams))
                    ? { teams: d.teams, updatedAt: d.updatedAt || null }
                    : null;

                // STUDENT context: match by our team's presence in the doc,
                // among the class link's teacher's docs only. TeamManager
                // names teams `Team N` by default, so a team name alone
                // matches across classes and teachers: a student with no
                // class link sees no class standings rather than a stranger's.
                const mine = String(this.currentTeamId || '');
                if (mine) {
                    let link = null;
                    try { link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null'); } catch (e) {}
                    const scopeUid = this.teacherUid || (link && link.teacherUid) || null;
                    if (!scopeUid) return null;
                    const hasMine = d => d.teams.some(t => t && t.teamName === mine);
                    const classId = this.localTeamScope().classId || null;
                    // One teacher, two classes that both hold a 'Team 1': the
                    // linked class name decides. A class that got the name of a
                    // deleted one has an id of its own, and is a stranger.
                    const named = await read(scopeUid, (link && link.className) || null);
                    const linked = named && classId && named.classId && named.classId !== classId ? null : named;
                    if (linked && hasMine(linked)) return pick(linked);
                    const own = await teacherDocs(scopeUid);
                    // The hub can rename a class (mcSettingsRenameClass) after
                    // students joined: its doc is found by the class's id. A
                    // deleted class has no doc, and then there is none to show.
                    const byId = classId && own.find(d => d.classId === classId);
                    if (byId) return pick(byId);
                    // Our class's doc, published without ids: shown even before
                    // our team made it into it, where the teacher has no other.
                    return linked && own.length === 1 ? pick(linked) : null;
                }

                // HUB/TEACHER context: the selected class among the OWNING
                // teacher's docs. Prefer an explicit teacherUid (the paper
                // student's class session carries it); else the signed-in
                // teacher's own uid (the hub). Never another teacher's: two
                // classes can share a name.
                if (this.className) {
                    let scopeUid = this.teacherUid || null;
                    if (!scopeUid) {
                        try {
                            const u = (firebase.auth && firebase.auth().currentUser) || null;
                            scopeUid = (u && !u.isAnonymous) ? u.uid : null;
                        } catch (e) { scopeUid = null; }
                    }
                    if (!scopeUid) return null;
                    return pick(await read(scopeUid, this.className));
                }

                return null;
            } catch (e) {
                return null;
            }
        })();
        return this._classSnapshotPromise;
    },

    /**
     * Group Firestore session docs by teamName and turn each team's events
     * into the {sessions: {sessionNumber: metrics}} shape that
     * processTeamsForLeaderboard expects. Each unique sessionId becomes one
     * "session" entry so progress deltas across runs still work.
     */
    _aggregateTeamsFromSessions(sessionsWithEvents, classNameOverride, classPreset) {
        const byTeam = new Map();

        // classNameOverride: undefined → scope to the init()-selected class
        // (unchanged behaviour); null → no class filter (the snapshot
        // publisher pre-groups sessions by class itself).
        const classFilter = (classNameOverride === undefined) ? this.className : classNameOverride;
        // classPreset: undefined → the page's class preset (init); a preset
        // id → that class's (the snapshot publisher scores each class with
        // its own). A research arm overrides either (_presetForSession).

        // ONE POOL PER TEAM RUN, NOT ONE ENTRY PER DEVICE PAGE-SESSION.
        //
        // An LA "session" is one device's page-load, so scoring each session
        // in isolation could never represent the TEAM metrics the breakdown
        // claims to show: the recorder's session holds the writing_submission
        // but no teammates' cases_info_sharing, and a single device's
        // contribution events are single-role — so processTeamsForLeaderboard
        // (which displays the latest session's breakdown) rendered
        // Turn Balance 0% and Info Sharing 0% for every real team, while
        // wordCount/consensus happened to land because they live in the
        // recorder's own session. Pool every device session of one team run
        // (team + scenario) and derive the metrics from the pooled events.
        //
        // Events are deduped by eventId while pooling: the platform writes
        // each event twice (live saveEvent + the next page load's
        // localStorage replay in firebase-service.js), and the same event
        // can arrive here via both the Firestore mirror and local blobs.
        for (const entry of (sessionsWithEvents || [])) {
            const session = entry.session || {};
            // Scope to the selected class: when a class is active, only count
            // sessions stamped with that class (_inClass).
            if (classFilter && !this._inClass(session)) continue;
            // Training runs (Week 0 "Ministry of Augmentation") never score:
            // competition starts fair in Week 1.
            if (this.isPracticeScenario(session.scenarioId)) continue;
            const teamName = session.teamName || 'Unknown Team';

            if (!byTeam.has(teamName)) {
                byTeam.set(teamName, {
                    id: teamName,
                    teamName,
                    sessions: {},
                    __pools: new Map()
                });
            }
            const bucket = byTeam.get(teamName);

            // Pool key: the team's run of one scenario. Sessions with no
            // scenario stamp keep their own entry (legacy behaviour).
            const poolKey = session.scenarioId || session.startTime ||
                session.sessionId || ('run_' + bucket.__pools.size);
            if (!bucket.__pools.has(poolKey)) {
                bucket.__pools.set(poolKey, {
                    scenarioId: session.scenarioId || null,
                    events: [],
                    loading: false,
                    seenEventIds: new Set(),
                    latestStart: null,
                    condition: null,
                    localUserWords: 0,
                    teamWordCount: null,
                    teamIntegrationScore: null
                });
            }
            const pool = bucket.__pools.get(poolKey);
            // FirebaseService marks an entry whose events the page has not
            // finished reading (eventsComplete: false; the read bound at the
            // top of firebase-service.js). Entries without the key — local
            // blobs, older callers — are whole.
            if (entry.eventsComplete === false) pool.loading = true;
            for (const e of (entry.events || [])) {
                const id = e && e.eventId;
                if (id) {
                    if (pool.seenEventIds.has(id)) continue;
                    pool.seenEventIds.add(id);
                }
                pool.events.push(e);
            }
            if (session.startTime &&
                (!pool.latestStart || session.startTime > pool.latestStart)) {
                pool.latestStart = session.startTime;
            }
            // Carry the ARM onto the pool. The pooled run is scored
            // through _deriveSessionMetrics with a synthetic session, so a
            // condition left behind here reaches the arm gate as `undefined`
            // and every AR_SYMMETRIC team is "Critical: Almost no information
            // sharing" again on the hub, in generateHealthAlerts, and in the
            // standings published to students. Only a RESOLVED arm counts
            // (la-module stamps 'not_assigned' when there is none), and only a
            // unanimous one: if two devices of one run disagree, sharing was
            // possible for someone, so the pool stays measurable — the
            // pre-gate default the arm gate's own test pins for the asymmetric arm.
            if (session.condition && session.condition !== 'not_assigned') {
                if (pool.condition === null) pool.condition = session.condition;
                else if (pool.condition !== session.condition) pool.condition = 'mixed';
            }
            // Word-count evidence carried by individual sessions (see
            // getLocalCompletedSessions): keep the strongest of each kind.
            if (typeof session.__localUserWordCount === 'number') {
                pool.localUserWords = Math.max(pool.localUserWords, session.__localUserWordCount);
            }
            if (typeof session.__teamWordCount === 'number') {
                pool.teamWordCount = session.__teamWordCount;
            }
            if (typeof session.__teamIntegrationScore === 'number') {
                pool.teamIntegrationScore = session.__teamIntegrationScore;
            }
        }

        for (const bucket of byTeam.values()) {
            for (const [poolKey, pool] of bucket.__pools) {
                // Still loading. The read bound fills a window newest first,
                // a lesson or two per visit on a device that holds none of it
                // yet, so a run can be short of some of its devices' events.
                // Scored, it would be rated from part of its log; dropped, it
                // would silently shrink the Done column and the standings
                // students see, which is what a bound that read only the
                // newest 30 sessions did to every earlier week. It is counted
                // instead (loadingRuns): the hub says how many are still
                // loading and publishClassSnapshots waits for them.
                if (pool.loading) {
                    bucket.loadingRuns = (bucket.loadingRuns || 0) + 1;
                    continue;
                }
                // Completion gate, mirroring getLocalCompletedSessions'
                // rule (line ~1286: a run counts once scenario_completion is
                // in its log). Session docs are written at scenario START and
                // events stream live, so the unfiltered pool scored every
                // just-opened run as the team's NEWEST finished session —
                // minutes into a lesson the whole class's scores collapsed,
                // tripped the -20 progressDelta health check, and every team
                // read "Critical: performance decline" for doing nothing
                // wrong (the Done column counted the phantom run too, and
                // publishClassSnapshots pushed the same misread to students).
                // A writing_submission also qualifies: legacy runs predate
                // the completion event, and a pool carrying submitted work
                // has real evidence to score.
                const completed = pool.events.some((e) => e &&
                    (e.eventType === 'scenario_completion' || e.eventType === 'writing_submission'));
                if (!completed) {
                    bucket.hasInProgressRun = true;
                    continue;
                }
                const sessionLike = {
                    scenarioId: pool.scenarioId,
                    startTime: pool.latestStart,
                    // See the pool's `condition`: without it
                    // _deriveSessionMetrics' symmetric gate reads
                    // undefined. null (no resolved arm) stays measurable.
                    condition: pool.condition
                };
                if (pool.localUserWords > 0) sessionLike.__localUserWordCount = pool.localUserWords;
                if (pool.teamWordCount !== null) sessionLike.__teamWordCount = pool.teamWordCount;
                if (pool.teamIntegrationScore !== null) sessionLike.__teamIntegrationScore = pool.teamIntegrationScore;

                const rawMetrics = this._deriveSessionMetrics(sessionLike, pool.events);
                // The pool's arm (sessionLike.condition) decides the preset:
                // a research team scores with the default whatever its class
                // chose.
                const preset = this._presetForSession(sessionLike, classPreset);

                bucket.sessions[poolKey] = {
                    sessionId: poolKey,
                    scenarioId: pool.scenarioId,
                    compositeScore: this.calculateCompositeScore(rawMetrics, this.WEIGHT_PRESETS[preset]),
                    ...rawMetrics,
                    breakdown: this.calculateScoreBreakdown(rawMetrics),
                    weights: this.weightsRecord(preset),
                    timestamp: pool.latestStart
                };
            }
            delete bucket.__pools;
        }

        return Array.from(byTeam.values());
    },

    /**
     * The newest of each station, of a team's reports or of the scores that go
     * with them. A report that goes on in a later lesson is handed in by that
     * lesson's end too, whole: with both counted, the words of the first
     * counted twice. An event that names no station stands by itself.
     */
    _newestPerStation(events) {
        const newest = new Map();
        events.forEach((e, i) => {
            const at = e.data && e.data.locationIndex;
            const station = (at === undefined || at === null) ? 'event ' + i : at;
            const was = newest.get(station);
            if (!was || String(e.timestamp || '') >= String(was.timestamp || '')) newest.set(station, e);
        });
        return Array.from(newest.values());
    },

    /**
     * Derive the 6 core LA metrics for ONE session from its raw event log.
     * Shared by the Firestore aggregation (teacher hub) and the local
     * completed-session evidence path (student progress page) so both
     * surfaces count the exact same things from the exact same events.
     */
    _deriveSessionMetrics(session, events) {
        events = events || [];

        // word_count: sum of the words the team actually submitted, best
        // evidence first:
        //   1. the user-content count from the local device's persisted responses
        //      (structured-template prose excluded — see
        //      getLocalCompletedSessions, writer device only);
        //   2. the session's own writing_submission events (may be missing:
        //      the 30s pending-submit window can outlive the completion
        //      screen, and only the transaction winner logs the event);
        //   3. the shared team-submission truth read back from the finalized
        //      team draft docs (covers non-writer teammates' devices).
        // One writing_submission per SUBMISSION, not per log: the finalize
        // analytics can be logged twice for one pending doc (the dedupe
        // marker in app.js _markWritingAnalyticsCommitted is in-memory only,
        // so a later page load that replays the finalized doc logs again).
        // The pending doc id is the honest identity of one submission.
        const seenSubmissions = new Set();
        const writingEvents = this._newestPerStation(events.filter(e => {
            if (e.eventType !== 'writing_submission') return false;
            const key = (e.data && e.data.pendingSubmissionId) || e.eventId ||
                ('loc' + (e.data && e.data.locationIndex));
            if (seenSubmissions.has(key)) return false;
            seenSubmissions.add(key);
            return true;
        }));
        const eventWordCount = writingEvents
            .reduce((sum, e) => sum + ((e.data && e.data.wordCount) || 0), 0);
        let wordCount = eventWordCount;
        if (typeof session.__localUserWordCount === 'number' && session.__localUserWordCount > 0) {
            wordCount = session.__localUserWordCount;
        } else if (wordCount === 0 && typeof session.__teamWordCount === 'number') {
            wordCount = session.__teamWordCount;
        }

        // info_sharing_events: count actual info-sharing events. The old
        // filter counted 'cases_collaborative_contribution' +
        // 'collaborative_action' — generic role actions, not sharing — while
        // the LA module (getSessionSummary) defines the metric as the count
        // of 'cases_info_sharing' events. Read the metric the app records.
        const infoSharingEvents = events.filter(e =>
            e.eventType === 'cases_info_sharing'
        ).length;

        // consensus_reached: read the DECISION stream, exactly as
        // la-module#getConsensusReached does.
        //
        // The check does not key off `location_consensus`: that event's
        // producer (la-module#trackLocationConsensus) writes `!!submitted` and
        // all four call sites in app.js pass a hard `true`, so the marker fires
        // on every submission and the test would really be "did the team submit
        // anything": a team that split 2-2 and had the tie broken for them —
        // which the app itself scores consensusReached:false — would still collect
        // the 15-point consensusBonus and the "Consensus Builders" badge. Score
        // the votes instead: consensus holds only if EVERY decision at every
        // location was unanimous.
        const decisionEvents = events.filter(e => e && (
            e.eventType === 'cases_negotiation' ||
            e.eventType === 'decision_made' ||
            e.eventType === 'consensus_reached'
        ));
        // `consensus_reached` carries no `consensusReached` field — the event
        // type IS the claim (it is only logged when consensus was
        // reached). Demanding the field would score the one
        // event that means "they agreed" as a disagreement.
        const agreed = (e) => e.eventType === 'consensus_reached' ||
            !!(e.data && e.data.consensusReached === true);
        const consensusReached = decisionEvents.length > 0
            ? decisionEvents.every(agreed)
            // Fallback for a scenario with no decision points at all: a joint
            // written output stands as TACIT consensus, matching la-module.
            : events.some(e => e.eventType === 'writing_submission');

        // The core hint count includes requests for vocabulary help.
        const hintsUsed = events.filter(e => e.eventType === 'hint_usage' ||
            (e.eventType === 'vocabulary_interaction' &&
                ['tap', 'view', 'audio_play', 'definition_expand'].includes(e.data?.action))
        ).length;

        const firstInputs = events.filter(e => e.eventType === 'time_to_first_input')
            .map(e => Number.isFinite(e.data?.timeToFirstInputMs)
                ? e.data.timeToFirstInputMs / 1000 : e.data?.timeToFirstInputSec)
            .filter(n => Number.isFinite(n) && n >= 0);
        const timeToFirstInputSec = firstInputs.length
            ? Math.round(firstInputs.reduce((sum, n) => sum + n, 0) / firstInputs.length) : null;

        const ratios = writingEvents.map(e => e.data?.professionalVocabRatio).filter(Number.isFinite);
        const profVocabRatio = ratios.length
            ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length : null;

        // turn_balance: approximate from role-tagged contribution events.
        // Mirror the LA module's own contribution set (calculateTurnBalance)
        // instead of only 'cases_collaborative_contribution' so real sessions
        // don't flatline at 0.
        // The third copy, now reading the same canon as the other two
        // (js/contribution-types.js). The copy here was the closest to right and
        // still differed: it omitted writing_submission.
        const CT = (typeof window !== 'undefined') && window.MARSVET_ContributionTypes;
        const CONTRIBUTION_TYPES = CT ? CT.list() : [
            'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
            'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'
        ];
        const roleCounts = {};
        for (const e of events) {
            if (CONTRIBUTION_TYPES.indexOf(e.eventType) !== -1 && e.data && e.data.role) {
                roleCounts[e.data.role] = (roleCounts[e.data.role] || 0) + 1;
            }
        }
        const turnBalance = this._giniTurnBalance(Object.values(roleCounts));

        // Integration quality: the score CASES persists at submission
        // (cases_info_integration_validation, 0–1). Averaged and expressed
        // 0–100 so the progress page can weight "impact" by the quality of
        // what was actually written — a gibberish run floors the score near zero.
        // Exclude events the validator marked UNVALIDATED.
        //
        // Those are the two capped-at-0.5 paths, and 0.5 there means "could
        // not be verified", not "earned 50%". Averaging them in would score a
        // location nobody could check as a middling result. Excluding them
        // keeps the mean over locations that were actually assessed — which is
        // what the average has always silently been, since before the
        // unvalidated marker existed those paths emitted nothing at all.
        //
        // The genuine zeros (no submission, empty template, too short) are NOT
        // excluded: they carry no flag because they were checked and earned a
        // zero, and counting them is the point of the M fix.
        const integrationEvents = this._newestPerStation(events.filter(e =>
            (e.eventType === 'cases_info_integration_validation' ||
             e.eventType === 'cases_integration_validation') &&
            !(e.data && e.data.unvalidated === true)
        ));
        let integrationScore = null;
        if (integrationEvents.length > 0) {
            const avg = integrationEvents.reduce((sum, e) => {
                let s = (e.data && typeof e.data.score === 'number') ? e.data.score : 0;
                if (s <= 1) s = s * 100;   // emitted 0–1; tolerate 0–100
                return sum + Math.max(0, Math.min(100, s));
            }, 0) / integrationEvents.length;
            integrationScore = Math.round(avg);
        } else if (typeof session.__teamIntegrationScore === 'number') {
            // No local integration events (integration is validated on the
            // writer device) — use the score the team submission recorded.
            integrationScore = session.__teamIntegrationScore;
        }

        return {
            wordCount,
            turnBalance,
            infoSharingEvents,
            // Was that infoSharingEvents 0 measured, or impossible?
            // The share button lives only in renderAsymmetricConditionContent
            // (app.js routes AR_SYMMETRIC to renderSymmetricConditionContent,
            // which has none), so no cases_info_sharing event can EVER be
            // recorded in that arm. Read as evidence, the architectural zero
            // flagged every symmetric team "Critical: Almost no information
            // sharing" on the teacher's board, permanently, from week 1.
            //
            // Taken from the SESSION's own stamped arm, never from
            // ConditionSystem: on the hub that reflects the teacher's device,
            // which has no assignment. Exact match, not includes() — the
            // string 'AR_ASYMMETRIC' contains 'SYMMETRIC', a trap the sibling
            // exporter documents. An unresolved arm stays measurable, so
            // legacy sessions with no stamp behave exactly as before.
            //
            // The arm was the only test, and the arm is not the only place
            // the button is missing: _shareButtonShown also reads what the
            // run's stations showed.
            infoSharingMeasurable: this._shareButtonShown(session.condition, events),
            consensusReached,
            hintsUsed,
            timeToFirstInputSec,
            professionalVocabRatio: profVocabRatio,
            integrationScore
        };
    },

    /**
     * Was the "Mark shared with my team" button on screen in this run?
     *
     * Information sharing is scored only where it could happen. The button
     * exists only in the role-divided briefing. Where every role's
     * information is shown, showRoleActions renders the shared brief
     * (renderSymmetricConditionContent), which has no button, so no
     * cases_info_sharing event can be recorded and a 0 says nothing about
     * the team. That is the AR_SYMMETRIC arm, and it is also a class with no
     * research arm that its teacher set to Shared information
     * (classes[i].infoMode, applied on the device by app.js
     * _sharedInformation). Those sessions say not_assigned, so the arm test
     * kept the sharing weight and the teams could not score above 75.
     *
     * The run's own station_content_delivered events record which briefing
     * each station showed (contentType 'shared' or 'role-specific',
     * visibility 'shared' or 'role'). A run whose every delivery was shared
     * had no button anywhere. One role-divided delivery means a button was on
     * someone's screen, so sharing stays measurable, as it does when the
     * devices of one run disagree on the arm. A run with no delivery events
     * (an older client, a log without them) keeps the arm test alone.
     *
     * @param {string|null} condition - the run's arm
     * @param {Array} events - the run's events
     * @returns {boolean} false when no share button was ever shown
     */
    _shareButtonShown(condition, events) {
        if (condition === 'AR_SYMMETRIC') return false;
        let shared = 0;
        let roleDivided = 0;
        for (const e of (events || [])) {
            if (!e || e.eventType !== 'station_content_delivered') continue;
            const d = e.data || {};
            if (d.contentType === 'shared' || d.visibility === 'shared') shared++;
            else roleDivided++;
        }
        return !(shared > 0 && roleDivided === 0);
    },

    /**
     * 1 - Gini coefficient over per-role counts, clamped to [0, 1]. Balanced
     * (equal counts across roles) → 1; one role dominates → near 0.
     *
     * The function normalised by WHO SPOKE rather than by the team.
     *
     * The caller builds `roleCounts` from observed events, so only roles that
     * actually contributed appear. Three teammates taking twelve turns each
     * while a fourth said nothing produced Gini over [12,12,12] = 0, i.e.
     * balance 1.0 — a PERFECT score for a team with a silent member. The
     * leaderboard therefore disagreed with the student's own view, which pads
     * the silent role in and reads 0.67.
     *
     * The turn-balance test says the module "is a DIFFERENT metric and is
     * left alone… so the next reader does not 'unify' four formulas into
     * three": the formula really is a Gini and not the mean-deviation the
     * other three use. The DEFECT is the same one fixed there: normalising
     * by who spoke instead of by the team. So the formula stays a Gini and
     * the input is padded.
     *
     * Padded to CAPACITY, not presence: the leaderboard is scoring, and an absent
     * teammate must count against the team (see js/team-size.js). Never fewer
     * slots than roles that actually contributed, so a stale team size cannot
     * drive the coefficient past its own range.
     */
    _giniTurnBalance(counts) {
        const nonZero = (counts || []).filter(c => c > 0);
        if (nonZero.length < 2) return 0;
        const capacity = (window.TeamSize && typeof window.TeamSize.capacity === 'function')
            ? window.TeamSize.capacity() : 4;
        const slots = Math.max(2, nonZero.length,
            (typeof capacity === 'number' && capacity > 0) ? capacity : 4);
        const padded = nonZero.slice();
        while (padded.length < slots) padded.push(0);
        const sorted = [...padded].sort((a, b) => a - b);
        const n = sorted.length;
        const sum = sorted.reduce((s, v) => s + v, 0);
        if (sum === 0) return 0;
        let cumulativeDiff = 0;
        for (let i = 0; i < n; i++) {
            cumulativeDiff += (2 * (i + 1) - n - 1) * sorted[i];
        }
        const gini = cumulativeDiff / (n * sum);
        return Math.max(0, Math.min(1, 1 - gini));
    },

    // ========================================
    // LOCAL COMPLETED-SESSION EVIDENCE
    // ========================================
    // The student progress page has no Firestore access (and students may
    // not read the sessions/events collections anyway), so its Standings,
    // header KPIs and Growth bars all derive from the SAME local evidence:
    // the analytics session logs the local device recorded, restricted to
    // sessions that actually reached completion (they contain the
    // scenario_completion event app.js logs on the completion screen).

    /**
     * Words the team actually typed for a scenario, from the persisted
     * responses store. For structured templates only the user-filled field
     * values count (the template's own prose is scaffolding, not student
     * writing); for the plain textarea the whole draft is user content.
     * Used as fallback when a completed session's event log carries no
     * writing_submission (see _deriveSessionMetrics).
     *
     * Three shapes per station key, best evidence first:
     *   `<key>__userWords`  a number — the writer's own user-content count,
     *                       stashed on a NON-writer's device by the finalize
     *                       listener (app.js _onPendingSubmissionFinalized).
     *                       That device holds only the SERIALIZED template
     *                       text, so without the stash the printed template got
     *                       counted as student writing.
     *   `<key>__structured` the raw field values typed on the local device.
     *   `<key>`             a plain textarea draft: all of it is user content.
     */
    _userContentWordCount(scenarioId) {
        if (!scenarioId) return 0;
        try {
            const all = JSON.parse(localStorage.getItem('marsvet-responses') || '{}');
            const bucket = all[scenarioId];
            if (!bucket || typeof bucket !== 'object') return 0;
            const countWords = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
            let total = 0;
            for (const key of Object.keys(bucket)) {
                if (key.endsWith('__structured') || key.endsWith('__userWords')) continue;
                const stashedWords = Number(bucket[key + '__userWords']);
                const structured = bucket[key + '__structured'];
                if (Number.isFinite(stashedWords) && stashedWords >= 0) {
                    total += stashedWords;
                } else if (structured && Array.isArray(structured.fields)) {
                    total += countWords(structured.fields.join(' '));
                } else {
                    total += countWords(bucket[key]);
                }
            }
            return total;
        } catch (e) {
            return 0;
        }
    },

    // Shared team-submission truth, fetched once per page load from the
    // finalized teamDrafts docs (app.js _finalizeTeamDraft writes them at
    // submit time with submitted:true + wordCount + integrationScore). The map
    // is what lets a NON-writer teammate's device — which never logs the
    // team's writing_submission locally — still report the team's real
    // submitted words and quality. Everything here is defensive: no SDK,
    // no network, no docs → empty map → callers use local data only.
    _teamTruth: null,
    _teamTruthPromise: null,

    primeTeamSubmissionTruth() {
        if (this._teamTruthPromise) return this._teamTruthPromise;
        this._teamTruthPromise = (async () => {
            const truth = new Map();
            this._teamTruth = truth;
            try {
                if (typeof firebase === 'undefined' || !firebase.firestore) return truth;
                // As fetchPublishedClassTeams starts it.
                const fb = MV.fb.ensure({ appCheck: 'ifCreated', onMissingConfig: 'null' });
                if (!fb) return truth;

                // Channel key mirrors app.js marsvetTeamChannelKey: team id,
                // else team code, else no shared channel at all.
                let teamId = null, teamCode = null;
                try {
                    const blob = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                    teamId = (blob && blob.teamId) || null;
                    teamCode = (blob && blob.teamCode) || null;
                } catch (e) { /* no team blob */ }
                const channel = (typeof window.marsvetTeamChannelKey === 'function')
                    ? window.marsvetTeamChannelKey(teamId, teamCode)
                    : (teamId ? String(teamId)
                        : (teamCode ? 'code_' + String(teamCode).trim().toUpperCase() : 'noteam'));
                if (!channel || channel === 'noteam') return truth;

                const db = fb.db;
                const snap = await Promise.race([
                    db.collection('teamDrafts')
                        .where('teamId', '==', String(channel))
                        .get()
                        .catch(() => null),
                    new Promise(resolve => setTimeout(() => resolve(null), 5000))
                ]);
                if (!snap || !snap.docs) return truth;

                // One finalized doc per (scenario, location) — sum words and
                // average integration per scenario. The submitted location
                // indexes ride along so a fresh device can tell a fully
                // finished scenario from a partial run when it synthesizes
                // evidence the localStorage never saw.
                const perScenario = new Map();
                for (const doc of window.MarsErasure.keep(snap.docs)) {
                    const d = doc.data() || {};
                    if (d.submitted !== true || !d.scenarioId) continue;
                    const cur = perScenario.get(d.scenarioId) ||
                        { wordCount: 0, scores: [], locs: new Set(), submittedAt: null, reports: [] };
                    cur.wordCount += Number(d.wordCount) || 0;
                    // When the scenario was finished, from the docs
                    // themselves. A device-switched student has no local
                    // session record, so every Journey chapter synthesized
                    // from the map fell back to Date.now() and six weeks of
                    // work all read as done today. Latest station wins: that
                    // is when the scenario was completed.
                    const at = Number(d.submittedAt) || Number(d.updatedAt) || 0;
                    if (at > 0 && (cur.submittedAt === null || at > cur.submittedAt)) {
                        cur.submittedAt = at;
                    }
                    if (typeof d.integrationScore === 'number' && isFinite(d.integrationScore)) {
                        // stored 0–1 by contract; tolerate 0–100
                        const s = d.integrationScore <= 1 ? d.integrationScore * 100 : d.integrationScore;
                        cur.scores.push(Math.max(0, Math.min(100, s)));
                    }
                    const locIdx = Number.isInteger(d.locationIndex)
                        ? d.locationIndex
                        : (() => { const m = /__loc(\d+)$/.exec(doc.id || ''); return m ? +m[1] : null; })();
                    if (locIdx !== null) cur.locs.add(locIdx);
                    if (locIdx !== null && typeof d.text === 'string' && d.text.trim()) {
                        cur.reports.push({ loc: locIdx, text: d.text });
                    }
                    perScenario.set(d.scenarioId, cur);
                }
                for (const [sid, cur] of perScenario) {
                    truth.set(sid, {
                        wordCount: cur.wordCount,
                        integrationScore: cur.scores.length
                            ? Math.round(cur.scores.reduce((a, b) => a + b, 0) / cur.scores.length)
                            : null,
                        locationsSubmitted: cur.locs.size,
                        reports: cur.reports,
                        submittedAt: cur.submittedAt
                    });
                }
            } catch (e) {
                // Defensive by design: any failure means "no team truth" and
                // every caller silently keeps its local evidence.
            }
            return truth;
        })();
        return this._teamTruthPromise;
    },

    /**
     * The primed team-submission truth map (scenarioId → {wordCount,
     * integrationScore, locationsSubmitted, submittedAt}), or an empty Map when nothing
     * was primed. A device-switched student's localStorage is empty,
     * and the truth the map already fetched was discarded because it only
     * ever ANNOTATED local session records; the progress page now unions it
     * into the evidence base directly.
     */
    getTeamSubmissionTruth() {
        return (this._teamTruth instanceof Map) ? this._teamTruth : new Map();
    },

    /**
     * All locally recorded analytics sessions that reached completion, as
     * {session, events} entries — the same shape the Firestore feed uses,
     * so _aggregateTeamsFromSessions/_deriveSessionMetrics work on both.
     */
    /**
     * Practice scenarios (the Week 0 onboarding mission) never contribute to
     * points, standings or KPI metrics — they exist to teach the app, and
     * counting them would let the training week decide the leaderboard.
     * Cheap id-prefix check first (works on pages that never load
     * SCENARIOS_DATA, e.g. student-progress.html), then the data flag for any
     * future practice scenario with a different id shape.
     */
    isPracticeScenario(scenarioId) {
        if (!scenarioId) return false;
        if (String(scenarioId).indexOf('week0-') === 0) return true;
        try {
            const data = window.SCENARIOS_DATA;
            if (!data) return false;
            for (const key of Object.keys(data)) {
                const hit = (data[key].scenarios || []).find(s => s && s.id === scenarioId);
                if (hit) return hit.practice === true || hit.week === 0;
            }
        } catch (e) { /* fall through */ }
        return false;
    },

    localTeamScope() {
        const read = key => {
            try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (_) { return {}; }
        };
        const link = read('marsvet-active-class-session');
        const team = read('marsvet-team');
        return { teacherUid: link.teacherUid, className: link.className, classId: team.classId, teamId: team.teamId };
    },

    matchesLocalTeam(session, scope) {
        if (scope.teacherUid && session.teacherUid && scope.teacherUid !== session.teacherUid) return false;
        if (scope.teamId && session.teamId) return scope.teamId === session.teamId;
        if (scope.classId && session.classId) return scope.classId === session.classId;
        return !scope.className || !session.className || scope.className === session.className;
    },

    getLocalCompletedSessions() {
        try {
            const scope = this.localTeamScope();
            const index = JSON.parse(localStorage.getItem('la_sessions') || '[]');
            if (!Array.isArray(index)) return [];
            // Undo reopens a finished story without erasing its earlier visit to the completion screen.
            let done = null;
            try { done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios')); } catch (e) { /* use the events */ }
            const out = [];
            for (const sid of index) {
                let blob = null;
                try {
                    blob = JSON.parse(localStorage.getItem('la_session_' + sid) || 'null');
                } catch (e) { continue; }
                if (!blob || !blob.session || !this.matchesLocalTeam(blob.session, scope)) continue;
                const events = Array.isArray(blob.events) ? blob.events : [];
                const completed = events.some(e => e && e.eventType === 'scenario_completion');
                if (!completed) continue;
                if (Array.isArray(done) && !done.includes(blob.session.scenarioId)) continue;
                // Training runs are visible in the story/chapters view but
                // never in metrics or standings (see isPracticeScenario).
                if (this.isPracticeScenario(blob.session.scenarioId)) continue;
                const session = Object.assign({}, blob.session);
                // Attach the user-content word fallback: the final location's
                // writing_submission can be committed AFTER the student leaves
                // the page (30s pending window), so the event log may
                // undercount what was genuinely submitted.
                const userWords = this._userContentWordCount(session.scenarioId);
                if (userWords > 0) session.__localUserWordCount = userWords;
                // Attach the shared team-submission truth when it was primed
                // (primeTeamSubmissionTruth): non-writer teammates' devices
                // have no local record of the team's submitted words/quality.
                const truth = this._teamTruth && this._teamTruth.get(session.scenarioId);
                if (truth) {
                    session.__teamWordCount = truth.wordCount;
                    session.__teamIntegrationScore = truth.integrationScore;
                }
                out.push({ session, events });
            }
            return out;
        } catch (e) {
            console.error('[Leaderboard] Error reading local sessions:', e);
            return [];
        }
    },

    /**
     * Per-session metric records for one team's locally completed sessions.
     * The records are the single evidence base the progress page uses for its
     * header KPIs (Scenarios / Words Written / Impact Score) and Growth
     * bars, and it is the same data the Standings tab aggregates — so the
     * three surfaces can never disagree about what happened.
     *
     * @param {string|null} teamName - team to filter by; falsy/'Your Team'
     *   keeps every locally recorded session (solo-device tolerance, same
     *   rule the page always used).
     * @returns {Array} sorted oldest→newest
     */
    getLocalSessionMetrics(teamName) {
        const tolerant = !teamName || teamName === 'Your Team';
        const entries = this.getLocalCompletedSessions().filter(({ session }) =>
            tolerant || session.teamName === teamName);
        const records = entries.map(({ session, events }) => {
            const raw = this._deriveSessionMetrics(session, events);
            const preset = this._presetForSession(session);
            return Object.assign({
                sessionId: session.sessionId || null,
                scenarioId: session.scenarioId || null,
                teamName: session.teamName || null,
                timestamp: session.startTime || null,
                compositeScore: this.calculateCompositeScore(raw, this.WEIGHT_PRESETS[preset]),
                weights: this.weightsRecord(preset)
            }, raw);
        });
        records.sort((a, b) =>
            new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
        return records;
    },

    /**
     * True when the "scenario done" markers exist but no analytics evidence
     * does — e.g. every completion happened in guest mode (no data
     * collection) or the analytics store was cleared. Lets the UI show a
     * truthful empty state instead of the generic "complete sessions" nudge.
     */
    hasUntrackedCompletions() {
        try {
            const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            if (!Array.isArray(done)) return false;
            // Practice completions are deliberately absent from the metrics
            // evidence (getLocalCompletedSessions skips them), so they must
            // not count as "done but untracked" either — otherwise every
            // student between the Week 0 session and their first real
            // completion would see the false "played as a guest" message.
            const real = done.filter(id => !this.isPracticeScenario(id));
            if (real.length === 0) return false;
        } catch (e) {
            return false;
        }
        return this.getLocalCompletedSessions().length === 0;
    },

    /**
     * True when the team has sent a report of a story that counts. A lesson
     * that the teacher (or the clock) ends before the completion screen leaves
     * no completed session on the device, and still the reports are in: the
     * empty standings then say that the teacher publishes them, not "complete
     * sessions". Reads what primeTeamSubmissionTruth has fetched.
     */
    hasSentReports() {
        return Array.from(this._teamTruth || []).some(([scenarioId, sent]) =>
            sent.locationsSubmitted > 0 && !this.isPracticeScenario(scenarioId));
    },

    /**
     * Merge locally recorded completed sessions into a team list (either the
     * Firestore aggregate or the localStorage store). Sessions are keyed by
     * startTime||sessionId on both sides, so a session that synced to the
     * server AND exists locally is counted once.
     */
    _mergeLocalCompletedSessions(teams) {
        const localEntries = this.getLocalCompletedSessions();
        if (localEntries.length === 0) return teams;
        const localTeams = this._aggregateTeamsFromSessions(localEntries);
        const byName = new Map();
        for (const t of teams) {
            byName.set(t.teamName || t.id, t);
        }
        for (const lt of localTeams) {
            const existing = byName.get(lt.teamName);
            if (!existing) {
                teams.push(lt);
                byName.set(lt.teamName, lt);
                continue;
            }
            if (!existing.sessions) existing.sessions = {};
            for (const [key, metrics] of Object.entries(lt.sessions)) {
                if (!(key in existing.sessions)) existing.sessions[key] = metrics;
            }
        }
        return teams;
    },

    /**
     * Process teams for leaderboard display
     */
    processTeamsForLeaderboard(teams) {
        // Get latest metrics for each team
        const processed = teams.map(team => {
            const sessions = Object.values(team.sessions || {});
            // Sort newest-first. Prefer timestamp when present (Firestore
            // path populates it) and fall back to numeric sessionId compare
            // for legacy localStorage sessions keyed by integer.
            const sorted = sessions.sort((a, b) => {
                const ta = new Date(a.timestamp || 0).getTime();
                const tb = new Date(b.timestamp || 0).getTime();
                if (ta || tb) return tb - ta;
                return (b.sessionId || 0) - (a.sessionId || 0);
            });
            const latest = sorted[0];
            const previous = sorted[1];

            const entry = {
                teamId: team.id,
                teamName: team.teamName || 'Unknown',
                compositeScore: latest?.compositeScore || 0,
                previousScore: previous?.compositeScore ?? null,
                progressDelta: this.calculateProgressDelta(
                    latest?.compositeScore || 0,
                    previous?.compositeScore
                ),
                breakdown: latest?.breakdown || {},
                sessionCount: sessions.length,
                lastSession: latest?.sessionId || 0
            };
            // The weights the shown score was computed with, when the session
            // record carries them (records scored before presets do not).
            if (latest && latest.weights) entry.weights = latest.weights;
            // Runs not scored yet because their events are still loading on
            // the local device (_aggregateTeamsFromSessions).
            if (team.loadingRuns) entry.loadingRuns = team.loadingRuns;
            // No finished run yet: the completion gate keeps an open run out
            // of scoring, so there is nothing to rate. The team is shown as
            // pending, not as 0% with a Warning (Codex QA, 18 Dec 2026: four
            // shares and no report read "0% Sharing · Warning").
            if (sessions.length === 0) entry.pending = true;
            return entry;
        });

        // Sort by composite score; a team still pending goes after every
        // scored one.
        processed.sort((a, b) => (a.pending === true) - (b.pending === true)
            || b.compositeScore - a.compositeScore);

        this._assignRanks(processed);

        return processed;
    },

    /**
     * Get adjacent teams for student view: the team itself and the ONE team
     * on either side of it (±1), every other team pseudonymised. The ethical-
     * visibility rule of the design: a student sees the two teams adjacent
     * to their own, never the full standings (the teacher view has those).
     */
    async getAdjacentTeams(teamId, range = 1) {
        const allTeams = await this.getAllTeams();
        const currentIndex = allTeams.findIndex(t => t.teamId === teamId);

        if (currentIndex === -1) {
            return { currentTeam: null, adjacentTeams: [], totalTeams: allTeams.length };
        }

        const currentTeam = allTeams[currentIndex];

        // Get teams within range
        const startIndex = Math.max(0, currentIndex - range);
        const endIndex = Math.min(allTeams.length - 1, currentIndex + range);

        const adjacentTeams = allTeams.slice(startIndex, endIndex + 1)
            .filter(t => t.teamId !== teamId)
            .map((team, i) => ({
                ...team,
                // Anonymize other teams
                displayName: this.ANONYMOUS_NAMES[i % this.ANONYMOUS_NAMES.length],
                isCurrentTeam: false
            }));

        return {
            currentTeam: { ...currentTeam, isCurrentTeam: true },
            adjacentTeams,
            totalTeams: allTeams.length,
            visibleRange: { start: startIndex + 1, end: endIndex + 1 }
        };
    },

    // ========================================
    // ACHIEVEMENTS
    // ========================================

    /**
     * Check achievements for a team.
     *
     * NOT WIRED: nothing in the app calls checkAchievements or saveAchievements,
     * so no real session ever earns a badge — the only writer of
     * stored.achievements is loadMockData (demo mode). The Growth tab on
     * student-progress.html renders its own badge set instead.
     */
    checkAchievements(metrics, history = []) {
        const earned = [];

        for (const [id, achievement] of Object.entries(this.ACHIEVEMENTS)) {
            if (achievement.condition(metrics, history)) {
                earned.push({
                    ...achievement,
                    earnedAt: new Date(),
                    sessionId: metrics.sessionId
                });
            }
        }

        return earned;
    },

    /**
     * Get team's earned achievements. Outside demo mode the list is always []
     * (see checkAchievements). The only caller chain — renderStudentDashboard
     * / getWeeklySnapshot from student-progress.html — passes
     * showAchievements:false, so the ACHIEVEMENTS badge card is never
     * rendered in real mode; the Growth tab draws its own static badge grid.
     */
    async getTeamAchievements(teamId) {
        const stored = this.getStoredData();
        return stored.achievements?.[teamId] || [];
    },

    /**
     * Save new achievements. NOT WIRED — no caller in the app (see
     * checkAchievements).
     */
    saveAchievements(teamId, achievements) {
        const stored = this.getStoredData();

        if (!stored.achievements) stored.achievements = {};
        if (!stored.achievements[teamId]) stored.achievements[teamId] = [];

        // Only add new achievements
        const existingIds = new Set(stored.achievements[teamId].map(a => a.id));
        const newAchievements = achievements.filter(a => !existingIds.has(a.id));

        stored.achievements[teamId].push(...newAchievements);
        this.setStoredData(stored);

        return newAchievements;
    },

    // ========================================
    // HEALTH ALERTS (TEACHER)
    // ========================================

    /**
     * Generate health alerts for all teams
     */
    async generateHealthAlerts(teams) {
        // The teacher view reads the standings and then passes them in: the
        // two calls must not run side by side, each reading the class's 500
        // sessions with their events, or every refresh pays for it twice.
        const allTeams = Array.isArray(teams) ? teams : await this.getAllTeams();
        const alerts = [];

        for (const team of allTeams) {
            // Nothing scored yet: no advice from scores that do not exist.
            if (team && (team.pending === true || team.paper)) continue;
            const alertLevel = this.assessTeamHealth(team);

            if (alertLevel !== 'healthy') {
                alerts.push({
                    id: `${team.teamId}-${Date.now()}`,
                    teamId: team.teamId,
                    teamName: team.teamName,
                    alertLevel,
                    metrics: this.getAlertMetrics(team),
                    recommendation: this.getRecommendation(team, alertLevel),
                    createdAt: new Date(),
                    addressedAt: null
                });
            }
        }

        return alerts.sort((a, b) => {
            const levels = { critical: 0, warning: 1, healthy: 2 };
            return levels[a.alertLevel] - levels[b.alertLevel];
        });
    },

    /**
     * Assess team health level using core metrics
     */
    assessTeamHealth(team) {
        const { critical, warning } = this.ALERT_THRESHOLDS;
        const breakdown = team.breakdown || {};
        // Compare turn balance on the RAW 0–1 scale the thresholds are
        // authored on. The old `breakdown.turnBalance < threshold * 100`
        // compared the display score (normalized 0.5→0, 1.0→100) against a
        // raw threshold ×100: 30 on the display scale is raw 0.65, so teams
        // with perfectly workable balance (raw 0.30–0.65) rendered as
        // Critical. Older cached breakdowns lack the raw field — recover it
        // by inverting the normalize.
        const rawBalance = (typeof breakdown.turnBalanceRaw === 'number')
            ? breakdown.turnBalanceRaw
            : 0.5 + ((breakdown.turnBalance || 0) / 100) * 0.5;
        // The same shape of mistake as the turn-balance one above, one
        // level further out. AR_SYMMETRIC has no share affordance at all, so
        // breakdown.infoSharing is 0 for every symmetric team forever, and
        // the sharing threshold is unconditionally tripped: half the study's classes
        // sat permanently at "Critical" on the teacher's board, from week 1,
        // no matter how well they worked. Skip the component where the arm
        // cannot produce it. Cached breakdowns from before the flag existed lack
        // the field and stay measurable — unchanged behaviour.
        const sharingMeasurable = breakdown.infoSharingMeasurable !== false;

        // Critical conditions
        if (rawBalance < critical.turnBalance ||
            team.progressDelta < critical.progressDelta ||
            (sharingMeasurable &&
             breakdown.infoSharing < this.normalize(critical.infoSharingEvents, 0, 8))) {
            return 'critical';
        }

        // Warning conditions
        if (rawBalance < warning.turnBalance ||
            team.progressDelta < warning.progressDelta ||
            (sharingMeasurable &&
             breakdown.infoSharing < this.normalize(warning.infoSharingEvents, 0, 8)) ||
            this._stagnant(team) || this._lowScore(team)) {
            return 'warning';
        }

        return 'healthy';
    },

    // The health badge sat beside the score and ignored it: a top team at
    // 75% holding steady read "Warning" (stagnant), and a team at 38% with
    // nothing else wrong read "Healthy". A team
    // holding steady in the green band is not stagnant, and a score in the
    // red band is never "Healthy". A team without a score (a breakdown alone)
    // is judged as before.
    _scoreOf(team) {
        return (team && typeof team.compositeScore === 'number' && isFinite(team.compositeScore))
            ? team.compositeScore : null;
    },
    _stagnant(team) {
        const score = this._scoreOf(team);
        return team.sessionCount >= 2 && Math.abs(team.progressDelta) < 5
            && !(score !== null && score >= this.SCORE_BANDS.good);
    },
    _lowScore(team) {
        const score = this._scoreOf(team);
        return score !== null && score < this.SCORE_BANDS.low;
    },

    /**
     * Get metrics that triggered alert (using core metrics)
     */
    // Entries are {key, fallback} pairs, resolved through the page's
    // i18n table at RENDER time (LeaderboardUI._t). Returning the English literals
    // directly would give a Greek teacher's fully localized
    // table English alert reasons — the actionable half.
    getAlertMetrics(team) {
        const metrics = [];
        const { critical, warning } = this.ALERT_THRESHOLDS;
        const breakdown = team.breakdown || {};
        // Raw 0–1 scale, same reasoning (and fallback) as assessTeamHealth —
        // the two must agree or the badge and its explanation diverge.
        const rawBalance = (typeof breakdown.turnBalanceRaw === 'number')
            ? breakdown.turnBalanceRaw
            : 0.5 + ((breakdown.turnBalance || 0) / 100) * 0.5;
        // Must move in lockstep with assessTeamHealth's copy — see the note
        // above about the badge and its explanation diverging.
        const sharingMeasurable = breakdown.infoSharingMeasurable !== false;

        if (rawBalance < critical.turnBalance) {
            metrics.push({ key: 'leaderboard.alert.turnBalance.critical', fallback: 'Critical: Very low turn balance' });
        } else if (rawBalance < warning.turnBalance) {
            metrics.push({ key: 'leaderboard.alert.turnBalance.warning', fallback: 'Low turn balance' });
        }

        if (sharingMeasurable) {
            if (breakdown.infoSharing < this.normalize(critical.infoSharingEvents, 0, 8)) {
                metrics.push({ key: 'leaderboard.alert.infoSharing.critical', fallback: 'Critical: Almost no information sharing' });
            } else if (breakdown.infoSharing < this.normalize(warning.infoSharingEvents, 0, 8)) {
                metrics.push({ key: 'leaderboard.alert.infoSharing.warning', fallback: 'Low information sharing' });
            }
        }

        if (team.progressDelta < critical.progressDelta) {
            metrics.push({ key: 'leaderboard.alert.decline.critical', fallback: 'Critical: Significant performance decline' });
        } else if (team.progressDelta < warning.progressDelta) {
            metrics.push({ key: 'leaderboard.alert.decline.warning', fallback: 'Performance declining' });
        }

        if (this._stagnant(team)) {
            metrics.push({ key: 'leaderboard.alert.stagnant', fallback: 'Progress stagnant for 2+ sessions' });
        }

        if (this._lowScore(team)) {
            metrics.push({ key: 'leaderboard.alert.lowScore', fallback: 'Low score (below 50%)' });
        }

        return metrics;
    },

    /**
     * Get intervention recommendation (using core metrics)
     */
    // Same shape change as getAlertMetrics: {key, fallback}, resolved
    // at render time so the guidance a Greek teacher acts on is Greek.
    getRecommendation(team, alertLevel) {
        const breakdown = team.breakdown || {};
        const { progressDelta, sessionCount } = team;

        if (breakdown.turnBalance < 50) {
            return { key: 'leaderboard.rec.rotation',
                fallback: 'Consider role rotation or discuss workload distribution with the team. Ensure all members have opportunities to contribute.' };
        }

        // Skipped where the arm cannot record sharing at all. The
        // wording is condition-neutral (in the symmetric arm nobody holds
        // unique role-specific information), but the ADVICE was not: every
        // symmetric team landed here, every time, so the one recommendation
        // their teacher ever saw was about a behaviour the app never gave
        // them a way to perform — and it displaced the recommendation that
        // matched their actual problem.
        if (breakdown.infoSharingMeasurable !== false && breakdown.infoSharing < 40) {
            return { key: 'leaderboard.rec.sharing',
                fallback: 'Review how the team shares findings aloud. Encourage every role to contribute what they found before the team writes.' };
        }

        if (!breakdown.consensusReached) {
            return { key: 'leaderboard.rec.consensus',
                fallback: 'Facilitate structured decision-making practice. Consider reviewing consensus-building strategies.' };
        }

        if (progressDelta < -10 && sessionCount >= 2) {
            return { key: 'leaderboard.rec.checkin',
                fallback: 'One-on-one check-in recommended to identify underlying issues affecting team performance.' };
        }

        if (this._stagnant(team)) {
            return { key: 'leaderboard.rec.plateau',
                fallback: 'Team progress has plateaued. Consider introducing new challenges or changing team dynamics.' };
        }

        if (this._lowScore(team)) {
            return { key: 'leaderboard.rec.lowScore',
                fallback: 'The score is low. Read the team’s last report with them, and ask each role to add what it found.' };
        }

        return { key: 'leaderboard.rec.monitor',
            fallback: 'Monitor team closely and provide encouragement.' };
    },

    // ========================================
    // STORAGE HELPERS
    // ========================================

    getStoredData() {
        try {
            const data = localStorage.getItem(this.STORAGE_KEY);
            return data ? JSON.parse(data) : { teams: {}, achievements: {}, preferences: {} };
        } catch (error) {
            console.error('[Leaderboard] Error reading storage:', error);
            return { teams: {}, achievements: {}, preferences: {} };
        }
    },

    setStoredData(data) {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
        } catch (error) {
            console.error('[Leaderboard] Error writing storage:', error);
        }
    },

    // ========================================
    // USER PREFERENCES
    // ========================================

    getPreferences() {
        const stored = this.getStoredData();
        return {
            showLeaderboard: true,
            ...stored.preferences
        };
    },

    setPreferences(prefs) {
        const stored = this.getStoredData();
        stored.preferences = { ...stored.preferences, ...prefs };
        this.setStoredData(stored);
    },

    // ========================================
    // EXCEL EXPORT (TEACHER) - Uses 6 Core LA Metrics
    // ========================================

    /** The header and one row per team, for MV.xlsx (js/shared/mv-xlsx.js). */
    async exportRows() {
        const teams = await this.getAllTeams();

        // Headers reflect the 6 core LA metrics per Implementation Guide.
        // The weights each Composite Score was computed with follow at the
        // END, so every earlier column keeps its position; they are blank for
        // an entry that carries none (a paper entry, or a score recorded
        // before the presets existed).
        const headers = [
            'Rank', 'Team Name', 'Composite Score',
            'Word Count Score (%)', 'Turn Balance Score (%)', 'Info Sharing Score (%)', 'Consensus Reached',
            'Hints Used', 'Mean Professional Vocabulary (%)',
            'Progress Delta', 'Session Count',
            'Scoring Preset', 'Weight Word Count', 'Weight Turn Balance',
            'Weight Info Sharing', 'Consensus Bonus', 'Score Basis'
        ];

        const noWeights = {};
        // A team with no finished run yet (pending) has no score: its
        // score cells are empty, not 0, as on the board.
        const rows = teams.map(team => {
            const weights = this.effectiveWeights(team.weights, team.breakdown) || noWeights;
            if (team.paper) {
                return [team.rank, team.teamName, team.compositeScore, ...Array(13).fill(''),
                    team.provisional ? 'Participation' : 'Writing grade'];
            }
            return team.pending === true ? [
                '', team.teamName, '', '', '', '', '', '', '', '', team.sessionCount || 0, '', '', '', '', '', ''
            ] : [
                team.rank,
                team.teamName,
                team.compositeScore,
                team.breakdown.wordCount || 0,
                team.breakdown.turnBalance || 0,
                team.breakdown.infoSharingMeasurable === false ? null : team.breakdown.infoSharing || 0,
                team.breakdown.consensusReached ? 'TRUE' : 'FALSE',
                team.breakdown.hintsUsed || 0,
                team.breakdown.professionalVocabRatio,
                team.sessionCount > 1 ? team.progressDelta : null,
                team.sessionCount,
                weights.preset,
                weights.wordCount,
                weights.turnBalance,
                weights.infoSharing,
                weights.consensusBonus,
                'Composite'
            ];
        });

        return [headers, ...rows];
    },

    downloadTeams(filename, sheet) {
        this.exportRows().then(rows => {
            MV.xlsx.download(filename, sheet, rows);
            // The standings are computed from the event stream, so the file
            // ships the register of its known discontinuities beside it. The
            // helper lives in analytics/data-export.js, which the hub (the
            // only page with the teacher's export) loads; a page without
            // it says so rather than shipping the file bare in silence.
            if (typeof window.MARSVET_downloadDiscontinuityRegister === 'function') {
                window.MARSVET_downloadDiscontinuityRegister({ files: [filename], delayMs: 500 });
            } else {
                console.error('[LeaderboardSystem] analytics/data-export.js is not loaded — ' +
                    'the file was saved without its discontinuity register');
            }
        });
    },

    // ========================================
    // WEEKLY SNAPSHOT (STUDENT VIEW)
    // ========================================

    // The student leaderboard updates at most once per ISO calendar week.
    // The first viewer in a given week pulls live data and caches it under
    // a week-keyed localStorage entry; every subsequent view for that week
    // reads the cache so the rankings don't shuffle while a teacher is
    // still grading. A new week implicitly invalidates the cache because
    // the key changes.
    SNAPSHOT_KEY_PREFIX: 'leaderboard_snapshot_',

    async getWeeklySnapshot(teamId) {
        const weekKey = this._currentISOWeekKey();
        const cacheKey = this.SNAPSHOT_KEY_PREFIX + weekKey + '__' + JSON.stringify([this.localTeamScope(), teamId]);
        // The freeze's identity is the PUBLISHED board, not the local
        // device's first look. Keying the cache only by ISO week meant the
        // Monday-09:00 viewer froze a PRE-publish board for the whole week
        // while a teammate who first looked after Tuesday's publish saw the
        // real standings — two students in the same team reading different
        // ranks all week. The cached snapshot now records which publish it
        // was built from, and a newer publish invalidates it (rankings still
        // hold still BETWEEN publishes, which is the stability the freeze
        // exists for).
        let publishedAt = null;
        try {
            const pub = await this.fetchPublishedClassTeams();
            publishedAt = (pub && pub.updatedAt) || null;
        } catch (_) { /* no publish info → the plain weekly freeze stands */ }
        try {
            const cached = localStorage.getItem(cacheKey);
            if (cached) {
                const obj = JSON.parse(cached);
                const stale = !!publishedAt && (!obj || obj.publishedUpdatedAt !== publishedAt);
                // Only serve a snapshot that has actual class context (more
                // than just our own team). A student who reaches Standings via
                // the completion CTA BEFORE the teacher's dashboard has
                // published the class snapshot would otherwise cache a lone
                // "Teams 1-1 of 1" board and stay pinned to it for the whole
                // ISO week — never seeing the class once it publishes. Caching
                // only a multi-team board keeps the ranking stable (its point)
                // without freezing the pre-publish empty comparison.
                if (!stale && obj && obj.leaderboardData && obj.leaderboardData.currentTeam &&
                    (obj.leaderboardData.totalTeams || 0) > 1) {
                    // The places hold still, not the team's own work: a story
                    // finished since the board was kept is not counted in it,
                    // and the card must say so, as getAllTeams does.
                    const own = obj.leaderboardData.currentTeam;
                    const local = this._aggregateTeamsFromSessions(this.getLocalCompletedSessions())
                        .find(t => t.teamName === own.teamName);
                    if (local && Object.keys(local.sessions).length > (own.sessionCount || 0)) own.localAhead = true;
                    return obj;
                }
            }
        } catch (_) { /* corrupted cache → rebuild */ }

        const [leaderboardData, achievements] = await Promise.all([
            this.getAdjacentTeams(teamId),
            this.getTeamAchievements(teamId)
        ]);
        const snapshot = {
            leaderboardData,
            achievements,
            snapshotAt: new Date().toISOString(),
            weekKey,
            publishedUpdatedAt: publishedAt
        };
        // Only cache once there's a class to compare against (see above);
        // a lone-team board keeps re-fetching until the class publishes.
        if (leaderboardData && leaderboardData.currentTeam &&
            (leaderboardData.totalTeams || 0) > 1) {
            try { localStorage.setItem(cacheKey, JSON.stringify(snapshot)); } catch (_) { /* quota → still return live data */ }
        }
        return snapshot;
    },

    _currentISOWeekKey(now) {
        // Returns YYYY-Www for the current ISO week (Mon-Sun).
        //
        // The week-year is the ISO WEEK-YEAR (the year containing that week's
        // Thursday), not the calendar year of today (`d.getUTCFullYear()`): the
        // two disagree either side of New Year, so the key would change in the
        // middle of an ISO week:
        //
        //     Mon 2025-12-29  ->  2025-W01
        //     Thu 2026-01-01  ->  2026-W01     (same ISO week, new key)
        //
        // That would silently invalidate the snapshot mid-week, which is exactly
        // what the snapshot cache exists to prevent — the rankings are meant to hold
        // still while a teacher is still grading.
        //
        // A collision is worse than the miss: `2025-W01` is also what
        // 1-2 January 2025 would produce, so a snapshot cached in early January
        // could be served again the following late December. The same holds at the
        // other boundary, where 2027-01-01 would produce `2027-W53`, a week number
        // that does not exist in 2027.
        //
        // `now` is injectable so the boundary cases are testable.
        const d = now instanceof Date ? now : new Date();
        // Date-only, from the LOCAL calendar date: a student's "today" is the
        // one on their wall, not the UTC instant. (Taking the year from the
        // UTC instant afterwards was the other half of the inconsistency —
        // in UTC+2 a student at 00:30 on 1 January was on the previous UTC
        // day, so even the calendar year could disagree with their own date.)
        const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
        const dayNum = (target.getUTCDay() + 6) % 7;
        target.setUTCDate(target.getUTCDate() - dayNum + 3);
        // `target` is now the THURSDAY of `d`'s ISO week, and by definition the
        // ISO week-year is the calendar year that Thursday falls in. Captured
        // before the mutations below reuse `target` for January's search.
        const thisThursday = target.getTime();
        const weekYear = target.getUTCFullYear();
        target.setUTCMonth(0, 1);
        if (target.getUTCDay() !== 4) {
            target.setUTCMonth(0, 1 + ((4 - target.getUTCDay()) + 7) % 7);
        }
        // `target` is now the FIRST Thursday of the week-year. The old name
        // for the value above was `firstThursday`, which read as the first Thursday —
        // and mis-reading it is how the wrong year survived review.
        const week = 1 + Math.ceil((thisThursday - target.getTime()) / 604800000);
        return weekYear + '-W' + String(week).padStart(2, '0');
    },

    // ========================================
    // DEMO MODE CONTROL (TEACHER ONLY)
    // ========================================

    // The panel's OWN toggle, set by the in-panel "Demo" button.
    DEMO_MODE_KEY: 'marsvet_demo_mode',

    // The platform demo session, set by demo.html and read by
    // firebase-config.js, app.js and demo-mode.js. The leaderboard invented
    // its own flag with a different name AND a different medium
    // (localStorage 'marsvet_demo_mode' vs sessionStorage
    // 'marsvet-demo-mode'), so a teacher who entered the advertised demo met
    // "No session data" and a Demo button they had to find and press — with
    // the shipped 8-team sample sitting right there.
    PLATFORM_DEMO_KEY: 'marsvet-demo-mode',

    /**
     * Check if demo mode is enabled.
     *
     * Three states, deliberately. The panel's own toggle wins in BOTH
     * directions once it has been used: a teacher who switches demo data OFF
     * inside a platform demo session has to stay off, or the button would do
     * nothing visible and look broken. Only when the panel has no opinion is
     * the platform session inherited.
     */
    isDemoModeEnabled() {
        try {
            const own = localStorage.getItem(this.DEMO_MODE_KEY);
            if (own === 'true') return true;
            if (own === 'false') return false;
        } catch (e) { /* storage unavailable — fall through */ }
        try {
            return sessionStorage.getItem(this.PLATFORM_DEMO_KEY) === '1';
        } catch (e) { return false; }
    },

    /**
     * Enable demo mode (teacher action)
     */
    enableDemoMode() {
        try { localStorage.setItem(this.DEMO_MODE_KEY, 'true'); } catch (e) { /* non-fatal */ }
    },

    /**
     * Disable demo mode (teacher action)
     */
    disableDemoMode() {
        // Written as an explicit 'false' rather than removed: an ABSENT key
        // now means "inherit the platform session", so removing it inside a
        // demo session would switch demo data straight back on. Outside a
        // demo session 'false' and absent behave identically.
        try { localStorage.setItem(this.DEMO_MODE_KEY, 'false'); } catch (e) { /* non-fatal */ }
    },

    /**
     * Check if a specific team has real data — either stored team metrics
     * or locally recorded completed sessions. The old check read ONLY the
     * stored metrics, which nothing in the real (non-demo) app ever wrote,
     * so the student dashboard always bailed to its empty state even after
     * a completed scenario.
     */
    hasTeamData(teamId) {
        if (!teamId) return false;
        const stored = this.getStoredData();
        if (stored.teams && stored.teams[teamId] &&
            Object.keys(stored.teams[teamId].sessions || {}).length > 0) {
            return true;
        }
        const tolerant = teamId === 'Your Team';
        return this.getLocalCompletedSessions().some(({ session }) =>
            tolerant || session.teamName === teamId);
    },

    /**
     * Check if there's any real data (non-demo)
     */
    hasRealData() {
        // Real data exists if we have teams AND demo mode is NOT the source
        const stored = this.getStoredData();
        return Object.keys(stored.teams || {}).length > 0 && !this.isDemoModeEnabled();
    },

    /**
     * Clear only mock data (preserves real data structure)
     */
    clearMockData() {
        // If demo mode was on, clear the demo data
        if (this.isDemoModeEnabled()) {
            const stored = this.getStoredData();
            stored.teams = {};
            stored.achievements = {};
            this.setStoredData(stored);
        }
    },

    // ========================================
    // MOCK DATA GENERATION (FOR DEMO MODE)
    // ========================================

    /**
     * Generate mock team data for testing/demo
     * Uses the 6 core LA metrics
     */
    generateMockTeams(count = 8) {
        // Inside the platform demo the sample is the demo classes' own teams
        // (js/demo-mode.js seedSample), with fixed figures, not eight invented
        // teams in no class ("Frost Force", "Chill Masters"): the hub's classes
        // hold Team A-D, Team Demo, Phoenix and
        // Odyssey.
        const sample = this._platformDemoSample();
        if (sample) return this._teamsFromSample(sample);

        const teamNames = [
            'The Innovators', 'Tech Titans', 'HVAC Heroes', 'Cool Crew',
            'Chill Masters', 'Arctic Explorers', 'Thermal Team', 'Frost Force',
            'Climate Champions', 'Ventilation Vanguard', 'Refrigeration Rebels', 'System Saviors'
        ];

        const teams = [];

        for (let i = 0; i < count; i++) {
            const teamId = `team_${i + 1}`;
            const teamName = teamNames[i] || `Team ${i + 1}`;

            // Generate random but realistic 6 core LA metrics
            const wordCount = this.randomInRange(30, 140);               // word_count (20-150 range)
            const turnBalance = this.randomInRange(50, 95) / 100;        // turn_balance (0.5-1.0)
            const infoSharingEvents = this.randomInRange(2, 8);          // info_sharing_events (0-8)
            const consensusReached = Math.random() > 0.3;                // consensus_reached (boolean)
            const hintsUsed = this.randomInRange(0, 6);                  // hints_used
            const timeToFirstInputSec = this.randomInRange(10, 120);     // time_to_first_input_sec
            const professionalVocabRatio = this.randomInRange(10, 35) / 100; // professional_vocab_ratio

            const rawMetrics = {
                wordCount,
                turnBalance,
                infoSharingEvents,
                consensusReached,
                hintsUsed,
                timeToFirstInputSec,
                professionalVocabRatio
            };

            const compositeScore = this.calculateCompositeScore(rawMetrics);
            const previousScore = Math.round(Math.max(0, Math.min(100, compositeScore + this.randomInRange(-15, 10))));
            const progressDelta = compositeScore - previousScore;

            // Generate slightly different metrics for the previous session
            const prevWordCount = this.randomInRange(25, 130);
            const prevTurnBalance = this.randomInRange(45, 90) / 100;
            const prevInfoSharingEvents = this.randomInRange(1, 7);
            const prevConsensusReached = Math.random() > 0.4;
            const prevRawMetrics = {
                wordCount: prevWordCount,
                turnBalance: prevTurnBalance,
                infoSharingEvents: prevInfoSharingEvents,
                consensusReached: prevConsensusReached,
                hintsUsed: this.randomInRange(0, 6),
                timeToFirstInputSec: this.randomInRange(10, 120),
                professionalVocabRatio: this.randomInRange(10, 35) / 100
            };

            // A varied number of completed sessions (2–6) so "experiences
            // completed" looks realistic across teams in a demo. The two MOST
            // RECENT sessions carry the real current/previous metrics, so score
            // and trend are unchanged (processTeamsForLeaderboard always picks the
            // newest two by timestamp); any earlier ones are older filler.
            const nSessions = this.randomInRange(2, 6);
            const WEEK = 7 * 24 * 60 * 60 * 1000;
            const sessions = {
                [nSessions - 1]: {
                    sessionId: nSessions - 1, compositeScore: previousScore, ...prevRawMetrics,
                    breakdown: this.calculateScoreBreakdown(prevRawMetrics),
                    timestamp: new Date(Date.now() - WEEK)
                },
                [nSessions]: {
                    sessionId: nSessions, compositeScore, ...rawMetrics,
                    breakdown: this.calculateScoreBreakdown(rawMetrics),
                    timestamp: new Date()
                }
            };
            for (let k = nSessions - 2; k >= 1; k--) {
                const fm = {
                    wordCount: this.randomInRange(20, 120), turnBalance: this.randomInRange(40, 90) / 100,
                    infoSharingEvents: this.randomInRange(1, 7), consensusReached: Math.random() > 0.4,
                    hintsUsed: this.randomInRange(0, 6), timeToFirstInputSec: this.randomInRange(10, 120),
                    professionalVocabRatio: this.randomInRange(10, 35) / 100
                };
                sessions[k] = {
                    sessionId: k, compositeScore: this.calculateCompositeScore(fm), ...fm,
                    breakdown: this.calculateScoreBreakdown(fm),
                    timestamp: new Date(Date.now() - (nSessions - k + 1) * WEEK)
                };
            }

            teams.push({
                teamId,
                teamName,
                compositeScore,
                previousScore,
                progressDelta: Math.round(progressDelta),
                breakdown: this.calculateScoreBreakdown(rawMetrics),
                sessionCount: nSessions,
                lastSession: nSessions,
                sessions
            });
        }

        // Sort by composite score
        teams.sort((a, b) => b.compositeScore - a.compositeScore);

        this._assignRanks(teams);

        return teams;
    },

    /**
     * The platform demo's sample teams (window.MARSVET_DEMO_LEADERBOARD, set
     * by js/demo-mode.js), or null outside a demonstration tab or without one.
     */
    _platformDemoSample() {
        let platform = false;
        try { platform = sessionStorage.getItem(this.PLATFORM_DEMO_KEY) === '1'; } catch (e) { platform = false; }
        if (!platform || typeof window === 'undefined') return null;
        const s = window.MARSVET_DEMO_LEADERBOARD;
        return (s && Array.isArray(s.teams) && s.teams.length > 0) ? s.teams : null;
    },

    /**
     * Mock teams from a fixed sample: one entry per completed lesson, oldest
     * first, each with the six core metrics and how many days ago it ran;
     * scored with the default weights, as the generator above scores.
     */
    _teamsFromSample(sampleTeams) {
        const DAY = 24 * 60 * 60 * 1000;
        const now = Date.now();
        const teams = sampleTeams.filter(t => t && t.teamId && t.teamName).map((t) => {
            const runs = Array.isArray(t.sessions) ? t.sessions : [];
            const sessions = {};
            runs.forEach((run, i) => {
                const metrics = {
                    wordCount: Number(run.wordCount) || 0,
                    turnBalance: Number(run.turnBalance) || 0,
                    infoSharingEvents: Number(run.infoSharingEvents) || 0,
                    consensusReached: run.consensusReached === true,
                    hintsUsed: Number(run.hintsUsed) || 0,
                    timeToFirstInputSec: Number(run.timeToFirstInputSec) || 0,
                    professionalVocabRatio: Number(run.professionalVocabRatio) || 0
                };
                const daysAgo = Number.isFinite(run.daysAgo) ? run.daysAgo : (runs.length - i);
                sessions[i + 1] = {
                    sessionId: i + 1, compositeScore: this.calculateCompositeScore(metrics), ...metrics,
                    breakdown: this.calculateScoreBreakdown(metrics),
                    timestamp: new Date(now - daysAgo * DAY)
                };
            });
            const ordered = Object.values(sessions).sort((a, b) => b.timestamp - a.timestamp);
            const latest = ordered[0];
            const previous = ordered[1];
            const compositeScore = latest ? latest.compositeScore : 0;
            return {
                teamId: t.teamId,
                teamName: t.teamName,
                compositeScore,
                previousScore: previous ? previous.compositeScore : null,
                progressDelta: this.calculateProgressDelta(compositeScore, previous ? previous.compositeScore : null),
                breakdown: latest ? latest.breakdown : {},
                sessionCount: ordered.length,
                lastSession: ordered.length,
                sessions
            };
        }).filter(t => t.sessionCount > 0);
        teams.sort((a, b) => b.compositeScore - a.compositeScore);
        this._assignRanks(teams);
        return teams;
    },

    /**
     * Helper: random number in range
     */
    randomInRange(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },

    /**
     * Load mock data into storage for testing
     */
    loadMockData(teamCount = 8) {
        const mockTeams = this.generateMockTeams(teamCount);

        const stored = this.getStoredData();
        stored.teams = {};

        mockTeams.forEach(team => {
            stored.teams[team.teamId] = {
                teamName: team.teamName,
                latestScore: team.compositeScore,
                sessions: team.sessions
            };
        });

        // Add some mock achievements
        stored.achievements = {};
        mockTeams.slice(0, 3).forEach(team => {
            stored.achievements[team.teamId] = [
                {
                    id: 'first_session',
                    name: 'First Steps',
                    icon: '<span class="micon micon-target" aria-hidden="true"></span>',
                    earnedAt: new Date(),
                    sessionId: 1
                }
            ];
        });

        // Top team gets more achievements
        if (mockTeams.length > 0) {
            stored.achievements[mockTeams[0].teamId] = [
                { id: 'first_session', name: 'First Steps', icon: '<span class="micon micon-target" aria-hidden="true"></span>', earnedAt: new Date(), sessionId: 1 },
                { id: 'perfect_role_balance', name: 'Perfect Role Balance', icon: '<span class="micon micon-scale" aria-hidden="true"></span>', earnedAt: new Date(), sessionId: 2 },
                { id: 'consensus_builders', name: 'Consensus Builders', icon: '<span class="micon micon-handshake" aria-hidden="true"></span>', earnedAt: new Date(), sessionId: 3 }
            ];
        }

        this.setStoredData(stored);

        return mockTeams;
    },

    /**
     * Clear all leaderboard data (for reset)
     */
    clearAllData() {
        localStorage.removeItem(this.STORAGE_KEY);
    },

    /**
     * Check if mock data is loaded
     */
    hasMockData() {
        const stored = this.getStoredData();
        return Object.keys(stored.teams || {}).length > 0;
    }
};

// Make available globally
window.LeaderboardSystem = LeaderboardSystem;

// Auto-initialize if LA is available
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (window.LA || window.app) {
            LeaderboardSystem.init({
                teamId: window.app?.teamName,
                classId: window.app?.currentScenario || 'default'
            });
        }
    });
}

