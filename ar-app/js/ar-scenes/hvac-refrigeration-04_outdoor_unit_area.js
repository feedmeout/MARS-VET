/**
 * AR scene config — HVAC & Refrigeration · Scenario 04 · Location 0 · Outdoor Unit Area (rooftop).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * A VRF handover/coordination scene: three rooftop outdoor units at different install
 * stages plus low materials. The clues are install-STATUS flags (ready / blocked-pending-
 * breaker / tight-bend hazard / low stock), not heat/fluid/mechanical faults — so the
 * AR scan-reticle `mark` is the correct treatment for most (forcing arcs/leaks would
 * be wrong). The ONE genuinely-electrical item is ODU-2's pending 63A breaker → drawn
 * with the `electrical` primitive at the panel. No single in-scene root cause (it's a
 * coordination scene), so every role gets the collaboration nudge.
 *
 * Anchors derived from the neutral target art (1200×800). ODU groups are 220 wide at
 * translate(110/470/830, 350); centres ≈ x 220 / 580 / 940, body mid-y ≈ 470.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-04',
        locationId: 'outdoor_unit_area',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-04_outdoor_unit_area_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // All three condenser units are labelled equipment (F 7-9 carries no fault,
        // so for every role it is unprotected art); the card routes to the open sky.
        keepClear: [
            { x: 95, y: 368, w: 250, h: 228 },   // condenser unit F 1-3
            { x: 450, y: 368, w: 255, h: 228 },  // condenser unit F 4-6
            { x: 830, y: 368, w: 205, h: 228 },  // condenser unit F 7-9 (no fault)
            { x: 140, y: 608, w: 408, h: 135 },  // SUPPLIES crate + N₂ cylinder + lumber
            { x: 812, y: 156, w: 96, h: 96 }     // rooftop carton (bend hazard)
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the low sun glows, the new
        // ODU-1 glints (installed, never run), dashes run round ODU-2's empty
        // breaker slot and ODU-3's kinked bend, and the few copper lengths
        // left light up. No fan turns: none of the three units runs yet.
        lively: {
            students: true,
            glows: [{ x: 1000, y: 110, rx: 62, color: '#ffd890', min: 0.12, max: 0.32, period: 4 }],
            visuals: {
                // On ODU-1's casing (110-330 x 350-560).
                hvac04_odu1_ready: {
                    kind: 'glint', base: 'hide', points: [{ x: 132, y: 372, s: 7 }, { x: 312, y: 366, s: 6 }, { x: 306, y: 544, s: 8 }]
                },
                // ODU-2's panel: the third breaker slot, empty (646-676 x 431-442).
                hvac04_odu2_breaker_wait: { kind: 'slot', x: 644, y: 429, w: 34, h: 15, rx: 2 },
                // Round the kinked bend of line 3 (902, 300 down, turning at 914, 345).
                hvac04_odu3_bend_hazard: { kind: 'slot', base: 'hide', x: 892, y: 318, w: 56, h: 38, rx: 6, color: '#ff8a65' },
                // The pipe stack's four copper lengths (442-536 x 650-693).
                hvac04_materials_low: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 490, y: 655, w: 88, h: 5 }, { x: 487, y: 666, w: 90, h: 5 },
                        { x: 491, y: 677, w: 86, h: 5 }, { x: 488, y: 688, w: 88, h: 5 }
                    ]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). Observation-level only — NEVER the cause/diagnosis.
        // `note` (PROTOTYPE — Finding Builder): the ESP language activity. A vocab
        // term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post). The blank targets useful vocational English
        // (commissioned / isolated / restricts / replenished) — NOT the word
        // printed on the marker — and the completed sentence becomes the
        // report-ready finding. `ok:true` is the word that makes the finding
        // true + professional; a wrong pick gets a gentle language hint.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the sky and the parapet deep in
        // the card, the roof coming forward, the three outdoor units on it
        // with their header, the crate, the cone and the placard in front.
        // ODU-3's clue is marked above the unit (its tight bend): its box
        // reaches up to it, so the ring moves with the unit.
        depth: {
            students: true,
            wall: { y: 280, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Parapet wall', pick: [3, 4] }],
            parts: [
                { id: 'header', section: 'Refrigerant header pipes', base: 580, thick: 8, box: { x: 58, y: 298, w: 1084, h: 36 } },
                { id: 'odu1', section: 'ODU-1', base: 580, thick: 70, box: { x: 98, y: 298, w: 244, h: 284 }, clues: ['hvac04_odu1_ready'] },
                { id: 'odu2', section: 'ODU-2', base: 580, thick: 70, box: { x: 458, y: 298, w: 244, h: 284 }, clues: ['hvac04_odu2_breaker_wait'] },
                { id: 'odu3', section: 'ODU-3', base: 580, thick: 70, box: { x: 818, y: 198, w: 244, h: 384 }, clues: ['hvac04_odu3_bend_hazard'] }, // keep box
                { id: 'crate', section: 'Materials crate', base: 753, thick: 40, box: { x: 138, y: 603, w: 399, h: 152 }, clues: ['hvac04_materials_low'] },
                { id: 'cone', section: 'Safety cone', base: 791, thick: 10, box: { x: 49, y: 717, w: 62, h: 76 } },
                { id: 'placard', section: 'Time / shift placard', base: 793, box: { x: 497, y: 757, w: 206, h: 38 } }
            ]
        },

        visuals: {
            // ODU-1 complete and ready for the pressure test — status flag.
            hvac04_odu1_ready: {
                anim: 'mark', anchor: { x: 220, y: 440 }, status: 'info', order: 1,
                mark: { w: 124, h: 144, text: { en: 'ODU-1 READY', el: 'ODU-1 ΕΤΟΙΜΗ' }, dy: 164 }, ringOff: { x: 0, y: -150 },
                reading: { en: 'ODU-1 READY', el: 'ODU-1 ΕΤΟΙΜΗ' },
                observed: { en: 'install complete', el: 'εγκατάσταση ολοκληρωμένη' },
                expected: { en: 'ready for pressure test', el: 'έτοιμη για δοκιμή πίεσης' },
                judge: {
                    q: { en: 'ODU-1 install status?', el: 'Κατάσταση ODU-1;' },
                    opts: [
                        { label: { en: 'Incomplete', el: 'Ημιτελής' }, ok: false, why: { en: '“Incomplete” would mean work left on ODU-1 — but it is ready for the pressure test.', el: 'το «Ημιτελής» θα σήμαινε δουλειά που μένει στην ODU-1 — όμως είναι έτοιμη για δοκιμή πίεσης.' } },
                        { label: { en: 'Ready', el: 'Έτοιμη' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'commissioned', el: 'σε λειτουργία' },
                    gloss: { en: 'installed, tested and signed off — cleared to run', el: 'εγκατεστημένο, ελεγμένο και εγκεκριμένο — έτοιμο για λειτουργία' },
                    pre: { en: 'ODU-1 is fully ', el: 'Η ODU-1 είναι πλήρως ' },
                    post: { en: ' and ready for the pressure test.', el: ' και έτοιμη για δοκιμή πίεσης.' },
                    hint: { en: 'Which word means installed and signed off?', el: 'Ποια λέξη σημαίνει εγκατεστημένο κι εγκεκριμένο;' },
                    options: [
                        { word: { en: 'commissioned', el: 'σε λειτουργία' }, ok: true },
                        { word: { en: 'decommissioned', el: 'εκτός λειτουργίας' }, ok: false, why: { en: 'decommissioned means taken out of service for good — but ODU-1 is newly installed.', el: 'το «εκτός λειτουργίας» σημαίνει αποσυρμένη οριστικά — όμως η ODU-1 μόλις εγκαταστάθηκε.' } },
                        { word: { en: 'condemned', el: 'ακατάλληλη' }, ok: false, why: { en: 'condemned means judged unfit for use — but ODU-1 is ready for the pressure test.', el: 'το «ακατάλληλη» σημαίνει κρίθηκε άχρηστη — όμως η ODU-1 είναι έτοιμη για δοκιμή πίεσης.' } }
                    ]
                }
            },
            // ODU-2 blocked waiting for the 63A breaker — the empty panel slot → electrical.
            // Box hugs the slot; chip above the unit's top edge, ring in the ODU-2/3 gap.
            hvac04_odu2_breaker_wait: {
                anim: 'electrical', anchor: { x: 580, y: 440 }, status: 'danger', order: 2,
                // Ring centred in the ODU-2/ODU-3 gap (125u wide): a phone-scale ring is
                // ±58/±64 scene units, so x 736 still protruded into the ODU-2 keep-clear.
                mark: { w: 124, h: 144, text: { en: 'AWAITING 63A BREAKER', el: 'ΑΝΑΜΟΝΗ ΔΙΑΚΟΠΤΗ 63A' }, dy: -164 }, ringOff: { x: 187, y: 0 },
                reading: { en: 'AWAITING 63A', el: 'ΑΝΑΜΟΝΗ 63A' },
                observed: { en: 'no breaker fitted', el: 'χωρίς ασφαλειοδ.' },
                expected: { en: 'breaker installed', el: 'τοποθετημένος διακόπτης' },
                judge: {
                    q: { en: 'ODU-2 power feed?', el: 'Τροφοδοσία ODU-2;' },
                    opts: [
                        { label: { en: 'Breaker missing', el: 'Λείπει ο διακόπτης' }, ok: true },
                        { label: { en: 'Energised', el: 'Υπό τάση' }, ok: false, why: { en: '“Energised” would mean power reaches ODU-2 — but its 63 A breaker slot is empty.', el: 'το «Υπό τάση» θα σήμαινε ρεύμα στην ODU-2 — όμως η θέση του διακόπτη 63 A είναι άδεια.' } }
                    ]
                },
                note: {
                    term: { en: 'isolated', el: 'απομονωμένη' },
                    gloss: { en: 'disconnected from live power — safe, not energised', el: 'αποσυνδεδεμένη από την τάση — ασφαλής' },
                    pre: { en: 'ODU-2 stays ', el: 'Η ODU-2 παραμένει ' },
                    post: { en: ' until its 63 A breaker is fitted.', el: ' μέχρι να τοποθετηθεί ο διακόπτης 63 A.' },
                    hint: { en: 'Which word means disconnected from power?', el: 'Ποια λέξη σημαίνει αποσυνδεδεμένη από την τάση;' },
                    options: [
                        { word: { en: 'isolated', el: 'απομονωμένη' }, ok: true },
                        { word: { en: 'energised', el: 'υπό τάση' }, ok: false, why: { en: 'energised means live and supplied with power — but ODU-2 has no breaker fitted.', el: 'το «υπό τάση» σημαίνει τροφοδοτείται με ρεύμα — όμως η ODU-2 δεν έχει διακόπτη.' } },
                        { word: { en: 'commissioned', el: 'σε λειτουργία' }, ok: false, why: { en: 'commissioned means cleared to run — but ODU-2 still waits for its 63 A breaker.', el: 'το «σε λειτουργία» σημαίνει έτοιμη να λειτουργήσει — όμως η ODU-2 περιμένει ακόμη τον διακόπτη 63 A.' } }
                    ]
                }
            },
            // ODU-3 tight pipe bend on line 3 — reticle re-anchored onto the kink itself
            // (it used to float on the unit below); chip to its right, ring below-left.
            hvac04_odu3_bend_hazard: {
                anim: 'mark', anchor: { x: 860, y: 205 }, status: 'danger', order: 3,
                mark: { w: 46, h: 41, text: { en: 'TIGHT BEND · LINE 3', el: 'ΚΛΕΙΣΤΗ ΚΑΜΠΗ · ΓΡ. 3' }, dx: 0, dy: -78 }, ringOff: { x: -30, y: 95 },
                reading: { en: 'TIGHT BEND · L3', el: 'ΚΛΕΙΣΤΗ ΚΑΜΠΗ · Γ3' },
                observed: { en: 'kinked pipe run', el: 'τσακισμένη σωλήνωση' },
                expected: { en: 'smooth bend radius', el: 'ομαλή ακτίνα καμπής' },
                judge: {
                    q: { en: 'Line 3 pipe bend?', el: 'Καμπή σωλήνα γραμμής 3;' },
                    opts: [
                        { label: { en: 'Too tight', el: 'Πολύ κλειστή' }, ok: true },
                        { label: { en: 'Acceptable', el: 'Αποδεκτή' }, ok: false, why: { en: '“Acceptable” would mean a wide, smooth bend — but the line 3 pipe is kinked.', el: 'το «Αποδεκτή» θα σήμαινε ομαλή, ανοιχτή καμπύλη — όμως ο σωλήνας της γραμμής 3 έχει τσακίσει.' } }
                    ]
                },
                note: {
                    term: { en: 'restricts', el: 'περιορίζει' },
                    gloss: { en: 'narrows the path and cuts refrigerant flow', el: 'στενεύει τη διαδρομή και κόβει τη ροή' },
                    pre: { en: 'The tight bend on line 3 ', el: 'Η κλειστή καμπή στη γραμμή 3 ' },
                    post: { en: ' the refrigerant flow.', el: ' τη ροή του ψυκτικού.' },
                    hint: { en: 'A tight bend does what to the flow?', el: 'Τι κάνει μια κλειστή καμπή στη ροή;' },
                    options: [
                        { word: { en: 'restricts', el: 'περιορίζει' }, ok: true },
                        { word: { en: 'eases', el: 'διευκολύνει' }, ok: false, why: { en: 'to ease is to let flow pass freely — but a tight bend holds it back.', el: 'το «διευκολύνει» σημαίνει αφήνει τη ροή να περνά ελεύθερα — όμως η στενή καμπύλη την εμποδίζει.' } },
                        { word: { en: 'balances', el: 'εξισορροπεί' }, ok: false, why: { en: 'to balance is to share flow evenly — but a tight bend simply chokes the flow.', el: 'το «εξισορροπεί» σημαίνει μοιράζει τη ροή ομοιόμορφα — όμως η στενή καμπύλη απλώς τη στραγγαλίζει.' } }
                    ]
                }
            },
            // Materials running low (3/8" pipe + supplies) — handover note.
            hvac04_materials_low: {
                anim: 'mark', anchor: { x: 340, y: 680 }, status: 'info', order: 4,
                mark: { w: 194, h: 64, text: { en: 'MATERIALS LOW · 3/8"', el: 'ΥΛΙΚΑ ΧΑΜΗΛΑ · 3/8"' }, dx: 50, dy: -92 }, ringOff: { x: 76, y: -132 },
                reading: { en: 'MATERIALS low', el: 'ΥΛΙΚΑ χαμηλά' },
                observed: { en: '3/8" stock low', el: 'απόθεμα 3/8" χαμηλό' },
                expected: { en: 'enough to finish', el: 'αρκετά για ολοκλήρωση' },
                judge: {
                    q: { en: '3/8" pipe stock?', el: 'Απόθεμα σωλήνα 3/8";' },
                    opts: [
                        { label: { en: 'Running low', el: 'Χαμηλό' }, ok: true },
                        { label: { en: 'Sufficient', el: 'Επαρκές' }, ok: false, why: { en: '“Sufficient” would mean enough 3/8" pipe to finish — but the stock is running low.', el: 'το «Επαρκές» θα σήμαινε αρκετό σωλήνα 3/8" για τη δουλειά — όμως το απόθεμα είναι χαμηλό.' } }
                    ]
                },
                note: {
                    term: { en: 'replenished', el: 'αναπληρωθεί' },
                    gloss: { en: 'restocked back up to working levels', el: 'ανεφοδιασμός στα επίπεδα εργασίας' },
                    pre: { en: 'The 3/8" pipe stock must be ', el: 'Το απόθεμα σωλήνα 3/8" πρέπει να ' },
                    post: { en: ' before the job can finish.', el: ' πριν ολοκληρωθεί η εργασία.' },
                    hint: { en: 'Low stock must be ___ (restocked).', el: 'Το χαμηλό απόθεμα πρέπει να ___ (ανεφοδιαστεί).' },
                    options: [
                        { word: { en: 'replenished', el: 'αναπληρωθεί' }, ok: true },
                        { word: { en: 'returned', el: 'επιστραφεί' }, ok: false, why: { en: 'to return is to send back — but the low 3/8" stock needs topping up.', el: 'το «επιστραφεί» σημαίνει στέλνεται πίσω — όμως το χαμηλό απόθεμα 3/8" χρειάζεται ανεφοδιασμό.' } },
                        { word: { en: 'inspected', el: 'ελεγχθεί' }, ok: false, why: { en: 'to inspect is to check something\'s condition — but the stock is simply too low.', el: 'το «ελεγχθεί» σημαίνει εξετάζεται η κατάσταση — όμως το πρόβλημα είναι η χαμηλή ποσότητα.' } }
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
