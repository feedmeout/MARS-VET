/**
 * Narrative Branching System
 *
 * Creates interactive storytelling where team decisions AFFECT the narrative.
 * Branching makes the storytelling element genuinely interactive rather than linear.
 *
 * Key Features:
 * 1. Decision consequences affect subsequent content
 * 2. Team voting with discussion requirement
 * 3. Adaptive difficulty based on previous choices
 * 4. Visible impact on scenario outcomes
 */

// Where a device keeps the lesson's decision record, so the AR page
// (where decisions actually happen) and the student shell (where the
// completion screen reads the summary) stop being separate memories. Same
// lifetime rule as LA_SESSION_RESUME_MAX_AGE_MS: longer than any lesson,
// shorter than the gap to the next one.
const NB_PERSIST_KEY = 'marsvet-narrative-branching';
const NB_PERSIST_MAX_AGE_MS = 2 * 60 * 60 * 1000;

class NarrativeBranchingSystem {
    constructor() {
        this.currentPath = 'main';
        this.decisionConsequences = [];
        this.narrativeState = {
            reputation: 50,      // Professional reputation (0-100)
            customerTrust: 50,   // Customer satisfaction (0-100)
            technicalScore: 0,   // Technical competence demonstrated
            communicationScore: 0 // Communication skills demonstrated
        };

        // Narrative modifications based on decisions
        this.branchModifications = {};

        // Voting system state
        this.currentVoting = null;
        this.voteTimeout = null;
    }

    /**
     * Initialize for a scenario
     */
    initialize(scenarioId) {
        this.scenarioId = scenarioId;
        this.currentPath = 'main';
        this.decisionConsequences = [];
        this.narrativeState = {
            reputation: 50,
            customerTrust: 50,
            technicalScore: 0,
            communicationScore: 0
        };

        // Rehydrate the SAME lesson's record. Decisions are made on
        // scene-viewer.html and the summary is read on index.html — two page
        // loads, so in-memory state alone meant recordDecision's work was
        // gone before anything read it. A different scenario (or a stale
        // record) keeps the reset above, so replays start clean.
        const saved = this.loadState(scenarioId);
        if (saved) {
            this.currentPath = saved.currentPath || 'main';
            this.decisionConsequences = saved.decisionConsequences;
            if (saved.narrativeState && typeof saved.narrativeState === 'object') {
                this.narrativeState = Object.assign(this.narrativeState, saved.narrativeState);
            }
        }

        console.log('Narrative Branching initialized for:', scenarioId);
    }

