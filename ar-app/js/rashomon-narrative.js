/**
 * MARS-VET Rashomon Narrative Engine
 *
 * Orchestrates the "Rashomon AR" narrative perspective system where each role
 * sees the same location from a different point in time and through a different
 * witness's eyes. The module manages whose perspective is active, tracks what
 * has been shared with the team, and assembles the collective timeline.
 *
 * The Rashomon approach creates authentic information gaps:
 * - Navigator sees the early morning routine check (timing/sequence perspective)
 * - Narrator witnesses the customer complaint (contextual/emotional perspective)
 * - Recorder reviews the inspection log (documentary/data perspective)
 * - Critic conducts the quality review (evaluative/compliance perspective)
 *
 * Only by sharing all four perspectives can the team reconstruct the full story.
 */

class RashomonNarrative {
    constructor() {
        /** @type {object|null} Full scenario data object */
        this._scenarioData = null;

        /** @type {string|null} Current role: 'navigator', 'narrator', 'recorder', 'critic' */
        this._currentRole = null;

        /** @type {number} Index into scenarioData.locations[] */
        this._currentLocationIndex = 0;

        /** @type {object|null} narrativePerspectives for current location */
        this._perspectives = null;

        /** @type {Map<string, {shared: boolean, sharedAt: number|null, method: string|null}>} */
        this._sharedPerspectives = new Map();

        /** @type {boolean} Whether the module has been initialized */
        this._active = false;

        /** @type {string} Current language ('en' or 'el') */
        this._language = 'en';

        /** @type {Array} History of sharing events across all locations for research export */
        this._sharingHistory = [];

        /** @type {object} Completeness snapshots per location for research export */
        this._completenessSnapshots = {};

        /** @type {number|null} Timestamp when init() was called */
        this._sessionStartTime = null;

        /** @type {string[]} Default timeline ordering of roles */
        this._defaultTimelineOrder = ['navigator', 'narrator', 'recorder', 'critic'];

        /** @type {string[]} All valid roles */
        this._allRoles = ['navigator', 'narrator', 'recorder', 'critic'];

        /** @type {string|null} Team ID for sharing data schema */
        this._teamId = null;

        /** @type {number|null} Session number (1-N) for sharing data schema */
        this._sessionNumber = null;

    }

    // ==========================================
    // INITIALIZATION
    // ==========================================

    /**
     * Initialize the Rashomon narrative engine for a scenario session.
     * Called by app.js when a scenario starts -- NOT called in the constructor.
     *
     * @param {object} scenarioData - Full scenario data object from scenarios-data.js
     * @param {string} currentRole - The role assigned to the device ('navigator', 'narrator', 'recorder', 'critic')
     * @param {number} currentLocationIndex - Starting location index (usually 0)
     * @param {object} [options] - Additional options for sharing data schema
     * @param {string} [options.teamId] - Team identifier
     * @param {number} [options.sessionNumber] - Session number (1-N)
     */
    init(scenarioData, currentRole, currentLocationIndex, options) {
        this._scenarioData = scenarioData || null;
        this._currentRole = currentRole || null;
        this._currentLocationIndex = (typeof currentLocationIndex === 'number') ? currentLocationIndex : 0;
        this._sessionStartTime = Date.now();
        this._sharingHistory = [];
        this._completenessSnapshots = {};

        // Completeness is judged against the roles the TEAM actually holds:
        // all four, in every team of two, three or four. A team of three
        // seats one student on Navigator+Narrator and a team of two pairs
        // Recorder+Critic too (TeamComposition.seatsFor), and a paired seat
        // shares both of its roles (app.js markInfoShared marks every held
        // role). Four roles operate everywhere, so the team's size does not change the set
        // (a team of three still has a Critic).
        //
        // The history below explains why the size is still resolved here:
        // The size came ONLY from window.app._getTeamSize(), and
        // scene-viewer.html does not load app.js. So on the AR surface —
        // reachable by QR or direct URL — window.app was undefined, the
        // fallback 4 applied, and a 3-member team was graded against a
        // Critic it never had. Completeness capped at 3/4 = 75%, isComplete
        // stayed false forever, LivingStory's info-sharing metric capped with
        // it, and getWritingPrompt kept telling the team to collect the
        // missing viewpoint from a teammate who does not exist. Exactly the
        // bug the paragraph above says the shrink exists to prevent,
        // surviving on the one page where the AR scene actually runs.
        //
        // The caller may now pass the size it already knows. scene-viewer
        // reads it from the team blob for decisionSystem.setTeamSize, so the
        // number was right there.
        try {
            const passed = options && Number(options.teamSize);
            const size = (Number.isFinite(passed) && passed > 0)
                ? passed
                : ((window.app && typeof window.app._getTeamSize === 'function')
                    ? window.app._getTeamSize() : 4);
            // The resolved size stays on the instance for diagnostics; it no
            // longer changes the role set.
            this._teamSize = size;
            this._allRoles = ['navigator', 'narrator', 'recorder', 'critic'];
        } catch (e) {
            this._allRoles = ['navigator', 'narrator', 'recorder', 'critic'];
        }

        // Store team and session info for sharing data schema
        if (options) {
            this._teamId = options.teamId || null;
            this._sessionNumber = (typeof options.sessionNumber === 'number') ? options.sessionNumber : null;
        }

        // Load perspectives for the current location
        this._loadPerspectives();

        // Initialize shared perspective tracking
        this._initSharedTracking();

        this._active = true;


        // Fire initialization event
        document.dispatchEvent(new CustomEvent('rashomon-initialized', {
            detail: {
                role: this._currentRole,
                locationIndex: this._currentLocationIndex,
                hasPerspectives: this._perspectives !== null,
                timestamp: Date.now()
            }
        }));
    }

    // ==========================================
    // STATE QUERIES
    // ==========================================

    /**
     * Check whether the Rashomon narrative engine is active.
     * @returns {boolean}
     */
    isActive(scenarioId, teamId, week) {
        return this._active && (!scenarioId ||
            (this._scenarioData?.id === scenarioId && this._teamId === (teamId || null) &&
             (week == null || this._sessionNumber === week)));
    }

