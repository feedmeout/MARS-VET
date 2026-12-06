/**
 * AR scene config — Tourism · Scenario 06 · Location 1 · "The Conflicts & The Negotiation".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Aegean Flavours Festival — Multi-Stakeholder Coordination", second location. The
 * festival conflicts come to a head at the board table. Celebrity chef Armand Dupont demands 3-hour
 * EXCLUSIVE use of the rooftop bar (18:00–21:00) for his own French-TV film crew — a demand that
 * cascades: it closes the rooftop bar (≈€4,200 lost, 40+ guests displaced), collides with the primary
 * sponsor's contractual clause (OLIO HELLAS, €15,000, logo required in ALL filmed segments), forces a
 * pool-terrace double-booking (cooking demos vs. kids' workshop) whose only fix depends on freeing the
 * rooftop, and pushes the gala past the ballroom's 180-person fire-marshal limit (235 planned). Each
 * role brings a different lens and must combine views. Collaborative jigsaw (same shape as the built
 * tourism scenes), NOT an equipment fault. Every role sees the shared central anchor — Dupont's
 * exclusivity-demand letter — plus exactly one role-exclusive slice. No fault is `root`, so EVERY role
 * gets the "share with your team" nudge: the negotiation only resolves once the revenue cost, the
 * sponsor obligation, the terrace overlap and the fire-capacity limit are weighed against the demand —
 * no single role sees all five.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → tour06_rooftop_exclusivity_demand, tour06_rooftop_revenue_loss     (2)
 *   narrator  → tour06_rooftop_exclusivity_demand, tour06_sponsor_logo_clause      (2)
 *   recorder  → tour06_rooftop_exclusivity_demand, tour06_terrace_double_booking   (2)
 *   critic    → tour06_rooftop_exclusivity_demand, tour06_ballroom_capacity_limit  (2)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A board table of letters,
 * contracts, charts and schedule diagrams has no heat/electrical/fluid/mechanical/dial physics, so per
 * playbook §5b `mark` (the designated generic for "physical evidence to flag/analyse") is the correct,
 * non-lazy choice — the pattern the built tourism scenes use. DELIBERATELY no readout tags: the art
 * already prints every datum (EXCLUSIVE USE · 3h / LOSS €4,200 · 40+ guests / OLIO €15,000 · §7.3 /
 * OVERLAP 90m / 180 max → 235). Differentiation is by status colour: danger (red) for the hard blockers
 * (the exclusivity demand itself, the fire-safety over-capacity), beacon (amber) for the three weighable
 * trade-offs (revenue, sponsor obligation, terrace overlap). Rings sit in the table/wall margins beside
 * each object, never on it.
 *
 * Anchors derived from the real negotiation-room art (group translate + body rect, rotation factored, on
 * the 0 0 1200 800 viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-06',
        locationId: 'tourism_06_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-06_tourism_06_loc2_target.svg',

        // Background-art documents the CTA/ring/chip placement passes must
        // not bury (scene coords, 1200×800).
        // The city-view window, coaster decor and the department name-sign are left clear.
        keepClear: [
            { x: 225, y: 92, w: 273, h: 218 },   // ballroom capacity limit
            { x: 488, y: 100, w: 291, h: 234 },  // rooftop exclusivity demand
            { x: 626, y: 360, w: 313, h: 220 },  // rooftop revenue loss
            { x: 200, y: 411, w: 266, h: 189 },  // sponsor logo clause
            { x: 680, y: 571, w: 266, h: 189 },  // terrace double-booking
            { x: 110, y: 659, w: 280, h: 141 }   // FONTAINE · FLEX POINTS memo
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the
        // letter's exclusive-use banner, the chart's loss line, the sponsor
        // clause and the sign's sum, and the terrace's 90-minute overlap is
        // measured between the two bookings.
        lively: {
            students: true,
            glows: [{ x: 1045, y: 135, rx: 32, color: '#ffe27a', min: 0.12, max: 0.32, period: 4 }],
            visuals: {
                // The letter's red banner, both lines (turned 3 degrees).
                tour06_rooftop_exclusivity_demand: {
                    kind: 'highlight', base: 'hide', color: '#ffe680', items: [
                        { x: 633, y: 236.5, w: 182, h: 13, rotate: 3 }, { x: 632, y: 253, w: 144, h: 11, rotate: 3 }
                    ]
                },
                // The chart's LOSS band (turned 4 degrees).
                tour06_rooftop_revenue_loss: { kind: 'highlight', base: 'hide', items: [{ x: 787, y: 404.5, w: 272, h: 16, rotate: 4 }] },
                // The clause's wording, two lines (turned -2 degrees).
                tour06_sponsor_logo_clause: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 290, y: 549.5, w: 138, h: 11, rotate: -2 }, { x: 285, y: 561, w: 126, h: 11, rotate: -2 }
                    ]
                },
                // Over the demos bar, from where the kids' booking starts (16:30) to where the demos end (18:00).
                tour06_terrace_double_booking: { kind: 'measure', base: 'hide', x1: 785.5, y1: 651.5, x2: 871.5, y2: 648.5 },
                // The sign's GALA sum and its total (at 225, 110, turned -4 degrees).
                tour06_ballroom_capacity_limit: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 354.3, y: 273.1, w: 214, h: 10, rotate: -4 }, { x: 319.7, y: 288.4, w: 144, h: 10, rotate: -4 }
                    ]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful professional English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Each item is read on its own; NEVER the negotiated
        // resolution the team must reach.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the negotiation room's wall
        // deep in the card, its window opening onto the city far behind, the
        // certificate and the letter on the wall, the board table coming
        // forward with the sponsor clause lying on it and the chart, the
        // schedule, the glass, the pad and the pen standing on it.
        depth: {
            students: true,
            wall: { y: 400, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Table (conference table)' }, { section: 'Table felt mat' }, { section: 'SPONSOR LOGO CLAUSE' }],
            floorClues: ['tour06_sponsor_logo_clause'],
            hole: { x: 1000, y: 80, w: 180, h: 260, r: 0 },
            parts: [
                { id: 'outside', section: 'Window with city view', children: [0, 1, 2, 3, 4], z: -900, behind: true, pad: 140, box: { x: 1002, y: 82, w: 176, h: 256 } },
                { id: 'glazing', section: 'Window with city view', children: [5, 6, 7], z: -430, box: { x: 996, y: 76, w: 188, h: 268 } },
                { id: 'plaque', section: 'Brass plaque', z: -418, shadow: true, box: { x: 37, y: 25, w: 266, h: 46 } },
                { id: 'cert', section: 'BALLROOM FIRE-SAFETY CERT', z: -410, shadow: true, box: { x: 221, y: 88, w: 281, h: 225 }, clues: ['tour06_ballroom_capacity_limit'] },
                { id: 'letter', section: 'ROOFTOP EXCLUSIVITY DEMAND LETTER', z: -404, shadow: true, box: { x: 485, y: 97, w: 298, h: 241 }, clues: ['tour06_rooftop_exclusivity_demand'] },
                { id: 'chart', section: 'ROOFTOP REVENUE PROJECTION CHART', base: 582, shadow: true, box: { x: 623, y: 357, w: 320, h: 227 }, clues: ['tour06_rooftop_revenue_loss'] },
                { id: 'glass', section: 'Water glass + negotiation pad', children: [0, 1, 2, 3], base: 747, thick: 10, shadow: true, box: { x: 108, y: 656, w: 72, h: 93 } },
                { id: 'terrace', section: 'TERRACE SCHEDULING OVERLAP DIAGRAM', base: 761, shadow: true, box: { x: 676, y: 568, w: 274, h: 195 }, clues: ['tour06_terrace_double_booking'] },
                { id: 'pen', section: 'Pen on table', base: 796, shadow: true, box: { x: 896, y: 738, w: 167, h: 60 } },
                { id: 'pad', section: 'Water glass + negotiation pad', children: [4, 5, 6, 7, 8], base: 799, shadow: true, box: { x: 207, y: 677, w: 186, h: 123 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): Chef Dupont's 3-hour rooftop exclusivity-demand letter.
            tour06_rooftop_exclusivity_demand: {
                anim: 'mark', anchor: { x: 634, y: 217 }, status: 'danger', order: 1,
                mark: { w: 150, h: 121, rotate: 3 }, ringOff: { x: 175, y: 30 },
                reading: { en: 'EXCLUSIVE · 3h', el: 'ΑΠΟΚΛ. · 3ω' },
                observed: { en: '3 h exclusive rooftop', el: '3ω αποκλ. ταράτσα' },
                expected: { en: 'shared / flexible use', el: 'κοινή / ευέλικτη χρήση' },
                judge: {
                    q: { en: "Chef's rooftop demand?", el: 'Απαίτηση σεφ για ταράτσα;' },
                    opts: [
                        { label: { en: 'Exclusive · 3 h', el: 'Αποκλειστική · 3ω' }, ok: true },
                        { label: { en: 'Shared use', el: 'Κοινή χρήση' }, ok: false, why: { en: '“Shared use” would mean other guests keep the rooftop too — but Chef Dupont wants it to himself for three hours.', el: 'το «Κοινή χρήση» θα σήμαινε ότι και άλλοι επισκέπτες κρατούν την ταράτσα — όμως ο σεφ Dupont τη θέλει μόνο για τον εαυτό του για τρεις ώρες.' } }
                    ]
                },
                note: {
                    term: { en: 'demands', el: 'απαιτεί' },
                    gloss: { en: 'insists on, requires firmly', el: 'απαιτεί, αξιώνει σταθερά' },
                    pre: { en: 'Chef Dupont ', el: 'Ο σεφ Dupont ' },
                    post: { en: ' three hours of exclusive rooftop use.', el: ' τρεις ώρες αποκλειστικής χρήσης της ταράτσας.' },
                    hint: { en: 'He insists firmly on it — the chef ___ exclusive use.', el: 'Το αξιώνει σταθερά — ο σεφ ___ αποκλειστική χρήση.' },
                    options: [
                        { word: { en: 'demands', el: 'απαιτεί' }, ok: true },
                        { word: { en: 'offers', el: 'προσφέρει' }, ok: false, why: { en: 'offers means gives something to others — but the chef is asking to have the rooftop to himself, not giving it.', el: 'το «προσφέρει» σημαίνει δίνει κάτι σε άλλους — όμως ο σεφ ζητά την ταράτσα για τον εαυτό του, δεν τη δίνει.' } },
                        { word: { en: 'waives', el: 'παραιτείται' }, ok: false, why: { en: 'waives means gives up a claim — but the chef is insisting on the rooftop, not giving it up.', el: 'το «παραιτείται» σημαίνει εγκαταλείπει μια αξίωση — όμως ο σεφ επιμένει για την ταράτσα, δεν την εγκαταλείπει.' } }
                    ]
                }
            },
            // Rooftop bar revenue projection (navigator) — ≈€4,200 lost over 3 peak hours, 40+ displaced.
            tour06_rooftop_revenue_loss: {
                anim: 'mark', anchor: { x: 783, y: 470 }, status: 'beacon', order: 2,
                mark: { w: 161, h: 114, rotate: 4 }, ringOff: { x: 185, y: -20 },
                reading: { en: '−€4,200 · 40+', el: '−€4.200 · 40+' },
                observed: { en: '≈€4,200 lost, 40+ displaced', el: '≈€4.200, 40+ εκτοπ.' },
                expected: { en: 'bar trading as usual', el: 'κανονική λειτουργία μπαρ' },
                judge: {
                    q: { en: 'Rooftop closure impact?', el: 'Επίπτωση κλεισίματος;' },
                    opts: [
                        { label: { en: 'Significant · ≈€4,200', el: 'Σημαντική · ≈€4.200' }, ok: true },
                        { label: { en: 'Negligible', el: 'Αμελητέα' }, ok: false, why: { en: '“Negligible” would mean almost no effect — but closing the bar loses about €4,200 and moves 40+ guests out.', el: 'το «Αμελητέα» θα σήμαινε σχεδόν καμία επίπτωση — όμως με το κλείσιμο του μπαρ χάνονται περίπου €4.200 και 40+ επισκέπτες μένουν εκτός.' } }
                    ]
                },
                note: {
                    term: { en: 'costs', el: 'κοστίζει' },
                    gloss: { en: 'loses, requires giving up (an amount)', el: 'στοιχίζει, χάνει (ένα ποσό)' },
                    pre: { en: 'Closing the rooftop bar ', el: 'Το κλείσιμο του rooftop bar ' },
                    post: { en: ' about €4,200 and displaces 40+ guests.', el: ' περίπου €4.200 και εκτοπίζει 40+ επισκέπτες.' },
                    hint: { en: 'It loses about €4,200 — the closure ___ that much.', el: 'Χάνει περίπου €4.200 — το κλείσιμο ___ τόσα.' },
                    options: [
                        { word: { en: 'costs', el: 'κοστίζει' }, ok: true },
                        { word: { en: 'earns', el: 'αποφέρει' }, ok: false, why: { en: 'earns means brings money in — but closing the bar means money lost, not gained.', el: 'το «αποφέρει» σημαίνει φέρνει έσοδα — όμως το κλείσιμο του μπαρ σημαίνει χαμένα χρήματα, όχι κέρδος.' } },
                        { word: { en: 'saves', el: 'εξοικονομεί' }, ok: false, why: { en: 'saves means keeps money that would be spent — but the closure loses about €4,200 in bar takings.', el: 'το «εξοικονομεί» σημαίνει γλιτώνει χρήματα που θα ξοδεύονταν — όμως με το κλείσιμο χάνονται περίπου €4.200 από τις εισπράξεις του μπαρ.' } }
                    ]
                }
            },
            // Sponsor branding clause (narrator) — OLIO HELLAS €15,000, logo required in all filmed segments.
            tour06_sponsor_logo_clause: {
                anim: 'mark', anchor: { x: 333, y: 505 }, status: 'beacon', order: 3,
                mark: { w: 137, h: 98, rotate: -2 }, ringOff: { x: -175, y: 0 },
                reading: { en: 'OLIO §7.3', el: 'OLIO §7.3' },
                observed: { en: 'logo required in all film', el: 'λογότυπο σε όλα τα πλάνα' },
                expected: { en: 'demo plan honours the clause', el: 'τήρηση της ρήτρας' },
                judge: {
                    q: { en: 'Sponsor branding clause?', el: 'Ρήτρα προβολής χορηγού;' },
                    opts: [
                        { label: { en: 'Logo required in all film', el: 'Λογότυπο σε όλα' }, ok: true },
                        { label: { en: 'No filming clause', el: 'Χωρίς ρήτρα' }, ok: false, why: { en: '“No filming clause” would mean the sponsor sets no conditions on filming — but clause §7.3 wants the OLIO logo in every filmed segment.', el: 'το «Χωρίς ρήτρα» θα σήμαινε ότι ο χορηγός δεν βάζει όρους για τη βιντεοσκόπηση — όμως η ρήτρα §7.3 θέλει το λογότυπο OLIO σε κάθε πλάνο.' } }
                    ]
                },
                note: {
                    term: { en: 'mandates', el: 'υπαγορεύει' },
                    gloss: { en: 'officially requires', el: 'απαιτεί επίσημα' },
                    pre: { en: 'The OLIO sponsor clause (§7.3) ', el: 'Η ρήτρα του χορηγού OLIO (§7.3) ' },
                    post: { en: ' the logo in every filmed segment.', el: ' το λογότυπο σε κάθε κινηματογραφημένο πλάνο.' },
                    hint: { en: 'It officially requires the logo — the clause ___ it.', el: 'Απαιτεί επίσημα το λογότυπο — η ρήτρα το ___.' },
                    options: [
                        { word: { en: 'mandates', el: 'υπαγορεύει' }, ok: true },
                        { word: { en: 'forbids', el: 'απαγορεύει' }, ok: false, why: { en: 'forbids means does not allow — but the clause wants the OLIO logo in every filmed segment.', el: 'το «απαγορεύει» σημαίνει δεν επιτρέπει — όμως η ρήτρα θέλει το λογότυπο OLIO σε κάθε κινηματογραφημένο πλάνο.' } },
                        { word: { en: 'ignores', el: 'αγνοεί' }, ok: false, why: { en: 'ignores means pays no attention to — but the clause deals with the logo directly and makes it a firm condition.', el: 'το «αγνοεί» σημαίνει δεν δίνει σημασία — όμως η ρήτρα ασχολείται ρητά με το λογότυπο και το θέτει ως αυστηρό όρο.' } }
                    ]
                }
            },
            // Pool-terrace schedule overlap (recorder) — cooking demos vs. kids' workshop, 90m overlap.
            tour06_terrace_double_booking: {
                anim: 'mark', anchor: { x: 813, y: 665 }, status: 'beacon', order: 4,
                mark: { w: 137, h: 98, rotate: -2 }, ringOff: { x: 160, y: -40 },
                reading: { en: 'OVERLAP 90m', el: 'ΕΠΙΚΑΛ. 90λ' },
                observed: { en: 'demos vs kids, 90-min clash', el: 'demos vs παιδικό, 90λ' },
                expected: { en: 'no overlap', el: 'καμία επικάλυψη' },
                judge: {
                    q: { en: 'Pool-terrace schedule?', el: 'Πρόγραμμα terrace πισίνας;' },
                    opts: [
                        { label: { en: '90-min overlap', el: 'Επικάλυψη 90λ' }, ok: true },
                        { label: { en: 'No clash', el: 'Χωρίς σύγκρουση' }, ok: false, why: { en: '“No clash” would mean the demos and the kids workshop run at different times — but they overlap for 90 minutes on the pool terrace.', el: 'το «Χωρίς σύγκρουση» θα σήμαινε ότι τα demos και το παιδικό εργαστήρι γίνονται σε διαφορετικές ώρες — όμως επικαλύπτονται για 90 λεπτά στην πισίνα.' } }
                    ]
                },
                note: {
                    term: { en: 'coincide', el: 'συμπίπτουν' },
                    gloss: { en: 'happen at the same time', el: 'γίνονται ταυτόχρονα' },
                    pre: { en: 'On the pool terrace, the cooking demos and the kids workshop ', el: 'Στην πισίνα, τα demos μαγειρικής και το παιδικό εργαστήρι ' },
                    post: { en: ' for 90 minutes.', el: ' για 90 λεπτά.' },
                    hint: { en: 'They happen at the same time for 90 min — the two ___.', el: 'Γίνονται ταυτόχρονα για 90 λεπτά — τα δύο ___.' },
                    options: [
                        { word: { en: 'coincide', el: 'συμπίπτουν' }, ok: true },
                        { word: { en: 'alternate', el: 'εναλλάσσονται' }, ok: false, why: { en: 'alternate means take turns, one after the other — but for 90 minutes both run on the terrace at once.', el: 'το «εναλλάσσονται» σημαίνει γίνονται με τη σειρά, το ένα μετά το άλλο — όμως για 90 λεπτά γίνονται και τα δύο μαζί στην πισίνα.' } },
                        { word: { en: 'finish', el: 'τελειώνουν' }, ok: false, why: { en: 'finish means come to an end — but the 90 minutes are the time the two events overlap, not when they end.', el: 'το «τελειώνουν» σημαίνει φτάνουν στο τέλος τους — όμως τα 90 λεπτά είναι ο χρόνος που επικαλύπτονται, όχι το τέλος τους.' } }
                    ]
                }
            },
            // Ballroom fire-safety occupancy (critic) — max 180; gala plan reaches 235 (55 over).
            tour06_ballroom_capacity_limit: {
                anim: 'mark', anchor: { x: 362, y: 201 }, status: 'danger', order: 5,
                mark: { w: 141, h: 113, rotate: -4 }, ringOff: { x: -168, y: 112 },
                reading: { en: '235 / 180 max', el: '235 / 180 μέγ.' },
                observed: { en: '235 planned, 55 over', el: '235 σχεδ., 55 πάνω' },
                expected: { en: '≤ 180 fire limit', el: '≤ 180 όριο πυρασφ.' },
                judge: {
                    q: { en: 'Gala vs ballroom capacity?', el: 'Γκαλά ως προς χωρητ. αίθουσας;' },
                    opts: [
                        { label: { en: '55 over limit', el: '55 πάνω από όριο' }, ok: true },
                        { label: { en: 'Within limit', el: 'Εντός ορίου' }, ok: false, why: { en: '“Within limit” would mean 180 guests or fewer — but the gala plan has 235, which is 55 too many.', el: 'το «Εντός ορίου» θα σήμαινε 180 άτομα ή λιγότερα — όμως το πλάνο του γκαλά έχει 235, δηλαδή 55 παραπάνω.' } }
                    ]
                },
                note: {
                    term: { en: 'exceeds', el: 'υπερβαίνει' },
                    gloss: { en: 'goes above the allowed limit', el: 'ξεπερνά το επιτρεπτό όριο' },
                    pre: { en: 'The 235-guest gala plan ', el: 'Το πλάνο γκαλά 235 ατόμων ' },
                    post: { en: ' the 180-person fire-safety limit by 55.', el: ' το όριο πυρασφάλειας των 180 ατόμων κατά 55.' },
                    hint: { en: '235 is 55 over the 180 limit — the plan ___ it.', el: 'Τα 235 είναι 55 πάνω από το όριο των 180 — το πλάνο το ___.' },
                    options: [
                        { word: { en: 'exceeds', el: 'υπερβαίνει' }, ok: true },
                        { word: { en: 'meets', el: 'πιάνει' }, ok: false, why: { en: 'to meet a limit is to reach it exactly — but 235 guests is 55 above the 180-person limit, not on it.', el: 'το «πιάνει» σημαίνει φτάνει ακριβώς το όριο — όμως οι 235 είναι 55 πάνω από το όριο των 180, όχι ακριβώς σε αυτό.' } },
                        { word: { en: 'respects', el: 'τηρεί' }, ok: false, why: { en: 'respects means stays within the rule — but the plan has 55 guests more than the fire-safety limit allows.', el: 'το «τηρεί» σημαίνει μένει μέσα στον κανόνα — όμως το πλάνο έχει 55 άτομα περισσότερα από όσα επιτρέπει το όριο πυρασφάλειας.' } }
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
