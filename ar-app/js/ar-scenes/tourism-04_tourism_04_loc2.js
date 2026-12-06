/**
 * AR scene config — Tourism · Scenario 04 · Location 1 · "Housekeeping/Maintenance & F&B/Events Handover".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Second location of "The Season Handover — Summer to Winter Transition" (completes tourism-04
 * alongside Loc 0). The second half of the handover: housekeeping, maintenance and F&B/events cross
 * to the winter team. The back office holds a winter-menu chalkboard, a pool-winterize post-it on the
 * window, the room-status report and the supplier-contract shelf. Collaborative handover jigsaw (same
 * shape as Loc 0 / the built tourism scenes), NOT an equipment fault. Every role sees the shared
 * central anchor — the room-status report flags 18 of 120 rooms for extra work — plus a role-exclusive
 * slice: the pending winter-menu approval (narrator/recorder), the pool-winterize deadline
 * (navigator/critic), the supplier-contract renewals (navigator). No fault is `root`, so EVERY role
 * gets the "share with your team" nudge: a complete handover only exists once all four pieces combine.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → tour04_flagged_rooms, tour04_pool_winterize, tour04_supplier_contracts   (3)
 *   narrator  → tour04_flagged_rooms, tour04_winter_menu                                 (2)
 *   recorder  → tour04_flagged_rooms, tour04_winter_menu                                 (2)
 *   critic    → tour04_flagged_rooms, tour04_pool_winterize                              (2)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A back office of paperwork
 * (a chalkboard, a sticky note, a printed report, a binder shelf) has no
 * heat/electrical/fluid/mechanical/dial physics, so per playbook §5b `mark` (the designated generic
 * for "physical evidence to flag/analyse") is the correct, non-lazy choice — the same pattern the
 * built tourism scenes use. DELIBERATELY no readout tags: the artwork already prints every datum
 * (18 rooms / PENDING MGT APPROVAL / POOL WINTERIZE · Deadline 25 Oct / 3 PENDING). Differentiation is
 * by status colour: beacon (amber) for the shared flagged rooms + the pool deadline, danger (red) for
 * the time-critical menu sign-off (hard 15 Oct cutoff), info (teal) for the supplier-renewal shelf.
 * Rings sit in the wall margins beside each object, never on it.
 *
 * Anchors derived from the real back-office art (group translate + body rect on the 0 0 1200 800
 * viewBox), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-04',
        locationId: 'tourism_04_loc2',
        locationIndex: 1,
        targetImg: 'images/scenes/tourism-04_tourism_04_loc2_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The pool view, supply cart and the name-sign header are left clear.
        keepClear: [
            { x: 240, y: 120, w: 260, h: 202 },  // WINTER MENU · DRAFT chalkboard
            { x: 818, y: 184, w: 148, h: 118 },  // POOL WINTERIZE sticky
            { x: 460, y: 360, w: 280, h: 220 },  // ROOM STATUS REPORT
            { x: 140, y: 545, w: 420, h: 170 },  // SUPPLIER CONTRACT FILES cabinet
            { x: 760, y: 661, w: 122, h: 98 }    // DAILY CHECK note
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the report's
        // flagged line and the menu's effective date, the pool not yet
        // winterized still ripples, and the three RENEW binders light up.
        lively: {
            students: true,
            visuals: {
                // The report's FLAGGED line (the box at 472, 396).
                tour04_flagged_rooms: { kind: 'highlight', base: 'hide', items: [{ x: 602, y: 423, w: 244, h: 11 }] },
                // The chalkboard's subtitle with the date.
                tour04_winter_menu: { kind: 'highlight', base: 'hide', items: [{ x: 369.5, y: 161, w: 153, h: 10 }] },
                // The pool's water in the window view (x 696-900, y 180-260), left of the post-it.
                tour04_pool_winterize: { kind: 'ripple', x: 770, y: 232, rx: 56, ry: 14, n: 3, period: 3.4, color: '#d6f4ff' },
                // The shelf's three RENEW binders (34 x 64 at x 200, 280, 360; y 555).
                tour04_supplier_contracts: {
                    kind: 'count', base: 'hide', items: [
                        { x: 217, y: 587, w: 34, h: 64 }, { x: 297, y: 587, w: 34, h: 64 }, { x: 377, y: 587, w: 34, h: 64 }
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
        // plausible ESP confusions. Handover-readiness only — what is done vs pending;
        // NEVER the plan the team must assemble.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the housekeeping office's wall
        // deep in the card, its window opening onto the pool deck far behind
        // with the note stuck on the glass, the menu board and the checklist
        // on the wall, the binder shelf, the cart and the clipboard on the
        // floor in front.
        depth: {
            students: true,
            wall: { y: 620, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Tile floor' }],
            hole: { x: 680, y: 60, w: 260, h: 260, r: 0 },
            parts: [
                { id: 'outside', section: 'Window — one continuous', children: [0], z: -900, behind: true, pad: 160, box: { x: 682, y: 62, w: 256, h: 256 } },
                { id: 'glazing', section: 'Window — one continuous', children: [1, 2, 3], z: -430, box: { x: 676, y: 56, w: 268, h: 268 } },
                { id: 'postit', section: 'Post-it note stuck on window pane', z: -426, shadow: true, box: { x: 818, y: 177, w: 149, h: 121 }, clues: ['tour04_pool_winterize'] },
                { id: 'plaque', section: 'Room plaque', z: -418, shadow: true, box: { x: 47, y: 27, w: 226, h: 46 } },
                { id: 'checklist', section: 'FLAGGED-ROOMS CHECKLIST', z: -408, shadow: true, box: { x: 456, y: 356, w: 288, h: 228 }, clues: ['tour04_flagged_rooms'] },
                { id: 'menu', section: 'WINTER MENU BOARD', z: -405, thick: 10, shadow: true, box: { x: 236, y: 116, w: 268, h: 209 }, clues: ['tour04_winter_menu'] },
                { id: 'binders', section: 'SUPPLIER CONTRACT BINDERS on shelf', base: 717, thick: 40, shadow: true, box: { x: 136, y: 541, w: 428, h: 178 }, clues: ['tour04_supplier_contracts'] },
                { id: 'cart', section: 'Housekeeping cart', base: 731, thick: 40, shadow: true, box: { x: 917, y: 617, w: 226, h: 116 } },
                { id: 'clipboard', section: 'Clipboard with date', base: 760, shadow: true, box: { x: 757, y: 658, w: 128, h: 104 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): the room-status report — 18 of 120 rooms flagged.
            tour04_flagged_rooms: {
                anim: 'mark', anchor: { x: 600, y: 470 }, status: 'beacon', order: 1,
                mark: { w: 144, h: 114 }, ringOff: { x: 190, y: -22 },
                reading: { en: '18 / 120 flagged', el: '18 / 120 με σήμανση' },
                observed: { en: '18 rooms need extra work', el: '18 δωμ. θέλουν εργασία' },
                expected: { en: 'rooms turnaround-ready', el: 'δωμάτια έτοιμα' },
                judge: {
                    q: { en: 'Rooms needing extra work?', el: 'Δωμάτια με επιπλέον εργασία;' },
                    opts: [
                        { label: { en: '18 flagged', el: '18 με σήμανση' }, ok: true },
                        { label: { en: 'All ready', el: 'Όλα έτοιμα' }, ok: false, why: { en: '“All ready” would mean no room needs extra work — but the report flags 18 of the 120 rooms.', el: 'το «Όλα έτοιμα» θα σήμαινε ότι κανένα δωμάτιο δεν θέλει επιπλέον εργασία — όμως η αναφορά σημειώνει 18 από τα 120 δωμάτια.' } }
                    ]
                },
                note: {
                    term: { en: 'singles out', el: 'ξεχωρίζει' },
                    gloss: { en: 'picks out specifically from the rest', el: 'ξεχωρίζει συγκεκριμένα από τα υπόλοιπα' },
                    pre: { en: 'The room-status report ', el: 'Η αναφορά κατάστασης δωματίων ' },
                    post: { en: ' 18 of 120 rooms for extra work.', el: ' 18 από τα 120 δωμάτια για επιπλέον εργασία.' },
                    hint: { en: 'It picks out 18 rooms specifically — the report ___ them.', el: 'Ξεχωρίζει συγκεκριμένα 18 δωμάτια — η αναφορά τα ___.' },
                    options: [
                        { word: { en: 'singles out', el: 'ξεχωρίζει' }, ok: true },
                        { word: { en: 'clears', el: 'εκκαθαρίζει' }, ok: false, why: { en: 'clears means passes as ready, with nothing to do — but the 18 rooms still need extra work.', el: 'το «εκκαθαρίζει» σημαίνει περνά κάτι ως έτοιμο, χωρίς εκκρεμότητες — όμως τα 18 δωμάτια θέλουν ακόμη επιπλέον εργασία.' } },
                        { word: { en: 'approves', el: 'εγκρίνει' }, ok: false, why: { en: 'approves means accepts as fine — but the report marks the 18 rooms precisely because they are not ready.', el: 'το «εγκρίνει» σημαίνει αποδέχεται κάτι ως εντάξει — όμως η αναφορά σημειώνει τα 18 δωμάτια ακριβώς επειδή δεν είναι έτοιμα.' } }
                    ]
                }
            },
            // Winter-menu chalkboard, draft awaiting management sign-off before 15 Oct (narrator, recorder).
            tour04_winter_menu: {
                anim: 'mark', anchor: { x: 370, y: 218 }, status: 'danger', order: 2,
                mark: { w: 128, h: 98 }, ringOff: { x: 0, y: 132 },
                reading: { en: 'DRAFT · 15 Oct', el: 'ΠΡΟΧΕΙΡΟ · 15 Οκτ' },
                observed: { en: 'awaiting sign-off', el: 'αναμονή έγκρισης' },
                expected: { en: 'approved by 15 Oct', el: 'εγκεκρ. ως 15 Οκτ' },
                judge: {
                    q: { en: 'Winter menu sign-off?', el: 'Έγκριση χειμ. μενού;' },
                    opts: [
                        { label: { en: 'Pending approval', el: 'Εκκρεμεί έγκριση' }, ok: true },
                        { label: { en: 'Approved', el: 'Εγκεκριμένο' }, ok: false, why: { en: '“Approved” would mean management has signed off the menu — but it is still a draft waiting for sign-off before 15 Oct.', el: 'το «Εγκεκριμένο» θα σήμαινε ότι η διοίκηση έχει υπογράψει το μενού — όμως είναι ακόμη πρόχειρο και περιμένει υπογραφή πριν τις 15 Οκτ.' } }
                    ]
                },
                note: {
                    term: { en: 'approve', el: 'εγκρίνει' },
                    gloss: { en: 'officially accept and sign off', el: 'εγκρίνει επίσημα και υπογράφει' },
                    pre: { en: 'Management has yet to ', el: 'Η διοίκηση δεν έχει ακόμη ' },
                    post: { en: ' the draft winter menu before the 15 Oct cutoff.', el: ' το πρόχειρο χειμερινό μενού πριν την προθεσμία 15 Οκτ.' },
                    hint: { en: 'Officially accept and sign off — management has yet to ___ it.', el: 'Να εγκρίνει επίσημα και να υπογράψει — η διοίκηση δεν έχει ___ το μενού.' },
                    options: [
                        { word: { en: 'approve', el: 'εγκρίνει' }, ok: true },
                        { word: { en: 'reject', el: 'απορρίψει' }, ok: false, why: { en: 'to reject is to turn down — but the menu is waiting for sign-off, not for a refusal.', el: 'το «απορρίψει» σημαίνει λέει όχι — όμως το μενού περιμένει υπογραφή, όχι άρνηση.' } },
                        { word: { en: 'print', el: 'εκτυπώσει' }, ok: false, why: { en: 'to print is to put on paper — but the step that is missing is management’s official sign-off.', el: 'το «εκτυπώσει» σημαίνει βγάζει σε χαρτί — όμως το βήμα που λείπει είναι η επίσημη υπογραφή της διοίκησης.' } }
                    ]
                }
            },
            // Pool-winterize post-it on the window, deadline 25 Oct (navigator, critic) — freeze risk.
            tour04_pool_winterize: {
                anim: 'mark', anchor: { x: 892, y: 238 }, status: 'beacon', order: 3,
                mark: { w: 75, h: 62 }, ringOff: { x: 10, y: 118 },
                reading: { en: 'DUE 25 Oct', el: 'ΩΣ 25 Οκτ' },
                observed: { en: 'not done, deadline 25 Oct', el: 'εκκρεμεί, ως 25 Οκτ' },
                expected: { en: 'pool winterized', el: 'πισίνα προετοιμασμ.' },
                judge: {
                    q: { en: 'Pool winterization?', el: 'Χειμ. προετοιμ. πισίνας;' },
                    opts: [
                        { label: { en: 'Not done · due 25 Oct', el: 'Εκκρεμεί · ως 25 Οκτ' }, ok: true },
                        { label: { en: 'Completed', el: 'Ολοκληρώθηκε' }, ok: false, why: { en: '“Completed” would mean the pool is already winterized — but the job is not done, with a deadline of 25 October.', el: 'το «Ολοκληρώθηκε» θα σήμαινε ότι η πισίνα έχει ήδη προετοιμαστεί για τον χειμώνα — όμως η εργασία δεν έχει γίνει, με προθεσμία 25 Οκτωβρίου.' } }
                    ]
                },
                note: {
                    term: { en: 'incomplete', el: 'ανολοκλήρωτη' },
                    gloss: { en: 'not yet finished', el: 'δεν έχει ολοκληρωθεί ακόμη' },
                    pre: { en: 'Pool winterization remains ', el: 'Η χειμερινή προετοιμασία της πισίνας παραμένει ' },
                    post: { en: ', with a 25 October deadline.', el: ', με προθεσμία 25 Οκτωβρίου.' },
                    hint: { en: 'Not yet finished, with a deadline approaching — it remains ___.', el: 'Δεν έχει ολοκληρωθεί, με προθεσμία που πλησιάζει — παραμένει ___.' },
                    options: [
                        { word: { en: 'incomplete', el: 'ανολοκλήρωτη' }, ok: true },
                        { word: { en: 'finished', el: 'ολοκληρωμένη' }, ok: false, why: { en: 'finished means done — but the pool still has to be winterized, with 25 October as the deadline.', el: 'το «ολοκληρωμένη» σημαίνει ότι έχει γίνει — όμως η πισίνα πρέπει ακόμη να προετοιμαστεί για τον χειμώνα, με προθεσμία 25 Οκτωβρίου.' } },
                        { word: { en: 'scheduled', el: 'προγραμματισμένη' }, ok: false, why: { en: 'scheduled means planned for a set date — but the finding is that the work has not been done yet, and the deadline is close.', el: 'το «προγραμματισμένη» σημαίνει ότι έχει οριστεί ημερομηνία — όμως το εύρημα είναι ότι η εργασία δεν έχει γίνει ακόμη, και η προθεσμία πλησιάζει.' } }
                    ]
                }
            },
            // Supplier-contract binders — 3 renewals pending at off-season volumes (navigator only).
            tour04_supplier_contracts: {
                anim: 'mark', anchor: { x: 350, y: 630 }, status: 'info', order: 4,
                mark: { w: 214, h: 89 }, ringOff: { x: 0, y: -116 },
                reading: { en: '3 PENDING', el: '3 ΕΚΚΡΕΜΟΥΝ' },
                observed: { en: '3 renewals pending', el: '3 ανανεώσεις εκκρεμούν' },
                expected: { en: 'contracts renewed', el: 'συμβόλαια ανανεωμένα' },
                judge: {
                    q: { en: 'Supplier contracts?', el: 'Συμβόλαια προμηθευτών;' },
                    opts: [
                        { label: { en: '3 renewals pending', el: '3 ανανεώσεις εκκρεμούν' }, ok: true },
                        { label: { en: 'All renewed', el: 'Όλα ανανεωμένα' }, ok: false, why: { en: '“All renewed” would mean every supplier contract is agreed for the new season — but three renewals are still pending.', el: 'το «Όλα ανανεωμένα» θα σήμαινε ότι κάθε συμβόλαιο προμηθευτή έχει συμφωνηθεί για τη νέα περίοδο — όμως τρεις ανανεώσεις εκκρεμούν ακόμη.' } }
                    ]
                },
                note: {
                    term: { en: 'unsigned', el: 'ανυπόγραφα' },
                    gloss: { en: 'not yet signed or agreed', el: 'δεν έχουν υπογραφεί ακόμη' },
                    pre: { en: 'Three supplier contracts are up for renewal and remain ', el: 'Τρία συμβόλαια προμηθευτών είναι προς ανανέωση και παραμένουν ' },
                    post: { en: '.', el: '.' },
                    hint: { en: 'Up for renewal but not yet signed — the contracts remain ___.', el: 'Προς ανανέωση αλλά χωρίς υπογραφή ακόμη — τα συμβόλαια παραμένουν ___.' },
                    options: [
                        { word: { en: 'unsigned', el: 'ανυπόγραφα' }, ok: true },
                        { word: { en: 'renewed', el: 'ανανεωμένα' }, ok: false, why: { en: 'renewed means extended for a new term — but the three contracts are still waiting for renewal.', el: 'το «ανανεωμένα» σημαίνει ότι παρατάθηκαν για νέα περίοδο — όμως τα τρία συμβόλαια περιμένουν ακόμη ανανέωση.' } },
                        { word: { en: 'cancelled', el: 'ακυρωμένα' }, ok: false, why: { en: 'cancelled means ended for good — but the three contracts are up for renewal, not ended; they just have not been agreed yet.', el: 'το «ακυρωμένα» σημαίνει ότι έληξαν οριστικά — όμως τα τρία συμβόλαια είναι προς ανανέωση, όχι ακυρωμένα· απλώς δεν έχουν συμφωνηθεί ακόμη.' } }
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
