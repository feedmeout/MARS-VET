/**
 * MARS-VET Living Story Engine
 *
 * Makes the AR narrative respond to collaboration quality in real-time.
 * The Living Story engine monitors how well the team collaborates and
 * adjusts the AR experience accordingly — better teamwork yields a
 * richer, more vivid story environment, while poor collaboration
 * results in a sparse, foggy scene with concerned NPC dialogue.
 *
 * Metrics tracked (the only two with an observable signal — see the
 * constructor note on the ones that were removed):
 * - Info sharing progress: have roles shared their Rashomon perspectives?
 * - Time on task: are students engaged or idle?
 */

class LivingStory {
    constructor() {
        /** @type {boolean} Whether a session is active */
        this._active = false;

        /** @type {string|null} Current scenario ID */
        this._scenarioId = null;

        /** @type {number|null} Health update interval ID */
        this._updateIntervalId = null;

        /** @type {number} Current overall health score 0-100 */
        this._currentHealth = 50;

        /** @type {number} Previous health score for trend detection */
        this._previousHealth = 50;

        /** @type {object} Breakdown of individual health metrics. Only
         *  metrics with a real, observable signal are tracked: perspective
         *  sharing (infoSharingProgress, from RashomonNarrative) and
         *  engagement (timeOnTask). The former participationBalance /
         *  negotiationActivity / integrationQuality metrics were driven by
         *  events that were never dispatched and CASES.* methods that never
         *  existed, so they reported a stuck 0 / a constant 50 and dragged
         *  the score down regardless of how well the team actually did. */
        this._healthBreakdown = {
            infoSharingProgress: 0,
            timeOnTask: 50
        };

        /** @type {string} Health trend: 'improving', 'stable', 'declining' */
        this._trend = 'stable';

        /** @type {Array} Health score history for research export */
        this._healthHistory = [];

        /** @type {Array} Nudges generated during session */
        this._nudgeHistory = [];

        /** @type {Array} Intervention triggers during session */
        this._interventionHistory = [];

        /** @type {number|null} When the last intervention was delivered,
         *  so a struggling team is not interrupted on every 30s tick. */
        this._lastInterventionAt = null;

        /** @type {number|null} Timestamp of last activity */
        this._lastActivityTimestamp = null;

        /** @type {number|null} Session start timestamp */
        this._sessionStartTime = null;

        /** @type {number|null} When a teacher's pause stopped the session */
        this._pausedAt = null;

        /** @type {string} Current language */
        this._language = 'en';

        /** @type {boolean} Whether event listeners have been bound */
        this._listenersInitialized = false;
    }

    // ==========================================
    // INITIALIZATION
    // ==========================================

    /**
     * Initialize the Living Story engine.
     * Sets up event listeners but does not start a session.
     * Called by app.js during init().
     */
    init() {
        // Safety check: Living Story is ONLY for AR_ASYMMETRIC condition
        if (!this.isEnabled()) {
            return;
        }

        if (this._listenersInitialized) {
            return;
        }

        this._bindEventListeners();
        this._listenersInitialized = true;

    }

