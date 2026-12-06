/**
 * AR scene config — Tourism · Scenario 02 · Location 0 · "The Complaint Analysis".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: *The Conference Disaster — Reconstructing a Service Failure*. Loc 0 is an
 * evidence-desk scene: five case documents from a conference that ended in a formal complaint.
 * A collaborative jigsaw (like the other tourism scenes / HVAC-06 convergence): the shared
 * anchor is the €18,500 premium contract (all roles), and each role then holds a different
 * piece of evidence. No fault is `root`, so EVERY role gets the "share with your team" nudge —
 * the point is reconstructing the failure by combining the four evidence pieces.
 *
 * Role split (from the location's roleVisibility) — every role 3, all share the contract:
 *   navigator → contract_premium_package, av_technician_downgrade, projector_failure_log
 *   narrator  → contract_premium_package, coffee_break_delay_log, feedback_satisfaction_score
 *   recorder  → contract_premium_package, coffee_break_delay_log, projector_failure_log
 *   critic    → contract_premium_package, av_technician_downgrade, feedback_satisfaction_score
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). An evidence-reading
 * scene: each reticle scans/locks the document the role must read; the auto-placed callout
 * supplies the words. DELIBERATELY no readout tags — the documents already print every figure
 * (€18,500, on-call, +45 min, 09:15 PROJECTOR FAILED, 2.1/10). Rings sit in the desk
 * whitespace beside each document. status: alert→danger, warning→beacon, info→info.
 *
 * Anchors derived from the neutral target art (1200×800), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-02',
        locationId: 'tourism_02_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-02_tourism_02_loc1_target.svg',

        // Background-art documents the CTA/ring/chip placement passes must
        // not bury (scene coords, 1200×800).
        // The wooden desk is the open canvas; the clock/pen/mug are decor (left clear).
        keepClear: [
            { x: 140, y: 147, w: 275, h: 202 },  // STAFFING SCHEDULE
            { x: 431, y: 130, w: 329, h: 271 },  // EVENT CONTRACT
            { x: 787, y: 140, w: 222, h: 168 },  // F&B / SERVICE SUMMARY
            { x: 700, y: 305, w: 231, h: 175 },  // coffee-break delay log
            { x: 331, y: 450, w: 249, h: 182 }   // EQUIPMENT LIST / projector log
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over what each
        // document says: the contract's package and price, the rota's AV
        // row, the coffee log's due and served times, and the projector
        // log's failure and missing backup; the feedback bar's shortfall to its
        // target is measured. The desk clock ticks on.
        lively: {
            students: true,
            // The paperweight clock (centre 140, 660; face r 32).
            clocks: [{ x: 140, y: 660, r: 26, color: '#d0342c', from: 50 }],
            visuals: {
                // The contract (turned 2 degrees): PACKAGE — PREMIUM, and the price.
                contract_premium_package: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 504, y: 242.5, w: 114, h: 12, rotate: 2 }, { x: 678.5, y: 314, w: 112, h: 22, rotate: 2 }
                    ]
                },
                // The rota's AV technician row (turned -5 degrees).
                av_technician_downgrade: { kind: 'highlight', base: 'hide', items: [{ x: 277.5, y: 252, w: 248, h: 22, rotate: -5 }] },
                // The coffee log (turned -4 degrees): due at 10:00, served at 10:45.
                coffee_break_delay_log: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 771.5, y: 380, w: 117, h: 11, rotate: -4 }, { x: 776, y: 394, w: 124, h: 11, rotate: -4 }
                    ]
                },
                // The projector log (turned 3 degrees): the failure, and the backup unit.
                projector_failure_log: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 408.5, y: 544.5, w: 129, h: 11, rotate: 3 }, { x: 400, y: 592, w: 118, h: 11, rotate: 3 }
                    ]
                },
                // Along the feedback bar, from the score's end (2.1) to the target (8.0)
                // (the card at 800, 140, turned 5 degrees; the bar 180 long for 10).
                feedback_satisfaction_score: { kind: 'measure', base: 'hide', x1: 841, y1: 268.1, x2: 946.6, y2: 277.3 }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): a desk seen from above, so no
        // floor (the wall, the desk top, reaches the card's lower edge). The
        // papers lie on it, the shift report on top of the others, the
        // paperweight and the cup standing up out of it.
        depth: {
            students: true,
            wall: { y: 800, z: -430 },
            floor: [],
            parts: [
                { id: 'staffing', section: 'STAFFING SCHEDULE', z: -390, shadow: true, box: { x: 136, y: 144, w: 282, h: 209 }, clues: ['av_technician_downgrade'] },
                { id: 'contract', section: 'CONTRACT — PREMIUM PACKAGE', z: -390, shadow: true, box: { x: 427, y: 127, w: 336, h: 277 }, clues: ['contract_premium_package'] },
                { id: 'feedback', section: 'FEEDBACK SUMMARY', z: -390, shadow: true, box: { x: 783, y: 137, w: 230, h: 174 }, clues: ['feedback_satisfaction_score'] },
                { id: 'shift', section: 'F&amp;B SHIFT REPORT', z: -372, shadow: true, box: { x: 696, y: 301, w: 238, h: 182 }, clues: ['coffee_break_delay_log'] },
                { id: 'log', section: 'EQUIPMENT FAILURE LOG', z: -390, shadow: true, box: { x: 328, y: 447, w: 255, h: 189 }, clues: ['projector_failure_log'] },
                { id: 'cup', section: 'Coffee cup', z: -280, thick: 70, shadow: true, box: { x: 912, y: 618, w: 161, h: 95 } },
                { id: 'pens', section: 'Pen & pencil', z: -386, shadow: true, box: { x: 535, y: 634, w: 229, h: 142 } },
                { id: 'paperweight', section: 'Clock reference paperweight', z: -330, thick: 60, shadow: true, box: { x: 97, y: 617, w: 86, h: 86 } },
                { id: 'clip', section: 'Paperclip hint', z: -384, box: { x: 697, y: 617, w: 26, h: 46 } }
            ]
        },

        visuals: {
            // Boxes re-measured against the RENDERED art (the tilted cards have
            // wider AABBs than their authored rects) — the old square r-marks
            // clipped every card's sides, the field-screenshot complaint.
            // Shared anchor (ALL roles): the €18,500 premium contract — what was promised.
            contract_premium_package: {
                anim: 'mark', anchor: { x: 595, y: 266 }, status: 'info', order: 1,
                // Ring below the contract's bottom-right corner: the gutter under the sheet
                // is only 49u tall, so a phone-scale ring (±58/±64 scene units) cannot fit
                // there — the ringOff spot clears the contract, the delay log and the equipment
                // list on every viewport.
                mark: { w: 168, h: 140, rotate: 2 }, ringOff: { x: 47, y: 204 },
                reading: { en: '€18,500 premium', el: '€18.500 premium' },
                observed: { en: 'premium package booked', el: 'κρατήθηκε premium' },
                expected: { en: 'service matches the tier', el: 'υπηρεσία στο επίπεδο' },
                judge: {
                    q: { en: 'Contract tier?', el: 'Επίπεδο συμβολαίου;' },
                    opts: [
                        { label: { en: 'Premium · €18,500', el: 'Premium · €18.500' }, ok: true },
                        { label: { en: 'Basic', el: 'Βασικό' }, ok: false, why: { en: '“Basic” would mean the entry-level package — but the contract is the €18,500 premium tier.', el: 'το «Βασικό» θα σήμαινε το απλό πακέτο — όμως το συμβόλαιο είναι το premium των €18.500.' } }
                    ]
                },
                note: {
                    term: { en: 'covers', el: 'καλύπτει' },
                    gloss: { en: 'includes and provides for', el: 'περιλαμβάνει και προβλέπει' },
                    pre: { en: 'The €18,500 contract ', el: 'Το συμβόλαιο των €18.500 ' },
                    post: { en: ' a full premium service package.', el: ' πλήρες πακέτο premium υπηρεσιών.' },
                    hint: { en: 'It includes and provides for premium service — the contract ___ it.', el: 'Περιλαμβάνει και προβλέπει premium υπηρεσία — το συμβόλαιο την ___.' },
                    options: [
                        { word: { en: 'covers', el: 'καλύπτει' }, ok: true },
                        { word: { en: 'excludes', el: 'εξαιρεί' }, ok: false, why: { en: 'excludes means leaves out — but the €18,500 contract includes the full premium package.', el: 'το «εξαιρεί» σημαίνει αφήνει έξω — όμως το συμβόλαιο των €18.500 περιλαμβάνει όλο το πακέτο premium.' } },
                        { word: { en: 'refunds', el: 'επιστρέφει' }, ok: false, why: { en: 'refunds means pays money back — but the contract sets out what the client gets for the €18,500, not money returned.', el: 'το «επιστρέφει» σημαίνει δίνει πίσω χρήματα — όμως το συμβόλαιο ορίζει τι παίρνει ο πελάτης για τα €18.500, όχι επιστροφή χρημάτων.' } }
                    ]
                }
            },
            // AV technician downgraded to on-call Days 2–3 (navigator, critic).
            // Brackets the downgraded AV-technician ROW inside the staffing card —
            // the row is the evidence, the rest of the schedule is context.
            av_technician_downgrade: {
                anim: 'mark', anchor: { x: 263, y: 282 }, status: 'danger', order: 2,
                mark: { w: 108, h: 26, rotate: -5 }, ringOff: { x: 0, y: 115 },
                reading: { en: 'AV: on-call', el: 'AV: σε αναμονή' },
                observed: { en: 'on-call days 2–3', el: 'σε κλήση ημ. 2–3' },
                expected: { en: 'dedicated per contract', el: 'αποκλ. βάσει συμβ.' },
                judge: {
                    q: { en: 'AV technician cover?', el: 'Κάλυψη τεχνικού AV;' },
                    opts: [
                        { label: { en: 'Downgraded to on-call', el: 'Υποβαθμ. σε αναμονή' }, ok: true },
                        { label: { en: 'Full-time on site', el: 'Πλήρως επιτόπου' }, ok: false, why: { en: '“Full-time on site” would mean dedicated AV cover as contracted — but on days 2–3 the technician is on call only.', el: 'το «Πλήρως επιτόπου» θα σήμαινε αποκλειστική κάλυψη AV όπως ορίζει το συμβόλαιο — όμως τις ημέρες 2–3 ο τεχνικός είναι μόνο σε αναμονή.' } }
                    ]
                },
                note: {
                    term: { en: 'relegated', el: 'υποβιβάστηκε' },
                    gloss: { en: 'moved down to a lower level', el: 'μεταφέρθηκε σε κατώτερο επίπεδο' },
                    pre: { en: 'The AV technician was ', el: 'Ο τεχνικός AV ' },
                    post: { en: ' from dedicated cover to on-call only.', el: ' από αποκλειστική κάλυψη σε απλή αναμονή.' },
                    hint: { en: 'Moved down to a lower level of cover — the technician was ___.', el: 'Μεταφέρθηκε σε κατώτερο επίπεδο κάλυψης — ο τεχνικός ___.' },
                    options: [
                        { word: { en: 'relegated', el: 'υποβιβάστηκε' }, ok: true },
                        { word: { en: 'promoted', el: 'προήχθη' }, ok: false, why: { en: 'promoted means moved up to a higher level — but the technician went from dedicated cover down to on-call only.', el: 'το «προήχθη» σημαίνει ανέβηκε σε υψηλότερο επίπεδο — όμως ο τεχνικός πέρασε από αποκλειστική κάλυψη σε απλή αναμονή, δηλαδή προς τα κάτω.' } },
                        { word: { en: 'retained', el: 'διατηρήθηκε' }, ok: false, why: { en: 'retained means kept as before — but the dedicated cover was not kept; it became on-call only.', el: 'το «διατηρήθηκε» σημαίνει κρατήθηκε όπως πριν — όμως η αποκλειστική κάλυψη δεν κρατήθηκε, έγινε απλή αναμονή.' } }
                    ]
                }
            },
            // F&B shift report — first coffee break delayed 45 min (narrator, recorder).
            coffee_break_delay_log: {
                anim: 'mark', anchor: { x: 816, y: 405 }, status: 'beacon', order: 3,
                mark: { w: 112, h: 72, rotate: -4 }, ringOff: { x: 0, y: 110 },
                reading: { en: '+45 min', el: '+45 λεπτά' },
                observed: { en: 'first break +45 min', el: '1ο διάλειμμα +45 λ.' },
                expected: { en: 'served on schedule', el: 'σερβίρισμα στην ώρα' },
                judge: {
                    q: { en: 'Coffee-break service?', el: 'Σερβίρισμα διαλείμματος;' },
                    opts: [
                        { label: { en: 'Delayed 45 min', el: 'Καθυστ. 45 λ.' }, ok: true },
                        { label: { en: 'On time', el: 'Στην ώρα' }, ok: false, why: { en: '“On time” would mean the break was served as scheduled — but the log shows the first break 45 minutes late.', el: 'το «Στην ώρα» θα σήμαινε σερβίρισμα σύμφωνα με το πρόγραμμα — όμως το αρχείο δείχνει το πρώτο διάλειμμα 45 λεπτά αργότερα.' } }
                    ]
                },
                note: {
                    term: { en: 'overran', el: 'ξεπέρασε' },
                    gloss: { en: 'ran on past the scheduled time', el: 'ξεπέρασε τον προγραμματισμένο χρόνο' },
                    pre: { en: 'The first coffee break ', el: 'Το πρώτο διάλειμμα καφέ ' },
                    post: { en: ' its scheduled slot by 45 minutes.', el: ' το προγραμματισμένο διάστημα κατά 45 λεπτά.' },
                    hint: { en: 'It ran on past its scheduled time — the break ___ by 45 minutes.', el: 'Ξεπέρασε τον προγραμματισμένο χρόνο — το διάλειμμα ___ κατά 45 λεπτά.' },
                    options: [
                        { word: { en: 'overran', el: 'ξεπέρασε' }, ok: true },
                        { word: { en: 'shortened', el: 'συντομεύτηκε' }, ok: false, why: { en: 'shortened means made briefer — but the break ran 45 minutes longer than planned, not shorter.', el: 'το «συντομεύτηκε» σημαίνει έγινε πιο σύντομο — όμως το διάλειμμα κράτησε 45 λεπτά παραπάνω από το πρόγραμμα, όχι λιγότερο.' } },
                        { word: { en: 'advanced', el: 'προωθήθηκε' }, ok: false, why: { en: 'advanced means moved to an earlier time — but the break ran 45 minutes past its slot, which is later, not earlier.', el: 'το «προωθήθηκε» εδώ σημαίνει μεταφέρθηκε νωρίτερα — όμως το διάλειμμα κράτησε 45 λεπτά πέρα από την ώρα του, δηλαδή αργότερα, όχι νωρίτερα.' } }
                    ]
                }
            },
            // Equipment log — projector failed 09:15, no backup (recorder, navigator).
            projector_failure_log: {
                anim: 'mark', anchor: { x: 455, y: 541 }, status: 'danger', order: 4,
                mark: { w: 128, h: 95, rotate: 3 }, ringOff: { x: 0, y: 121 },
                reading: { en: '09:15 FAILED', el: '09:15 ΒΛΑΒΗ' },
                observed: { en: 'projector down, no backup', el: 'βλάβη, χωρίς εφεδρ.' },
                expected: { en: 'working / backup ready', el: 'λειτουργ. / εφεδρ. έτοιμη' },
                judge: {
                    q: { en: 'Projector during the session?', el: 'Προβολέας στη συνεδρία;' },
                    opts: [
                        { label: { en: 'Failed, no backup', el: 'Βλάβη, χωρίς εφεδρ.' }, ok: true },
                        { label: { en: 'Working', el: 'Λειτουργούσε' }, ok: false, why: { en: '“Working” would mean the projector ran through the session — but it failed at 09:15 with no backup on hand.', el: 'το «Λειτουργούσε» θα σήμαινε ότι ο προβολέας δούλεψε σε όλη τη συνεδρία — όμως χάλασε στις 09:15 χωρίς εφεδρικό διαθέσιμο.' } }
                    ]
                },
                note: {
                    term: { en: 'malfunctioned', el: 'δυσλειτούργησε' },
                    gloss: { en: 'stopped working properly', el: 'έπαψε να λειτουργεί σωστά' },
                    pre: { en: 'The projector ', el: 'Ο προβολέας ' },
                    post: { en: ' at 09:15, with no backup on hand.', el: ' στις 09:15, χωρίς εφεδρικό διαθέσιμο.' },
                    hint: { en: 'It stopped working properly at 09:15 — the projector ___.', el: 'Έπαψε να λειτουργεί σωστά στις 09:15 — ο προβολέας ___.' },
                    options: [
                        { word: { en: 'malfunctioned', el: 'δυσλειτούργησε' }, ok: true },
                        { word: { en: 'performed', el: 'λειτούργησε' }, ok: false, why: { en: 'performed means worked as it should — but the projector failed at 09:15, and there was no backup.', el: 'το «λειτούργησε» σημαίνει δούλεψε όπως έπρεπε — όμως ο προβολέας χάλασε στις 09:15 και δεν υπήρχε εφεδρικός.' } },
                        { word: { en: 'recovered', el: 'συνήλθε' }, ok: false, why: { en: 'recovered means came back to normal after a problem — but the projector stayed down, with no backup to replace it.', el: 'το «συνήλθε» σημαίνει επανήλθε στο κανονικό μετά από πρόβλημα — όμως ο προβολέας έμεινε εκτός, χωρίς εφεδρικό να τον αντικαταστήσει.' } }
                    ]
                }
            },
            // Day-1 feedback summary — 2.1/10 satisfaction (critic, narrator).
            feedback_satisfaction_score: {
                anim: 'mark', anchor: { x: 898, y: 224 }, status: 'beacon', order: 5,
                mark: { w: 115, h: 88, rotate: 5 }, ringOff: { x: 148, y: 0 },
                reading: { en: '2.1 / 10', el: '2.1 / 10' },
                observed: { en: 'day-1 score 2.1/10', el: 'βαθμ. ημ.1: 2.1/10' },
                expected: { en: 'high satisfaction', el: 'υψηλή ικανοποίηση' },
                judge: {
                    q: { en: 'Day-1 satisfaction score?', el: 'Βαθμός ικανοπ. ημ. 1;' },
                    opts: [
                        { label: { en: 'Very low · 2.1/10', el: 'Πολύ χαμηλός · 2.1/10' }, ok: true },
                        { label: { en: 'Acceptable', el: 'Αποδεκτός' }, ok: false, why: { en: '“Acceptable” would mean a score in the usual satisfied range — but day 1 scored only 2.1 out of 10.', el: 'το «Αποδεκτός» θα σήμαινε βαθμολογία σε συνηθισμένα επίπεδα ικανοποίησης — όμως η ημέρα 1 πήρε μόλις 2.1 στα 10.' } }
                    ]
                },
                note: {
                    term: { en: 'slumped', el: 'κατρακύλησε' },
                    gloss: { en: 'fell to a very low level', el: 'έπεσε σε πολύ χαμηλό επίπεδο' },
                    pre: { en: 'Day-1 satisfaction ', el: 'Η ικανοποίηση της ημέρας 1 ' },
                    post: { en: ' to just 2.1 out of 10.', el: ' στο μόλις 2.1 στα 10.' },
                    hint: { en: 'It fell to a very low level — satisfaction ___ to 2.1.', el: 'Έπεσε σε πολύ χαμηλό επίπεδο — η ικανοποίηση ___ στο 2.1.' },
                    options: [
                        { word: { en: 'slumped', el: 'κατρακύλησε' }, ok: true },
                        { word: { en: 'soared', el: 'εκτοξεύτηκε' }, ok: false, why: { en: 'soared means rose high and fast — but 2.1 out of 10 is a very low score.', el: 'το «εκτοξεύτηκε» σημαίνει ανέβηκε ψηλά και γρήγορα — όμως το 2.1 στα 10 είναι πολύ χαμηλή βαθμολογία.' } },
                        { word: { en: 'held', el: 'κρατήθηκε' }, ok: false, why: { en: 'held means stayed steady at its level — but satisfaction fell to just 2.1 out of 10.', el: 'το «κρατήθηκε» σημαίνει έμεινε σταθερή στο ίδιο επίπεδο — όμως η ικανοποίηση έπεσε στο μόλις 2.1 στα 10.' } }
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
