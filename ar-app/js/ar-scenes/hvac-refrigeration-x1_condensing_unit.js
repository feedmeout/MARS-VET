/**
 * AR scene config — HVAC & Refrigeration · Extension (outside the six-week
 * sequence) · Location 2 · Condensing Unit: Evacuation and Start-up.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * The pipework passed its re-test; the unit has been evacuated and the pump
 * isolated. Role jigsaw (from the location's hotspot.roleVisibility): every
 * role reads the micron gauge (the shared core); the navigator and recorder
 * find the weeping flare nut on the liquid valve (the root cause, so the
 * narrator and critic get the "share with your team" nudge), the narrator
 * and critic the R-448A cylinder set up to charge vapour, the navigator and
 * narrator the rigid mounting, and the recorder and critic the incomplete
 * commissioning sheet.
 *
 * Anchors are read from the neutral target art (1200×800):
 * images/scenes/hvac-refrigeration-x1_condensing_unit_target.svg.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-x1',
        locationId: 'condensing_unit',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-x1_condensing_unit_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        keepClear: [
            { x: 876, y: 376, w: 108, h: 80 },   // digital micron gauge
            { x: 856, y: 248, w: 156, h: 84 },   // manifold gauge set
            { x: 70, y: 170, w: 150, h: 200 },   // commissioning sheet CP-7
            { x: 1076, y: 704, w: 58, h: 18 }    // charging-scale display
        ],

        // Lively clues (js/ar-lively.js; every station, seam LIVELY-ALL): the micron gauge shows its
        // reading and its light blinks, the wall lamp glows, and the
        // commissioning sheet is stamped with its tag. The unit's fan stays
        // still: the system is under vacuum, not running. Vapour rises
        // through the cylinder to its top valve, where the charge is drawn off.
        lively: {
            students: true,
            glows: [
                { x: 560, y: 150, rx: 40, ry: 22, color: '#f6e7b0', min: 0.1, max: 0.3, period: 3.8 },
                { x: 952, y: 438, rx: 9, color: '#5aff8a', min: 0.05, max: 0.8, blink: true, period: 1.2 }
            ],
            visuals: {
                // The micron gauge's display (890, 390, 80 x 34).
                x1_vacuum_not_holding: {
                    kind: 'screen', x: 890, y: 390, w: 80, h: 34, rx: 3, bg: '#3d4a3f', color: '#e8ffd8',
                    lines: [{ text: { en: '920', el: '920' }, size: 22 }]
                },
                // On the sheet's lower rows (80-210 x 186-362); the text is the clue's tag.
                x1_unsigned_sheet: { kind: 'stamp', base: 'hide', x: 145, y: 345, w: 120, h: 32, rotate: -7 },
                // Up through the cylinder (1072-1140, 470-700) to its top valve (1106, 452), above its label.
                x1_vapour_charging: { kind: 'flow', base: 'hide', color: '#eef6ff', width: 3.6, path: [[1106, 545], [1106, 458]] }
            }
        },

        // The 3D room (js/ar-depth.js; every station, seam DEPTH-ALL): the depot's back wall deep in
        // the card with the sheet and the lamp, the condensing unit on its
        // plinth in the yard with its pipes and valves, the service rig (the
        // gauges, the hoses, the micron gauge) just in front of it, the pump
        // and the cylinder at the front.
        depth: {
            students: true,
            wall: { y: 500, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Yard' }],
            parts: [
                { id: 'junction', section: 'Pipe run down the wall', pick: [0], z: -425, thick: 6, shadow: true, box: { x: 767, y: 97, w: 82, h: 46 } },
                { id: 'lamp', section: 'Wall lamp', z: -420, thick: 6, shadow: true, box: { x: 536, y: 128, w: 48, h: 30 } },
                { id: 'sheet', section: 'Commissioning sheet on a clipboard', z: -412, shadow: true, box: { x: 67, y: 159, w: 156, h: 214 }, clues: ['x1_unsigned_sheet'] },
                { id: 'pipes', section: 'Pipe run down the wall', pick: [1, 2, 3, 4, 5], base: 640, thick: 6, box: { x: 710, y: 138, w: 136, h: 414 } },
                { id: 'unit', section: 'Condensing unit CU-1', base: 640, thick: 60, shadow: true, box: { x: 277, y: 327, w: 466, h: 256 } },
                { id: 'suction', section: 'Suction service valve', base: 640, box: { x: 683, y: 460, w: 37, h: 62 } },
                { id: 'liquid', section: 'Liquid service valve', base: 640, box: { x: 687, y: 520, w: 47, h: 50 }, clues: ['x1_flare_weeping'] },
                { id: 'feet', section: 'Feet bolted straight onto the plinth', base: 640, box: { x: 289, y: 555, w: 444, h: 30 }, clues: ['x1_rigid_mounting'] },
                { id: 'plinth', section: 'Concrete plinth', base: 640, thick: 20, box: { x: 238, y: 577, w: 544, h: 67 } },
                { id: 'manifold', section: 'Manifold gauge set', z: -60, thick: 10, shadow: true, box: { x: 858, y: 224, w: 152, h: 118 } },
                { id: 'hoses', section: 'Hoses', z: -60, box: { x: 696, y: 325, w: 422, h: 322 } },
                { id: 'micron', section: 'Digital micron gauge', z: -60, thick: 8, box: { x: 877, y: 377, w: 106, h: 98 }, clues: ['x1_vacuum_not_holding'] },
                { id: 'pump', section: 'Vacuum pump', base: 730, thick: 30, shadow: true, box: { x: 868, y: 623, w: 164, h: 109 } },
                { id: 'cylinder', section: 'R-448A cylinder', base: 734, shadow: true, box: { x: 1030, y: 442, w: 152, h: 294 }, clues: ['x1_vapour_charging'] }
            ]
        },

        visuals: {
            // Micron gauge — the readout sits under the device so its display stays visible.
            x1_vacuum_not_holding: {
                anim: 'gauge', anchor: { x: 930, y: 474 }, status: 'danger', order: 1,
                readout: { from: 280, to: 920, unit: ' microns', decimals: 0, chip: { en: 'LIMIT<br>500 microns', el: 'ΟΡΙΟ<br>500 microns' } },
                ringOff: { x: 0, y: 84 },
                reading: { en: '920 microns', el: '920 microns' },
                observed: { en: '920 and rising', el: '920 και ανεβαίνει' },
                expected: { en: 'below 500 microns', el: 'κάτω από 500 microns' },
                judge: {
                    q: { en: 'Vacuum ten minutes after isolation?', el: 'Κενό δέκα λεπτά μετά την απομόνωση;' },
                    opts: [
                        { label: { en: 'Not holding', el: 'Δεν κρατά' }, ok: true },
                        { label: { en: 'Holding', el: 'Κρατά' }, ok: false, why: { en: '“Holding” would mean staying under 500 microns — but it passed 900 and keeps rising.', el: 'το «Κρατά» θα σήμαινε ένδειξη κάτω από 500 microns — όμως ξεπέρασε τα 900 και ανεβαίνει ακόμη.' } }
                    ]
                },
                note: {
                    term: { en: 'crept up', el: 'ανέβηκε σιγά σιγά' },
                    gloss: { en: 'rose slowly, a little at a time', el: 'αυξήθηκε αργά και σταδιακά' },
                    pre: { en: 'After the pump was isolated, the reading ', el: 'Μετά την απομόνωση της αντλίας, η ένδειξη ' },
                    post: { en: ' from 280 to 920 microns.', el: ' από 280 σε 920 microns.' },
                    hint: { en: '280, then 920 ten minutes later — the reading ___.', el: '280, και 920 δέκα λεπτά αργότερα — η ένδειξη ___.' },
                    options: [
                        { word: { en: 'crept up', el: 'ανέβηκε σιγά σιγά' }, ok: true },
                        { word: { en: 'levelled off', el: 'σταθεροποιήθηκε' }, ok: false, why: { en: 'to level off is to stop changing — but the reading was still climbing.', el: 'το «σταθεροποιήθηκε» σημαίνει σταμάτησε να αλλάζει — όμως η ένδειξη ανέβαινε ακόμη.' } },
                        { word: { en: 'dipped', el: 'βούτηξε' }, ok: false, why: { en: 'to dip is to go down briefly — but the reading rose to 920 microns.', el: 'το «βούτηξε» σημαίνει έπεσε απότομα για λίγο — όμως η ένδειξη έφτασε τα 920 microns.' } }
                    ]
                }
            },
            // Flare nut on the liquid service valve — spray foam drips off the nut.
            x1_flare_weeping: {
                anim: 'leak', anchor: { x: 724, y: 545 }, status: 'danger', order: 2, root: true,
                mark: { fall: 26, color: '#dff0f6', pool: false }, ringOff: { x: 0, y: 92 },
                // The bubbles on the nut, as on the printed picture.
                art: [
                    ['ellipse', { cx: 722, cy: 545, rx: 13, ry: 10, fill: '#eef7fa', stroke: '#9fc7d6', 'stroke-width': 1.2, opacity: 0.92 }],
                    ['g', { fill: '#ffffff', stroke: '#8fbdcd', 'stroke-width': 1.1 }, [
                        ['circle', { cx: 716, cy: 539, r: 3.5 }], ['circle', { cx: 726, cy: 537, r: 4 }], ['circle', { cx: 733, cy: 545, r: 3 }],
                        ['circle', { cx: 719, cy: 551, r: 3 }], ['circle', { cx: 729, cy: 553, r: 3.5 }]
                    ]]
                ],
                reading: { en: 'BUBBLES at flare', el: 'ΦΥΣΑΛΙΔΕΣ στο ρακόρ' },
                observed: { en: 'spray foaming', el: 'το σπρέι αφρίζει' },
                expected: { en: 'no bubbles', el: 'καμία φυσαλίδα' },
                judge: {
                    q: { en: 'Liquid-valve flare joint under the spray?', el: 'Σύνδεση με ρακόρ στη βάνα υγρού μετά το σπρέι;' },
                    opts: [
                        { label: { en: 'Leaking', el: 'Διαρρέει' }, ok: true },
                        { label: { en: 'Tight', el: 'Στεγανή' }, ok: false, why: { en: '“Tight” would mean a flat, clear film on the nut — but bubbles keep forming.', el: 'το «Στεγανή» θα σήμαινε διάφανη μεμβράνη σπρέι στο ρακόρ — όμως συνεχίζουν να βγαίνουν φυσαλίδες.' } }
                    ]
                },
                note: {
                    term: { en: 'weeping', el: 'χάνει' },
                    gloss: { en: 'letting gas or liquid out very slowly, a little at a time', el: 'αφήνει αέριο ή υγρό να φεύγει πολύ αργά, λίγο λίγο' },
                    pre: { en: 'Spray bubbles at the liquid-valve flare nut show the joint is ', el: 'Οι φυσαλίδες του σπρέι στο ρακόρ της βάνας υγρού δείχνουν ότι η σύνδεση ' },
                    post: { en: ' under nitrogen pressure.', el: ' υπό πίεση αζώτου.' },
                    hint: { en: 'A slow escape of gas at a joint — the joint is ___.', el: 'Αργή διαφυγή αερίου από μια σύνδεση — η σύνδεση ___.' },
                    options: [
                        { word: { en: 'weeping', el: 'χάνει' }, ok: true },
                        { word: { en: 'seizing', el: 'έχει μαγκώσει' }, ok: false, why: { en: 'to seize is to stick fast and not turn — but the nut turns freely.', el: 'το «έχει μαγκώσει» σημαίνει κόλλησε και δεν γυρίζει — όμως το ρακόρ γυρίζει ελεύθερα.' } },
                        { word: { en: 'freezing', el: 'παγώνει' }, ok: false, why: { en: 'to freeze is to turn to ice — but the system has not run yet.', el: 'το «παγώνει» σημαίνει γίνεται πάγος από το κρύο — όμως το σύστημα δεν έχει λειτουργήσει ακόμη.' } }
                    ]
                }
            },
            // Single-valve R-448A cylinder on the charging scale — reticle hugs the body (its own
            // label names the blend, so the reticle carries no tag).
            x1_vapour_charging: {
                anim: 'mark', anchor: { x: 1106, y: 598 }, status: 'beacon', order: 3,
                mark: { w: 44, h: 104 }, ringOff: { x: 0, y: -196 },
                reading: { en: 'VAPOUR from the top', el: 'ΑΕΡΙΟ από πάνω' },
                observed: { en: 'charging as vapour', el: 'πλήρωση ως αέριο' },
                expected: { en: 'liquid charge by weight', el: 'πλήρωση με υγρό, με ζύγισμα' },
                judge: {
                    q: { en: 'Charging set-up for the R-448A blend?', el: 'Διάταξη πλήρωσης για το μείγμα R-448A;' },
                    opts: [
                        { label: { en: 'Wrong phase — vapour', el: 'Λάθος φάση — αέριο' }, ok: true },
                        { label: { en: 'Correct — liquid', el: 'Σωστή — υγρό' }, ok: false, why: { en: '“Correct” would mean liquid leaves the cylinder — but with the valve on top, vapour does.', el: 'το «Σωστή» θα σήμαινε ότι βγαίνει υγρό από τη φιάλη — όμως με τη βάνα πάνω βγαίνει αέριο.' } }
                    ]
                },
                note: {
                    term: { en: 'upright', el: 'όρθια' },
                    gloss: { en: 'standing on its base, top pointing up', el: 'πάνω στη βάση της, με την κορυφή προς τα πάνω' },
                    pre: { en: 'The single-valve R-448A cylinder stands ', el: 'Η φιάλη R-448A με μία βάνα στέκεται ' },
                    post: { en: ' on the scale, so only vapour comes out.', el: ' πάνω στη ζυγαριά, οπότε το ψυκτικό βγαίνει ως αέριο.' },
                    hint: { en: 'Base down, valve up — the cylinder stands ___.', el: 'Βάση κάτω, βάνα πάνω — η φιάλη στέκεται ___.' },
                    options: [
                        { word: { en: 'upright', el: 'όρθια' }, ok: true },
                        { word: { en: 'inverted', el: 'ανάποδα' }, ok: false, why: { en: 'inverted means upside down, valve at the bottom — but the valve is on top.', el: 'το «ανάποδα» σημαίνει με τη βάνα προς τα κάτω — όμως η βάνα είναι από πάνω.' } },
                        { word: { en: 'horizontal', el: 'οριζόντια' }, ok: false, why: { en: 'horizontal means lying on its side — but the cylinder stands on the scale.', el: 'το «οριζόντια» σημαίνει ξαπλωμένη στο πλάι — όμως η φιάλη στέκεται πάνω στη ζυγαριά.' } }
                    ]
                }
            },
            // Left foot on the plinth — the vibration a running compressor would pass into the slab.
            x1_rigid_mounting: {
                anim: 'vibration', anchor: { x: 311, y: 576 }, status: 'info', order: 4,
                mark: { r: 46 }, ringOff: { x: -96, y: -32 },
                reading: { en: 'FEET on concrete', el: 'ΠΟΔΙΑ στο τσιμέντο' },
                observed: { en: 'steel feet bolted direct', el: 'ατσάλινα πόδια βιδωμένα απευθείας' },
                expected: { en: 'mount under each foot', el: 'αντικραδασμικό σε κάθε πόδι' },
                judge: {
                    q: { en: 'How is the condensing unit fixed to the plinth?', el: 'Πώς στερεώνεται η μονάδα συμπύκνωσης στη βάση;' },
                    opts: [
                        { label: { en: 'Rigidly — no mounts', el: 'Άκαμπτα — χωρίς αντικραδασμικά' }, ok: true },
                        { label: { en: 'On anti-vibration mounts', el: 'Σε αντικραδασμικά' }, ok: false, why: { en: '“On anti-vibration mounts” would mean rubber under each foot — but steel sits on concrete.', el: 'το «Σε αντικραδασμικά» θα σήμαινε λάστιχο κάτω από κάθε πόδι — όμως τα πόδια είναι βιδωμένα στο τσιμέντο.' } }
                    ]
                },
                note: {
                    term: { en: 'pads', el: 'πέλματα' },
                    gloss: { en: 'flat pieces of soft material that soak up shaking', el: 'επίπεδα κομμάτια μαλακού υλικού που απορροφούν τους κραδασμούς' },
                    pre: { en: 'The unit is bolted straight to the plinth with no rubber ', el: 'Η μονάδα είναι βιδωμένη κατευθείαν στη βάση, χωρίς λαστιχένια ' },
                    post: { en: ' under its feet.', el: ' κάτω από τα πόδια της.' },
                    hint: { en: 'Soft rubber between steel and concrete would soak up the shaking — the unit has no ___.', el: 'Μαλακό λάστιχο ανάμεσα σε ατσάλι και τσιμέντο θα απορροφούσε τους κραδασμούς — η μονάδα δεν έχει ___.' },
                    options: [
                        { word: { en: 'pads', el: 'πέλματα' }, ok: true },
                        { word: { en: 'filters', el: 'φίλτρα' }, ok: false, why: { en: 'a filter cleans air or refrigerant — but the missing parts belong under the feet.', el: 'τα «φίλτρα» καθαρίζουν τον αέρα ή το ψυκτικό — όμως αυτό που λείπει μπαίνει κάτω από τα πόδια.' } },
                        { word: { en: 'fins', el: 'πτερύγια' }, ok: false, why: { en: 'fins are thin plates on a coil — but the missing parts belong under the feet.', el: 'τα «πτερύγια» είναι λεπτά φύλλα ενός στοιχείου — όμως αυτό που λείπει μπαίνει κάτω από τα πόδια.' } }
                    ]
                }
            },
            // Commissioning sheet CP-7 on the wall — reticle hugs the sheet, tag below it.
            x1_unsigned_sheet: {
                anim: 'mark', anchor: { x: 145, y: 274 }, status: 'info', order: 5,
                mark: { w: 70, h: 98, text: { en: '3 FIELDS BLANK', el: '3 ΠΕΔΙΑ ΚΕΝΑ' }, dy: 124 }, ringOff: { x: 170, y: -84 },
                reading: { en: '3 FIELDS blank', el: '3 ΠΕΔΙΑ κενά' },
                observed: { en: 'no signature, no superheat', el: 'χωρίς υπογραφή, χωρίς υπερθέρμανση' },
                expected: { en: 'every field filled in', el: 'όλα τα πεδία συμπληρωμένα' },
                judge: {
                    q: { en: 'Status of the commissioning sheet?', el: 'Κατάσταση του φύλλου θέσης σε λειτουργία;' },
                    opts: [
                        { label: { en: 'Incomplete', el: 'Ελλιπές' }, ok: true },
                        { label: { en: 'Complete', el: 'Πλήρες' }, ok: false, why: { en: '“Complete” would mean every box filled — but superheat, subcooling and signature are empty.', el: 'το «Πλήρες» θα σήμαινε ότι κάθε πεδίο είναι συμπληρωμένο — όμως υπερθέρμανση, υπόψυξη και υπογραφή λείπουν.' } }
                    ]
                },
                note: {
                    term: { en: 'signed off', el: 'εγκριθεί' },
                    gloss: { en: 'formally approved with a signature', el: 'επικυρωθεί επίσημα με την υπογραφή του υπεύθυνου' },
                    pre: { en: 'The commissioning sheet has not been ', el: 'Το φύλλο θέσης σε λειτουργία δεν έχει ' },
                    post: { en: ' yet: three fields are still blank.', el: ' ακόμη: τρία πεδία είναι κενά.' },
                    hint: { en: 'No engineer’s signature in the last box — the sheet has not been ___.', el: 'Δεν υπάρχει υπογραφή μηχανικού στο τελευταίο πεδίο — το φύλλο δεν έχει ___.' },
                    options: [
                        { word: { en: 'signed off', el: 'εγκριθεί' }, ok: true },
                        { word: { en: 'switched off', el: 'απενεργοποιηθεί' }, ok: false, why: { en: 'to switch off is to cut a machine’s power — but the sheet is paperwork.', el: 'το «απενεργοποιηθεί» σημαίνει κόβεται το ρεύμα σε ένα μηχάνημα — όμως το φύλλο είναι έγγραφο.' } },
                        { word: { en: 'written off', el: 'διαγραφεί' }, ok: false, why: { en: 'to write off is to treat as worthless — but the sheet is just unfinished.', el: 'το «διαγραφεί» σημαίνει σβήνεται ή θεωρείται άκυρο — όμως το φύλλο απλώς δεν έχει ολοκληρωθεί.' } }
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
