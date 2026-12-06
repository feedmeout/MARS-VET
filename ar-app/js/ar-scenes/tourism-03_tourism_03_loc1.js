/**
 * AR scene config — Tourism · Scenario 03 · Location 0 · The Morning (Discovery and Initial Response).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Missing Valuables — A Hotel Mystery Investigation." Room 318: at 14:00 Mrs.
 * Baxter reports her pearl necklace, diamond earrings and €2,000 in cash gone from the
 * nightstand. Built as a collaborative evidence jigsaw that follows the role cards — the SHARED
 * anchor is the nightstand the items were left on (all four roles), and each role then holds a
 * different record of the day: the room attendant's 10:00–10:45 service card (safe open and
 * empty), the supervisor's 07:00 corridor checklist (no DND sign, service requested), the door
 * access log (Mr. Baxter's card at 11:15) and the guest's statement (husband away sailing from
 * 08:00, safe now locked with a code she does not know). The 11:15 entry against the
 * statement is the thread that ties the clues together, but it is DISTRIBUTED across roles, not a
 * single hotspot — so no fault is `root` and every role gets the "share with your team" COLLAB
 * nudge: the team rebuilds the morning's timeline by combining views.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → nightstand_items_missing, vip_inspection_checklist (2)
 *   narrator  → nightstand_items_missing, housekeeping_service_card (2)
 *   recorder  → nightstand_items_missing, housekeeping_service_card, guest_statement (3)
 *   critic    → nightstand_items_missing, keycard_audit_trail, guest_statement (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine NOT touched). A hotel room of records
 * and furniture (a nightstand, a desk card, a clipboard, a lock log screen, a report form) has no
 * heat/electrical/fluid/mechanical/dial physics, so `mark` (the playbook's designated generic for
 * "physical evidence to flag/analyse") is the correct, non-lazy choice — the same pattern the
 * earlier tourism scenes used and the HVAC document scenes. Differentiation is by status colour + readout tag.
 *
 * Anchors derived from the real Room-318 art (group translate + child rect on the 0 0 1200 800
 * viewBox).
 */
