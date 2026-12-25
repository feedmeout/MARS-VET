/**
 * MARS-VET Framework: Mobile Augmented Reality Storytelling for Vocational Education and Training
 * (Also known as: CASES - Collaborative AR Storytelling for ESP)
 *
 * Theoretical Foundation:
 * The module implements the MARS-VET framework, demonstrating that AR's unique affordance
 * of spatially-differentiated information layers creates authentic information gaps that
 * drive collaborative meaning negotiation in ESP (English for Specific Purposes) contexts.
 *
 * Key Research Claims Supported:
 * 1. AR creates EMBODIED INFORMATION ASYMMETRY (visible, persistent, context-embedded)
 * 2. Role-based information distribution forces AUTHENTIC COLLABORATIVE DISCOURSE
 * 3. Spatial narrative progression creates SITUATED LEARNING engagement
 * 4. Information integration requirements ensure INTERDEPENDENT TASK COMPLETION
 *
 * Research Questions the Framework Addresses:
 * RQ1: How does AR-mediated information asymmetry affect collaborative discourse patterns?
 * RQ2: What is the relationship between role-based info sharing and integration quality?
 * RQ3: How does spatial narrative progression affect learner engagement?
 */

class MARSVETFramework {
    constructor() {
        // Information asymmetry tracking
        this.infoSharing = {
            roleExclusiveInfoViewed: {},    // Which roles viewed their exclusive info
            infoSharingEvents: [],           // When/how info was shared with team
            infoIntegrationScore: 0          // How well role info was integrated in output
        };

        // Collaborative discourse tracking
        this.collaborationMetrics = {
            turnTaking: [],                  // Who contributed when
            negotiationEvents: [],           // Disagreements, clarifications, confirmations
            roleContributions: {},           // Each role's contribution to final output
            interdependenceScore: 0          // Measure of actual collaboration
        };

        // Spatial narrative engagement
        this.spatialEngagement = {
            physicalMovementPattern: [],     // Location visit sequence
            arMarkerInteractions: [],        // Physical marker scans
            locationDwellTimes: {},          // Time spent at each location
            narrativeProgressionType: null   // 'linear', 'exploratory', 'strategic'
        };

        // Role-specific AR content definitions
        this.roleDifferentiatedContent = {
            navigator: {
                perspective: 'procedural',
                infoType: 'sequence_timing',
                icon: '',
                arLayerPriority: ['process_flow', 'timing_indicators', 'transition_cues']
            },
            narrator: {
                perspective: 'contextual',
                infoType: 'customer_dialogue',
                icon: '',
                arLayerPriority: ['customer_quotes', 'scenario_context', 'vocabulary_highlights']
            },
            recorder: {
                perspective: 'documentary',
                infoType: 'form_requirements',
                icon: '',
                arLayerPriority: ['data_fields', 'measurement_points', 'documentation_cues']
            },
            critic: {
                perspective: 'evaluative',
                infoType: 'quality_checklist',
                icon: '',
                arLayerPriority: ['quality_indicators', 'common_errors', 'verification_points']
            }
        };

        // Required info elements for integration validation
        this.requiredInfoElements = {};

        // Decision point narrative branching
        this.narrativeBranching = {
            currentPath: 'main',
            decisionHistory: [],
            branchConsequences: []
        };

        this.initialized = false;
    }

    /**
     * Initialize CASES tracking for a scenario
     */
    initializeScenario(scenarioId, teamRoles) {
        this.scenarioId = scenarioId;
        this.teamRoles = teamRoles;
        this.sessionStartTime = Date.now();

        // Reset tracking
        this.infoSharing = {
            roleExclusiveInfoViewed: {},
            infoSharingEvents: [],
            infoIntegrationScore: 0
        };

        this.collaborationMetrics = {
            turnTaking: [],
            negotiationEvents: [],
            roleContributions: {},
            interdependenceScore: 0
        };

        // Per-scenario state that must not leak across scenarios in one
        // page session. A Week-B location with no role-exclusive info kept
        // Week A's stale requirements at that index, so the team's Week-B
        // report was keyword-matched against the PREVIOUS scenario's terms:
        // near-zero integration and "Missing <Role>'s key information"
        // feedback about content from a different scenario. Re-registration
        // for the new scenario happens right after in _initCasesForScenario.
        this.requiredInfoElements = {};
        this.narrativeBranching = {
            currentPath: 'main',
            decisionHistory: [],
            branchConsequences: []
        };
        this.spatialEngagement = {
            physicalMovementPattern: [],
            arMarkerInteractions: [],
            locationDwellTimes: {},
            narrativeProgressionType: null
        };

        // Initialize role contributions
        Object.keys(this.roleDifferentiatedContent).forEach(role => {
            this.collaborationMetrics.roleContributions[role] = {
                infoShared: false,
                contributionCount: 0,
                wordsContributed: 0,
                keyInfoIncluded: []
            };
        });

        this.initialized = true;

        this.logResearchEvent('cases_session_start', {
            scenarioId,
            teamRoles,
            // The turn-balance aggregator had no team size at its call site,
            // so it normalised a 3-person team against four role slots and
            // penalised it for the Critic it never had. Session docs do not
            // carry the size, so the event stream is the one channel that
            // already reaches it. Read from the same place the module's own
            // metric reads it, so the two cannot drift apart.
            // CAPACITY. The teamSize stamp labels the metrics above, and the
            // comment here already says to "read from the same place the
            // module's own metric reads it, so the two cannot drift apart".
            // Those metrics are scoring and stay on capacity, so the stamp does too.
            teamSize: (window.app && typeof window.app._getTeamSize === 'function')
                ? window.app._getTeamSize() : 4,
            timestamp: new Date().toISOString()
        });
    }

    // ==========================================
    // INFORMATION ASYMMETRY TRACKING
    // ==========================================

    /**
     * Track when a role views their exclusive information
     */
    trackExclusiveInfoViewed(role, locationIndex, infoId) {
        if (!this.initialized) return;

        const event = {
            role,
            locationIndex,
            infoId,
            timestamp: Date.now(),
            viewed: true
        };

        if (!this.infoSharing.roleExclusiveInfoViewed[locationIndex]) {
            this.infoSharing.roleExclusiveInfoViewed[locationIndex] = {};
        }
        this.infoSharing.roleExclusiveInfoViewed[locationIndex][role] = event;

        this.logResearchEvent('exclusive_info_viewed', event);
    }

    /**
     * Track when information is shared with the team
     * @param {string} role - Who shared
     * @param {string} method - 'described_it', 'showed_them', 'read_aloud'
     * @param {string} infoId - What was shared
     * @param {number} locationIndex - Where
     */
    trackInfoSharing(role, method, infoId, locationIndex) {
        if (!this.initialized) return;

        const event = {
            role,
            method,
            infoId,
            locationIndex,
            timestamp: Date.now()
        };

        // A role having contributed is a fact about the role, not a count, so
        // record it before the dedupe — it can never over-report.
        this.collaborationMetrics.roleContributions[role].infoShared = true;

        // ONE press of "Mark shared with my team" logged the share twice per
        // held role. app.js markInfoShared calls us directly with
        // infoId 'exclusive_<role>', and then — only when the condition is
        // AR_ASYMMETRIC and the narrative is active — calls
        // RashomonNarrative.markPerspectiveShared, which calls us AGAIN with
        // infoId 'narrative_perspective'.
        //
        // That made the two study arms count on DIFFERENT SCALES: the control
        // arm recorded 1x per click, AR_ASYMMETRIC 2x (2xN with combined
        // roles). Not a uniform doubling that could be divided out later.
        //
        // Deduping HERE rather than at either call site is deliberate: one
        // guard covers every caller present and future, and it matches what
        // the metric means — a role shared its information at a location, once.
        // Gating the first call on "will the Rashomon path log?" was the
        // alternative, but markPerspectiveShared has three early returns, so
        // that assumption would silently DROP events rather than double them.
        //
        // The key is (role, locationIndex) and NOT infoId: the two calls pass
        // different infoIds by design, so an infoId-keyed guard catches
        // nothing. Sharing at a DIFFERENT location still counts, as it should.
        const alreadyLogged = this.infoSharing.infoSharingEvents.some(
            (e) => e.role === role && e.locationIndex === locationIndex
        );
        if (alreadyLogged) return;

        this.infoSharing.infoSharingEvents.push(event);

        this.logResearchEvent('info_sharing', event);

        // Emit for real-time UI updates
        this.emitEvent('info-shared', event);
    }

