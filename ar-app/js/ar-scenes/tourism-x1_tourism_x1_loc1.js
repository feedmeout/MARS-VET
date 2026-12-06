/**
 * AR scene config — Tourism · Extension x1 · Location 0 · "The Review Desk".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Scenario: *Four Out of Ten — Answering an Online Review*, a library scenario
 * outside the six-week sequence (`extension: true` in the catalogue). Loc 0 is
 * the Guest Relations desk: a guest's 4/10 review on the laptop and one record
 * from each department the review blames (front office, housekeeping, F&B,
 * accounts). A collaborative jigsaw like tourism-02 loc 0: the review is the
 * shared anchor (all roles), and each role holds two of the four department
 * records. No fault is `root`, so every role gets the "share with your team"
 * nudge: the public reply needs all four records.
 *
 * Role split (from the location's roleVisibility) — every role 3, all share the review:
 *   navigator → review_on_screen, arrival_pms_record, folio_dinner_charge
 *   narrator  → review_on_screen, inspection_sheet_305, buffet_refill_log
 *   recorder  → review_on_screen, arrival_pms_record, buffet_refill_log
 *   critic    → review_on_screen, inspection_sheet_305, folio_dinner_charge
 *
 * Anim mapping — the existing `mark` reticle on every clue (an evidence-reading
 * scene; the engine is not touched). The reticles bracket the row that carries
 * the evidence; the tags name the gap the row shows and never the word a cloze
 * withholds. status: alert→danger, warning→beacon, info→info.
 *
 * Anchors are measured on the neutral target art (1200×800); sceneX/Y in the
 * catalogue are the same points in percent. Rings sit in the open desk between
 * the records, clear of every keepClear box and above the report-CTA band.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-x1',
        locationId: 'tourism_x1_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-x1_tourism_x1_loc1_target.svg',

        // The records the CTA/ring/chip placement passes must not bury
        // (axis-aligned boxes around the tilted cards, scene coords).
        keepClear: [
            { x: 370, y: 56, w: 460, h: 316 },   // laptop: the review on screen + keyboard
            { x: 60, y: 84, w: 280, h: 234 },    // PMS ARRIVAL RECORD
            { x: 80, y: 420, w: 300, h: 260 },   // ROOM INSPECTION SHEET
            { x: 850, y: 80, w: 282, h: 254 },   // BREAKFAST REFILL LOG
            { x: 782, y: 446, w: 296, h: 238 },  // GUEST FOLIO
            { x: 1016, y: 391, w: 152, h: 135 }  // restaurant docket clipped to the folio
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the
        // review's four complaints, the PMS's two times, and the folio's
        // dinner row with the docket's signature; dashes run round the
        // inspection sheet's empty supervisor box and the buffet log's empty
        // refill rows.
        lively: {
            students: true,
            visuals: {
                // The review's lines with its four complaints: the wait, the bathroom, the buffet, the €46 dinner.
                review_on_screen: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 562.5, y: 168.5, w: 217, h: 11 }, { x: 560, y: 182.5, w: 212, h: 11 },
                        { x: 559, y: 210.5, w: 208, h: 11 }, { x: 561.5, y: 238.5, w: 213, h: 11 }
                    ]
                },
                // The record's check-in time and release lines (at 63, 105, turned -4 degrees).
                arrival_pms_record: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 202.7, y: 224.3, w: 238, h: 11, rotate: -4 }, { x: 204.3, y: 248, w: 238, h: 11, rotate: -4 }
                    ]
                },
                // Room 305's empty supervisor box (the sheet at 96.6, 423, turned 3 degrees).
                inspection_sheet_305: { kind: 'slot', base: 'hide', x: 277.4, y: 560.6, w: 74, h: 12, rx: 2, rotate: 3, color: '#ff5a4a' },
                // The log's three empty refill rows (the log at 868, 83, turned 4 degrees).
                buffet_refill_log: { kind: 'slot', base: 'hide', x: 861.7, y: 240.7, w: 248, h: 46, rx: 3, rotate: 4 },
                // The folio's dinner row (turned -3 degrees), and the docket's signature (turned 8 degrees).
                folio_dinner_charge: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 929.3, y: 560.2, w: 268, h: 14, rotate: -3 }, { x: 1072.8, y: 485.6, w: 86, h: 11, rotate: 8 }
                    ]
                }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the guest-relations desk seen
        // from above, so no floor (the desk top reaches the card's lower
        // edge). The papers lie on it, the docket clipped on the folio, the
        // laptop, the phone, the name plate and the coffee cup standing up
        // out of it.
        depth: {
            students: true,
            wall: { y: 800, z: -430 },
            floor: [],
            parts: [
                { id: 'laptop', section: 'LAPTOP — the review', z: -350, thick: 40, shadow: true, box: { x: 364, y: 50, w: 476, h: 337 }, clues: ['review_on_screen'] },
                { id: 'arrival', section: 'PMS ARRIVAL RECORD', z: -390, shadow: true, box: { x: 55, y: 81, w: 295, h: 248 }, clues: ['arrival_pms_record'] },
                { id: 'inspection', section: 'ROOM INSPECTION SHEET', z: -390, shadow: true, box: { x: 75, y: 417, w: 313, h: 275 }, clues: ['inspection_sheet_305'] },
                { id: 'refill', section: 'BREAKFAST REFILL LOG', z: -390, shadow: true, box: { x: 844, y: 77, w: 296, h: 268 }, clues: ['buffet_refill_log'] },
                { id: 'folio', section: 'GUEST FOLIO', z: -390, shadow: true, box: { x: 776, y: 441, w: 312, h: 255 }, clues: ['folio_dinner_charge'] },
                { id: 'docket', section: 'Restaurant docket clipped', z: -372, shadow: true, box: { x: 1011, y: 390, w: 164, h: 146 } },
                { id: 'pen', section: 'Decor: phone, coffee cup', pick: [0], children: [5], z: -396, shadow: true, box: { x: 595, y: 685, w: 134, h: 45 } },
                { id: 'phone', section: 'Decor: phone, coffee cup', pick: [0], children: [0, 1], z: -380, thick: 16, shadow: true, box: { x: 492, y: 594, w: 74, h: 124 } },
                { id: 'cup', section: 'Decor: phone, coffee cup', pick: [0], children: [2, 3, 4], z: -280, thick: 70, shadow: true, box: { x: 652, y: 604, w: 84, h: 80 } },
                { id: 'nameplate', section: 'Decor: phone, coffee cup', pick: [1], z: -320, thick: 50, shadow: true, box: { x: 883, y: 714, w: 238, h: 68 } }
            ]
        },

        visuals: {
            // Shared anchor (all roles): the review on the booking platform.
            review_on_screen: {
                anim: 'mark', anchor: { x: 600, y: 193 }, status: 'danger', order: 1,
                mark: { w: 160, h: 102 }, ringOff: { x: 0, y: 247 },
                reading: { en: '4/10 · 16 May', el: '4/10 · 16 Μαΐου' },
                observed: { en: 'score 4/10, four complaints', el: 'βαθμός 4/10, τέσσερα παράπονα' },
                expected: { en: 'reply within 72 hours', el: 'απάντηση εντός 72 ωρών' },
                judge: {
                    q: { en: 'Tone of the review?', el: 'Τόνος της κριτικής;' },
                    opts: [
                        { label: { en: 'Negative · four complaints', el: 'Αρνητικός · τέσσερα παράπονα' }, ok: true },
                        { label: { en: 'Positive · a thank-you', el: 'Θετικός · ένα ευχαριστώ' }, ok: false, why: { en: '“Positive · a thank-you” would mean a happy guest writing to thank the hotel — but the review scores the stay 4 out of 10 and lists four complaints.', el: 'το «Θετικός · ένα ευχαριστώ» θα σήμαινε μια ικανοποιημένη επισκέπτρια που γράφει για να ευχαριστήσει — όμως η κριτική βάζει στη διαμονή 4 στα 10 και αναφέρει τέσσερα παράπονα.' } }
                    ]
                },
                note: {
                    term: { en: 'rated', el: 'βαθμολόγησε' },
                    gloss: { en: 'gave a score to', el: 'έδωσε βαθμό σε' },
                    pre: { en: 'The guest ', el: 'Η επισκέπτρια ' },
                    post: { en: ' her stay 4 out of 10 on the booking platform.', el: ' τη διαμονή της με 4 στα 10 στην πλατφόρμα κρατήσεων.' },
                    hint: { en: 'She gave her stay a score — she ___ it 4 out of 10.', el: 'Έδωσε βαθμό στη διαμονή της — τη ___ με 4 στα 10.' },
                    options: [
                        { word: { en: 'rated', el: 'βαθμολόγησε' }, ok: true },
                        { word: { en: 'praised', el: 'επαίνεσε' }, ok: false, why: { en: 'praised means spoke very well of — but a score of 4 out of 10 with four complaints is not praise.', el: 'το «επαίνεσε» σημαίνει μίλησε πολύ θετικά — όμως ένα 4 στα 10 με τέσσερα παράπονα δεν είναι έπαινος.' } },
                        { word: { en: 'booked', el: 'έκλεισε' }, ok: false, why: { en: 'booked means reserved in advance — but the score on the screen is for a stay she has already finished.', el: 'το «έκλεισε» σημαίνει έκανε κράτηση από πριν — όμως η βαθμολογία στην οθόνη αφορά μια διαμονή που έχει ήδη τελειώσει.' } }
                    ]
                }
            },
            // Front office: PMS arrival record, room released at 15:50 (navigator, recorder).
            arrival_pms_record: {
                anim: 'mark', anchor: { x: 203, y: 247 }, status: 'beacon', order: 2,
                mark: { w: 118, h: 14, rotate: -4, text: { en: '+50 MIN', el: '+50 ΛΕΠΤΑ' }, dx: 96, dy: 119 }, ringOff: { x: 1, y: 119 },
                reading: { en: '15:00 → 15:50', el: '15:00 → 15:50' },
                observed: { en: 'room handed over 15:50', el: 'παράδοση δωματίου 15:50' },
                expected: { en: 'ready by 15:00', el: 'έτοιμο ως τις 15:00' },
                judge: {
                    q: { en: 'Room ready at check-in time?', el: 'Δωμάτιο έτοιμο στην ώρα check-in;' },
                    opts: [
                        { label: { en: 'No · 50 min late', el: 'Όχι · 50 λεπτά αργότερα' }, ok: true },
                        { label: { en: 'Yes · ready at 15:00', el: 'Ναι · έτοιμο στις 15:00' }, ok: false, why: { en: '“Yes · ready at 15:00” would mean the room was waiting at check-in time — but the record shows it was handed over at 15:50.', el: 'το «Ναι · έτοιμο στις 15:00» θα σήμαινε ότι το δωμάτιο περίμενε έτοιμο την ώρα του check-in — όμως η εγγραφή δείχνει ότι παραδόθηκε στις 15:50.' } }
                    ]
                },
                note: {
                    term: { en: 'delayed', el: 'καθυστέρησε' },
                    gloss: { en: 'made later than planned', el: 'έγινε αργότερα από το προγραμματισμένο' },
                    pre: { en: 'Room 305 was ', el: 'Το δωμάτιο 305 ' },
                    post: { en: ' by 50 minutes against the 15:00 check-in time.', el: ' 50 λεπτά σε σχέση με την ώρα check-in των 15:00.' },
                    hint: { en: 'Made later than planned — Room 305 was ___ by 50 minutes.', el: 'Έγινε αργότερα από το προγραμματισμένο — το δωμάτιο 305 ___ 50 λεπτά.' },
                    options: [
                        { word: { en: 'delayed', el: 'καθυστέρησε' }, ok: true },
                        { word: { en: 'upgraded', el: 'αναβαθμίστηκε' }, ok: false, why: { en: 'upgraded means moved to a better room type — but the record shows the same Room 305, only handed over 50 minutes after 15:00.', el: 'το «αναβαθμίστηκε» σημαίνει μεταφέρθηκε σε καλύτερη κατηγορία δωματίου — όμως η εγγραφή δείχνει το ίδιο δωμάτιο 305, που απλώς παραδόθηκε 50 λεπτά μετά τις 15:00.' } },
                        { word: { en: 'cancelled', el: 'ακυρώθηκε' }, ok: false, why: { en: 'cancelled means called off — but the guest did get Room 305; the record shows it handed over at 15:50.', el: 'το «ακυρώθηκε» σημαίνει δεν έγινε τελικά — όμως η επισκέπτρια πήρε το δωμάτιο 305· η εγγραφή δείχνει ότι παραδόθηκε στις 15:50.' } }
                    ]
                }
            },
            // Housekeeping: Room 305's inspection box left blank (narrator, critic).
            inspection_sheet_305: {
                anim: 'mark', anchor: { x: 229, y: 562 }, status: 'danger', order: 3,
                mark: { w: 132, h: 11, rotate: 3, text: { en: 'NOT INSPECTED', el: 'ΧΩΡΙΣ ΕΠΙΘΕΩΡΗΣΗ' }, dx: 223, dy: 43 }, ringOff: { x: 213, y: -2 },
                reading: { en: '305 · no signature', el: '305 · χωρίς υπογραφή' },
                observed: { en: 'inspection box blank', el: 'κενό κουτί επιθεώρησης' },
                expected: { en: 'signed before release', el: 'υπογραφή πριν την παράδοση' },
                judge: {
                    q: { en: 'Room 305 inspected?', el: 'Επιθεωρήθηκε το 305;' },
                    opts: [
                        { label: { en: 'No · box left blank', el: 'Όχι · κενό κουτί' }, ok: true },
                        { label: { en: 'Yes · signed off', el: 'Ναι · υπογράφηκε' }, ok: false, why: { en: '“Yes · signed off” would mean the supervisor checked the room and signed for it — but the box for Room 305 is empty.', el: 'το «Ναι · υπογράφηκε» θα σήμαινε ότι η προϊσταμένη έλεγξε το δωμάτιο και υπέγραψε — όμως το κουτί του 305 είναι άδειο.' } }
                    ]
                },
                note: {
                    term: { en: 'skipped', el: 'παραλείφθηκε' },
                    gloss: { en: 'left out and not done', el: 'αφέθηκε χωρίς να γίνει' },
                    pre: { en: 'The supervisor\'s inspection of Room 305 was ', el: 'Η επιθεώρηση του δωματίου 305 από την προϊσταμένη ' },
                    post: { en: ' on a day with two attendants off sick.', el: ' σε μια μέρα με δύο καμαριέρες σε άδεια ασθενείας.' },
                    hint: { en: 'Left out and not done — the inspection was ___.', el: 'Αφέθηκε χωρίς να γίνει — η επιθεώρηση ___.' },
                    options: [
                        { word: { en: 'skipped', el: 'παραλείφθηκε' }, ok: true },
                        { word: { en: 'completed', el: 'ολοκληρώθηκε' }, ok: false, why: { en: 'completed means finished in full — but the box for Room 305 has no signature and no time.', el: 'το «ολοκληρώθηκε» σημαίνει έγινε ολόκληρη — όμως το κουτί του 305 δεν έχει ούτε υπογραφή ούτε ώρα.' } },
                        { word: { en: 'repeated', el: 'επαναλήφθηκε' }, ok: false, why: { en: 'repeated means done a second time — but the sheet shows no inspection of Room 305 at all, not even once.', el: 'το «επαναλήφθηκε» σημαίνει έγινε δεύτερη φορά — όμως το φύλλο δεν δείχνει καμία επιθεώρηση του 305, ούτε μία φορά.' } }
                    ]
                }
            },
            // F&B: no buffet refill logged after 09:05 (narrator, recorder).
            buffet_refill_log: {
                anim: 'mark', anchor: { x: 986, y: 264 }, status: 'beacon', order: 4,
                mark: { w: 122, h: 24, rotate: 4, text: { en: 'NO REFILL · 85 MIN', el: 'ΚΑΜΙΑ ΑΝΑΠΛ. · 85 ΛΕΠΤΑ' }, dx: 0, dy: -204 }, ringOff: { x: -26, y: 114 },
                reading: { en: 'last refill 09:05', el: 'τελευταία αναπλ. 09:05' },
                observed: { en: 'none 09:05–10:30', el: 'καμία 09:05–10:30' },
                expected: { en: 'every 25 minutes', el: 'κάθε 25 λεπτά' },
                judge: {
                    q: { en: 'Buffet refills after 09:05?', el: 'Αναπληρώσεις μετά τις 09:05;' },
                    opts: [
                        { label: { en: 'None logged', el: 'Καμία καταγραφή' }, ok: true },
                        { label: { en: 'Every 25 minutes', el: 'Κάθε 25 λεπτά' }, ok: false, why: { en: '“Every 25 minutes” would mean the refills went on until closing — but the log stops at 09:05, with 85 minutes of breakfast still to run.', el: 'το «Κάθε 25 λεπτά» θα σήμαινε ότι οι αναπληρώσεις συνεχίστηκαν μέχρι το κλείσιμο — όμως το αρχείο σταματά στις 09:05, με 85 λεπτά πρωινού ακόμη.' } }
                    ]
                },
                note: {
                    term: { en: 'restocked', el: 'ανεφοδιάστηκε' },
                    gloss: { en: 'given new supplies of food', el: 'πήρε νέα αποθέματα φαγητού' },
                    pre: { en: 'After 09:05 the buffet was not ', el: 'Μετά τις 09:05 ο μπουφές δεν ' },
                    post: { en: ' before breakfast closed at 10:30.', el: ' πριν κλείσει το πρωινό στις 10:30.' },
                    hint: { en: 'Given new supplies of food — after 09:05 the buffet was not ___.', el: 'Πήρε νέα αποθέματα φαγητού — μετά τις 09:05 ο μπουφές δεν ___.' },
                    options: [
                        { word: { en: 'restocked', el: 'ανεφοδιάστηκε' }, ok: true },
                        { word: { en: 'reserved', el: 'κρατήθηκε' }, ok: false, why: { en: 'reserved means kept for one guest or group — but the log is about refilling the dishes for every guest at breakfast.', el: 'το «κρατήθηκε» σημαίνει φυλάχτηκε για έναν επισκέπτη ή μια ομάδα — όμως το αρχείο αφορά το γέμισμα των σκευών για όλους τους επισκέπτες του πρωινού.' } },
                        { word: { en: 'cleared', el: 'μαζεύτηκε' }, ok: false, why: { en: 'cleared means taken away at the end of service — but the dishes stayed out, nearly empty, until 10:30.', el: 'το «μαζεύτηκε» σημαίνει αποσύρθηκε στο τέλος του σερβιρίσματος — όμως τα σκεύη έμειναν έξω, σχεδόν άδεια, μέχρι τις 10:30.' } }
                    ]
                }
            },
            // Accounts: Room 350's dinner charged to Room 305 (navigator, critic).
            folio_dinner_charge: {
                anim: 'mark', anchor: { x: 930, y: 560 }, status: 'danger', order: 5,
                mark: { w: 130, h: 11, rotate: -3, text: { en: 'DOCKET: RM 350', el: 'ΔΕΛΤΙΟ: ΔΩΜ. 350' }, dx: -218, dy: -65 }, ringOff: { x: -202, y: 0 },
                reading: { en: '€46.00 · Rm 350', el: '€46,00 · Δωμ. 350' },
                observed: { en: 'docket signed Rm 350', el: 'δελτίο: Δωμ. 350' },
                expected: { en: 'only Room 305 charges', el: 'μόνο χρεώσεις του 305' },
                judge: {
                    q: { en: 'Whose dinner is the €46?', el: 'Ποιανού δείπνο είναι τα €46;' },
                    opts: [
                        { label: { en: 'Room 350 · not hers', el: 'Δωμάτιο 350 · όχι δικό της' }, ok: true },
                        { label: { en: 'Room 305 · hers', el: 'Δωμάτιο 305 · δικό της' }, ok: false, why: { en: '“Room 305 · hers” would mean the guest signed for the dinner herself — but docket #4471 is signed for Room 350.', el: 'το «Δωμάτιο 305 · δικό της» θα σήμαινε ότι η επισκέπτρια υπέγραψε η ίδια για το δείπνο — όμως το δελτίο #4471 είναι υπογεγραμμένο για το δωμάτιο 350.' } }
                    ]
                },
                note: {
                    term: { en: 'transposed', el: 'αντιμετατέθηκαν' },
                    gloss: { en: 'swapped in position', el: 'άλλαξαν θέση μεταξύ τους' },
                    pre: { en: 'The room digits were ', el: 'Τα ψηφία του δωματίου ' },
                    post: { en: ': docket 350 was charged to Room 305.', el: ': το δελτίο του 350 χρεώθηκε στο δωμάτιο 305.' },
                    hint: { en: 'Swapped in position — the digits were ___: 350 became 305.', el: 'Άλλαξαν θέση μεταξύ τους — τα ψηφία ___: το 350 έγινε 305.' },
                    options: [
                        { word: { en: 'transposed', el: 'αντιμετατέθηκαν' }, ok: true },
                        { word: { en: 'rounded', el: 'στρογγυλοποιήθηκαν' }, ok: false, why: { en: 'rounded means changed to a nearby, simpler number — but the amount stayed €46.00; the room number on the docket is what changed.', el: 'το «στρογγυλοποιήθηκαν» σημαίνει άλλαξαν σε έναν κοντινό, απλούστερο αριθμό — όμως το ποσό έμεινε €46,00· αυτό που άλλαξε είναι ο αριθμός δωματίου του δελτίου.' } },
                        { word: { en: 'verified', el: 'επαληθεύτηκαν' }, ok: false, why: { en: 'verified means checked and found correct — but 350 on the docket and 305 on the folio do not match.', el: 'το «επαληθεύτηκαν» σημαίνει ελέγχθηκαν και βρέθηκαν σωστά — όμως το 350 στο δελτίο και το 305 στον λογαριασμό δεν ταιριάζουν.' } }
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
