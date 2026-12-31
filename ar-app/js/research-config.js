/**
 * MARS-VET Research Configuration
 *
 * Study Structure:
 * - Weeks 1-3: HIGH scaffolding sessions
 * - Weeks 4-6: LOW scaffolding sessions
 *
 * Sessions: 6 intervention sessions (Weeks 1-6) x 2 stations each = 12 stations per student
 * Pre-test and post-test surveys are delivered out-of-band (not tied to an intervention week).
 */

const ResearchConfig = {
    // ==========================================
    // SESSION STRUCTURE
    // ==========================================

    /**
     * Intervention weeks (app sessions occur during the listed weeks).
     * Matches the 6-scenario reality shipped in scenarios-data.js for both
     * HVAC & Refrigeration and Tourism & Hospitality specializations.
     */
    INTERVENTION_WEEKS: [1, 2, 3, 4, 5, 6],

    /**
     * Number of stations per session
     */
    STATIONS_PER_SESSION: 2,

    /**
     * Total stations across all intervention weeks
     * 6 weeks x 2 stations = 12 total
     */
    TOTAL_STATIONS: 12,

    /**
     * Station duration in seconds (20 minutes)
     */
    STATION_DURATION_SECONDS: 1200,

    /**
     * Session duration in seconds (45 minutes — matches the session-timer
     * default in js/session-timer.js)
     */
    SESSION_DURATION_SECONDS: 2700,

    // ==========================================
    // SCAFFOLDING CONFIGURATION
    // ==========================================

    /**
     * Scaffolding levels available in the study
     * NOTE: Only HIGH and LOW are used. MEDIUM does not exist.
     */
    SCAFFOLDING_LEVELS: ['HIGH', 'LOW'],

    /**
     * Week ranges for scaffolding levels.
     * Matches the canonical story-template progression:
     *   Week 1 "Routine Check"          HIGH — basic diagnostic workflow
     *   Week 2 "Frozen Evidence"        HIGH — investigation/mystery
     *   Week 3 "Three Sides"            HIGH — multiple perspectives
     *   Week 4 "The Handover"           LOW  — documentation/continuity
     *   Week 5 "The Ripple"             LOW  — emergency decisions
     *   Week 6 "The Confluence"         LOW  — complex coordination
     */
    HIGH_SCAFFOLDING_WEEKS: [1, 2, 3],
    LOW_SCAFFOLDING_WEEKS: [4, 5, 6],

    /**
     * Get scaffolding level based on week number
     * @param {number} weekNumber - The week number (1-6)
     * @returns {string} 'HIGH' or 'LOW'
     */
    getScaffoldingLevel(weekNumber) {
        // Week 0 is the training scenario (Ministry of Augmentation) — it
        // deliberately runs with full support so students meet the HIGH
        // writing UI they will see in weeks 1-3.
        if (weekNumber === 0) return 'HIGH';
        if (!weekNumber || weekNumber < 1 || weekNumber > 6) {
            console.warn(`Invalid week number: ${weekNumber}. Defaulting to HIGH.`);
            return 'HIGH';
        }
        return weekNumber <= 3 ? 'HIGH' : 'LOW';
    },

    /**
     * Check if a week is an intervention week
     * @param {number} weekNumber - The week number
     * @returns {boolean}
     */
    isInterventionWeek(weekNumber) {
        return this.INTERVENTION_WEEKS.includes(weekNumber);
    },

    // ==========================================
    // CONDITION CONFIGURATION
    // ==========================================

    /**
     * Study conditions (2x2 factorial design)
     */
    CONDITIONS: ['AR_ASYM', 'PAPER_ASYM', 'AR_SYM', 'PAPER_SYM'],

    /**
     * Check if condition is AR-based
     * @param {string} condition - The condition string
     * @returns {boolean}
     */
    isARCondition(condition) {
        return condition && (condition.startsWith('AR_') || condition === 'AR_ASYMMETRIC' || condition === 'AR_SYMMETRIC');
    },

    /**
     * Check if condition is Paper-based
     * @param {string} condition - The condition string
     * @returns {boolean}
     */
    isPaperCondition(condition) {
        return condition && (condition.startsWith('PAPER_') || condition === 'PAPER_ASYMMETRIC' || condition === 'PAPER_SYMMETRIC');
    },

    /**
     * Normalize condition string to standard format
     * @param {string} condition - The condition string
     * @returns {string}
     */
    normalizeCondition(condition) {
        if (!condition) return 'UNKNOWN';
        const mapping = {
            'AR_ASYMMETRIC': 'AR_ASYM',
            'AR_SYMMETRIC': 'AR_SYM',
            'PAPER_ASYMMETRIC': 'PAPER_ASYM',
            'PAPER_SYMMETRIC': 'PAPER_SYM'
        };
        return mapping[condition] || condition;
    },

    // ==========================================
    // LA METRICS CONFIGURATION
    // ==========================================

    /**
     * Core LA metrics tracked for research (6 metrics)
     * The metrics are collected automatically in AR conditions
     */
    CORE_LA_METRICS: [
        'word_count',
        'time_to_first_input_sec',
        'turn_balance',
        'info_sharing_events',
        'consensus_reached',
        'hints_used'
    ],

    /**
     * Written output metrics (ALL conditions)
     */
    WRITTEN_OUTPUT_METRICS: [
        'professional_vocab_ratio',
        'written_output_text'
    ],

    /**
     * Paper micro-survey items (3 items only; PAPER_SYMMETRIC is not asked the first)
     */
    PAPER_MICRO_SURVEY_ITEMS: [
        'self_shared_info',      // Checkbox - manipulation check
        'speaking_amount',       // 1-5 scale - turn balance proxy
        'team_discussed'         // Checkbox - collaboration proxy
    ],

    // ==========================================
    // HIGH SCAFFOLDING FEATURES (Weeks 1-3)
    // ==========================================
    // The two-level fade of the writing scaffolds, read by app.js
    // _resolveWritingSupports through getScaffoldingFeatures: the template
    // (fullSentenceTemplates), the word bank's starting state
    // (wordBankAlwaysVisible), the hints (hintsAvailable), the LOW checklist
    // (checklistEnabled) and the worked example (examplesShown). The class's
    // CEFR level then decides which allowed supports start shown.
    // guidedDecisionPoints has no reader.

    HIGH_SCAFFOLDING_FEATURES: {
        fullSentenceTemplates: true,
        wordBankAlwaysVisible: true,
        guidedDecisionPoints: 6,
        hintsAvailable: true,
        checklistEnabled: true,
        examplesShown: true
    },

    // ==========================================
    // LOW SCAFFOLDING FEATURES (Weeks 4-6)
    // ==========================================

    LOW_SCAFFOLDING_FEATURES: {
        fullSentenceTemplates: false,
        wordBankAlwaysVisible: false,  // Hidden by default
        guidedDecisionPoints: 2,       // Synthesis decision points only
        hintsAvailable: true,          // Still available for tracking
        checklistEnabled: true,        // Minimal checklist only
        examplesShown: false
    },

    /**
     * Get scaffolding features for a given level
     * @param {string} level - 'HIGH' or 'LOW'
     * @returns {Object}
     */
    getScaffoldingFeatures(level) {
        return level === 'HIGH'
            ? this.HIGH_SCAFFOLDING_FEATURES
            : this.LOW_SCAFFOLDING_FEATURES;
    },

    // ==========================================
    // ROLE ASSIGNMENT CONFIGURATION
    // ==========================================

    /**
     * Role assignment strategy for research.
     * 'rotation' = teams are fixed for the 6-week study but roles rotate:
     * students pick a role each week and must visit every role slot at least
     * once across the cycle before repeating one. The picker marks out roles
     * already played (see js/role-rotation.js) and roles a teammate already
     * holds in the current week.
     * Other options (not used in the study): 'fixed', 'strength', 'challenge'
     */
    ROLE_ASSIGNMENT_STRATEGY: 'rotation'
};

// Freeze to prevent accidental modification
Object.freeze(ResearchConfig);
Object.freeze(ResearchConfig.HIGH_SCAFFOLDING_FEATURES);
Object.freeze(ResearchConfig.LOW_SCAFFOLDING_FEATURES);

// Make available globally
window.ResearchConfig = ResearchConfig;

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ResearchConfig;
}
