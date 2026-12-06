/**
 * AR scene config — Tourism · Scenario 03 · Location 1 · The Investigation Deepens & The Resolution.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Missing Valuables — A Hotel Mystery Investigation." Location 1 is the security
 * back office, where the team weighs the deeper evidence the role cards bring in: the scheduled
 * firmware-update notice on the third-floor corridor camera and the 06:00–08:00 footage gap it
 * left, the handwritten note found under the activity schedule on the Room 318 desk, the 11:20
 * safe-code call from the room that the front desk logged as "technical assistance", and the
 * concierge's sailing booking (booked for 08:00, departed 11:45) beside the lobby still of
 * Mr. Baxter back at 11:08.
 * It is a collaborative jigsaw — the SHARED anchor is the camera maintenance notice (all four
 * roles), and each role then holds one slice of the morning. No fault is `root`, so every role
 * gets the "share with your team" COLLAB nudge: the resolution requires combining the slices.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → cctv_maintenance_tag, footage_gap_analysis, excursion_departure_record (3)
 *   narrator  → cctv_maintenance_tag, handwritten_desk_note (2)
 *   recorder  → cctv_maintenance_tag, pms_safe_reset_call (2)
 *   critic    → cctv_maintenance_tag, footage_gap_analysis, excursion_departure_record (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine NOT touched). A records office (a
 * notice on a monitor, a footage timeline, an evidence tray, a call-log binder, a printed
 * booking) has no heat/electrical/fluid/mechanical/dial physics, so `mark` (the playbook's
 * designated generic for "physical evidence to flag/analyse") is the correct, non-lazy choice —
 * the same pattern as the earlier tourism scenes and the HVAC document scenes. Differentiation is
 * by status colour + readout tag.
 *
 * Anchors derived from the real security-office art (group translate + child rect on the
 * 0 0 1200 800 viewBox).
 */
