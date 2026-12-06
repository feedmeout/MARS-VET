/**
 * AR scene config — Tourism · Scenario 05 · Location 1 · "The Complications & The Decision".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Double-Booking Crisis — Decision Under Pressure", second location. The crisis has
 * moved to the planning office: three relocation options are on the desk when new complications land.
 * The partner hotel (Poseidon Palace) can now take only 2 rooms, not 3; the alternative villa sits
 * 30 minutes up in the hills with limited transport; and one arriving guest (Mr. Katsaros) needs
 * step-free access, which rules him out of both the partner hotel (no lift) and the villa. The team
 * holds a partner-capacity sheet, a city map with the villa pin, an accessibility note, a three-option
 * cost table and a laptop showing the live online-review trend. Each role brings a different lens and
 * must combine views before deciding. Collaborative jigsaw (same shape as the built tourism scenes),
 * NOT an equipment fault. Every role sees the shared central anchor — the partner-capacity shortfall
 * (2 of 3 rooms; Option A no longer fully resolves the crisis) — plus a role-exclusive slice.
 * No fault is `root`, so EVERY role gets the "share with your team" nudge: the resolution (a hybrid
 * plan) only emerges once the partner shortfall, the villa's unsuitability, the accessibility
 * constraint, the cost trade-offs and the reputation risk are combined — no single role sees all five.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → tour05_partner_capacity_update, tour05_villa_location_map, tour05_cost_comparison    (3)
 *   narrator  → tour05_partner_capacity_update, tour05_villa_location_map, tour05_online_review_risk (3)
 *   recorder  → tour05_partner_capacity_update, tour05_mobility_note                                 (2)
 *   critic    → tour05_partner_capacity_update, tour05_mobility_note, tour05_cost_comparison         (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A decision desk of
 * documents/map/laptop has no heat/electrical/fluid/mechanical/dial physics, so per playbook §5b
 * `mark` (the designated generic for "physical evidence to flag/analyse") is the correct,
 * non-lazy choice — the pattern the built tourism scenes use. DELIBERATELY no readout tags: the art
 * already prints every datum (2 rm / shortfall 1 room / 30 min drive / 4.7 → 4.5 threshold / ♿ EXCLUDES).
 * Differentiation is by status colour: danger (red) for the partner-capacity shortfall that breaks
 * Option A, beacon (amber) for the two human/operational constraints (the hill-villa unsuitability and
 * the accessibility exclusion), info (teal) for the cost trade-offs and the reputation trend. Rings sit
 * in the wall/desk margins beside each object, never on it.
 *
 * Anchors derived from the real planning-office art (group translate + body rect on the 0 0 1200 800
 * viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-05',
        locationId: 'tourism_05_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-05_tourism_05_loc2_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The window/view at the right edge and the desk name-sign are left clear.
        keepClear: [
            { x: 580, y: 100, w: 280, h: 170 },  // cost comparison
            { x: 460, y: 310, w: 286, h: 200 },  // partner capacity update
            { x: 860, y: 339, w: 215, h: 170 },  // mobility / accessibility note
            { x: 191, y: 360, w: 269, h: 193 },  // villa location map
            { x: 160, y: 540, w: 300, h: 200 },  // online-review risk note
            { x: 860, y: 600, w: 200, h: 140 }   // re-negotiate / decision sticky
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the
        // partner's confirmed rooms, the review's warning and the guest's two
        // access needs (pink on the yellow note), the villa's route to the
        // beach is measured, and the three options light up one by one.
        lively: {
            students: true,
            visuals: {
                // The update's confirmed line (turned -2 degrees).
                tour05_partner_capacity_update: { kind: 'highlight', base: 'hide', items: [{ x: 527, y: 445, w: 104, h: 11, rotate: -2 }] },
                // Along the map's route from the beach to the villa (the map at 200, 360, turned 3 degrees).
                tour05_villa_location_map: { kind: 'measure', base: 'hide', x1: 226.3, y1: 431.5, x2: 375, y2: 459.3 },
                // The note's two requirement lines (turned -6 degrees).
                tour05_mobility_note: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [
                        { x: 932, y: 431.5, w: 109, h: 11, rotate: -6 }, { x: 919, y: 447, w: 82, h: 11, rotate: -6 }
                    ]
                },
                // Options A, B and C, a row each (the table at 580, 100).
                tour05_cost_comparison: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 720, y: 161, w: 260, h: 12 }, { x: 720, y: 183, w: 260, h: 12 }, { x: 720, y: 205, w: 260, h: 12 }
                    ]
                },
                // The laptop's warning line.
                tour05_online_review_risk: { kind: 'highlight', base: 'hide', items: [{ x: 273.5, y: 686, w: 169, h: 10 }] }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful hospitality English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Each clue is read on its own; NEVER the hybrid
        // plan the team must assemble.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the planning office's wall deep
        // in the card with the bookshelf, the cost table and the notes on it,
        // the map propped in front of them, the desk top coming forward with
        // the laptop, the coffee and the pen on it.
        depth: {
            students: true,
            wall: { y: 516, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Desk surface' }],
            parts: [
                { id: 'plaque', section: 'Plaque', z: -418, shadow: true, box: { x: 37, y: 27, w: 226, h: 42 } },
                { id: 'cost', section: 'COST COMPARISON TABLE', z: -410, shadow: true, box: { x: 577, y: 97, w: 286, h: 176 }, clues: ['tour05_cost_comparison'] },
                { id: 'capacity', section: 'PARTNER HOTEL CAPACITY SHEET', z: -405, shadow: true, box: { x: 456, y: 307, w: 294, h: 207 }, clues: ['tour05_partner_capacity_update'] },
                { id: 'mobility', section: 'MOBILITY NOTE', z: -405, shadow: true, box: { x: 856, y: 336, w: 222, h: 177 }, clues: ['tour05_mobility_note'] },
                { id: 'map', section: 'CITY MAP WITH VILLA PIN', z: -398, shadow: true, box: { x: 187, y: 357, w: 276, h: 200 }, clues: ['tour05_villa_location_map'] },
                { id: 'laptop', section: 'LAPTOP with ONLINE REVIEWS', base: 741, thick: 14, shadow: true, box: { x: 156, y: 536, w: 308, h: 207 }, clues: ['tour05_online_review_risk'] },
                { id: 'coffee', section: 'Coffee cup + notebook desk decor', base: 741, thick: 20, shadow: true, box: { x: 857, y: 597, w: 206, h: 146 } },
                { id: 'pen', section: 'Pen', base: 750, shadow: true, box: { x: 776, y: 698, w: 148, h: 54 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): partner hotel revised availability — only 2 of 3 rooms.
            tour05_partner_capacity_update: {
                anim: 'mark', anchor: { x: 603, y: 410 }, status: 'danger', order: 1,
                mark: { w: 147, h: 104, rotate: -2 }, ringOff: { x: -60, y: -140 },
                reading: { en: '2 of 3 rooms', el: '2 από 3 δωμάτια' },
                observed: { en: 'short by 1 room', el: 'έλλειμμα 1 δωματίου' },
                expected: { en: 'all 3 rooms covered', el: 'κάλυψη και των 3' },
                judge: {
                    q: { en: 'Partner hotel capacity?', el: 'Χωρητικότητα συνεργ. ξενοδ.;' },
                    opts: [
                        { label: { en: 'Short by 1 room', el: 'Λείπει 1 δωμάτιο' }, ok: true },
                        { label: { en: 'Covers all 3', el: 'Καλύπτει και τα 3' }, ok: false, why: { en: '“Covers all 3” would mean a room for every party that has to move — but the partner hotel now has only 2 of the 3 rooms.', el: 'το «Καλύπτει και τα 3» θα σήμαινε δωμάτιο για κάθε κράτηση που μετακινείται — όμως το συνεργαζόμενο ξενοδοχείο έχει τώρα μόνο 2 από τα 3 δωμάτια.' } }
                    ]
                },
                note: {
                    term: { en: 'accommodate', el: 'φιλοξενήσει' },
                    gloss: { en: 'provide room or space for', el: 'παρέχει χώρο/δωμάτιο για' },
                    pre: { en: 'The partner hotel can now ', el: 'Το συνεργαζόμενο ξενοδοχείο μπορεί τώρα να ' },
                    post: { en: ' only two of the three rooms needed.', el: ' μόνο δύο από τα τρία δωμάτια που χρειάζονται.' },
                    hint: { en: 'Provide room for — the partner can now ___ only two.', el: 'Να παρέχει χώρο για — το ξενοδοχείο μπορεί να ___ μόνο δύο.' },
                    options: [
                        { word: { en: 'accommodate', el: 'φιλοξενήσει' }, ok: true },
                        { word: { en: 'exceed', el: 'ξεπεράσει' }, ok: false, why: { en: 'to exceed is to go beyond what is needed — but the partner hotel falls one room short.', el: 'το «ξεπεράσει» σημαίνει πάει πέρα από αυτό που χρειάζεται — όμως στο συνεργαζόμενο ξενοδοχείο λείπει ένα δωμάτιο.' } },
                        { word: { en: 'vacate', el: 'αδειάσει' }, ok: false, why: { en: 'to vacate is to move out and leave a room empty — but the partner hotel is the one taking guests in, and it has room for only two parties.', el: 'το «αδειάσει» σημαίνει φεύγει και αφήνει ένα δωμάτιο άδειο — όμως το συνεργαζόμενο ξενοδοχείο είναι αυτό που θα δεχτεί πελάτες, και έχει χώρο μόνο για δύο κρατήσεις.' } }
                    ]
                }
            },
            // City map with the villa pin (navigator, narrator) — 30 min up the hills, off the beach.
            tour05_villa_location_map: {
                anim: 'mark', anchor: { x: 325, y: 457 }, status: 'beacon', order: 2,
                mark: { w: 139, h: 101, rotate: 3 }, ringOff: { x: -175, y: 0 },
                reading: { en: '30 min · hills', el: '30 λ. · λόφοι' },
                observed: { en: '30 min off the beach', el: '30 λ. από την παραλία' },
                expected: { en: 'convenient location', el: 'βολική τοποθεσία' },
                judge: {
                    q: { en: 'Alternative villa location?', el: 'Τοποθεσία εναλλ. βίλας;' },
                    opts: [
                        { label: { en: '30 min off-site', el: '30 λ. μακριά' }, ok: true },
                        { label: { en: 'On-site / nearby', el: 'Κοντά / επιτόπου' }, ok: false, why: { en: '“On-site / nearby” would mean a short walk from the hotel — but the villa is a 30-minute drive into the hills.', el: 'το «Κοντά / επιτόπου» θα σήμαινε λίγα βήματα από το ξενοδοχείο — όμως η βίλα είναι 30 λεπτά με το αυτοκίνητο, ψηλά στους λόφους.' } }
                    ]
                },
                note: {
                    term: { en: 'involves', el: 'συνεπάγεται' },
                    gloss: { en: 'includes as a necessary part', el: 'περιλαμβάνει ως αναγκαίο μέρος' },
                    pre: { en: 'The alternative villa ', el: 'Η εναλλακτική βίλα ' },
                    post: { en: ' a 30-minute drive up into the hills, away from the beach.', el: ' διαδρομή 30 λεπτών ψηλά στους λόφους, μακριά από την παραλία.' },
                    hint: { en: 'It entails a 30-minute drive — the villa ___ one.', el: 'Συνεπάγεται διαδρομή 30 λεπτών — η βίλα ___ μία.' },
                    options: [
                        { word: { en: 'involves', el: 'συνεπάγεται' }, ok: true },
                        { word: { en: 'avoids', el: 'αποφεύγει' }, ok: false, why: { en: 'avoids means keeps away from — but getting to the villa means making the 30-minute drive, not skipping it.', el: 'το «αποφεύγει» σημαίνει μένει μακριά από κάτι — όμως για να φτάσει κανείς στη βίλα πρέπει να κάνει τη διαδρομή των 30 λεπτών, δεν την παρακάμπτει.' } },
                        { word: { en: 'saves', el: 'εξοικονομεί' }, ok: false, why: { en: 'saves means cuts time or cost — but the villa adds a 30-minute drive away from the beach.', el: 'το «εξοικονομεί» σημαίνει γλιτώνει χρόνο ή κόστος — όμως η βίλα προσθέτει διαδρομή 30 λεπτών μακριά από την παραλία.' } }
                    ]
                }
            },
            // Guest accessibility note (recorder, critic) — step-free access rules out both alternatives.
            tour05_mobility_note: {
                anim: 'mark', anchor: { x: 967, y: 424 }, status: 'beacon', order: 3,
                mark: { w: 111, h: 89, rotate: -6 }, ringOff: { x: 150, y: 0 },
                reading: { en: '♿ step-free', el: '♿ χωρίς σκάλες' },
                observed: { en: 'no step-free access', el: 'χωρίς πρόσβαση ΑμΕΑ' },
                expected: { en: 'accessible option', el: 'προσβάσιμη επιλογή' },
                judge: {
                    q: { en: 'Step-free access at the alternatives?', el: 'Πρόσβαση ΑμΕΑ στις εναλλακτικές;' },
                    opts: [
                        { label: { en: 'Not available', el: 'Δεν υπάρχει' }, ok: true },
                        { label: { en: 'Available', el: 'Υπάρχει' }, ok: false, why: { en: '“Available” would mean at least one alternative with step-free access — but neither of them has it.', el: 'το «Υπάρχει» θα σήμαινε τουλάχιστον μία εναλλακτική με πρόσβαση χωρίς σκαλιά — όμως καμία από τις δύο δεν έχει.' } }
                    ]
                },
                note: {
                    term: { en: 'excluding', el: 'αποκλείοντας' },
                    gloss: { en: 'leaving out, barring', el: 'αφήνοντας έξω, αποκλείοντας' },
                    pre: { en: 'Neither alternative offers step-free access, ', el: 'Καμία εναλλακτική δεν έχει πρόσβαση χωρίς σκαλιά, ' },
                    post: { en: ' a guest who relies on it.', el: ' έναν πελάτη που τη χρειάζεται.' },
                    hint: { en: 'Leaving out a guest who needs it — neither option, ___ him.', el: 'Αφήνοντας έξω έναν πελάτη που τη χρειάζεται — καμία επιλογή, ___ τον.' },
                    options: [
                        { word: { en: 'excluding', el: 'αποκλείοντας' }, ok: true },
                        { word: { en: 'accommodating', el: 'φιλοξενώντας' }, ok: false, why: { en: 'accommodating means making room for someone’s needs — but without step-free access, a guest who relies on it cannot use either option.', el: 'το «φιλοξενώντας» σημαίνει καλύπτοντας τις ανάγκες κάποιου — όμως χωρίς πρόσβαση ΑμΕΑ, ένας πελάτης που τη χρειάζεται δεν μπορεί να χρησιμοποιήσει καμία επιλογή.' } },
                        { word: { en: 'admitting', el: 'δεχόμενη' }, ok: false, why: { en: 'admitting means letting someone in — but steps at both alternatives keep the guest out rather than letting them in.', el: 'το «δεχόμενη» σημαίνει αφήνοντας κάποιον να μπει — όμως τα σκαλιά και στις δύο εναλλακτικές κρατούν τον πελάτη έξω αντί να τον δέχονται.' } }
                    ]
                }
            },
            // Three-option cost breakdown (navigator, critic) — no single option covers all 3 rooms.
            tour05_cost_comparison: {
                anim: 'mark', anchor: { x: 720, y: 185 }, status: 'info', order: 4,
                mark: { w: 144, h: 89 }, ringOff: { x: 170, y: -45 },
                reading: { en: '3 options', el: '3 επιλογές' },
                observed: { en: 'none covers all 3 rooms', el: 'καμία δεν καλύπτει 3' },
                expected: { en: 'a full-coverage option', el: 'επιλογή πλήρους κάλυψης' },
                judge: {
                    q: { en: 'Cost options?', el: 'Επιλογές κόστους;' },
                    opts: [
                        { label: { en: 'None covers all 3', el: 'Καμία δεν καλύπτει 3' }, ok: true },
                        { label: { en: 'One covers all', el: 'Μία τα καλύπτει όλα' }, ok: false, why: { en: '“One covers all” would mean a single option for all three rooms — but each option on the cost table leaves at least one room out.', el: 'το «Μία τα καλύπτει όλα» θα σήμαινε μία μόνο επιλογή και για τα τρία δωμάτια — όμως κάθε επιλογή στον πίνακα κόστους αφήνει έξω τουλάχιστον ένα δωμάτιο.' } }
                    ]
                },
                note: {
                    term: { en: 'addresses', el: 'αντιμετωπίζει' },
                    gloss: { en: 'deals with, takes care of', el: 'αντιμετωπίζει, καλύπτει' },
                    pre: { en: 'On the cost table, no single option ', el: 'Στον πίνακα κόστους, καμία μεμονωμένη επιλογή δεν ' },
                    post: { en: ' all three rooms at once.', el: ' και τα τρία δωμάτια μαζί.' },
                    hint: { en: 'No one option deals with all three rooms — none ___ them.', el: 'Καμία επιλογή δεν αντιμετωπίζει και τα τρία — καμία δεν τα ___.' },
                    options: [
                        { word: { en: 'addresses', el: 'αντιμετωπίζει' }, ok: true },
                        { word: { en: 'doubles', el: 'διπλασιάζει' }, ok: false, why: { en: 'doubles means makes twice as many — but the question is whether one option deals with all three rooms, not whether it multiplies them.', el: 'το «διπλασιάζει» σημαίνει κάνει κάτι διπλάσιο — όμως το ερώτημα είναι αν μία επιλογή λύνει και τα τρία δωμάτια, όχι αν τα πολλαπλασιάζει.' } },
                        { word: { en: 'skips', el: 'παρακάμπτει' }, ok: false, why: { en: 'skips means leaves out — but the cost table shows which option takes care of the rooms, and none handles all three.', el: 'το «παρακάμπτει» σημαίνει αφήνει απέξω — όμως ο πίνακας κόστους δείχνει ποια επιλογή καλύπτει τα δωμάτια, και καμία δεν λύνει και τα τρία.' } }
                    ]
                }
            },
            // Laptop online-review trend (narrator only) — 4.7 sliding toward the 4.5 booking threshold.
            tour05_online_review_risk: {
                anim: 'mark', anchor: { x: 310, y: 640 }, status: 'info', order: 5,
                mark: { w: 154, h: 104 }, ringOff: { x: 185, y: -30 },
                reading: { en: '4.7 → 4.5', el: '4.7 → 4.5' },
                observed: { en: 'sliding toward 4.5', el: 'κατεβαίνει προς 4.5' },
                expected: { en: 'safely above threshold', el: 'άνετα πάνω από το όριο' },
                judge: {
                    q: { en: 'Online rating trend?', el: 'Τάση αξιολογήσεων;' },
                    opts: [
                        { label: { en: 'Near the 4.5 threshold', el: 'Κοντά στο όριο 4.5' }, ok: true },
                        { label: { en: 'Comfortably above', el: 'Άνετα από πάνω' }, ok: false, why: { en: '“Comfortably above” would mean a rating well clear of 4.5 — but it has fallen from 4.7 and is heading toward 4.5.', el: 'το «Άνετα από πάνω» θα σήμαινε βαθμολογία αρκετά πάνω από το 4.5 — όμως έχει πέσει από το 4.7 και κατευθύνεται προς το 4.5.' } }
                    ]
                },
                note: {
                    term: { en: 'slipping', el: 'ολισθαίνει' },
                    gloss: { en: 'gradually falling', el: 'πέφτει σταδιακά' },
                    pre: { en: 'The online rating is ', el: 'Η βαθμολογία online ' },
                    post: { en: ' from 4.7 toward the 4.5 booking threshold.', el: ' από το 4.7 προς το όριο κρατήσεων 4.5.' },
                    hint: { en: 'Gradually falling toward the threshold — the rating is ___.', el: 'Πέφτει σταδιακά προς το όριο — η βαθμολογία ___.' },
                    options: [
                        { word: { en: 'slipping', el: 'ολισθαίνει' }, ok: true },
                        { word: { en: 'climbing', el: 'ανεβαίνει' }, ok: false, why: { en: 'climbing means going up — but the rating is moving down from 4.7 toward 4.5.', el: 'το «ανεβαίνει» σημαίνει πηγαίνει προς τα πάνω — όμως η βαθμολογία κατεβαίνει από το 4.7 προς το 4.5.' } },
                        { word: { en: 'holding', el: 'κρατιέται' }, ok: false, why: { en: 'holding means staying steady — but the rating is moving, from 4.7 down toward 4.5.', el: 'το «κρατιέται» σημαίνει μένει σταθερή — όμως η βαθμολογία κινείται, από το 4.7 προς τα κάτω, προς το 4.5.' } }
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
