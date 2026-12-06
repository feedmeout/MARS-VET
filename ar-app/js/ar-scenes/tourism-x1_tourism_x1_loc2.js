/**
 * AR scene config — Tourism · Extension x1 · Location 1 · "The Recovery Meeting".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: *Four Out of Ten — Answering an Online Review*, a library scenario
 * outside the six-week sequence (`extension: true` in the catalogue). Loc 1 is
 * the General Manager's office the day after the review: the action-plan
 * whiteboard on the wall and, on the table, the service-recovery policy, the
 * housekeeping roster, the refund form and the draft voucher. The policy card
 * is the shared anchor (all roles); each role holds two of the other four
 * records. No fault is `root`: the recovery and the internal note need every
 * department's piece, so every role gets the "share with your team" nudge.
 *
 * Role split (from the location's roleVisibility) — every role 3, all share the policy card:
 *   navigator → recovery_policy_card, refund_form_pending, gesture_voucher_draft
 *   narrator  → recovery_policy_card, housekeeping_roster, action_plan_whiteboard
 *   recorder  → recovery_policy_card, housekeeping_roster, refund_form_pending
 *   critic    → recovery_policy_card, gesture_voucher_draft, action_plan_whiteboard
 *
 * Anim mapping — the existing `mark` reticle on every clue. The four table
 * rings form one row above the cards (the table cards leave no gutter a
 * phone-scale ring fits in), and the whiteboard ring sits on the wall to its
 * right. status: alert→danger, warning→beacon, info→info.
 *
 * Anchors are measured on the neutral target art (1200×800); sceneX/Y in the
 * catalogue are the same points in percent.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-x1',
        locationId: 'tourism_x1_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-x1_tourism_x1_loc2_target.svg',

        // The records the CTA/ring/chip placement passes must not bury
        // (axis-aligned boxes around the tilted cards, scene coords).
        keepClear: [
            { x: 372, y: 28, w: 456, h: 284 },   // ACTION PLAN whiteboard
            { x: 52, y: 430, w: 268, h: 230 },   // SERVICE-RECOVERY POLICY card
            { x: 338, y: 444, w: 264, h: 246 },  // HOUSEKEEPING ROSTER
            { x: 628, y: 438, w: 254, h: 236 },  // REFUND REQUEST form
            { x: 906, y: 444, w: 258, h: 214 }   // draft gift voucher
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the clock ticks on, a marker
        // runs over the policy's two limits, the roster's two sick rows light
        // up, and dashes run round the empty places: the refund's signature
        // line, the voucher's approval line and the action plan's missing
        // date.
        lively: {
            students: true,
            clocks: [{ x: 1080, y: 78, r: 27, color: '#d0342c', from: 25 }],
            visuals: {
                // The card's Front Office Manager and General Manager lines (at 55, 447, turned -3 degrees).
                recovery_policy_card: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 190.6, y: 550.8, w: 222, h: 11, rotate: -3 }, { x: 191.5, y: 566.9, w: 222, h: 11, rotate: -3 }
                    ]
                },
                // The roster's two Sick rows (at 349, 448, turned 2 degrees).
                housekeeping_roster: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 470.6, y: 548.5, w: 234, h: 12, rotate: 2 }, { x: 469.3, y: 584.6, w: 234, h: 12, rotate: 2 }
                    ]
                },
                // The form's empty manager-signature line (at 631, 450, turned -2 degrees).
                refund_form_pending: { kind: 'slot', base: 'hide', x: 747.7, y: 630.3, w: 120, h: 16, rx: 2, rotate: -2 },
                // The voucher's empty approval line (at 922, 448, turned 4 degrees).
                gesture_voucher_draft: { kind: 'slot', base: 'hide', x: 1000.7, y: 610.6, w: 134, h: 16, rx: 2, rotate: 4 },
                // The first action's empty BY cell.
                action_plan_whiteboard: { kind: 'slot', base: 'hide', x: 746, y: 126, w: 60, h: 22, rx: 3, color: '#ff5a4a' }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the meeting room's wall deep in
        // the card, its window opening onto the harbour far behind, the clock,
        // the print and the whiteboard standing out from it, the meeting
        // table coming forward with the four cards lying on it and the cups
        // and the pen standing on it.
        depth: {
            students: true,
            wall: { y: 330, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Wall and meeting table', pick: [1, 2, 3] }, { section: 'SERVICE-RECOVERY POLICY card' },
                { section: 'HOUSEKEEPING ROSTER' }, { section: 'REFUND REQUEST form' }, { section: 'Draft gift voucher' }],
            floorClues: ['recovery_policy_card', 'housekeeping_roster', 'refund_form_pending', 'gesture_voucher_draft'],
            hole: { x: 46, y: 46, w: 248, h: 198, r: 0 },
            parts: [
                { id: 'outside', section: 'Window onto the harbour', pick: [1, 2, 3, 4, 5], z: -900, behind: true, pad: 140, box: { x: 48, y: 48, w: 244, h: 194 } },
                { id: 'glazing', section: 'Window onto the harbour', pick: [6], z: -430, box: { x: 165, y: 44, w: 10, h: 202 } },
                { id: 'print', section: 'Wall clock and framed harbour print', pick: [3, 4, 5, 6], z: -418, thick: 6, shadow: true, box: { x: 945, y: 135, w: 200, h: 160 } },
                { id: 'clock', section: 'Wall clock and framed harbour print', pick: [0, 1, 2], z: -416, thick: 8, shadow: true, box: { x: 1042, y: 40, w: 76, h: 76 } },
                { id: 'whiteboard', section: 'ACTION PLAN WHITEBOARD', z: -395, thick: 20, shadow: true, box: { x: 370, y: 26, w: 460, h: 284 }, clues: ['action_plan_whiteboard'] },
                { id: 'pen', section: 'Decor: coffee cups and a pen', children: [4], base: 749, shadow: true, box: { x: 554, y: 715, w: 136, h: 36 } },
                { id: 'cup1', section: 'Decor: coffee cups and a pen', children: [0, 1], base: 766, thick: 40, shadow: true, box: { x: 266, y: 698, w: 68, h: 71 } },
                { id: 'cup2', section: 'Decor: coffee cups and a pen', children: [2, 3], base: 771, thick: 40, shadow: true, box: { x: 846, y: 703, w: 68, h: 71 } }
            ]
        },

        visuals: {
            // Shared anchor (all roles): who may approve a goodwill gesture.
            recovery_policy_card: {
                anim: 'mark', anchor: { x: 186, y: 558 }, status: 'info', order: 1,
                mark: { w: 112, h: 30, rotate: -3 }, ringOff: { x: 0, y: -183 },
                reading: { en: 'FOM ≤ €100 · GM > €100', el: 'Δ/ντής Υποδ. ≤ €100 · ΓΔ > €100' },
                observed: { en: 'limits by job title', el: 'όρια ανά θέση' },
                expected: { en: 'gesture within a limit', el: 'χειρονομία εντός ορίου' },
                judge: {
                    q: { en: 'Who approves a €165 gesture?', el: 'Ποιος εγκρίνει χειρονομία €165;' },
                    opts: [
                        { label: { en: 'General Manager', el: 'Γενικός Διευθυντής' }, ok: true },
                        { label: { en: 'Front Office Manager', el: 'Διευθυντής Υποδοχής' }, ok: false, why: { en: '“Front Office Manager” would mean a gesture of up to €100 — but €165 is more than that limit, so the card sends it higher.', el: 'το «Διευθυντής Υποδοχής» θα σήμαινε χειρονομία έως €100 — όμως τα €165 είναι περισσότερα από το όριο, οπότε η κάρτα τη στέλνει ψηλότερα.' } }
                    ]
                },
                note: {
                    term: { en: 'exceeds', el: 'ξεπερνά' },
                    gloss: { en: 'goes above', el: 'πηγαίνει πάνω από' },
                    pre: { en: 'A €165 gesture ', el: 'Μια χειρονομία €165 ' },
                    post: { en: ' the Front Office Manager\'s €100 limit.', el: ' το όριο των €100 του Διευθυντή Υποδοχής.' },
                    hint: { en: 'It goes above the limit — a €165 gesture ___ €100.', el: 'Πηγαίνει πάνω από το όριο — μια χειρονομία €165 ___ τα €100.' },
                    options: [
                        { word: { en: 'exceeds', el: 'ξεπερνά' }, ok: true },
                        { word: { en: 'matches', el: 'ισούται με' }, ok: false, why: { en: 'matches means is the same as — but €165 is €65 more than the €100 limit.', el: 'το «ισούται με» σημαίνει είναι ίσο με — όμως τα €165 είναι €65 περισσότερα από το όριο των €100.' } },
                        { word: { en: 'lowers', el: 'μειώνει' }, ok: false, why: { en: 'lowers means makes smaller — but the gesture does not change the limit; at €165 it is simply larger than €100.', el: 'το «μειώνει» σημαίνει κάνει μικρότερο — όμως η χειρονομία δεν αλλάζει το όριο· με €165 είναι απλώς μεγαλύτερη από τα €100.' } }
                    ]
                }
            },
            // Housekeeping roster: four of six attendants, no cover (narrator, recorder).
            housekeeping_roster: {
                anim: 'mark', anchor: { x: 470, y: 580 }, status: 'beacon', order: 2,
                mark: { w: 114, h: 78, rotate: 2, text: { en: 'COVER: NONE', el: 'ΚΑΛΥΨΗ: ΚΑΜΙΑ' }, dx: 95, dy: -200 }, ringOff: { x: 0, y: -200 },
                reading: { en: '4 of 6 · 17 rooms each', el: '4 από 6 · 17 δωμ. η καθεμία' },
                observed: { en: '2 off sick, no cover', el: '2 άρρωστες, χωρίς κάλυψη' },
                expected: { en: '6 on duty · 13 rooms', el: '6 σε υπηρεσία · 13 δωμ.' },
                judge: {
                    q: { en: 'Absences covered?', el: 'Καλύφθηκαν οι απουσίες;' },
                    opts: [
                        { label: { en: 'No · no agency cover', el: 'Όχι · καμία εξωτερική κάλυψη' }, ok: true },
                        { label: { en: 'Yes · two temps booked', el: 'Ναι · κλείστηκαν δύο έκτακτες' }, ok: false, why: { en: '“Yes · two temps booked” would mean the two sick attendants were replaced — but the cover line for 12 May says none.', el: 'το «Ναι · κλείστηκαν δύο έκτακτες» θα σήμαινε ότι οι δύο άρρωστες καμαριέρες αντικαταστάθηκαν — όμως η γραμμή κάλυψης για τις 12 Μαΐου γράφει «καμία».' } }
                    ]
                },
                note: {
                    term: { en: 'understaffed', el: 'υποστελεχωμένο' },
                    gloss: { en: 'working with fewer people than the job needs', el: 'με λιγότερο προσωπικό από όσο χρειάζεται η δουλειά' },
                    pre: { en: 'On 12 May housekeeping was ', el: 'Στις 12 Μαΐου το τμήμα ορόφων ήταν ' },
                    post: { en: ': four attendants did the work of six.', el: ': τέσσερις καμαριέρες έκαναν τη δουλειά έξι.' },
                    hint: { en: 'Fewer people than the job needs — housekeeping was ___.', el: 'Λιγότερο προσωπικό από όσο χρειάζεται — το τμήμα ορόφων ήταν ___.' },
                    options: [
                        { word: { en: 'understaffed', el: 'υποστελεχωμένο' }, ok: true },
                        { word: { en: 'overstaffed', el: 'υπερστελεχωμένο' }, ok: false, why: { en: 'overstaffed means more people than the job needs — but two of the six attendants were missing.', el: 'το «υπερστελεχωμένο» σημαίνει με περισσότερο προσωπικό από όσο χρειάζεται — όμως έλειπαν δύο από τις έξι καμαριέρες.' } },
                        { word: { en: 'closed', el: 'κλειστό' }, ok: false, why: { en: 'closed means not working at all — but four attendants were on duty and cleaned the rooms.', el: 'το «κλειστό» σημαίνει ότι δεν λειτουργούσε καθόλου — όμως τέσσερις καμαριέρες ήταν σε υπηρεσία και καθάρισαν τα δωμάτια.' } }
                    ]
                }
            },
            // Accounts: the €46.00 refund still pending (navigator, recorder).
            refund_form_pending: {
                anim: 'mark', anchor: { x: 756, y: 596 }, status: 'danger', order: 3,
                mark: { w: 110, h: 56, rotate: -2, text: { en: 'PENDING · UNSIGNED', el: 'ΕΚΚΡΕΜΕΙ · ΧΩΡΙΣ ΥΠΟΓΡ.' }, dx: 114, dy: -218 }, ringOff: { x: 0, y: -218 },
                reading: { en: '€46.00 · pending', el: '€46,00 · εκκρεμεί' },
                observed: { en: 'no signature yet', el: 'χωρίς υπογραφή ακόμη' },
                expected: { en: 'refunded the same day', el: 'επιστροφή την ίδια μέρα' },
                judge: {
                    q: { en: 'Refund sent to the guest?', el: 'Στάλθηκε η επιστροφή;' },
                    opts: [
                        { label: { en: 'Not yet · pending', el: 'Όχι ακόμη · εκκρεμεί' }, ok: true },
                        { label: { en: 'Yes · paid back', el: 'Ναι · επιστράφηκε' }, ok: false, why: { en: '“Yes · paid back” would mean the money is already on its way to the guest — but the form is marked pending and nobody has signed it.', el: 'το «Ναι · επιστράφηκε» θα σήμαινε ότι τα χρήματα είναι ήδη καθ’ οδόν προς την επισκέπτρια — όμως το έντυπο γράφει «εκκρεμεί» και δεν το έχει υπογράψει κανείς.' } }
                    ]
                },
                note: {
                    term: { en: 'credited', el: 'πιστωθούν' },
                    gloss: { en: 'paid back into an account', el: 'επιστραφούν σε έναν λογαριασμό' },
                    pre: { en: 'The €46.00 must be ', el: 'Τα €46,00 πρέπει να ' },
                    post: { en: ' to the guest\'s card the same day.', el: ' στην κάρτα της επισκέπτριας την ίδια μέρα.' },
                    hint: { en: 'Paid back into her account — the €46.00 must be ___ today.', el: 'Επιστρέφονται στον λογαριασμό της — τα €46,00 πρέπει να ___ σήμερα.' },
                    options: [
                        { word: { en: 'credited', el: 'πιστωθούν' }, ok: true },
                        { word: { en: 'debited', el: 'χρεωθούν' }, ok: false, why: { en: 'debited means taken out of an account — but the guest is owed the €46.00, so the money goes back onto her card.', el: 'το «χρεωθούν» σημαίνει να αφαιρεθούν από έναν λογαριασμό — όμως η επισκέπτρια δικαιούται τα €46,00, οπότε τα χρήματα επιστρέφουν στην κάρτα της.' } },
                        { word: { en: 'invoiced', el: 'τιμολογηθούν' }, ok: false, why: { en: 'invoiced means billed with a request for payment — but the guest has already paid, and the hotel owes her the money.', el: 'το «τιμολογηθούν» σημαίνει να εκδοθεί τιμολόγιο για πληρωμή — όμως η επισκέπτρια έχει ήδη πληρώσει, και το ξενοδοχείο της χρωστά τα χρήματα.' } }
                    ]
                }
            },
            // The goodwill gesture: a €165 free night with an empty approval line (navigator, critic).
            gesture_voucher_draft: {
                anim: 'mark', anchor: { x: 1032, y: 596 }, status: 'beacon', order: 4,
                mark: { w: 104, h: 40, rotate: 4, text: { en: '€165 > €100', el: '€165 > €100' }, dx: 88, dy: -218 }, ringOff: { x: 4, y: -218 },
                reading: { en: '€165 · 12 months', el: '€165 · 12 μήνες' },
                observed: { en: 'approval line empty', el: 'κενή γραμμή έγκρισης' },
                expected: { en: 'General Manager\'s signature', el: 'υπογραφή του ΓΔ' },
                judge: {
                    q: { en: 'Voucher ready to send?', el: 'Έτοιμο για αποστολή;' },
                    opts: [
                        { label: { en: 'No · needs GM sign-off', el: 'Όχι · θέλει υπογραφή ΓΔ' }, ok: true },
                        { label: { en: 'Yes · send it today', el: 'Ναι · στείλτε το σήμερα' }, ok: false, why: { en: '“Yes · send it today” would mean the voucher is approved — but its approval line is empty, and €165 is above the Front Office Manager\'s limit.', el: 'το «Ναι · στείλτε το σήμερα» θα σήμαινε ότι το κουπόνι έχει εγκριθεί — όμως η γραμμή έγκρισης είναι κενή και τα €165 είναι πάνω από το όριο του Διευθυντή Υποδοχής.' } }
                    ]
                },
                note: {
                    term: { en: 'valid', el: 'ισχύει' },
                    gloss: { en: 'able to be used officially', el: 'μπορεί να χρησιμοποιηθεί επίσημα' },
                    pre: { en: 'The free night is ', el: 'Η δωρεάν διανυκτέρευση ' },
                    post: { en: ' for 12 months from the day the voucher is sent.', el: ' για 12 μήνες από την ημέρα που θα σταλεί το κουπόνι.' },
                    hint: { en: 'Able to be used officially — the free night is ___ for 12 months.', el: 'Μπορεί να χρησιμοποιηθεί επίσημα — η δωρεάν διανυκτέρευση ___ για 12 μήνες.' },
                    options: [
                        { word: { en: 'valid', el: 'ισχύει' }, ok: true },
                        { word: { en: 'expired', el: 'έληξε' }, ok: false, why: { en: 'expired means no longer usable — but the voucher has not even been sent; its 12 months start on the day it goes out.', el: 'το «έληξε» σημαίνει δεν μπορεί πια να χρησιμοποιηθεί — όμως το κουπόνι δεν έχει καν σταλεί· οι 12 μήνες του αρχίζουν την ημέρα που θα φύγει.' } },
                        { word: { en: 'refundable', el: 'επιστρέφεται' }, ok: false, why: { en: 'refundable means it can be paid back as money — but the voucher is a free night on a return stay, not cash.', el: 'το «επιστρέφεται» σημαίνει ότι δίνεται πίσω σε χρήματα — όμως το κουπόνι είναι μια δωρεάν διανυκτέρευση σε επόμενη διαμονή, όχι μετρητά.' } }
                    ]
                }
            },
            // The action plan: the inspection action has no deadline (narrator, critic).
            action_plan_whiteboard: {
                anim: 'mark', anchor: { x: 765, y: 138 }, status: 'beacon', order: 5,
                mark: { w: 40, h: 16, text: { en: 'DEADLINE?', el: 'ΠΡΟΘΕΣΜΙΑ;' }, dx: 115, dy: 72 }, ringOff: { x: 115, y: 27 },
                reading: { en: '3 actions · 1 without a date', el: '3 ενέργειες · 1 χωρίς ημερομηνία' },
                observed: { en: 'inspection: no deadline', el: 'επιθεώρηση: χωρίς προθεσμία' },
                expected: { en: 'owner and date on each', el: 'υπεύθυνος και ημερομηνία σε όλες' },
                judge: {
                    q: { en: 'Plan complete?', el: 'Πλήρες το σχέδιο;' },
                    opts: [
                        { label: { en: 'No · one date missing', el: 'Όχι · λείπει μία ημερομηνία' }, ok: true },
                        { label: { en: 'Yes · all set', el: 'Ναι · όλα έτοιμα' }, ok: false, why: { en: '“Yes · all set” would mean every action has an owner and a date — but the inspection action still has an empty deadline.', el: 'το «Ναι · όλα έτοιμα» θα σήμαινε ότι κάθε ενέργεια έχει υπεύθυνο και ημερομηνία — όμως η ενέργεια της επιθεώρησης έχει ακόμη κενή προθεσμία.' } }
                    ]
                },
                note: {
                    term: { en: 'assigned', el: 'ανατίθεται' },
                    gloss: { en: 'given to someone as their job', el: 'δίνεται σε κάποιον ως δουλειά του' },
                    pre: { en: 'Each action is ', el: 'Κάθε ενέργεια ' },
                    post: { en: ' to one named manager, who is responsible for it.', el: ' σε έναν συγκεκριμένο διευθυντή, που είναι υπεύθυνος γι’ αυτήν.' },
                    hint: { en: 'Given to someone as their job — each action is ___ to one manager.', el: 'Δίνεται σε κάποιον ως δουλειά του — κάθε ενέργεια ___ σε έναν διευθυντή.' },
                    options: [
                        { word: { en: 'assigned', el: 'ανατίθεται' }, ok: true },
                        { word: { en: 'postponed', el: 'αναβάλλεται' }, ok: false, why: { en: 'postponed means moved to a later date — but the board gives each action an owner to carry it out, not a delay.', el: 'το «αναβάλλεται» σημαίνει πάει για αργότερα — όμως ο πίνακας δίνει σε κάθε ενέργεια έναν υπεύθυνο για να την εκτελέσει, όχι καθυστέρηση.' } },
                        { word: { en: 'denied', el: 'απορρίπτεται' }, ok: false, why: { en: 'denied means refused — but each action on the board has an owner written beside it, who takes it on.', el: 'το «απορρίπτεται» σημαίνει δεν γίνεται δεκτή — όμως κάθε ενέργεια στον πίνακα έχει δίπλα της έναν υπεύθυνο που την αναλαμβάνει.' } }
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