    // Keep the usual record in the story's own week. A repeat needs a new
    // one because the team can only add to the roles already shared.
    shareWeekSuffix(scenario = this._scenarioData, week = this._sessionNumber) {
        return !window.MARSVET_DEMO_SIMULATED_TEAM && Number.isInteger(scenario?.week) &&
            Number.isInteger(week) && week !== scenario.week ? '_w' + week : '';
    }

    /**
     * Get the current perspective object for the active role at the current location.
     * Returns the full perspective including timeframe, witness, scene, keyDetail,
     * emotionalTone, and arVisuals.
     *
     * @param {string} [lang] - Language code ('en' or 'el'). Defaults to current language.
     * @returns {object|null} The perspective object, or null if no data available.
     */
    getCurrentPerspective(lang) {
        if (!this._active || !this._perspectives || !this._currentRole) {
            return null;
        }

        const perspective = this._perspectives[this._currentRole];
        if (!perspective) {
            return null;
        }

        const language = lang || this._language;

        return {
            role: this._currentRole,
            timeframe: this._getText(perspective.timeframe, language),
            witness: this._getText(perspective.witness, language),
            scene: this._getText(perspective.scene, language),
            keyDetail: this._getText(perspective.keyDetail, language),
            emotionalTone: perspective.emotionalTone || null,
            arVisuals: perspective.arVisuals || null,
            locationIndex: this._currentLocationIndex
        };
    }

    /**
     * Get the raw (bilingual) perspective object for a specific role.
     * Useful for internal operations that need both language versions.
     *
     * @param {string} role - The role to get the perspective for
     * @returns {object|null} Raw perspective object or null
     */
    getRawPerspective(role) {
        if (!this._perspectives || !role) {
            return null;
        }
        return this._perspectives[role] || null;
    }

    // ==========================================
    // PERSPECTIVE SHARING
    // ==========================================

    /**
     * Record that a role has shared their perspective with the team.
     * Sharing is a key collaborative event in the Rashomon framework.
     * GUEST MODE: The UI sharing action still works (for app functionality),
     * but no research data is recorded in sharing history.
     *
     * @param {string} role - The role that shared ('navigator', 'narrator', 'recorder', 'critic')
     * @param {string} [method='described_it'] - How it was shared: 'described_it', 'showed_them', 'read_aloud'
     */
    markPerspectiveShared(role, method) {
        if (!this._active || !role) {
            return;
        }

        // Guest mode: update the shared tracking map and fire UI events
        // but do NOT record to sharing history or CASES analytics
        // guest-mode.js as well as ConsentManager: rashomon-narrative.js runs on
        // scene-viewer.html, which loads no app.js, so asking ConsentManager
        // alone answered "not a guest" for everyone on the AR surface.
        const isGuest = window.ConsentManager
            ? window.ConsentManager.isGuestMode()
            : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode());
        if (isGuest) {
            const existing = this._sharedPerspectives.get(role);
            if (existing && existing.shared) return;
            const sharingMethod = method || 'described_it';
            this._sharedPerspectives.set(role, {
                shared: true,
                sharedAt: Date.now(),
                method: sharingMethod
            });
            const perspective = this.getRawPerspective(role);
            // Fire perspective-shared for UI modules (collaboration-ui, ar-scene)
            document.dispatchEvent(new CustomEvent('perspective-shared', {
                detail: {
                    role: role,
                    timeframe: perspective ? this._getText(perspective.timeframe) : '',
                    keyDetail: perspective ? this._getText(perspective.keyDetail) : '',
                    method: sharingMethod,
                    locationIndex: this._currentLocationIndex,
                    timestamp: Date.now()
                }
            }));
            // Fire completeness UI event
            document.dispatchEvent(new CustomEvent('rashomon-completeness-changed', {
                detail: this._calculateCompleteness()
            }));
            return;
        }

        // Validate role
        if (!this._allRoles.includes(role)) {
            console.warn('[RashomonNarrative] Invalid role for sharing:', role);
            return;
        }

        const existing = this._sharedPerspectives.get(role);
        if (existing && existing.shared) {
            // Already shared at the current location; update method if different
            return;
        }

        // The map above is PER-LOCATION and _initSharedTracking() wipes
        // it on every advanceLocation(), including the BACKWARD one behind
        // "← Previous". So on a station revisit the check above is false again
        // for a role that already shared here, briefing-v2 re-renders the
        // share button enabled (it reads the same wiped map), and a second
        // press pushed a SECOND rashomon_sharing row with sharing_order 2 — a
        // fabricated "a second teammate shared second at the same location", in a
        // table that exists only for the AR_ASYMMETRIC arm and that
        // data-export's timestamp-keyed dedupe cannot remove afterwards.
        //
        // _sharingHistory is scenario-scoped (reset only in init), so key the
        // guard on it, exactly as CASES.trackInfoSharing does for its own
        // events. Restoring the map entry also makes isPerspectiveShared()
        // true synchronously, so the revisit shows "✓ Shared!" without waiting
        // for the teamShares snapshot — which needs a teamId, a reachable
        // Firestore and an authenticated read, and is best-effort at best.
        // …and _sharingHistory does not survive the AR ROUND TRIP.
        //
        // It is scenario-scoped only in the sense of "reset in init", and the
        // trip out to scene-viewer.html and back is a real page NAVIGATION:
        // index.html boots fresh, init runs again, and the array is empty. So
        // the guard above held for the "← Previous" revisit it was written for
        // and not for the one the core per-location loop takes several times a
        // lesson. Measured on the emulator: one student, one role, one
        // station, share → AR → back → share = two rashomon_sharing rows, the
        // second claiming a second teammate shared at that location.
        //
        // What stood in for the guard was the teamShares listener, which
        // re-applies the student's own roles so the button repaints as done —
        // but that is a NETWORK round trip and briefing-v2 renders the button
        // enabled immediately, so it only ever covered a student slower than
        // Firestore. The ledger below is the durable half: scoped to the current
        // scenario and week, so next week's lesson at the same station starts
        // clean, and holding no research data of its own.
        const loggedHere = this._sharingHistory.find(
            (e) => e.location_index === this._currentLocationIndex && e.role_shared === role
        ) || this._persistedShare(role);
        if (loggedHere) {
            this._sharedPerspectives.set(role, {
                shared: true,
                sharedAt: loggedHere.timestamp,
                method: loggedHere.sharing_method
            });
            try {
                document.dispatchEvent(new CustomEvent('rashomon-completeness-changed', {
                    detail: this._calculateCompleteness()
                }));
            } catch (e) { /* repaint is best-effort */ }
            return;
        }

