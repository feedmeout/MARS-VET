/**
 * AR scene config — Tourism · Scenario 05 · Location 0 · "The Immediate Crisis Assessment".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Double-Booking Crisis — Decision Under Pressure." An overbooking error: three rooms
 * double-booked, six guest parties arriving tomorrow. The crisis desk holds the PMS error screen, the
 * arrivals timeline, the occupancy board, the honeymoon reservation and a VIP loyalty badge. Each role
 * brings a different lens (guest profiles, financial impact, PR risk, legal) and must combine views
 * before time runs out. Collaborative jigsaw (same shape as the built tourism scenes), NOT an
 * equipment fault. Every role sees the shared central anchor — the PMS double-booking alert (3 rooms,
 * 6 parties; the overbooking guard was disabled in a software update) — plus a role-exclusive slice.
 * No fault is `root`, so EVERY role gets the "share with your team" nudge: the resolution only emerges
 * once the guest stakes, the zero-flex occupancy and the arrival deadline are combined.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → tour05_pms_error_screen, tour05_honeymoon_reservation, tour05_arrival_timeline  (3)
 *   narrator  → tour05_pms_error_screen, tour05_honeymoon_reservation, tour05_vip_loyalty_flag  (3)
 *   recorder  → tour05_pms_error_screen, tour05_occupancy_board                                 (2)
 *   critic    → tour05_pms_error_screen, tour05_occupancy_board, tour05_vip_loyalty_flag        (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A front-desk crisis of
 * screens/documents (a PMS monitor, a timeline, an occupancy board, a printout, a loyalty card) has no
 * heat/electrical/fluid/mechanical/dial physics, so per playbook §5b `mark` (the designated generic
 * for "physical evidence to flag/analyse") is the correct, non-lazy choice — the pattern the built
 * tourism scenes use. DELIBERATELY no readout tags: the art already prints every datum (100% /
 * DOUBLE-BOOKING DETECTED · 3 ROOMS / HONEYMOON PKG / VIP LOYALTY — PLATINUM). Differentiation is by
 * status colour: danger (red) for the double-booking error + the zero-flex 100% occupancy, beacon
 * (amber) for the honeymoon + VIP human stakes, info (teal) for the arrival deadline. Rings sit in the
 * wall/counter margins beside each object, never on it.
 *
 * Anchors derived from the real crisis-desk art (group translate + body rect on the 0 0 1200 800
 * viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-05',
        locationId: 'tourism_05_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-05_tourism_05_loc1_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        keepClear: [
            { x: 200, y: 80, w: 320, h: 150 },   // arrival timeline
            { x: 680, y: 100, w: 220, h: 160 },  // occupancy board
            { x: 450, y: 280, w: 320, h: 238 },  // PMS error screen
            { x: 200, y: 342, w: 272, h: 198 },  // honeymoon reservation
            { x: 614, y: 500, w: 206, h: 130 },  // VIP loyalty flag
            { x: 80, y: 608, w: 162, h: 82 }     // crisis to-do notepad
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the PMS's three conflicting
        // rooms light up one by one, a marker runs over the honeymoon
        // package, the occupancy board's 100% blinks, and the platinum
        // medal glints; a pin marks the first arrival on the timeline.
        lively: {
            students: true,
            visuals: {
                // The conflict table's three rows, 208, 312 and 407 (the screen at 450, 280).
                tour05_pms_error_screen: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 612, y: 348.8, w: 292, h: 8 }, { x: 612, y: 362.8, w: 292, h: 8 }, { x: 612, y: 376.8, w: 292, h: 8 }
                    ]
                },
                // The package's three lines (the card turned -4 degrees).
                tour05_honeymoon_reservation: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 267, y: 482.5, w: 95, h: 11, rotate: -4 }, { x: 297.5, y: 492.5, w: 154, h: 11, rotate: -4 },
                        { x: 273, y: 506.5, w: 103, h: 11, rotate: -4 }
                    ]
                },
                // The board's display (700, 138, 180 x 70), its words as printed.
                tour05_occupancy_board: {
                    kind: 'screen', base: 'hide', x: 700, y: 138, w: 180, h: 70, rx: 2, bg: '#3a0808', color: '#ff3030',
                    lines: [{ text: { en: '100%', el: '100%' }, size: 38 }, { text: { en: 'SOLD OUT · zero flex', el: 'SOLD OUT · zero flex' }, size: 9 }]
                },
                // On the card's gold medal (centre 660, 572).
                tour05_vip_loyalty_flag: {
                    kind: 'glint', points: [{ x: 648, y: 558, s: 7 }, { x: 676, y: 586, s: 6 }, { x: 684, y: 560, s: 5 }]
                },
                // On the timeline at 10:00 (the axis at 220, 172; 10:00 at x 280).
                tour05_arrival_timeline: { kind: 'pin', base: 'hide', x: 280, y: 172, r: 5.5, h: 16 }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful hospitality English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Crisis-reading only — what each screen/doc SHOWS;
        // NEVER the resolution the team must decide.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the front office's wall deep in
        // the card with the timeline and the occupancy board, the lamp
        // hanging in front of it, the PMS monitor and the honeymoon printout
        // standing out from it, the desk top coming forward with the badge,
        // the phone, the coffee and the notepad on it.
        depth: {
            students: true,
            wall: { y: 556, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Counter' }],
            parts: [
                { id: 'plaque', section: 'Brand plaque', z: -418, shadow: true, box: { x: 47, y: 29, w: 226, h: 50 } },
                { id: 'timeline', section: 'ARRIVALS TIMELINE', z: -412, shadow: true, box: { x: 197, y: 77, w: 326, h: 156 }, clues: ['tour05_arrival_timeline'] },
                { id: 'occupancy', section: 'OCCUPANCY BOARD', z: -410, thick: 8, shadow: true, box: { x: 676, y: 96, w: 228, h: 168 }, clues: ['tour05_occupancy_board'] },
                { id: 'monitor', section: 'PMS MONITOR with RED ERROR BANNER', z: -340, thick: 16, shadow: true, box: { x: 446, y: 276, w: 328, h: 244 }, clues: ['tour05_pms_error_screen'] },
                { id: 'lamp', section: 'Pendant lamp', z: -330, thick: 10, shadow: true, box: { x: 1035, y: 14, w: 50, h: 76 } },
                { id: 'printout', section: 'HONEYMOON RESERVATION PRINTOUT', z: -330, shadow: true, box: { x: 196, y: 338, w: 279, h: 205 }, clues: ['tour05_honeymoon_reservation'] },
                { id: 'badge', section: 'VIP LOYALTY BADGE / FLAG', base: 632, thick: 4, shadow: true, box: { x: 610, y: 496, w: 213, h: 138 }, clues: ['tour05_vip_loyalty_flag'] },
                { id: 'phone', section: 'Phone ringing on counter', base: 691, thick: 14, shadow: true, box: { x: 77, y: 605, w: 168, h: 88 } },
                { id: 'coffee', section: 'Coffee (cold) + notepad decor', base: 736, thick: 30, shadow: true, box: { x: 952, y: 655, w: 118, h: 83 } },
                { id: 'notepad', section: 'Scattered notepad', base: 780, shadow: true, box: { x: 840, y: 677, w: 121, h: 105 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): the PMS double-booking alert — 3 rooms, 6 parties.
            tour05_pms_error_screen: {
                anim: 'mark', anchor: { x: 610, y: 399 }, status: 'danger', order: 1,
                // ringOff x 230 (not 195): a phone-scale ring (±64 scene units on
                // iPhone SE) at x 805 sat 29 units inside the PMS screen's own
                // keep-clear right edge (x 770) — author it clear instead of
                // leaning on the runtime heal pass.
                mark: { w: 164, h: 123 }, ringOff: { x: 230, y: -30 },
                reading: { en: 'DOUBLE-BOOKED · 3', el: 'ΔΙΠΛΗ ΚΡΑΤ. · 3' },
                observed: { en: '3 rooms, 6 parties', el: '3 δωμάτια, 6 κρατήσεις' },
                expected: { en: 'each room booked once', el: 'μία κράτηση ανά δωμ.' },
                judge: {
                    q: { en: 'PMS booking check?', el: 'Έλεγχος κρατήσεων PMS;' },
                    opts: [
                        { label: { en: 'Double-booked · 3 rooms', el: 'Διπλοκρατημένα · 3' }, ok: true },
                        { label: { en: 'No conflicts', el: 'Καμία σύγκρουση' }, ok: false, why: { en: '“No conflicts” would mean each room booked once — but the PMS shows three rooms booked twice, across six parties.', el: 'το «Καμία σύγκρουση» θα σήμαινε μία κράτηση ανά δωμάτιο — όμως το PMS δείχνει τρία δωμάτια κλεισμένα δύο φορές, σε έξι κρατήσεις.' } }
                    ]
                },
                note: {
                    term: { en: 'detected', el: 'εντοπίσει' },
                    gloss: { en: 'discovered or picked up automatically', el: 'εντόπισε αυτόματα' },
                    pre: { en: 'The PMS has ', el: 'Το PMS έχει ' },
                    post: { en: ' three rooms double-booked across six parties.', el: ' τρία δωμάτια διπλοκρατημένα σε έξι κρατήσεις.' },
                    hint: { en: 'It automatically discovered the clash — the PMS has ___ it.', el: 'Εντόπισε αυτόματα τη σύγκρουση — το PMS την έχει ___.' },
                    options: [
                        { word: { en: 'detected', el: 'εντοπίσει' }, ok: true },
                        { word: { en: 'cleared', el: 'εκκαθαρίσει' }, ok: false, why: { en: 'cleared means sorted out and removed — but the double bookings are still there on the error screen.', el: 'το «εκκαθαρίσει» σημαίνει τακτοποίησε και έσβησε — όμως οι διπλές κρατήσεις εμφανίζονται ακόμη στην οθόνη σφάλματος.' } },
                        { word: { en: 'merged', el: 'συγχωνεύσει' }, ok: false, why: { en: 'merged means joined into one — but the six bookings are still separate parties clashing over three rooms.', el: 'το «συγχωνεύσει» σημαίνει ένωσε σε ένα — όμως οι έξι κρατήσεις είναι ακόμη χωριστές και διεκδικούν τα ίδια τρία δωμάτια.' } }
                    ]
                }
            },
            // Honeymoon reservation printout (navigator, narrator) — high emotional + review stakes.
            tour05_honeymoon_reservation: {
                anim: 'mark', anchor: { x: 336, y: 441 }, status: 'beacon', order: 2,
                mark: { w: 140, h: 103, rotate: -4 }, ringOff: { x: -20, y: 132 },
                reading: { en: 'HONEYMOON pkg', el: 'ΜΗΝΑΣ ΜΕΛΙΤΟΣ' },
                observed: { en: 'high-stakes party in the clash', el: 'ευαίσθητη κράτηση στη σύγκρουση' },
                expected: { en: 'booking honoured', el: 'κράτηση να τηρηθεί' },
                judge: {
                    q: { en: 'Honeymoon party?', el: 'Κράτηση μήνα του μέλιτος;' },
                    opts: [
                        { label: { en: 'In the conflict', el: 'Μέσα στη σύγκρουση' }, ok: true },
                        { label: { en: 'Unaffected', el: 'Ανεπηρέαστη' }, ok: false, why: { en: '“Unaffected” would mean the honeymoon booking is safe — but it is one of the six parties competing for three rooms.', el: 'το «Ανεπηρέαστη» θα σήμαινε ότι η κράτηση του μήνα του μέλιτος είναι ασφαλής — όμως είναι μία από τις έξι κρατήσεις που διεκδικούν τρία δωμάτια.' } }
                    ]
                },
                note: {
                    term: { en: 'entangled', el: 'μπλεγμένο' },
                    gloss: { en: 'caught up in a complicated situation', el: 'μπλεγμένο σε μια περίπλοκη κατάσταση' },
                    pre: { en: 'The honeymoon package is ', el: 'Το πακέτο μήνα του μέλιτος είναι ' },
                    post: { en: ' in the double-booking clash.', el: ' στη διπλή κράτηση.' },
                    hint: { en: 'Caught up in the clash — the honeymoon booking is ___.', el: 'Μπλεγμένο στη σύγκρουση — το πακέτο είναι ___.' },
                    options: [
                        { word: { en: 'entangled', el: 'μπλεγμένο' }, ok: true },
                        { word: { en: 'excluded', el: 'εξαιρεμένο' }, ok: false, why: { en: 'excluded means kept out — but the honeymoon booking is one of the six parties in the clash.', el: 'το «εξαιρεμένο» σημαίνει κρατημένο έξω — όμως η κράτηση του μήνα του μέλιτος είναι μία από τις έξι της διπλής κράτησης.' } },
                        { word: { en: 'secured', el: 'εξασφαλισμένο' }, ok: false, why: { en: 'secured means safely confirmed — but the honeymoon room is at risk in the double booking, not safe.', el: 'το «εξασφαλισμένο» σημαίνει επιβεβαιωμένο με ασφάλεια — όμως το δωμάτιο του μήνα του μέλιτος κινδυνεύει από τη διπλή κράτηση.' } }
                    ]
                }
            },
            // Occupancy board at 100% (recorder, critic) — zero spare rooms, no internal swap.
            tour05_occupancy_board: {
                anim: 'mark', anchor: { x: 790, y: 180 }, status: 'danger', order: 3,
                mark: { w: 114, h: 84 }, ringOff: { x: 175, y: -15 },
                reading: { en: '100% full', el: '100% πληρότητα' },
                observed: { en: 'zero spare rooms', el: 'κανένα ελεύθερο' },
                expected: { en: 'a room to swap into', el: 'δωμάτιο για αλλαγή' },
                judge: {
                    q: { en: 'House occupancy?', el: 'Πληρότητα ξενοδοχείου;' },
                    opts: [
                        { label: { en: 'Full · no swap room', el: 'Γεμάτο · χωρίς εφεδρ.' }, ok: true },
                        { label: { en: 'Spare rooms', el: 'Υπάρχουν ελεύθερα' }, ok: false, why: { en: '“Spare rooms” would mean a room to move a guest into — but the board shows 100% occupancy with none free.', el: 'το «Υπάρχουν ελεύθερα» θα σήμαινε δωμάτιο για να μετακινηθεί ένας πελάτης — όμως ο πίνακας δείχνει 100% πληρότητα χωρίς κανένα ελεύθερο.' } }
                    ]
                },
                note: {
                    term: { en: 'saturated', el: 'κορεσμένο' },
                    gloss: { en: 'completely full, no spare capacity', el: 'εντελώς γεμάτο, χωρίς εφεδρεία' },
                    pre: { en: 'The hotel sits ', el: 'Το ξενοδοχείο είναι ' },
                    post: { en: ' at 100% occupancy, with no room to swap into.', el: ' στο 100% πληρότητας, χωρίς δωμάτιο για αλλαγή.' },
                    hint: { en: 'Completely full with no spare capacity — the hotel is ___.', el: 'Εντελώς γεμάτο χωρίς εφεδρεία — το ξενοδοχείο είναι ___.' },
                    options: [
                        { word: { en: 'saturated', el: 'κορεσμένο' }, ok: true },
                        { word: { en: 'empty', el: 'άδειο' }, ok: false, why: { en: 'empty means with no guests at all — but the hotel is at 100% occupancy.', el: 'το «άδειο» σημαίνει χωρίς κανέναν πελάτη — όμως το ξενοδοχείο είναι στο 100% πληρότητας.' } },
                        { word: { en: 'available', el: 'διαθέσιμο' }, ok: false, why: { en: 'available means free to offer — but at 100% occupancy there is no room left to swap into.', el: 'το «διαθέσιμο» σημαίνει ελεύθερο για να δοθεί — όμως στο 100% πληρότητας δεν μένει δωμάτιο για αλλαγή.' } }
                    ]
                }
            },
            // VIP loyalty-tier badge (narrator, critic) — high-LTV repeat guest, churn risk.
            tour05_vip_loyalty_flag: {
                anim: 'mark', anchor: { x: 717, y: 565 }, status: 'beacon', order: 4,
                mark: { w: 107, h: 69, rotate: 3 }, ringOff: { x: 168, y: -18 },
                reading: { en: 'VIP · PLATINUM', el: 'VIP · PLATINUM' },
                observed: { en: 'platinum repeat guest', el: 'πελάτης platinum' },
                expected: { en: 'retention priority', el: 'προτεραιότητα διατήρ.' },
                judge: {
                    q: { en: 'Affected guest tier?', el: 'Κατηγορία πελάτη;' },
                    opts: [
                        { label: { en: 'VIP · churn risk', el: 'VIP · ρίσκο απώλειας' }, ok: true },
                        { label: { en: 'Standard', el: 'Απλός' }, ok: false, why: { en: '“Standard” would mean an ordinary booking — but the flag marks the guest as a platinum-tier VIP.', el: 'το «Απλός» θα σήμαινε συνηθισμένο πελάτη — όμως η σήμανση δείχνει πελάτη VIP βαθμίδας platinum.' } }
                    ]
                },
                note: {
                    term: { en: 'ranks', el: 'κατατάσσεται' },
                    gloss: { en: 'holds a particular level or status', el: 'κατέχει ένα συγκεκριμένο επίπεδο/βαθμίδα' },
                    pre: { en: 'One affected guest ', el: 'Ένας από τους θιγόμενους πελάτες ' },
                    post: { en: ' as a platinum-tier loyalty VIP.', el: ' ως VIP πιστότητας βαθμίδας platinum.' },
                    hint: { en: 'He holds platinum status — the guest ___ as a VIP.', el: 'Κατέχει βαθμίδα platinum — ο πελάτης ___ ως VIP.' },
                    options: [
                        { word: { en: 'ranks', el: 'κατατάσσεται' }, ok: true },
                        { word: { en: 'registers', el: 'εγγράφεται' }, ok: false, why: { en: 'registers means signs up or checks in — but the sentence is about the guest’s level in the loyalty scheme, not signing up.', el: 'το «εγγράφεται» σημαίνει γράφεται ή κάνει check-in — όμως η πρόταση μιλά για το επίπεδο του πελάτη στο πρόγραμμα πιστότητας, όχι για εγγραφή.' } },
                        { word: { en: 'downgrades', el: 'υποβιβάζεται' }, ok: false, why: { en: 'downgrades means drops to a lower level — but the guest holds platinum status as a loyal VIP.', el: 'το «υποβιβάζεται» σημαίνει πέφτει σε χαμηλότερο επίπεδο — όμως ο πελάτης έχει βαθμίδα platinum ως πιστός VIP.' } }
                    ]
                }
            },
            // Tomorrow's arrival timeline (navigator only) — first affected guest at 10:00, decide tonight.
            tour05_arrival_timeline: {
                anim: 'mark', anchor: { x: 360, y: 155 }, status: 'info', order: 5,
                mark: { w: 164, h: 79 }, ringOff: { x: 0, y: 103 },
                reading: { en: 'FIRST 10:00', el: 'ΠΡΩΤΗ 10:00' },
                observed: { en: 'first arrival 10:00 tomorrow', el: 'πρώτη άφιξη 10:00 αύριο' },
                expected: { en: 'time to resolve', el: 'χρόνος για επίλυση' },
                judge: {
                    q: { en: 'Decision window?', el: 'Χρονικό περιθώριο;' },
                    opts: [
                        { label: { en: 'Tight · 10:00 arrival', el: 'Στενό · άφιξη 10:00' }, ok: true },
                        { label: { en: 'Ample', el: 'Άνετο' }, ok: false, why: { en: '“Ample” would mean plenty of time to sort it out — but the first affected guest arrives at 10:00 tomorrow.', el: 'το «Άνετο» θα σήμαινε άφθονο χρόνο για λύση — όμως ο πρώτος θιγόμενος πελάτης φτάνει αύριο στις 10:00.' } }
                    ]
                },
                note: {
                    term: { en: 'looms', el: 'πλησιάζει' },
                    gloss: { en: 'approaches and feels close and pressing', el: 'πλησιάζει και γίνεται πιεστικό' },
                    pre: { en: 'The first affected arrival ', el: 'Η πρώτη θιγόμενη άφιξη ' },
                    post: { en: ' at 10:00 tomorrow, leaving little time to decide.', el: ' στις 10:00 αύριο, αφήνοντας λίγο χρόνο για απόφαση.' },
                    hint: { en: 'It approaches and feels pressing — the 10:00 arrival ___.', el: 'Πλησιάζει και γίνεται πιεστική — η άφιξη των 10:00 ___.' },
                    options: [
                        { word: { en: 'looms', el: 'πλησιάζει' }, ok: true },
                        { word: { en: 'passed', el: 'πέρασε' }, ok: false, why: { en: 'passed means already over — but the arrival is still ahead, at 10:00 tomorrow.', el: 'το «πέρασε» σημαίνει ότι έχει ήδη γίνει — όμως η άφιξη είναι ακόμη μπροστά μας, αύριο στις 10:00.' } },
                        { word: { en: 'eases', el: 'χαλαρώνει' }, ok: false, why: { en: 'eases means becomes less pressing — but with the arrival at 10:00 tomorrow the pressure is growing, not easing.', el: 'το «χαλαρώνει» σημαίνει γίνεται λιγότερο πιεστικό — όμως με την άφιξη αύριο στις 10:00 η πίεση μεγαλώνει, δεν μειώνεται.' } }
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