    /**
     * Get role-differentiated AR content for a location
     * Same physical marker shows DIFFERENT content based on role
     *
     * Hence the "embodied information asymmetry" that is central to the CASES framework:
     * - Navigator sees process/sequence information
     * - Narrator sees customer context and dialogue
     * - Recorder sees data capture requirements
     * - Critic sees quality checkpoints
     */
    getRoleDifferentiatedARContent(arContent, currentRole, locationIndex) {
        if (!arContent || !currentRole) return arContent;

        const roleConfig = this.roleDifferentiatedContent[currentRole];
        if (!roleConfig) return arContent;

        // Filter and prioritize AR content based on role
        const differentiatedContent = arContent.map(obj => {
            // Add role-specific visibility and emphasis
            const enhancedObj = { ...obj };

            // Check if the content type is in the role's priority list
            const isPriority = roleConfig.arLayerPriority.some(layer =>
                obj.type?.includes(layer) || obj.id?.includes(layer)
            );

            enhancedObj.rolePriority = isPriority;
            enhancedObj.roleEmphasis = isPriority ? 'high' : 'low';

            // Add role-specific exclusive data if available
            if (obj.roleSpecific && obj.roleSpecific[currentRole]) {
                enhancedObj.content = obj.roleSpecific[currentRole];
                enhancedObj.isRoleExclusive = true;
            }

            return enhancedObj;
        });

        // Generate role-specific AR overlays dynamically
        const roleSpecificOverlays = this.generateRoleSpecificOverlays(arContent, currentRole, locationIndex);
        differentiatedContent.push(...roleSpecificOverlays);

        // Sort by role priority
        differentiatedContent.sort((a, b) => {
            if (a.rolePriority && !b.rolePriority) return -1;
            if (!a.rolePriority && b.rolePriority) return 1;
            return 0;
        });

        this.trackExclusiveInfoViewed(currentRole, locationIndex, 'ar_content');

        return differentiatedContent;
    }

    /**
     * Generate role-specific AR overlays that create information asymmetry
     * The overlays are ONLY visible to the specified role
     */
    generateRoleSpecificOverlays(baseContent, currentRole, locationIndex) {
        const overlays = [];
        const roleConfig = this.roleDifferentiatedContent[currentRole];

        // Find measurement/reading panels and add role-specific annotations
        baseContent.forEach(item => {
            if (item.type === 'info_panel') {
                switch (currentRole) {
                    case 'navigator':
                        // Add sequence/timing annotations
                        if (item.id?.includes('temp') || item.id?.includes('reading')) {
                            overlays.push({
                                type: 'role_overlay',
                                role: 'navigator',
                                id: `nav_${item.id}_sequence`,
                                title: { en: 'Navigator Note', el: 'Σημείωση Πλοηγού' },
                                content: {
                                    en: `Check the reading FIRST before moving on. Time: ~2 min. Record reading, then signal team.`,
                                    el: `Ελέγξτε αυτό ΠΡΩΤΑ πριν προχωρήσετε. Χρόνος: ~2 λεπτά.`
                                },
                                style: 'navigator_exclusive',
                                isRoleExclusive: true,
                                rolePriority: true,
                                position: item.position
                            });
                        }
                        break;

                    case 'narrator':
                        // Add customer context annotations
                        if (item.style === 'warning' || item.style === 'alert') {
                            overlays.push({
                                type: 'role_overlay',
                                role: 'narrator',
                                id: `nar_${item.id}_context`,
                                title: { en: 'Customer Quote', el: 'Αναφορά Πελάτη' },
                                content: {
                                    en: `"I noticed this issue last week. It's been getting worse." - Explain to team what the customer would experience.`,
                                    el: `"Παρατήρησα αυτό το πρόβλημα την περασμένη εβδομάδα." - Εξηγήστε στην ομάδα τι θα βίωνε ο πελάτης.`
                                },
                                style: 'narrator_exclusive',
                                isRoleExclusive: true,
                                rolePriority: true,
                                position: item.position
                            });
                        }
                        break;

                    case 'recorder':
                        // Add documentation requirements
                        overlays.push({
                            type: 'role_overlay',
                            role: 'recorder',
                            id: `rec_${item.id}_doc`,
                            title: { en: 'Document the Value', el: 'Καταγράψτε Αυτό' },
                            content: {
                                en: `Required: Record exact value with units. Use format: "${item.id?.includes('temp') ? '__ °C' : '__ [unit]'}". Get team confirmation before writing.`,
                                el: `Απαιτείται: Καταγράψτε ακριβή τιμή με μονάδες. Χρησιμοποιήστε μορφή: "__ [μονάδα]".`
                            },
                            style: 'recorder_exclusive',
                            isRoleExclusive: true,
                            rolePriority: true,
                            position: item.position
                        });
                        break;

                    case 'critic':
                        // Add quality checkpoints
                        if (item.style === 'warning' || item.style === 'normal') {
                            overlays.push({
                                type: 'role_overlay',
                                role: 'critic',
                                id: `crit_${item.id}_check`,
                                title: { en: 'Quality Check', el: 'Έλεγχος Ποιότητας' },
                                content: {
                                    en: `Verify: Does the reading match what team observed? Common error: forgetting to note units. Ask: "Are we sure about the value?"`,
                                    el: `Επαλήθευση: Η ένδειξη ταιριάζει με αυτό που παρατήρησε η ομάδα; Συχνό λάθος: ξεχνάμε τις μονάδες.`
                                },
                                style: 'critic_exclusive',
                                isRoleExclusive: true,
                                rolePriority: true,
                                position: item.position
                            });
                        }
                        break;
                }
            }
        });

        return overlays;
    }

    // ==========================================
    // COLLABORATIVE DISCOURSE TRACKING
    // ==========================================

    /**
     * Track collaborative writing contributions (turn-taking)
     * @param {string} role - Who is contributing
     * @param {string} action - 'typing', 'editing', 'suggesting', 'approving'
     * @param {object} details - Additional context
     */
    trackCollaborativeContribution(role, action, details = {}) {
        if (!this.initialized) return;

        const event = {
            role,
            action,
            timestamp: Date.now(),
            ...details
        };

        this.collaborationMetrics.turnTaking.push(event);
        this.collaborationMetrics.roleContributions[role].contributionCount++;

        if (details.wordCount) {
            this.collaborationMetrics.roleContributions[role].wordsContributed += details.wordCount;
        }

        this.logResearchEvent('collaborative_contribution', event);
    }

    /**
     * Track negotiation events (disagreement, clarification, consensus)
     */
    trackNegotiationEvent(type, involvedRoles, details = {}) {
        if (!this.initialized) return;

        const event = {
            type, // 'disagreement', 'clarification_request', 'clarification_response', 'consensus', 'compromise'
            involvedRoles,
            timestamp: Date.now(),
            ...details
        };

        this.collaborationMetrics.negotiationEvents.push(event);
        this.logResearchEvent('negotiation_event', event);
    }

    /**
     * Track decision point voting (team collaboration on choices)
     */
    trackDecisionVoting(decisionId, roleVotes, finalDecision, discussionTimeSeconds) {
        if (!this.initialized) return;

        const event = {
            decisionId,
            roleVotes, // { navigator: 'option_a', narrator: 'option_b', ... }
            finalDecision,
            discussionTimeSeconds,
            consensusReached: Object.values(roleVotes).every(v => v === finalDecision),
            timestamp: Date.now()
        };

        this.narrativeBranching.decisionHistory.push(event);
        this.logResearchEvent('decision_voting', event);

        return event;
    }

    // ==========================================
    // INFORMATION INTEGRATION VALIDATION
    // ==========================================

    /**
     * Set required information elements for a location's writing task
     * The elements are the pieces that MUST come from different roles
     */
    setRequiredInfoElements(locationIndex, requirements) {
        this.requiredInfoElements[locationIndex] = requirements;
        // Example requirements:
        // {
        //     navigator: ['timing_sequence', 'next_step_instruction'],
        //     narrator: ['customer_quote', 'vocabulary_term'],
        //     recorder: ['measurement_value', 'observation_detail'],
        //     critic: ['quality_check_item', 'improvement_suggestion']
        // }
    }