        const sharingMethod = method || 'described_it';
        const timestamp = Date.now();
        const isoTimestamp = new Date(timestamp).toISOString();

        // Update tracking map
        this._sharedPerspectives.set(role, {
            shared: true,
            sharedAt: timestamp,
            method: sharingMethod
        });

        // Get perspective details for the event
        const perspective = this.getRawPerspective(role);
        const timeframeText = perspective ? this._getText(perspective.timeframe) : '';
        const keyDetailText = perspective ? this._getText(perspective.keyDetail) : '';

        // Calculate completeness AFTER the current share (as 0.00-1.00 float)
        const completeness = this._calculateCompleteness();
        const storyCompleteness = completeness.percentage / 100;

        // The ordinal is HOW MANY PERSPECTIVES ARE IN, not how many
        // times the local device pressed the button.
        //
        // It is not a per-device counter: applyRemoteShare, which is how a
        // teammate's share reaches the local device, would never touch it. Every
        // student shares their own role's perspective exactly once per
        // location, so such a counter would go 0 -> 1 and stop: `sharing_order`
        // would be the constant 1 on every row from every student in every team. The column is documented as "ordinal position
        // at this location: 1st, 2nd, 3rd, 4th" and is the only record of the
        // ORDER a team pooled its evidence in.
        //
        // Worse, the row contradicted itself: story_completeness IS computed
        // from _sharedPerspectives, which applyRemoteShare does update, so a
        // third sharer filed `sharing_order: 1, story_completeness: 0.75`.
        //
        // Counting the shared set closes both at once — the current share is already
        // in it, so its size IS the share's ordinal, and it is right however
        // many teammates got there first.
        const sharingOrder = completeness.sharedRoles.length;

        // Record in sharing history with full research data schema
        this._sharingHistory.push({
            // Required schema fields
            team_id: this._teamId || null,
            session_number: this._sessionNumber || null,
            location_index: this._currentLocationIndex,
            role_shared: role,
            sharing_timestamp: isoTimestamp,
            sharing_order: sharingOrder,
            sharing_method: sharingMethod,
            story_completeness: parseFloat(storyCompleteness.toFixed(2)),
            // Additional context fields
            role: role,
            method: sharingMethod,
            locationIndex: this._currentLocationIndex,
            timestamp: timestamp,
            timeframe: timeframeText,
            keyDetail: keyDetailText,
            completenessAtTime: completeness.percentage
        });

        // And remember it across the AR navigation, before anything
        // below can throw. See _shareLedger.
        this._recordPersistedShare(role, sharingMethod, timestamp);

        // Fire custom event for other modules to listen to
        document.dispatchEvent(new CustomEvent('perspective-shared', {
            detail: {
                role: role,
                timeframe: timeframeText,
                keyDetail: keyDetailText,
                method: sharingMethod,
                locationIndex: this._currentLocationIndex,
                timestamp: timestamp
            }
        }));

        // Track info sharing in CASES framework if available
        if (window.CASES && typeof window.CASES.trackInfoSharing === 'function') {
            try {
                window.CASES.trackInfoSharing(
                    role,
                    sharingMethod,
                    'narrative_perspective',
                    this._currentLocationIndex
                );
            } catch (e) {
                console.warn('[RashomonNarrative] Error calling CASES.trackInfoSharing:', e);
            }
        }

        // Snapshot completeness after share
        const updatedCompleteness = this._calculateCompleteness();
        this._completenessSnapshots[`loc${this._currentLocationIndex}_${role}`] = {
            ...updatedCompleteness,
            timestamp: timestamp
        };

        // Persist the full per-share research record (P1 §56 Stream-2 battery:
        // role-enactment order, sharing modality, narrative-completeness) so it
        // survives off-device. The live _sharingHistory above stays in memory
        // only; the LA event rides the standard logEvent → localStorage → Firestore
        // pipeline so a teacher-side dashboard can reconstruct the sharing table.
        // logEvent() already short-circuits in guest/inactive mode, so guest
        // shares (handled by the early return above) are never persisted here.
        if (window.LA && typeof window.LA.logEvent === 'function') {
            try {
                window.LA.logEvent('rashomon_sharing', {
                    team_id: this._teamId || null,
                    session_number: this._sessionNumber || null,
                    location_index: this._currentLocationIndex,
                    role_shared: role,
                    sharing_timestamp: isoTimestamp,
                    sharing_order: sharingOrder,
                    sharing_method: sharingMethod,
                    story_completeness: parseFloat(storyCompleteness.toFixed(2))
                });
            } catch (e) {
                console.warn('[RashomonNarrative] Error persisting rashomon_sharing event:', e);
            }
        }