    /**
     * Start a Living Story session for a scenario.
     * Begins health tracking and periodic updates.
     *
     * @param {string} scenarioId - The scenario identifier
     */
    startSession(scenarioId) {
        // Safety check: Living Story is ONLY for AR_ASYMMETRIC condition
        if (!this.isEnabled()) {
            return;
        }

        // Nor on the Week-0 training scenario. It is identical across
        // conditions (shared information in every arm), so the
        // collaboration-reactive engine — nudges, interventions and the AR
        // scene's fog and density — stays off there whatever the arm. A
        // session still running from an earlier scenario is ended, not left
        // ticking under the training one.
        if (window.ConditionSystem && typeof window.ConditionSystem.isPracticeScenario === 'function'
                && window.ConditionSystem.isPracticeScenario(scenarioId)) {
            this.endSession();
            return;
        }

        // The same story after a teacher's pause goes on with its score and its
        // record. The pause does not count as idle time.
        const since = this._pausedAt;
        this._pausedAt = null;
        if (since && this._scenarioId === (scenarioId || null)) {
            this._active = true;
            this._lastActivityTimestamp += Date.now() - since;
            this._armUpdateInterval();
            return;
        }

        this._scenarioId = scenarioId || null;
        this._active = true;
        this._sessionStartTime = Date.now();
        this._lastActivityTimestamp = Date.now();
        this._currentHealth = 50;
        this._previousHealth = 50;
        this._trend = 'stable';
        this._healthHistory = [];
        this._nudgeHistory = [];
        this._interventionHistory = [];
        this._lastDispatchedNudge = null;
        this._lastInterventionAt = null;
        this._healthBreakdown = {
            infoSharingProgress: 0,
            timeOnTask: 50
        };

        this._armUpdateInterval();

        document.dispatchEvent(new CustomEvent('living-story-started', {
            detail: {
                scenarioId: scenarioId,
                timestamp: Date.now()
            }
        }));
    }

    /**
     * Check whether the Living Story engine is active.
     * @returns {boolean}
     */
    isActive() {
        return this._active;
    }

    /**
     * Check whether the Living Story engine should be enabled.
     * Living Story is ONLY for AR_ASYMMETRIC condition.
     * @returns {boolean}
     */
    isEnabled() {
        return window.ConditionSystem && window.ConditionSystem.isAsymmetric();
    }

    // ==========================================
    // HEALTH CALCULATION
    // ==========================================

    /**
     * Calculate the current collaboration health score.
     * Weights: info sharing 70%, time on task 30% — the two metrics the
     * breakdown carries (see the constructor note on the ones removed).
     *
     * @returns {object} { overall: 0-100, breakdown: object, trend: string }
     */
    calculateHealth() {
        // Safety check: Living Story is ONLY for AR_ASYMMETRIC condition
        if (!this.isEnabled()) {
            return {
                overall: 0,
                breakdown: {},
                trend: 'stable'
            };
        }

        const breakdown = {};

        // Info sharing progress — the share of the team's role perspectives
        // that have actually been contributed (from RashomonNarrative). Sharing
        // is the core collaborative act in the asymmetric condition.
        breakdown.infoSharingProgress = this._calculateInfoSharingProgress();

        // Time on task — engaged vs idle, from the last activity timestamp.
        breakdown.timeOnTask = this._calculateTimeOnTask();

        // Weighted overall score from the two observable signals: sharing
        // dominates (70%), engagement is a secondary nudge (30%).
        const overall = Math.round(
            breakdown.infoSharingProgress * 0.70 +
            breakdown.timeOnTask * 0.30
        );

        // Determine trend — against the PREVIOUS tick, which is
        // _currentHealth. The trend read _previousHealth, but _previousHealth is
        // only advanced on the line below the store, so here it still
        // holds the value from TWO ticks ago: every real change was reported
        // on two consecutive ticks, and a steady +4 per tick (inside the ±5
        // 'stable' band) accumulated to +8 across two and came out
        // 'improving'. The first two ticks were measured against the
        // constructor's hardcoded 50.
        //
        // _recalculateOverall (the other implementation of the same
        // computation, twelve lines of logic away) always had it right:
        // `overall - this._currentHealth`. trend is one of only three fields
        // in living_story_health, the AR_ASYMMETRIC arm's own adaptive-
        // coaching log, so the two had to agree.
        const healthDiff = overall - this._currentHealth;
        let trend = 'stable';
        if (healthDiff > 5) {
            trend = 'improving';
        } else if (healthDiff < -5) {
            trend = 'declining';
        }

        // Store
        this._healthBreakdown = breakdown;
        this._previousHealth = this._currentHealth;
        this._currentHealth = overall;
        this._trend = trend;

        return {
            overall: overall,
            breakdown: { ...breakdown },
            trend: trend
        };
    }

