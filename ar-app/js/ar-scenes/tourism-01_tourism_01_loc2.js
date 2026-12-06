/**
 * AR scene config — Tourism · Scenario 01 · Location 1 · "Problem Resolution During Check-In".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Second Tourism scene. The VIP check-in hits its snag: the only sea-view king-bed room (507)
 * is pre-blocked for a tour-operator group. The art is a Room Status Board (whiteboard); the scene
 * is a board-reading collaborative jigsaw (like loc1 / the HVAC-06 convergence scenes), NOT an
 * equipment fault. Every role sees the shared central conflict — Room 507 BLOCKED — plus a
 * role-exclusive region of the board to read. No fault is `root`, so EVERY role gets the
 * "share with your team" nudge.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → vip_room_blocked, sea_view_availability                              (2)
 *   narrator  → vip_room_blocked, lower_floor_tradeoff, vip_special_request          (3)
 *   recorder  → vip_room_blocked, sea_view_availability, standard_rooms_free         (3)
 *   critic    → vip_room_blocked, standard_rooms_free, lower_floor_tradeoff          (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). Each reticle
 * HIGHLIGHTS the region of the board the role must read; the auto-placed callout supplies the
 * words. DELIBERATELY no readout tags here: the board already prints every datum (room numbers,
 * FREE/OCCUPIED/BLOCKED, the trade-off note, the VIP requirements), so tags would be redundant
 * clutter on a dense board. Rings sit in the board margins (the inter-row gap below the floor-5
 * rooms, above the bottom note, right of the VIP flag) — beside their targets, never on them.
 *
 * Anchors derived from the neutral target art (1200×800), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-01',
        locationId: 'tourism_01_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-01_tourism_01_loc2_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The room grid is the board's data table (the card may rest between rows);
        // the discrete legends, notes and summaries are protected.
        keepClear: [
            { x: 140, y: 150, w: 280, h: 42 },   // FREE / OCCUPIED / BLOCKED legend
            { x: 460, y: 150, w: 240, h: 48 },   // sea-view / VIP legend
            { x: 870, y: 140, w: 144, h: 92 },   // VIP — SEA flag + Harrington note
            { x: 140, y: 596, w: 280, h: 56 },   // NIGHT OCCUPANCY summary
            { x: 440, y: 596, w: 320, h: 56 },   // FLOOR 4 TRADE-OFF warning
            { x: 820, y: 587, w: 262, h: 65 }    // Night-manager action note
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the board's rooms light up as
        // the clues count them (501-503 taken, 504 and 505 free), dashes run
        // round blocked 507, a marker runs over the trade-off note, and the
        // VIP's three requests light up on the sticky note.
        lively: {
            students: true,
            visuals: {
                // Round room 507's tile (848, 240, 104 x 80).
                vip_room_blocked: { kind: 'slot', base: 'hide', x: 846, y: 238, w: 108, h: 84, rx: 4, color: '#ff5a4a' },
                // Rooms 501, 502, 503 (tiles 104 x 80 at x 140, 258, 376; y 240).
                sea_view_availability: {
                    kind: 'count', base: 'hide', items: [
                        { x: 192, y: 280, w: 104, h: 80 }, { x: 310, y: 280, w: 104, h: 80 }, { x: 428, y: 280, w: 104, h: 80 }
                    ]
                },
                // Rooms 504 and 505 (x 494, 612).
                standard_rooms_free: {
                    kind: 'count', base: 'hide', items: [{ x: 546, y: 280, w: 104, h: 80 }, { x: 664, y: 280, w: 104, h: 80 }]
                },
                // The note's two lines.
                lower_floor_tradeoff: {
                    kind: 'highlight', base: 'hide', items: [{ x: 600, y: 628.5, w: 172, h: 12 }, { x: 599.5, y: 642.5, w: 159, h: 12 }]
                },
                // The sticky note's king bed, sea view and welcome amenity (turned -3 degrees).
                vip_special_request: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 907, y: 208.5, w: 38, h: 6, rotate: -3 }, { x: 945.5, y: 206.5, w: 38, h: 6, rotate: -3 },
                        { x: 923, y: 218.5, w: 70, h: 6, rotate: -3 }
                    ]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful hospitality English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Board-reading observations only — present /
        // blocked / free; NEVER the resolution (which room to give, the trade-off to take).
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the office wall deep in the
        // card, the status board standing off it, the room tiles, the notes
        // and the VIP flag raised on the board.
        depth: {
            students: true,
            wall: { y: 720, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Subtle wainscot' }],
            parts: [
                { id: 'board', section: 'Whiteboard frame', z: -380, thick: 24, shadow: true, box: { x: 78, y: 58, w: 1044, h: 660 } },
                { id: 'title', section: 'Title banner', z: -376, shadow: true, box: { x: 118, y: 82, w: 964, h: 48 } },
                { id: 'legend', section: 'Legend', z: -377, box: { x: 137, y: 147, w: 286, h: 48 } },
                { id: 'indicators', section: '"Sea view / Garden view"', z: -377, box: { x: 457, y: 147, w: 246, h: 54 } },
                { id: 'vip', section: 'VIP special-request flag', z: -355, thick: 4, shadow: true, box: { x: 866, y: 138, w: 151, h: 97 }, clues: ['vip_special_request'] },
                { id: 'f5label', section: 'FLOOR 5 section label', z: -378, box: { x: 138, y: 208, w: 604, h: 23 } },
                { id: 'f5', section: 'Floor 5 row of rooms', z: -372, thick: 4, shadow: true, box: { x: 137, y: 237, w: 936, h: 93 }, clues: ['vip_room_blocked', 'sea_view_availability', 'standard_rooms_free'] },
                { id: 'f4label', section: 'FLOOR 4 section label', z: -378, box: { x: 138, y: 392, w: 604, h: 23 } },
                { id: 'f4', section: 'Floor 4 row of rooms', z: -372, thick: 4, shadow: true, box: { x: 137, y: 423, w: 936, h: 86 } },
                { id: 'summary', section: 'Occupancy summary bar', z: -370, shadow: true, box: { x: 137, y: 593, w: 286, h: 62 } },
                { id: 'tradeoff', section: 'Lower-floor trade-off note', z: -366, shadow: true, box: { x: 436, y: 592, w: 328, h: 64 }, clues: ['lower_floor_tradeoff'] },
                { id: 'stickies', section: 'Corkboard marker overlays', z: -360, shadow: true, box: { x: 817, y: 584, w: 268, h: 71 } }
            ]
        },

        visuals: {
            // Shared central conflict (ALL roles): Room 507 — the only sea-view king — is BLOCKED.
            vip_room_blocked: {
                anim: 'mark', anchor: { x: 900, y: 280 }, status: 'danger', order: 1,
                mark: { w: 56, h: 44 }, ringOff: { x: 0, y: 84 },
                reading: { en: 'ROOM 507 blocked', el: 'ΔΩΜ. 507 δεσμευμένο' },
                observed: { en: 'pre-blocked for a group', el: 'δεσμ. για γκρουπ' },
                expected: { en: 'free for the VIP', el: 'ελεύθερο για τον VIP' },
                judge: {
                    q: { en: 'Sea-view king (507)?', el: 'King με θέα (507);' },
                    opts: [
                        { label: { en: 'Blocked', el: 'Δεσμευμένο' }, ok: true },
                        { label: { en: 'Available', el: 'Διαθέσιμο' }, ok: false, why: { en: '“Available” would mean room 507 is free to give the VIP — but it is blocked for a tour group.', el: 'το «Διαθέσιμο» θα σήμαινε ότι το 507 είναι ελεύθερο για τον VIP — όμως είναι δεσμευμένο για ένα γκρουπ.' } }
                    ]
                },
                note: {
                    term: { en: 'earmarked', el: 'κρατημένο' },
                    gloss: { en: 'set aside for a specific purpose', el: 'δεσμευμένο για συγκεκριμένο σκοπό' },
                    pre: { en: 'Room 507, the only sea-view king, is ', el: 'Το δωμάτιο 507, το μόνο king με θέα, είναι ' },
                    post: { en: ' for a tour group.', el: ' για ένα γκρουπ.' },
                    hint: { en: "Set aside for the group's use — room 507 is ___.", el: 'Δεσμευμένο για χρήση του γκρουπ — το 507 είναι ___.' },
                    options: [
                        { word: { en: 'earmarked', el: 'κρατημένο' }, ok: true },
                        { word: { en: 'vacant', el: 'ελεύθερο' }, ok: false, why: { en: 'vacant means empty and free to let — but room 507 is held back for a tour group.', el: 'το «ελεύθερο» σημαίνει άδειο και διαθέσιμο για πώληση — όμως το 507 είναι δεσμευμένο για ένα γκρουπ.' } },
                        { word: { en: 'released', el: 'αποδεσμευμένο' }, ok: false, why: { en: 'released means freed from a block and back on sale — but the tour group’s block on room 507 is still in place.', el: 'το «αποδεσμευμένο» σημαίνει ότι η δέσμευση άρθηκε και το δωμάτιο ξαναπουλιέται — όμως η δέσμευση του γκρουπ στο 507 ισχύει ακόμη.' } }
                    ]
                }
            },
            // Floor-5 sea-view rooms 501–503 (navigator, recorder) — all occupied/blocked.
            // The mark means all THREE cells (140..480), not just room 502.
            sea_view_availability: {
                anim: 'mark', anchor: { x: 310, y: 280 }, status: 'info', order: 2,
                mark: { w: 174, h: 44 }, ringOff: { x: -62, y: 84 },
                reading: { en: '501–503 taken', el: '501–503 πιασμένα' },
                observed: { en: 'all occupied', el: 'όλα κατειλημμένα' },
                expected: { en: 'a free sea-view room', el: 'ελεύθερο δωμ. με θέα' },
                judge: {
                    q: { en: 'Other sea-view rooms?', el: 'Άλλα δωμάτια με θέα;' },
                    opts: [
                        { label: { en: 'None free', el: 'Κανένα ελεύθερο' }, ok: true },
                        { label: { en: 'Some available', el: 'Κάποια διαθέσιμα' }, ok: false, why: { en: '“Some available” would mean at least one free sea-view room — but 501–503 are all occupied.', el: 'το «Κάποια διαθέσιμα» θα σήμαινε τουλάχιστον ένα ελεύθερο δωμάτιο με θέα — όμως τα 501–503 είναι όλα κατειλημμένα.' } }
                    ]
                },
                note: {
                    term: { en: 'booked', el: 'κλεισμένα' },
                    gloss: { en: 'reserved and taken by guests', el: 'κρατημένα και πιασμένα από πελάτες' },
                    pre: { en: 'The other sea-view rooms, 501–503, are all ', el: 'Τα άλλα δωμάτια με θέα, 501–503, είναι όλα ' },
                    post: { en: ', with none free.', el: ', κανένα ελεύθερο.' },
                    hint: { en: 'All reserved and taken by guests — 501–503 are ___.', el: 'Όλα κρατημένα και πιασμένα — τα 501–503 είναι ___.' },
                    options: [
                        { word: { en: 'booked', el: 'κλεισμένα' }, ok: true },
                        { word: { en: 'vacant', el: 'άδεια' }, ok: false, why: { en: 'vacant means empty and free to let — but 501–503 all have guests in them, with none free.', el: 'το «άδεια» σημαίνει χωρίς πελάτες και ελεύθερα για πώληση — όμως τα 501–503 έχουν όλα πελάτες, κανένα δεν είναι ελεύθερο.' } },
                        { word: { en: 'available', el: 'διαθέσιμα' }, ok: false, why: { en: 'available means free to offer a guest — but every one of 501–503 is already taken.', el: 'το «διαθέσιμα» σημαίνει ελεύθερα για να δοθούν σε πελάτη — όμως όλα τα 501–503 είναι ήδη πιασμένα.' } }
                    ]
                }
            },
            // Floor-5 green rooms 504/505 (recorder, critic) — free but garden-side, no sea view.
            // Frames exactly the 504+505 pair (494..716 × 240..320); the old square
            // r:82 clipped both cells horizontally and bled into the rows above/below.
            standard_rooms_free: {
                anim: 'mark', anchor: { x: 605, y: 280 }, status: 'info', order: 3,
                mark: { w: 115, h: 44 }, ringOff: { x: 0, y: 84 },
                reading: { en: '504/505 free', el: '504/505 ελεύθερα' },
                observed: { en: 'free, garden-side', el: 'ελεύθερα, προς κήπο' },
                expected: { en: 'sea view for the VIP', el: 'θέα θάλασσα για VIP' },
                judge: {
                    q: { en: 'Rooms 504/505 for the VIP?', el: 'Δωμ. 504/505 για τον VIP;' },
                    opts: [
                        { label: { en: 'No sea view', el: 'Χωρίς θέα' }, ok: true },
                        { label: { en: 'Sea-view king', el: 'King με θέα' }, ok: false, why: { en: '“Sea-view king” would mean 504/505 match the request — but both face the garden, not the sea.', el: 'το «King με θέα» θα σήμαινε ότι τα 504/505 ταιριάζουν στο αίτημα — όμως και τα δύο βλέπουν στον κήπο, όχι στη θάλασσα.' } }
                    ]
                },
                note: {
                    term: { en: 'lack', el: 'στερούνται' },
                    gloss: { en: 'do not have', el: 'δεν διαθέτουν' },
                    pre: { en: 'Rooms 504 and 505 are free but ', el: 'Τα δωμάτια 504 και 505 είναι ελεύθερα αλλά ' },
                    post: { en: ' a sea view, facing the garden.', el: ' θέα στη θάλασσα, βλέπουν στον κήπο.' },
                    hint: { en: 'They are free but do not have the sea view — they ___ it.', el: 'Είναι ελεύθερα αλλά δεν διαθέτουν θέα — την ___.' },
                    options: [
                        { word: { en: 'lack', el: 'στερούνται' }, ok: true },
                        { word: { en: 'offer', el: 'προσφέρουν' }, ok: false, why: { en: 'to offer a sea view is to have one to give the guest — but 504 and 505 face the garden.', el: 'το «προσφέρουν» σημαίνει ότι έχουν θέα να δώσουν στον πελάτη — όμως τα 504 και 505 βλέπουν στον κήπο.' } },
                        { word: { en: 'guarantee', el: 'εγγυώνται' }, ok: false, why: { en: 'to guarantee a sea view is to promise it for certain — but 504 and 505 face the garden, so there is no sea view to promise.', el: 'το «εγγυώνται» σημαίνει υπόσχονται με βεβαιότητα — όμως τα 504 και 505 βλέπουν στον κήπο, άρα δεν υπάρχει θέα θάλασσας να υποσχεθούν.' } }
                    ]
                }
            },
            // The ⚠ FLOOR 4 TRADE-OFF note (narrator, critic) — floor 4 loses the sea view.
            lower_floor_tradeoff: {
                anim: 'mark', anchor: { x: 600, y: 624 }, status: 'info', order: 4,
                mark: { w: 164, h: 32 }, ringOff: { x: 0, y: -66 },
                reading: { en: 'FLOOR 4 trade-off', el: 'ΟΡΟΦΟΣ 4 αντιστάθμ.' },
                observed: { en: 'floor 4 loses the sea view', el: 'ο 4ος χάνει τη θέα' },
                expected: { en: 'sea view as requested', el: 'θέα όπως ζητήθηκε' },
                judge: {
                    q: { en: 'Floor 4 option?', el: 'Επιλογή 4ου ορόφου;' },
                    opts: [
                        { label: { en: 'Loses the sea view', el: 'Χάνει τη θέα' }, ok: true },
                        { label: { en: 'Keeps sea view', el: 'Διατηρεί τη θέα' }, ok: false, why: { en: '“Keeps sea view” would mean floor 4 still looks out to sea — but the lower floor loses the view the guest asked for.', el: 'το «Διατηρεί τη θέα» θα σήμαινε ότι ο 4ος όροφος βλέπει ακόμη θάλασσα — όμως ο χαμηλότερος όροφος χάνει τη θέα που ζήτησε ο πελάτης.' } }
                    ]
                },
                note: {
                    term: { en: 'forfeits', el: 'θυσιάζει' },
                    gloss: { en: 'gives up or loses as a trade-off', el: 'παραιτείται, χάνει ως αντιστάθμισμα' },
                    pre: { en: 'A floor-4 room ', el: 'Ένα δωμάτιο στον 4ο όροφο ' },
                    post: { en: ' the sea view the guest requested.', el: ' τη θέα που ζήτησε ο πελάτης.' },
                    hint: { en: 'It gives up the sea view as a trade-off — floor 4 ___ it.', el: 'Παραιτείται από τη θέα ως αντιστάθμισμα — ο 4ος την ___.' },
                    options: [
                        { word: { en: 'forfeits', el: 'θυσιάζει' }, ok: true },
                        { word: { en: 'preserves', el: 'διατηρεί' }, ok: false, why: { en: 'preserves means keeps as it is — but a floor-4 room loses the sea view the guest asked for.', el: 'το «διατηρεί» σημαίνει κρατά κάτι όπως είναι — όμως ένα δωμάτιο στον 4ο όροφο χάνει τη θέα που ζήτησε ο πελάτης.' } },
                        { word: { en: 'guarantees', el: 'εγγυάται' }, ok: false, why: { en: 'guarantees means promises for certain — but on floor 4 the sea view is exactly what is lost.', el: 'το «εγγυάται» σημαίνει υπόσχεται με βεβαιότητα — όμως στον 4ο όροφο η θέα θάλασσας είναι ακριβώς αυτό που χάνεται.' } }
                    ]
                }
            },
            // The VIP flag + Harrington booking note (narrator only) — king · sea · welcome amenity.
            vip_special_request: {
                anim: 'mark', anchor: { x: 942, y: 186 }, status: 'beacon', order: 5,
                mark: { w: 76, h: 50 }, ringOff: { x: 116, y: -6 },
                reading: { en: 'KING · SEA · amenity', el: 'KING · ΘΕΑ · παροχή' },
                observed: { en: 'king + sea + welcome amenity', el: 'king + θέα + παροχή' },
                expected: { en: 'room meets all three', el: 'δωμ. καλύπτει και τα τρία' },
                judge: {
                    q: { en: "Guest's room requirements?", el: 'Απαιτήσεις δωματίου;' },
                    opts: [
                        { label: { en: 'King + sea view', el: 'King + θέα' }, ok: true },
                        { label: { en: 'No preference', el: 'Καμία προτίμηση' }, ok: false, why: { en: '“No preference” would mean any room will do — but the booking asks for a king bed, a sea view and a welcome amenity.', el: 'το «Καμία προτίμηση» θα σήμαινε ότι κάνει οποιοδήποτε δωμάτιο — όμως η κράτηση ζητά κρεβάτι king, θέα στη θάλασσα και παροχή υποδοχής.' } }
                    ]
                },
                note: {
                    term: { en: 'specifies', el: 'προσδιορίζει' },
                    gloss: { en: 'states exactly what is required', el: 'ορίζει με ακρίβεια τι απαιτείται' },
                    pre: { en: 'The VIP booking ', el: 'Η κράτηση VIP ' },
                    post: { en: ' a king bed, a sea view, and a welcome amenity.', el: ' κρεβάτι king, θέα στη θάλασσα και παροχή υποδοχής.' },
                    hint: { en: 'It states exactly what the guest needs — the booking ___ three things.', el: 'Ορίζει με ακρίβεια τι χρειάζεται ο πελάτης — η κράτηση ___ τρία πράγματα.' },
                    options: [
                        { word: { en: 'specifies', el: 'προσδιορίζει' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'omits means leaves out — but the booking clearly includes all three: the king bed, the sea view and the amenity.', el: 'το «παραλείπει» σημαίνει αφήνει έξω — όμως η κράτηση περιλαμβάνει καθαρά και τα τρία: κρεβάτι king, θέα και παροχή.' } },
                        { word: { en: 'waives', el: 'παραιτείται' }, ok: false, why: { en: 'to waive is to give up a right or a request — but the VIP is asking for all three, not giving them up.', el: 'το «παραιτείται» σημαίνει εγκαταλείπει ένα δικαίωμα ή αίτημα — όμως ο VIP ζητά και τα τρία, δεν τα εγκαταλείπει.' } }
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
