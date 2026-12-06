/**
 * AR scene config — HVAC & Refrigeration · Scenario 04 · Location 1 · Indoor Units Area (corridor).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Indoor side of the VRF handover: a hotel corridor with rooms at different stages.
 * Room 105 has a genuine condensate-drain problem (standing water in the drip tray)
 * → `leak` (fluid physics). The rest are coordination STATUS flags (Room 207 awaiting
 * fittings, floors 3-4 open for the night shift, tool-storage location) → `mark`.
 * No single in-scene root (handover/coordination), so every role gets the nudge.
 *
 * Anchors derived from the neutral target art (1200×800).
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-04',
        locationId: 'indoor_units_area',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-04_indoor_units_area_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800):
        // signage, devices and tools. The doors/elevator are structure (the card may
        // sit on the door body — only their room-number plates are protected).
        keepClear: [
            { x: 135, y: 218, w: 122, h: 42 },   // wall split-unit above door 105
            { x: 718, y: 193, w: 96, h: 48 },    // wall split-unit (room 207)
            { x: 963, y: 288, w: 150, h: 118 },  // FLOORS 3 / 4 directory sign
            { x: 38, y: 708, w: 164, h: 80 },    // TOOLBOX
            { x: 990, y: 672, w: 152, h: 120 },  // PIPE BENDER (lever tube bender on the floor)
            { x: 130, y: 300, w: 82, h: 38 },    // room 105 door plate
            { x: 775, y: 285, w: 82, h: 38 },    // room 207 door plate
            { x: 525, y: 262, w: 148, h: 38 },   // F3 / F4 elevator sign
            { x: 135, y: 648, w: 132, h: 36 }    // room 105 condensate drain tray
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the ceiling lights and the
        // lift's floor display glow, the standing water in 105's tray
        // ripples, dashes run round 207's bare pipe stubs, and a marker runs
        // over the two floors the directory opens; a pin marks where the tools
        // are kept.
        lively: {
            students: true,
            glows: [
                { x: 320, y: 106, rx: 80, ry: 26, color: '#fff3c4', min: 0.1, max: 0.28, period: 4.2 },
                { x: 600, y: 106, rx: 80, ry: 26, color: '#fff3c4', min: 0.1, max: 0.28, period: 4.2, phase: 1.4 },
                { x: 880, y: 106, rx: 80, ry: 26, color: '#fff3c4', min: 0.1, max: 0.28, period: 4.2, phase: 2.8 },
                { x: 600, y: 280, rx: 54, ry: 18, color: '#ffae33', min: 0.08, max: 0.22, period: 2.6 }
            ],
            visuals: {
                // The water in the drip tray (130-270 x 660-676).
                hvac04_room105_drain: { kind: 'ripple', x: 208, y: 665, rx: 44, ry: 3.5, n: 2, period: 3.2 },
                // Round the two unconnected stubs' ends (728-746 x 228-246), inside the unit's part.
                hvac04_room207_parts: { kind: 'slot', base: 'hide', x: 720, y: 232, w: 34, h: 15, rx: 3 },
                // The directory's two lines, F3 and F4.
                hvac04_floor3_available: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 1026.5, y: 339.5, w: 81, h: 13 }, { x: 1026.5, y: 365.5, w: 81, h: 13 }
                    ]
                },
                // A pin on the toolbox's lid (44-196 x 714-778).
                hvac04_tools_location: { kind: 'pin', base: 'hide', x: 120, y: 716, r: 9, h: 28 }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call — which, for the positive STATUS flags here, is the
        // "all good" call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others
        // are plausible ESP confusions. Observation-level only; NEVER the cause/fix.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the corridor's wall deep in the
        // card with its doors and the lift, the indoor units and the sign
        // standing proud of it, the tray, the toolbox and the bender on the
        // floor in front.
        depth: {
            students: true,
            wall: { y: 640, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Back wall', pick: [1, 2] }],
            parts: [
                { id: 'lift', section: 'Center: guest elevator', z: -416, thick: 10, shadow: true, box: { x: 510, y: 256, w: 200, h: 388 } },
                { id: 'door105', section: 'Room 105 door', z: -410, thick: 10, shadow: true, box: { x: 96, y: 256, w: 148, h: 388 } },
                { id: 'door207', section: 'Room 207 partial install', children: [0, 1, 2, 3, 4, 5], z: -410, thick: 10, shadow: true, box: { x: 746, y: 256, w: 148, h: 388 } },
                { id: 'sign', section: 'Floor 3 / 4 access directory', z: -404, thick: 8, shadow: true, box: { x: 947, y: 277, w: 178, h: 120 }, clues: ['hvac04_floor3_available'] },
                { id: 'unit105', section: 'Indoor unit above 105 door', z: -386, thick: 30, shadow: true, box: { x: 137, y: 217, w: 116, h: 42 } },
                { id: 'unit207', section: 'Room 207 partial install', children: [6, 7, 8, 9, 10], z: -386, thick: 30, shadow: true, box: { x: 717, y: 197, w: 96, h: 51 }, clues: ['hvac04_room207_parts'] },
                { id: 'tray', section: 'Drip tray with standing water', base: 677, box: { x: 127, y: 657, w: 146, h: 22 }, clues: ['hvac04_room105_drain'] },
                { id: 'bender', section: 'Floor 3 corridor tools', base: 788, thick: 10, shadow: true, box: { x: 990, y: 670, w: 196, h: 120 } },
                { id: 'toolbox', section: 'Toolbox foreground bottom-left', base: 790, thick: 30, shadow: true, box: { x: 28, y: 697, w: 188, h: 95 }, clues: ['hvac04_tools_location'] }
            ]
        },

        visuals: {
            // Room 105 condensate-drain issue — standing water in the drip tray → leak.
            hvac04_room105_drain: {
                anim: 'leak', anchor: { x: 200, y: 660 }, status: 'danger', order: 1,
                mark: { r: 40, text: { en: '105 DRAIN · WATER', el: '105 ΑΠΟΧ. · ΝΕΡΟ' }, dx: 100, dy: 74, fall: 40, dir: 1 }, ringOff: { x: 120, y: 0 },
                reading: { en: '105 drain · water', el: '105 αποχ. · νερό' },
                observed: { en: 'standing water in tray', el: 'λιμνάζον νερό στη λεκάνη' },
                expected: { en: 'tray drains dry', el: 'στεγνή λεκάνη' },
                judge: {
                    q: { en: 'Room 105 drip tray?', el: 'Λεκάνη συμπυκν. δωμ. 105;' },
                    opts: [
                        { label: { en: 'Standing water', el: 'Λιμνάζον νερό' }, ok: true },
                        { label: { en: 'Draining', el: 'Αποστραγγίζει' }, ok: false, why: { en: '“Draining” would mean the tray empties and stays dry — but water is standing in the room 105 tray.', el: 'το «Αποστραγγίζει» θα σήμαινε ότι η λεκάνη αδειάζει και μένει στεγνή — όμως στη λεκάνη του δωματίου 105 στέκεται νερό.' } }
                    ]
                },
                note: {
                    term: { en: 'stagnating', el: 'λιμνάζει' },
                    gloss: { en: 'sitting still, not flowing or draining', el: 'μένει ακίνητο, δεν ρέει ούτε αποστραγγίζεται' },
                    pre: { en: 'Water is ', el: 'Νερό ' },
                    post: { en: ' in the room 105 drip tray instead of draining away.', el: ' στη λεκάνη του δωματίου 105 αντί να αποστραγγίζεται.' },
                    hint: { en: 'The water sits still and will not drain — it is ___.', el: 'Το νερό μένει ακίνητο και δεν φεύγει — ___.' },
                    options: [
                        { word: { en: 'stagnating', el: 'λιμνάζει' }, ok: true },
                        { word: { en: 'draining', el: 'αποστραγγίζεται' }, ok: false, why: { en: 'draining means flowing away through the outlet — but the water is sitting still in the tray, not leaving it.', el: 'το «αποστραγγίζεται» σημαίνει φεύγει μέσα από την έξοδο — όμως το νερό μένει ακίνητο στη λεκάνη, δεν φεύγει.' } },
                        { word: { en: 'evaporating', el: 'εξατμίζεται' }, ok: false, why: { en: 'evaporating means turning to vapour and disappearing — but the water is still pooled in the tray, not vanishing.', el: 'το «εξατμίζεται» σημαίνει γίνεται ατμός και εξαφανίζεται — όμως το νερό είναι ακόμη λιμνασμένο στη λεκάνη, δεν εξαφανίζεται.' } }
                    ]
                }
            },
            // Room 207 mounted but missing fittings — install-status flag.
            hvac04_room207_parts: {
                // Frames the mounted bracket + dangling stubs (the incomplete install).
                anim: 'mark', anchor: { x: 765, y: 225 }, status: 'danger', order: 2,
                mark: { w: 53, h: 40, text: { en: '207 NO FITTINGS', el: '207 ΧΩΡΙΣ ΡΑΚΟΡ' }, dy: -88 }, ringOff: { x: -150, y: 0 },
                reading: { en: '207 no fittings', el: '207 χωρίς ρακόρ' },
                observed: { en: 'fittings missing', el: 'λείπουν τα ρακόρ' },
                expected: { en: 'fittings installed', el: 'τοποθετημένα ρακόρ' },
                judge: {
                    q: { en: 'Room 207 install?', el: 'Εγκατάσταση δωμ. 207;' },
                    opts: [
                        { label: { en: 'Incomplete', el: 'Ημιτελής' }, ok: true },
                        { label: { en: 'Complete', el: 'Ολοκληρωμένη' }, ok: false, why: { en: '“Complete” would mean the unit is mounted and piped up — but the room 207 unit has no pipe fittings yet.', el: 'το «Ολοκληρωμένη» θα σήμαινε μονάδα τοποθετημένη και συνδεδεμένη με σωληνώσεις — όμως η μονάδα του δωματίου 207 δεν έχει ακόμη ρακόρ.' } }
                    ]
                },
                note: {
                    term: { en: 'lacks', el: 'στερείται' },
                    gloss: { en: 'is missing, does not yet have', el: 'του λείπουν, δεν έχει ακόμη' },
                    pre: { en: 'The room 207 unit is mounted but still ', el: 'Η μονάδα του δωματίου 207 είναι τοποθετημένη αλλά ακόμη ' },
                    post: { en: ' its pipe fittings.', el: ' τα ρακόρ της.' },
                    hint: { en: 'Mounted, but its fittings are missing — the unit ___ them.', el: 'Τοποθετημένη, αλλά λείπουν τα ρακόρ — η μονάδα ___ αυτά.' },
                    options: [
                        { word: { en: 'lacks', el: 'στερείται' }, ok: true },
                        { word: { en: 'has', el: 'διαθέτει' }, ok: false, why: { en: 'to have something is to possess it — but the unit\'s fittings are missing, so it does not have them.', el: 'το «διαθέτει» σημαίνει κατέχει κάτι — όμως τα ρακόρ της μονάδας λείπουν, άρα δεν τα διαθέτει.' } },
                        { word: { en: 'rejects', el: 'απορρίπτει' }, ok: false, why: { en: 'to reject is to refuse to accept something — but the fittings are simply not there yet, not turned away.', el: 'το «απορρίπτει» σημαίνει αρνείται να δεχτεί κάτι — όμως τα ρακόρ απλώς δεν έχουν τοποθετηθεί ακόμη, δεν απορρίπτονται.' } }
                    ]
                }
            },
            // Floors 3-4 open for the night shift — availability flag.
            hvac04_floor3_available: {
                anim: 'mark', anchor: { x: 1035, y: 335 }, status: 'info', order: 3,
                mark: { w: 89, h: 59, text: { en: 'F3-4 AVAILABLE', el: 'ΟΡ. 3-4 ΔΙΑΘΕΣΙΜΟΙ' }, dy: 130 }, ringOff: { x: -110, y: 0 },
                reading: { en: 'F3–4 AVAILABLE', el: 'ΟΡ. 3–4 ΔΙΑΘΕΣΙΜΟΙ' },
                observed: { en: 'open for the night shift', el: 'ανοιχτοί για νυχτ. βάρδια' },
                expected: { en: 'cleared for work', el: 'εγκεκρ. για εργασία' },
                judge: {
                    q: { en: 'Floors 3–4 access?', el: 'Πρόσβαση ορόφων 3–4;' },
                    opts: [
                        { label: { en: 'Unavailable', el: 'Μη διαθέσιμοι' }, ok: false, why: { en: '“Unavailable” would mean floors 3–4 are closed to the night shift — but the handover marks them open and cleared for work.', el: 'το «Μη διαθέσιμοι» θα σήμαινε ότι οι όροφοι 3–4 είναι κλειστοί για τη νυχτερινή βάρδια — όμως η παράδοση τους δείχνει ανοιχτούς και εγκεκριμένους για εργασία.' } },
                        { label: { en: 'Available', el: 'Διαθέσιμοι' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'released', el: 'ελευθερωθεί' },
                    gloss: { en: 'freed and made available for use', el: 'έχουν ελευθερωθεί και είναι διαθέσιμοι' },
                    pre: { en: 'Floors 3 and 4 have been ', el: 'Οι όροφοι 3 και 4 έχουν ' },
                    post: { en: ' for the night shift to work.', el: ' για να εργαστεί η νυχτερινή βάρδια.' },
                    hint: { en: 'Freed and made available for work — the floors have been ___.', el: 'Ελεύθεροι και διαθέσιμοι για εργασία — οι όροφοι έχουν ___.' },
                    options: [
                        { word: { en: 'released', el: 'ελευθερωθεί' }, ok: true },
                        { word: { en: 'sealed', el: 'σφραγιστεί' }, ok: false, why: { en: 'sealed means closed off and barred from entry — but floors 3 and 4 are open for the night shift to work.', el: 'το «σφραγιστεί» σημαίνει κλειστοί και απαγορευμένοι για είσοδο — όμως οι όροφοι 3 και 4 είναι ανοιχτοί για τη νυχτερινή βάρδια.' } },
                        { word: { en: 'occupied', el: 'καταληφθεί' }, ok: false, why: { en: 'occupied means taken and in use by others — but the floors have been freed for the night shift.', el: 'το «καταληφθεί» σημαίνει πιασμένοι και σε χρήση από άλλους — όμως αυτοί οι όροφοι έχουν παραχωρηθεί στη νυχτερινή βάρδια.' } }
                    ]
                }
            },
            // Tool storage location — handover note.
            hvac04_tools_location: {
                anim: 'mark', anchor: { x: 120, y: 745 }, status: 'info', order: 4,
                mark: { w: 84, h: 39, text: { en: 'TOOLS HERE', el: 'ΕΡΓΑΛΕΙΑ ΕΔΩ' }, dy: -70 }, ringOff: { x: -52, y: -116 },
                reading: { en: 'TOOLS HERE', el: 'ΕΡΓΑΛΕΙΑ ΕΔΩ' },
                observed: { en: 'storage point noted', el: 'σημείο φύλαξης σημειωμ.' },
                expected: { en: 'location logged for handover', el: 'καταγρ. για παράδοση' },
                judge: {
                    q: { en: 'Tool storage location?', el: 'Θέση φύλαξης εργαλείων;' },
                    opts: [
                        { label: { en: 'Not noted', el: 'Μη σημειωμένη' }, ok: false, why: { en: '“Not noted” would mean nobody recorded where the tools are — but the storage point is marked and logged for the handover.', el: 'το «Μη σημειωμένη» θα σήμαινε ότι κανείς δεν κατέγραψε πού είναι τα εργαλεία — όμως το σημείο φύλαξης είναι σημαδεμένο και καταγεγραμμένο για την παράδοση.' } },
                        { label: { en: 'Logged', el: 'Καταγεγραμμένη' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'designated', el: 'καθοριστεί' },
                    gloss: { en: 'officially marked out and assigned', el: 'έχει οριστεί και καθοριστεί επίσημα' },
                    pre: { en: 'The tool-storage point has been ', el: 'Το σημείο φύλαξης εργαλείων έχει ' },
                    post: { en: ' and logged for the handover.', el: ' και καταγραφεί για την παράδοση.' },
                    hint: { en: 'Officially marked out and assigned a spot — it has been ___.', el: 'Έχει οριστεί και καθοριστεί επίσημα μια θέση — έχει ___.' },
                    options: [
                        { word: { en: 'designated', el: 'καθοριστεί' }, ok: true },
                        { word: { en: 'hidden', el: 'αποκρυφτεί' }, ok: false, why: { en: 'hidden means kept out of sight — but the storage point is marked and logged for the handover, not concealed.', el: 'το «αποκρυφτεί» σημαίνει κρατημένο εκτός ορατότητας — όμως το σημείο φύλαξης είναι σημειωμένο και καταγεγραμμένο για την παράδοση, όχι κρυμμένο.' } },
                        { word: { en: 'abandoned', el: 'εγκαταλειφθεί' }, ok: false, why: { en: 'abandoned means left behind and given up — but the storage point has been deliberately assigned and logged.', el: 'το «εγκαταλειφθεί» σημαίνει αφημένο και παρατημένο — όμως το σημείο φύλαξης έχει σκόπιμα οριστεί και καταγραφεί.' } }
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