    // (getARModifications is DELETED, on the story-flow.js precedent.
    // It computed sceneRichness / colorSaturation / fogLevel / bonusElements /
    // ambientMood for a renderer that was never written: its comment once
    // claimed a consumer in ar-scene.js, a file that has never existed here,
    // and every listener dropped the values. Dead code is not kept and
    // presented as live. The scene renderer now exists on the AR page:
    // js/collab-scene.js maps the score from 'living-story-health' to the
    // fog, the decorative density and the concerned nudge itself.)

    // ==========================================
    // NPC MOOD SYSTEM
    // ==========================================

    /**
     * Get the NPC mood based on collaboration health.
     * Consumed by dialogue-system.js to modify NPC tone.
     *
     * @param {number} [healthScore] - Override health score (uses current if omitted)
     * @returns {object} Mood object with mood, dialogueModifier, suggestedHint, shouldIntervene
     */
    getNPCMood(healthScore) {
        const score = (typeof healthScore === 'number') ? healthScore : this._currentHealth;
        const lang = this._language;

        if (score >= 80) {
            return {
                mood: 'encouraging',
                dialogueModifier: lang === 'el' ? 'χαμογελά θερμά. ' : 'smiles warmly. ',
                suggestedHint: lang === 'el'
                    ? 'Εξαιρετική ομαδική εργασία! Συνεχίστε να μοιράζεστε τις οπτικές σας.'
                    : 'Excellent teamwork! Keep sharing your perspectives.',
                shouldIntervene: false
            };
        }

        if (score >= 50) {
            return {
                mood: 'neutral',
                dialogueModifier: lang === 'el' ? 'κοιτάζει σκεπτικά. ' : 'looks thoughtful. ',
                suggestedHint: lang === 'el'
                    ? 'Πηγαίνετε καλά. Σιγουρευτείτε ότι όλοι συνεισφέρουν.'
                    : 'You\'re making progress. Make sure everyone is contributing.',
                shouldIntervene: false
            };
        }

        if (score >= 20) {
            return {
                mood: 'concerned',
                dialogueModifier: lang === 'el' ? 'φαίνεται ανήσυχος/η. ' : 'looks concerned. ',
                suggestedHint: lang === 'el'
                    ? 'Η ομάδα πρέπει να συνεργαστεί περισσότερο. Δοκιμάστε να ρωτήσετε ο ένας τον άλλον.'
                    : 'The team needs to collaborate more. Try asking each other questions.',
                shouldIntervene: true
            };
        }

        // score < 20
        return {
            mood: 'worried',
            dialogueModifier: lang === 'el' ? 'φαίνεται πολύ ανήσυχος/η. ' : 'looks very worried. ',
            suggestedHint: lang === 'el'
                ? 'Χρειάζεστε βοήθεια; Κάθε μέλος έχει σημαντικές πληροφορίες να μοιραστεί.'
                : 'Do you need help? Every team member has important information to share.',
            shouldIntervene: true
        };
    }

    // ==========================================
    // COLLABORATION NUDGES
    // ==========================================

