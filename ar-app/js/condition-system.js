/**
 * MARS-VET Condition System
 *
 * Implements the research condition logic for 2×2 factorial design.
 *
 * RESEARCH DESIGN:
 * - AR_ASYMMETRIC Condition: AR-enabled information asymmetry
 *   - Same QR/station → DIFFERENT content per role
 *   - Requires collaboration to share role-exclusive information
 *
 * - AR_SYMMETRIC Condition: AR without asymmetry
 *   - Same QR/station → IDENTICAL content for all roles
 *   - All team members see the same information
 *
 * KEY PRINCIPLE: AR is methodologically necessary for BOTH conditions.
 * The ONLY difference is whether content is role-differentiated (AR_ASYMMETRIC)
 * or identical (AR_SYMMETRIC).
 */

const ConditionSystem = {
    // Storage key for condition data
    STORAGE_KEY: 'marsvet-condition',

    // Valid conditions
    CONDITIONS: {
        AR_ASYMMETRIC: 'AR_ASYMMETRIC',
        AR_SYMMETRIC: 'AR_SYMMETRIC'
    },

    // Current condition state
    currentCondition: null,
    isInitialized: false,

    /**
     * Initialize the condition system
     * Loads condition from storage or Firebase if available
     */
    async init() {
        // Try to load from localStorage first
        const stored = this.getStoredCondition();
        if (stored) {
            this.currentCondition = stored.condition;
            this.isInitialized = true;
            console.log('Condition System initialized:', this.currentCondition);
            return;
        }

        // NOTE: init() used to fall back to reading the team's latest
        // /sessions doc from Firestore. Server-side per-teacher isolation
        // now denies that read to students (sessions are teacher-scoped),
        // so the fallback could never succeed again and was removed.
        // Conditions reach the student through the team doc: the hub stamps
        // team.condition on every /teams doc (TeamManager.setClassCondition)
        // and app.js reads it on join, then caches it in localStorage. The
        // settings/conditionAssignments doc is hub-side bookkeeping only —
        // no student code reads it.

        this.isInitialized = true;
        console.log('Condition System ready. Current condition:', this.currentCondition || 'not set');
    },

    /**
     * Set the condition for the current session/team
     * @param {string} condition - 'AR_ASYMMETRIC' or 'AR_SYMMETRIC'
     * @param {object} metadata - Additional metadata (teamId, setBy, etc.)
     */
    setCondition(condition, metadata = {}) {
        // PAPER_* is a real study arm but not an app experience: paper
        // classes work from the printed kits. Accepting the value here (a)
        // replaces any stale AR condition cached on the device when a class
        // is reassigned, (b) lets analytics record the truth, and (c) lets
        // the app show its paper-class notice instead of a silent hybrid of
        // asymmetric content with symmetric chrome (the old behaviour when
        // the value was rejected and currentCondition stayed null/stale).
        if (!this.isValidCondition(condition) && !this.isPaperCondition(condition)) {
            console.error('Invalid condition:', condition);
            return false;
        }

        this.currentCondition = condition;

        // Store locally
        const conditionData = {
            condition: condition,
            setAt: new Date().toISOString(),
            teamName: metadata.teamName || window.app?.teamName,
            setBy: metadata.setBy || 'teacher',
            sessionId: metadata.sessionId || window.LA?.sessionId,
            ...metadata
        };

        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(conditionData));

        // Log to analytics
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('condition_assigned', {
                condition: condition,
                teamName: conditionData.teamName,
                setBy: conditionData.setBy
            });
        }

        // Sync to Firebase if available
        if (window.FirebaseService && window.FirebaseService.isInitialized) {
            this.syncConditionToFirebase(conditionData);
        }

        console.log('Condition set:', condition);

        // Dispatch event for UI updates
        window.dispatchEvent(new CustomEvent('condition-changed', {
            detail: { condition, metadata: conditionData }
        }));

        return true;
    },

    /**
     * Get the current condition
     * @returns {string|null} 'AR_ASYMMETRIC', 'AR_SYMMETRIC', or null if not set
     */
    getCondition() {
        return this.currentCondition;
    },

    /**
     * Check if current condition is AR_ASYMMETRIC (role-differentiated)
     */
    isAsymmetric() {
        return this.currentCondition === this.CONDITIONS.AR_ASYMMETRIC;
    },

    /**
     * Check if current condition is AR_SYMMETRIC (identical content)
     */
    isSymmetric() {
        return this.currentCondition === this.CONDITIONS.AR_SYMMETRIC;
    },

    // Legacy aliases for backwards compatibility
    isTreatment() {
        return this.isAsymmetric();
    },
    isControl() {
        return this.isSymmetric();
    },

    /**
     * Check if a condition is valid
     */
    isValidCondition(condition) {
        return Object.values(this.CONDITIONS).includes(condition);
    },

    /**
     * Paper study arms — assignable by the teacher, but the app is
     * print-only for them (students follow the printed station kits).
     */
    isPaperCondition(condition) {
        return condition === 'PAPER_ASYMMETRIC' || condition === 'PAPER_SYMMETRIC';
    },

    /**
     * True when the LOCAL device's team is in a paper arm — the student app
     * shows the paper-class notice and no scenario content.
     */
    isPaper() {
        return this.isPaperCondition(this.currentCondition);
    },

    /**
     * Authoritative paper check that does NOT depend on init() having already
     * hydrated currentCondition — it also consults the persisted blob. The
     * app's hard gate uses the check so a paper student is caught even if the
     * in-memory value is momentarily unset (fresh boot / script-order edge).
     */
    isPaperAuthoritative() {
        if (this.isPaper()) return true;
        const s = this.getStoredCondition();
        return this.isPaperCondition(s && s.condition);
    },

    /**
     * Get stored condition data
     */
    getStoredCondition() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            return stored ? JSON.parse(stored) : null;
        } catch (e) {
            console.error('Error reading stored condition:', e);
            return null;
        }
    },

    /**
     * Clear condition (for new session/team)
     */
    clearCondition() {
        this.currentCondition = null;
        localStorage.removeItem(this.STORAGE_KEY);
        console.log('Condition cleared');
    },

    // ==========================================
    // CONTENT DELIVERY LOGIC
    // ==========================================

    /**
     * Get station content based on condition and role
     * THE CORE RESEARCH MECHANISM
     *
     * @param {object} location - The location/station data from scenario
     * @param {string} userRole - Current user's role
     * @returns {object} Content appropriate for condition
     */
    getStationContent(location, userRole) {
        const condition = this.getCondition();

        // Default to AR_ASYMMETRIC if condition not set (preserve current behavior)
        if (!condition) {
            console.warn('Condition not set - defaulting to AR_ASYMMETRIC behavior');
            return this.getAsymmetricContent(location, userRole);
        }

        if (condition === this.CONDITIONS.AR_ASYMMETRIC) {
            return this.getAsymmetricContent(location, userRole);
        }

        if (condition === this.CONDITIONS.AR_SYMMETRIC) {
            return this.getSymmetricContent(location, userRole);
        }

        // Fallback
        return this.getAsymmetricContent(location, userRole);
    },

    /**
     * AR_ASYMMETRIC CONDITION: Role-differentiated content (information asymmetry)
     * Each role sees DIFFERENT content at the same station.
     * Supports combined roles for smaller teams (e.g. recorder+critic in 3-person team).
     */
    getAsymmetricContent(location, userRole) {
        const content = location.content || {};

        // Get all roles the student holds (supports combined roles for smaller teams)
        const effectiveRoles = (window.TeamComposition && userRole)
            ? window.TeamComposition.getCombinedRoles(userRole)
            : [userRole];

        // Check both content-level and location-level (Templates 5-6 use location-level)
        const exclusiveInfoSource = content.roleExclusiveInfo || location.roleExclusiveInfo || {};
        const instructionsSource = content.roleInstructions || location.roleSpecificInstructions || {};

        // Get role-exclusive information for ALL held roles
        const roleExclusiveInfoMap = {};
        effectiveRoles.forEach(role => {
            if (exclusiveInfoSource[role]) {
                roleExclusiveInfoMap[role] = exclusiveInfoSource[role];
            }
        });

        // Get role-specific instructions for ALL held roles
        const roleInstructionsMap = {};
        effectiveRoles.forEach(role => {
            if (instructionsSource[role]) {
                roleInstructionsMap[role] = instructionsSource[role];
            }
        });

        // Shared content (everyone sees)
        const sharedContent = {
            introduction: content.introduction,
            scenario: content.scenario,
            vocabulary: content.vocabulary,
            arObjects: content.arObjects
        };

        return {
            contentType: 'role-specific',
            condition: 'AR_ASYMMETRIC',
            role: userRole,
            effectiveRoles: effectiveRoles,
            shared: sharedContent,
            exclusive: {
                info: Object.keys(roleExclusiveInfoMap).length > 0 ? roleExclusiveInfoMap : null,
                instructions: Object.keys(roleInstructionsMap).length > 0 ? roleInstructionsMap : null
            },
            requiresSharing: true,
            sharingPrompt: 'Share the information with your team!'
        };
    },

    // Legacy alias
    getTreatmentContent(location, userRole) {
        return this.getAsymmetricContent(location, userRole);
    },

    /**
     * AR_SYMMETRIC CONDITION: Identical content (no asymmetry)
     * ALL roles see THE SAME content at the same station
     */
    getSymmetricContent(location, userRole) {
        const content = location.content || {};

        // Combine ALL role-exclusive information into shared content
        // Check both content-level and location-level (Templates 5-6 use location-level)
        const allRoleInfo = content.roleExclusiveInfo || location.roleExclusiveInfo || {};
        const combinedInfo = this.combineRoleInfo(allRoleInfo);

        // Combine all role instructions
        const allInstructions = content.roleInstructions || location.roleSpecificInstructions || {};
        const combinedInstructions = this.combineRoleInstructions(allInstructions);

        // Full content (everyone sees everything)
        const fullContent = {
            introduction: content.introduction,
            scenario: content.scenario,
            vocabulary: content.vocabulary,
            arObjects: content.arObjects,
            // In AR_SYMMETRIC condition, all information is shared
            allInformation: combinedInfo,
            allInstructions: combinedInstructions
        };

        return {
            contentType: 'shared',
            condition: 'AR_SYMMETRIC',
            role: userRole, // Still track role for research
            shared: fullContent,
            exclusive: null, // No exclusive content in AR_SYMMETRIC condition
            requiresSharing: false,
            sharingPrompt: null
        };
    },

    // Legacy alias
    getControlContent(location, userRole) {
        return this.getSymmetricContent(location, userRole);
    },

    /**
     * Combine role-specific information for AR_SYMMETRIC condition
     * Creates a single view with all information visible
     */
    combineRoleInfo(roleInfo) {
        if (!roleInfo || Object.keys(roleInfo).length === 0) {
            return null;
        }

        const combined = [];
        const roleLabels = {
            navigator: 'Navigation Info',
            narrator: 'Context Info',
            recorder: 'Documentation Info',
            critic: 'Quality Info'
        };

        Object.entries(roleInfo).forEach(([role, info]) => {
            if (info) {
                // Clean up the info text (remove role-specific prefixes).
                // Symmetric, so every heading goes — see js/role-marker.js.
                let cleanInfo = typeof info === 'string' ? info : (info.en || info);
                cleanInfo = (typeof MARSVET_RoleMarker !== 'undefined')
                    ? MARSVET_RoleMarker.stripAll(cleanInfo)
                    : cleanInfo;

                combined.push({
                    label: roleLabels[role] || role,
                    content: cleanInfo
                });
            }
        });

        return combined;
    },

    /**
     * Combine role instructions for AR_SYMMETRIC condition
     */
    combineRoleInstructions(roleInstructions) {
        if (!roleInstructions || Object.keys(roleInstructions).length === 0) {
            return null;
        }

        const combined = [];
        Object.entries(roleInstructions).forEach(([role, instruction]) => {
            if (instruction) {
                combined.push({
                    role: role,
                    instruction: typeof instruction === 'string' ? instruction : (instruction.en || instruction)
                });
            }
        });

        return combined;
    },

    /**
     * Check if role-exclusive content should be shown
     * In AR_ASYMMETRIC: only own role's exclusive content
     * In AR_SYMMETRIC: all content combined (no exclusive sections)
     */
    shouldShowExclusiveContent(role) {
        // In AR_SYMMETRIC condition, there is no exclusive content
        if (this.isSymmetric()) {
            return false;
        }

        // In AR_ASYMMETRIC condition, show exclusive content for current role
        return this.isAsymmetric();
    },

    /**
     * Check if timeline assembly panel should be shown.
     * Only shown in AR_ASYMMETRIC condition where sharing is required.
     */
    shouldShowTimelineAssembly() {
        return this.isAsymmetric();
    },

    /**
     * Check if ghost layers (shared perspective overlays) should be shown.
     * Only shown in AR_ASYMMETRIC condition where perspectives are shared.
     */
    shouldShowGhostLayers() {
        return this.isAsymmetric();
    },

    /**
     * Get the "Share with team" button visibility
     * Only shown in AR_ASYMMETRIC condition
     */
    shouldShowSharingButton() {
        return this.isAsymmetric();
    },

    // ==========================================
    // FIREBASE INTEGRATION
    // ==========================================

    // getConditionFromFirebase() was removed: it read the team's latest
    // /sessions doc, which firestore.rules now scopes to the owning teacher
    // — a student client would always be denied. See init() above for where
    // conditions actually come from.

    /**
     * Sync condition to Firebase
     */
    async syncConditionToFirebase(conditionData) {
        if (!window.firebase || !window.firebase.firestore) {
            return;
        }

        try {
            // Both writes below need a signed-in caller (firestore.rules:
            // sessions and conditions). The app signs in behind its gate;
            // this covers a call that lands before the session is restored.
            // In guest mode ensureAuth returns null and nothing is recorded,
            // which is right: a guest did not consent to data collection.
            let user = null;
            if (window.FirebaseService && typeof window.FirebaseService.ensureAuth === 'function') {
                user = await window.FirebaseService.ensureAuth();
                if (!user) return;
            }
            const db = window.firebase.firestore();

            // Update the session document if it exists
            if (conditionData.sessionId) {
                await db.collection('sessions').doc(conditionData.sessionId).set({
                    condition: conditionData.condition,
                    conditionSetAt: conditionData.setAt,
                    conditionSetBy: conditionData.setBy,
                    // The writer: the rules take a new session only from the
                    // account it names (this write can land before
                    // la-module's first save).
                    ...(user && user.uid ? { userId: user.uid } : {})
                }, { merge: true });
            }

            // Also store in conditions collection for easy querying
            await db.collection('conditions').add({
                ...conditionData,
                timestamp: window.firebase.firestore.FieldValue.serverTimestamp()
            });

            console.log('Condition synced to Firebase');
        } catch (error) {
            console.error('Error syncing condition to Firebase:', error);
        }
    },

    // ==========================================
    // RESEARCH DATA EXPORT
    // ==========================================

    /**
     * Is the scenario the Week-0 training scenario?
     *
     * The training scenario is identical across conditions and excluded from
     * all scoring, so every surface that applies the arm asks the question first:
     * on a practice scenario every role sees the full information in every
     * arm (app.js _sharedInformation, scene-viewer.html visibilityCondition)
     * and the collaboration-reactive engine stays off (LivingStory). The arm
     * itself is untouched — it still tags the telemetry.
     *
     * Same rule as js/leaderboard-system.js isPracticeScenario (which the
     * hub and the LA dashboard use, neither of which loads the module): a
     * scenario carrying practice === true or week 0, or an id starting
     * 'week0-', looked up in SCENARIOS_DATA when only the id is given.
     *
     * @param {Object|string} scenarioOrId - a scenario object or its id
     * @returns {boolean}
     */
    isPracticeScenario(scenarioOrId) {
        if (!scenarioOrId) return false;
        if (typeof scenarioOrId === 'object') {
            if (scenarioOrId.practice === true || scenarioOrId.week === 0) return true;
            return !!scenarioOrId.id && String(scenarioOrId.id).indexOf('week0-') === 0;
        }
        const id = String(scenarioOrId);
        if (id.indexOf('week0-') === 0) return true;
        try {
            const data = (typeof window !== 'undefined' && window.SCENARIOS_DATA) || null;
            if (!data) return false;
            for (const key of Object.keys(data)) {
                const hit = ((data[key] && data[key].scenarios) || []).find(s => s && s.id === id);
                if (hit) return hit.practice === true || hit.week === 0;
            }
        } catch (e) { /* unreadable catalogue — not practice */ }
        return false;
    },

    /**
     * Get condition data for research export
     */
    getResearchData() {
        const stored = this.getStoredCondition();

        return {
            condition: this.currentCondition,
            conditionData: stored,
            isAsymmetric: this.isAsymmetric(),
            isSymmetric: this.isSymmetric(),
            // Legacy aliases
            isTreatment: this.isAsymmetric(),
            isControl: this.isSymmetric(),
            isSet: this.currentCondition !== null
        };
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    ConditionSystem.init();
});

// Make available globally
window.ConditionSystem = ConditionSystem;

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ConditionSystem;
}
