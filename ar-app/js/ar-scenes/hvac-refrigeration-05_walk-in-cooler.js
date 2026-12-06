/**
 * AR scene config — HVAC & Refrigeration · Scenario 05 · Location 0 · Walk-in Cooler (TEV failure).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * A real diagnosis: the thermostatic expansion valve (TEV) has seized closed →
 * starved evaporator → low suction pressure → cooler temperature climbing, with €3k of
 * seafood at risk. A previous botched "fix" (wrench marks on the old valve seat) is the
 * underlying cause, and a not-exact substitute valve sits in the van.
 *
 * Physics-matched anims:
 *  - suction pressure + cooler temperature are NUMERIC instrument readings → `gauge`
 *  - the seized TEV (root), the previous wrench-mark evidence, and the substitute valve
 *    are physical evidence → scan-reticle `mark`.
 * `hvac05_tev_stuck_closed` is the root (the seized valve everything else stems from).
 *
 * Anchors derived from the neutral target art (1200×800).
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-05',
        locationId: 'walk-in-cooler',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-05_walk-in-cooler_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The FISH/PRAWN/ICE crates are stored stock; the ceiling unit is equipment.
        keepClear: [
            { x: 148, y: 415, w: 158, h: 148 },  // SUCTION (bar) gauge
            { x: 455, y: 255, w: 128, h: 130 },  // TEV / receiver component (stuck valve)
            { x: 933, y: 178, w: 214, h: 122 },  // temperature display (top-right)
            { x: 910, y: 350, w: 266, h: 165 },  // DETAIL — OLD VALVE BODY panel
            { x: 913, y: 538, w: 260, h: 152 }   // VAN TOOLKIT (substitute valve)
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the suction gauge's needle
        // falls to its reading, the display shows the temperature, liquid
        // runs along its line up to the seized valve and no further, a pink
        // marker runs over the substitute's model, and the old body's wrench
        // marks light up one by one.
        lively: {
            students: true,
            visuals: {
                // The gauge (centre 226, 478): 0 bar pointing left, 3 at the top, 6
                // pointing right, as printed. The patch covers the printed needle
                // (parked at about 4.3 bar); the words and numerals under it are
                // drawn again where the print has them.
                hvac05_suction_pressure_low: {
                    kind: 'dial', x: 226, y: 478, cover: 37, needle: 44, face: '#fff', needleColor: '#3a4048',
                    min: 0, max: 6, start: 180, sweep: 180, from: 2.5, value: 0.5, flutter: 0.25,
                    labels: [
                        { text: 'SUCTION (bar)', x: 226, y: 442, size: 11, fill: '#222', bold: true },
                        { text: '3', x: 226, y: 458, size: 12, fill: '#222' },
                        { text: '0', x: 189.3, y: 494, size: 12, fill: '#222' },
                        { text: '6', x: 261.3, y: 494, size: 12, fill: '#222' }
                    ]
                },
                // The display's screen (952, 194, 176 x 60), blank on the print.
                hvac05_temp_climbing: {
                    kind: 'screen', x: 952, y: 194, w: 176, h: 60, rx: 2,
                    lines: [{ text: { en: '+5°C', el: '+5°C' }, size: 30 }]
                },
                // Along the liquid line, from the wall flange to the valve's inlet: it stops there.
                hvac05_tev_stuck_closed: { kind: 'flow', base: 'hide', path: [[905, 420], [460, 420], [460, 336], [474, 336]] },
                // The substitute's model and capacity (the valve at 1050, 628), pink on the brass.
                hvac05_substitute_valve_van: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [{ x: 1050, y: 627.5, w: 34, h: 11 }, { x: 1050, y: 670.5, w: 26, h: 10 }]
                },
                // The old body's three gouges and its chewed corner (the detail at 960, 390).
                hvac05_previous_repair_marks: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 1034, y: 423.5, w: 25, h: 4, rotate: 14 }, { x: 1037, y: 430.5, w: 27, h: 4, rotate: 12.8 },
                        { x: 1072, y: 437, w: 21, h: 4, rotate: -14 }, { x: 1086, y: 422, w: 12, h: 16 }
                    ]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others
        // are plausible ESP confusions. Observation-level only — each finding reports
        // what is seen at ITS OWN clue, NEVER the diagnosis chaining the clues together.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the cooler's walls deep in the
        // card with the door, the panel and the card on them, the evaporator
        // and its circuit coming forward to the gauge, the shelving and the
        // van's toolkit standing in front. The suction gauge's reading is
        // marked below it: its box reaches down to it.
        depth: {
            students: true,
            wall: { y: 700, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor' }],
            parts: [
                { id: 'card', section: '── Previous wrench-mark detail card', z: -412, shadow: true, box: { x: 916, y: 346, w: 268, h: 168 }, clues: ['hvac05_previous_repair_marks'] },
                { id: 'door', section: '── Insulated door at the left', z: -410, thick: 12, shadow: true, box: { x: 10, y: 160, w: 120, h: 548 } },
                { id: 'thermometer', section: '── Digital thermometer panel', z: -398, thick: 14, shadow: true, box: { x: 936, y: 176, w: 208, h: 128 }, clues: ['hvac05_temp_climbing'] },
                { id: 'evaporator', section: '── Evaporator hung from the ceiling', z: -380, thick: 40, shadow: true, box: { x: 419, y: 138, w: 382, h: 129 } },
                { id: 'circuit', section: '── Refrigerant circuit', z: -360, thick: 8, shadow: true, box: { x: 155, y: 243, w: 761, h: 200 }, clues: ['hvac05_tev_stuck_closed'] },
                { id: 'gauge', section: '── Suction pressure gauge', z: -350, thick: 12, shadow: true, box: { x: 150, y: 398, w: 152, h: 198 }, clues: ['hvac05_suction_pressure_low'] }, // keep box
                { id: 'toolkit', section: '── Substitute valve in the van toolkit', z: -320, thick: 40, shadow: true, box: { x: 916, y: 536, w: 268, h: 168 }, clues: ['hvac05_substitute_valve_van'] },
                { id: 'shelving', section: '── Shelving with the at-risk seafood stock', z: -300, thick: 40, shadow: true, box: { x: 357, y: 553, w: 208, h: 149 } }
            ]
        },

        visuals: {
            // Seized thermostatic expansion valve at the evaporator inlet — the ROOT cause.
            // Reticle hugs dome + body + ports; chip on the clear wall to its left.
            hvac05_tev_stuck_closed: {
                anim: 'mark', anchor: { x: 520, y: 308 }, status: 'beacon', order: 1, root: true,
                mark: { w: 52, h: 66, text: { en: 'TEV SEIZED', el: 'TEV ΚΟΛΛΗΜΕΝΗ' }, dx: -130, dy: -10 }, ringOff: { x: -90, y: 197 },
                reading: { en: 'TEV seized', el: 'TEV μπλοκαρισμένη' },
                observed: { en: 'valve stuck shut', el: 'βαλβίδα κλειστή' },
                expected: { en: 'valve modulating', el: 'βαλβίδα ρυθμίζει' },
                judge: {
                    q: { en: 'Expansion valve (TEV)?', el: 'Εκτονωτική βαλβίδα (TEV);' },
                    opts: [
                        { label: { en: 'Seized shut', el: 'Μπλοκαρισμένη' }, ok: true },
                        { label: { en: 'Modulating', el: 'Ρυθμίζει' }, ok: false, why: { en: '“Modulating” would mean the valve opens and closes to meter refrigerant — but it is stuck shut and does not move.', el: 'το «Ρυθμίζει» θα σήμαινε ότι η βαλβίδα ανοιγοκλείνει και δοσομετρεί το ψυκτικό — όμως έχει κολλήσει κλειστή και δεν κινείται.' } }
                    ]
                },
                note: {
                    term: { en: 'jammed', el: 'μαγκώσει' },
                    gloss: { en: 'stuck fast, unable to move', el: 'κόλλησε, δεν μπορεί να κινηθεί' },
                    pre: { en: 'The thermostatic expansion valve has ', el: 'Η εκτονωτική βαλβίδα έχει ' },
                    post: { en: ' shut and no longer modulates.', el: ' κλειστή και δεν ρυθμίζει πλέον.' },
                    hint: { en: 'Stuck fast and unable to move — the valve has ___.', el: 'Κόλλησε και δεν κινείται — η βαλβίδα έχει ___.' },
                    options: [
                        { word: { en: 'jammed', el: 'μαγκώσει' }, ok: true },
                        { word: { en: 'opened', el: 'ανοίξει' }, ok: false, why: { en: 'opened means moved to let flow through — but the valve is stuck shut and no longer modulates.', el: 'το «ανοίξει» σημαίνει κινήθηκε για να αφήσει ροή — όμως η βαλβίδα είναι κλειστή και δεν ρυθμίζει πλέον.' } },
                        { word: { en: 'loosened', el: 'χαλαρώσει' }, ok: false, why: { en: 'loosened means freed up and moving easily — but the valve is stuck fast, not moving at all.', el: 'το «χαλαρώσει» σημαίνει ελευθερώθηκε και κινείται εύκολα — όμως η βαλβίδα είναι κολλημένη, δεν κινείται καθόλου.' } }
                    ]
                }
            },
            // Suction pressure 0.5 bar (normal 2-3) — readout as a badge UNDER the dial so
            // the needle and scale stay visible (it used to sit on the dial face).
            hvac05_suction_pressure_low: {
                anim: 'gauge', anchor: { x: 244, y: 592 }, status: 'danger', order: 2,
                readout: { from: 2.5, to: 0.5, unit: ' bar', decimals: 1, chip: 'NORMAL<br>2–3 bar' },
                ringOff: { x: -18, y: -232 },
                reading: { en: '0.5 bar', el: '0.5 bar' },
                observed: { en: '0.5 bar', el: '0.5 bar' },
                expected: { en: '2–3 bar normal', el: 'φυσιολ. 2–3 bar' },
                judge: {
                    q: { en: 'Suction pressure?', el: 'Πίεση αναρρόφησης;' },
                    opts: [
                        { label: { en: 'Below normal', el: 'Κάτω από το φυσιολογικό' }, ok: true },
                        { label: { en: 'Normal', el: 'Φυσιολογική' }, ok: false, why: { en: '“Normal” would mean a suction reading of 2–3 bar — but the gauge shows only 0.5 bar.', el: 'το «Φυσιολογική» θα σήμαινε πίεση αναρρόφησης 2–3 bar — όμως το μανόμετρο δείχνει μόλις 0.5 bar.' } }
                    ]
                },
                note: {
                    term: { en: 'plunged', el: 'βυθιστεί' },
                    gloss: { en: 'dropped suddenly and steeply', el: 'έπεσε απότομα και πολύ' },
                    pre: { en: 'The suction pressure has ', el: 'Η πίεση αναρρόφησης έχει ' },
                    post: { en: ' to 0.5 bar, well below the 2–3 bar normal.', el: ' στα 0.5 bar, πολύ κάτω από τα φυσιολογικά 2–3 bar.' },
                    hint: { en: '0.5 is far below 2–3 — the pressure has ___.', el: 'Τα 0.5 είναι πολύ κάτω από τα 2–3 — η πίεση έχει ___.' },
                    options: [
                        { word: { en: 'plunged', el: 'βυθιστεί' }, ok: true },
                        { word: { en: 'risen', el: 'ανέβει' }, ok: false, why: { en: 'risen means gone up — but 0.5 bar is far below the 2–3 bar normal, it has gone down.', el: 'το «ανέβει» σημαίνει πήγε πάνω — όμως τα 0.5 bar είναι πολύ κάτω από τα φυσιολογικά 2–3 bar, έχει πέσει.' } },
                        { word: { en: 'held', el: 'διατηρηθεί' }, ok: false, why: { en: 'to hold is to stay steady in range — but the reading has dropped well below normal.', el: 'το «διατηρηθεί» σημαίνει μένει σταθερή εντός ορίων — όμως η ένδειξη έχει πέσει πολύ κάτω από το φυσιολογικό.' } }
                    ]
                }
            },
            // Cooler temperature climbing to +5°C — readout in-situ on the dark panel display.
            hvac05_temp_climbing: {
                anim: 'gauge', anchor: { x: 1040, y: 224 }, status: 'danger', order: 3,
                readout: { from: 1, to: 5, unit: '°C', decimals: 1, chip: 'TARGET<br>0–4°C' },
                ringOff: { x: -136, y: 0 },
                reading: { en: '+5°C', el: '+5°C' },
                observed: { en: '+5°C, climbing', el: '+5°C, ανεβαίνει' },
                expected: { en: '0–4°C target', el: 'στόχος 0–4°C' },
                judge: {
                    q: { en: 'Cooler temperature?', el: 'Θερμοκρασία θαλάμου;' },
                    opts: [
                        { label: { en: 'Above target', el: 'Πάνω από τον στόχο' }, ok: true },
                        { label: { en: 'On target', el: 'Στον στόχο' }, ok: false, why: { en: '“On target” would mean a cooler between 0 and 4 °C — but it reads +5 °C and is still rising.', el: 'το «Στον στόχο» θα σήμαινε θάλαμο μεταξύ 0 και 4 °C — όμως η ένδειξη είναι +5 °C και συνεχίζει να ανεβαίνει.' } }
                    ]
                },
                note: {
                    term: { en: 'creeping', el: 'σκαρφαλώνει' },
                    gloss: { en: 'rising slowly and steadily', el: 'ανεβαίνει αργά και σταθερά' },
                    pre: { en: 'The cooler temperature is ', el: 'Η θερμοκρασία του θαλάμου ' },
                    post: { en: ' above the 0–4 °C target, now at +5 °C.', el: ' πάνω από τον στόχο 0–4 °C, τώρα στους +5 °C.' },
                    hint: { en: 'Slowly and steadily rising past target — the temperature is ___.', el: 'Ανεβαίνει αργά και σταθερά πάνω από τον στόχο — η θερμοκρασία ___.' },
                    options: [
                        { word: { en: 'creeping', el: 'σκαρφαλώνει' }, ok: true },
                        { word: { en: 'holding', el: 'σταθεροποιείται' }, ok: false, why: { en: 'holding means staying steady in range — but the temperature has risen past target to +5 °C.', el: 'το «σταθεροποιείται» σημαίνει μένει σταθερή εντός ορίων — όμως η θερμοκρασία έχει ανέβει πάνω από τον στόχο στους +5 °C.' } },
                        { word: { en: 'falling', el: 'πέφτει' }, ok: false, why: { en: 'falling means dropping — but the reading is climbing above the 0–4 °C target, not dropping.', el: 'το «πέφτει» σημαίνει κατεβαίνει — όμως η ένδειξη ανεβαίνει πάνω από τον στόχο 0–4 °C, δεν κατεβαίνει.' } }
                    ]
                }
            },
            // Substitute valve in the van toolkit — not an exact match (status note).
            hvac05_substitute_valve_van: {
                anim: 'mark', anchor: { x: 1050, y: 620 }, status: 'info', order: 4,
                mark: { w: 134, h: 84, text: { en: 'SUBSTITUTE · NOT EXACT', el: 'ΥΠΟΚΑΤ. · ΟΧΙ ΑΚΡΙΒΕΣ' }, dy: -104 }, ringOff: { x: -168, y: 40 },
                reading: { en: 'SUBSTITUTE · not exact', el: 'ΥΠΟΚΑΤ. · όχι ακριβές' },
                observed: { en: 'not an exact match', el: 'όχι ακριβές ταίριασμα' },
                expected: { en: 'exact replacement', el: 'ακριβές ανταλλακτικό' },
                judge: {
                    q: { en: 'Replacement valve in the van?', el: 'Ανταλλ. βαλβίδα στο βαν;' },
                    opts: [
                        { label: { en: 'Not an exact match', el: 'Όχι ακριβές' }, ok: true },
                        { label: { en: 'Exact match', el: 'Ακριβές' }, ok: false, why: { en: '“Exact match” would mean the same valve model as the original — but the valve in the van is a substitute.', el: 'το «Ακριβές» θα σήμαινε το ίδιο μοντέλο βαλβίδας με την αρχική — όμως η βαλβίδα στο βαν είναι υποκατάστατο.' } }
                    ]
                },
                note: {
                    term: { en: 'approximates', el: 'προσεγγίζει' },
                    gloss: { en: 'is close to, but not exactly the same as', el: 'μοιάζει πολύ, αλλά δεν είναι ακριβώς ίδιο' },
                    pre: { en: "The van's replacement valve only ", el: 'Η ανταλλακτική βαλβίδα στο βαν απλώς ' },
                    post: { en: ' the original — not an exact match.', el: ' την αρχική — όχι ακριβές ταίριασμα.' },
                    hint: { en: 'Close to the original but not identical — it only ___ it.', el: 'Μοιάζει με την αρχική αλλά δεν είναι ίδια — απλώς την ___.' },
                    options: [
                        { word: { en: 'approximates', el: 'προσεγγίζει' }, ok: true },
                        { word: { en: 'matches', el: 'ταιριάζει' }, ok: false, why: { en: 'to match is to fit exactly the same — but the van valve is only close, not an exact match.', el: 'το «ταιριάζει» σημαίνει εφαρμόζει ακριβώς ίδιο — όμως η βαλβίδα στο βαν απλώς μοιάζει, δεν είναι ακριβές ταίριασμα.' } },
                        { word: { en: 'duplicates', el: 'αναπαράγει' }, ok: false, why: { en: 'to duplicate is to be an identical copy — but the valve only resembles the original, it is not identical.', el: 'το «αναπαράγει» σημαίνει είναι πανομοιότυπο αντίγραφο — όμως αυτή η βαλβίδα απλώς μοιάζει με την αρχική, δεν είναι ίδια.' } }
                    ]
                }
            },
            // Previous wrench taps on the old valve seat — the wall-pinned detail card.
            hvac05_previous_repair_marks: {
                anim: 'mark', anchor: { x: 1050, y: 430 }, status: 'info', order: 5,
                mark: { w: 136, h: 86, text: { en: 'PRIOR WRENCH DAMAGE', el: 'ΠΡΟΗΓ. ΦΘΟΡΑ ΚΛΕΙΔΙΟΥ' }, dy: -104 }, ringOff: { x: -168, y: 40 },
                reading: { en: 'WRENCH marks', el: 'ΣΗΜΑΔΙΑ κλειδιού' },
                observed: { en: 'old seat wrench-marked', el: 'παλιά έδρα χτυπημένη' },
                expected: { en: 'clean seat', el: 'καθαρή έδρα' },
                judge: {
                    q: { en: 'Old valve seat?', el: 'Παλιά έδρα βαλβίδας;' },
                    opts: [
                        { label: { en: 'Prior damage', el: 'Προηγ. φθορά' }, ok: true },
                        { label: { en: 'Clean', el: 'Καθαρή' }, ok: false, why: { en: '“Clean” would mean an undamaged valve seat — but the old seat shows wrench marks from an earlier repair.', el: 'το «Καθαρή» θα σήμαινε έδρα βαλβίδας χωρίς ζημιά — όμως η παλιά έδρα έχει σημάδια κλειδιού από παλαιότερη επισκευή.' } }
                    ]
                },
                note: {
                    term: { en: 'bears', el: 'φέρει' },
                    gloss: { en: 'shows or carries on its surface', el: 'φέρει, έχει πάνω στην επιφάνειά της' },
                    pre: { en: 'The old valve seat ', el: 'Η παλιά έδρα της βαλβίδας ' },
                    post: { en: ' wrench marks from a previous repair attempt.', el: ' σημάδια κλειδιού από προηγούμενη απόπειρα επισκευής.' },
                    hint: { en: 'It carries marks on its surface — the seat ___ them.', el: 'Έχει σημάδια στην επιφάνειά της — η έδρα τα ___.' },
                    options: [
                        { word: { en: 'bears', el: 'φέρει' }, ok: true },
                        { word: { en: 'lacks', el: 'στερείται' }, ok: false, why: { en: 'to lack is to be without them — but the old seat plainly shows wrench marks, it does not lack them.', el: 'το «στερείται» σημαίνει είναι χωρίς αυτά — όμως η παλιά έδρα δείχνει φανερά σημάδια κλειδιού, δεν τα στερείται.' } },
                        { word: { en: 'hides', el: 'κρύβει' }, ok: false, why: { en: 'to hide is to keep them out of sight — but the wrench marks are visible on the seat, not concealed.', el: 'το «κρύβει» σημαίνει τα κρατά κρυμμένα — όμως τα σημάδια κλειδιού είναι ορατά στην έδρα, δεν είναι κρυμμένα.' } }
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
