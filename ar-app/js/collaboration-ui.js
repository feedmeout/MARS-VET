/**
 * Collaboration UI Module
 *
 * Provides visible UI elements for tracking and encouraging collaboration:
 * 1. Info sharing confirmation buttons ("I shared the info with my team")
 * 2. Turn-taking indicators during collaborative writing
 * 3. Integration validation feedback
 *
 * The "Track Your Contribution" panel (four self-report buttons: Suggested /
 * Approved / Asked / Corrected) was removed by design: it cost
 * students time and attention during the writing task without returning value
 * to them. It also measured nothing the study loses — turn-taking and
 * `collaborative_contribution` events still flow from the typing path in
 * trackTypingActivity below, which is where the real signal always came from.
 */

class CollaborationUI {
    constructor() {
        this.currentRole = null;
        this.teamRoles = ['navigator', 'narrator', 'recorder', 'critic'];
        this.sharedInfo = {}; // Track which info has been marked as shared
        this.writingTurns = []; // Track who's typing when
        this.lastTypingTime = null;
        this.typingTimeout = null;
    }

    /**
     * Initialize collaboration UI for current role
     */
    init(currentRole) {
        this.currentRole = currentRole;
        this.injectCollaborationStyles();
        this._bindRashomonEventListeners();
    }

    /**
     * Inject CSS styles for collaboration UI elements
     */
    injectCollaborationStyles() {
        if (document.getElementById('collaboration-styles')) return;

        const styles = document.createElement('style');
        styles.id = 'collaboration-styles';
        styles.textContent = `
            /* Info sharing confirmation button */
            .share-confirm-btn {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 10px 16px;
                margin-top: 12px;
                background: #11657D;
                color: white;
                border: none;
                border-radius: 8px;
                cursor: pointer;
                font-size: 0.9em;
                font-weight: 600;
                transition: all 0.3s ease;
                width: 100%;
                justify-content: center;
            }

            .share-confirm-btn:hover {
                transform: translateY(-2px);
                box-shadow: 0 4px 12px rgba(72, 187, 120, 0.4);
            }

            .share-confirm-btn.shared {
                background: #121A24;
                cursor: default;
            }

            .share-confirm-btn.shared:hover {
                transform: none;
                box-shadow: none;
            }

            /* Collaboration status panel */
            .collab-status-panel {
                background: #faf5ff;
                border-radius: 6px;
                padding: 16px;
                margin: 15px 0;
                border: 1px solid #C9D2E8;
            }

            .collab-status-header {
                display: flex;
                align-items: center;
                gap: 10px;
                margin-bottom: 12px;
                font-weight: 600;
                color: #333F66;
            }

            .collab-role-status {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 8px;
            }

            .role-status-item {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 8px 12px;
                background: white;
                border-radius: 8px;
                font-size: 0.85em;
            }

            .role-status-item.shared {
                background: #C9E7D2;
                border: 1px solid #A5D2B5;
            }

            .role-status-item.pending {
                background: #F0E4C8;
                border: 1px solid #D9A04E;
            }

            .role-status-indicator {
                width: 10px;
                height: 10px;
                border-radius: 50%;
                background: #D0D7DE;
            }

            .role-status-indicator.shared {
                background: #11657D;
            }

            .role-status-indicator.pending {
                background: #0D5DC1;
                animation: pulse 1.5s infinite;
            }

            @keyframes pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.5; }
            }

            /* (Turn-taking panel CSS removed with the panel itself —
               see createTurnTakingPanel removal note below.) */

            /* Integration validation feedback */
            .integration-feedback {
                background: white;
                border-radius: 6px;
                padding: 16px;
                margin-top: 15px;
                border: 2px solid #D0D7DE;
            }

            .integration-score {
                display: flex;
                align-items: center;
                gap: 12px;
                margin-bottom: 12px;
            }

            .score-circle {
                width: 60px;
                height: 60px;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 1.2em;
                font-weight: 700;
                color: white;
            }

            .score-circle.high { background: #11657D; }
            .score-circle.medium { background: #0D5DC1; }
            .score-circle.low { background: #E8857C; }
            /* A low report score in a neutral colour: the report is sent, and
               the number counts matching answers; it is not an alarm. */
            .score-circle.neutral { background: #4A5563; }

            /* Which checked blanks matched, did not, or were left empty. */
            .integration-blanks { margin-top: 12px; }
            .integration-blanks-title { font-weight: 700; font-size: 0.95em; margin-bottom: 4px; color: #1E2936; }
            .integration-blanks ul { list-style: none; margin: 0; padding: 0; }
            .integration-blanks li {
                display: flex; align-items: baseline; gap: 8px;
                padding: 8px 0; border-bottom: 1px solid #D0D7DE; font-size: 0.92em;
            }
            .integration-blanks li:last-child { border-bottom: none; }
            .integration-blanks .blank-mark { flex: none; width: 1.2em; font-weight: 700; text-align: center; }
            .integration-blanks .blank-text { flex: 1 1 auto; min-width: 0; }
            .integration-blanks .blank-label { display: block; color: #1E2936; }
            .integration-blanks .blank-verdict { display: block; }
            .integration-blanks .blank-value { color: #3E4A57; font-style: italic; margin-right: 6px; }
            .integration-blanks .blank-status { font-weight: 600; }
            .integration-blanks .blank-right .blank-mark,
            .integration-blanks .blank-right .blank-status { color: #1B5E3C; }
            .integration-blanks .blank-wrong .blank-mark,
            .integration-blanks .blank-wrong .blank-status { color: #8A5210; }
            .integration-blanks .blank-empty .blank-mark,
            .integration-blanks .blank-empty .blank-status { color: #4A5563; }
            .integration-blanks .blank-expected { display: block; color: #1E2936; font-size: 0.92em; }
            .integration-score-how { font-size: 0.85em; color: #3E4A57; margin-top: 4px; }
            /* The result's lines and each blank's verdict are running text,
               justified; Greek breaks at
               syllables where the browser can, English never. */
            .integration-details > div, .integration-blanks .blank-text { text-align: justify; }
            .integration-details > div:lang(el), .integration-blanks .blank-text:lang(el) { -webkit-hyphens: auto; hyphens: auto; }
            .integration-blanks [lang="en"] { -webkit-hyphens: manual; hyphens: manual; }
            /* The headline ("Report check: 1 of 3 checked answers match") is
               a heading, set left: justified in the narrow column beside the
               score it opened gaps wider than its words. */
            .integration-details > div.integration-headline { text-align: left; -webkit-hyphens: manual; hyphens: manual; }

            .integration-details {
                flex: 1;
            }

            .integration-items {
                margin-top: 10px;
            }

            .integration-item {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 8px 0;
                border-bottom: 1px solid #D0D7DE;
                font-size: 0.9em;
            }

            .integration-item:last-child {
                border-bottom: none;
            }

            .integration-item.success { color: #1B5E3C; }
            .integration-item.missing { color: #8A5210; }

            /* The .sharing-method-* and .rashomon-share-method-btn rules
               went with the unreachable selector they styled; see the note
               where those methods used to live. */
            /* === Rashomon Perspective Sharing UI === */
            .rashomon-perspective-share-ui {
                margin: 12px 0;
            }

            /* === Rashomon Timeline Assembly === */
            .rashomon-timeline-assembly-panel {
                margin: 12px 0;
            }

            .rashomon-timeline-card {
                transition: transform 0.2s ease, box-shadow 0.2s ease;
            }

            .rashomon-timeline-card:not(.rashomon-locked):hover {
                transform: translateY(-2px);
                box-shadow: 0 4px 12px rgba(0,0,0,0.08);
            }

            @keyframes rashomon-card-slide-in {
                from { opacity: 0; transform: translateY(10px); }
                to { opacity: 1; transform: translateY(0); }
            }

            /* === Rashomon Story Completeness === */
            .rashomon-story-completeness {
                margin: 10px 0;
            }

            /* === Living Story Health Indicator === */
            .living-story-health-indicator {
                margin: 8px 0;
            }

            /* === Living Story Nudge Notification === */
            .living-story-nudge {
                font-family: inherit;
            }

            /* The nudge stands in the page under the screen's header (see
               showNudge), so it fades in and out where it stands. */
            @keyframes rashomon-nudge-slide-in {
                from { opacity: 0; transform: translateY(-6px); }
                to { opacity: 1; transform: translateY(0); }
            }

            @keyframes rashomon-nudge-slide-out {
                from { opacity: 1; transform: translateY(0); }
                to { opacity: 0; transform: translateY(-6px); }
            }

            @media (prefers-reduced-motion: reduce) {
                .living-story-nudge { animation: none !important; }
            }
        `;
        document.head.appendChild(styles);
    }