    /**
     * Same consent answer la-module resolves: ConsentManager where app.js is
     * loaded, guest-mode.js's global everywhere else — scene-viewer.html does
     * not load app.js, and asking only ConsentManager there would persist a
     * declined student's decisions.
     */
    _isGuest() {
        try {
            return window.ConsentManager
                ? window.ConsentManager.isGuestMode()
                : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode());
        } catch (e) {
            return false;
        }
    }

    /**
     * Persist the record so it survives the page navigation between
     * deciding (scene-viewer) and reading the summary (index.html). Guarded
     * like role-compliance's saveState: after a consent withdrawal the
     * `^marsvet` sweep must not see NB_PERSIST_KEY rewritten.
     */
    saveState() {
        if (this._isGuest()) return;
        try {
            localStorage.setItem(NB_PERSIST_KEY, JSON.stringify({
                scenarioId: this.scenarioId || null,
                currentPath: this.currentPath,
                decisionConsequences: this.decisionConsequences,
                narrativeState: this.narrativeState,
                savedAt: Date.now()
            }));
        } catch (e) { /* storage blocked/full — the page's own reads still work */ }
    }

    /**
     * The persisted record for the current scenario, or null when there is none,
     * it belongs to a different lesson, or it is old enough to be a previous
     * day's (see NB_PERSIST_MAX_AGE_MS).
     */
    loadState(scenarioId) {
        try {
            const raw = localStorage.getItem(NB_PERSIST_KEY);
            if (!raw) return null;
            const rec = JSON.parse(raw);
            if (!rec || String(rec.scenarioId || '') !== String(scenarioId || '')) return null;
            if (!Array.isArray(rec.decisionConsequences)) return null;
            const age = Date.now() - Number(rec.savedAt || 0);
            if (!(age >= 0 && age < NB_PERSIST_MAX_AGE_MS)) return null;
            return rec;
        } catch (e) {
            return null;
        }
    }

    /**
     * Record a decision the team has made.
     *
     * The class exposed NO state-update method at all. decisionConsequences
     * was set to [] in the constructor and in initialize(), and nothing
     * anywhere pushed to it; narrativeState's reputation and customerTrust
     * were only ever reset to 50 and never moved.
     *
     * So getNarrativeSummary() returned the same object for every
     * participant, forever: totalDecisions 0, optimalDecisions 0,
     * optimalPercentage 0, reputation 50, customerTrust 50,
     * narrativeOutcome 'satisfactory', consequenceHistory []. The completion
     * screen's "Decisions: 0/0 optimal" for any student whose device could
     * not read the team's Firestore truth — solo, guest, or simply offline —
     * and, in every exported session, a field that is CONSTANT across the
     * whole study. That is worse than an absent field, because it looks like
     * data.
     *
     * decision-system already dispatches everything needed on 'decision-made'.
     * Recording it here is the missing half.
     */
    recordDecision(detail) {
        if (!detail || !detail.option) return;
        // Mirrored copies on teammates' devices carry remote:true. Counting
        // them would multiply a team's decision count by its size — the same
        // de-duplication the telemetry bridge relies on.
        if (detail.remote) return;

        const decisionId = (detail.decision && detail.decision.id) || null;
        // Idempotent per decision: a re-render or a replayed event must not
        // count one choice twice.
        if (decisionId && this.decisionConsequences.some(c => c.decisionId === decisionId)) {
            return;
        }

        const isOptimal = !!detail.isOptimal;
        // An open-ended deliberation has no best answer, so isOptimal is false
        // on every option. Recorded, but never scored: without the check the
        // reputation slid -10 per prompt and a reflection-only scenario always
        // closed on the worst narrative tier.
        const reflection = !!(detail.reflection
            || (detail.decision && detail.decision.reflection)
            || detail.points === null);
        this.decisionConsequences.push({
            decisionId,
            optionId: detail.option.id || null,
            points: Number(detail.points) || 0,
            isOptimal,
            reflection,
            at: Date.now()
        });
        this.saveState();
        if (reflection) return;

        // NARRATIVE score, not a research measure — stated plainly because
        // the row being fixed is about a field that looked like data and was
        // not. reputation and customerTrust feed only the narrativeOutcome
        // tier getNarrativeSummary() computes; the completion card derives
        // its Story Outcome tier from the team's integration score instead
        // (app.js _renderCompletionSummary) and reads only the decision
        // counts from here, so nothing on screen shows them. There is no
        // spec calibrating them, so the rule is deliberately trivial and
        // documented rather than tuned to look sophisticated. What matters
        // for the study is unchanged: the research-grade fields are the
        // decision counts above, which are simply what happened.
        const delta = isOptimal ? 10 : -10;
        const clamp = (n) => Math.max(0, Math.min(100, n));
        this.narrativeState.reputation = clamp(this.narrativeState.reputation + delta);
        this.narrativeState.customerTrust = clamp(this.narrativeState.customerTrust + delta);
        this.saveState();
    }

    /**
     * Get narrative summary for the completion screen.
     *
     * app.js reads only totalDecisions / scoredDecisions / optimalDecisions
     * (and only when the team's Firestore truth is unavailable). The
     * narrativeOutcome tier and its English outcomeDescription are computed
     * from the narrative reputation but not displayed anywhere: the card's
     * Story Outcome comes from the integration score, translated there.
     */
    getNarrativeSummary() {
        const totalDecisions = this.decisionConsequences.length;
        // Unscored deliberations are answered decisions but not scorable ones,
        // so they count in totalDecisions and not in the optimal ratio.
        const scored = this.decisionConsequences.filter(c => !c.reflection);
        const optimalDecisions = scored.filter(c => c.isOptimal).length;

        // Determine overall narrative outcome
        let narrativeOutcome;
        let outcomeDescription;

        if (this.narrativeState.reputation >= 70 && this.narrativeState.customerTrust >= 70) {
            narrativeOutcome = 'exceptional';
            outcomeDescription = 'Outstanding work! Your technical expertise and professional communication have established you as a trusted service provider. The customer has recommended your services to other businesses.';
        } else if (this.narrativeState.reputation >= 50 && this.narrativeState.customerTrust >= 50) {
            narrativeOutcome = 'satisfactory';
            outcomeDescription = 'Good job! You completed the service call successfully. The customer is satisfied with your work and will call you for future maintenance.';
        } else if (this.narrativeState.reputation >= 30) {
            narrativeOutcome = 'needs_improvement';
            outcomeDescription = 'The job was completed, but there were some areas for improvement. Continue practicing your diagnostic and communication skills.';
        } else {
            narrativeOutcome = 'challenging';
            outcomeDescription = 'The service call was a learning experience. Review the feedback from your mentor Maria to improve your approach for next time.';
        }

        return {
            totalDecisions,
            scoredDecisions: scored.length,
            optimalDecisions,
            optimalPercentage: scored.length > 0 ? Math.round((optimalDecisions / scored.length) * 100) : 0,
            narrativeState: this.narrativeState,
            currentPath: this.currentPath,
            narrativeOutcome,
            outcomeDescription,
            consequenceHistory: this.decisionConsequences
        };
    }

}

// Create global instance
window.NarrativeBranch = new NarrativeBranchingSystem();

// The wiring that was missing. decision-system dispatches 'decision-made' with the
// full payload and dialogue-system.js already listens for it, so the signal
// was there and the class simply never subscribed to it. (story-flow.js was
// a third listener, keeping its own in-memory log, until it was deleted as
// unreachable.)
if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('decision-made', (e) => {
        try {
            window.NarrativeBranch.recordDecision(e && e.detail);
        } catch (err) {
            // Never let bookkeeping break the decision flow the student is in.
            console.warn('[NarrativeBranch] Could not record decision:', err);
        }
    });
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = NarrativeBranchingSystem;
}
