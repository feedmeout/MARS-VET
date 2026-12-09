/**
 * AR scene config — Tourism · Scenario 04 · Location 0 · "Front Desk and Reservations Handover".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: "The Season Handover — Summer to Winter Transition." Late September; the summer team
 * hands the front desk + reservations to the winter skeleton crew. The art is the reception desk
 * (a Q4 reservations calendar, the live PMS monitor, a VIP/loyalty folder); the scene is a collaborative
 * handover jigsaw (same shape as the built tourism scenes / the HVAC convergence scenes), NOT an
 * equipment fault. Every role sees the shared central anchor — the reservation system is still on
 * the SUMMER session and ACTIVE — plus a role-exclusive slice: the Oct wedding (navigator/narrator),
 * the Nov corporate retreat (recorder/critic), the pending VIP-record transfer (navigator). No fault
 * is `root`, so EVERY role gets the "share with your team" nudge: a complete handover only exists
 * once the two upcoming group bookings, the live system and the VIP transfer are combined.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → tour04_booking_system, tour04_wedding_oct, tour04_loyalty_records   (3)
 *   narrator  → tour04_booking_system, tour04_wedding_oct                           (2)
 *   recorder  → tour04_booking_system, tour04_corporate_nov                         (2)
 *   critic    → tour04_booking_system, tour04_corporate_nov                         (2)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). A reservations desk (a
 * wall calendar, a PMS screen, a records folder) has no heat/electrical/fluid/mechanical/dial
 * physics, so per playbook §5b `mark` (the designated generic for "physical evidence to
 * flag/analyse") is the correct, non-lazy choice — the same pattern the built tourism scenes use.
 * DELIBERATELY no readout tags: the calendar already prints WED 45 / CORP RETREAT 30 pax, the screen
 * prints ACTIVE + occupancy, and the folder prints VIP & LOYALTY RECORDS — tags would be redundant
 * clutter on already-dense artwork (same reasoning as tourism_01_loc2). Differentiation is by status
 * colour: info (teal) for the shared live system + the loyalty folder, beacon (amber) for the two
 * upcoming group bookings the crew must prepare for. Rings sit in the margins beside each object.
 *
 * Anchors derived from the real desk art (group translate + body rect on the 0 0 1200 800 viewBox),
 * NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-04',
        locationId: 'tourism_04_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-04_tourism_04_loc1_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The plant, cloche and the desk name-sign are left clear (header, not evidence).
        keepClear: [
            { x: 1014, y: 40, w: 156, h: 100 },  // SHIFT HANDOVER note
            { x: 154, y: 176, w: 440, h: 156 },  // RESERVATIONS CALENDAR — OCTOBER
            { x: 606, y: 176, w: 440, h: 156 },  // RESERVATIONS CALENDAR — NOVEMBER
            { x: 500, y: 380, w: 300, h: 248 },  // PMS reservations screen
            { x: 220, y: 528, w: 229, h: 181 },  // VIP & LOYALTY RECORDS folder
            { x: 1020, y: 640, w: 120, h: 60 }   // LINE 1 · RES DESK phone
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the pendant lamp and the PMS's
        // ACTIVE light glow, and a marker runs over the PMS's live summer
        // session and the records' hand-over note (pink on the yellow); the two
        // bookings whose arrangements are pending wait on the calendar.
        lively: {
            students: true,
            glows: [
                { x: 960, y: 92, rx: 34, ry: 18, color: '#ffdb80', min: 0.12, max: 0.3, period: 4.2 },
                { x: 522, y: 420, rx: 10, color: '#40ff80', min: 0.15, max: 0.6, period: 1.8 }
            ],
            visuals: {
                // The PMS's session line (the monitor at 500, 380).
                tour04_booking_system: { kind: 'highlight', base: 'hide', items: [{ x: 667, y: 421, w: 118, h: 10 }] },
                // The post-it's two lines (turned -7 degrees on the folder).
                tour04_loyalty_records: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [
                        { x: 396.9, y: 674.3, w: 54, h: 10, rotate: -7 }, { x: 398.2, y: 685.3, w: 68, h: 10, rotate: -7 }
                    ]
                },
                // At the corner of the wedding's block (342, 264, 60 x 22).
                tour04_wedding_oct: { kind: 'pending', base: 'hide', x: 402, y: 262, r: 7 },
                // At the corner of the corporate retreat's block (856, 264, 184 x 22).
                tour04_corporate_nov: { kind: 'pending', base: 'hide', x: 1040, y: 262, r: 7 }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the front office's wall deep in
        // the card with the calendar and the notes on it, the lamp hanging in
        // front of it, the desk top coming forward with the monitor, the
        // folder, the bell, the phone and the plant standing on it.
        depth: {
            students: true,
            wall: { y: 556, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Counter front' }],
            parts: [
                { id: 'plaque', section: 'Hotel brand plaque', z: -418, shadow: true, box: { x: 47, y: 33, w: 206, h: 50 } },
                { id: 'calendar', section: 'Hotspots: tour04_wedding_oct', z: -409, thick: 6, shadow: true, box: { x: 137, y: 137, w: 926, h: 232 }, clues: ['tour04_wedding_oct', 'tour04_corporate_nov'] },
                { id: 'handover', section: 'Shift-handover note clipboard', z: -412, shadow: true, box: { x: 1010, y: 37, w: 163, h: 107 } },
                { id: 'lamp', section: 'Pendant lamp', z: -330, thick: 10, shadow: true, box: { x: 937, y: 14, w: 46, h: 77 } },
                { id: 'monitor', section: 'RESERVATION MONITOR', base: 629, thick: 20, shadow: true, box: { x: 496, y: 376, w: 308, h: 255 }, clues: ['tour04_booking_system'] },
                { id: 'phone', section: 'Desk phone', base: 701, thick: 14, shadow: true, box: { x: 1017, y: 637, w: 126, h: 66 } },
                { id: 'folder', section: 'VIP / LOYALTY FOLDER', base: 711, thick: 10, shadow: true, box: { x: 216, y: 525, w: 236, h: 188 }, clues: ['tour04_loyalty_records'] },
                { id: 'bell', section: 'Call bell + pen cup on counter', base: 715, thick: 10, shadow: true, box: { x: 876, y: 649, w: 108, h: 68 } },
                { id: 'plant', section: 'Potted plant', base: 770, thick: 10, shadow: true, box: { x: 80, y: 702, w: 72, h: 70 } }
            ]
        },

        visuals: {
            // Shared central anchor (ALL roles): the reservation system, still on the summer session, ACTIVE.
            tour04_booking_system: {
                anim: 'mark', anchor: { x: 650, y: 504 }, status: 'info', order: 1,
                // Ring right of the PMS screen with phone-scale clearance (a ±58/±64 scene-
                // unit ring at x 830 still grazed the screen's keep-clear on Pixel-7).
                mark: { w: 154, h: 128 }, ringOff: { x: 230, y: -28 },
                reading: { en: 'SUMMER session', el: 'session ΚΑΛΟΚΑΙΡΙ' },
                observed: { en: 'still on summer session', el: 'ακόμη σε καλοκ. session' },
                expected: { en: 'rolled to winter', el: 'αλλαγή σε χειμ.' },
                judge: {
                    q: { en: 'Reservation system session?', el: 'Session συστήματος κρατήσεων;' },
                    opts: [
                        { label: { en: 'Still on summer', el: 'Ακόμη καλοκαίρι' }, ok: true },
                        { label: { en: 'Rolled to winter', el: 'Άλλαξε σε χειμώνα' }, ok: false, why: { en: '“Rolled to winter” would mean a winter session — but the screen still shows summer.', el: 'το «Άλλαξε σε χειμώνα» θα σήμαινε χειμερινή λειτουργία — όμως η οθόνη δείχνει ακόμη τη θερινή.' } }
                    ]
                },
                note: {
                    term: { en: 'configured', el: 'ρυθμισμένο' },
                    gloss: { en: 'set up for a particular mode', el: 'ρυθμισμένο για συγκεκριμένη λειτουργία' },
                    pre: { en: 'The reservation system is still ', el: 'Το σύστημα κρατήσεων είναι ακόμη ' },
                    post: { en: ' to the summer session, not rolled over to winter.', el: ' στη θερινή session, χωρίς αλλαγή σε χειμερινή.' },
                    hint: { en: 'Still set up for summer mode — the system is ___ to it.', el: 'Ακόμη ρυθμισμένο σε θερινή λειτουργία — το σύστημα είναι ___ σε αυτήν.' },
                    options: [
                        { word: { en: 'configured', el: 'ρυθμισμένο' }, ok: true },
                        { word: { en: 'switched', el: 'αλλαγμένο' }, ok: false, why: { en: 'switched means changed over to something new — but the system has not changed yet.', el: 'το «αλλαγμένο» σημαίνει ότι πέρασε σε κάτι νέο — όμως το σύστημα δεν έχει αλλάξει ακόμη.' } },
                        { word: { en: 'updated', el: 'ενημερωμένο' }, ok: false, why: { en: 'updated means brought up to date — but the system is still on the summer session.', el: 'το «ενημερωμένο» σημαίνει ότι έγινε επικαιροποίηση — όμως το σύστημα είναι ακόμη σε θερινή λειτουργία.' } }
                    ]
                }
            },
            // Upcoming wedding party, 18 Oct · 45 guests (navigator, narrator) — needs a room block + F&B.
            tour04_wedding_oct: {
                anim: 'mark', anchor: { x: 396, y: 298 }, status: 'beacon', order: 2,
                mark: { w: 195, h: 31 }, ringOff: { x: 0, y: 100 },
                reading: { en: 'WED · 45 · 18 Oct', el: 'ΓΑΜΟΣ · 45 · 18 Οκτ' },
                observed: { en: 'room block + F&B pending', el: 'δωμ. + F&B εκκρεμούν' },
                expected: { en: 'arrangements in place', el: 'διευθετήσεις έτοιμες' },
                judge: {
                    q: { en: '18 Oct wedding (45)?', el: 'Γάμος 18 Οκτ (45);' },
                    opts: [
                        { label: { en: 'Needs prep', el: 'Χρειάζεται ετοιμασία' }, ok: true },
                        { label: { en: 'Fully arranged', el: 'Πλήρως έτοιμος' }, ok: false, why: { en: '“Fully arranged” would mean all is ready — but the room block and F&B are pending.', el: 'το «Πλήρως έτοιμος» θα σήμαινε ότι όλα είναι κανονισμένα — όμως η δέσμευση δωματίων και το F&B εκκρεμούν.' } }
                    ]
                },
                note: {
                    term: { en: 'awaits', el: 'αναμένει' },
                    gloss: { en: 'is still waiting for', el: 'περιμένει ακόμη' },
                    pre: { en: 'The 18 Oct wedding (45 guests) still ', el: 'Ο γάμος της 18ης Οκτ (45 άτομα) ακόμη ' },
                    post: { en: ' a room block and F&B arrangements.', el: ' δέσμευση δωματίων και διευθετήσεις F&B.' },
                    hint: { en: 'Still waiting for its arrangements — the wedding ___ them.', el: 'Περιμένει ακόμη τις διευθετήσεις του — ο γάμος τις ___.' },
                    options: [
                        { word: { en: 'awaits', el: 'αναμένει' }, ok: true },
                        { word: { en: 'has', el: 'διαθέτει' }, ok: false, why: { en: 'has means already holds — but the room block and F&B are not in place yet.', el: 'το «διαθέτει» σημαίνει ότι ήδη έχει — όμως η δέσμευση δωματίων και το F&B δεν είναι έτοιμα.' } },
                        { word: { en: 'cancels', el: 'ακυρώνει' }, ok: false, why: { en: 'cancels means calls off — but the wedding goes ahead; only the preparations are pending.', el: 'το «ακυρώνει» σημαίνει ματαιώνει — όμως ο γάμος θα γίνει· μόνο οι προετοιμασίες εκκρεμούν.' } }
                    ]
                }
            },
            // Corporate retreat, 15–17 Nov · 30 pax (recorder, critic) — needs meeting rooms + AV.
            tour04_corporate_nov: {
                anim: 'mark', anchor: { x: 848, y: 254 }, status: 'beacon', order: 3,
                mark: { w: 194, h: 31 }, ringOff: { x: 104, y: 136 },
                reading: { en: 'CORP · 30 · 15 Nov', el: 'ΕΤΑΙΡ. · 30 · 15 Νοε' },
                observed: { en: 'meeting rooms + AV pending', el: 'αίθουσες + AV εκκρεμούν' },
                expected: { en: 'arrangements in place', el: 'διευθετήσεις έτοιμες' },
                judge: {
                    q: { en: 'Nov corporate retreat (30)?', el: 'Εταιρικό Νοε (30);' },
                    opts: [
                        { label: { en: 'Needs prep', el: 'Χρειάζεται ετοιμασία' }, ok: true },
                        { label: { en: 'Fully arranged', el: 'Πλήρως έτοιμο' }, ok: false, why: { en: '“Fully arranged” would mean rooms and AV are booked — but both are still pending.', el: 'το «Πλήρως έτοιμο» θα σήμαινε ότι αίθουσες και AV είναι κλεισμένα — όμως εκκρεμούν ακόμη.' } }
                    ]
                },
                note: {
                    term: { en: 'requires', el: 'απαιτεί' },
                    gloss: { en: 'needs, must have', el: 'χρειάζεται, πρέπει να έχει' },
                    pre: { en: 'The 15 Nov corporate retreat (30) still ', el: 'Το εταιρικό ταξίδι της 15ης Νοε (30) ακόμη ' },
                    post: { en: ' meeting rooms and AV setup.', el: ' αίθουσες συσκέψεων και εξοπλισμό AV.' },
                    hint: { en: 'It still needs rooms and AV — the retreat ___ them.', el: 'Χρειάζεται ακόμη αίθουσες και AV — το ταξίδι τα ___.' },
                    options: [
                        { word: { en: 'requires', el: 'απαιτεί' }, ok: true },
                        { word: { en: 'has', el: 'διαθέτει' }, ok: false, why: { en: 'has means already holds — but the meeting rooms and AV are still pending.', el: 'το «διαθέτει» σημαίνει ότι ήδη έχει — όμως οι αίθουσες και το AV εκκρεμούν ακόμη.' } },
                        { word: { en: 'drops', el: 'καταργεί' }, ok: false, why: { en: 'drops means removes from the plan — but rooms and AV are still part of it.', el: 'το «καταργεί» σημαίνει βγάζει από το πρόγραμμα — όμως αίθουσες και AV είναι ακόμη μέρος του.' } }
                    ]
                }
            },
            // VIP / loyalty records pending transfer to the winter team (navigator only).
            tour04_loyalty_records: {
                anim: 'mark', anchor: { x: 334, y: 619 }, status: 'info', order: 4,
                mark: { w: 118, h: 95, rotate: -3 }, ringOff: { x: -4, y: -124 },
                reading: { en: 'VIP records', el: 'Αρχεία VIP' },
                observed: { en: 'not yet handed over', el: 'δεν παραδόθηκαν' },
                expected: { en: 'transferred to winter team', el: 'παραδόθ. στη χειμ. ομάδα' },
                judge: {
                    q: { en: 'VIP/loyalty records transfer?', el: 'Μεταφορά αρχείων VIP;' },
                    opts: [
                        { label: { en: 'Pending', el: 'Εκκρεμεί' }, ok: true },
                        { label: { en: 'Transferred', el: 'Ολοκληρώθηκε' }, ok: false, why: { en: '“Transferred” would mean the winter team has the VIP records — but not yet.', el: 'το «Ολοκληρώθηκε» θα σήμαινε ότι η χειμερινή ομάδα έχει τα αρχεία VIP — όμως δεν τα έχει ακόμη.' } }
                    ]
                },
                note: {
                    term: { en: 'migrated', el: 'μεταφερθεί' },
                    gloss: { en: 'moved over from one place to another', el: 'μεταφερθεί από τη μία θέση στην άλλη' },
                    pre: { en: 'The VIP loyalty records have not been ', el: 'Τα αρχεία VIP δεν έχουν ' },
                    post: { en: ' to the winter team yet.', el: ' στη χειμερινή ομάδα ακόμη.' },
                    hint: { en: 'Not yet moved over to the winter team — the records have not been ___.', el: 'Δεν έχουν μεταφερθεί στη χειμερινή ομάδα ακόμη — τα αρχεία δεν έχουν ___.' },
                    options: [
                        { word: { en: 'migrated', el: 'μεταφερθεί' }, ok: true },
                        { word: { en: 'received', el: 'παραληφθεί' }, ok: false, why: { en: 'received means taken in by the winter team — but nobody has sent the records yet.', el: 'το «παραληφθεί» σημαίνει ότι τα πήρε η χειμερινή ομάδα — όμως κανείς δεν έστειλε ακόμη τα αρχεία.' } },
                        { word: { en: 'archived', el: 'αρχειοθετηθεί' }, ok: false, why: { en: 'archived means filed away for storage — but the records must go to the winter team.', el: 'το «αρχειοθετηθεί» σημαίνει μπήκε στο αρχείο για φύλαξη — όμως τα αρχεία πρέπει να πάνε στη χειμερινή ομάδα.' } }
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