    /**
     * Generate a specific, actionable nudge based on what's lacking.
     *
     * @returns {object} { text: string, type: string, metric: string }
     */
    generateNudge() {
        const lang = this._language;
        const completeness = this._getCompleteness();

        let nudge;

        // 1. Story complete, or health already good → celebrate.
        if ((completeness && completeness.isComplete) || this._currentHealth >= 70) {
            nudge = {
                text: lang === 'el'
                    ? 'Εξαιρετική ομαδική εργασία! Συνδυάζετε τις οπτικές σας αποτελεσματικά.'
                    : 'Great teamwork! You\'re piecing the story together well.',
                type: 'encouragement',
                metric: 'overall'
            };
        // 2. Perspectives still missing → the genuinely actionable nudge.
        //    Driven by RashomonNarrative's real shared/missing roles, so it
        //    naturally stops once everyone has shared (a counter that never moves
        //    would show it forever regardless of sharing).
        } else if (completeness && completeness.missingRoles && completeness.missingRoles.length > 0) {
            nudge = {
                text: lang === 'el'
                    ? 'Θυμηθείτε, κάθε μέλος είδε μια διαφορετική στιγμή. Μοιραστείτε τι είδατε!'
                    : 'Remember, each person witnessed a different moment. Share what you saw!',
                type: 'suggestion',
                metric: 'infoSharingProgress'
            };
        // 3. Everything shared but engagement has dropped (idle) → refocus.
        } else if (this._healthBreakdown.timeOnTask < 50) {
            nudge = {
                text: lang === 'el'
                    ? 'Μην χάνετε χρόνο! Εστιάστε στη δραστηριότητα.'
                    : 'Stay focused! Keep working on the activity.',
                type: 'concern',
                metric: 'timeOnTask'
            };
        // 4. Default: gentle keep-going.
        } else {
            nudge = {
                text: lang === 'el'
                    ? 'Συνεχίστε να συνεργάζεστε!'
                    : 'Keep collaborating!',
                type: 'suggestion',
                metric: 'overall'
            };
        }

        this._recordNudge(nudge);
        return nudge;
    }

    /**
     * Read the real per-role sharing state from RashomonNarrative.
     * @private
     * @returns {{percentage:number, sharedRoles:string[], missingRoles:string[], isComplete:boolean}|null}
     */
    _getCompleteness() {
        if (window.RashomonNarrative && typeof window.RashomonNarrative.getStoryCompleteness === 'function') {
            try {
                return window.RashomonNarrative.getStoryCompleteness();
            } catch (e) {
                return null;
            }
        }
        return null;
    }

    // ==========================================
    // SESSION MANAGEMENT
    // ==========================================

    /**
     * Set the display language.
     * @param {string} lang - 'en' or 'el'
     */
    setLanguage(lang) {
        if (lang === 'en' || lang === 'el') {
            this._language = lang;
        }
    }

    // ==========================================
    // RESEARCH DATA EXPORT
    // ==========================================

    /**
     * Export research data for analysis.
     * GUEST MODE: Returns minimal data — no research records.
     *
     * @returns {object} Research data object
     */
    exportData() {
        // Guest mode: return minimal data — no research records.
        // guest-mode.js as well as ConsentManager — living-story.js runs on
        // scene-viewer.html, which loads no app.js.
        if (window.ConsentManager
            ? window.ConsentManager.isGuestMode()
            : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode())) {
            return {
                module: 'LivingStory',
                version: '1.0.0',
                guestMode: true,
                reason: 'Guest mode — no data collected'
            };
        }

        // If not enabled (not AR_ASYMMETRIC), return minimal data
        if (!this.isEnabled()) {
            return {
                module: 'LivingStory',
                version: '1.0.0',
                enabled: false,
                reason: 'Condition is not AR_ASYMMETRIC'
            };
        }