    // ==========================================
    // FIELD-LEVEL (ANSWER-KEY) GRADING
    //
    // High-scaffold templates carry an authored `scaffolding.high.answers`
    // array: one entry per blank, in template order. Entry shapes:
    //   { accept: { en: [...], el: [...] }, hint: { en, el } }  — factual text
    //   { num: { value, tol }, unit?, hint }                    — numeric
    //   { range: { min, max }, unit?, hint }                    — numeric band
    //   null                                                    — open blank
    // Matching is case-, accent- and whitespace-insensitive and lives in
    // js/answer-match.js. An accept alternative matches at a WORD START, so
    // authored stems still catch their inflections ("ζεστ" → ζεστός, "comm" →
    // commissioning); short Latin alternatives, which are whole words and
    // acronyms rather than stems, must match a whole word, so "no" no longer
    // matches "know". Numeric alternatives keep standalone-number boundaries
    // so "4" doesn't match inside "45".
    // ==========================================

    // One implementation, in js/answer-match.js, shared with
    // js/answer-key.js. The two graders held byte-for-byte duplicate matchers
    // and run on different pages (index.html vs hub.html), so only a unit test
    // stood between them and silent divergence. That file documents the
    // matching rule and why a plain substring test graded wrong answers right.
    get _AM() {
        return (typeof window !== 'undefined' && window.MARSVET_AnswerMatch) ||
               (typeof globalThis !== 'undefined' && globalThis.MARSVET_AnswerMatch);
    }

    /** Case/accent/whitespace-insensitive canonical form for matching. */
    _normalizeAnswerText(s) { return this._AM.normalizeAnswerText(s); }

    /** First number in the student's value. */
    _parseFirstNumber(s) { return this._AM.firstNumber(s); }

    /** All accept alternatives (EN + EL union - students may mix languages). */
    _acceptAlternatives(spec) { return this._AM.acceptAlternatives(spec); }

    /**
     * Grade one authored blank. Returns 'correct' | 'wrong' | 'empty'.
     * Wrong-but-filled scores 0 like empty — it must never outscore correct.
     */
    gradeAnswerBlank(spec, rawValue) {
        const verdict = this._AM.gradeAgainstSpec(spec, rawValue);
        // Unknown spec shape - treat as open (caller filters nulls already).
        return verdict === null ? 'empty' : verdict;
    }

    /**
     * Plausibility score for a genuinely open blank (explanations, dates,
     * signatures): 0 = empty or junk, 0.5 = minimal substance, 1 = substance
     * plus a relevant key term or a full-sentence answer.
     */
    _gradeOpenBlank(rawValue, keyTerms) {
        const v = this._normalizeAnswerText(rawValue);
        if (!v) return 0;
        const words = v.split(' ').filter(Boolean).length;
        const hasSubstance = words >= 2 || v.length >= 12 || (/\d/.test(v) && v.length >= 4);
        if (!hasSubstance) return 0;
        // Same boundary rule as the graded blanks: a key term buried
        // inside an unrelated word is not evidence the student used it.
        const hit = this._AM.mentionsAnyTerm(keyTerms, v);
        if (hit || words >= 6) return 1;
        return 0.5;
    }

    /**
     * A form as evidence that the role cards were used: each blank on its own,
     * without the date and the names at its head and foot (the 14th, or a
     * student called Andreas, is not the card's 14 days or its Andreas). A
     * right answer in a blank that prints its unit brings the unit with it:
     * "6" before °C is the card's 6°C.
     */
    _reportWords(stats) {
        if (!Array.isArray(stats.fieldValues)) return [stats.userText || ''];
        const HEAD_AND_FOOT = new RegExp('^(?:date\\b|team (?:name|members)\\b|technician|lead investigator|(?:best|kind) regards|' +
            '(?:completed|prepared) by\\b|(?:investigating|reporting) team\\b|from \\(team\\))', 'i');
        const labels = stats.fieldLabels || [], answers = stats.answers || [];
        return stats.fieldValues.map((value, i) => {
            const spec = answers[i];
            if (!spec) return HEAD_AND_FOOT.test(labels[i] || '') ? '' : value;
            if (!spec.unit || this.gradeAnswerBlank(spec, value) !== 'correct') return value;
            const right = spec.num ? spec.num.value : spec.range ? `${spec.range.min}-${spec.range.max}` : value;
            return `${value}; ${right} ${spec.unit}`;
        });
    }

    /** Does the report use any of a role card's details (AnswerMatch.usesDetail)? */
    _usesCard(details, words) {
        return details.some((detail) => words.some((text) => this._AM.usesDetail(detail, text)));
    }

    /**
     * Structured template grading against the authored answers array.
     * `stats` is App._getWritingResponseStats() extended with
     * `fieldValues` (ordered), `fieldLabels`, `userText` and `answers`.
     * Returns the same { score, feedback, missingElements } contract as
     * validateInfoIntegration, plus `breakdown` and `graded: 'answers'`.
     */
    _validateStructuredWithAnswers(locationIndex, stats) {
        const lang = this._lang();
        const el = lang === 'el';
        const answers = stats.answers;
        const values = stats.fieldValues;
        const labels = Array.isArray(stats.fieldLabels) ? stats.fieldLabels : [];
        const userText = typeof stats.userText === 'string' ? stats.userText : '';

        // Key-term pool for open blanks: every registered role requirement
        // term for the location (content-derived, language-invariant).
        const requirements = this.requiredInfoElements[locationIndex] || {};
        const keyTerms = [];
        Object.values(requirements).forEach((items) => (items || []).forEach((item) => {
            const terms = (item && Array.isArray(item.terms)) ? item.terms : [];
            keyTerms.push(...terms);
        }));

        let factualTotal = 0, factualCorrect = 0;
        let openTotal = 0, openEarned = 0;
        const recheck = []; // { index, label, hint, status }
        answers.forEach((spec, i) => {
            if (spec === null || spec === undefined) {
                // The words of an option nobody ticked ("[ ] Other: ___") ask
                // for nothing: with them counted, a complete report could not
                // reach full marks.
                if ((stats.optionalBlanks || []).includes(i)) return;
                openTotal++;
                openEarned += this._gradeOpenBlank(values[i], keyTerms);
                return;
            }
            factualTotal++;
            const status = this.gradeAnswerBlank(spec, values[i]);
            if (status === 'correct') {
                factualCorrect++;
            } else {
                const hint = (spec.hint && (spec.hint[lang] || spec.hint.en)) || '';
                recheck.push({ index: i, label: labels[i] || '', hint, status });
            }
        });

        // Role integration over what the team typed (never template prose).
        const words = this._reportWords(stats);
        const feedback = [];
        const missingElements = [];
        let integrationMatched = 0, integrationTotal = 0;
        // Every role is graded, in every team, as in the plain-text sibling
        // path: four roles operate in every team of two, three or four
        // (TeamComposition.seatsFor), so a team of three holds the Critic too
        // and is graded on critic-exclusive info like any other team.
        Object.entries(requirements).forEach(([role, requiredItems]) => {
            (requiredItems || []).forEach((item) => {
                integrationTotal++;
                const isObj = item && typeof item === 'object';
                const elementId = isObj ? (item.id || 'key_information') : item;
                const terms = (isObj && Array.isArray(item.terms)) ? item.terms : this.getKeyTermsForElement(item);
                if (this._usesCard(terms, words)) {
                    integrationMatched++;
                    if (this.collaborationMetrics.roleContributions[role]) {
                        this.collaborationMetrics.roleContributions[role].keyInfoIncluded.push(elementId);
                    }
                } else {
                    missingElements.push({ role, element: elementId });
                }
            });
        });

        // Weighted combination; absent components drop out and the weights
        // renormalise. Factual accuracy dominates by design.
        const components = [];
        if (factualTotal > 0) components.push({ w: 0.6, s: factualCorrect / factualTotal });
        if (openTotal > 0) components.push({ w: 0.15, s: openEarned / openTotal });
        if (integrationTotal > 0) components.push({ w: 0.25, s: integrationMatched / integrationTotal });

        let score;
        let unvalidated = false;
        if (components.length === 0) {
            // Nothing to validate against — neutral, capped fallback.
            unvalidated = true;
            const words = userText.split(/\s+/).filter(Boolean).length;
            const filledRatio = stats.totalFields > 0 ? (stats.filledFields / stats.totalFields) : 0;
            score = Math.min(0.5, Math.min(1, words / 80) * 0.5, filledRatio);
        } else {
            const wSum = components.reduce((a, c) => a + c.w, 0);
            score = components.reduce((a, c) => a + c.w * c.s, 0) / wSum;
        }
        score = Math.max(0, Math.min(1, score));
        // The stored score is now written once, by the
        // validateInfoIntegration wrapper, so every exit path agrees. Writing
        // it here as well would just be a second writer to drift from.

        // ---- Formative feedback (hints only — never the expected answer).
        // Deliberately BRIEF: one score line, at most three concrete
        // re-check hints, one "+N more" line. Listing
        // every checked blank's label and every miss would be a wall of text nobody
        // reads, worse in Greek with raw English template labels.
        if (factualTotal > 0) {
            const openNote = openTotal > 0
                ? (el
                    ? ` Άλλες ${openTotal} απαντήσεις θα αξιολογηθούν από τον εκπαιδευτικό.`
                    : ` ${openTotal} more answers will be reviewed by your teacher.`)
                : '';
            feedback.push({
                type: (factualCorrect === factualTotal) ? 'success' : 'partial',
                role: null,
                element: 'checked_answers',
                message: el
                    ? `Αυτόματος έλεγχος: ${factualCorrect} από ${factualTotal} απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής.${openNote}`
                    : `Auto-check: ${factualCorrect} of ${factualTotal} answers match the scene evidence.${openNote}`
            });
        }
        const MAX_RECHECK_ITEMS = 3;
        // The authored hint carries the location ("the maintenance-history
        // plaque shows…"), so it stands alone; the template label is dropped
        // — it is often raw English template prose, unreadable inside Greek
        // feedback.
        recheck.slice(0, MAX_RECHECK_ITEMS).forEach((r) => {
            const prefix = r.status === 'empty'
                ? (el ? 'Δεν συμπληρώθηκε:' : 'Not filled in:')
                : (el ? 'Δεν ταιριάζει με τη σκηνή:' : 'Does not match the scene:');
            const hintPart = r.hint || (el
                ? 'έλεγξέ το ξανά μαζί με την ομάδα.'
                : 're-check it together as a team.');
            feedback.push({ type: 'recheck', role: null, element: null, blankIndex: r.index, message: `${prefix} ${hintPart}` });
        });
        if (recheck.length > MAX_RECHECK_ITEMS) {
            const extra = recheck.length - MAX_RECHECK_ITEMS;
            feedback.push({
                type: 'recheck', role: null, element: null,
                message: el
                    ? `Και ${extra} ακόμη σημεία χρειάζονται επανέλεγχο με βάση τη σκηνή.`
                    : `${extra} more item(s) also need re-checking against the scene.`
            });
        }
        if (openTotal > 0 && openEarned < openTotal * 0.5) {
            feedback.push({
                type: 'partial', role: null, element: null,
                message: el
                    ? 'Οι ανοιχτές ενότητες (εξηγήσεις, συστάσεις) χρειάζονται πληρέστερες απαντήσεις της ομάδας.'
                    : 'The open sections (explanations, recommendations) need fuller answers from the team.'
            });
        }
        missingElements.forEach(({ role, element }) => {
            feedback.push({
                type: 'missing', role, element,
                message: this._integrationMessage('missing', role, element)
            });
        });

        this.logResearchEvent('info_integration_validation', {
            locationIndex,
            score,
            graded: 'answers',
            answerMatchVersion: this._AM.version || 1,
            factualCorrect, factualTotal,
            openEarned, openTotal,
            integrationMatched, integrationTotal,
            missingElements
        });
        this._integrationEmits = (this._integrationEmits || 0) + 1;

        return {
            score,
            feedback,
            missingElements,
            unvalidated,
            graded: 'answers',
            breakdown: { factualCorrect, factualTotal, openEarned, openTotal, integrationMatched, integrationTotal }
        };
    }