(function () {
    var entry = {
        scenarioId: 'tourism-03',
        locationId: 'tourism_03_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-03_tourism_03_loc2_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The live CCTV monitor wall is the canvas; the notice, logs and docs
        // around it are protected (clock/mug/keyboard are decor, left clear).
        keepClear: [
            { x: 60, y: 100, w: 140, h: 60 },    // DVR RACK panel
            { x: 560, y: 12, w: 280, h: 100 },   // FRONT DESK CALL LOG binder + sticky note
            { x: 480, y: 122, w: 240, h: 154 },  // CAM-03 monitor (third-floor corridor)
            { x: 520, y: 233, w: 160, h: 46 },   // CCTV MAINTENANCE notice
            { x: 60, y: 220, w: 320, h: 140 },   // CAM-03 TIMELINE panel
            { x: 700, y: 290, w: 260, h: 164 },  // EVIDENCE tray: activity schedule + desk note
            { x: 380, y: 388, w: 228, h: 171 }   // CONCIERGE booking + lobby still
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): dashes run round the gap in
        // the recording bar, and a marker runs over the maintenance notice,
        // the note's handwriting, the call log's sticky note and the
        // excursion's two departure times (pink on the yellow papers). The
        // DVR and the cameras' recording lights blink and the clock ticks on:
        // the cameras record now; the gap was this morning.
        lively: {
            students: true,
            clocks: [{ x: 1090, y: 90, r: 34, color: '#ff6b5a', from: 40 }],
            glows: [
                { x: 80, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 1.3 },
                { x: 100, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 1.1 },
                { x: 120, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 1.5 },
                { x: 140, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 0.9 },
                { x: 160, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 1.2 },
                { x: 180, y: 128, rx: 8, color: '#5aff8a', min: 0.1, max: 0.85, blink: true, period: 1.4 },
                { x: 454, y: 249, rx: 8, color: '#ff5050', min: 0.1, max: 0.9, blink: true, period: 1 },
                { x: 702, y: 152, rx: 8, color: '#ff5050', min: 0.1, max: 0.9, blink: true, period: 1 },
                { x: 950, y: 249, rx: 8, color: '#ff5050', min: 0.1, max: 0.9, blink: true, period: 1 }
            ],
            visuals: {
                // The notice's firmware line (turned -2 degrees).
                cctv_maintenance_tag: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [{ x: 601, y: 254, w: 122, h: 10, rotate: -2 }]
                },
                // The bar's grey GAP segment (147, 266, 73 x 24), between 06:00 and 08:00.
                footage_gap_analysis: { kind: 'slot', base: 'hide', x: 147, y: 266, w: 73, h: 24, rx: 2, color: '#ff5a4a' },
                // The note's three handwritten lines (turned -4 degrees).
                handwritten_desk_note: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 866, y: 368.5, w: 72, h: 9, rotate: -4 }, { x: 860, y: 381, w: 58, h: 8, rotate: -4 }, { x: 887, y: 394, w: 22, h: 8, rotate: -4 }
                    ]
                },
                // The sticky note's "11:20 call" and "tech. assist." (764, 18, 76 x 40).
                pms_safe_reset_call: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [{ x: 789, y: 41, w: 42, h: 10 }, { x: 793.5, y: 52, w: 52, h: 10 }]
                },
                // The record's booked (08:00) and actual (11:45) departures (at 380, 400, turned -3 degrees).
                excursion_departure_record: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 469.5, y: 463.9, w: 152, h: 11, rotate: -3 }, { x: 470.3, y: 479.9, w: 152, h: 11, rotate: -3 }
                    ]
                }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the back office's wall deep in
        // the card, the shelf, the clock and the DVR rack on it, the CCTV wall
        // standing out from it with the printouts and the evidence tray in
        // front of it, the desk top coming forward with the keyboard, the
        // mouse and the mug on it.
        depth: {
            students: true,
            wall: { y: 540, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Desk surface' }, { section: 'Floor' }],
            parts: [
                { id: 'label', section: 'Office label strip', z: -418, shadow: true, box: { x: 57, y: 21, w: 266, h: 38 } },
                { id: 'clock', section: 'Wall clock, 17:32', z: -416, thick: 8, shadow: true, box: { x: 1040, y: 40, w: 100, h: 100 } },
                { id: 'dvr', section: 'DVR rack near the ceiling', z: -395, thick: 14, shadow: true, box: { x: 57, y: 97, w: 146, h: 66 } },
                { id: 'cctv', section: 'CCTV MONITOR WALL', z: -390, thick: 30, shadow: true, box: { x: 216, y: 106, w: 768, h: 328 }, clues: ['cctv_maintenance_tag'] },
                { id: 'binder', section: 'FRONT DESK CALL LOG binder', z: -396, thick: 20, shadow: true, box: { x: 558, y: 15, w: 285, h: 97 }, clues: ['pms_safe_reset_call'] },
                { id: 'footage', section: 'CAM-03 FOOTAGE TIMELINE', z: -360, shadow: true, box: { x: 57, y: 217, w: 326, h: 146 }, clues: ['footage_gap_analysis'] },
                { id: 'tray', section: 'EVIDENCE TRAY from the Room 318 desk', z: -350, thick: 10, shadow: true, box: { x: 697, y: 287, w: 266, h: 166 }, clues: ['handwritten_desk_note'] },
                { id: 'concierge', section: 'CONCIERGE sailing booking', z: -340, shadow: true, box: { x: 376, y: 385, w: 236, h: 178 }, clues: ['excursion_departure_record'] },
                { id: 'keyboard', section: 'Security keyboard', base: 637, thick: 6, shadow: true, box: { x: 117, y: 587, w: 206, h: 52 } },
                { id: 'mouse', section: 'Mouse beside the keyboard', base: 638, thick: 6, box: { x: 315, y: 585, w: 60, h: 55 } },
                { id: 'mug', section: 'Coffee mug on desk', base: 646, thick: 20, shadow: true, box: { x: 954, y: 583, w: 92, h: 65 } }
            ]
        },

        visuals: {
            // Scheduled firmware-update notice on the CAM-03 monitor — shared central evidence (ALL).
            cctv_maintenance_tag: {
                // Frames the yellow notice itself, not the corridor picture above it.
                anim: 'mark', anchor: { x: 600, y: 254 }, status: 'info', order: 1,
                mark: { w: 78, h: 25, text: { en: 'PLANNED STOP', el: 'ΠΡΟΓΡΑΜΜ. ΔΙΑΚΟΠΗ' }, dx: -130, dy: -92, rotate: -2 }, ringOff: { x: 40, y: 80 },
                reading: { en: 'FIRMWARE UPDATE', el: 'ΕΝΗΜΕΡΩΣΗ FIRMWARE' },
                observed: { en: 'notice from technical dept', el: 'σημείωμα τεχνικού τμήματος' },
                expected: { en: 'planned, logged work', el: 'προγραμμ., καταγρ. εργασία' },
                judge: {
                    q: { en: 'CCTV maintenance notice?', el: 'Σημείωμα συντήρησης CCTV;' },
                    opts: [
                        { label: { en: 'Scheduled update', el: 'Προγραμματισμένη ενημέρωση' }, ok: true },
                        { label: { en: 'Sign of tampering', el: 'Ένδειξη παραβίασης' }, ok: false, why: { en: '“Sign of tampering” would mean someone stopped the camera to hide something — but the hotel’s technical department scheduled the firmware update.', el: 'το «Ένδειξη παραβίασης» θα σήμαινε ότι κάποιος σταμάτησε την κάμερα για να κρύψει κάτι — όμως το τεχνικό τμήμα του ξενοδοχείου είχε προγραμματίσει την ενημέρωση λογισμικού.' } }
                    ]
                },
                note: {
                    term: { en: 'authorised', el: 'εγκρίθηκε' },
                    gloss: { en: 'officially approved', el: 'πήρε επίσημη έγκριση' },
                    pre: { en: 'The notice shows that the camera stop was ', el: 'Το σημείωμα δείχνει ότι η διακοπή της κάμερας ' },
                    post: { en: ' by the hotel’s technical department.', el: ' από το τεχνικό τμήμα του ξενοδοχείου.' },
                    hint: { en: 'Officially approved by the department — the stop was ___.', el: 'Πήρε επίσημη έγκριση από το τμήμα — η διακοπή ___.' },
                    options: [
                        { word: { en: 'authorised', el: 'εγκρίθηκε' }, ok: true },
                        { word: { en: 'concealed', el: 'αποκρύφτηκε' }, ok: false, why: { en: 'concealed means hidden on purpose — but the notice was posted openly on the camera for staff to see.', el: 'το «αποκρύφτηκε» σημαίνει κρύφτηκε σκόπιμα — όμως το σημείωμα ήταν αναρτημένο φανερά πάνω στην κάμερα, για να το βλέπει το προσωπικό.' } },
                        { word: { en: 'cancelled', el: 'ακυρώθηκε' }, ok: false, why: { en: 'cancelled means called off so it never happened — but the camera did stop for the firmware update the notice announces.', el: 'το «ακυρώθηκε» σημαίνει ότι σταμάτησε πριν γίνει — όμως η κάμερα όντως σταμάτησε για την ενημέρωση λογισμικού που ανακοινώνει το σημείωμα.' } }
                    ]
                }
            },
            // CAM-03 recorded nothing 06:00–08:00, during the update (navigator, critic).
            footage_gap_analysis: {
                // Frames the gap block on the timeline bar and its two tick labels.
                anim: 'mark', anchor: { x: 184, y: 280 }, status: 'beacon', order: 2,
                mark: { w: 46, h: 24, text: { en: 'NO REC 06:00–08:00', el: 'ΧΩΡΙΣ ΕΓΓΡ. 06:00–08:00' }, dy: 166 }, ringOff: { x: -54, y: 128 },
                reading: { en: 'NO REC 06:00–08:00', el: 'ΧΩΡΙΣ ΕΓΓΡ. 06:00–08:00' },
                observed: { en: '2-hour recording gap', el: 'κενό εγγραφής 2 ωρών' },
                expected: { en: 'unbroken recording', el: 'συνεχής εγγραφή' },
                judge: {
                    q: { en: 'CAM-03 from 06:00 to 08:00?', el: 'CAM-03 από τις 06:00 έως τις 08:00;' },
                    opts: [
                        { label: { en: 'No footage', el: 'Χωρίς πλάνα' }, ok: true },
                        { label: { en: 'Shows the guests leaving', el: 'Δείχνει τους πελάτες να φεύγουν' }, ok: false, why: { en: '“Shows the guests leaving” would need recorded footage — but CAM-03 recorded nothing from 06:00 to 08:00, during the update.', el: 'το «Δείχνει τους πελάτες να φεύγουν» θα χρειαζόταν βίντεο — όμως η CAM-03 δεν κατέγραψε τίποτα από τις 06:00 έως τις 08:00, κατά την ενημέρωση.' } }
                    ]
                },
                note: {
                    term: { en: 'verify', el: 'επαληθεύσουν' },
                    gloss: { en: 'check and prove that it is true', el: 'ελέγξουν και αποδείξουν ότι κάτι ισχύει' },
                    pre: { en: 'The two-hour gap means the footage cannot ', el: 'Λόγω του δίωρου κενού, τα πλάνα δεν μπορούν να ' },
                    post: { en: ' when Mr. Baxter left the room.', el: ' πότε έφυγε ο κ. Baxter από το δωμάτιο.' },
                    hint: { en: 'Check and prove it — the footage cannot ___ the time he left.', el: 'Να το ελέγξουν και να το αποδείξουν — τα πλάνα δεν μπορούν να ___ την ώρα που έφυγε.' },
                    options: [
                        { word: { en: 'verify', el: 'επαληθεύσουν' }, ok: true },
                        { word: { en: 'erase', el: 'σβήσουν' }, ok: false, why: { en: 'erase means delete a recording — but nothing was recorded from 06:00 to 08:00; there is nothing there to delete.', el: 'το «σβήσουν» σημαίνει διαγράψουν μια εγγραφή — όμως από τις 06:00 έως τις 08:00 δεν καταγράφηκε τίποτα· δεν υπάρχει κάτι να διαγραφεί.' } },
                        { word: { en: 'predict', el: 'προβλέψουν' }, ok: false, why: { en: 'predict means say what will happen later — but the question is when Mr. Baxter left, which is already in the past.', el: 'το «προβλέψουν» σημαίνει πουν τι θα συμβεί αργότερα — όμως το ερώτημα είναι πότε έφυγε ο κ. Baxter, κάτι που έχει ήδη συμβεί.' } }
                    ]
                }
            },
            // The handwritten note found under the activity schedule on the Room 318 desk (narrator).
            handwritten_desk_note: {
                // Frames the visible end of the note, sticking out from under the schedule.
                anim: 'mark', anchor: { x: 888, y: 384 }, status: 'beacon', order: 3,
                mark: { w: 58, h: 40, text: { en: 'UNDER THE SCHEDULE', el: 'ΚΑΤΩ ΑΠΟ ΤΟ ΠΡΟΓΡΑΜΜΑ' }, dy: -112, rotate: -4 }, ringOff: { x: 52, y: 128 },
                reading: { en: 'UNDER THE SCHEDULE', el: 'ΚΑΤΩ ΑΠΟ ΤΟ ΠΡΟΓΡΑΜΜΑ' },
                observed: { en: 'note under the schedule', el: 'σημείωμα κάτω από πρόγραμμα' },
                expected: { en: 'message in plain view', el: 'μήνυμα σε κοινή θέα' },
                judge: {
                    q: { en: 'Could the guest see the note?', el: 'Μπορούσε η πελάτισσα να δει το σημείωμα;' },
                    opts: [
                        { label: { en: 'No, it was hidden', el: 'Όχι, ήταν κρυμμένο' }, ok: true },
                        { label: { en: 'Yes, in plain view', el: 'Ναι, σε κοινή θέα' }, ok: false, why: { en: '“Yes, in plain view” would mean the note lay on top of the desk — but it was found underneath the printed activity schedule.', el: 'το «Ναι, σε κοινή θέα» θα σήμαινε ότι το σημείωμα βρισκόταν πάνω στο γραφείο, σε σημείο που φαινόταν — όμως βρέθηκε κάτω από το έντυπο πρόγραμμα δραστηριοτήτων.' } }
                    ]
                },
                note: {
                    term: { en: 'covered', el: 'σκέπαζε' },
                    gloss: { en: 'lay on top of it and hid it', el: 'βρισκόταν από πάνω του και το έκρυβε' },
                    pre: { en: 'The printed activity schedule ', el: 'Το έντυπο πρόγραμμα δραστηριοτήτων ' },
                    post: { en: ' the handwritten note, so the guest never saw it.', el: ' το χειρόγραφο σημείωμα, γι’ αυτό η πελάτισσα δεν το είδε ποτέ.' },
                    hint: { en: 'It lay on top and hid the note — the schedule ___ it.', el: 'Βρισκόταν από πάνω και το έκρυβε — το πρόγραμμα το ___.' },
                    options: [
                        { word: { en: 'covered', el: 'σκέπαζε' }, ok: true },
                        { word: { en: 'revealed', el: 'αποκάλυπτε' }, ok: false, why: { en: 'revealed means showed something hidden — but the schedule did the opposite: the note stayed out of sight until someone lifted the sheet.', el: 'το «αποκάλυπτε» σημαίνει έδειχνε κάτι κρυμμένο — όμως το πρόγραμμα έκανε το αντίθετο: το σημείωμα έμεινε αθέατο μέχρι να σηκώσει κάποιος το φύλλο.' } },
                        { word: { en: 'replaced', el: 'αντικατέστησε' }, ok: false, why: { en: 'replaced means took the place of something that was removed — but the note was still on the desk, underneath the schedule.', el: 'το «αντικατέστησε» σημαίνει πήρε τη θέση κάποιου πράγματος που αφαιρέθηκε — όμως το σημείωμα ήταν ακόμη στο γραφείο, κάτω από το πρόγραμμα.' } }
                    ]
                }
            },
            // The 11:20 safe-code call from the room, logged as "technical assistance" (recorder).
            pms_safe_reset_call: {
                // Frames the binder spine and the sticky note on the page the search turned up.
                anim: 'mark', anchor: { x: 720, y: 66 }, status: 'danger', order: 4,
                mark: { w: 126, h: 46, text: { en: '11:20 TECH ASSIST', el: '11:20 ΤΕΧΝ. ΒΟΗΘΕΙΑ' }, dx: -196, dy: 0 }, ringOff: { x: 166, y: 16 },
                reading: { en: '11:20 · TECH ASSIST', el: '11:20 · ΤΕΧΝ. ΒΟΗΘΕΙΑ' },
                observed: { en: 'safe code call at 11:20', el: 'κλήση για κωδικό στις 11:20' },
                expected: { en: 'logged on Room 318’s profile', el: 'στο προφίλ του Δωματίου 318' },
                judge: {
                    q: { en: 'What did the 11:20 caller ask for?', el: 'Τι ζήτησε ο καλών στις 11:20;' },
                    opts: [
                        { label: { en: 'How to set a safe code', el: 'Πώς ορίζεται κωδικός χρηματοκιβωτίου' }, ok: true },
                        { label: { en: 'To report a theft', el: 'Να αναφέρει κλοπή' }, ok: false, why: { en: '“To report a theft” would mean the caller said something was stolen — but Mr. Baxter asked how to set a new code for the in-room safe, where he was storing valuables.', el: 'το «Να αναφέρει κλοπή» θα σήμαινε ότι ο καλών δήλωσε κλοπή — όμως ο κ. Baxter ρώτησε πώς ορίζεται νέος κωδικός για το χρηματοκιβώτιο του δωματίου, όπου φύλαγε τιμαλφή.' } }
                    ]
                },
                note: {
                    term: { en: 'filed', el: 'αρχειοθετήθηκε' },
                    gloss: { en: 'stored in the records under a heading', el: 'καταχωρίστηκε στα αρχεία, κάτω από μια κατηγορία' },
                    pre: { en: 'The call was ', el: 'Η κλήση ' },
                    post: { en: ' under “technical assistance”, not under Room 318’s guest profile.', el: ' στην κατηγορία «τεχνική βοήθεια» και όχι στο προφίλ πελάτη του Δωματίου 318.' },
                    hint: { en: 'Stored in the records under a heading — the call was ___ there.', el: 'Καταχωρίστηκε στα αρχεία, κάτω από μια κατηγορία — η κλήση ___ εκεί.' },
                    options: [
                        { word: { en: 'filed', el: 'αρχειοθετήθηκε' }, ok: true },
                        { word: { en: 'deleted', el: 'διαγράφηκε' }, ok: false, why: { en: 'deleted means removed from the system — but the entry is still in the records; the search found it there.', el: 'το «διαγράφηκε» σημαίνει αφαιρέθηκε από το σύστημα — όμως η καταχώριση υπάρχει ακόμη στα αρχεία· η αναζήτηση τη βρήκε εκεί.' } },
                        { word: { en: 'flagged', el: 'επισημάνθηκε' }, ok: false, why: { en: 'flagged means marked for attention — but the morning receptionist did not mark the call as connected to the Baxters’ room.', el: 'το «επισημάνθηκε» σημαίνει σημειώθηκε για να τραβήξει την προσοχή — όμως η πρωινή υπάλληλος της ρεσεψιόν δεν σημείωσε την κλήση ως σχετική με το δωμάτιο των Baxter.' } }
                    ]
                }
            },
            // Concierge sailing booking (08:00 → departed 11:45) beside the lobby still at 11:08 (critic, navigator).
            excursion_departure_record: {
                anim: 'mark', anchor: { x: 494, y: 474 }, status: 'danger', order: 5,
                mark: { w: 118, h: 90, text: { en: 'LEFT 11:45', el: 'ΑΝΑΧ. 11:45' }, dy: 118, rotate: -3 }, ringOff: { x: -150, y: 0 },
                reading: { en: 'LEFT 11:45, NOT 08:00', el: 'ΑΝΑΧ. 11:45, ΟΧΙ 08:00' },
                observed: { en: 'boat left 11:45', el: 'αναχώρηση 11:45' },
                expected: { en: 'boat left 08:00', el: 'αναχώρηση 08:00' },
                judge: {
                    q: { en: 'Sailing trip departure?', el: 'Αναχώρηση της εκδρομής;' },
                    opts: [
                        { label: { en: 'Late, at 11:45', el: 'Καθυστερημένα, στις 11:45' }, ok: true },
                        { label: { en: 'On time, at 08:00', el: 'Στην ώρα της, στις 08:00' }, ok: false, why: { en: '“On time, at 08:00” is what the guest believed — but the booking records the boat leaving at 11:45 because of strong winds, and the lobby camera shows Mr. Baxter back at 11:08.', el: 'το «Στην ώρα της, στις 08:00» είναι αυτό που πίστευε η πελάτισσα — όμως η κράτηση καταγράφει αναχώρηση του σκάφους στις 11:45 λόγω ισχυρών ανέμων, και η κάμερα του λόμπι δείχνει τον κ. Baxter πίσω στις 11:08.' } }
                    ]
                },
                note: {
                    term: { en: 'corroborate', el: 'τεκμηριώνουν' },
                    gloss: { en: 'support with more evidence', el: 'στηρίζουν με περισσότερα στοιχεία' },
                    pre: { en: 'The late departure and the lobby still ', el: 'Η καθυστερημένη αναχώρηση και το στιγμιότυπο του λόμπι ' },
                    post: { en: ' Mr. Baxter’s return to the hotel at 11:08.', el: ' την επιστροφή του κ. Baxter στο ξενοδοχείο στις 11:08.' },
                    hint: { en: 'They support it with more evidence — the records ___ his 11:08 return.', el: 'Τη στηρίζουν με περισσότερα στοιχεία — τα αρχεία ___ την επιστροφή του στις 11:08.' },
                    options: [
                        { word: { en: 'corroborate', el: 'τεκμηριώνουν' }, ok: true },
                        { word: { en: 'disprove', el: 'διαψεύδουν' }, ok: false, why: { en: 'disprove means show to be false — but both records point the same way: Mr. Baxter was back at the hotel before his boat left.', el: 'το «διαψεύδουν» σημαίνει δείχνουν ότι κάτι είναι ψευδές — όμως και τα δύο αρχεία δείχνουν προς την ίδια κατεύθυνση: ο κ. Baxter ήταν πίσω στο ξενοδοχείο πριν φύγει το σκάφος του.' } },
                        { word: { en: 'excuse', el: 'δικαιολογούν' }, ok: false, why: { en: 'excuse means forgive or justify — but the records only show times; they do not judge whether his return was right or wrong.', el: 'το «δικαιολογούν» σημαίνει συγχωρούν ή βρίσκουν δικαιολογία — όμως τα αρχεία δείχνουν μόνο ώρες· δεν κρίνουν αν η επιστροφή του ήταν σωστή ή λάθος.' } }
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
