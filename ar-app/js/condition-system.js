/**
 * MARS-VET Condition System
 *
 * Implements the research condition logic for the app's two study types.
 *
 * RESEARCH DESIGN, "AR vs paper" (2×2 factorial design):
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
 *
 * RESEARCH DESIGN, "Same tool":
 * - AR_ASYMMETRIC_SCAFFOLDED and AR_ASYMMETRIC_UNSCAFFOLDED. Both get the
 *   AR_ASYMMETRIC lesson as it is, role by role. The ONLY difference is the
 *   writing help: all of it or none of it, in every week
 *   (ResearchConfig.getScaffoldingLevel).
 */

const ConditionSystem = {
    // Storage key for condition data
    STORAGE_KEY: 'marsvet-condition',

    // Valid conditions
    CONDITIONS: {
        AR_ASYMMETRIC: 'AR_ASYMMETRIC',
        AR_SYMMETRIC: 'AR_SYMMETRIC',
        AR_ASYMMETRIC_SCAFFOLDED: 'AR_ASYMMETRIC_SCAFFOLDED',
        AR_ASYMMETRIC_UNSCAFFOLDED: 'AR_ASYMMETRIC_UNSCAFFOLDED'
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
            return;
        }

        // NOTE: init() does not read the team's latest /sessions doc from
        // Firestore. Server-side per-teacher isolation denies that read to
        // students (sessions are teacher-scoped), so it could never succeed.
        // Conditions reach the student through the team doc: the hub stamps
        // team.condition on every /teams doc (TeamManager.setClassCondition)
        // and app.js reads it on join, then caches it in localStorage. The
        // settings/conditionAssignments doc is hub-side bookkeeping only —
        // no student code reads it.

        this.isInitialized = true;
    },

    /**
     * Set the condition for the current session/team
     * @param {string} condition - one of CONDITIONS, or a paper arm
     * @param {object} metadata - Additional metadata (teamId, setBy, etc.)
     */
    setCondition(condition, metadata = {}) {
        // PAPER_* is a real study arm but not an app experience: paper
        // classes work from the printed kits. Accepting the value here (a)
        // replaces any stale AR condition cached on the device when a class
        // is reassigned, (b) lets analytics record the truth, and (c) lets
        // the app show its paper-class notice instead of a silent hybrid of
        // asymmetric content with symmetric chrome (what would happen if
        // the value were rejected and currentCondition stayed null/stale).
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
            // Only a running lesson takes the new arm. LA keeps the id of the
            // last one, and a class changed between two lessons put its new
            // arm on the finished lesson of every phone still open.
            sessionId: metadata.sessionId || (window.LA?.isActive && window.LA.sessionId) || null,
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


        // Dispatch event for UI updates
        window.dispatchEvent(new CustomEvent('condition-changed', {
            detail: { condition, metadata: conditionData }
        }));

        return true;
    },

    /**
     * An arm belongs to the team it was set for. On a phone whose student is
     * in another team now, or in none (no `teamId`), it goes: the next team's
     * record brings its own, and a class without one is an ordinary class.
     */
    forgetOtherTeam(teamId) {
        const stored = this.getStoredCondition();
        if (teamId && (!stored || !stored.teamId || stored.teamId === teamId)) return;
        this.currentCondition = null;
        try { localStorage.removeItem(this.STORAGE_KEY); } catch (e) { /* nothing was kept */ }
    },

    /**
     * Get the current condition
     * @returns {string|null} one of CONDITIONS, a paper arm, or null if not set
     */
    getCondition() {
        return this.currentCondition;
    },

    /**
     * Check if the current condition is role-differentiated: AR_ASYMMETRIC,
     * or either arm of the "Same tool" study, which get the same lesson.
     */
    isAsymmetric() {
        return this.currentCondition === this.CONDITIONS.AR_ASYMMETRIC || this.isSameTool();
    },

    /**
     * Is the class in the "Same tool" study, where the arm decides the
     * writing help and neither the week nor the teacher changes it?
     */
    isSameTool() {
        return this.currentCondition === this.CONDITIONS.AR_ASYMMETRIC_SCAFFOLDED
            || this.currentCondition === this.CONDITIONS.AR_ASYMMETRIC_UNSCAFFOLDED;
    },

    /**
     * Check if current condition is AR_SYMMETRIC (identical content)
     */
    isSymmetric() {
        return this.currentCondition === this.CONDITIONS.AR_SYMMETRIC;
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

    // ==========================================
    // CONTENT DELIVERY LOGIC
    // ==========================================

    /**
     * Check if timeline assembly panel should be shown.
     * Only shown where roles get different information and sharing is required.
     */
    shouldShowTimelineAssembly() {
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