    /**
     * Validate that the team's written output integrates info from multiple roles
     * Returns integration score and specific feedback.
     *
     * `responseStats` (optional) is the ground-truth snapshot from
     * App._getWritingResponseStats() — `{ mode, totalFields, filledFields,
     *   totalChecks, checkedChecks }` — captured before the structured
     * template was flattened to text. When present, it short-circuits the
     * heuristic below (which can't tell prose from content) and is the
     * authoritative empty-submission signal. The earlier heuristic
     * (the `___` + 20-char check) misfired whenever the template prose
     * itself ran past 20 chars — i.e. always.
     */
    validateInfoIntegration(locationIndex, writtenResponse, responseStats) {
        // Store whatever we return, on EVERY path.
        //
        // All six early returns compute a score and return it to the caller,
        // so each must also store it; otherwise
        // `this.infoSharing.infoIntegrationScore` would hold the previous
        // location's value.
        //
        // Stale-HIGH is the damaging direction and it is not an edge case:
        // score 0.9 on location 1, then location 2 auto-submits empty on timer
        // expiry (returns 0) — and the stored score stays 0.9. Since
        // exportResearchData() calls calculateInterdependenceScore() at export
        // time, that session is exported with +22.5 interdependence points and
        // a 90% summary tile earned by a location the team scored zero on.
        //
        // A wrapper, not six identical assignments: one writer cannot
        // miss a branch, and it keeps holding when the next guard is added.
        // Same shape as the submit re-entrancy wrapper.
        // Emit the research event on EVERY path, not just the two
        // that complete a full validation.
        //
        // The STORED score and the EVENT must both be written on every path.
        // leaderboard-system.js AVERAGES the events — a location submitted
        // empty must contribute the 0 it earned, not NOTHING, or any team
        // that skipped or auto-submitted is over-stated. hub.html keys
        // the teacher's suggested grade off the same events, so a missing
        // event means no suggestion.
        //
        // A counter, not a flag on the result: the two inner emits
        // carry different payloads and construct their return objects
        // separately, so there is no single object to mark. Comparing the
        // count across the call needs nothing from either of them.
        const emitsBefore = this._integrationEmits || 0;
        const result = this._validateInfoIntegrationInner(locationIndex, writtenResponse, responseStats);
        if (result && typeof result.score === 'number' && isFinite(result.score)) {
            this.infoSharing.infoIntegrationScore = Math.max(0, Math.min(1, result.score));
        }

        // The `unvalidated` distinction already existed in the returned objects
        // and is carried through rather than invented here:
        //   • score 0, no flag — no submission, empty template, unfilled
        //     blanks, too short. CHECKED, and it earned a zero.
        //   • unvalidated: true — capped at 0.5, genuinely unverifiable. NOT a
        //     50% grade; consumers exclude unvalidated scores from the mean.
        //
        // Emitted here rather than at the six sites for the reason given
        // above: one writer cannot miss a branch, and it keeps holding when
        // the next guard is added.
        if (result && (this._integrationEmits || 0) === emitsBefore) {
            this.logResearchEvent('info_integration_validation', {
                locationIndex,
                score: (typeof result.score === 'number' && isFinite(result.score)) ? result.score : 0,
                unvalidated: !!result.unvalidated,
                guarded: true,
                missingElements: result.missingElements || []
            });
            this._integrationEmits = (this._integrationEmits || 0) + 1;
        }
        return result;
    }