(function () {
    var entry = {
        scenarioId: 'tourism-03',
        locationId: 'tourism_03_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-03_tourism_03_loc1_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The door body / window / slippers are skipped (structure / decor).
        keepClear: [
            { x: 60, y: 40, w: 160, h: 44 },     // ROOM 318 door plate
            { x: 22, y: 110, w: 128, h: 204 },   // VIP INSPECTION 07:00 checklist
            { x: 530, y: 52, w: 192, h: 188 },   // INCIDENT REPORT clipboard
            { x: 780, y: 140, w: 200, h: 220 },  // ACCESS LOG — R318 panel
            { x: 548, y: 262, w: 212, h: 188 },  // wardrobe + closed safe
            { x: 286, y: 318, w: 196, h: 198 },  // nightstand + lamp
            { x: 984, y: 232, w: 200, h: 80 },   // writing desk: schedule, pen, housekeeping card
            { x: 960, y: 700, w: 180, h: 60 }    // case placard
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the bedside lamp glows, dashes
        // run round the bare place on the nightstand, and a marker runs over
        // what each document says: the inspection's time, DND and service
        // lines, the access log's 318-B row, the statement's husband line and
        // the housekeeping card's time and safe.
        lively: {
            students: true,
            glows: [{ x: 302, y: 344, rx: 30, ry: 26, color: '#ffe9b0', min: 0.12, max: 0.3, period: 4.6 }],
            visuals: {
                // The nightstand's top between the glasses and the water glass.
                nightstand_items_missing: { kind: 'slot', base: 'hide', x: 378, y: 358, w: 54, h: 20, rx: 4 },
                // The tent card's time and safe lines (the card at 1092, 234).
                housekeeping_service_card: {
                    kind: 'highlight', base: 'hide', items: [{ x: 1136, y: 269.5, w: 62, h: 11 }, { x: 1136, y: 283.5, w: 84, h: 11 }]
                },
                // The clipboard's 07:00, DND and service lines.
                vip_inspection_checklist: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 86, y: 169, w: 76, h: 10 }, { x: 70, y: 213, w: 68, h: 10 }, { x: 75.5, y: 253, w: 79, h: 10 }
                    ]
                },
                // The access log's 318-B row, on the screen.
                keycard_audit_trail: { kind: 'highlight', base: 'hide', items: [{ x: 880, y: 233, w: 168, h: 13 }] },
                // The incident report's husband line.
                guest_statement: { kind: 'highlight', base: 'hide', items: [{ x: 606, y: 175, w: 116, h: 10 }] }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful professional English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Evidence-reading only — what each record SHOWS;
        // NEVER the conclusion (who moved the valuables, or why).
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): room 318's wall deep in the
        // card, its window opening onto the bay far behind, the door, the
        // clipboards and the key-card log on the wall, the wardrobe, the
        // nightstand and the writing desk standing out from it, the slippers
        // on the floor in front.
        depth: {
            students: true,
            wall: { y: 620, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor (wood)' }],
            hole: { x: 1012, y: 56, w: 144, h: 134, r: 0 },
            parts: [
                { id: 'outside', section: 'WINDOW above the writing desk', children: [1, 2, 3, 4], z: -900, behind: true, pad: 120, box: { x: 1014, y: 58, w: 140, h: 130 } },
                { id: 'glazing', section: 'WINDOW above the writing desk', children: [5, 6], z: -430, box: { x: 1010, y: 54, w: 148, h: 138 } },
                { id: 'plate', section: 'ROOM 318 door plate', z: -418, shadow: true, box: { x: 57, y: 37, w: 166, h: 50 } },
                { id: 'door', section: 'DOOR on the left', z: -412, thick: 10, shadow: true, box: { x: 156, y: 96, w: 228, h: 388 } },
                { id: 'checklist', section: 'VIP INSPECTION checklist', z: -410, shadow: true, box: { x: 19, y: 109, w: 134, h: 208 }, clues: ['vip_inspection_checklist'] },
                { id: 'incident', section: 'INCIDENT REPORT clipboard', z: -410, shadow: true, box: { x: 533, y: 49, w: 186, h: 188 }, clues: ['guest_statement'] },
                { id: 'keylog', section: 'KEY-CARD ACCESS LOG', z: -400, thick: 14, shadow: true, box: { x: 776, y: 136, w: 208, h: 228 }, clues: ['keycard_audit_trail'] },
                { id: 'wardrobe', section: 'WARDROBE with the in-room safe', z: -390, thick: 30, shadow: true, box: { x: 544, y: 258, w: 220, h: 196 } },
                { id: 'desk', section: 'WRITING DESK by the window', z: -340, thick: 30, shadow: true, box: { x: 981, y: 231, w: 206, h: 241 }, clues: ['housekeeping_service_card'] },
                { id: 'nightstand', section: 'NIGHTSTAND', z: -330, thick: 40, shadow: true, box: { x: 286, y: 317, w: 197, h: 200 }, clues: ['nightstand_items_missing'] },
                { id: 'placard', section: 'Case placard', base: 761, box: { x: 957, y: 697, w: 186, h: 66 } },
                { id: 'slippers', section: 'Slippers on the floor', base: 766, shadow: true, box: { x: 228, y: 723, w: 96, h: 45 } }
            ]
        },

        visuals: {
            // The nightstand the guest says she left the valuables on — the shared central evidence (ALL roles).
            nightstand_items_missing: {
                // Frames the nightstand top, where the jewellery box and envelope were.
                anim: 'mark', anchor: { x: 392, y: 372 }, status: 'danger', order: 1,
                mark: { w: 100, h: 34, text: { en: 'NO VALUABLES', el: 'ΧΩΡΙΣ ΤΙΜΑΛΦΗ' }, dy: -64 }, ringOff: { x: 0, y: 218 },
                reading: { en: 'NO VALUABLES', el: 'ΧΩΡΙΣ ΤΙΜΑΛΦΗ' },
                observed: { en: 'reported items not there', el: 'τα δηλωμένα δεν είναι εκεί' },
                expected: { en: 'items where she left them', el: 'όπου τα άφησε η πελάτισσα' },
                judge: {
                    q: { en: 'Reported items on the nightstand?', el: 'Τα δηλωμένα αντικείμενα στο κομοδίνο;' },
                    opts: [
                        { label: { en: 'Not there', el: 'Δεν είναι εκεί' }, ok: true },
                        { label: { en: 'All in place', el: 'Όλα στη θέση τους' }, ok: false, why: { en: '“All in place” would mean the necklace, the earrings and the envelope are still on the nightstand — but only a lamp, a glass and reading glasses are there.', el: 'το «Όλα στη θέση τους» θα σήμαινε ότι το κολιέ, τα σκουλαρίκια και ο φάκελος είναι ακόμη στο κομοδίνο — όμως εκεί υπάρχουν μόνο ένα φωτιστικό, ένα ποτήρι και τα γυαλιά ανάγνωσης.' } }
                    ]
                },
                note: {
                    term: { en: 'absent', el: 'απουσιάζουν' },
                    gloss: { en: 'not present where they should be', el: 'δεν βρίσκονται εκεί όπου θα έπρεπε' },
                    pre: { en: 'The items the guest reported are ', el: 'Τα αντικείμενα που δήλωσε η πελάτισσα ' },
                    post: { en: ' from the nightstand.', el: ' από το κομοδίνο.' },
                    hint: { en: 'Not present where they should be — the items are ___ from the nightstand.', el: 'Δεν βρίσκονται εκεί όπου θα έπρεπε — τα αντικείμενα ___ από το κομοδίνο.' },
                    options: [
                        { word: { en: 'absent', el: 'απουσιάζουν' }, ok: true },
                        { word: { en: 'removed', el: 'αφαιρέθηκαν' }, ok: false, why: { en: 'removed means someone took them away — but the nightstand shows only that the items are not there, not who moved them.', el: 'το «αφαιρέθηκαν» σημαίνει ότι κάποιος τα πήρε — όμως το κομοδίνο δείχνει μόνο ότι τα αντικείμενα δεν είναι εκεί, όχι ποιος τα μετακίνησε.' } },
                        { word: { en: 'recovered', el: 'ανακτήθηκαν' }, ok: false, why: { en: 'recovered means found again — but nobody has found the items yet; the nightstand holds only a lamp, a glass and reading glasses.', el: 'το «ανακτήθηκαν» σημαίνει βρέθηκαν ξανά — όμως κανείς δεν έχει βρει ακόμη τα αντικείμενα· στο κομοδίνο υπάρχουν μόνο ένα φωτιστικό, ένα ποτήρι και τα γυαλιά ανάγνωσης.' } }
                    ]
                }
            },
            // Housekeeping card on the writing desk: cleaned 10:00–10:45, safe open and empty (narrator, recorder).
            housekeeping_service_card: {
                // Frames the desk top: the schedule, the hotel pen and the card.
                anim: 'mark', anchor: { x: 1090, y: 268 }, status: 'info', order: 2,
                mark: { w: 98, h: 40, text: { en: 'SAFE OPEN · EMPTY', el: 'ΧΡΗΜ. ΑΝΟΙΧΤΟ · ΑΔΕΙΟ' }, dy: -66 }, ringOff: { x: 0, y: 150 },
                reading: { en: '10:00–10:45 · SAFE OPEN', el: '10:00–10:45 · ΧΡΗΜ. ΑΝΟΙΧΤΟ' },
                observed: { en: 'safe open and empty', el: 'χρημ. ανοιχτό κι άδειο' },
                expected: { en: 'safe in use for valuables', el: 'χρημ. σε χρήση για τιμαλφή' },
                judge: {
                    q: { en: 'In-room safe during the clean?', el: 'Χρηματοκιβώτιο κατά την καθαριότητα;' },
                    opts: [
                        { label: { en: 'Open and empty', el: 'Ανοιχτό κι άδειο' }, ok: true },
                        { label: { en: 'Locked, in use', el: 'Κλειδωμένο, σε χρήση' }, ok: false, why: { en: '“Locked, in use” would mean valuables were already stored in the safe while the room was cleaned — but the card records it open, with nothing inside.', el: 'το «Κλειδωμένο, σε χρήση» θα σήμαινε ότι φυλάσσονταν ήδη τιμαλφή στο χρηματοκιβώτιο την ώρα της καθαριότητας — όμως η κάρτα το καταγράφει ανοιχτό, χωρίς τίποτα μέσα.' } }
                    ]
                },
                note: {
                    term: { en: 'unused', el: 'αχρησιμοποίητο' },
                    gloss: { en: 'not in use at the time', el: 'που δεν χρησιμοποιείται εκείνη τη στιγμή' },
                    pre: { en: 'During the 10:00–10:45 clean, the card records the in-room safe as ', el: 'Στην καθαριότητα των 10:00–10:45, η κάρτα καταγράφει το χρηματοκιβώτιο του δωματίου ως ' },
                    post: { en: ': open, with nothing stored inside.', el: ': ανοιχτό, χωρίς τίποτα μέσα.' },
                    hint: { en: 'Not in use at the time — the safe was ___.', el: 'Δεν χρησιμοποιούνταν εκείνη την ώρα — το χρηματοκιβώτιο ήταν ___.' },
                    options: [
                        { word: { en: 'unused', el: 'αχρησιμοποίητο' }, ok: true },
                        { word: { en: 'tampered', el: 'παραβιασμένο' }, ok: false, why: { en: 'tampered means interfered with to open or damage it — but the card records an ordinary open safe, with no sign of interference.', el: 'το «παραβιασμένο» σημαίνει ότι κάποιος επενέβη για να το ανοίξει ή να το χαλάσει — όμως η κάρτα καταγράφει ένα συνηθισμένο ανοιχτό χρηματοκιβώτιο, χωρίς κανένα σημάδι επέμβασης.' } },
                        { word: { en: 'secured', el: 'ασφαλισμένο' }, ok: false, why: { en: 'secured means locked with something kept safe inside — but during the clean the safe stood open with nothing in it.', el: 'το «ασφαλισμένο» σημαίνει κλειδωμένο, με κάτι να φυλάσσεται μέσα — όμως την ώρα της καθαριότητας το χρηματοκιβώτιο ήταν ανοιχτό και δεν είχε τίποτα μέσα.' } }
                    ]
                }
            },
            // The supervisor's 07:00 checklist, done from the corridor: no DND sign, service requested (navigator).
            vip_inspection_checklist: {
                anim: 'mark', anchor: { x: 86, y: 212 }, status: 'beacon', order: 3,
                mark: { w: 70, h: 104, text: { en: 'NO DND · 07:00', el: 'ΧΩΡΙΣ DND · 07:00' }, dy: 124 }, ringOff: { x: 0, y: 198 },
                reading: { en: 'NO DND · SERVICE · 07:00', el: 'ΧΩΡΙΣ DND · ΚΑΘΑΡΙΣΜΟΣ · 07:00' },
                observed: { en: 'no DND, service requested', el: 'χωρίς DND, ζητήθηκε καθαρισμός' },
                expected: { en: 'status checked from the corridor', el: 'έλεγχος από τον διάδρομο' },
                judge: {
                    q: { en: 'Room status at 07:00?', el: 'Κατάσταση δωματίου στις 07:00;' },
                    opts: [
                        { label: { en: 'Service requested', el: 'Ζητήθηκε καθαρισμός' }, ok: true },
                        { label: { en: 'Do not disturb', el: 'Μην ενοχλείτε' }, ok: false, why: { en: '“Do not disturb” would mean the guests asked staff to stay out — but no sign was displayed, and the board listed the room as occupied with service requested.', el: 'το «Μην ενοχλείτε» θα σήμαινε ότι οι πελάτες ζήτησαν να μη μπει το προσωπικό — όμως δεν ήταν αναρτημένη καμία πινακίδα και ο πίνακας έδειχνε το δωμάτιο κατειλημμένο, με αίτημα για καθαρισμό.' } }
                    ]
                },
                note: {
                    term: { en: 'scheduled', el: 'προγραμματισμένο' },
                    gloss: { en: 'planned for a set time', el: 'σχεδιασμένο για συγκεκριμένη ώρα' },
                    pre: { en: 'The 07:00 check shows that Room 318 was ', el: 'Ο έλεγχος των 07:00 δείχνει ότι το Δωμάτιο 318 ήταν ' },
                    post: { en: ' for its daily clean later that morning.', el: ' για την καθημερινή καθαριότητα αργότερα το πρωί.' },
                    hint: { en: 'Planned for a set time — the room was ___ for cleaning.', el: 'Σχεδιασμένο για συγκεκριμένη ώρα — το δωμάτιο ήταν ___ για καθαριότητα.' },
                    options: [
                        { word: { en: 'scheduled', el: 'προγραμματισμένο' }, ok: true },
                        { word: { en: 'closed', el: 'κλειστό' }, ok: false, why: { en: 'closed means not open for use — but the room was occupied and on the list for daily service.', el: 'το «κλειστό» σημαίνει ότι δεν είναι διαθέσιμο για χρήση — όμως το δωμάτιο ήταν κατειλημμένο και στη λίστα για καθημερινό καθαρισμό.' } },
                        { word: { en: 'blocked', el: 'αποκλεισμένο' }, ok: false, why: { en: 'blocked means held back so nobody may go in — but no Do Not Disturb sign was up, and the guests had asked for service.', el: 'το «αποκλεισμένο» σημαίνει ότι δεν επιτρέπεται σε κανέναν να μπει — όμως δεν ήταν αναρτημένη πινακίδα «Μην ενοχλείτε» και οι πελάτες είχαν ζητήσει καθαρισμό.' } }
                    ]
                }
            },
            // Door access log — guest card 318-B (Mr. Baxter) at 11:15, after cleaning (critic).
            keycard_audit_trail: {
                // Frames the log screen rows, not the keypad below them.
                anim: 'mark', anchor: { x: 880, y: 239 }, status: 'danger', order: 4,
                mark: { w: 96, h: 66, text: { en: '318-B · 11:15', el: '318-B · 11:15' }, dy: -122 }, ringOff: { x: 0, y: 191 },
                reading: { en: '318-B · 11:15', el: '318-B · 11:15' },
                observed: { en: 'guest card 318-B at 11:15', el: 'κάρτα πελάτη 318-B, 11:15' },
                expected: { en: 'no 318-B entry: husband away', el: 'καμία είσοδος 318-B: σύζυγος εκτός' },
                judge: {
                    q: { en: 'Card used at 11:15?', el: 'Κάρτα στις 11:15;' },
                    opts: [
                        { label: { en: 'Guest card 318-B', el: 'Κάρτα πελάτη 318-B' }, ok: true },
                        { label: { en: 'Staff master card', el: 'Κύρια κάρτα προσωπικού' }, ok: false, why: { en: '“Staff master card” would mean housekeeping went back in — but the 11:15 entry used guest card #318-B, issued to Mr. James Baxter.', el: 'το «Κύρια κάρτα προσωπικού» θα σήμαινε ότι το τμήμα ορόφων ξαναμπήκε — όμως η είσοδος στις 11:15 έγινε με την κάρτα πελάτη #318-B, που έχει εκδοθεί στον κ. James Baxter.' } }
                    ]
                },
                note: {
                    term: { en: 'contradicts', el: 'αντικρούει' },
                    gloss: { en: 'goes against, says the opposite of', el: 'έρχεται σε αντίθεση με, λέει το αντίθετο από' },
                    pre: { en: 'The 11:15 entry by card #318-B ', el: 'Η είσοδος στις 11:15 με την κάρτα #318-B ' },
                    post: { en: ' the guest’s statement that her husband was away all day.', el: ' τη δήλωση της πελάτισσας ότι ο σύζυγός της έλειπε όλη μέρα.' },
                    hint: { en: 'It says the opposite of the guest’s account — the entry ___ her statement.', el: 'Λέει το αντίθετο από όσα είπε η πελάτισσα — η είσοδος ___ τη δήλωσή της.' },
                    options: [
                        { word: { en: 'contradicts', el: 'αντικρούει' }, ok: true },
                        { word: { en: 'confirms', el: 'επιβεβαιώνει' }, ok: false, why: { en: 'confirms means shows to be true — but the statement puts Mr. Baxter at sea from 08:00, and his card opened the door at 11:15.', el: 'το «επιβεβαιώνει» σημαίνει δείχνει ότι κάτι ισχύει — όμως η δήλωση τοποθετεί τον κ. Baxter στη θάλασσα από τις 08:00, ενώ η κάρτα του άνοιξε την πόρτα στις 11:15.' } },
                        { word: { en: 'explains', el: 'εξηγεί' }, ok: false, why: { en: 'explains means makes clear why something happened — but the log records only the time and the card, not why Mr. Baxter came back.', el: 'το «εξηγεί» σημαίνει κάνει σαφές γιατί συνέβη κάτι — όμως το αρχείο καταγράφει μόνο την ώρα και την κάρτα, όχι γιατί επέστρεψε ο κ. Baxter.' } }
                    ]
                }
            },
            // The guest's statement in the 14:00 incident report — husband away sailing from 08:00 (recorder, critic).
            guest_statement: {
                anim: 'mark', anchor: { x: 626, y: 146 }, status: 'beacon', order: 5,
                mark: { w: 96, h: 92, text: { en: 'AWAY FROM 08:00', el: 'ΕΚΤΟΣ ΑΠΟ 08:00' }, dy: -110 }, ringOff: { x: -164, y: 4 },
                reading: { en: 'AWAY FROM 08:00', el: 'ΕΚΤΟΣ ΑΠΟ 08:00' },
                observed: { en: 'husband away from 08:00', el: 'σύζυγος εκτός από 08:00' },
                expected: { en: 'to check against the logs', el: 'προς έλεγχο με τα αρχεία' },
                judge: {
                    q: { en: 'Who could enter, the guest says?', el: 'Ποιος μπορούσε να μπει, κατά την πελάτισσα;' },
                    opts: [
                        { label: { en: 'Only housekeeping', el: 'Μόνο το προσωπικό ορόφων' }, ok: true },
                        { label: { en: 'Her husband too', el: 'Και ο σύζυγός της' }, ok: false, why: { en: '“Her husband too” is not what she says — her statement puts him on a sailing trip from 08:00 until the evening.', el: 'το «Και ο σύζυγός της» δεν είναι αυτό που λέει — η δήλωσή της τον τοποθετεί σε εκδρομή με ιστιοπλοϊκό από τις 08:00 μέχρι το βράδυ.' } }
                    ]
                },
                note: {
                    term: { en: 'claims', el: 'ισχυρίζεται' },
                    gloss: { en: 'says that something is true, without proof', el: 'λέει ότι κάτι ισχύει, χωρίς απόδειξη' },
                    pre: { en: 'In her statement, the guest ', el: 'Στη δήλωσή της, η πελάτισσα ' },
                    post: { en: ' that her husband was away on a sailing trip from 08:00.', el: ' ότι ο σύζυγός της έλειπε σε εκδρομή με ιστιοπλοϊκό από τις 08:00.' },
                    hint: { en: 'She says it is true, without proof — the guest ___ it.', el: 'Λέει ότι ισχύει, χωρίς απόδειξη — η πελάτισσα το ___.' },
                    options: [
                        { word: { en: 'claims', el: 'ισχυρίζεται' }, ok: true },
                        { word: { en: 'proves', el: 'αποδεικνύει' }, ok: false, why: { en: 'proves means shows beyond doubt — but a statement is only what the guest says; it still has to be checked against the records.', el: 'το «αποδεικνύει» σημαίνει δείχνει χωρίς αμφιβολία — όμως μια δήλωση είναι μόνο όσα λέει η πελάτισσα· πρέπει ακόμη να ελεγχθεί με τα αρχεία.' } },
                        { word: { en: 'denies', el: 'αρνείται' }, ok: false, why: { en: 'denies means says something is not true — but the guest says her husband was away from 08:00.', el: 'το «αρνείται» σημαίνει λέει ότι κάτι δεν ισχύει — όμως η πελάτισσα λέει ότι ο σύζυγός της έλειπε από τις 08:00.' } }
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
