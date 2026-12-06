/**
 * AR scene config — HVAC & Refrigeration · Week 1 · Location 0 · Walk-in Cooler Interior.
 *
 * Self-registers into window.AR_SCENES. The overlay engine (ar-overlay.js) is
 * scene-agnostic and reads the config at activation time, so adding a new scene means
 * adding one more js/ar-scenes/ file + a neutral *_target.svg — with NO change to the
 * engine. See docs/AR_SCENE_PLAYBOOK.md for the full pipeline and schema.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-01',
        locationId: 'walk_in_cooler',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg',
        coils: { x: 340, y: 236 },  // connector waypoint (gasket → coils → temp)

        // Background-art device panels the CTA/ring/chip placement passes must
        // not bury (scene coords, 1200×800). The panels are role-exclusive faults —
        // for a role that does NOT see the fault, its reticle is absent and the
        // drawn device is otherwise invisible to those passes.
        keepClear: [
            { x: 250, y: 152, w: 262, h: 112 },  // evaporator unit (fan + housing)
            { x: 645, y: 168, w: 158, h: 62 },   // digital temperature display
            { x: 892, y: 166, w: 188, h: 118 }   // DEFROST · STANDBY control panel
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the card's own displays show
        // their readings, frost glints on the coil, water ripples at the door.
        lively: {
            students: true,
            visuals: {
                // The display's screen (663, 166, 114 x 40), blank on the print.
                temp_display_warning: {
                    kind: 'screen', x: 663, y: 166, w: 114, h: 40, rx: 2,
                    lines: [{ text: { en: '6°C', el: '6°C' }, size: 22 }]
                },
                // The control panel's display (910, 182, 150 x 34); steady, an info clue.
                defrost_timer_fault: {
                    kind: 'screen', x: 910, y: 182, w: 150, h: 34, rx: 2, blink: false,
                    lines: [{ text: { en: 'DEFROST: 8 min', el: 'ΑΠΟΨΥΞΗ: 8 λ.' }, size: 14 }]
                },
                // On the coil's fins (x 268-488, y 194-238), clear of the fan.
                frost_on_evaporator: {
                    kind: 'glint', points: [{ x: 296, y: 212, s: 7 }, { x: 348, y: 228, s: 6 }, { x: 392, y: 204, s: 8 }, { x: 478, y: 226, s: 6 }]
                },
                // On the floor at the door's threshold, flat: the floor recedes steeply there.
                door_propping_evidence: { kind: 'ripple', x: 840, y: 712, rx: 52, ry: 3 }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the cooler's back wall deep in
        // the card with its door, the units on the wall standing proud of it,
        // the shelving in front, frost in the air before it all.
        depth: {
            students: true,
            wall: { y: 700, z: -430 },
            floorNear: 200,
            floor: [{ section: 'room shell', pick: [4, 5] }],
            floorClues: ['door_propping_evidence'],
            parts: [
                { id: 'door', section: 'door + gasket', z: -362, thick: 16, shadow: true, box: { x: 95, y: 235, w: 250, h: 457 }, clues: ['worn_door_gasket'] },
                { id: 'evaporator', section: 'evaporator unit', z: -370, thick: 40, shadow: true, box: { x: 256, y: 152, w: 248, h: 96 }, clues: ['frost_on_evaporator'] },
                { id: 'display', section: 'digital display', z: -395, thick: 16, shadow: true, box: { x: 651, y: 152, w: 138, h: 88 }, clues: ['temp_display_warning'] },
                { id: 'control', section: 'control panel', z: -390, thick: 22, shadow: true, box: { x: 896, y: 166, w: 178, h: 138 }, clues: ['defrost_timer_fault'] },
                { id: 'shelving', section: 'shelving + product', z: -250, thick: 60, shadow: true, box: { x: 378, y: 286, w: 444, h: 408 } },
                { id: 'frost', section: 'faint frost particles', z: -120, box: { x: 495, y: 265, w: 609, h: 159 } }
            ]
        },

        visuals: {
            temp_display_warning: {
                anim: 'gauge', anchor: { x: 720, y: 196 }, status: 'danger', order: 1, ringOff: { x: 0, y: 70 },
                // The default readout climbs from 4.0 °C, inside the 2–4 °C target, and the
                // report's temperature blank is 6 ±0.5: a frame caught early read as a
                // normal value the report then marked wrong (R11). From 5.6 every frame
                // the student can copy is accepted.
                readout: { from: 5.6, to: 6, unit: '°C', decimals: 1 },
                reading: { en: '6°C', el: '6°C' },
                observed: { en: '6°C now', el: '6°C τώρα' },
                expected: { en: '2–4°C target', el: 'στόχος 2–4°C' },
                judge: {
                    q: { en: 'Temperature against target?', el: 'Θερμοκρασία ως προς τον στόχο;' },
                    opts: [
                        { label: { en: 'Out of spec', el: 'Εκτός ορίων' }, ok: true },
                        { label: { en: 'Within spec', el: 'Εντός ορίων' }, ok: false, why: { en: '“Within spec” would mean a reading inside the 2–4 °C target — but the display shows 6 °C.', el: 'το «Εντός ορίων» θα σήμαινε ένδειξη μέσα στον στόχο 2–4 °C — όμως η οθόνη δείχνει 6 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'exceeds', el: 'υπερβαίνει' },
                    gloss: { en: 'rises above the allowed limit', el: 'ξεπερνά το επιτρεπτό όριο' },
                    pre: { en: 'At 6 °C, the cooler ', el: 'Στους 6 °C, ο θάλαμος ' },
                    post: { en: ' the 2–4 °C target.', el: ' τον στόχο των 2–4 °C.' },
                    hint: { en: '6 °C sits above the 4 °C limit — what does the reading do to it?', el: 'Οι 6 °C είναι πάνω από το όριο των 4 °C — τι κάνει η ένδειξη;' },
                    options: [
                        { word: { en: 'exceeds', el: 'υπερβαίνει' }, ok: true },
                        { word: { en: 'meets', el: 'πληροί' }, ok: false, why: { en: 'to meet a target is to reach it exactly — but 6 °C is above the 2–4 °C limit, not on it.', el: 'το «πληροί» σημαίνει φτάνει ακριβώς τον στόχο — όμως οι 6 °C είναι πάνω από το όριο, όχι μέσα σε αυτό.' } },
                        { word: { en: 'holds', el: 'διατηρεί' }, ok: false, why: { en: 'to hold a temperature is to keep it steady in range — but the reading has gone past the limit.', el: 'το «διατηρεί» σημαίνει κρατά σταθερή τη θερμοκρασία εντός ορίων — όμως η ένδειξη έχει ξεπεράσει το όριο.' } }
                    ]
                }
            },
            frost_on_evaporator: {
                anim: 'ice', anchor: { x: 340, y: 238 }, status: 'info', order: 2, fan: { x: 440, y: 216 }, ringOff: { x: 0, y: -120 },
                reading: { en: 'FROST on coil', el: 'ΠΑΓΟΣ στον εξατμιστή' },
                observed: { en: 'coil iced over', el: 'παγωμένος εξατμιστής' },
                expected: { en: 'clear coil', el: 'καθαρός εξατμιστής' },
                judge: {
                    q: { en: 'State of the evaporator coil?', el: 'Κατάσταση του εξατμιστή;' },
                    opts: [
                        { label: { en: 'Iced over', el: 'Παγωμένος' }, ok: true },
                        { label: { en: 'Clear', el: 'Καθαρός' }, ok: false, why: { en: '“Clear” would mean bare fins with no ice — but a thick layer of frost covers the coil.', el: 'το «Καθαρός» θα σήμαινε πτερύγια χωρίς πάγο — όμως ένα παχύ στρώμα πάγου καλύπτει τον εξατμιστή.' } }
                    ]
                },
                note: {
                    term: { en: 'accumulated', el: 'συσσωρευτεί' },
                    gloss: { en: 'built up gradually over time', el: 'μαζεύτηκε σταδιακά με τον χρόνο' },
                    pre: { en: 'A thick layer of frost has ', el: 'Ένα παχύ στρώμα πάγου έχει ' },
                    post: { en: ' on the evaporator coil.', el: ' στον εξατμιστή.' },
                    hint: { en: 'The frost built up slowly over time — it has ___.', el: 'Ο πάγος μαζεύτηκε σιγά-σιγά — έχει ___.' },
                    options: [
                        { word: { en: 'accumulated', el: 'συσσωρευτεί' }, ok: true },
                        { word: { en: 'melted', el: 'λιώσει' }, ok: false, why: { en: 'melted means it turned from ice to water and went away — but the frost is still there, thick on the coil.', el: 'το «λιώσει» σημαίνει έγινε νερό και έφυγε — όμως ο πάγος είναι ακόμη εκεί, παχύς στον εξατμιστή.' } },
                        { word: { en: 'cleared', el: 'καθαρίσει' }, ok: false, why: { en: 'cleared means removed and gone — but the coil is iced over, not clear.', el: 'το «καθαρίσει» σημαίνει αφαιρέθηκε — όμως ο εξατμιστής είναι παγωμένος, όχι καθαρός.' } }
                    ]
                }
            },
            defrost_timer_fault: {
                anim: 'timer', anchor: { x: 985, y: 224 }, status: 'info', order: 3, ringOff: { x: 0, y: 108 },
                reading: { en: 'DEFROST: 8 min', el: 'ΑΠΟΨΥΞΗ: 8 λ.' },
                observed: { en: '8 min cycle', el: 'κύκλος 8 λ.' },
                expected: { en: '25 min cycle', el: 'κύκλος 25 λ.' },
                judge: {
                    q: { en: 'Defrost cycle status?', el: 'Κατάσταση κύκλου απόψυξης;' },
                    opts: [
                        { label: { en: 'Faulted', el: 'Με βλάβη' }, ok: true },
                        { label: { en: 'Normal', el: 'Κανονικό' }, ok: false, why: { en: '“Normal” would mean the 25-minute defrost cycle the setting calls for — but the timer runs for only 8 minutes.', el: 'το «Κανονικό» θα σήμαινε τον κύκλο απόψυξης των 25 λεπτών που ορίζει η ρύθμιση — όμως ο χρονοδιακόπτης τρέχει μόνο 8 λεπτά.' } }
                    ]
                },
                note: {
                    term: { en: 'deviates', el: 'αποκλίνει' },
                    gloss: { en: 'differs from the value the spec requires', el: 'διαφέρει από την απαιτούμενη τιμή' },
                    pre: { en: 'The 8-minute defrost cycle ', el: 'Ο κύκλος απόψυξης των 8 λεπτών ' },
                    post: { en: ' from the 25-minute setting.', el: ' από τη ρύθμιση των 25 λεπτών.' },
                    hint: { en: '8 minutes is not 25 — the cycle ___ from spec.', el: 'Τα 8 λεπτά δεν είναι 25 — ο κύκλος ___ από τις προδιαγραφές.' },
                    options: [
                        { word: { en: 'deviates', el: 'αποκλίνει' }, ok: true },
                        { word: { en: 'matches', el: 'ταιριάζει' }, ok: false, why: { en: 'matches means it is the same as the spec — but 8 minutes is not the 25 the spec requires.', el: 'το «ταιριάζει» σημαίνει είναι ίδιο με τις προδιαγραφές — όμως τα 8 λεπτά δεν είναι τα 25 που απαιτούνται.' } },
                        { word: { en: 'complies', el: 'συμμορφώνεται' }, ok: false, why: { en: 'complies means it follows the spec correctly — but the cycle breaks it.', el: 'το «συμμορφώνεται» σημαίνει ακολουθεί σωστά τις προδιαγραφές — όμως αυτός ο κύκλος τις παραβιάζει.' } }
                    ]
                }
            },
            door_propping_evidence: {
                // Ring lifted above the threshold shimmer — the default (on-anchor) spot
                // sat in the report-CTA's bottom band and got displaced at fit()-time.
                anim: 'infil', anchor: { x: 840, y: 712 }, status: 'info', order: 4, ringOff: { x: 4, y: -80 },
                reading: { en: 'PUDDLE at door', el: 'ΝΕΡΟ στην πόρτα' },
                observed: { en: 'water residue', el: 'κατάλοιπα νερού' },
                expected: { en: 'dry threshold', el: 'στεγνό κατώφλι' },
                judge: {
                    q: { en: 'Threshold at the door?', el: 'Κατώφλι στην πόρτα;' },
                    opts: [
                        { label: { en: 'Wet', el: 'Υγρό' }, ok: true },
                        { label: { en: 'Dry', el: 'Στεγνό' }, ok: false, why: { en: '“Dry” would mean a threshold with no water on it — but there is water on the floor at the door.', el: 'το «Στεγνό» θα σήμαινε κατώφλι χωρίς νερά — όμως στο δάπεδο της πόρτας υπάρχει νερό.' } }
                    ]
                },
                note: {
                    term: { en: 'pooled', el: 'λιμνάσει' },
                    gloss: { en: 'gathered into a standing puddle', el: 'μαζεύτηκε σε στάσιμη λιμνούλα' },
                    pre: { en: 'Water has ', el: 'Νερό έχει ' },
                    post: { en: ' on the floor at the door threshold.', el: ' στο δάπεδο, στο κατώφλι της πόρτας.' },
                    hint: { en: 'The water gathered into a standing puddle — it has ___.', el: 'Το νερό μαζεύτηκε σε στάσιμη λιμνούλα — έχει ___.' },
                    options: [
                        { word: { en: 'pooled', el: 'λιμνάσει' }, ok: true },
                        { word: { en: 'evaporated', el: 'εξατμιστεί' }, ok: false, why: { en: 'evaporated means it turned to vapour and left — but the water is still standing on the floor.', el: 'το «εξατμιστεί» σημαίνει έγινε ατμός και έφυγε — όμως το νερό στέκεται ακόμη στο δάπεδο.' } },
                        { word: { en: 'drained', el: 'στραγγίξει' }, ok: false, why: { en: 'drained means it flowed away through an outlet — but the water is standing, not gone.', el: 'το «στραγγίξει» σημαίνει έφυγε μέσα από αποχέτευση — όμως αυτό το νερό λιμνάζει, δεν έχει φύγει.' } }
                    ]
                }
            },
            worn_door_gasket: {
                anim: 'gasket', anchor: { x: 245, y: 674 }, status: 'beacon', order: 5, root: true,
                reading: { en: 'SEAL: not flush', el: 'ΛΑΣΤΙΧΟ: χαλαρό' },
                observed: { en: 'cracked ~15 cm', el: 'σκισμένο ~15 cm' },
                expected: { en: 'flush, sealed', el: 'ερμητικό κλείσιμο' },
                judge: {
                    q: { en: 'Condition of the door seal?', el: 'Κατάσταση λάστιχου πόρτας;' },
                    opts: [
                        { label: { en: 'Damaged', el: 'Φθαρμένο' }, ok: true },
                        { label: { en: 'Sealed', el: 'Ερμητικό' }, ok: false, why: { en: '“Sealed” would mean the gasket closes flush all round — but it has a 15 cm split and does not sit flush.', el: 'το «Ερμητικό» θα σήμαινε ότι το λάστιχο κλείνει εφαρμοστά παντού — όμως έχει σκίσιμο 15 cm και δεν εφαρμόζει.' } }
                    ]
                },
                note: {
                    term: { en: 'perished', el: 'αποσαθρωθεί' },
                    gloss: { en: 'of rubber: cracked and broken down with age', el: 'για λάστιχο: έχει σκάσει και διαλυθεί με τον χρόνο' },
                    pre: { en: 'The door gasket has ', el: 'Το λάστιχο της πόρτας έχει ' },
                    post: { en: ', leaving a 15 cm split in the seal.', el: ', αφήνοντας ένα σκίσιμο 15 cm στη στεγανοποίηση.' },
                    hint: { en: 'Old rubber that cracks and breaks down has ___.', el: 'Παλιό λάστιχο που σκάει και διαλύεται έχει ___.' },
                    options: [
                        { word: { en: 'perished', el: 'αποσαθρωθεί' }, ok: true },
                        { word: { en: 'tightened', el: 'σφίξει' }, ok: false, why: { en: 'tightened means made firmer or closer — but the gasket is cracked and failing, not firmer.', el: 'το «σφίξει» σημαίνει έγινε πιο σφιχτό — όμως το λάστιχο είναι σκισμένο και χαλασμένο, όχι πιο σφιχτό.' } },
                        { word: { en: 'renewed', el: 'ανανεωθεί' }, ok: false, why: { en: 'renewed means replaced with new — but the seal is old and broken down, not new.', el: 'το «ανανεωθεί» σημαίνει αντικαταστάθηκε με καινούριο — όμως αυτό το λάστιχο είναι παλιό και διαλυμένο, όχι καινούριο.' } }
                    ]
                }
            }
        }
    };

    var R = (window.AR_SCENES = window.AR_SCENES || {});
    var byScn = (R[entry.scenarioId] = R[entry.scenarioId] || {});
    byScn[entry.locationIndex] = entry;   // keyed by index …
    byScn[entry.locationId] = entry;      // … and by locationId, for either lookup
})();