    _validateInfoIntegrationInner(locationIndex, writtenResponse, responseStats) {
        const lang = this._lang();
        const el = lang === 'el';
        // Guard 1: an empty (or whitespace-only) plain-textarea submission
        // can never be "excellent collaboration".
        const trimmedResponse = (writtenResponse || '').trim();
        if (trimmedResponse.length === 0) {
            return {
                score: 0,
                feedback: [{
                    type: 'missing',
                    role: null,
                    element: null,
                    message: el
                        ? 'Δεν στάλθηκε απάντηση — γράψε την απάντηση της ομάδας πριν τη στείλεις.'
                        : 'No response submitted — write the team\'s answer before submitting.'
                }],
                missingElements: []
            };
        }

        // Guard 2: explicit, live-DOM-derived signal that the team filled
        // in zero template fields and ticked zero checkboxes. The submit
        // gate in app.js already refuses an empty submission for clicks; only
        // auto-submit (timer-driven) and any legacy callsite that didn't pass stats
        // reaches us here. Score 0 with a clear "nothing filled" feedback.
        if (responseStats &&
            responseStats.mode === 'structured' &&
            responseStats.filledFields === 0 &&
            responseStats.checkedChecks === 0) {
            return {
                score: 0,
                feedback: [{
                    type: 'missing',
                    role: null,
                    element: null,
                    message: el
                        ? `Η ομάδα σου έστειλε τη φόρμα χωρίς να συμπληρώσει κανένα από τα ${responseStats.totalFields} πεδία. Βαθμός 0 — γράψε την απάντηση μαζί με την ομάδα σου πριν την επόμενη αποστολή.`
                        : `Your team submitted the template without filling in any of the ${responseStats.totalFields} fields. Score 0 — collaborate on the answer before the next submission.`
                }],
                missingElements: []
            };
        }

        // ── Field-level answer-key path ──────────────────────────────────
        // High-scaffold templates ship an authored `answers` array (one
        // entry per blank, in template order). When the live stats carry
        // per-field values aligned with that array, grade each blank
        // against its expected answer instead of guessing from serialized
        // text. Field-level grading is the primary defence against presence-only
        // scoring (junk typed into 3 of 12 blanks must not earn a passing score).
        if (responseStats &&
            responseStats.mode === 'structured' &&
            Array.isArray(responseStats.answers) &&
            Array.isArray(responseStats.fieldValues) &&
            responseStats.answers.length > 0 &&
            responseStats.answers.length === responseStats.fieldValues.length) {
            return this._validateStructuredWithAnswers(locationIndex, responseStats);
        }

        // All word counts below are computed on USER CONTENT only — the
        // values the team actually typed — never on serialized template
        // prose. The old behaviour counted the template's own boilerplate
        // ("Response recorded (150 words)" for an essentially-empty form).
        const userText = (responseStats && typeof responseStats.userText === 'string')
            ? responseStats.userText.trim()
            : trimmedResponse;
        const structuredFilledRatio = (responseStats &&
            responseStats.mode === 'structured' &&
            responseStats.totalFields > 0)
            ? (responseStats.filledFields / responseStats.totalFields)
            : 1;

        // A teacher's own story has no answer key: the Scenario editor asks
        // for none. What would be left to compare is the words on the role
        // cards, and those cannot judge an answer (a full, sensible report
        // read "0%: few answers match"). Nothing was checked, so it goes the
        // way of every unverifiable report; the teacher reads it.
        if (responseStats && responseStats.noAnswerKey === true) {
            const words = userText.split(/\s+/).filter(Boolean).length;
            return {
                score: Math.min(0.5, Math.min(1, words / 80) * 0.5, structuredFilledRatio),
                unvalidated: true,
                feedback: [{
                    type: 'partial',
                    role: null,
                    element: null,
                    message: el
                        ? `Η απάντηση καταγράφηκε (${words} λέξεις). Θα τη διαβάσει ο/η εκπαιδευτικός σου.`
                        : `Response recorded (${words} words). Your teacher will read it.`
                }],
                missingElements: []
            };
        }

        // Guard 3 (fallback heuristic, used only when responseStats is
        // missing — older callers, tests). Detects "all blanks empty"
        // by counting "___" markers. Wider threshold than the original
        // (≥5 markers and <40 chars of non-placeholder content) since
        // the prose-runaway issue means we can't rely on the marker count for the
        // submit path; it's a last-line safety net.
        if (!responseStats) {
            const unfilledBlanks = (trimmedResponse.match(/___/g) || []).length;
            const userContent = trimmedResponse
                .replace(/___/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            if (unfilledBlanks >= 5 && userContent.length < 40) {
                return {
                    score: 0,
                    feedback: [{
                        type: 'missing',
                        role: null,
                        element: null,
                        message: el
                        ? `Η ομάδα σου άφησε ${unfilledBlanks} κενά χωρίς απάντηση στη φόρμα. Συζήτησέ τα με την ομάδα σου και συμπλήρωσέ τα πριν τη στείλεις.`
                        : `Your team left ${unfilledBlanks} blanks unfilled in the template. Discuss as a team and fill them in before submitting.`
                    }],
                    missingElements: []
                };
            }
        }

        // Guard 4: minimum-content floor. A trivial response (a few characters,
        // a single token like "SDDS") can't legitimately earn an integration
        // score regardless of whether requirements are registered. Without
        // the floor, scenarios with no roleExclusiveInfo registered fell
        // through to the score:1 default and showed "Excellent Collaboration"
        // for any non-empty submission.
        const wordCount = userText.split(/\s+/).filter(Boolean).length;
        const MIN_WORDS_FOR_INTEGRATION_SCORE = 10;
        if (wordCount < MIN_WORDS_FOR_INTEGRATION_SCORE) {
            return {
                score: 0,
                feedback: [{
                    type: 'missing',
                    role: null,
                    element: null,
                    message: el
                        ? `Η απάντηση είναι πολύ σύντομη (${wordCount} λέξεις) για να αξιολογηθεί η συνεργασία — γράψε ολόκληρη την απάντηση της ομάδας πριν τη στείλεις.`
                        : `Response is too short (${wordCount} words) to evaluate collaboration — write the team's full answer before submitting.`
                }],
                missingElements: []
            };
        }

        const requirements = this.requiredInfoElements[locationIndex];
        if (!requirements || Object.keys(requirements).length === 0) {
            // No ground-truth role requirements registered for the location —
            // we have nothing to validate role integration against. Fall back
            // to a length-based partial score and never claim "Excellent
            // Collaboration" for an unverifiable submission.
            const TARGET_WORDS = 80;
            const lengthRatio = Math.min(1, wordCount / TARGET_WORDS);
            return {
                // Capped at 0.5 (unverifiable), by user-content length, AND —
                // for structured templates — by the share of blanks actually
                // filled, so a mostly-empty form can't ride on a few long
                // values.
                score: Math.min(0.5, lengthRatio * 0.5, structuredFilledRatio),
                // Nothing could actually be validated — the feedback UI must
                // render a neutral header, never a celebratory one.
                unvalidated: true,
                feedback: [{
                    type: 'partial',
                    role: null,
                    element: null,
                    message: el
                        ? `Η απάντηση καταγράφηκε (${wordCount} λέξεις). Δεν ήταν δυνατό να ελεγχθεί αν χρησιμοποιεί τις πληροφορίες κάθε ρόλου σε αυτόν τον σταθμό.`
                        : `Response recorded (${wordCount} words). We could not check whether it uses what each role knew at the station.`
                }],
                missingElements: []
            };
        }

        const feedback = [];
        const missingElements = [];
        let matchedCount = 0;
        let totalRequired = 0;

        // For structured templates, only what the team typed: the serialized
        // template prose contains authored terms ("16-18 bar", names, times)
        // that would otherwise earn unearned integration credit.
        // Plain-textarea responses are already 100% user content.
        const words = (responseStats && responseStats.mode === 'structured')
            ? this._reportWords(responseStats)
            : [writtenResponse || ''];
        // Every role is graded, in every team: four roles operate in every
        // team of two, three or four (TeamComposition.seatsFor), so a team of
        // three holds the Critic too. The skip that left the Critic ungraded
        // for a team of three went with the rule that ran it without one.
        Object.entries(requirements).forEach(([role, requiredItems]) => {
            requiredItems.forEach(item => {
                totalRequired++;
                // Items are now { id, terms } (content-derived per role); tolerate
                // the legacy string shape so older callers/tests still work.
                const isObj = item && typeof item === 'object';
                const elementId = isObj ? (item.id || 'key_information') : item;
                const keyTerms = (isObj && Array.isArray(item.terms))
                    ? item.terms : this.getKeyTermsForElement(item);
                const found = this._usesCard(keyTerms, words);

                if (found) {
                    matchedCount++;
                    if (this.collaborationMetrics.roleContributions[role]) {
                        this.collaborationMetrics.roleContributions[role].keyInfoIncluded.push(elementId);
                    }
                    feedback.push({
                        type: 'success',
                        role,
                        element: elementId,
                        message: this._integrationMessage('success', role, elementId)
                    });
                } else {
                    missingElements.push({ role, element: elementId });
                    feedback.push({
                        type: 'missing',
                        role,
                        element: elementId,
                        message: this._integrationMessage('missing', role, elementId)
                    });
                }
            });
        });

        // `: 1` here meant a team with NOTHING to grade scored 100%.
        //
        // The requirements map having keys is not enough: app.js registers a
        // role key only when that role has terms, so `{ critic: [...] }` alone
        // is legitimate and passes the empty-requirements guard above. Then the
        // 3-member skip that stood a few lines up removed the ONLY entry,
        // leaving totalRequired at 0. Every 3-person team on such a location
        // scored a perfect Info Integration. (The skip is gone, but a
        // requirements map can still carry items that add up to nothing.)
        //
        // Math.min(score, structuredFilledRatio) did not save it —
        // structuredFilledRatio is 1 for any non-structured response. And
        // unlike the guard above, the `: 1` path returned no `unvalidated` flag, so
        // the celebratory "Excellent Collaboration" header rendered and
        // interdependence took a full +25.
        //
        // Routed into the same treatment the sibling branch already uses rather
        // than flipping `: 1` to `: 0` — a zero would contradict the 0.5
        // "unverifiable" policy and punish a submission that genuinely had
        // nothing to grade. Nothing was validated either way; the two paths
        // should not disagree about what that is worth.
        if (totalRequired === 0) {
            const TARGET_WORDS = 80;
            const lengthRatio = Math.min(1, wordCount / TARGET_WORDS);
            return {
                score: Math.min(0.5, lengthRatio * 0.5, structuredFilledRatio),
                unvalidated: true,
                feedback: [{
                    type: 'partial',
                    role: null,
                    element: null,
                    message: el
                        ? `Η απάντηση καταγράφηκε (${wordCount} λέξεις). Δεν ήταν δυνατό να ελεγχθεί αν χρησιμοποιεί τις πληροφορίες κάθε ρόλου σε αυτόν τον σταθμό.`
                        : `Response recorded (${wordCount} words). We could not check whether it uses what each role knew at the station.`
                }],
                missingElements: []
            };
        }
        let score = matchedCount / totalRequired;
        // Structured template without an answers array (e.g. teacher-authored
        // custom scene): cap by the share of blanks actually filled so a
        // mostly-empty form cannot score high on a couple of keyword hits.
        score = Math.min(score, structuredFilledRatio);
        // Stored by the validateInfoIntegration wrapper (single writer).

        this.logResearchEvent('info_integration_validation', {
            locationIndex,
            score,
            answerMatchVersion: this._AM.version || 1,
            matchedCount,
            totalRequired,
            missingElements
        });
        this._integrationEmits = (this._integrationEmits || 0) + 1;

        return { score, feedback, missingElements };
    }

    /** Active UI language (en|el), read from the app like the rest of the UI. */
    _lang() {
        try { return (window.app && window.app.currentLanguage) || 'en'; } catch (e) { return 'en'; }
    }

    /** Localised role display name. */
    _roleName(role, lang) {
        const m = {
            en: { navigator: 'Navigator', narrator: 'Narrator', recorder: 'Recorder', critic: 'Critic' },
            el: { navigator: 'Πλοηγός', narrator: 'Αφηγητής', recorder: 'Καταγραφέας', critic: 'Κριτικός' }
        };
        return ((m[lang] || m.en)[role]) || role;
    }

    /**
     * The Greek role name in the GENITIVE.
     *
     * Every Greek sentence built below puts the role after «του/της», which
     * governs the genitive, but it was given _roleName's nominative — so a
     * student read "Οι βασικές πληροφορίες του/της Πλοηγός ενσωματώθηκαν."
     * One such line is emitted per role whose key terms were matched, and the
     * success lines are exactly the ones collaboration-ui renders.
     *
     * A separate table rather than a suffix rule: the four forms decline
     * differently (-ός → -ού, -ής → -ή, -έας → -έα), and the table is the same
     * shape dialogue-system.js already uses for its accusative sentence.
     */
    _roleNameGenitiveEl(role) {
        const m = {
            navigator: 'Πλοηγού', narrator: 'Αφηγητή',
            recorder: 'Καταγραφέα', critic: 'Κριτικού'
        };
        return m[role] || this._roleName(role, 'el');
    }

    /** Localised label for a requirement element id. */
    _elementLabel(elementId, lang) {
        const m = {
            en: {
                key_information: 'key information', timing_sequence: 'timing/sequence',
                next_step_instruction: 'next-step instruction', customer_quote: 'customer quote',
                vocabulary_term: 'vocabulary term', measurement_value: 'measurement',
                observation_detail: 'observation detail', quality_check_item: 'quality check',
                improvement_suggestion: 'improvement suggestion'
            },
            el: {
                key_information: 'βασικές πληροφορίες', timing_sequence: 'χρονική ακολουθία',
                next_step_instruction: 'οδηγία επόμενου βήματος', customer_quote: 'παράθεση πελάτη',
                vocabulary_term: 'όρος λεξιλογίου', measurement_value: 'μέτρηση',
                observation_detail: 'λεπτομέρεια παρατήρησης', quality_check_item: 'στοιχείο ελέγχου ποιότητας',
                improvement_suggestion: 'πρόταση βελτίωσης'
            }
        };
        return ((m[lang] || {})[elementId]) || String(elementId || '').replace(/_/g, ' ');
    }

    /** Build a localised per-role integration feedback line. */
    _integrationMessage(type, role, elementId) {
        const lang = this._lang();
        const r = this._roleName(role, lang);
        const e = this._elementLabel(elementId, lang);
        // The feedback renders on the submitting device: when the missing
        // piece belongs to the READER's own role, "did they share it?"
        // asks the reader about themselves — address them directly instead.
        const own = !!(window.app && window.app.currentRole && window.app.currentRole === role);
        // "did they share?" presumes the asymmetric mechanic; where everyone
        // already sees all the information, the feedback points at the report
        // instead of a "holder". That is the symmetric arm, and also a student
        // with no arm whose class is on Shared information (_sharedBriefing).
        const sym = this._sharedBriefing();
        if (lang === 'el') {
            // Genitive after «του/της». `r` stays nominative for the
            // English lines, which need the plain name plus 's.
            const rg = this._roleNameGenitiveEl(role);
            if (type === 'success') return `Οι ${e} του/της ${rg} ενσωματώθηκαν.`;
            if (own) return `Λείπουν οι δικές σου ${e} — πρόσθεσε ό,τι βρήκες.`;
            return sym
                ? `Λείπουν οι ${e} του/της ${rg} — συμπεριλάβετέ τις στην αναφορά.`
                : `Λείπουν οι ${e} του/της ${rg} — τις μοιράστηκε;`;
        }
        if (type === 'success') return `${r}'s ${e} was integrated.`;
        if (own) return `Your ${e} is missing — add what you found.`;
        return sym
            ? `Missing ${r}'s ${e} — include it in your report.`
            : `Missing ${r}'s ${e} — did they share it?`;
    }

    /**
     * Get key terms for integration checking
     */
    getKeyTermsForElement(elementId) {
        // Mapping of element IDs to searchable terms
        const termMappings = {
            'timing_sequence': ['first', 'then', 'next', 'finally', 'minutes', 'sequence', 'step'],
            'customer_quote': ['"', 'customer said', 'complained', 'mentioned', 'reported'],
            'measurement_value': ['°C', '°F', 'psi', 'reading', 'measured', 'temperature'],
            'observation_detail': ['observed', 'noticed', 'found', 'inspected', 'condition'],
            'quality_check_item': ['verified', 'confirmed', 'checked', 'quality', 'standard'],
            'vocabulary_term': ['term', 'means', 'definition', 'called'],
            'improvement_suggestion': ['recommend', 'suggest', 'should', 'improve', 'prevent'],
            'next_step_instruction': ['proceed', 'move to', 'check next', 'continue']
        };

        return termMappings[elementId] || [elementId];
    }

    // ==========================================
    // NARRATIVE BRANCHING (Interactive Storytelling)
    // ==========================================

    /**
     * Process a team decision and determine narrative branch
     */
    processDecision(decisionPoint, selectedOption) {
        const consequence = {
            decisionId: decisionPoint.id,
            selectedOption,
            timestamp: Date.now(),
            narrativeEffect: decisionPoint.options.find(o => o.id === selectedOption)?.consequence || 'none'
        };

        this.narrativeBranching.decisionHistory.push(consequence);
        this.narrativeBranching.branchConsequences.push(consequence.narrativeEffect);

        // Determine if the decision changes the story path
        const option = decisionPoint.options.find(o => o.id === selectedOption);
        if (option?.branchTo) {
            this.narrativeBranching.currentPath = option.branchTo;
        }

        this.logResearchEvent('narrative_branch', consequence);

        return consequence;
    }

    // ==========================================
    // SPATIAL ENGAGEMENT TRACKING
    // ==========================================

    /**
     * Track physical movement through AR locations
     */
    trackLocationMovement(fromIndex, toIndex, method) {
        if (!this.initialized) return;

        const event = {
            from: fromIndex,
            to: toIndex,
            method, // 'sequential', 'marker_scan', 'qr_code', 'manual_navigation'
            timestamp: Date.now()
        };

        this.spatialEngagement.physicalMovementPattern.push(event);
        this.logResearchEvent('spatial_movement', event);
    }

    /**
     * Track AR marker physical interaction
     */
    trackMarkerInteraction(markerId, locationIndex, interactionType) {
        if (!this.initialized) return;

        const event = {
            markerId,
            locationIndex,
            interactionType, // 'scan', 'approach', 'dwell', 'leave'
            timestamp: Date.now()
        };

        this.spatialEngagement.arMarkerInteractions.push(event);
        this.logResearchEvent('marker_interaction', event);
    }

    /**
     * Record dwell time at location
     */
    recordLocationDwellTime(locationIndex, durationSeconds) {
        if (!this.initialized) return;

        this.spatialEngagement.locationDwellTimes[locationIndex] = durationSeconds;
        this.logResearchEvent('location_dwell_time', { locationIndex, durationSeconds });
    }

    /**
     * Analyze and classify narrative progression pattern
     */
    analyzeProgressionPattern() {
        const pattern = this.spatialEngagement.physicalMovementPattern;

        if (pattern.length < 2) {
            this.spatialEngagement.narrativeProgressionType = 'insufficient_data';
            return 'insufficient_data';
        }

        // Check if strictly sequential
        const isSequential = pattern.every((move, i) => {
            if (i === 0) return true;
            return move.from === pattern[i-1].to && move.to === move.from + 1;
        });

        if (isSequential) {
            this.spatialEngagement.narrativeProgressionType = 'linear';
            return 'linear';
        }

        // Check for backtracking
        const hasBacktracking = pattern.some(move => move.to < move.from);

        if (hasBacktracking) {
            this.spatialEngagement.narrativeProgressionType = 'exploratory';
            return 'exploratory';
        }

        this.spatialEngagement.narrativeProgressionType = 'strategic';
        return 'strategic';
    }

    // ==========================================
    // INTERDEPENDENCE SCORING
    // ==========================================

    /**
     * Does the student's briefing show every role's information, so that
     * there is no "Mark shared with my team" button?
     *
     * The briefing's own test (app.js _sharedInformation) when app.js is
     * loaded, which it is on the one page that loads this module
     * (index.html). It is true for the AR_SYMMETRIC arm, for a student with
     * no arm whose class is on Shared information, and for the Week-0
     * training scenario in every arm. Where app.js is not loaded, or its test
     * cannot answer, the arm alone decides. Reads only.
     * @private
     */
    _sharedBriefing() {
        const cs = window.ConditionSystem;
        if (window.app && typeof window.app._sharedInformation === 'function') {
            try {
                const condition = (cs && typeof cs.getCondition === 'function') ? cs.getCondition() : null;
                return !!window.app._sharedInformation(condition);
            } catch (e) { /* the arm decides below */ }
        }
        return !!(cs && typeof cs.isSymmetric === 'function' && cs.isSymmetric());
    }

    /**
     * Calculate overall interdependence score
     * The score is a key metric for demonstrating that collaboration was NECESSARY
     */
    calculateInterdependenceScore() {
        let score = 0;
        // The DENOMINATOR moves with the components that could be
        // measured. See the turn-balance block below for why.
        let applicable = 0;

        // 1. Information sharing (25 points)
        //
        // Measurable only where the app offers a share affordance.
        // The "Mark shared with my team" button is built inside
        // renderAsymmetricConditionContent; showRoleActions routes
        // AR_SYMMETRIC to renderSymmetricConditionContent, which has no
        // button. So no cases_info_sharing event can EVER exist in the
        // symmetric arm, and scoring it 0/25 there made the metric's ceiling
        // condition-dependent (50 for symmetric vs 75 for asymmetric with
        // turn data), biasing exactly the between-arm comparison the study
        // exists to make. Same treatment the turn-balance block below
        // already applies to what it cannot measure: skip the component,
        // shrink the denominator, keep the number meaning "percentage of
        // ACHIEVABLE interdependence".
        //
        // The question is whether the button was on screen, which is the
        // briefing's own test (_sharedBriefing), not the arm. The arm test
        // (measurable only when isAsymmetric()) fails twice over. A
        // student with no arm in a class on role-divided information, the
        // default, has the button and logs cases_info_sharing from it, yet
        // the component would be skipped. And on the Week-0 training scenario
        // every arm reads the shared brief, which has no button, so an
        // asymmetric arm that kept the component would score it 0 and its training
        // score would be capped where the symmetric arm's is not.
        const _sharingMeasurable = !this._sharedBriefing();
        if (_sharingMeasurable) {
            const rolesWhoShared = new Set(this.infoSharing.infoSharingEvents.map(e => e.role)).size;
            score += Math.min(25, (rolesWhoShared / this._interdependenceRoleSlots()) * 25);
            applicable += 25;
        }

        // 2. Turn-taking balance (25 points)
        //
        // The turn-taking component is SKIPPED when fewer than two roles have taken
        // a turn, and that made the whole metric's ceiling wrong: with the
        // component skipped the maximum reachable score is 75, so a team doing
        // everything right could never read above 75%, and interdependence was
        // not comparable between teams that had multi-role turn data and teams
        // that did not.
        //
        // The fix is NOT to award 0 for a single acting role. `turnTaking` is
        // per-device in-memory state — collaboration-ui.js records only the LOCAL
        // student's contributions, and a teammate typing on their own device
        // never reaches the local instance. So one acting role is the NORMAL case,
        // not evidence that one student did all the work, and scoring it 0
        // would punish every team for an architectural limitation. (Recorded
        // as a follow-up: the component measures almost nothing until turns
        // are merged team-wide.)
        //
        // Scoring out of what was measurable keeps the number meaning
        // "percentage of achievable interdependence", which is what every
        // consumer already reads it as.
        const turnCounts = {};
        this.collaborationMetrics.turnTaking.forEach(turn => {
            turnCounts[turn.role] = (turnCounts[turn.role] || 0) + 1;
        });
        const turnValues = Object.values(turnCounts);
        if (turnValues.length > 1) {
            const avgTurns = turnValues.reduce((a, b) => a + b, 0) / turnValues.length;
            const variance = turnValues.reduce((sum, val) => sum + Math.pow(val - avgTurns, 2), 0) / turnValues.length;
            const cv = avgTurns > 0 ? Math.sqrt(variance) / avgTurns : 1;
            score += Math.max(0, 25 * (1 - cv)); // Lower variance = higher score
            applicable += 25;
        }

        // 3. Information integration (25 points)
        score += this.infoSharing.infoIntegrationScore * 25;
        applicable += 25;

        // 4. Negotiation events (25 points) - shows actual discussion
        //
        // Measurable only once something emits one. trackNegotiationEvent
        // is the sole writer of negotiationEvents and has no caller anywhere
        // in the app: no UI records a disagreement, a clarification or a
        // consensus, so the count is 0 for every real team on every device.
        // Scoring that as 0/25 would not mean "the team did not negotiate" — it
        // would be a fixed 25-point loss, diluted over whatever denominator the arm
        // happens to have. With the arm rule already dropping the sharing component in
        // AR_SYMMETRIC, a flawless team would top out at 67 asymmetric against 50
        // symmetric with no turn data: the condition-dependent ceiling that rule
        // exists to prevent, reinstated one component further down.
        //
        // Same treatment as the two blocks above: skip what cannot be
        // measured, shrink the denominator with it, keep the number meaning
        // "percentage of ACHIEVABLE interdependence". The gate is on the
        // COUNT, not on a constant, so wiring an emitter later brings the
        // component back with no further change here.
        const negotiationCount = this.collaborationMetrics.negotiationEvents.length;
        if (negotiationCount > 0) {
            score += Math.min(25, negotiationCount * 5);
            applicable += 25;
        }

        // Rescale to 0-100 over the components that applied. With all four
        // present the rescale is the identity, so a team with full turn data scores
        // exactly what it scored before — the change only lifts the ceiling
        // for teams where the component could not be computed.
        const scaled = applicable > 0 ? (score / applicable) * 100 : 0;
        this.collaborationMetrics.interdependenceScore = Math.round(scaled);
        // The rescaling above is honest, and invisible.
        //
        // Rescaling made the score mean "percentage of achievable interdependence",
        // which is right. But an analyst reading the exported column cannot
        // tell a four-component 80 from a three-component 80, and those are
        // not the same measurement: the three-component one was computed
        // without turn balance, because turn data is per-device and a
        // teammate typing elsewhere never reaches the local instance.
        //
        // Recording the denominator is what makes the difference visible in
        // the data rather than only in a markdown file. 25 points per
        // component, so applicable/25 is the count.
        this.collaborationMetrics.interdependenceComponents = Math.round(applicable / 25);
        return this.collaborationMetrics.interdependenceScore;
    }

    /**
     * How many role slots the sharing component is measured against.
     *
     * A hardcoded `/ 4` would cap a 3-person team at 18.75 of the 25 available
     * points no matter how completely they shared: every role they had could
     * share and the component would still read 75%. The turn-balance metric
     * beside it has the same constraint.
     *
     * SCORING, so CAPACITY (see js/team-size.js) — an absent teammate must
     * still count against the team. Never fewer slots than roles that actually
     * shared, so a stale team size cannot push the ratio above 1.
     * @private
     */
    _interdependenceRoleSlots() {
        const shared = new Set(this.infoSharing.infoSharingEvents.map(e => e.role)).size;
        // CAPACITY, and deliberately so. The slot count is SCORING: the docblock
        // above says absent teammates "still count against the team", which is
        // the whole point of normalising against the seats the team was given
        // rather than the ones that showed up. Two sibling gates in the module
        // moved to TeamSize.forGating; the slot count must not follow them.
        const size = (window.app && typeof window.app._getTeamSize === 'function')
            ? window.app._getTeamSize() : 4;
        return Math.max(2, shared, (typeof size === 'number' && size > 0) ? size : 4);
    }

    // ==========================================
    // RESEARCH DATA EXPORT
    // ==========================================

    /**
     * Log event for research analytics
     */
    logResearchEvent(eventType, data) {
        // Emit to main LA module if available
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent(`cases_${eventType}`, data);
        }

        // Also emit custom event for research dashboard
        window.dispatchEvent(new CustomEvent('cases-research-event', {
            detail: { eventType, data, timestamp: Date.now() }
        }));
    }

