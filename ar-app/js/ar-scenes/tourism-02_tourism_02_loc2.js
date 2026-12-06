/**
 * AR scene config — Tourism · Scenario 02 · Location 1 · The Staff Accounts & The Root Cause.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Conference Disaster — Reconstructing a Service Failure." Location 1 is the root-cause
 * INVESTIGATION CORKBOARD (the twin of Location 0's evidence desk): five pinned documents that,
 * combined, reconstruct how a premium conference failed. Built as a collaborative evidence jigsaw
 * (same shape as the HVAC-06 convergence scenes): the SHARED anchor is the contract-vs-delivery
 * comparison sheet (all four roles), and each role then holds a different slice of evidence —
 * Elena's timeline, the missing Athena room, the Wi-Fi mismatch, the staffing budget-cut memo.
 * No single fault is `root`, so every role gets the "share with your team" COLLAB nudge — the
 * point is reconstructing the failure by combining the pieces. (The budget-cut memo is the
 * narrative root cause but is navigator-only + required:false, so we leave `root` unset to keep
 * every role nudged toward collaboration.)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine NOT touched). A corkboard of pinned
 * papers has no heat/electrical/fluid/mechanical/dial physics, so `mark` (the playbook's designated
 * generic for "physical evidence to flag/analyse") is the correct, non-lazy choice — the same
 * pattern Location 0 and the HVAC document scenes use. Differentiation is by status
 * colour + readout tag, NOT by faking a physics animation.
 *
 * Anchors derived from the real corkboard art (group translate + rect on the 0 0 1200 800
 * viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-02',
        locationId: 'tourism_02_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-02_tourism_02_loc2_target.svg',

        // Background-art documents the CTA/ring/chip placement passes must
        // not bury (scene coords, 1200×800).
        keepClear: [
            { x: 149, y: 222, w: 253, h: 207 },  // ELENA — DAY 1 TIMELINE post-it
            { x: 420, y: 124, w: 364, h: 216 },  // CONTRACT vs DELIVERY table
            { x: 754, y: 160, w: 171, h: 171 },  // missing breakout-room note
            { x: 254, y: 470, w: 206, h: 130 },  // Wi-Fi network mismatch card
            { x: 640, y: 425, w: 231, h: 175 },  // staffing budget-cut memo
            { x: 380, y: 650, w: 440, h: 90 },   // ROOT CAUSE HYPOTHESIS box
            { x: 889, y: 620, w: 191, h: 128 }   // NEXT STEPS note
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the comparison's six breached
        // rows light up one by one, Elena's morning is measured from 07:00 to
        // 09:20, dashes run round the missing Athena room, and a marker runs
        // over the SSID handed out and the memo's staffing cut.
        lively: {
            students: true,
            visuals: {
                // Rows 2, 4, 5, 6, 7 and 8 of the table (at 420, 130, turned -1 degree; rows 14 apart).
                contract_vs_delivery_comparison: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 601.2, y: 199.7, w: 348, h: 8, rotate: -1 }, { x: 601.7, y: 227.7, w: 348, h: 8, rotate: -1 },
                        { x: 602, y: 241.6, w: 348, h: 8, rotate: -1 }, { x: 602.2, y: 255.6, w: 348, h: 8, rotate: -1 },
                        { x: 602.5, y: 269.6, w: 348, h: 8, rotate: -1 }, { x: 602.7, y: 283.6, w: 348, h: 8, rotate: -1 }
                    ]
                },
                // Down the notebook's margin, from the 07:00 entry to the 09:20 one.
                elena_personal_timeline: { kind: 'measure', base: 'hide', x1: 198, y1: 299, x2: 203, y2: 396 },
                // The dashed outline where the Athena room should be (at 765, 160, turned 4 degrees).
                missing_breakout_room: { kind: 'slot', base: 'hide', x: 759.2, y: 165.4, w: 160, h: 160, rx: 2, rotate: 4 },
                // The card's SSID (turned 3 degrees).
                wifi_network_mismatch: { kind: 'highlight', base: 'hide', items: [{ x: 356.5, y: 537, w: 120, h: 15, rotate: 3 }] },
                // The memo's cut line (turned -4 degrees).
                staffing_budget_cut_memo: { kind: 'highlight', base: 'hide', items: [{ x: 720, y: 545, w: 127, h: 12, rotate: -4 }] }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): a cork board filling the card,
        // so no floor; the cork deep in its wooden frame, the papers pinned
        // on it, each pin standing out of its paper.
        depth: {
            students: true,
            wall: { y: 800, z: -430 },
            floor: [],
            parts: [
                { id: 'frame-top', section: 'Wooden frame', pick: [0], z: -370, thick: 50, box: { x: 0, y: 0, w: 1200, h: 22 } },
                { id: 'frame-bottom', section: 'Wooden frame', pick: [1], z: -370, thick: 50, box: { x: 0, y: 778, w: 1200, h: 22 } },
                { id: 'frame-left', section: 'Wooden frame', pick: [2], z: -370, thick: 50, box: { x: 0, y: 0, w: 22, h: 800 } },
                { id: 'frame-right', section: 'Wooden frame', pick: [3], z: -370, thick: 50, box: { x: 1178, y: 0, w: 22, h: 800 } },
                { id: 'banner', section: 'Top label banner', z: -410, shadow: true, box: { x: 417, y: 37, w: 366, h: 46 } },
                { id: 'comparison', section: 'Neutral redraw', z: -405, shadow: true, box: { x: 417, y: 120, w: 370, h: 223 }, clues: ['contract_vs_delivery_comparison'] },
                { id: 'pins1', section: 'Pins on comparison', z: -380, thick: 26, shadow: true, box: { x: 419, y: 127, w: 364, h: 22 } },
                { id: 'timeline', section: 'ELENA\'S HAND-DRAWN TIMELINE', z: -405, shadow: true, box: { x: 147, y: 222, w: 255, h: 211 }, clues: ['elena_personal_timeline'] },
                { id: 'pin2', section: 'Pin', exact: true, nth: [0], z: -380, thick: 26, shadow: true, box: { x: 225, y: 247, w: 22, h: 22 } },
                { id: 'missing', section: 'MISSING BREAKOUT ROOM', z: -404, box: { x: 750, y: 157, w: 178, h: 177 }, clues: ['missing_breakout_room'] },
                { id: 'olympus', section: 'Olympus (delivered)', z: -402, shadow: true, box: { x: 777, y: 183, w: 121, h: 87 } },
                { id: 'athena', section: 'Athena (reassigned) marker', z: -399, shadow: true, box: { x: 791, y: 227, w: 129, h: 54 } },
                { id: 'pin3', section: 'Pin', exact: true, nth: [1], z: -380, thick: 26, shadow: true, box: { x: 922, y: 157, w: 22, h: 22 } },
                { id: 'wifi', section: 'WI-FI SSID CARD', z: -405, shadow: true, box: { x: 250, y: 467, w: 213, h: 137 }, clues: ['wifi_network_mismatch'] },
                { id: 'pin4', section: 'Pin', exact: true, nth: [2], z: -380, thick: 26, shadow: true, box: { x: 267, y: 467, w: 22, h: 22 } },
                { id: 'memo', section: 'STAFFING BUDGET MEMO', z: -405, shadow: true, box: { x: 637, y: 421, w: 237, h: 182 }, clues: ['staffing_budget_cut_memo'] },
                { id: 'pin5', section: 'Pin (sits on the top edge', z: -380, thick: 26, shadow: true, box: { x: 641, y: 427, w: 22, h: 22 } },
                { id: 'rootcause', section: 'ROOT CAUSE conclusion card', z: -405, shadow: true, box: { x: 377, y: 647, w: 446, h: 96 } },
                { id: 'nextstep', section: 'Bottom-right "next step"', pick: [0], z: -405, shadow: true, box: { x: 885, y: 617, w: 197, h: 134 } },
                { id: 'pin6', section: 'Bottom-right "next step"', pick: [1], z: -380, thick: 26, shadow: true, box: { x: 909, y: 617, w: 22, h: 22 } }
            ]
        },

        visuals: {
            // Boxes re-measured against the RENDERED art (rotated pinned cards) —
            // the old square r-marks clipped the cards' sides (field screenshots).
            // Contract-vs-delivery comparison table — the shared central evidence (ALL roles).
            contract_vs_delivery_comparison: {
                anim: 'mark', anchor: { x: 602, y: 232 }, status: 'info', order: 1,
                // Ring below the table's left edge with phone-scale clearance (a ±64 scene-
                // unit iPhone-SE ring at y 376 still grazed the table's keep-clear bottom).
                // Chip ABOVE the table (dy -134 → centre y 98): the y 340-470 band between
                // the table and the Wi-Fi/memo cards is too narrow at iPhone-SE scale to
                // hold both the ring box and the chip (the ring landed on its own
                // '6 BREACHES' chip for critic/recorder). The strip between the decorative
                // title banner's text (bottom ~y 70) and the table's keep-clear top (y 124)
                // is free of learner-critical art, chips and sibling rings at every scale.
                mark: { w: 186, h: 112, text: { en: '6 BREACHES', el: '6 ΠΑΡΑΒΙΑΣΕΙΣ' }, dy: -134 }, ringOff: { x: -124, y: 173 },
                reading: { en: '6 BREACHES', el: '6 ΠΑΡΑΒΙΑΣΕΙΣ' },
                observed: { en: '6 terms not delivered', el: '6 όροι δεν τηρήθηκαν' },
                expected: { en: 'delivery matches contract', el: 'παράδοση = συμβόλαιο' },
                judge: {
                    q: { en: 'Contract vs delivery?', el: 'Συμβόλαιο ως προς παράδοση;' },
                    opts: [
                        { label: { en: '6 breaches', el: '6 παραβιάσεις' }, ok: true },
                        { label: { en: 'Fully met', el: 'Πλήρως τηρημένο' }, ok: false, why: { en: '“Fully met” would mean every contract term was delivered — but the comparison sheet lists six terms that were not.', el: 'το «Πλήρως τηρημένο» θα σήμαινε ότι τηρήθηκε κάθε όρος του συμβολαίου — όμως ο πίνακας σύγκρισης δείχνει έξι όρους που δεν τηρήθηκαν.' } }
                    ]
                },
                note: {
                    term: { en: 'identifies', el: 'εντοπίζει' },
                    gloss: { en: 'points out and names clearly', el: 'επισημαίνει και ονομάζει με σαφήνεια' },
                    pre: { en: 'The comparison sheet ', el: 'Ο πίνακας σύγκρισης ' },
                    post: { en: ' six contract terms that were not delivered.', el: ' έξι όρους του συμβολαίου που δεν τηρήθηκαν.' },
                    hint: { en: 'It points out six unmet terms clearly — the sheet ___ them.', el: 'Επισημαίνει με σαφήνεια έξι όρους που δεν τηρήθηκαν — ο πίνακας τους ___.' },
                    options: [
                        { word: { en: 'identifies', el: 'εντοπίζει' }, ok: true },
                        { word: { en: 'conceals', el: 'αποκρύπτει' }, ok: false, why: { en: 'conceals means hides from view — but the sheet sets the six missed terms out plainly for everyone to see.', el: 'το «αποκρύπτει» σημαίνει κρύβει — όμως ο πίνακας παρουσιάζει καθαρά τους έξι όρους που δεν τηρήθηκαν.' } },
                        { word: { en: 'fulfils', el: 'εκπληρώνει' }, ok: false, why: { en: 'fulfils means carries out what was promised — but a comparison sheet only shows the gaps; the six terms were not delivered.', el: 'το «εκπληρώνει» σημαίνει κάνει πράξη αυτό που υποσχέθηκε — όμως ένας πίνακας σύγκρισης απλώς δείχνει τα κενά· οι έξι όροι δεν τηρήθηκαν.' } }
                    ]
                }
            },
            // Elena's hand-drawn Day-1 timeline (narrator, recorder) — the escalation record.
            elena_personal_timeline: {
                anim: 'mark', anchor: { x: 274, y: 333 }, status: 'beacon', order: 2,
                mark: { w: 128, h: 100, text: { en: '07:00 → 09:20', el: '07:00 → 09:20' }, dy: -118, rotate: -3 }, ringOff: { x: -160, y: 0 },
                reading: { en: '07:00 → 09:20', el: '07:00 → 09:20' },
                observed: { en: 'escalations logged', el: 'καταγρ. κλιμακώσεις' },
                expected: { en: 'a record on file', el: 'καταγραφή στο αρχείο' },
                judge: {
                    q: { en: 'Day-1 escalation record?', el: 'Αρχείο κλιμάκωσης ημ.1;' },
                    opts: [
                        { label: { en: 'Documented', el: 'Τεκμηριωμένο' }, ok: true },
                        { label: { en: 'Missing', el: 'Απουσιάζει' }, ok: false, why: { en: '“Missing” would mean no written account of the escalations — but Elena’s timeline sets them out from 07:00 to 09:20.', el: 'το «Απουσιάζει» θα σήμαινε ότι δεν υπάρχει γραπτή περιγραφή των κλιμακώσεων — όμως το χρονολόγιο της Έλενας τις παρουσιάζει από τις 07:00 ως τις 09:20.' } }
                    ]
                },
                note: {
                    term: { en: 'chronicles', el: 'καταγράφει' },
                    gloss: { en: 'records events in the order they happened', el: 'καταγράφει τα γεγονότα με χρονολογική σειρά' },
                    pre: { en: "Elena's timeline ", el: 'Το χρονολόγιο της Έλενας ' },
                    post: { en: ' each escalation from 07:00 to 09:20.', el: ' κάθε κλιμάκωση από τις 07:00 ως τις 09:20.' },
                    hint: { en: 'It records the escalations in time order — the timeline ___ them.', el: 'Καταγράφει τις κλιμακώσεις με χρονική σειρά — το χρονολόγιο τις ___.' },
                    options: [
                        { word: { en: 'chronicles', el: 'καταγράφει' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'omits means leaves out — but the timeline includes every escalation from 07:00 to 09:20.', el: 'το «παραλείπει» σημαίνει αφήνει έξω — όμως το χρονολόγιο περιλαμβάνει κάθε κλιμάκωση από τις 07:00 ως τις 09:20.' } },
                        { word: { en: 'predicts', el: 'προβλέπει' }, ok: false, why: { en: 'predicts means says what will happen later — but the timeline sets out what has already happened, in order.', el: 'το «προβλέπει» σημαίνει λέει τι θα γίνει αργότερα — όμως το χρονολόγιο παρουσιάζει με τη σειρά όσα έχουν ήδη γίνει.' } }
                    ]
                }
            },
            // Athena breakout room missing (navigator, critic) — the reticle frames the
            // OLYMPUS+ATHENA note pair plus the dashed relocation marker drawn in the art.
            missing_breakout_room: {
                anim: 'mark', anchor: { x: 840, y: 246 }, status: 'danger', order: 3,
                // Ring below-right of the note, clear (at phone scale) of the note's
                // keep-clear AND the 'ATHENA MISSING' chip: at (960,370) the displaced
                // ring landed beside the memo ring, and the ring-ring separation then
                // shoved that one onto the NEXT STEPS note (the Pixel-7 RING-ART find).
                mark: { w: 90, h: 90, text: { en: 'ATHENA MISSING', el: 'ATHENA ΛΕΙΠΕΙ' }, dy: 120, rotate: 4 }, ringOff: { x: 195, y: 134 },
                reading: { en: 'ATHENA missing', el: 'ATHENA λείπει' },
                observed: { en: 'breakout room not provided', el: 'χωρίς αίθουσα' },
                expected: { en: 'room as booked', el: 'αίθουσα όπως κρατήθηκε' },
                judge: {
                    q: { en: 'Athena breakout room?', el: 'Αίθουσα Athena;' },
                    opts: [
                        { label: { en: 'Not provided', el: 'Δεν δόθηκε' }, ok: true },
                        { label: { en: 'Provided', el: 'Δόθηκε' }, ok: false, why: { en: '“Provided” would mean the client had the Athena room as booked — but it was never set up.', el: 'το «Δόθηκε» θα σήμαινε ότι ο πελάτης είχε την αίθουσα Athena όπως την έκλεισε — όμως δεν ετοιμάστηκε ποτέ.' } }
                    ]
                },
                note: {
                    term: { en: 'omitted', el: 'παραλείφθηκε' },
                    gloss: { en: 'left out, not provided', el: 'παραλείφθηκε, δεν δόθηκε' },
                    pre: { en: 'The booked Athena breakout room was ', el: 'Η κρατημένη αίθουσα Athena ' },
                    post: { en: ' from the setup entirely.', el: ' πλήρως από τη διαρρύθμιση.' },
                    hint: { en: 'Left out and not provided — the room was ___.', el: 'Έμεινε έξω, δεν δόθηκε — η αίθουσα ___.' },
                    options: [
                        { word: { en: 'omitted', el: 'παραλείφθηκε' }, ok: true },
                        { word: { en: 'included', el: 'συμπεριλήφθηκε' }, ok: false, why: { en: 'included means made part of the setup — but the Athena room was missing from it altogether.', el: 'το «συμπεριλήφθηκε» σημαίνει μπήκε στη διαρρύθμιση — όμως η αίθουσα Athena έλειπε εντελώς από αυτήν.' } },
                        { word: { en: 'upgraded', el: 'αναβαθμίστηκε' }, ok: false, why: { en: 'upgraded means improved to a better level — but the Athena room was not provided at all.', el: 'το «αναβαθμίστηκε» σημαίνει βελτιώθηκε σε καλύτερο επίπεδο — όμως η αίθουσα Athena δεν δόθηκε καθόλου.' } }
                    ]
                }
            },
            // Wi-Fi card: guest SSID handed out instead of the contracted dedicated network (critic, recorder).
            wifi_network_mismatch: {
                anim: 'mark', anchor: { x: 357, y: 535 }, status: 'beacon', order: 4,
                // Ring in the gap right of the Wi-Fi card: below it (y +104) sat in the
                // report-CTA's lift path on phones, and the art-blind lift parked the
                // ring on the Wi-Fi card's own keep-clear (the iPhone-SE 1400px² find).
                mark: { w: 107, h: 69, text: { en: 'GUEST 5 Mbps', el: 'ΔΙΚΤΥΟ ΕΠΙΣΚ. 5 Mbps' }, dy: -90, rotate: 3 }, ringOff: { x: 193, y: 10 },
                reading: { en: 'GUEST · 5 Mbps', el: 'GUEST · 5 Mbps' },
                observed: { en: 'guest SSID handed out', el: 'δόθηκε δίκτυο επισκεπτών' },
                expected: { en: 'dedicated network', el: 'αποκλειστικό δίκτυο' },
                judge: {
                    q: { en: 'Wi-Fi provided?', el: 'Wi-Fi που δόθηκε;' },
                    opts: [
                        { label: { en: 'Guest, not contracted', el: 'Επισκεπτών, εκτός συμβ.' }, ok: true },
                        { label: { en: 'Dedicated as contracted', el: 'Αποκλ. βάσει συμβ.' }, ok: false, why: { en: '“Dedicated as contracted” would mean the client’s own network — but delegates were given the public guest Wi-Fi at 5 Mbps.', el: 'το «Αποκλ. βάσει συμβ.» θα σήμαινε αποκλειστικό δίκτυο για τον πελάτη, όπως ορίζει το συμβόλαιο — όμως στους συνέδρους δόθηκε το δημόσιο Wi-Fi επισκεπτών με 5 Mbps.' } }
                    ]
                },
                note: {
                    term: { en: 'replaced', el: 'αντικατέστησε' },
                    gloss: { en: 'took the place of', el: 'πήρε τη θέση του' },
                    pre: { en: 'The public guest Wi-Fi ', el: 'Το δημόσιο Wi-Fi επισκεπτών ' },
                    post: { en: ' the dedicated network the client booked.', el: ' το αποκλειστικό δίκτυο που κράτησε ο πελάτης.' },
                    hint: { en: 'It took the place of the booked network — the guest Wi-Fi ___ it.', el: 'Πήρε τη θέση του δικτύου που κρατήθηκε — το Wi-Fi επισκεπτών το ___.' },
                    options: [
                        { word: { en: 'replaced', el: 'αντικατέστησε' }, ok: true },
                        { word: { en: 'matched', el: 'ταίριαξε' }, ok: false, why: { en: 'matched means was the same as — but the guest Wi-Fi is a public 5 Mbps network, not the dedicated one booked.', el: 'το «ταίριαξε» σημαίνει ήταν ίδιο με — όμως το Wi-Fi επισκεπτών είναι δημόσιο δίκτυο 5 Mbps, όχι το αποκλειστικό που κλείστηκε.' } },
                        { word: { en: 'boosted', el: 'ενίσχυσε' }, ok: false, why: { en: 'boosted means made stronger — but the guest Wi-Fi was handed out in place of the booked network, at only 5 Mbps.', el: 'το «ενίσχυσε» σημαίνει έκανε πιο δυνατό — όμως το Wi-Fi επισκεπτών δόθηκε στη θέση του δικτύου που κλείστηκε, με μόλις 5 Mbps.' } }
                    ]
                }
            },
            // Internal 30% staffing budget-cut memo (navigator) — the narrative root cause.
            staffing_budget_cut_memo: {
                anim: 'mark', anchor: { x: 756, y: 512 }, status: 'info', order: 5,
                // x 179 (not 150): a phone-scale ring at x 906 still grazed the memo's
                // keep-clear right edge on iPhone SE.
                mark: { w: 120, h: 92, text: { en: '−30% · ROOT', el: '−30% · ΑΙΤΙΑ' }, dy: -110, rotate: -4 }, ringOff: { x: 179, y: 0 },
                reading: { en: '−30% staffing', el: '−30% προσωπικό' },
                observed: { en: 'staffing cut 30%', el: 'περικοπή 30%' },
                expected: { en: 'planned staffing', el: 'προβλεπ. προσωπικό' },
                judge: {
                    q: { en: 'Staffing level vs plan?', el: 'Προσωπικό ως προς το πλάνο;' },
                    opts: [
                        { label: { en: 'Cut 30%', el: 'Περικοπή 30%' }, ok: true },
                        { label: { en: 'As planned', el: 'Όπως προβλεπόταν' }, ok: false, why: { en: '“As planned” would mean staff numbers matched the event plan — but the internal memo shows 30% fewer staff.', el: 'το «Όπως προβλεπόταν» θα σήμαινε προσωπικό όσο ορίζει το πλάνο — όμως το εσωτερικό σημείωμα δείχνει 30% λιγότερο προσωπικό.' } }
                    ]
                },
                note: {
                    term: { en: 'slashed', el: 'περικόπηκε' },
                    gloss: { en: 'cut sharply, greatly reduced', el: 'μειώθηκε δραστικά' },
                    pre: { en: 'An internal memo shows staffing was ', el: 'Εσωτερικό σημείωμα δείχνει ότι το προσωπικό ' },
                    post: { en: ' by 30%.', el: ' κατά 30%.' },
                    hint: { en: 'Sharply cut, greatly reduced — staffing was ___ by 30%.', el: 'Μειώθηκε δραστικά — το προσωπικό ___ κατά 30%.' },
                    options: [
                        { word: { en: 'slashed', el: 'περικόπηκε' }, ok: true },
                        { word: { en: 'boosted', el: 'ενισχύθηκε' }, ok: false, why: { en: 'boosted means increased — but the memo shows staffing going down by 30%, not up.', el: 'το «ενισχύθηκε» σημαίνει αυξήθηκε — όμως το σημείωμα δείχνει το προσωπικό να μειώνεται κατά 30%, όχι να αυξάνεται.' } },
                        { word: { en: 'maintained', el: 'διατηρήθηκε' }, ok: false, why: { en: 'maintained means kept at the same level — but staffing dropped by 30%.', el: 'το «διατηρήθηκε» σημαίνει έμεινε στο ίδιο επίπεδο — όμως το προσωπικό μειώθηκε κατά 30%.' } }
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
