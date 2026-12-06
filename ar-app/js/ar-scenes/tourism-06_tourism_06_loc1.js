/**
 * AR scene config — Tourism · Scenario 06 · Location 0 · "The Initial Briefings".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: *The Aegean Flavours Festival — Multi-Stakeholder Coordination* (templateType
 * `multi-team-convergence`). Loc 0 is a festival prep-desk scene: five briefing documents, one
 * per stakeholder thread, three weeks out from a 500-guest international food festival. The scene is
 * the same collaborative jigsaw as the other built convergence scenes (HVAC-06, tourism-02,
 * tourism-05): each role is briefed by a different department and nobody can plan alone. There
 * is NO single root cause — convergence IS the point — so no fault is `root` and EVERY role gets
 * the "share with your team" nudge.
 *
 * Role split (from the location's roleVisibility) — a clean 1-shared + 1-exclusive per role,
 * so every role sees exactly 2 documents:
 *   navigator → tour06_festival_master_schedule (shared) + tour06_kitchen_capacity_clash
 *   narrator  → tour06_festival_master_schedule (shared) + tour06_dietary_conflicts
 *   recorder  → tour06_festival_master_schedule (shared) + tour06_noise_ordinance
 *   critic    → tour06_festival_master_schedule (shared) + tour06_insurance_liability_gap
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A briefing desk of
 * documents has no heat/electrical/fluid/mechanical/dial physics, so per playbook §5b `mark`
 * (the designated generic for "physical evidence to flag/analyse") is the correct, non-lazy
 * choice — exactly the pattern the built convergence scenes use. DELIBERATELY no readout tags:
 * the art already prints every figure (€2,800 rider · 12 stations · 100% · 23:00 cut-off ·
 * 10-day lead). Differentiation is by status colour: danger (red) for the two hard blockers
 * (kitchen capacity 100%, insurance excludes the signature outdoor demos), beacon (amber) for
 * the two planning conflicts (overlapping master schedule, chef dietary clash), info (teal) for
 * the regulatory deadline (noise permit). Rings sit in the desk whitespace beside each document,
 * never on it.
 *
 * Anchors derived from the real prep-desk art (group translate + body rect on the 0 0 1200 800
 * viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-06',
        locationId: 'tourism_06_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-06_tourism_06_loc1_target.svg',

        // Background-art documents the CTA/ring/chip placement passes must
        // not bury (scene coords, 1200×800).
        // The title banner, potted plant and document folders are left clear.
        keepClear: [
            { x: 200, y: 86, w: 270, h: 215 },   // insurance liability gap
            { x: 452, y: 100, w: 328, h: 241 },  // festival master schedule
            { x: 200, y: 357, w: 276, h: 222 },  // dietary conflicts
            { x: 627, y: 380, w: 312, h: 200 },  // kitchen capacity clash
            { x: 680, y: 567, w: 249, h: 192 },  // noise-ordinance notice
            { x: 960, y: 659, w: 166, h: 47 }    // contact note
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the schedule's four events and
        // the three dietary needs light up one by one, and a marker runs over
        // the kitchen plan's demand, the ordinance's cut-off and its permit
        // line, and the policy's open-flame exclusion.
        lively: {
            students: true,
            visuals: {
                // The schedule's four events (at 460, 100, turned 2 degrees; lines 16 apart).
                tour06_festival_master_schedule: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 533.8, y: 165.1, w: 136, h: 10, rotate: 2 }, { x: 533.2, y: 181.1, w: 136, h: 10, rotate: 2 },
                        { x: 532.7, y: 197.1, w: 136, h: 10, rotate: 2 }, { x: 532.1, y: 213.1, w: 136, h: 10, rotate: 2 }
                    ]
                },
                // The plan's demand line (turned 4 degrees).
                tour06_kitchen_capacity_clash: { kind: 'highlight', base: 'hide', items: [{ x: 780, y: 505, w: 118, h: 11, rotate: 4 }] },
                // The sheet's three bands: halal, vegetarian, allergy (turned -5 degrees).
                tour06_dietary_conflicts: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 335, y: 424, w: 260, h: 46, rotate: -5 }, { x: 339, y: 476, w: 260, h: 46, rotate: -5 },
                        { x: 344, y: 528, w: 260, h: 46, rotate: -5 }
                    ]
                },
                // The ordinance's cut-off line and its permit line (at 680, 580, turned -3 degrees).
                tour06_noise_ordinance: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 784.7, y: 667.1, w: 184, h: 11, rotate: -3 }, { x: 807.5, y: 716, w: 158, h: 11, rotate: -3 }
                    ]
                },
                // The policy's exclusion line (turned -3 degrees).
                tour06_insurance_liability_gap: { kind: 'highlight', base: 'hide', items: [{ x: 297, y: 252, w: 152, h: 11, rotate: -3 }] }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the festival desk seen from
        // above, so no floor (the desk top reaches the card's lower edge).
        // The documents lie on its mat, the schedule and the permit on top of
        // the papers they cover, the folders stacked up out of it.
        depth: {
            students: true,
            wall: { y: 800, z: -430 },
            floor: [],
            parts: [
                { id: 'banner', section: 'Festival banner strip', z: -410, shadow: true, box: { x: 377, y: 17, w: 446, h: 46 } },
                { id: 'insurance', section: 'INSURANCE LIABILITY DOCUMENT', z: -390, shadow: true, box: { x: 196, y: 83, w: 278, h: 220 }, clues: ['tour06_insurance_liability_gap'] },
                { id: 'schedule', section: 'FESTIVAL MASTER SCHEDULE', z: -372, shadow: true, box: { x: 448, y: 97, w: 335, h: 247 }, clues: ['tour06_festival_master_schedule'] },
                { id: 'dietary', section: 'CHEF DIETARY SHEET', z: -390, shadow: true, box: { x: 196, y: 354, w: 284, h: 229 }, clues: ['tour06_dietary_conflicts'] },
                { id: 'kitchen', section: 'KITCHEN CAPACITY DIAGRAM', z: -390, shadow: true, box: { x: 624, y: 377, w: 319, h: 207 }, clues: ['tour06_kitchen_capacity_clash'] },
                { id: 'noise', section: 'NOISE ORDINANCE PERMIT NOTICE', z: -372, shadow: true, box: { x: 676, y: 564, w: 257, h: 199 }, clues: ['tour06_noise_ordinance'] },
                { id: 'folders', section: 'Stacked document folders', z: -340, thick: 60, shadow: true, box: { x: 76, y: 665, w: 133, h: 85 } },
                { id: 'pen', section: 'Pen', z: -396, shadow: true, box: { x: 958, y: 659, w: 170, h: 49 } },
                { id: 'invitation', section: 'Festival invitation', z: -390, shadow: true, box: { x: 224, y: 677, w: 197, h: 120 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): the master schedule — 4 events, unresolved overlaps.
            tour06_festival_master_schedule: {
                anim: 'mark', anchor: { x: 616, y: 221 }, status: 'beacon', order: 1,
                mark: { w: 168, h: 125, rotate: 2 }, ringOff: { x: 200, y: -20 },
                reading: { en: '4 events · overlaps', el: '4 events · επικαλ.' },
                observed: { en: 'unresolved overlaps', el: 'άλυτες επικαλύψεις' },
                expected: { en: 'no clashes', el: 'καμία σύγκρουση' },
                judge: {
                    q: { en: 'Master schedule?', el: 'Κεντρικό πρόγραμμα;' },
                    opts: [
                        { label: { en: 'Has overlaps', el: 'Έχει επικαλύψεις' }, ok: true },
                        { label: { en: 'Conflict-free', el: 'Χωρίς συγκρούσεις' }, ok: false, why: { en: '“Conflict-free” would mean no events overlap — but four events on the master schedule still have unresolved time overlaps.', el: 'το «Χωρίς συγκρούσεις» θα σήμαινε ότι κανένα event δεν επικαλύπτεται — όμως τέσσερα events στο κεντρικό πρόγραμμα έχουν ακόμη άλυτες επικαλύψεις.' } }
                    ]
                },
                note: {
                    term: { en: 'collide', el: 'συγκρούονται' },
                    gloss: { en: 'clash, overlap in conflict', el: 'συγκρούονται, επικαλύπτονται' },
                    pre: { en: 'On the master schedule, four events ', el: 'Στο κεντρικό πρόγραμμα, τέσσερα events ' },
                    post: { en: ' with unresolved time overlaps.', el: ' με άλυτες χρονικές επικαλύψεις.' },
                    hint: { en: 'Four events clash and overlap in time — they ___.', el: 'Τέσσερα events συγκρούονται χρονικά — αυτά ___.' },
                    options: [
                        { word: { en: 'collide', el: 'συγκρούονται' }, ok: true },
                        { word: { en: 'align', el: 'ευθυγραμμίζονται' }, ok: false, why: { en: 'align means fit neatly together — but the four events overlap in time and get in each other’s way.', el: 'το «ευθυγραμμίζονται» σημαίνει ταιριάζουν τακτικά μεταξύ τους — όμως τα τέσσερα events επικαλύπτονται χρονικά και εμποδίζουν το ένα το άλλο.' } },
                        { word: { en: 'separate', el: 'διαχωρίζονται' }, ok: false, why: { en: 'separate means stay apart from each other — but the four events run into each other, with overlaps still unresolved.', el: 'το «διαχωρίζονται» σημαίνει μένουν χωριστά — όμως τα τέσσερα events πέφτουν το ένα πάνω στο άλλο, με άλυτες επικαλύψεις.' } }
                    ]
                }
            },
            // Kitchen layout · capacity (navigator) — 12 stations demanded vs 100% (demos OR meals).
            tour06_kitchen_capacity_clash: {
                anim: 'mark', anchor: { x: 783, y: 480 }, status: 'danger', order: 2,
                mark: { w: 160, h: 104, rotate: 4 }, ringOff: { x: 192, y: -16 },
                reading: { en: '12 stations · 100%', el: '12 σταθμοί · 100%' },
                observed: { en: 'demos OR meals, not both', el: 'demos Ή γεύματα, όχι μαζί' },
                expected: { en: 'capacity covers both', el: 'χωρητικ. και για τα δύο' },
                judge: {
                    q: { en: 'Kitchen capacity?', el: 'Χωρητικότητα κουζίνας;' },
                    opts: [
                        { label: { en: 'Over capacity', el: 'Υπέρβαση χωρητ.' }, ok: true },
                        { label: { en: 'Within capacity', el: 'Εντός χωρητ.' }, ok: false, why: { en: '“Within capacity” would mean the kitchen can run demos and meals together — but at 100% it can do one or the other, not both.', el: 'το «Εντός χωρητ.» θα σήμαινε ότι η κουζίνα μπορεί να κάνει demos και γεύματα μαζί — όμως στο 100% κάνει το ένα ή το άλλο, όχι και τα δύο.' } }
                    ]
                },
                note: {
                    term: { en: 'overwhelms', el: 'υπερφορτώνει' },
                    gloss: { en: 'is far more than it can handle', el: 'είναι πολύ περισσότερο απ’ όσο αντέχει' },
                    pre: { en: 'Demand for 12 stations ', el: 'Η ζήτηση για 12 σταθμούς ' },
                    post: { en: " the kitchen's 100% capacity.", el: ' την πλήρη χωρητικότητα της κουζίνας (100%).' },
                    hint: { en: 'The demand is far more than the kitchen can handle — it ___ capacity.', el: 'Η ζήτηση είναι πολύ πάνω από όσο αντέχει η κουζίνα — την ___.' },
                    options: [
                        { word: { en: 'overwhelms', el: 'υπερφορτώνει' }, ok: true },
                        { word: { en: 'matches', el: 'ταιριάζει' }, ok: false, why: { en: 'matches means is equal to — but the kitchen cannot run demos and meals together; demand is more than it can handle.', el: 'το «ταιριάζει» σημαίνει είναι ίσο με κάτι — όμως η κουζίνα δεν μπορεί να κάνει demos και γεύματα μαζί· η ζήτηση είναι μεγαλύτερη από όση αντέχει.' } },
                        { word: { en: 'halves', el: 'υποδιπλασιάζει' }, ok: false, why: { en: 'halves means cuts in two — but demand for 12 stations pushes the kitchen past its limit, not down to half.', el: 'το «υποδιπλασιάζει» σημαίνει μειώνει στο μισό — όμως η ζήτηση για 12 σταθμούς πιέζει την κουζίνα πέρα από το όριό της, όχι στο μισό.' } }
                    ]
                }
            },
            // Visiting-chef requirements (narrator) — halal / strict vegetarian / shellfish allergy.
            tour06_dietary_conflicts: {
                anim: 'mark', anchor: { x: 338, y: 468 }, status: 'beacon', order: 3,
                mark: { w: 142, h: 115, rotate: -5 }, ringOff: { x: -190, y: 0 },
                reading: { en: 'halal · veg · allergy', el: 'halal · χορτοφ. · αλλεργία' },
                observed: { en: 'competing dietary needs', el: 'αντικρ. διατροφ. ανάγκες' },
                expected: { en: 'menu accommodates all', el: 'μενού για όλους' },
                judge: {
                    q: { en: 'Chef dietary requirements?', el: 'Διατροφικές απαιτήσεις σεφ;' },
                    opts: [
                        { label: { en: 'Conflicting needs', el: 'Αντικρουόμενες' }, ok: true },
                        { label: { en: 'All compatible', el: 'Όλες συμβατές' }, ok: false, why: { en: '“All compatible” would mean one menu can suit every chef — but halal, strict vegetarian and a shellfish allergy pull in different directions.', el: 'το «Όλες συμβατές» θα σήμαινε ότι ένα μενού ταιριάζει σε όλους τους σεφ — όμως halal, αυστηρή χορτοφαγία και αλλεργία σε οστρακοειδή τραβούν σε διαφορετικές κατευθύνσεις.' } }
                    ]
                },
                note: {
                    term: { en: 'conflict', el: 'αντικρούονται' },
                    gloss: { en: 'are incompatible and clash', el: 'είναι ασύμβατες και συγκρούονται' },
                    pre: { en: "The visiting chefs' dietary requirements ", el: 'Οι διατροφικές απαιτήσεις των σεφ ' },
                    post: { en: ' with one another — halal, strict vegetarian, shellfish allergy.', el: ' μεταξύ τους — halal, αυστηρή χορτοφαγία, αλλεργία σε οστρακοειδή.' },
                    hint: { en: 'They are incompatible and clash — the requirements ___.', el: 'Είναι ασύμβατες και συγκρούονται — οι απαιτήσεις ___.' },
                    options: [
                        { word: { en: 'conflict', el: 'αντικρούονται' }, ok: true },
                        { word: { en: 'agree', el: 'συμφωνούν' }, ok: false, why: { en: 'agree means fit together without trouble — but halal, strict vegetarian and a shellfish allergy cannot all be met by one dish.', el: 'το «συμφωνούν» σημαίνει ταιριάζουν χωρίς πρόβλημα — όμως halal, αυστηρή χορτοφαγία και αλλεργία σε οστρακοειδή δεν καλύπτονται όλα από ένα πιάτο.' } },
                        { word: { en: 'match', el: 'ταιριάζουν' }, ok: false, why: { en: 'match means are the same as each other — but each chef needs something different, and the needs clash.', el: 'το «ταιριάζουν» σημαίνει είναι ίδιες μεταξύ τους — όμως κάθε σεφ χρειάζεται κάτι διαφορετικό, και οι ανάγκες δεν συμβιβάζονται.' } }
                    ]
                }
            },
            // Municipal noise ordinance (recorder) — 23:00 cut-off, extension permit not applied.
            tour06_noise_ordinance: {
                anim: 'mark', anchor: { x: 805, y: 664 }, status: 'info', order: 4,
                mark: { w: 129, h: 100, rotate: -3 }, ringOff: { x: -185, y: -55 },
                reading: { en: '23:00 cut-off', el: 'λήξη 23:00' },
                observed: { en: 'extension not applied for', el: 'δεν ζητήθηκε παράταση' },
                expected: { en: 'permit obtained', el: 'άδεια εξασφαλισμένη' },
                judge: {
                    q: { en: 'Late-event noise permit?', el: 'Άδεια θορύβου;' },
                    opts: [
                        { label: { en: 'Not applied · 23:00', el: 'Χωρίς αίτηση · 23:00' }, ok: true },
                        { label: { en: 'Permit in place', el: 'Άδεια σε ισχύ' }, ok: false, why: { en: '“Permit in place” would mean the late-event extension is granted — but nobody has asked for it, so the 23:00 cut-off stands.', el: 'το «Άδεια σε ισχύ» θα σήμαινε ότι η παράταση για την αργή εκδήλωση έχει εγκριθεί — όμως κανείς δεν έχει υποβάλει αίτηση, οπότε ισχύει η λήξη στις 23:00.' } }
                    ]
                },
                note: {
                    term: { en: 'applied', el: 'ζητηθεί' },
                    gloss: { en: 'formally requested', el: 'ζητηθεί επίσημα' },
                    pre: { en: 'The late-night noise-extension permit has not been ', el: 'Η άδεια παράτασης θορύβου δεν έχει ' },
                    post: { en: ' for, leaving a 23:00 cut-off in force.', el: ', οπότε ισχύει λήξη στις 23:00.' },
                    hint: { en: 'Not formally requested — the permit has not been ___ for.', el: 'Δεν ζητήθηκε επίσημα — η άδεια δεν έχει ___.' },
                    options: [
                        { word: { en: 'applied', el: 'ζητηθεί' }, ok: true },
                        { word: { en: 'granted', el: 'εγκριθεί' }, ok: false, why: { en: 'granted means given by the authority — but a permit is granted only after someone asks for it, and that first step has not happened.', el: 'το «εγκριθεί» σημαίνει ότι η αρχή την έδωσε — όμως μια άδεια δίνεται μόνο αφού υποβληθεί αίτηση, και αυτό το πρώτο βήμα δεν έχει γίνει.' } },
                        { word: { en: 'revoked', el: 'ανακληθεί' }, ok: false, why: { en: 'revoked means taken back after being given — but no permit was ever requested, so there is nothing to take back.', el: 'το «ανακληθεί» σημαίνει ότι αφαιρέθηκε αφού είχε δοθεί — όμως δεν υποβλήθηκε ποτέ αίτηση, άρα δεν υπάρχει τίποτα να αφαιρεθεί.' } }
                    ]
                }
            },
            // Event insurance certificate (critic) — outdoor open flame excluded; needs liability rider.
            tour06_insurance_liability_gap: {
                anim: 'mark', anchor: { x: 335, y: 194 }, status: 'danger', order: 5,
                mark: { w: 139, h: 112, rotate: -3 }, ringOff: { x: -164, y: 68 },
                reading: { en: 'flame EXCLUDED', el: 'φλόγα ΕΞΑΙΡΕΙΤΑΙ' },
                observed: { en: 'open-flame demos excluded', el: 'demos με φλόγα εκτός' },
                expected: { en: 'rider covers the demos', el: 'κάλυψη για τα demos' },
                judge: {
                    q: { en: 'Event insurance cover?', el: 'Ασφαλιστική κάλυψη;' },
                    opts: [
                        { label: { en: 'Excludes the demos', el: 'Εξαιρεί τα demos' }, ok: true },
                        { label: { en: 'Fully covered', el: 'Πλήρης κάλυψη' }, ok: false, why: { en: '“Fully covered” would mean the policy protects every event — but it excludes the open-flame demos.', el: 'το «Πλήρης κάλυψη» θα σήμαινε ότι το ασφαλιστήριο καλύπτει κάθε εκδήλωση — όμως εξαιρεί τα demos με ανοιχτή φλόγα.' } }
                    ]
                },
                note: {
                    term: { en: 'uncovered', el: 'ακάλυπτα' },
                    gloss: { en: 'not protected by insurance', el: 'χωρίς ασφαλιστική κάλυψη' },
                    pre: { en: 'The current policy leaves the open-flame demos ', el: 'Το ισχύον ασφαλιστήριο αφήνει τα demos με ανοιχτή φλόγα ' },
                    post: { en: ', needing a liability rider.', el: ', χρειάζονται πρόσθετη κάλυψη ευθύνης.' },
                    hint: { en: 'Not protected by the policy — the demos are left ___.', el: 'Χωρίς προστασία από το ασφαλιστήριο — τα demos μένουν ___.' },
                    options: [
                        { word: { en: 'uncovered', el: 'ακάλυπτα' }, ok: true },
                        { word: { en: 'insured', el: 'ασφαλισμένα' }, ok: false, why: { en: 'insured means protected by the policy — but the open-flame demos are excluded and need a rider.', el: 'το «ασφαλισμένα» σημαίνει ότι τα προστατεύει το ασφαλιστήριο — όμως τα demos με ανοιχτή φλόγα εξαιρούνται και χρειάζονται πρόσθετη κάλυψη.' } },
                        { word: { en: 'protected', el: 'προστατευμένα' }, ok: false, why: { en: 'protected means kept safe from loss — but the policy excludes the demos, which is why a liability rider is needed.', el: 'το «προστατευμένα» σημαίνει ότι είναι ασφαλή από απώλεια — όμως το ασφαλιστήριο εξαιρεί τα demos, γι’ αυτό χρειάζεται πρόσθετη κάλυψη ευθύνης.' } }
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