    /**
     * Emit UI update event
     */
    emitEvent(eventName, data) {
        window.dispatchEvent(new CustomEvent(`cases-${eventName}`, { detail: data }));
    }

    /**
     * Export complete research data for analysis
     */
    exportResearchData() {
        this.calculateInterdependenceScore();
        this.analyzeProgressionPattern();

        return {
            framework: 'MARS-VET',
            frameworkAlias: 'CASES', // Legacy name for backward compatibility
            version: '1.0.0',
            scenarioId: this.scenarioId,
            sessionDuration: Date.now() - this.sessionStartTime,
            exportedAt: new Date().toISOString(),

            // Core metrics for research questions
            informationAsymmetry: {
                exclusiveInfoViewed: this.infoSharing.roleExclusiveInfoViewed,
                sharingEvents: this.infoSharing.infoSharingEvents,
                integrationScore: this.infoSharing.infoIntegrationScore,
                // RQ1 metric: How many sharing events per role?
                sharingByRole: this.aggregateSharingByRole()
            },

            collaborativeDiscourse: {
                turnTaking: this.collaborationMetrics.turnTaking,
                turnTakingBalance: this.calculateTurnTakingBalance(),
                negotiationEvents: this.collaborationMetrics.negotiationEvents,
                roleContributions: this.collaborationMetrics.roleContributions,
                // RQ2 metric: Interdependence score
                interdependenceScore: this.collaborationMetrics.interdependenceScore,
                // How many of the four 25-point components the score above was
                // actually computed from. Travels WITH the score everywhere,
                // because the score alone cannot say which measurement it is.
                interdependenceComponents: this.collaborationMetrics.interdependenceComponents
            },

            spatialEngagement: {
                movementPattern: this.spatialEngagement.physicalMovementPattern,
                markerInteractions: this.spatialEngagement.arMarkerInteractions,
                dwellTimes: this.spatialEngagement.locationDwellTimes,
                // RQ3 metric: Progression type
                progressionType: this.spatialEngagement.narrativeProgressionType
            },

            narrativeBranching: {
                decisionHistory: this.narrativeBranching.decisionHistory,
                branchConsequences: this.narrativeBranching.branchConsequences,
                finalPath: this.narrativeBranching.currentPath
            },

            // Summary metrics for quick analysis
            summary: {
                totalSharingEvents: this.infoSharing.infoSharingEvents.length,
                rolesWhoShared: new Set(this.infoSharing.infoSharingEvents.map(e => e.role)).size,
                totalContributions: this.collaborationMetrics.turnTaking.length,
                negotiationCount: this.collaborationMetrics.negotiationEvents.length,
                interdependenceScore: this.collaborationMetrics.interdependenceScore,
                interdependenceComponents: this.collaborationMetrics.interdependenceComponents,
                integrationScore: Math.round(this.infoSharing.infoIntegrationScore * 100),
                progressionType: this.spatialEngagement.narrativeProgressionType,
                decisionsAffectingNarrative: this.narrativeBranching.decisionHistory.filter(
                    d => d.narrativeEffect !== 'none'
                ).length
            }
        };
    }

