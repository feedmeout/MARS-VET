/**
 * MARS-VET Role Compliance Tracking Module
 *
 * Logs the Recorder's writing-process actions for post-hoc analysis, not
 * real-time enforcement.
 *
 * The declared action set is exactly the measured set (decided 2026-08-23).
 * An earlier version declared twelve actions across four roles while the app
 * logged almost none of them, so the compliance score was a constant wearing
 * a measure's name. Instrumenting only the roles that happen to be easy to
 * log would bias a between-roles comparison, so the never-logged
 * declarations were dropped rather than wired: role-process compliance for
 * Navigator, Narrator and Critic is deliberately not measured in the study,
 * and their empty action lists below record that. What remains is precisely
 * what the app logs — the Recorder's `submit_writing` (on every accepted
 * writing submission) and `type_response` (once per writing session, on real
 * typing). Both logging paths count: direct logAction calls and the
 * logRecorderSubmission wrapper.
 *
 * A unit test pins declared == logged so neither a new silent declaration
 * nor a silently dropped log can slip back in without the pin failing.
 */

const RoleCompliance = {
    // Expected actions per role. Empty lists are a design decision, not an
    // omission: those roles' process compliance is not part of the study.
    EXPECTED_ACTIONS: {
        navigator: {
            name: 'Navigator',
            icon: '',
            actions: []
        },
        narrator: {
            name: 'Narrator',
            icon: '',
            actions: []
        },
        recorder: {
            name: 'Recorder',
            icon: '',
            actions: [
                { key: 'submit_writing', label: 'Submit Writing Task', weight: 3 },
                { key: 'type_response', label: 'Type Response', weight: 1 }
            ]
        },
        critic: {
            name: 'Critic',
            icon: '',
            actions: []
        }
    },

    // Tracked actions per session
    actionLog: [],

    // State
    currentRole: null,
    sessionId: null,
    isInitialized: false,

    /**
     * Initialize the role compliance module
     */
    init(role = null) {
        this.loadState();

        if (role) {
            this.currentRole = role;
        }

        this.sessionId = `compliance_${Date.now()}`;
        this.isInitialized = true;

    },

    /**
     * Set current role
     */
    setRole(role) {
        if (this.EXPECTED_ACTIONS[role]) {
            this.currentRole = role;
            this.saveState();
            return true;
        }
        return false;
    },

    /**
     * Log a role action.
     * GUEST MODE: No actions are logged for guest users (no data collection).
     */
    logAction(actionKey, metadata = {}) {
        // Guest mode: do not log any actions
        if (window.ConsentManager && window.ConsentManager.isGuestMode()) {
            return false;
        }

        if (!this.currentRole) {
            console.warn('RoleCompliance: No role set, action not logged');
            return false;
        }

        const roleActions = this.EXPECTED_ACTIONS[this.currentRole]?.actions;
        const actionDef = roleActions?.find(a => a.key === actionKey);

        const entry = {
            role: this.currentRole,
            action: actionKey,
            actionLabel: actionDef?.label || actionKey,
            weight: actionDef?.weight || 1,
            isExpectedForRole: !!actionDef,
            timestamp: new Date().toISOString(),
            sessionId: this.sessionId,
            ...metadata
        };

        this.actionLog.push(entry);
        this.saveState();

        // Also log to LearningAnalytics
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('role_action', entry);
        }

        return true;
    },

    // (the per-role wrapper methods for the dropped declarations went
    // with them: logNavigatorScan, logNavigatorNavigation,
    // logNarratorVocabulary, logNarratorAudio, logRecorderDraft,
    // logCriticFeedback and logCriticChecklist had no caller anywhere in the
    // tree. logRecorderSubmission stays — app.js calls it on every accepted
    // writing submission.)

    /**
     * Log Recorder action: Writing submission
     */
    logRecorderSubmission(locationIndex, wordCount) {
        return this.logAction('submit_writing', {
            locationIndex,
            wordCount
        });
    },

    /**
     * Calculate compliance score for current role
     */
    calculateComplianceScore() {
        if (!this.currentRole) return null;

        const roleActions = this.EXPECTED_ACTIONS[this.currentRole]?.actions || [];
        const myActions = this.actionLog.filter(a => a.role === this.currentRole && a.isExpectedForRole);

        // Calculate weighted score
        let maxScore = 0;
        let achievedScore = 0;

        roleActions.forEach(action => {
            maxScore += action.weight * 3; // Max 3 occurrences count

            const actionCount = myActions.filter(a => a.action === action.key).length;
            achievedScore += Math.min(actionCount, 3) * action.weight;
        });

        const score = maxScore > 0 ? Math.round((achievedScore / maxScore) * 100) : 0;

        return {
            role: this.currentRole,
            score: score,
            totalActions: myActions.length,
            breakdown: roleActions.map(action => ({
                action: action.key,
                label: action.label,
                count: myActions.filter(a => a.action === action.key).length,
                weight: action.weight
            }))
        };
    },

    /**
     * Get compliance summary for all roles
     */
    getComplianceSummary() {
        const summary = {};

        Object.keys(this.EXPECTED_ACTIONS).forEach(role => {
            const roleActions = this.EXPECTED_ACTIONS[role].actions;
            const roleLog = this.actionLog.filter(a => a.role === role);

            const actionCounts = {};
            roleActions.forEach(action => {
                actionCounts[action.key] = roleLog.filter(a => a.action === action.key).length;
            });

            const totalExpected = roleActions.length;
            const totalCompleted = Object.values(actionCounts).filter(c => c > 0).length;

            summary[role] = {
                name: this.EXPECTED_ACTIONS[role].name,
                icon: this.EXPECTED_ACTIONS[role].icon,
                totalActions: roleLog.length,
                expectedActionsCompleted: totalCompleted,
                expectedActionsTotal: totalExpected,
                // A role with no measured actions (by design) has
                // no rate, not a NaN: 0/0 must not round to a number.
                completionRate: totalExpected > 0
                    ? Math.round((totalCompleted / totalExpected) * 100) : null,
                actionCounts: actionCounts
            };
        });

        return summary;
    },

    /**
     * Check if role has performed expected action
     */
    hasPerformed(actionKey) {
        return this.actionLog.some(a =>
            a.role === this.currentRole && a.action === actionKey
        );
    },

    /**
     * Get all actions for export.
     * GUEST MODE: Returns minimal data — no research records.
     */
    exportData() {
        if (window.ConsentManager && window.ConsentManager.isGuestMode()) {
            return {
                guestMode: true,
                reason: 'Guest mode — no data collected',
                exportedAt: new Date().toISOString()
            };
        }

        return {
            sessionId: this.sessionId,
            currentRole: this.currentRole,
            actionLog: this.actionLog,
            summary: this.getComplianceSummary(),
            exportedAt: new Date().toISOString()
        };
    },

    /**
     * Save state to localStorage.
     *
     * GUARDED, and the guard belongs HERE rather than in the callers.
     *
     * `revokeConsent(true)` sweeps every ^marsvet key, which includes the
     * module's own, and then deliberately does NOT reload: the message it shows
     * promises the app keeps working. So the module stays live with
     * `actionLog` intact in memory, and the next `setRole()` — app.js calls it
     * every time the writing panel opens — wrote the whole pre-withdrawal log
     * straight back to the device, original timestamps and all. The student
     * was told their data was deleted and it reappeared seconds later.
     *
     * `logAction()` already refused in guest mode; `setRole()` did not. Putting
     * the check on the one function that touches storage closes the hole for
     * every caller, including ones not written yet.
     */
    saveState() {
        // Withdrawn or never-consented: nothing about the student is persisted.
        if (window.ConsentManager && window.ConsentManager.isGuestMode()) return;
        try {
            localStorage.setItem('marsvet-role-compliance', JSON.stringify({
                currentRole: this.currentRole,
                sessionId: this.sessionId,
                actionLog: this.actionLog
            }));
        } catch (e) { /* Keep the log in memory and let the writer save the draft. */ }
    },

    /**
     * Load state from localStorage
     */
    loadState() {
        const saved = localStorage.getItem('marsvet-role-compliance');
        if (saved) {
            try {
                const data = JSON.parse(saved);
                this.currentRole = data.currentRole;
                this.sessionId = data.sessionId;
                this.actionLog = data.actionLog || [];
            } catch (e) {
                console.warn('Error loading compliance state:', e);
            }
        }
    },

    /**
     * Clear state (for new session)
     */
    clearState() {
        this.actionLog = [];
        this.sessionId = `compliance_${Date.now()}`;
        localStorage.removeItem('marsvet-role-compliance');
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    RoleCompliance.init();
});

// Export for use
window.RoleCompliance = RoleCompliance;