        // Fire completeness update event
        document.dispatchEvent(new CustomEvent('rashomon-completeness-changed', {
            detail: updatedCompleteness
        }));
    }

    /**
     * The durable half of the duplicate-share guard.
     *
     * Holds ONLY what the guard needs to refuse a second row: which
     * (location, role) pairs the device has already filed, and when. No
     * perspective text, no completeness, nothing that is itself research
     * data — the research record is the LA event, and the ledger exists so that
     * record is written once.
     *
     * Scoped to the scenario AND the week, so it answers "have I already
     * shared, in the current lesson" and never "have I ever shared". A
     * stored ledger from another scenario or another week is discarded on
     * read rather than migrated: starting clean is the correct behaviour for
     * both, and it means the key can never accumulate.
     * @private
     */
    _shareLedger() {
        try {
            const raw = JSON.parse(localStorage.getItem('marsvet-rashomon-shared') || 'null');
            const scenarioId = this._scenarioData && this._scenarioData.id;
            if (!raw || !scenarioId || raw.scenarioId !== scenarioId) return null;
            if ((raw.teamId || null) !== this._teamId) return null;
            if (raw.week !== (this._sessionNumber == null ? null : this._sessionNumber)) return null;
            return (raw.shares && typeof raw.shares === 'object') ? raw : null;
        } catch (e) { return null; }
    }

    /**
     * Has the device already filed a share for `role` at the current location?
     * Returns a record shaped like a _sharingHistory entry so the one guard
     * can read either source.
     * @private
     */
    _persistedShare(role) {
        const led = this._shareLedger();
        const hit = led && led.shares[this._currentLocationIndex + '|' + role];
        if (!hit) return null;
        return {
            location_index: this._currentLocationIndex,
            role_shared: role,
            timestamp: Number(hit.at) || Date.now(),
            sharing_method: hit.method || 'described_it'
        };
    }

    /** @private */
    _recordPersistedShare(role, method, timestamp) {
        try {
            const scenarioId = this._scenarioData && this._scenarioData.id;
            if (!scenarioId) return;
            const led = this._shareLedger() || {
                scenarioId,
                teamId: this._teamId,
                week: (this._sessionNumber == null ? null : this._sessionNumber),
                shares: {}
            };
            led.shares[this._currentLocationIndex + '|' + role] = {
                at: timestamp, method: method
            };
            localStorage.setItem('marsvet-rashomon-shared', JSON.stringify(led));
        } catch (e) { /* the in-memory guard still holds for the page's life */ }
    }

    /**
     * Apply a TEAMMATE's share that arrived over the wire (the app's
     * teamShares Firestore listener). Updates the shared-tracking map and
     * fires the same UI events as a local share, so the Story Timeline and
     * completeness badge repaint on every device — but records NOTHING in
     * sharing history, CASES or the LA event stream: the device that pressed
     * the button already logged the research record, and logging it again
     * here would double-count every share once per teammate.
     *
     * The event names the ROLE that shared and carries none of its
     * perspective, so timeframe and keyDetail are empty. That text is the
     * teammate's private information in the asymmetric arm, which the team
     * is meant to pass on by talking, and every listener on the device gets
     * this event. With the text on it, one press showed the sharer's
     * timeframe and the start of their key detail on every teammate's Story
     * Timeline, and the NPC acknowledgement read the timeframe out. The
     * fields stay, empty, so the event keeps its shape.
     *
     * @param {string} role - The teammate's role that shared
     * @param {string} [method='described_it'] - How it was shared
     * @param {number} [timestamp] - Epoch ms of the original share
     */
    applyRemoteShare(role, method, timestamp) {
        if (!this._active || !role || !this._allRoles.includes(role)) {
            return;
        }
        const existing = this._sharedPerspectives.get(role);
        if (existing && existing.shared) {
            return;   // already known (locally shared, or an earlier remote apply)
        }
        const sharingMethod = method || 'described_it';
        this._sharedPerspectives.set(role, {
            shared: true,
            sharedAt: timestamp || Date.now(),
            method: sharingMethod,
            remote: true
        });
        document.dispatchEvent(new CustomEvent('perspective-shared', {
            detail: {
                role: role,
                timeframe: '',
                keyDetail: '',
                method: sharingMethod,
                locationIndex: this._currentLocationIndex,
                timestamp: timestamp || Date.now(),
                remote: true
            }
        }));
        document.dispatchEvent(new CustomEvent('rashomon-completeness-changed', {
            detail: this._calculateCompleteness()
        }));
    }

    /**
     * Whether a role's perspective is marked shared at the current location
     * (locally or via a teammate's synced share).
     *
     * @param {string} role - Role to check
     * @returns {boolean}
     */
    isPerspectiveShared(role) {
        const status = this._sharedPerspectives ? this._sharedPerspectives.get(role) : null;
        return !!(status && status.shared);
    }

    /**
     * Get an array of all perspectives that have been shared so far at the current location.
     *
     * @param {string} [lang] - Language code. Defaults to current language.
     * @returns {Array<object>} Array of shared perspective objects
     */
    getSharedPerspectives(lang) {
        if (!this._active) {
            return [];
        }

        const language = lang || this._language;
        const shared = [];

        this._sharedPerspectives.forEach((status, role) => {
            if (status.shared) {
                const perspective = this.getRawPerspective(role);
                if (perspective) {
                    shared.push({
                        role: role,
                        timeframe: this._getText(perspective.timeframe, language),
                        witness: this._getText(perspective.witness, language),
                        scene: this._getText(perspective.scene, language),
                        keyDetail: this._getText(perspective.keyDetail, language),
                        emotionalTone: perspective.emotionalTone || null,
                        sharedAt: status.sharedAt,
                        method: status.method
                    });
                }
            }
        });

        return shared;
    }

    // ==========================================
    // TIMELINE ASSEMBLY
    // ==========================================

    /**
     * Combine all shared perspectives into a chronological timeline.
     * Uses the location's timelineOrder for sorting.
     *
     * @param {string} [lang] - Language code. Defaults to current language.
     * @returns {object} { timeline: Array, completeness: number, missingRoles: Array }
     */
    assemblePerspectives(lang) {
        if (!this._active) {
            return {
                timeline: [],
                completeness: 0,
                missingRoles: [...this._allRoles]
            };
        }

        const language = lang || this._language;
        const timelineOrder = this._getTimelineOrder();
        const completeness = this._calculateCompleteness();

        // Build timeline entries sorted by timelineOrder
        const timeline = [];

        timelineOrder.forEach(role => {
            const status = this._sharedPerspectives.get(role);
            if (status && status.shared) {
                // A teacher's own story has no authored perspectives, only what
                // each role is told (roleExclusiveInfo). Its pieces are told
                // all the same: left out here, the team's panel stood at
                // "0 of 4 told" however many had shared.
                const perspective = this.getRawPerspective(role) || {};
                timeline.push({
                    role: role,
                    timeframe: this._getText(perspective.timeframe, language),
                    keyDetail: this._getText(perspective.keyDetail, language),
                    witness: this._getText(perspective.witness, language),
                    scene: this._getText(perspective.scene, language),
                    emotionalTone: perspective.emotionalTone || null,
                    sharedAt: status.sharedAt,
                    method: status.method
                });
            }
        });

        return {
            timeline: timeline,
            completeness: completeness.percentage,
            missingRoles: completeness.missingRoles
        };
    }

    // ==========================================
    // STORY COMPLETENESS
    // ==========================================

    /**
     * Get the current story completeness status.
     *
     * @returns {object} { percentage: number, sharedRoles: string[], missingRoles: string[], isComplete: boolean }
     */
    getStoryCompleteness() {
        return this._calculateCompleteness();
    }

    // ==========================================
    // WRITING PROMPT GENERATION
    // ==========================================

    /**
     * Generate a dynamic writing prompt based on which perspectives have been shared.
     * Provides different prompts for complete vs partial sharing.
     *
     * @param {string} [lang] - Language code. Defaults to current language.
     * @returns {string} The writing prompt text
     */
    getWritingPrompt(lang) {
        const language = lang || this._language;
        const completeness = this._calculateCompleteness();

        if (completeness.isComplete) {
            return this._getCompleteWritingPrompt(language);
        }

        return this._getPartialWritingPrompt(completeness, language);
    }

    // (Removed) getFullWritingPrompt — its doc claimed "Used by AR_SYMMETRIC
    // condition", and it had no caller in any file. AR_SYMMETRIC never
    // initialises the module at all (RashomonNarrative is the asymmetric
    // sharing mechanic), so the sentence described a wiring that could not
    // exist. _getCompleteWritingPrompt is still reached the real way, through
    // getWritingPrompt once completeness hits 100%.

    /**
     * How many roles the team ACTUALLY holds, as a word.
     *
     * Shared by both writing prompts. An earlier fix replaced the hardcoded "four" in
     * the PARTIAL prompt with the same table and left the complete one
     * alone, which was invisible at the time: a 3-of-4 team could never reach
     * 100% on the shell, so the complete prompt was unreachable for precisely
     * the team the count is wrong for. Sizing the story by presence made it
     * reachable, and it opened with "Bring together all four perspectives".
     * One table, so the pair cannot drift a third time. Greek takes the
     * accusative plural: δύο / τρεις / τέσσερις.
     * @private
     */
    _roleCountWord(lang) {
        const n = this._allRoles.length;
        return (lang === 'el')
            ? ({ 2: 'δύο', 3: 'τρεις',
                 4: 'τέσσερις' }[n] || String(n))
            : ({ 2: 'two', 3: 'three', 4: 'four' }[n] || String(n));
    }

    /**
     * Generate writing prompt when all perspectives are shared.
     *
     * Built from _allRoles rather than from a fixed four-role sentence.
     * A team with no Critic seat was told to bring together "all four
     * perspectives … and the Critic's assessment of what was done well" —
     * naming the one role the app itself refuses to let anyone claim, in the
     * message that congratulates them for finishing. Same defect as was fixed in
     * the partial prompt; it survived here only because the branch was
     * unreachable for that team until the completeness maths were corrected.
     *
     * @private
     * @param {string} lang
     * @returns {string}
     */
    _getCompleteWritingPrompt(lang) {
        // Scenario-agnostic collaboration framing. The scenario's own
        // writingTask.instruction is the deliverable (app.js shows it); the prompt
        // only reminds the team to weave in every role's contribution, so it
        // must NOT assume an investigation/"witness/timeline" shape that fits
        // HVAC inspection but not, say, a hospitality handover report.
        const clauses = {
            en: {
                navigator: "the Navigator's sequence of steps",
                narrator: "the Narrator's account of what people said and experienced",
                recorder: "the Recorder's documented data",
                critic: "the Critic's assessment of what was done well or could be improved"
            },
            el: {
                navigator: '\u03C4\u03B7\u03BD \u03B1\u03BA\u03BF\u03BB\u03BF\u03C5\u03B8\u03AF\u03B1 '
                    + '\u03B2\u03B7\u03BC\u03AC\u03C4\u03C9\u03BD \u03C4\u03BF\u03C5 \u03A0\u03BB\u03BF\u03B7\u03B3\u03BF\u03CD',
                narrator: '\u03C4\u03B7\u03BD \u03C0\u03B5\u03C1\u03B9\u03B3\u03C1\u03B1\u03C6\u03AE '
                    + '\u03C4\u03BF\u03C5 \u0391\u03C6\u03B7\u03B3\u03B7\u03C4\u03AE \u03B3\u03B9\u03B1 '
                    + '\u03CC\u03C3\u03B1 \u03B5\u03B9\u03C0\u03CE\u03B8\u03B7\u03BA\u03B1\u03BD \u03BA\u03B1\u03B9 '
                    + '\u03B2\u03B9\u03CE\u03B8\u03B7\u03BA\u03B1\u03BD',
                recorder: '\u03C4\u03B1 \u03BA\u03B1\u03C4\u03B1\u03B3\u03B5\u03B3\u03C1\u03B1\u03BC\u03BC\u03AD\u03BD\u03B1 '
                    + '\u03B4\u03B5\u03B4\u03BF\u03BC\u03AD\u03BD\u03B1 \u03C4\u03BF\u03C5 '
                    + '\u039A\u03B1\u03C4\u03B1\u03B3\u03C1\u03B1\u03C6\u03AD\u03B1',
                critic: '\u03C4\u03B7\u03BD \u03B1\u03BE\u03B9\u03BF\u03BB\u03CC\u03B3\u03B7\u03C3\u03B7 '
                    + '\u03C4\u03BF\u03C5 \u039A\u03C1\u03B9\u03C4\u03B9\u03BA\u03BF\u03CD \u03B3\u03B9\u03B1 '
                    + '\u03C4\u03BF \u03C4\u03B9 \u03AD\u03B3\u03B9\u03BD\u03B5 \u03C3\u03C9\u03C3\u03C4\u03AC '
                    + '\u03AE \u03C4\u03B9 \u03BC\u03C0\u03BF\u03C1\u03B5\u03AF \u03BD\u03B1 '
                    + '\u03B2\u03B5\u03BB\u03C4\u03B9\u03C9\u03B8\u03B5\u03AF'
            }
        };
        const set = clauses[lang] || clauses.en;
        const parts = this._allRoles.map((r) => set[r] || r);
        // The old four-role sentence used a serial comma before the
        // final conjunction, in BOTH languages ("…data, and the Critic's…" /
        // «…\u039A\u03B1\u03C4\u03B1\u03B3\u03C1\u03B1\u03C6\u03AD\u03B1, \u03BA\u03B1\u03B9…»). Keeping it means a
        // four-role team reads exactly what it read before — the only team
        // whose wording should change is the one the old sentence was wrong
        // for. Two items take no comma.
        const AND = (lang === 'el') ? '\u03BA\u03B1\u03B9 ' : 'and ';
        const list = parts.length > 2
            ? parts.slice(0, -1).join(', ') + ', ' + AND + parts[parts.length - 1]
            : (parts.length === 2
                ? parts[0] + ' ' + AND + parts[1]
                : (parts[0] || ''));
        const count = this._roleCountWord(lang);

        if (lang === 'el') {
            return '\u03A3\u03C5\u03BD\u03B4\u03C5\u03AC\u03C3\u03C4\u03B5 \u03BA\u03B1\u03B9 '
                + '\u03C4\u03B9\u03C2 ' + count + ' \u03BF\u03C0\u03C4\u03B9\u03BA\u03AD\u03C2 '
                + '\u03C3\u03C4\u03B7\u03BD \u03B1\u03BD\u03B1\u03C6\u03BF\u03C1\u03AC \u03C3\u03B1\u03C2: '
                + list + '.';
        }
        return 'Bring together all ' + count + ' perspectives in your report: ' + list + '.';
    }

    /**
     * Generate writing prompt when only some perspectives are shared.
     * @private
     * @param {object} completeness - Result from _calculateCompleteness()
     * @param {string} lang
     * @returns {string}
     */
    _getPartialWritingPrompt(completeness, lang) {
        const sharedRoles = completeness.sharedRoles;
        const missingRoles = completeness.missingRoles;

        const roleLabels = {
            en: {
                navigator: 'the Navigator',
                narrator: 'the Narrator',
                recorder: 'the Recorder',
                critic: 'the Critic'
            },
            el: {
                navigator: '\u03BF \u03A0\u03BB\u03BF\u03B7\u03B3\u03CC\u03C2',
                narrator: '\u03BF \u0391\u03C6\u03B7\u03B3\u03B7\u03C4\u03AE\u03C2',
                recorder: '\u03BF \u039A\u03B1\u03C4\u03B1\u03B3\u03C1\u03B1\u03C6\u03AD\u03B1\u03C2',
                critic: '\u03BF \u039A\u03C1\u03B9\u03C4\u03B9\u03BA\u03CC\u03C2'
            }
        };

        const labels = roleLabels[lang] || roleLabels.en;

        if (sharedRoles.length === 0) {
            if (lang === 'el') {
                return '\u039A\u03B1\u03BC\u03AF\u03B1 \u03BF\u03C0\u03C4\u03B9\u03BA\u03AE \u03B4\u03B5\u03BD '
                    + '\u03AD\u03C7\u03B5\u03B9 \u03BA\u03BF\u03B9\u03BD\u03BF\u03C0\u03BF\u03B9\u03B7\u03B8\u03B5\u03AF '
                    + '\u03B1\u03BA\u03CC\u03BC\u03B1. \u039A\u03AC\u03B8\u03B5 \u03BC\u03AD\u03BB\u03BF\u03C2 '
                    + '\u03C4\u03B7\u03C2 \u03BF\u03BC\u03AC\u03B4\u03B1\u03C2 \u03C0\u03C1\u03AD\u03C0\u03B5\u03B9 '
                    + '\u03BD\u03B1 \u03BC\u03BF\u03B9\u03C1\u03B1\u03C3\u03C4\u03B5\u03AF \u03C4\u03B9 '
                    + '\u03B5\u03AF\u03B4\u03B5 \u03C0\u03C1\u03B9\u03BD \u03BF\u03BB\u03BF\u03BA\u03BB\u03B7\u03C1\u03CE\u03C3\u03B5\u03C4\u03B5 '
                    + '\u03C4\u03B7\u03BD \u03B1\u03BD\u03B1\u03C6\u03BF\u03C1\u03AC \u03C3\u03B1\u03C2.';
            }
            return 'No perspectives have been shared. Each team member needs to share '
                + 'what they observed before your report can be complete.';
        }

        const sharedNames = sharedRoles.map(r => labels[r] || r).join(', ');
        const missingNames = missingRoles.map(r => labels[r] || r).join(', ');
        // Say how many roles the team ACTUALLY has. Both sentences
        // below ended in "all four roles" / «και τους τέσσερις ρόλους», hard
        // coded, even for a 3-member team whose _allRoles was deliberately
        // shrunk to drop the Critic (see init). So the one team the shrink
        // exists to protect was still told to cover a role it does not hold —
        // the same "collect a viewpoint from a teammate who does not exist"
        // that was fixed in the completeness maths, left standing in the
        // prose. Greek takes the accusative plural, τρεις / τέσσερις.
        const countWord = this._roleCountWord(lang);

        if (lang === 'el') {
            return '\u039F\u03C0\u03C4\u03B9\u03BA\u03AD\u03C2 \u03C0\u03BF\u03C5 '
                + '\u03BC\u03BF\u03B9\u03C1\u03AC\u03C3\u03C4\u03B7\u03BA\u03B1\u03BD \u03C9\u03C2 \u03C4\u03CE\u03C1\u03B1: '
                + sharedNames + '. \u0391\u03C0\u03BF\u03BC\u03AD\u03BD\u03BF\u03C5\u03BD: '
                + missingNames + '. \u03A3\u03C5\u03B3\u03BA\u03B5\u03BD\u03C4\u03C1\u03CE\u03C3\u03C4\u03B5 '
                + '\u03C4\u03B9\u03C2 \u03BF\u03C0\u03C4\u03B9\u03BA\u03AD\u03C2 \u03C0\u03BF\u03C5 \u03BB\u03B5\u03AF\u03C0\u03BF\u03C5\u03BD '
                + '\u03B1\u03C0\u03CC \u03C4\u03BF\u03C5\u03C2 \u03C3\u03C5\u03BC\u03C0\u03B1\u03AF\u03BA\u03C4\u03B5\u03C2 \u03C3\u03B1\u03C2 '
                + '\u03CE\u03C3\u03C4\u03B5 \u03B7 \u03B1\u03BD\u03B1\u03C6\u03BF\u03C1\u03AC \u03C3\u03B1\u03C2 '
                + '\u03BD\u03B1 \u03BA\u03B1\u03BB\u03CD\u03C0\u03C4\u03B5\u03B9 \u03BA\u03B1\u03B9 \u03C4\u03BF\u03C5\u03C2 '
                + countWord + ' \u03C1\u03CC\u03BB\u03BF\u03C5\u03C2.';
        }

        return 'Perspectives shared so far: ' + sharedNames + '. Still to gather: '
            + missingNames + '. Collect the missing viewpoints from your teammates so '
            + 'your report covers all ' + countWord + ' roles.';
    }

    // ==========================================
    // LOCATION MANAGEMENT
    // ==========================================

    /**
     * Advance to a new location, resetting shared perspectives and loading new data.
     *
     * @param {number} newLocationIndex - The new location index
     */
    advanceLocation(newLocationIndex) {
        if (!this._active) {
            console.warn('[RashomonNarrative] Cannot advance location: not active');
            return;
        }

        if (typeof newLocationIndex !== 'number' || newLocationIndex < 0) {
            console.warn('[RashomonNarrative] Invalid location index:', newLocationIndex);
            return;
        }

        if (newLocationIndex === this._currentLocationIndex) {
            console.debug('[RashomonNarrative] advanceLocation noop: already at location',
                newLocationIndex);
            return;
        }

        // Snapshot completeness for the location we are leaving
        const leavingCompleteness = this._calculateCompleteness();
        this._completenessSnapshots[`loc${this._currentLocationIndex}_final`] = {
            ...leavingCompleteness,
            timestamp: Date.now()
        };

        // Update location index
        const previousIndex = this._currentLocationIndex;
        this._currentLocationIndex = newLocationIndex;

        // Load new perspectives
        this._loadPerspectives();

        // Reset shared tracking for new location
        this._initSharedTracking();


        // Fire location changed event
        document.dispatchEvent(new CustomEvent('rashomon-location-changed', {
            detail: {
                previousLocationIndex: previousIndex,
                newLocationIndex: newLocationIndex,
                hasPerspectives: this._perspectives !== null,
                timestamp: Date.now()
            }
        }));
    }

    // ==========================================
    // SHARING DATA SCHEMA SETTERS
    // ==========================================

    /**
     * Set the team ID for sharing data schema.
     * Can be called after init() when team info becomes available.
     * @param {string} teamId - The team identifier
     */
    setTeamId(teamId) {
        this._teamId = teamId || null;
    }

    /**
     * Set the session number for sharing data schema.
     * Can be called after init() when session info becomes available.
     * @param {number} sessionNumber - The session number (1-N)
     */
    setSessionNumber(sessionNumber) {
        this._sessionNumber = (typeof sessionNumber === 'number') ? sessionNumber : null;
    }

    // ==========================================
    // LANGUAGE
    // ==========================================

    /**
     * Set the display language.
     *
     * @param {string} lang - Language code ('en' or 'el')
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
     * Includes sharing order, timestamps, completeness at each phase,
     * and time to full assembly.
     * GUEST MODE: Returns minimal data with no research records.
     *
     * @returns {object} Research data object
     */
    exportData() {
        // Guest mode: return minimal data — no research records
        if (window.ConsentManager
            ? window.ConsentManager.isGuestMode()
            : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode())) {
            return {
                module: 'RashomonNarrative',
                version: '1.1.0',
                active: this._active,
                guestMode: true,
                reason: 'Guest mode — no data collected'
            };
        }

        const currentCompleteness = this._active ? this._calculateCompleteness() : null;

        // Calculate time to full assembly per location
        const assemblyTimes = {};
        this._sharingHistory.forEach(entry => {
            const locKey = `location_${entry.location_index != null ? entry.location_index : entry.locationIndex}`;
            if (!assemblyTimes[locKey]) {
                assemblyTimes[locKey] = {
                    firstShareTimestamp: entry.timestamp,
                    lastShareTimestamp: entry.timestamp,
                    sharingOrder: []
                };
            }
            assemblyTimes[locKey].lastShareTimestamp = entry.timestamp;
            assemblyTimes[locKey].sharingOrder.push({
                role: entry.role_shared || entry.role,
                method: entry.sharing_method || entry.method,
                timestamp: entry.sharing_timestamp || new Date(entry.timestamp).toISOString(),
                sharing_order: entry.sharing_order,
                story_completeness: entry.story_completeness,
                completenessAtTime: entry.completenessAtTime
            });
        });

        // Calculate elapsed time for each location's assembly
        Object.keys(assemblyTimes).forEach(key => {
            const loc = assemblyTimes[key];
            loc.timeToCurrentAssemblyMs = loc.lastShareTimestamp - loc.firstShareTimestamp;
        });

        // Build flat rashomon_sharing table records (required schema)
        // Use pseudonymised team IDs for research exports
        const pseudoTeamId = window.PseudonymisedIds && this._teamId
            ? window.PseudonymisedIds.getTeamPseudoId(this._teamId)
            : this._teamId;
        const rashomonSharingTable = this._sharingHistory.map(entry => {
            const entryTeamId = entry.team_id || this._teamId || null;
            const resolvedTeamId = entryTeamId && window.PseudonymisedIds
                ? window.PseudonymisedIds.getTeamPseudoId(entryTeamId)
                : entryTeamId;
            return {
            team_id: resolvedTeamId,
            // != null, not ||: week 0 (the training scenario) is a real week.
            session_number: entry.session_number != null ? entry.session_number : (this._sessionNumber != null ? this._sessionNumber : null),
            location_index: entry.location_index != null ? entry.location_index : entry.locationIndex,
            role_shared: entry.role_shared || entry.role,
            sharing_timestamp: entry.sharing_timestamp || new Date(entry.timestamp).toISOString(),
            sharing_order: entry.sharing_order || null,
            sharing_method: entry.sharing_method || entry.method,
            story_completeness: entry.story_completeness != null ? entry.story_completeness : (entry.completenessAtTime / 100)
            };
        });

        return {
            module: 'RashomonNarrative',
            version: '1.1.0',
            active: this._active,
            sessionStartTime: this._sessionStartTime,
            exportedAt: new Date().toISOString(),
            currentRole: this._currentRole,
            currentLocationIndex: this._currentLocationIndex,
            teamId: pseudoTeamId || this._teamId,
            sessionNumber: this._sessionNumber,
            currentCompleteness: currentCompleteness,
            sharingHistory: this._sharingHistory,
            rashomonSharingTable: rashomonSharingTable,
            completenessSnapshots: this._completenessSnapshots,
            assemblyTimes: assemblyTimes,
            totalPerspectivesShared: this._sharingHistory.length,
            sessionDurationMs: this._sessionStartTime ? (Date.now() - this._sessionStartTime) : 0
        };
    }

    // ==========================================
    // PRIVATE HELPERS
    // ==========================================

    /**
     * Load narrativePerspectives from scenario data for the current location.
     * @private
     */
    _loadPerspectives() {
        this._perspectives = null;

        if (!this._scenarioData) {
            console.warn('[RashomonNarrative] No scenario data available');
            return;
        }

        // Access locations array
        const locations = this._scenarioData.locations;
        if (!Array.isArray(locations) || this._currentLocationIndex >= locations.length) {
            console.warn('[RashomonNarrative] Location index out of range:',
                this._currentLocationIndex);
            return;
        }

        const location = locations[this._currentLocationIndex];
        if (!location) {
            console.warn('[RashomonNarrative] Location is null at index:',
                this._currentLocationIndex);
            return;
        }

        // narrativePerspectives can be at location.content.narrativePerspectives
        // or directly at location.narrativePerspectives
        const content = location.content;
        if (content && content.narrativePerspectives) {
            this._perspectives = content.narrativePerspectives;
        } else if (location.narrativePerspectives) {
            this._perspectives = location.narrativePerspectives;
        }

        if (this._perspectives) {
        } else {
            console.warn('[RashomonNarrative] No narrativePerspectives found for location',
                this._currentLocationIndex);
        }
    }

    /**
     * Initialize or reset the shared perspectives tracking map.
     * @private
     */
    _initSharedTracking() {
        this._sharedPerspectives = new Map();

        this._allRoles.forEach(role => {
            this._sharedPerspectives.set(role, {
                shared: false,
                sharedAt: null,
                method: null
            });
        });
    }

    /**
     * Calculate the current story completeness.
     * @private
     * @returns {object} { percentage: number, sharedRoles: string[], missingRoles: string[], isComplete: boolean }
     */
    _calculateCompleteness() {
        const sharedRoles = [];
        const missingRoles = [];

        this._allRoles.forEach(role => {
            const status = this._sharedPerspectives.get(role);
            if (status && status.shared) {
                sharedRoles.push(role);
            } else {
                missingRoles.push(role);
            }
        });

        const totalRoles = this._allRoles.length;
        const percentage = totalRoles > 0
            ? Math.round((sharedRoles.length / totalRoles) * 100)
            : 0;

        return {
            percentage: percentage,
            sharedRoles: sharedRoles,
            missingRoles: missingRoles,
            isComplete: missingRoles.length === 0
        };
    }

    /**
     * Get the timeline order for the current location.
     * Falls back to the default order if not specified in the data.
     * @private
     * @returns {string[]}
     */
    _getTimelineOrder() {
        if (!this._scenarioData || !Array.isArray(this._scenarioData.locations)) {
            return [...this._defaultTimelineOrder];
        }

        const location = this._scenarioData.locations[this._currentLocationIndex];
        if (!location) {
            return [...this._defaultTimelineOrder];
        }

        // Check location.content.timelineOrder or location.timelineOrder
        const content = location.content;
        if (content && Array.isArray(content.timelineOrder)) {
            return content.timelineOrder;
        }
        if (Array.isArray(location.timelineOrder)) {
            return location.timelineOrder;
        }

        return [...this._defaultTimelineOrder];
    }

    /**
     * Get text in the specified language from a bilingual object.
     * Handles strings, bilingual objects {en, el}, null, and undefined gracefully.
     *
     * @private
     * @param {string|object|null|undefined} obj - Text object or plain string
     * @param {string} [lang] - Language code. Defaults to this._language.
     * @returns {string}
     */
    _getText(obj, lang) {
        if (obj === null || obj === undefined) {
            return '';
        }
        if (typeof obj === 'string') {
            return obj;
        }
        if (typeof obj === 'object') {
            const language = lang || this._language;
            return obj[language] || obj['en'] || '';
        }
        return String(obj);
    }
}

// ==========================================
// GLOBAL REGISTRATION
// ==========================================

/**
 * Create and register the global RashomonNarrative instance.
 * The instance is created but NOT initialized -- app.js calls init()
 * when a scenario starts.
 */
(function () {
    window.RashomonNarrative = new RashomonNarrative();
})();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = RashomonNarrative;
}