    /*
     * The share-method selector and its toast lived here and were removed:
     * nothing could reach them. They were the only code that could set
     * `selectedMethod`, so they were the only way an info-sharing event could
     * carry a method other than the default. Both surviving call sites pass
     * the same literal:
     *
     *     app.js  CASES.trackInfoSharing(role, 'described_it', ...)
     *     app.js  RashomonNarrative.markPerspectiveShared(role, 'described_it')
     *
     * So `method` is 'described_it' for every info-sharing event the study has
     * ever recorded. It is a CONSTANT in the dataset, not a variable, and must
     * not be analysed as one — there is no described/showed/read-aloud
     * contrast to find, only the default.
     *
     * Removed rather than wired up: mounting a new three-way question mid-study
     * changes what students are asked, which is a study-design decision. The
     * history has it if that is ever wanted.
     */

    /**
     * Not mounted by any surface. Nothing in ar-app creates an element with
     * id 'collab-status-panel', and the only caller (updateCollabStatusPanel,
     * via the perspective-shared listener) runs only when that element
     * already exists — so the panel never renders today. Kept intact rather
     * than removed; whoever mounts it must localise the English labels below.
     */
    createCollabStatusPanel(locationIndex) {
        const panel = document.createElement('div');
        panel.className = 'collab-status-panel';
        panel.id = 'collab-status-panel';
        panel.style.cssText = 'background: #EDF1F5; border-radius: 8px; padding: 12px; margin-top: 12px;';

        // Existing team sharing status row
        let sharingRow = `
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                <span style="font-size: 0.85em; color: #3E4A57;">Team sharing:</span>
                <div style="display: flex; gap: 6px;">
                    ${this.teamRoles.map(role => {
                        const key = `${locationIndex}_exclusive_${role}`;
                        const isShared = this.sharedInfo[key] || (role !== this.currentRole);
                        const isCurrentRole = role === this.currentRole;
                        const bgColor = isShared ? '#C9E7D2' : (isCurrentRole ? '#F0E4C8' : '#D0D7DE');
                        const textColor = isShared ? '#1B5E3C' : (isCurrentRole ? '#8A5210' : '#3E4A57');
                        return `
                            <span style="
                                display: inline-flex;
                                align-items: center;
                                gap: 4px;
                                padding: 4px 8px;
                                background: ${bgColor};
                                color: ${textColor};
                                border-radius: 6px;
                                font-size: 0.8em;
                            ">
                                ${this.getRoleIcon(role)}
                                ${isCurrentRole ? '<strong>you</strong>' : ''}
                                ${isShared ? '✓' : ''}
                            </span>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        // Rashomon perspective status row (ONLY for AR_ASYMMETRIC — not shown in Symmetric)
        let perspectiveRow = '';
        if (window.ConditionSystem && window.ConditionSystem.isAsymmetric() &&
            window.RashomonNarrative && window.RashomonNarrative.isActive()) {
            const completeness = window.RashomonNarrative.getStoryCompleteness();
            const timeframeLabels = {
                navigator: { en: 'Morning', el: 'Πρωί' },
                narrator: { en: 'Midday', el: 'Μεσημέρι' },
                recorder: { en: 'Afternoon', el: 'Απόγευμα' },
                critic: { en: 'Review', el: 'Αξιολόγηση' }
            };
            const lang = this._getLanguage();

            perspectiveRow = `
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid #D0D7DE;">
                    <span style="font-size: 0.85em; color: #333F66;">Perspectives:</span>
                    <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                        ${this.teamRoles.map(role => {
                            const isShared = completeness.sharedRoles.includes(role);
                            const label = (timeframeLabels[role] && timeframeLabels[role][lang]) || timeframeLabels[role].en;
                            return `<span style="
                                display: inline-flex;
                                align-items: center;
                                gap: 3px;
                                padding: 3px 7px;
                                background: ${isShared ? '#E2E7F5' : '#EDF1F5'};
                                color: ${isShared ? '#333F66' : '#57626E'};
                                border-radius: 6px;
                                font-size: 0.75em;
                                border: 1px solid ${isShared ? '#C9D2E8' : '#D0D7DE'};
                            ">${this.getRoleIcon(role)} ${label} ${isShared ? '✓' : '?'}</span>`;
                        }).join('')}
                    </div>
                </div>
            `;
        }

        panel.innerHTML = sharingRow + perspectiveRow;

        return panel;
    }

    updateCollabStatusPanel(locationIndex) {
        const panel = document.getElementById('collab-status-panel');
        if (panel) {
            const newPanel = this.createCollabStatusPanel(locationIndex);
            panel.replaceWith(newPanel);
        }
    }

    getRoleIcon(role) {
        const icons = {
            navigator: '<span class="micon micon-compass" aria-hidden="true"></span>',
            narrator: '<span class="micon micon-mic" aria-hidden="true"></span>',
            recorder: '<span class="micon micon-square-pen" aria-hidden="true"></span>',
            critic: '<span class="micon micon-search" aria-hidden="true"></span>'
        };
        return icons[role] || '<span class="micon micon-user-round" aria-hidden="true"></span>';
    }

    // NOTE: the "Collaborative Writing – Turn Taking" panel
    // (createTurnTakingPanel) was removed — it repeated what the role gate
    // already says and added cognitive load without pedagogical value. The
    // turn-taking ANALYTICS below are independent of that panel: their DOM
    // updates (#typing-indicator / #turn-history) null-guard and no-op, while
    // the CASES tracking keeps firing.

    /**
     * Track typing activity for turn-taking
     */
    trackTypingActivity(role, textLength) {
        const now = Date.now();

        // Clear existing timeout
        if (this.typingTimeout) {
            clearTimeout(this.typingTimeout);
        }

        // Show typing indicator
        const indicator = document.getElementById('typing-indicator');
        const roleSpan = document.getElementById('typing-role');
        if (indicator && roleSpan) {
            indicator.classList.add('active');
            roleSpan.textContent = this._getLanguage() === 'el' ? `${role} πληκτρολογεί…` : `${role} is typing...`;
        }

        // The typing handler is bound to the textarea's `input` event, so it
        // runs on EVERY KEYSTROKE. recordTurn was already throttled to one
        // turn per 5s; the CASES call below was not, so a single sentence
        // produced dozens of persisted `collaborative_contribution` events,
        // each inflating contributionCount and wordsContributed by another
        // full count of the whole textarea.
        //
        // Both now share the one guard. The 5s window is the existing
        // definition of a "turn" in collaboration-ui.js — reusing it keeps the two
        // measures describing the same thing rather than introducing a second
        // cadence that would have to be explained.
        const isNewTurn = !this.lastTypingTime || (now - this.lastTypingTime > 5000);
        if (isNewTurn) {
            this.recordTurn(role, 'typing');
        }

        this.lastTypingTime = now;

        // Hide indicator after pause
        this.typingTimeout = setTimeout(() => {
            if (indicator) {
                indicator.classList.remove('active');
            }
        }, 2000);

        // Track in CASES — once per turn, not once per keystroke.
        // `textLength` is misnamed: app.js passes textarea.value, a STRING, so
        // the word count below is correct as written. Left alone deliberately —
        // renaming the parameter is a separate, wider change and the value is
        // right.
        if (isNewTurn && window.CASES) {
            window.CASES.trackCollaborativeContribution(role, 'typing', {
                wordCount: textLength.toString().split(/\s+/).filter(w => w).length,
                // Which station. calculateTurnBalance is per-location and
                // filters on data.locationIndex, so a turn without one is
                // invisible to it however many turn types the list names.
                // Measured on the emulator: three typing turns recorded with
                // their role, turn_balance at that station still 0. Every
                // other contribution event in the study carries a locationIndex.
                locationIndex: (window.app && typeof window.app.currentLocationIndex === 'number')
                    ? window.app.currentLocationIndex : undefined
            });
        }
    }

    /**
     * Record a contribution turn
     */
    recordTurn(role, action) {
        const turn = {
            role,
            action,
            timestamp: Date.now()
        };
        this.writingTurns.push(turn);

        // Update turn history display
        const history = document.getElementById('turn-history');
        if (history) {
            const chip = document.createElement('span');
            chip.className = `turn-chip ${role}`;
            chip.textContent = action;
            history.appendChild(chip);

            // Keep only last 10 turns visible
            while (history.children.length > 10) {
                history.removeChild(history.firstChild);
            }
        }
    }


    /**
     * Create integration validation feedback display.
     *
     * Labelled for what it measures: the headline of a report graded against its answer key reads
     * "Report check: 3 of 5 checked answers match", not "More Collaboration
     * Needed", which blamed teamwork for wrong answers; a low score shows in
     * a neutral colour; and `extra.blanks`, when the caller passes them,
     * lists each checked blank as matching, not matching or empty. A wrong or empty blank
     * shows one answer that matches, in English as the report is written,
     * and when the percentage is not the count itself, one line says what
     * else it mixes in. The score, the grading and what is stored are
     * unchanged.
     *
     * @param {object} validationResult  CASES.validateInfoIntegration's result
     * @param {object} [extra]
     *   .mode    the submitted input surface (textarea gets a receipt)
     *   .blanks  Array<{ label, value, status: 'correct'|'wrong'|'empty', expected }>,
     *            the checked blanks in form order (app.js _checkedBlanks)
     */
    createIntegrationFeedback(validationResult, extra) {
        // missingElements is intentionally not destructured: it fed only the
        // removed "Next steps" block. It stays on validationResult for the
        // stored submission and the teacher-facing views.
        const { score, feedback } = validationResult;
        // The feedback panel is not hardcoded English: the app honours
        // an EN/EL toggle (and the same phrases are localised in
        // createCollaborationHealthBar), so a Greek team gets Greek feedback on
        // their report. Localise via the same _getLanguage() the rest of
        // collaboration-ui.js uses.
        const lang = this._getLanguage();
        const el = lang === 'el';
        // Resolve grading copy from the shared i18n map (login-i18n.js keys)
        // using the panel's OWN language, with inline fallbacks so the panel
        // still renders if the map is not loaded.
        const t = (key, fallbackEn, fallbackEl) => {
            const entry = window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key];
            if (entry) return entry[lang] ?? entry.en;
            return el ? fallbackEl : fallbackEn;
        };

        const container = document.createElement('div');
        container.className = 'integration-feedback';
        container.id = 'integration-feedback';
        const esc = (s) => MV.html.escape(s, { quote: false, apostrophe: false });

        // A role-information match cannot judge free writing, nor the blanks
        // of a teacher's own story, which has no answer key. Leave the
        // validation result intact and keep the entire verdict off the receipt.
        if (extra?.mode === 'textarea' || extra?.noAnswerKey === true) {
            container.innerHTML = `
                <div class="integration-details">
                    <div class="integration-headline" style="font-weight: 600; font-size: 1.1em;" data-i18n="writing.open.received">${esc(t('writing.open.received', 'Response submitted', 'Η απάντηση υποβλήθηκε'))}</div>
                    <div data-i18n="writing.open.scope">${esc(t('writing.open.scope',
                        'Your teacher will assess how well your writing meets the task.',
                        'Ο/Η εκπαιδευτικός σου θα αξιολογήσει πόσο καλά ανταποκρίνεται το κείμενό σου στο ζητούμενο.'))}</div>
                </div>`;
            return container;
        }

        // Honest header tiers. The old copy congratulated any score ≥ 0.5
        // ("Good Teamwork!") — including junk that only scored on presence.
        // Tiers: ≥ 0.8 strong · ≥ 0.5 mixed · < 0.5 low · `unvalidated`
        // (nothing could be checked) gets a neutral header, never applause.
        const unvalidated = !!validationResult.unvalidated;
        const tier = unvalidated ? 'unvalidated'
            : score >= 0.8 ? 'strong'
            : score >= 0.5 ? 'mixed'
            : 'low';
        // Low is neutral grey, not red: the report is sent and the number
        // counts matches; it is not an alarm.
        const scoreClass = tier === 'strong' ? 'high' : tier === 'mixed' ? 'medium' : tier === 'unvalidated' ? 'medium' : 'neutral';
        const scorePercent = Math.round(score * 100);

        // Honest attribution of the deduction: when every checked (factual)
        // blank matched and the points came off role-integration only, saying
        // "several items need another look" directly above "Checked answers:
        // N of N match" blames answers that were all correct. Use the
        // role-integration header/subline instead (answers-graded path only —
        // the breakdown is present exactly when blanks were checked).
        const bd = validationResult.breakdown || null;
        const allFactualCorrect = !!(bd && bd.factualTotal > 0 && bd.factualCorrect === bd.factualTotal);
        const integrationShortfall = !!(bd && bd.integrationTotal > (bd.integrationMatched || 0));
        const roleMixDeduction = !unvalidated && tier !== 'strong' && allFactualCorrect && integrationShortfall;

        const tierHeadline = roleMixDeduction
            ? t('grading.header-allmatch', 'Report check: all checked answers match', 'Έλεγχος αναφοράς: όλες οι ελεγμένες απαντήσεις ταιριάζουν')
            : tier === 'strong'
            ? t('grading.header-strong', 'Report check: most answers match', 'Έλεγχος αναφοράς: οι περισσότερες απαντήσεις ταιριάζουν')
            : tier === 'mixed'
                ? t('grading.header-mixed', 'Report check: some answers match', 'Έλεγχος αναφοράς: μερικές απαντήσεις ταιριάζουν')
                : tier === 'unvalidated'
                    ? t('grading.header-unvalidated', 'Report sent: not checked automatically', 'Η αναφορά στάλθηκε: δεν ελέγχθηκε αυτόματα')
                    : t('grading.header-low', 'Report check: few answers match', 'Έλεγχος αναφοράς: λίγες απαντήσεις ταιριάζουν');
        const tierSubline = roleMixDeduction
            ? t('grading.sub-allmatch', "Every checked answer matches the scene evidence — the report just uses little of your teammates' information.", 'Κάθε ελεγμένη απάντηση ταιριάζει με τα στοιχεία της σκηνής — η αναφορά όμως αξιοποιεί λίγες από τις πληροφορίες των συμπαικτών σου.')
            : tier === 'strong'
            ? t('grading.sub-strong', "Most checked answers match the scene evidence, and the report uses the team's shared information.", 'Οι περισσότερες ελεγμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής και η αναφορά αξιοποιεί τις κοινές πληροφορίες της ομάδας.')
            : tier === 'mixed'
                ? t('grading.sub-mixed', 'Some answers match the scene evidence; several others could not be confirmed.', 'Ορισμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής· αρκετές άλλες δεν επιβεβαιώθηκαν.')
                : tier === 'unvalidated'
                    ? t('grading.sub-unvalidated', 'The response could not be checked automatically. Your teacher will review it.', 'Αυτή η απάντηση δεν ήταν δυνατό να ελεγχθεί αυτόματα. Ο εκπαιδευτικός σου θα την αξιολογήσει.')
                    : t('grading.sub-low', 'Few answers could be confirmed against the scene evidence.', 'Λίγες απαντήσεις επιβεβαιώθηκαν από τα στοιχεία της σκηνής.');

        // A report graded against its answer key says how many checked
        // answers matched, in so many words; the blanks with no fixed answer
        // go to the teacher, and the line under the headline says how many.
        const counted = !unvalidated && !!(bd && bd.factualTotal > 0);
        const headline = counted
            ? t('grading.check-count', 'Report check: {matched} of {total} checked answers match',
                'Έλεγχος αναφοράς: {matched} από {total} ελεγμένες απαντήσεις ταιριάζουν')
                .replace('{matched}', String(bd.factualCorrect)).replace('{total}', String(bd.factualTotal))
            : tierHeadline;
        let subline = tierSubline;
        if (counted) {
            const parts = [];
            if (roleMixDeduction) parts.push(tierSubline);
            const open = Number(bd.openTotal) || 0;
            if (open === 1) {
                parts.push(t('grading.check-open-one', '1 more answer goes to your teacher.', 'Άλλη 1 απάντηση πηγαίνει στον εκπαιδευτικό σου.'));
            } else if (open > 1) {
                parts.push(t('grading.check-open', '{n} more answers go to your teacher.', 'Άλλες {n} απαντήσεις πηγαίνουν στον εκπαιδευτικό σου.')
                    .replace('{n}', String(open)));
            }
            subline = parts.length ? parts.join(' ') : tierSubline;
        }
        // "41%" beside "2 of 3 match" (p3), "26%" beside "2 of 5" (p6): the
        // score weighs the checked answers most and mixes in how full the
        // other answers are and how much of the teammates' information the
        // report uses (cases-framework.js _validateStructuredWithAnswers).
        // When the percentage is not the count itself, one line says so.
        let scoreHow = '';
        if (counted && scorePercent !== Math.round((bd.factualCorrect / bd.factualTotal) * 100)) {
            const withOpen = (Number(bd.openTotal) || 0) > 0;
            const withTeam = (Number(bd.integrationTotal) || 0) > 0;
            const how = withOpen && withTeam
                ? t('result.score-how', "The {score}% mixes the checked answers (most of it) with how full your other answers are and how much of your teammates' information the report uses.",
                    'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσο πλήρεις είναι οι άλλες απαντήσεις σου και πόσες πληροφορίες των συμπαικτών σου χρησιμοποιεί η αναφορά.')
                : withOpen
                    ? t('result.score-how-open', 'The {score}% mixes the checked answers (most of it) with how full your other answers are.',
                        'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσο πλήρεις είναι οι άλλες απαντήσεις σου.')
                    : withTeam
                        ? t('result.score-how-team', "The {score}% mixes the checked answers (most of it) with how much of your teammates' information the report uses.",
                            'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσες πληροφορίες των συμπαικτών σου χρησιμοποιεί η αναφορά.')
                        : '';
            scoreHow = how.replace('{score}', String(scorePercent));
        }

        // The Next-steps remediation block was removed outright (by
        // design: it only makes sense if resubmission is possible, and it
        // isn't). What remains is a SUMMARY of a final submission.
        //
        // Role-less 'missing' items are the guard-path explanations
        // ("Response is too short…", empty template, …) — the panel's only
        // stated reason for a 0% — so they stay. 'recheck' items and
        // role-attributed 'missing' items were the removed block's input and
        // are deliberately not shown; cases-framework.js still emits them so
        // the stored submission keeps the full detail for the teacher.
        // On a counted report the headline already says "3 of 5", and the
        // open blanks are counted under it, so the auto-check's own lines
        // ("Auto-check: …", "The open sections … need fuller answers", which
        // a fill-in slip does not have: p3) are not repeated.
        const generalItems = (feedback || []).filter((item) => item.type !== 'recheck' && !(item.type === 'missing' && item.role)
            && !(counted && (item.element === 'checked_answers' || item.type === 'partial')));
        // Each checked blank, matching, not matching or empty: the student's
        // own words beside a mismatch, and beside a mismatch or an empty
        // blank one answer that matches, in English.
        const blanks = (counted && extra && Array.isArray(extra.blanks)) ? extra.blanks : [];
        const reportText = text => el && /[A-Za-z]/.test(text) && !/[Ͱ-Ͽἀ-῿]/.test(text)
            ? `<span lang="en">${esc(text)}</span>` : esc(text);
        const blankRow = (b) => {
            const status = b && b.status === 'correct' ? 'right' : b && b.status === 'wrong' ? 'wrong' : 'empty';
            const mark = status === 'right' ? '✓' : status === 'wrong' ? '✗' : '–';
            const words = status === 'right'
                ? t('grading.blank-right', 'matches', 'ταιριάζει')
                : status === 'wrong'
                    ? t('grading.blank-wrong', 'does not match the scene', 'δεν ταιριάζει με τη σκηνή')
                    : t('grading.blank-empty', 'left empty', 'έμεινε κενό');
            const value = String((b && b.value) || '').trim();
            const shown = value.length > 60 ? value.slice(0, 57) + '…' : value;
            const answer = status === 'right' ? '' : String((b && b.expected) || '').trim();
            return `<li class="blank-${status}"><span class="blank-mark" aria-hidden="true">${mark}</span>`
                + `<span class="blank-text"><span class="blank-label">${reportText((b && b.label) || '')}</span>`
                + `<span class="blank-verdict">`
                + (status === 'wrong' && shown ? `<span class="blank-value">“${reportText(shown)}”</span>` : '')
                + `<span class="blank-status">${esc(words)}</span></span>`
                + (answer ? `<span class="blank-expected">${esc(t('result.blank-expected', 'A matching answer: “{answer}”', 'Μια απάντηση που ταιριάζει: «{answer}»')).replace('{answer}', () => reportText(answer))}</span>` : '')
                + `</span></li>`;
        };
        const blanksHTML = blanks.length
            ? `<div class="integration-blanks"><div class="integration-blanks-title">${esc(t('grading.blanks-title', 'Checked answers', 'Ελεγμένες απαντήσεις'))}</div>`
                + `<ul>${blanks.map(blankRow).join('')}</ul></div>`
            : '';

        container.innerHTML = `
            <div class="integration-score">
                <div class="score-circle ${scoreClass}">${scorePercent}%</div>
                <div class="integration-details">
                    <div class="integration-headline" style="font-weight: 600; font-size: 1.1em;">
                        ${esc(headline)}
                    </div>
                    <div style="font-size: 0.9em; color: #3E4A57;">
                        ${esc(subline)}
                    </div>
                    ${scoreHow ? `<div class="integration-score-how">${esc(scoreHow)}</div>` : ''}
                </div>
            </div>
            ${blanksHTML}
            <div class="integration-items">
                ${generalItems.map(item => `
                    <div class="integration-item ${item.type}">
                        <span>${item.type === 'success' ? '<span class="micon micon-circle-check" aria-hidden="true"></span>' : '<span class="micon micon-triangle-alert" aria-hidden="true"></span>'}</span>
                        <span>${esc(item.message)}</span>
                    </div>
                `).join('')}
            </div>
        `;

        return container;
    }


    // ==========================================
    // RASHOMON PERSPECTIVE SHARING UI
    // ==========================================

    createTimelineAssemblyPanel(assembledTimeline) {
        const lang = this._getLanguage();
        const panel = document.createElement('div');
        panel.className = 'rashomon-timeline-assembly-panel';
        panel.id = 'rashomon-timeline-assembly';

        // Timeline assembly is ONLY for AR_ASYMMETRIC condition
        if (!window.ConditionSystem || !window.ConditionSystem.shouldShowTimelineAssembly()) {
            return panel;
        }

        if (!assembledTimeline) {
            panel.innerHTML = '<div style="padding: 12px; color: #3E4A57;">No timeline data.</div>';
            return panel;
        }

        const completeness = assembledTimeline.completeness || 0;
        const timeline = assembledTimeline.timeline || [];
        const missingRoles = assembledTimeline.missingRoles || [];

        const roleOrder = ['navigator', 'narrator', 'recorder', 'critic'];
        const sharedRoleSet = new Set(timeline.map(t => t.role));

        const roleColorMap = {
            navigator: { bg: '#E7F1E3', border: '#1F7A4D', accent: '#1F7A4D' },
            narrator: { bg: '#F0EBDD', border: '#A05F12', accent: '#A05F12' },
            recorder: { bg: '#E4EEF3', border: '#11657D', accent: '#121A24' },
            critic: { bg: '#EEF1F8', border: '#4E5F94', accent: '#9333ea' }
        };

        const roleLabels = {
            en: { navigator: 'Navigator', narrator: 'Narrator', recorder: 'Recorder', critic: 'Critic' },
            el: { navigator: 'Πλοηγός', narrator: 'Αφηγητής', recorder: 'Καταγραφέας', critic: 'Κριτικός' }
        };
        const labels = roleLabels[lang] || roleLabels.en;

        const isComplete = completeness >= 100;
        const progressColor = completeness >= 75 ? '#1F7A4D' : completeness >= 50 ? '#A05F12' : '#A8612C';

        const headerText = lang === 'el'
            ? `Η ιστορία: ${completeness}% (${timeline.length} από 4 κομμάτια)`
            : `Story Completeness: ${completeness}% (${timeline.length}/4 perspectives)`;

        const celebrationText = lang === 'el'
            ? 'Έχουμε όλη την ιστορία!'
            : 'Full Story Assembled!';

        // Build timeline cards
        let cardsHTML = roleOrder.map(role => {
            const shared = sharedRoleSet.has(role);
            const entry = timeline.find(t => t.role === role);
            const colors = roleColorMap[role] || roleColorMap.navigator;

            if (shared && entry) {
                // The role and a tick, as on the Story Timeline in app.js
                // (renderTimelineAssembly). The card printed the shared
                // perspective's timeframe and key detail, which are the
                // sharer's private evidence, on every teammate's screen.
                return `
                    <div class="rashomon-timeline-card" style="
                        flex: 1; min-width: 120px; padding: 10px; border-radius: 6px;
                        background: ${colors.bg}; border: 2px solid ${colors.border};
                        animation: rashomon-card-slide-in 0.4s ease;
                    ">
                        <div style="font-size: 1.1em; margin-bottom: 4px;">${this.getRoleIcon(role)}</div>
                        <div style="font-size: max(0.75rem, 0.7em); font-weight: 700; color: ${colors.accent}; text-transform: uppercase;">${labels[role]}</div>
                        <div style="font-size: max(0.75rem, 0.72em); color: ${colors.accent}; margin-top: 4px; font-weight: 700;">✓</div>
                    </div>
                `;
            }

            // Locked placeholder
            const missingText = lang === 'el'
                ? `${labels[role]} δεν κοινοποίησε ακόμα`
                : `${labels[role]} hasn\u2019t shared yet`;
            return `
                <div class="rashomon-timeline-card rashomon-locked" style="
                    flex: 1; min-width: 120px; padding: 10px; border-radius: 6px;
                    background: #F7F9FB; border: 2px dashed #cbd5e1; opacity: 0.7;
                    display: flex; flex-direction: column; align-items: center; justify-content: center;
                ">
                    <div style="font-size: 1.3em; margin-bottom: 4px; color: #8A95A1;"><span class="micon micon-lock" aria-hidden="true"></span></div>
                    <div style="font-size: max(0.75rem, 0.7em); color: #57626E; text-align: center;">${missingText}</div>
                </div>
            `;
        }).join('');

        panel.innerHTML = `
            <div style="background: white; border-radius: 6px; padding: 14px; border: 1px solid #D0D7DE;">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
                    <span style="font-size: 0.8em; font-weight: 700; color: #1E2936;">${headerText}</span>
                    ${isComplete ? `<span style="font-size: 0.8em; font-weight: 700; color: #1F7A4D;">${celebrationText}</span>` : ''}
                </div>
                <div style="height: 6px; background: #D0D7DE; border-radius: 3px; overflow: hidden; margin-bottom: 12px;">
                    <div style="height: 100%; width: ${completeness}%; background: ${progressColor}; border-radius: 3px; transition: width 0.5s ease;"></div>
                </div>
                <div style="display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px;">
                    ${cardsHTML}
                </div>
            </div>
        `;

        return panel;
    }

    // ==========================================
    // STORY COMPLETENESS INDICATOR
    // ==========================================

    /**
     * Update story completeness progress indicator.
     *
     * @param {object} data - From RashomonNarrative.getStoryCompleteness(): { percentage, sharedRoles, missingRoles, isComplete }
     * @returns {HTMLElement} The completeness indicator element
     */
    updateStoryCompleteness(data) {
        const lang = this._getLanguage();
        const container = document.createElement('div');
        container.className = 'rashomon-story-completeness';
        container.id = 'rashomon-story-completeness';

        // Story completeness indicator is ONLY for AR_ASYMMETRIC condition
        if (!window.ConditionSystem || !window.ConditionSystem.shouldShowTimelineAssembly()) {
            return container;
        }

        if (!data) {
            return container;
        }

        const pct = data.percentage || 0;
        const isComplete = data.isComplete || false;
        const missingRoles = data.missingRoles || [];

        const roleLabels = {
            en: { navigator: 'Navigator', narrator: 'Narrator', recorder: 'Recorder', critic: 'Critic' },
            el: { navigator: 'Πλοηγός', narrator: 'Αφηγητής', recorder: 'Καταγραφέας', critic: 'Κριτικός' }
        };
        const labels = roleLabels[lang] || roleLabels.en;
        const color = pct >= 75 ? '#1F7A4D' : pct >= 50 ? '#A05F12' : '#ea580c';

        let promptText = '';
        if (isComplete) {
            promptText = lang === 'el'
                ? 'Ειπώθηκαν όλα τα κομμάτια — η ομάδα είναι έτοιμη να γράψει!'
                : 'All perspectives shared — ready to write!';
        } else if (missingRoles.length > 0) {
            const missingNames = missingRoles.map(r => `${this.getRoleIcon(r)} ${labels[r]}`).join(', ');
            promptText = lang === 'el'
                ? `Ρώτα τι λέει το κομμάτι τους: ${missingNames}`
                : `Ask ${missingNames} about their perspective`;
        }

        container.innerHTML = `
            <div style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: ${isComplete ? '#E7F1E3' : '#F0EBDD'}; border-radius: 6px; border: 1px solid ${isComplete ? '#bbf7d0' : '#EBD9A8'};">
                <div style="
                    width: 40px; height: 40px; border-radius: 50%;
                    display: flex; align-items: center; justify-content: center;
                    font-size: 0.85em; font-weight: 700; color: white;
                    background: ${color};
                ">${pct}%</div>
                <div style="flex: 1;">
                    <div style="font-size: 0.8em; font-weight: 600; color: #3E4A57;">
                        ${isComplete ? '<span class="micon micon-circle-check" aria-hidden="true"></span>' : '<span class="micon micon-book-open" aria-hidden="true"></span>'} ${promptText}
                    </div>
                </div>
            </div>
        `;

        return container;
    }

    // ==========================================
    // COLLABORATION HEALTH INDICATOR
    // ==========================================

    /**
     * Create a non-intrusive health indicator bar for collaboration health.
     * Updates via 'living-story-update' events.
     *
     * @param {object} healthData - From LivingStory.calculateHealth(): { overall, breakdown, trend }
     * @returns {HTMLElement} The health indicator element
     */
    createHealthIndicator(healthData) {
        const lang = this._getLanguage();
        const container = document.createElement('div');
        container.className = 'living-story-health-indicator';
        container.id = 'living-story-health-indicator';

        // Living Story health indicator is ONLY for AR_ASYMMETRIC condition
        if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) {
            return container;
        }

        if (!healthData) {
            return container;
        }

        const score = healthData.overall || 0;
        const trend = healthData.trend || 'stable';
        const breakdown = healthData.breakdown || {};

        let barColor, statusText, trendIcon;

        if (score >= 80) {
            barColor = '#1F7A4D';
            statusText = lang === 'el' ? 'Εξαιρετική Συνεργασία' : 'Excellent Collaboration';
            trendIcon = '<span style="color:#1F7A4D">●</span>';
        } else if (score >= 50) {
            barColor = '#A05F12';
            statusText = lang === 'el' ? 'Καλή Συνεργασία' : 'Good Collaboration';
            trendIcon = '<span style="color:#A05F12">●</span>';
        } else if (score >= 20) {
            barColor = '#A8612C';
            statusText = lang === 'el' ? 'Χρειάζεται Βελτίωση' : 'Needs Improvement';
            trendIcon = '<span style="color:#A8612C">●</span>';
        } else {
            barColor = '#B3261E';
            statusText = lang === 'el' ? 'Χρειάζεται Βοήθεια' : 'Needs Help';
            trendIcon = '<span style="color:#B3261E">●</span>';
        }

        const trendArrow = trend === 'improving' ? '↑' : trend === 'declining' ? '↓' : '→';

        // Build breakdown tooltip items
        const metricLabels = {
            en: {
                participationBalance: 'Participation',
                infoSharingProgress: 'Info Sharing',
                negotiationActivity: 'Discussion',
                integrationQuality: 'Integration',
                timeOnTask: 'Engagement'
            },
            el: {
                participationBalance: 'Συμμετοχή',
                infoSharingProgress: 'Κοινοποίηση',
                negotiationActivity: 'Συζήτηση',
                integrationQuality: 'Ενσωμάτωση',
                timeOnTask: 'Δέσμευση'
            }
        };
        const mLabels = metricLabels[lang] || metricLabels.en;

        const breakdownHTML = Object.keys(breakdown).map(key => {
            const val = breakdown[key] || 0;
            const label = mLabels[key] || key;
            return `<div style="display: flex; justify-content: space-between; font-size: max(0.75rem, 0.7em); color: #5B6573; padding: 1px 0;">
                <span>${label}</span><span>${val}%</span>
            </div>`;
        }).join('');

        container.innerHTML = `
            <div class="living-story-health-bar" style="
                padding: 8px 12px; background: #F7F9FB; border-radius: 8px;
                border: 1px solid #D0D7DE; position: relative;
            ">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px;">
                    <span style="font-size: 0.75em; font-weight: 600; color: #475569;">
                        ${trendIcon} ${statusText} <span style="font-size: 0.9em;">${trendArrow}</span>
                    </span>
                    <span style="font-size: 0.75em; font-weight: 700; color: ${barColor};">${score}%</span>
                </div>
                <div style="height: 5px; background: #D0D7DE; border-radius: 3px; overflow: hidden;">
                    <div style="height: 100%; width: ${score}%; background: ${barColor}; border-radius: 3px; transition: width 0.5s ease;"></div>
                </div>
                <div class="living-story-health-breakdown" style="margin-top: 6px; display: none;">
                    ${breakdownHTML}
                </div>
            </div>
        `;

        // Toggle breakdown on click
        const bar = container.querySelector('.living-story-health-bar');
        if (bar) {
            bar.style.cursor = 'pointer';
            bar.addEventListener('click', () => {
                const bd = container.querySelector('.living-story-health-breakdown');
                if (bd) {
                    bd.style.display = bd.style.display === 'none' ? 'block' : 'none';
                }
            });
        }

        return container;
    }

    // ==========================================
    // NUDGE DISPLAY
    // ==========================================

    /**
     * Display a Living Story nudge, or a teacher's hint, as a non-modal notice.
     *
     * One layer at a time: the notice stands in the page, under the active
     * screen's header, and pushes the page down while it shows (never fixed over
     * the station's header and its back button, the lesson clock or the language switch).
     * A notice that arrives while the student is further down the page is
     * scrolled into view, unless `opts.onlyInView` asks for it to be shown
     * only where the student is already looking: then it is not shown at all
     * and the call returns false, so the caller does not count it as
     * delivered (the AR view's rule for its own nudge, PR #12).
     *
     * `opts.follow` (a teacher's message): the notice goes along when the
     * screen changes, see carryNotice.
     *
     * @param {string} nudgeText - The nudge message to display
     * @param {string} type - Type: 'encouragement', 'suggestion', 'concern', 'intervention'
     * @param {{onlyInView?: boolean, follow?: boolean}} [opts]
     * @returns {boolean} whether the notice was shown
     */
    showNudge(nudgeText, type, opts) {
        const typeStyles = {
            encouragement: { bg: '#E7F1E3', border: '#1F7A4D', color: '#1F4A36', icon: '<span class="micon micon-star" aria-hidden="true"></span>' },
            suggestion: { bg: '#E4EEF3', border: '#11657D', color: '#1F4A55', icon: '<span class="micon micon-lightbulb" aria-hidden="true"></span>' },
            concern: { bg: '#F5EDDC', border: '#A8612C', color: '#73430C', icon: '<span class="micon micon-triangle-alert" aria-hidden="true"></span>' },
            intervention: { bg: '#FBF1F0', border: '#B3261E', color: '#96201A', icon: '<span class="micon micon-triangle-alert" aria-hidden="true"></span>' }
        };
        const style = typeStyles[type] || typeStyles.suggestion;
        // Teacher-typed hint/broadcast text (dashboard message box) arrives
        // here as a plain string and is concatenated into innerHTML below,
        // so it is escaped the way createIntegrationFeedback escapes its text.
        // MV.html.escape, & < > only, as it always has been.
        const esc = (s) => MV.html.escape(s, { quote: false, apostrophe: false });

        const { banner } = this._noticePlace();
        // A change in the page above what the student is reading leaves it
        // where it is (window.mvKeepView, js/ui-dialogs.js).
        const keep = (change) => (typeof window.mvKeepView === 'function' ? window.mvKeepView(change) : change());
        if (opts && opts.onlyInView && banner && typeof banner.getBoundingClientRect === 'function'
            && banner.getBoundingClientRect().bottom < 0) {
            // The student has scrolled past the header: the place is out of
            // sight, and a notice there would go unseen.
            return false;
        }

        // Remove existing nudge if present
        const existing = document.getElementById('living-story-nudge-notification');
        if (existing) {
            keep(() => existing.remove());
        }

        const nudge = document.createElement('div');
        nudge.id = 'living-story-nudge-notification';
        nudge.className = 'living-story-nudge';
        // Announce it. showNudge() draws every teacher-sent hint and
        // every coaching nudge, and it drew them as a bare div: a blind student
        // got nothing, while the encouragement and suggestion types removed
        // themselves after 8 seconds. app.js `_showTeacherHint` prefers
        // showNudge() and only falls back to its own toast when CollabUI is
        // absent — and that fallback already sets role='status', so the
        // intent was settled; the path actually taken on index.html never got
        // it. The research log marks the coaching delivered either way, so an
        // unannounced nudge became a delivered intervention in the dataset.
        // concern and intervention interrupt; the gentler two wait their turn.
        const urgent = (type === 'concern' || type === 'intervention');
        nudge.setAttribute('role', urgent ? 'alert' : 'status');
        nudge.setAttribute('aria-live', urgent ? 'assertive' : 'polite');
        nudge.setAttribute('aria-atomic', 'true');
        nudge.style.cssText = `
            position: relative; margin: 0 0 15px; padding: 12px 16px;
            background: ${style.bg}; border: 2px solid ${style.border};
            border-radius: 6px;
            animation: rashomon-nudge-slide-in 0.3s ease;
            display: flex; align-items: flex-start; gap: 10px;
        `;

        nudge.innerHTML = `
            <span style="font-size: 1.2em; flex-shrink: 0;">${style.icon}</span>
            <div style="flex: 1; min-width: 0;">
                <div style="font-size: 0.85em; color: ${style.color}; overflow-wrap: anywhere; white-space: pre-line; line-height: 1.5; text-align: justify;">${esc(nudgeText)}</div>
            </div>
            <button style="
                background: none; border: none; cursor: pointer; font-size: 1.1em;
                color: ${style.color}; opacity: 0.6; padding: 0; line-height: 1;
            " aria-label="${(window.LoginI18n && LoginI18n.getLanguage && LoginI18n.getLanguage() === 'el') ? 'Απόρριψη' : 'Dismiss'}">&times;</button>
        `;

        // Dismiss on close button
        const closeBtn = nudge.querySelector('button');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => keep(() => nudge.remove()));
        }

        // Auto-dismiss for positive types, stay for negative
        const autoDismiss = (type === 'encouragement' || type === 'suggestion');
        let leaving;
        const show = () => {
            this._placeNotice(nudge, keep);
            if (autoDismiss) {
                leaving = setTimeout(() => {
                    if (nudge.parentNode) {
                        nudge.style.animation = 'rashomon-nudge-slide-out 0.3s ease forwards';
                        setTimeout(() => keep(() => nudge.remove()), 300);
                    }
                }, 8000);
            }
        };
        show();
        if (opts && opts.follow) nudge.mvFollow = () => { clearTimeout(leaving); show(); };
        return true;
    }

    /**
     * Where a notice stands: right under the active screen's header (its
     * role="banner" row, or the top row of a screen without one), or at the
     * top of the screen when it has neither.
     * @private
     */
    _noticePlace() {
        const screen = document.querySelector('.screen.active');
        const banner = screen ? screen.querySelector(':scope > [role="banner"], :scope > .screen-topbar') : null;
        return { screen, banner };
    }

    /** @private */
    _placeNotice(nudge, keep) {
        const { screen, banner } = this._noticePlace();
        keep(() => {
            if (banner && typeof banner.insertAdjacentElement === 'function') {
                banner.insertAdjacentElement('afterend', nudge);
            } else if (screen && typeof screen.insertBefore === 'function') {
                screen.insertBefore(nudge, screen.firstChild);
            } else {
                document.body.appendChild(nudge);
            }
        });
        // Further down the page, the notice is brought into view.
        const viewH = (typeof window !== 'undefined' && window.innerHeight) || 0;
        if (typeof nudge.getBoundingClientRect === 'function' && typeof nudge.scrollIntoView === 'function') {
            const r = nudge.getBoundingClientRect();
            if (r.top < 0 || (viewH && r.bottom > viewH)) {
                const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
                nudge.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
            }
        }
    }

    /**
     * The screen has changed (app.js showScreen): a teacher's message that
     * stands on the one just left comes along, for its full time. One that
     * arrives while the page opens, as after the AR view, is drawn on a
     * screen that is left a moment later, and nobody would see it.
     */
    carryNotice() {
        const nudge = document.getElementById('living-story-nudge-notification');
        if (nudge && nudge.mvFollow && !nudge.closest('.screen.active')) nudge.mvFollow();
    }

    // ==========================================
    // RASHOMON EVENT LISTENERS
    // ==========================================

    /**
     * Bind event listeners for Rashomon and Living Story events.
     * @private
     */
    _bindRashomonEventListeners() {
        if (this._rashomonListenersBound) return;
        this._rashomonListenersBound = true;

        // Perspective shared → update timeline + status (ONLY for AR_ASYMMETRIC)
        document.addEventListener('perspective-shared', (e) => {
            // Timeline assembly and story completeness are Asymmetric-only features
            if (!window.ConditionSystem || !window.ConditionSystem.shouldShowTimelineAssembly()) {
                return;
            }

            // Update collab status panel if it exists
            if (document.getElementById('collab-status-panel')) {
                const locIdx = (e.detail && typeof e.detail.locationIndex === 'number')
                    ? e.detail.locationIndex : 0;
                this.updateCollabStatusPanel(locIdx);
            }

            // Update timeline assembly if it exists
            this._refreshTimelineAssembly();

            // Update story completeness if it exists
            this._refreshStoryCompleteness();
        });

        // Living Story health update → the collaboration-health readout
        // (ONLY for AR_ASYMMETRIC).
        //
        // The health handler used to be unreachable: it only ever REPLACED an
        // element with the id #living-story-health-indicator, and nothing
        // anywhere inserted the first one. It was left unwired deliberately —
        // "changing what the AR_ASYMMETRIC arm shows a student partway
        // through a running study changes the treatment" — and that question
        // was then settled for every deferred change at once: there is no live
        // study, the project is still building toward production. The handler
        // therefore finishes the feature properly: first update INSERTS,
        // after #role-actions on the AR screen — a stable element whose
        // children re-render but which itself persists — and later updates
        // replace in place.
        document.addEventListener('living-story-update', (e) => {
            if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) return;
            if (!e.detail) return;
            const newIndicator = this.createHealthIndicator({
                overall: e.detail.health,
                breakdown: e.detail.breakdown,
                trend: e.detail.trend
            });
            const indicator = document.getElementById('living-story-health-indicator');
            if (indicator) {
                indicator.replaceWith(newIndicator);
                return;
            }
            const host = document.getElementById('role-actions');
            if (host && typeof host.insertAdjacentElement === 'function') {
                host.insertAdjacentElement('afterend', newIndicator);
            }
        });

        // The readout speaks of the station on the page: at another one it waits
        // for that station's first figure, as at the start of the story.
        document.addEventListener('rashomon-location-changed', () => {
            document.getElementById('living-story-health-indicator')?.remove();
        });

        // Living Story nudge → show nudge notification (ONLY for AR_ASYMMETRIC)
        document.addEventListener('living-story-nudge', (e) => {
            if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) return;
            // "Share what you saw!" after the station's report was sent: the
            // sharing there is over. That
            // nudge is not shown then, so it is not logged as delivered.
            if (this._shareNudgeIsLate(e.detail && e.detail.nudge)) return;
            if (e.detail && e.detail.nudge) {
                // Shown only where the student is looking (it stands under the
                // header, never over the page): a student further down the
                // page is not interrupted, and the nudge is not delivered.
                const where = { onlyInView: true };
                const shown = this.showNudge(e.detail.nudge.text, e.detail.nudge.type, where);
                // Acknowledge it. LivingStory logs living_story_nudge
                // only for a dispatch a renderer took, so a page that does not
                // load collaboration-ui.js can no longer record a nudge nobody saw.
                if (shown !== false) e.detail.delivered = true;
            }
        });
    }

    /**
     * Is this the "share what you saw" nudge (LivingStory's
     * infoSharingProgress), arriving after the current station's report
     * was sent, from this device or a teammate's (app._reportSentHere)?
     * @private
     */
    _shareNudgeIsLate(nudge) {
        if (!nudge || nudge.metric !== 'infoSharingProgress') return false;
        try {
            const app = window.app;
            return !!(app && typeof app._reportSentHere === 'function' && app._reportSentHere());
        } catch (e) {
            return false;
        }
    }

    /**
     * Refresh the timeline assembly panel if it exists in the DOM.
     * @private
     */
    _refreshTimelineAssembly() {
        const existing = document.getElementById('rashomon-timeline-assembly');
        if (existing && window.RashomonNarrative && window.RashomonNarrative.isActive()) {
            const lang = this._getLanguage();
            const assembled = window.RashomonNarrative.assemblePerspectives(lang);
            const newPanel = this.createTimelineAssemblyPanel(assembled);
            existing.replaceWith(newPanel);
        }
    }

    /**
     * Refresh the story completeness indicator if it exists in the DOM.
     * @private
     */
    _refreshStoryCompleteness() {
        const existing = document.getElementById('rashomon-story-completeness');
        if (existing && window.RashomonNarrative && window.RashomonNarrative.isActive()) {
            const data = window.RashomonNarrative.getStoryCompleteness();
            const newEl = this.updateStoryCompleteness(data);
            existing.replaceWith(newEl);
        }
    }

    /**
     * Get current language from app context.
     * @private
     * @returns {string} 'en' or 'el'
     */
    _getLanguage() {
        if (window.app && window.app.currentLanguage) {
            return window.app.currentLanguage;
        }
        return 'en';
    }
}

// Create global instance
window.CollabUI = new CollaborationUI();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CollaborationUI;
}