    aggregateSharingByRole() {
        const byRole = {};
        this.infoSharing.infoSharingEvents.forEach(event => {
            byRole[event.role] = (byRole[event.role] || 0) + 1;
        });
        return byRole;
    }

    calculateTurnTakingBalance() {
        const turnCounts = {};
        this.collaborationMetrics.turnTaking.forEach(turn => {
            turnCounts[turn.role] = (turnCounts[turn.role] || 0) + 1;
        });

        const values = Object.values(turnCounts);
        if (values.length === 0) return { balance: 0, distribution: turnCounts };

        // The numerator and the denominator disagreed about how many
        // roles a team has.
        //
        // `turnCounts` is built from the turn events, so it contains ONLY the
        // roles that actually took a turn — while `expected` divided by a
        // hardcoded 4. A 3-person team (which the app supports; the critic is
        // skipped throughout) that took turns perfectly evenly scored 67%, not
        // 100%. A pair scored 33%. The metric penalised teams for their own
        // size.
        //
        // The formula is byte-identical to the one in dashboard.js, but the
        // padding is not: dashboard.js seeds all four roles at zero, so its sum
        // already includes the absent roles. Changing only the constant
        // (0.75 -> 1.5) here would report a team
        // where one student did literally everything as 50% balanced.
        //
        // Padding the silent roles back in handles both halves at once. Absent
        // teammates must count against balance — a 4-person team where two
        // never spoke is not "perfectly balanced" — so the zeros belong in the
        // sum, and then the worst case (one role holds everything) is
        //     |T - T/N| + (N-1)*|0 - T/N|  =  2T(N-1)/N
        // which is 1.5T at N=4, agreeing with the other two files exactly.
        // CAPACITY, deliberately, for the reason the paragraph above
        // gives: "a 4-person team where two never spoke is not perfectly
        // balanced", so the silent roles' zeros belong in the sum. Sizing teamSize
        // by presence would delete exactly the teammates the metric exists to
        // notice. Not a candidate for the forGating change made elsewhere.
        const teamSize = (window.app && typeof window.app._getTeamSize === 'function')
            ? window.app._getTeamSize() : 4;
        // Never fewer slots than roles that actually took turns: a stale or
        // mis-read team size must not push the deviation past its own maximum
        // and clamp every team to 0.
        const roleSlots = Math.max(2, values.length, teamSize || 4);
        const padded = values.slice();
        while (padded.length < roleSlots) padded.push(0);

        const total = padded.reduce((a, b) => a + b, 0);
        if (total === 0) return { balance: 0, distribution: turnCounts };
        const expected = total / roleSlots;
        const deviation = padded.reduce((sum, val) => sum + Math.abs(val - expected), 0);
        // Worst case: one role holds every turn and the rest hold none.
        const maxDeviation = 2 * total * (roleSlots - 1) / roleSlots;
        const balance = 1 - (deviation / maxDeviation);

        return {
            balance: Math.max(0, Math.round(balance * 100)),
            distribution: turnCounts
        };
    }
}

// Create global instance
// MARS-VET is the canonical name; CASES is kept for backward compatibility
window.MARSVET = new MARSVETFramework();
window.CASES = window.MARSVET; // Backward compatibility alias

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MARSVETFramework;
}