        return {
            module: 'LivingStory',
            version: '1.0.0',
            active: this._active,
            scenarioId: this._scenarioId,
            sessionStartTime: this._sessionStartTime,
            exportedAt: new Date().toISOString(),
            currentHealth: this._currentHealth,
            healthBreakdown: { ...this._healthBreakdown },
            trend: this._trend,
            healthHistory: this._healthHistory,
            nudgeHistory: this._nudgeHistory,
            interventionHistory: this._interventionHistory,
            sessionDurationMs: this._sessionStartTime ? (Date.now() - this._sessionStartTime) : 0
        };
    }

    // ==========================================
    // PRIVATE: EVENT LISTENERS
    // ==========================================

    /**
     * Bind event listeners for collaboration events.
     * @private
     */
    _bindEventListeners() {
        // Listen for perspective sharing events (from RashomonNarrative) — ONLY for AR_ASYMMETRIC
        document.addEventListener('perspective-shared', (e) => {
            if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) {
                return;
            }
            this._onPerspectiveShared(e);
        });

        // A new station starts the score again, as a new story does. Kept, the
        // last station's figure stood beside "0 of 4 told", and the first share
        // of the new station lowered it.
        document.addEventListener('rashomon-location-changed', () => this._onStationChanged());

        // _lastActivityTimestamp was written in exactly two places:
        // startSession, and _onPerspectiveShared. Reading the briefing,
        // viewing the AR scene, making a decision, typing the report and
        // moving between locations ALL counted as idle.
        //
        // So an AR_ASYMMETRIC team doing precisely what the design asks —
        // exploring their own perspective before anyone presses "Mark shared"
        // — passed the 2-minute idle threshold with infoSharingProgress still
        // 0. calculateHealth weights sharing 0.70, so overall fell to about 3,
        // under the intervention threshold of 20, and the NPC told a
        // perfectly on-task team they were failing to collaborate. The health
        // signal that drives AR richness and NPC mood was wrong precisely
        // during the phase it exists to reward.
        //
        // Below are the signals the app already dispatches for real student
        // work. Each is evidence the team is on task; none of them says
        // anything about SHARING, which is measured separately and correctly.
        ['decision-made', 'decision-vote-recorded', 'decision-triggered',
         'dialogue-option-selected', 'rashomon-location-changed',
         'rashomon-completeness-changed'].forEach((type) => {
            document.addEventListener(type, () => this.noteActivity());
            window.addEventListener(type, () => this.noteActivity());
        });
    }

    /**
     * Record that the team did something on-task.
     *
     * Public so surfaces without a dedicated event — the writing screen's
     * typing handler, the AR scene's hotspot taps — can report in without
     * inventing one. Cheap and idempotent: it sets a timestamp.
     */
    noteActivity() {
        if (!this._active) return;
        this._lastActivityTimestamp = Date.now();
    }

    /**
     * Handle perspective sharing — boosts health immediately.
     * @private
     * @param {CustomEvent} event
     */
    _onPerspectiveShared(event) {
        if (!this._active) return;

        this._lastActivityTimestamp = Date.now();

        // Immediate health boost for sharing. The share also ends the idle time
        // that the last tick measured.
        this._healthBreakdown.infoSharingProgress = this._calculateInfoSharingProgress();
        this._healthBreakdown.timeOnTask = this._calculateTimeOnTask();
        this._recalculateOverall();

    }

    /**
     * Another station is open: the score is the team's sharing at one station,
     * so it starts from its first value again.
     * @private
     */
    _onStationChanged() {
        if (!this._active) return;
        this._currentHealth = 50;
        this._previousHealth = 50;
        this._trend = 'stable';
        this._healthBreakdown = { infoSharingProgress: 0, timeOnTask: 50 };
    }

    // ==========================================
    // PRIVATE: METRIC CALCULATIONS
    // ==========================================

    /**
     * Calculate info sharing progress score (0-100).
     * Uses RashomonNarrative completeness if available.
     * @private
     * @returns {number}
     */
    _calculateInfoSharingProgress() {
        if (window.RashomonNarrative && typeof window.RashomonNarrative.getStoryCompleteness === 'function') {
            try {
                const completeness = window.RashomonNarrative.getStoryCompleteness();
                if (completeness && typeof completeness.percentage === 'number') {
                    return completeness.percentage;
                }
            } catch (e) {
                // Fall through
            }
        }

        return 0;
    }

    /**
     * Calculate time-on-task score (0-100).
     * Measures engagement vs idle time.
     * @private
     * @returns {number}
     */
    _calculateTimeOnTask() {
        if (!this._lastActivityTimestamp) {
            return 50;
        }

        const timeSinceActivity = Date.now() - this._lastActivityTimestamp;
        const idleThresholdMs = 120000; // 2 minutes

        if (timeSinceActivity < 30000) {
            return 100; // Active within 30 seconds
        }

        if (timeSinceActivity < idleThresholdMs) {
            // Linear decay from 100 to 30 over 2 minutes
            const ratio = 1 - (timeSinceActivity / idleThresholdMs);
            return Math.round(30 + ratio * 70);
        }

        // Idle for more than 2 minutes
        return Math.max(10, Math.round(30 * (idleThresholdMs / timeSinceActivity)));
    }

    // ==========================================
    // PRIVATE: UPDATE LOOP
    // ==========================================

    /**
     * Periodic health recalculation (called every 30 seconds).
     * @private
     */
    _periodicUpdate() {
        if (!this._active) return;

        const health = this.calculateHealth();

        // Record history for research
        this._healthHistory.push({
            timestamp: Date.now(),
            overall: health.overall,
            breakdown: { ...health.breakdown },
            trend: health.trend
        });
        // And PERSIST it. _healthHistory, _nudgeHistory and
        // _interventionHistory were device-local arrays read only by
        // exportData(), which has no caller anywhere in the app: the whole
        // adaptive-coaching record — the AR_ASYMMETRIC arm's own treatment
        // log — died with the tab, every session, and no analysis could ever
        // show what coaching a team actually received. LA.logEvent already
        // short-circuits in guest mode, when inactive and after the session
        // is over, so no extra condition check belongs here (same guard shape
        // rashomon-narrative uses).
        if (window.LA && typeof window.LA.logEvent === 'function') {
            try {
                window.LA.logEvent('living_story_health', {
                    scenario_id: this._scenarioId,
                    overall: health.overall,
                    breakdown: { ...health.breakdown },
                    trend: health.trend
                });
            } catch (e) { console.warn('[LivingStory] Error persisting living_story_health:', e); }
        }

        // Every recompute, for the AR scene (js/collab-scene.js): the fog,
        // the decorative density and the concerned nudge follow the score
        // itself, not only the >10-point swings below.
        this._dispatchHealth(health.overall, health.breakdown, health.trend);

        // Check for significant health change (>10 point swing)
        const healthDiff = Math.abs(health.overall - this._previousHealth);
        if (healthDiff > 10) {
            document.dispatchEvent(new CustomEvent('living-story-update', {
                detail: {
                    health: health.overall,
                    breakdown: health.breakdown,
                    trend: health.trend,
                    npcMood: this.getNPCMood(health.overall),
                    timestamp: Date.now()
                }
            }));
        }

        // Check if a nudge should be shown (health below 60).
        // Suppress identical repeats within NUDGE_COOLDOWN_MS so the periodic
        // 30s update doesn't spam the student with the same suggestion.
        if (health.overall < 60) {
            const nudge = this.generateNudge();
            const now = Date.now();
            const NUDGE_COOLDOWN_MS = 3 * 60 * 1000;
            const last = this._lastDispatchedNudge;
            const isRepeat = last && last.text === nudge.text && (now - last.timestamp) < NUDGE_COOLDOWN_MS;

            if (!isRepeat) {
                // Dispatch FIRST, and record only what a renderer
                // actually took. 'living-story-nudge' has exactly one
                // listener in the tree, js/collaboration-ui.js, and
                // scene-viewer.html does not load it — so on the AR page
                // every nudge was written to Firestore as shown with no toast
                // anywhere on screen. The note below has always said the
                // persisted stream means "nudges the student was actually
                // shown"; the acknowledgement is what makes that true on both
                // surfaces instead of only on the shell.
                //
                // dispatchEvent is synchronous, so `delivered` is settled by
                // the time it returns.
                this._lastDispatchedNudge = { text: nudge.text, timestamp: now };
                const detail = {
                    nudge: nudge,
                    health: health.overall,
                    timestamp: now,
                    delivered: false
                };
                document.dispatchEvent(new CustomEvent('living-story-nudge', { detail: detail }));
                if (detail.delivered) {
                    // Logged HERE, at the dispatch, not inside _recordNudge():
                    // generateNudge() records on every sub-60 tick even when the
                    // nudge is then suppressed as a repeat, so _nudgeHistory
                    // over-counts. The persisted stream has to mean "nudges the
                    // student was actually shown".
                    if (window.LA && typeof window.LA.logEvent === 'function') {
                        try {
                            window.LA.logEvent('living_story_nudge', {
                                scenario_id: this._scenarioId,
                                nudge_type: nudge.type,
                                metric: nudge.metric,
                                health: health.overall
                            });
                        } catch (e) { console.warn('[LivingStory] Error persisting living_story_nudge:', e); }
                    }
                }
            }
        }

        // Check for intervention threshold (health below 20)
        //
        // The intervention branch had NO cooldown, while the nudge branch three
        // lines above has had one all along. An intervention is the more
        // disruptive of the two: dialogue-system.js force-shows concerned NPC
        // dialogue "regardless of user action". So a team below 20 was
        // interrupted every 30 seconds, indefinitely — the team least able to
        // absorb it. Only the AR_ASYMMETRIC arm receives interventions, so it
        // was a condition-correlated interruption rate as well as a usability
        // problem.
        //
        // The cooldown is longer than the nudge's three minutes precisely
        // because an intervention interrupts rather than suggests. Keyed on
        // time rather than on repeated text (as the nudge is) because an
        // intervention has no text of its own — it is a threshold crossing.
        //
        // The history entry is suppressed together with the event, because
        // _interventionHistory means "interventions delivered". Health below
        // 20 at a given moment is already recorded every 30s in
        // _healthHistory, so nothing observable is lost — and the history stops
        // growing by two entries a minute for the rest of the session.
        if (health.overall < 20) {
            const now = Date.now();
            if (this.interventionDue(health.overall, now)) {
                // The mirror of the nudge above, and the same reason.
                // 'living-story-intervention' has exactly one listener,
                // js/dialogue-system.js, and index.html does not load it, so
                // on the student shell every intervention was recorded as a
                // forced NPC interruption that no student was ever shown.
                // Both the history and the log say "delivered" — so they now
                // wait for a renderer to say it was.
                //
                // The COOLDOWN is deliberately still stamped at the attempt,
                // exactly as before: it paces the engine, and pacing must
                // not change because of which page is on screen. Only the two
                // records that claim delivery moved behind the acknowledgement.
                this._lastInterventionAt = now;
                const detail = {
                    health: health.overall,
                    npcMood: this.getNPCMood(health.overall),
                    timestamp: now,
                    delivered: false
                };
                document.dispatchEvent(new CustomEvent('living-story-intervention', { detail: detail }));
                if (detail.delivered) {
                    this._interventionHistory.push({
                        timestamp: now,
                        health: health.overall,
                        breakdown: { ...health.breakdown }
                    });
                    // The most disruptive thing the engine does (it
                    // force-shows concerned NPC dialogue regardless of what the
                    // student is doing), and the least excusable to lose.
                    if (window.LA && typeof window.LA.logEvent === 'function') {
                        try {
                            window.LA.logEvent('living_story_intervention', {
                                scenario_id: this._scenarioId,
                                health: health.overall,
                                breakdown: { ...health.breakdown }
                            });
                        } catch (e) { console.warn('[LivingStory] Error persisting living_story_intervention:', e); }
                    }
                }
            }
        }
    }

    /**
     * Whether a score brings an intervention now: below 20 and past the
     * intervention cooldown (the rule _periodicUpdate applies). Public so
     * the guide character (dialogue-system.js) and the AR nudge
     * (collab-scene.js), which hear the same tick first, can leave the
     * moment to the intervention: one voice at a time.
     *
     * @param {number} score - collaboration health 0-100
     * @param {number} [now] - defaults to Date.now()
     * @returns {boolean}
     */
    interventionDue(score, now) {
        const INTERVENTION_COOLDOWN_MS = 5 * 60 * 1000;
        if (!this._active || typeof score !== 'number' || !(score < 20)) return false;
        const t = (typeof now === 'number') ? now : Date.now();
        return !this._lastInterventionAt || (t - this._lastInterventionAt) >= INTERVENTION_COOLDOWN_MS;
    }

    /**
     * Recalculate overall health from current breakdown values.
     * @private
     */
    _recalculateOverall() {
        const b = this._healthBreakdown;
        const overall = Math.round(
            b.infoSharingProgress * 0.70 +
            b.timeOnTask * 0.30
        );

        const healthDiff = overall - this._currentHealth;
        if (healthDiff > 5) {
            this._trend = 'improving';
        } else if (healthDiff < -5) {
            this._trend = 'declining';
        } else {
            this._trend = 'stable';
        }

        this._previousHealth = this._currentHealth;
        this._currentHealth = overall;

        // The AR scene follows every recompute (see _periodicUpdate).
        this._dispatchHealth(overall, { ...b }, this._trend);

        // Fire update if significant change
        if (Math.abs(healthDiff) > 10) {
            document.dispatchEvent(new CustomEvent('living-story-update', {
                detail: {
                    health: overall,
                    breakdown: { ...b },
                    trend: this._trend,
                    npcMood: this.getNPCMood(overall),
                    timestamp: Date.now()
                }
            }));
        }
    }

    // ==========================================
    // PRIVATE: HELPERS
    // ==========================================

    /**
     * Tell the AR scene the current score. 'living-story-update' fires only
     * on a swing of more than 10 points, so a team drifting down a few
     * points per tick never reached the scene; 'living-story-health' fires
     * on every recompute (the 30 s tick and an immediate share). Records
     * nothing: js/collab-scene.js logs the scene state it actually applied.
     * @private
     */
    _dispatchHealth(overall, breakdown, trend) {
        try {
            document.dispatchEvent(new CustomEvent('living-story-health', {
                detail: {
                    scenarioId: this._scenarioId,
                    health: overall,
                    breakdown: breakdown,
                    trend: trend,
                    timestamp: Date.now()
                }
            }));
        } catch (e) { /* a listener's failure never stops the engine */ }
    }

    /**
     * Record a nudge for research export.
     * @private
     * @param {object} nudge
     */
    _recordNudge(nudge) {
        this._nudgeHistory.push({
            ...nudge,
            health: this._currentHealth,
            timestamp: Date.now()
        });
    }

    /**
     * End the session and stop the clock.
     *
     * There was no way to end the session. The 30s interval was created in
     * startSession and cleared in exactly one place: the top of startSession
     * itself. Nothing ended a session, and `_active` was never set false
     * outside the constructor — so once a student began a scenario the engine
     * kept recalculating health, appending to _healthHistory, and firing
     * nudges and interventions for as long as the page stayed open.
     *
     * On the student app that page is a single-page shell: it survives the
     * completion screen. So a team that FINISHED the scenario carried on being
     * nudged about their collaboration, and — because timeOnTask decays with
     * idleness — health fell steadily after completion until it crossed the
     * intervention threshold and started force-showing concerned NPC dialogue
     * over the completion summary. The two defects compound
     * exactly there: no cooldown on a clock that never stops.
     *
     * Idempotent, so calling it from more than one exit path is safe.
     */
    endSession() {
        this._pausedAt = null;
        if (!this._active) return;
        this._active = false;
        this._clearUpdateInterval();
    }

    /** A teacher's pause: nothing is scored until the same story goes on. */
    pauseSession() {
        if (!this._active) return;
        this.endSession();
        this._pausedAt = Date.now();
    }

    /**
     * Start periodic health recalculation (every 30 seconds).
     * @private
     */
    _armUpdateInterval() {
        this._clearUpdateInterval();
        this._updateIntervalId = setInterval(() => {
            this._periodicUpdate();
        }, 30000);
    }

    /**
     * Clear the update interval.
     * @private
     */
    _clearUpdateInterval() {
        if (this._updateIntervalId !== null) {
            clearInterval(this._updateIntervalId);
            this._updateIntervalId = null;
        }
    }
}

// ==========================================
// GLOBAL REGISTRATION
// ==========================================

/**
 * Create and register the global LivingStory instance.
 * The instance is created but NOT initialized -- app.js calls init()
 * and startSession() when appropriate.
 */
(function () {
    window.LivingStory = new LivingStory();
})();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = LivingStory;
}
