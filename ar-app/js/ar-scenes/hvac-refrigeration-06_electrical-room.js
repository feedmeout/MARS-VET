/**
 * AR scene config — HVAC & Refrigeration · Scenario 06 · Location 1 · Data Center Electrical Room.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * The SECOND MULTI-TEAM-CONVERGENCE scene (twin of Location 0, the server room): a
 * coordination/integration conflict, not an equipment fault. The chilled-water supply pipe
 * must cross the main electrical room, raising an IEC 60364 clearance conflict over the live
 * 2000 A switchgear. Every role sees that shared central conflict plus exactly ONE exclusive
 * data point — the navigator's CFD duct-modification results, the narrator's budget-cap email,
 * the recorder's parallel-work schedule, or the critic's combined-solution PUE forecast. No
 * fault is `root`, so every role gets the "share with your team" nudge — the collaboration
 * here is assembling the split evidence into one decision both teams (and the Technical
 * Director) can sign off on.
 *
 * Anim mapping (physics-matched, all EXISTING primitives — the engine is NOT touched):
 *   • pipe_route_conflict      → electrical (water pipe over a LIVE 2000 A switchgear = arc/
 *                                shock hazard; bracketed box + arcs straddle pipe→switchgear)
 *   • duct_modification_results→ thermal    (live CFD heat-map on the neutralised duct monitor)
 *   • budget_cap_email         → mark       (a financial email → AR scan-reticle)
 *   • parallel_schedule        → mark       (a Gantt schedule document → AR scan-reticle)
 *   • hybrid_pue_projection    → mark       (the contractual PUE figure flagged with a readout)
 *
 * `gauge` was deliberately NOT used for the PUE forecast: it hard-flashes its destination value
 * red (`is-hot` at climb>=1), which would mislabel the in-target PUE 1.41 as an alarm. `mark`
 * flags the figure honestly.
 *
 * Anchors derived from the neutral target art (1200×800), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-06',
        locationId: 'electrical-room',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-06_electrical-room_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The live breaker matrix (centre) is the inspected switchgear, not a prop.
        keepClear: [
            { x: 90, y: 105, w: 220, h: 103 },   // HYBRID PUE PROJECTION panel
            { x: 510, y: 108, w: 180, h: 97 },   // TOTAL IT LOAD display (482 kW)
            { x: 850, y: 108, w: 250, h: 97 },   // PARALLEL SCHEDULE card
            { x: 390, y: 280, w: 420, h: 42 },   // MAIN SWITCHGEAR 2000 A label bar
            { x: 418, y: 335, w: 50, h: 38 },    // DANGER · LIVE warning sign
            { x: 255, y: 540, w: 310, h: 150 },  // BUDGET APPROVAL laptop
            { x: 865, y: 510, w: 230, h: 190 }   // DUCT MOD RESULTS screen
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the email's
        // two budget lines, and the projection panel shows its figure, steady
        // and green as its own tag has it (within the target); the live
        // switchgear's status lights pulse; the parallel plan's span is measured.
        lively: {
            students: true,
            // The breakers' green status lights (the grid at 430, 380; 80 apart, rows 70 apart).
            glows: [
                { x: 500, y: 402, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 2.2 },
                { x: 580, y: 402, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 2.9, phase: 1 },
                { x: 660, y: 402, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 2.5, phase: 2 },
                { x: 740, y: 402, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 3.3, phase: 3 },
                { x: 500, y: 472, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 3.1, phase: 0.5 },
                { x: 580, y: 472, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 2.4, phase: 1.5 },
                { x: 660, y: 472, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 2.7, phase: 2.5 },
                { x: 740, y: 472, rx: 8, color: '#7dff8a', min: 0.12, max: 0.55, period: 3.4, phase: 3.5 }
            ],
            visuals: {
                // The email's Contingency and Client pref lines (the laptop at 280, 540).
                hvac06_budget_cap_email: {
                    kind: 'highlight', base: 'hide', items: [{ x: 412, y: 602.5, w: 232, h: 12 }, { x: 412, y: 618.5, w: 232, h: 12 }]
                },
                // The projection panel's screen (114, 144, 172 x 42), blank on the print.
                hvac06_hybrid_pue_projection: {
                    kind: 'screen', base: 'hide', x: 114, y: 144, w: 172, h: 42, rx: 2, blink: false, color: '#7fe08a',
                    lines: [{ text: { en: 'PUE 1.41', el: 'PUE 1.41' }, size: 22 }]
                },
                // Under the plan's bars, from the first bar's start to the last one's end (the card at 860, 110).
                hvac06_parallel_schedule: { kind: 'measure', base: 'hide', x1: 940, y1: 190, x2: 1030, y2: 190 }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Observation/document-level only — each finding
        // reports what is measured or what a document says; NEVER the team's decision.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the electrical room's wall deep
        // in the card with its placards, the chilled-water pipe, the UPS and
        // the switchgear standing out from it, the laptop and the monitor in
        // front, the safety placard on the floor.
        depth: {
            students: true,
            wall: { y: 680, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor' }, { section: 'Safety placard' }],
            parts: [
                { id: 'pue', section: 'Hybrid PUE projection placard', z: -414, shadow: true, box: { x: 96, y: 106, w: 208, h: 98 }, clues: ['hvac06_hybrid_pue_projection'] },
                { id: 'gantt', section: 'Gantt / parallel schedule chart', z: -414, shadow: true, box: { x: 856, y: 106, w: 238, h: 98 }, clues: ['hvac06_parallel_schedule'] },
                { id: 'kwh', section: 'Energy monitor kWh display', z: -414, shadow: true, box: { x: 506, y: 106, w: 188, h: 98 } },
                { id: 'pipe', section: 'Chilled water pipe route', z: -390, thick: 10, shadow: true, box: { x: 97, y: 218, w: 1006, h: 58 } },
                { id: 'ups', section: 'UPS unit', z: -370, thick: 40, shadow: true, box: { x: 56, y: 356, w: 148, h: 288 } },
                { id: 'switchgear', section: 'Main switchgear', z: -360, thick: 50, shadow: true, box: { x: 396, y: 276, w: 408, h: 368 }, clues: ['hvac06_pipe_route_conflict'] },
                { id: 'monitor', section: 'Energy / duct modification results monitor', base: 684, thick: 14, shadow: true, box: { x: 856, y: 536, w: 248, h: 148 }, clues: ['hvac06_duct_modification_results'] },
                { id: 'laptop', section: 'Budget approval laptop', base: 701, thick: 10, shadow: true, box: { x: 255, y: 536, w: 310, h: 167 }, clues: ['hvac06_budget_cap_email'] }
            ]
        },

        visuals: {
            // Chilled-water pipe crossing over the live 2000 A switchgear — the shared central
            // conflict (ALL roles). electrical box + arcs straddle the pipe→switchgear pinch.
            hvac06_pipe_route_conflict: {
                anim: 'electrical', anchor: { x: 600, y: 298 }, status: 'beacon', order: 1,
                mark: { w: 206, h: 24, text: { en: 'WATER ↔ 2000A LIVE', el: 'ΝΕΡΟ ↔ 2000A ΥΠΟ ΤΑΣΗ' }, dy: -84 }, ringOff: { x: 240, y: 0 },
                reading: { en: 'WATER ↔ 2000A', el: 'ΝΕΡΟ ↔ 2000A' },
                observed: { en: 'pipe over live switchgear', el: 'σωλήνας πάνω από πίνακα' },
                expected: { en: 'IEC 60364 clearance', el: 'απόσταση IEC 60364' },
                judge: {
                    q: { en: 'Pipe-to-switchgear clearance?', el: 'Απόσταση σωλήνα–πίνακα;' },
                    opts: [
                        { label: { en: 'Conflict — too close', el: 'Σύγκρουση — πολύ κοντά' }, ok: true },
                        { label: { en: 'Compliant', el: 'Συμμορφούμενη' }, ok: false, why: { en: '“Compliant” would mean the pipe keeps the IEC 60364 clearance — but it runs right over the live 2000 A switchgear.', el: 'το «Συμμορφούμενη» θα σήμαινε ότι ο σωλήνας τηρεί την απόσταση IEC 60364 — όμως περνά ακριβώς πάνω από τον πίνακα 2000 A υπό τάση.' } }
                    ]
                },
                note: {
                    term: { en: 'violates', el: 'παραβαίνει' },
                    gloss: { en: 'breaks a required rule or clearance', el: 'παραβαίνει έναν κανόνα ή απόσταση ασφαλείας' },
                    pre: { en: 'Routing the water pipe over the live 2000 A switchgear ', el: 'Η όδευση του σωλήνα νερού πάνω από τον πίνακα 2000 A ' },
                    post: { en: ' the IEC 60364 clearance.', el: ' την απόσταση ασφαλείας IEC 60364.' },
                    hint: { en: 'The pipe is too close, breaking the required clearance — it ___ the standard.', el: 'Ο σωλήνας είναι πολύ κοντά και σπάει την απόσταση — ___ το πρότυπο.' },
                    options: [
                        { word: { en: 'violates', el: 'παραβαίνει' }, ok: true },
                        { word: { en: 'satisfies', el: 'ικανοποιεί' }, ok: false, why: { en: 'to satisfy a clearance is to keep the required gap — but the pipe runs too close over the live switchgear.', el: 'το «ικανοποιεί» σημαίνει τηρεί την απαιτούμενη απόσταση — όμως ο σωλήνας περνά πολύ κοντά πάνω από τον ζωντανό πίνακα.' } },
                        { word: { en: 'maintains', el: 'διατηρεί' }, ok: false, why: { en: 'to maintain clearance is to hold the safe distance intact — but the routing breaks it, not holds it.', el: 'το «διατηρεί» σημαίνει κρατά ανέπαφη την ασφαλή απόσταση — όμως αυτή η όδευση τη σπάει, δεν την κρατά.' } }
                    ]
                }
            },
            // Revised CFD duct-modification results (navigator) — live thermal field on the monitor.
            hvac06_duct_modification_results: {
                anim: 'thermal', anchor: { x: 980, y: 608 }, status: 'info', order: 2,
                mark: { r: 95, text: { en: 'OPTION A · 85% FLOW', el: 'ΕΠΙΛΟΓΗ Α · 85% ΡΟΗ' }, dy: -113 }, ringOff: { x: -150, y: 0 },
                reading: { en: 'OPTION A · 85%', el: 'ΕΠΙΛΟΓΗ Α · 85%' },
                observed: { en: 'mod restores 85% flow', el: 'αποκαθιστά 85% ροής' },
                expected: { en: 'full design flow', el: 'πλήρης ροή σχεδιασμού' },
                judge: {
                    q: { en: 'Modelled airflow (Option A)?', el: 'Μοντελοπ. ροή (Επιλογή Α);' },
                    opts: [
                        { label: { en: 'Below full · 85%', el: 'Κάτω από πλήρη · 85%' }, ok: true },
                        { label: { en: 'Full flow', el: 'Πλήρης ροή' }, ok: false, why: { en: '“Full flow” would mean 100% of the design airflow — but the model gives Option A only 85%.', el: 'το «Πλήρης ροή» θα σήμαινε το 100% της ροής σχεδιασμού — όμως το μοντέλο δίνει στην Επιλογή Α μόνο 85%.' } }
                    ]
                },
                note: {
                    term: { en: 'recovers', el: 'ανακτά' },
                    gloss: { en: 'regains, gets back part of', el: 'ανακτά, κερδίζει πίσω ένα μέρος' },
                    pre: { en: 'The revised duct option ', el: 'Η αναθεωρημένη επιλογή αεραγωγού ' },
                    post: { en: ' 85% of the design airflow, short of full flow.', el: ' το 85% της ροής σχεδιασμού, κάτω από το πλήρες.' },
                    hint: { en: 'It regains 85% of the airflow — the option ___ it.', el: 'Κερδίζει πίσω το 85% της ροής — η επιλογή το ___.' },
                    options: [
                        { word: { en: 'recovers', el: 'ανακτά' }, ok: true },
                        { word: { en: 'exceeds', el: 'ξεπερνά' }, ok: false, why: { en: 'to exceed means to go above the full figure — but 85% is short of full flow, not above it.', el: 'το «ξεπερνά» σημαίνει πάει πάνω από το πλήρες — όμως το 85% είναι κάτω από την πλήρη ροή, όχι πάνω.' } },
                        { word: { en: 'blocks', el: 'μπλοκάρει' }, ok: false, why: { en: 'to block is to stop the airflow entirely — but the option restores 85% of it, it does not stop it.', el: 'το «μπλοκάρει» σημαίνει σταματά εντελώς τη ροή — όμως η επιλογή αποκαθιστά το 85% της, δεν τη σταματά.' } }
                    ]
                }
            },
            // Project budget approval email (narrator) — €10k cap, client prefers <€8k; reticle scans it.
            hvac06_budget_cap_email: {
                anim: 'mark', anchor: { x: 410, y: 620 }, status: 'info', order: 3,
                mark: { w: 154, h: 84, text: { en: 'CAP €10k · IDEAL <€8k', el: 'ΟΡΙΟ €10k · ΙΔΑΝ. <€8k' }, dy: 122 }, ringOff: { x: -184, y: -8 },
                reading: { en: 'CAP €10k · ideal <€8k', el: 'ΟΡΙΟ €10k · ιδαν. <€8k' },
                observed: { en: 'budget capped at €10k', el: 'όριο προϋπ. €10k' },
                expected: { en: 'solution within cap', el: 'λύση εντός ορίου' },
                judge: {
                    q: { en: 'Project budget?', el: 'Προϋπολογισμός έργου;' },
                    opts: [
                        { label: { en: 'Capped · €10k', el: 'Με όριο · €10k' }, ok: true },
                        { label: { en: 'Open-ended', el: 'Χωρίς όριο' }, ok: false, why: { en: '“Open-ended” would mean no ceiling on spending — but the approval email caps the budget at €10,000.', el: 'το «Χωρίς όριο» θα σήμαινε δαπάνες χωρίς ανώτατο ποσό — όμως το email έγκρισης βάζει πλαφόν €10.000 στον προϋπολογισμό.' } }
                    ]
                },
                note: {
                    term: { en: 'stipulates', el: 'ορίζει' },
                    gloss: { en: 'states as a firm condition', el: 'θέτει ως αυστηρό όρο' },
                    pre: { en: 'The approval email ', el: 'Το email έγκρισης ' },
                    post: { en: ' a €10,000 budget cap, ideally under €8,000.', el: ' όριο προϋπολογισμού €10.000, ιδανικά κάτω από €8.000.' },
                    hint: { en: 'It states the budget limit as a firm condition — the email ___ it.', el: 'Θέτει το όριο ως αυστηρό όρο — το email το ___.' },
                    options: [
                        { word: { en: 'stipulates', el: 'ορίζει' }, ok: true },
                        { word: { en: 'waives', el: 'καταργεί' }, ok: false, why: { en: 'to waive is to lift a limit so it no longer applies — but the email sets the €10k cap, it does not remove it.', el: 'το «καταργεί» σημαίνει αίρει το όριο ώστε να μην ισχύει πια — όμως το email θέτει το όριο €10k, δεν το αφαιρεί.' } },
                        { word: { en: 'doubles', el: 'διπλασιάζει' }, ok: false, why: { en: 'to double is to multiply the figure by two — but the email states a single €10k cap, it does not raise it.', el: 'το «διπλασιάζει» σημαίνει πολλαπλασιάζει το ποσό επί δύο — όμως το email αναφέρει ένα μόνο όριο €10k, δεν το ανεβάζει.' } }
                    ]
                }
            },
            // Parallel-work schedule (recorder) — semi-parallel completes in 3.5 days; reticle scans it.
            hvac06_parallel_schedule: {
                anim: 'mark', anchor: { x: 975, y: 155 }, status: 'info', order: 4,
                mark: { w: 119, h: 49, text: { en: '3.5 DAYS TOTAL', el: 'ΣΥΝΟΛΟ 3.5 ΗΜΕΡΕΣ' }, dy: -113 }, ringOff: { x: -156, y: 0 },
                reading: { en: '3.5 DAYS', el: '3.5 ΗΜΕΡΕΣ' },
                observed: { en: 'parallel plan: 3.5 days', el: 'παράλληλο πλάνο: 3.5 ημ.' },
                expected: { en: 'schedule on file', el: 'πρόγραμμα στο αρχείο' },
                judge: {
                    q: { en: 'Parallel-work schedule?', el: 'Πρόγραμμα παράλληλης εργασίας;' },
                    opts: [
                        { label: { en: 'Not provided', el: 'Δεν δόθηκε' }, ok: false, why: { en: '“Not provided” would mean no schedule on file — but the parallel-work plan is there and gives 3.5 days in total.', el: 'το «Δεν δόθηκε» θα σήμαινε ότι δεν υπάρχει πρόγραμμα στο αρχείο — όμως το πλάνο παράλληλης εργασίας υπάρχει και δίνει 3.5 ημέρες συνολικά.' } },
                        { label: { en: 'Logged · 3.5 days', el: 'Καταγρ. · 3.5 ημ.' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'projects', el: 'προβλέπει' },
                    gloss: { en: 'forecasts, plans for a future result', el: 'προβλέπει, σχεδιάζει ένα μελλοντικό αποτέλεσμα' },
                    pre: { en: 'The parallel-work schedule ', el: 'Το πρόγραμμα παράλληλης εργασίας ' },
                    post: { en: ' completion in 3.5 days.', el: ' ολοκλήρωση σε 3.5 ημέρες.' },
                    hint: { en: 'It forecasts the finish time — the schedule ___ 3.5 days.', el: 'Προβλέπει τον χρόνο ολοκλήρωσης — το πρόγραμμα ___ 3.5 ημέρες.' },
                    options: [
                        { word: { en: 'projects', el: 'προβλέπει' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'to omit is to leave the figure out — but the schedule gives the 3.5-day completion, it does not leave it out.', el: 'το «παραλείπει» σημαίνει αφήνει έξω το στοιχείο — όμως το πρόγραμμα δίνει την ολοκλήρωση σε 3.5 ημέρες, δεν την παραλείπει.' } },
                        { word: { en: 'doubles', el: 'διπλασιάζει' }, ok: false, why: { en: 'to double is to multiply the time by two — but the schedule states 3.5 days as forecast, it does not multiply it.', el: 'το «διπλασιάζει» σημαίνει πολλαπλασιάζει τον χρόνο επί δύο — όμως το πρόγραμμα ορίζει 3.5 ημέρες ως πρόβλεψη, δεν τις πολλαπλασιάζει.' } }
                    ]
                }
            },
            // Combined-solution PUE forecast (critic) — hybrid yields ~1.41, under the relaxed 1.42 target.
            hvac06_hybrid_pue_projection: {
                anim: 'mark', anchor: { x: 200, y: 155 }, status: 'danger', order: 5,
                mark: { w: 104, h: 49, text: { en: 'PUE 1.41 · ≤1.42 ✓', el: 'PUE 1.41 · ≤1.42 ✓' }, dy: -103 }, ringOff: { x: 145, y: 0 },
                reading: { en: 'PUE 1.41', el: 'PUE 1.41' },
                observed: { en: 'hybrid PUE 1.41', el: 'υβριδικό PUE 1.41' },
                expected: { en: '≤ 1.42 target', el: 'στόχος ≤ 1.42' },
                judge: {
                    q: { en: 'Hybrid PUE vs target?', el: 'Υβριδικό PUE ως προς στόχο;' },
                    opts: [
                        { label: { en: 'Over target', el: 'Πάνω από τον στόχο' }, ok: false, why: { en: '“Over target” would mean a PUE above 1.42 — but the hybrid projection is 1.41.', el: 'το «Πάνω από τον στόχο» θα σήμαινε PUE πάνω από 1.42 — όμως η υβριδική πρόβλεψη είναι 1.41.' } },
                        { label: { en: 'Within target', el: 'Εντός στόχου' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'satisfies', el: 'ικανοποιεί' },
                    gloss: { en: 'meets the required condition', el: 'πληροί την απαιτούμενη συνθήκη' },
                    pre: { en: 'At 1.41, the hybrid PUE ', el: 'Στο 1.41, το υβριδικό PUE ' },
                    post: { en: ' the ≤ 1.42 target.', el: ' τον στόχο ≤ 1.42.' },
                    hint: { en: '1.41 is within the ≤ 1.42 target — the PUE ___ it.', el: 'Το 1.41 είναι εντός του στόχου ≤ 1.42 — το PUE τον ___.' },
                    options: [
                        { word: { en: 'satisfies', el: 'ικανοποιεί' }, ok: true },
                        { word: { en: 'breaches', el: 'παραβιάζει' }, ok: false, why: { en: 'to breach a target is to break past it — but 1.41 stays within the ≤ 1.42 target, it does not break it.', el: 'το «παραβιάζει» σημαίνει σπάει τον στόχο — όμως το 1.41 μένει εντός του στόχου ≤ 1.42, δεν τον σπάει.' } },
                        { word: { en: 'exceeds', el: 'υπερβαίνει' }, ok: false, why: { en: 'to exceed the target is to go above 1.42 — but 1.41 is below it, not above it.', el: 'το «υπερβαίνει» σημαίνει πάει πάνω από το 1.42 — όμως το 1.41 είναι κάτω από αυτό, όχι πάνω.' } }
                    ]
                }
            }
        }
    };

    var R = (window.AR_SCENES = window.AR_SCENES || {});
    var byScn = (R[entry.scenarioId] = R[entry.scenarioId] || {});
    byScn[entry.locationIndex] = entry;
    byScn[entry.locationId] = entry;
})();
