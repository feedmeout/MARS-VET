/**
 * AR scene config — Tourism · Scenario 01 · Location 0 · "Guest Arrival and Welcome".
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * The FIRST tourism scene. Like the HVAC-06 multi-team-convergence scenes, the scene is an
 * information-gathering / collaborative jigsaw, NOT an equipment fault: a VIP late check-in
 * (Mr. Harrington, 23:15) at a hotel reception. Every role sees one shared central conflict
 * — the PMS shows the VIP's sea-view room UNASSIGNED — plus a role-exclusive slice of the
 * desk (the arrivals log, the passport to verify, the call bell to escalate, the key-card
 * dispenser). No fault is `root`, so EVERY role gets the "share with your team" nudge: the
 * resolution is assembling the four roles' split information (booking notes / check-in
 * protocol / room chart / pre-arrival QA checklist) into one decision.
 *
 * Role split (from the location's roleVisibility):
 *   navigator → pms_room_conflict, arrivals_log_entry, call_bell_unused          (3)
 *   narrator  → pms_room_conflict, passport_verification, keycard_dispenser_ready (3)
 *   recorder  → pms_room_conflict, arrivals_log_entry, keycard_dispenser_ready    (3)
 *   critic    → pms_room_conflict, passport_verification, call_bell_unused       (3)
 *
 * Anim mapping — all the EXISTING `mark` reticle (engine is NOT touched). The hotspots are
 * documents / screens / desk objects to scan & flag — the playbook's designated generic for
 * "physical evidence to flag/analyse." No HVAC physics primitive (heat/electrical/fluid/
 * mechanical/dial) applies to a hotel desk, so `mark` is the correct, non-lazy choice (the
 * same pattern HVAC-06 used for all its documents). Differentiation is by status colour +
 * readout tag:
 *   • pms_room_conflict      → mark · danger  ("ROOM: ??? — UNASSIGNED")
 *   • arrivals_log_entry     → mark · info    ("23:15 HARRINGTON")
 *   • passport_verification  → mark · info    ("VERIFY IDENTITY")
 *   • call_bell_unused       → mark · beacon  ("CALL NIGHT MGR?" — amber harmonises w/ the dome)
 *   • keycard_dispenser_ready→ mark · success ("DISPENSER READY")
 *
 * Anchors derived from the neutral target art (1200×800), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'tourism-01',
        locationId: 'tourism_01_loc1',
        locationIndex: 0,
        targetImg: 'images/scenes/tourism-01_tourism_01_loc1_target.svg',

        // Background-art props the info card must not cover (scene coords,
        // 1200×800). The props are drawn into the SVG, so the placement solver
        // can't see them as DOM — declare them here. The KEYCARD DISPENSER
        // device (around the keycard_dispenser_ready anchor) was the field
        // complaint: the night-manager callout kept landing on it.
        keepClear: [
            { x: 700, y: 400, w: 245, h: 240 }   // key-card dispenser device + status panel
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the clock ticks on, the desk
        // lamp and the dispenser's light glow, the PMS's empty room cell
        // blinks, a marker runs over the log's Harrington entry (the
        // highlight the print leaves out), the dispenser's display reads its
        // state, the unused bell glints, and the passport waits to be checked.
        lively: {
            students: true,
            clocks: [{ x: 890, y: 150, r: 34, color: '#ff6b5a', from: 12 }],
            glows: [
                { x: 110, y: 392, rx: 34, ry: 12, color: '#ffd880', min: 0.15, max: 0.35, period: 4.5 },
                { x: 762, y: 460, rx: 10, color: '#40ff80', min: 0.15, max: 0.6, period: 1.8 }
            ],
            visuals: {
                // The Harrington row's ROOM cell (x 312-350, y 226-244), on the row's own blue.
                pms_room_conflict: {
                    kind: 'screen', x: 312, y: 226, w: 38, h: 18, rx: 2, bg: '#1a2438',
                    lines: [{ text: { en: '???', el: '???' }, size: 11 }]
                },
                // The log's 23:15 HARRINGTON entry (the book at 520, 330).
                arrivals_log_entry: { kind: 'highlight', base: 'hide', items: [{ x: 575, y: 411, w: 108, h: 11 }] },
                // The dispenser's READY line (the dispenser at 740, 420), steady: a state, not an alarm.
                keycard_dispenser_ready: {
                    kind: 'screen', x: 772, y: 452, w: 120, h: 16, rx: 2, bg: '#1a1d20', color: '#40ff80', blink: false,
                    lines: [{ text: { en: 'READY · 0 keys', el: 'READY · 0 κάρτες' }, size: 10 }]
                },
                // On the bell's dome.
                call_bell_unused: {
                    kind: 'glint', points: [{ x: 918, y: 332, s: 7 }, { x: 952, y: 326, s: 6 }, { x: 966, y: 352, s: 7 }]
                },
                // On the passport's cover (centre 419, 403).
                passport_verification: { kind: 'pending', base: 'hide', x: 419, y: 405, r: 12 }
            }
        },

        // `reading` / `observed` / `expected` feed the Inspection Findings band —
        // the value seen + the observed-vs-expected contrast. `judge` is the
        // observation-level question the student answers (the two plausible
        // calls, ANOMALY option first with ok:true; correctness is never shown
        // on screen — the non-anomaly call only triggers a gentle "compare it to
        // the expected value" nudge). `note` is the Finding Builder (ESP language
        // task): a vocab term + gloss, then a professional finding sentence with
        // ONE blank (pre + [option] + post) targeting useful hospitality English
        // NOT printed on the marker; `ok:true` makes the finding true + professional,
        // the others are plausible ESP confusions. Observation-level only; NEVER
        // the cause or the resolution.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the lobby's back wall deep in
        // the card with the window, the sign and the clock standing proud of
        // it, the reception counter in front of it with everything on it, the
        // floor coming forward.
        depth: {
            students: true,
            wall: { y: 620, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor' }],
            parts: [
                { id: 'window', section: 'Night window', z: -420, thick: 8, shadow: true, box: { x: 50, y: 32, w: 140, h: 97 } },
                { id: 'sign', section: '"HOTEL POSEIDON', z: -418, thick: 8, shadow: true, box: { x: 417, y: 77, w: 366, h: 56 } },
                { id: 'clock', section: 'Clock showing 23:15', z: -416, thick: 8, shadow: true, box: { x: 840, y: 100, w: 100, h: 100 } },
                { id: 'counter', section: 'Reception counter', z: -330, thick: 30, shadow: true, box: { x: 0, y: 377, w: 1200, h: 245 } },
                { id: 'seams', section: 'Wood panel seams on front', z: -330, box: { x: 237, y: 406, w: 806, h: 216 } },
                { id: 'monitor', section: 'PMS monitor on counter', z: -330, thick: 16, shadow: true, box: { x: 156, y: 166, w: 248, h: 226 }, clues: ['pms_room_conflict'] },
                { id: 'bell', section: 'Call bell', z: -330, thick: 10, box: { x: 870, y: 297, w: 140, h: 103 }, clues: ['call_bell_unused'] },
                { id: 'lamp', section: 'Small desk lamp', z: -330, thick: 6, box: { x: 83, y: 357, w: 54, h: 55 } },
                { id: 'book', section: 'Arrivals log book', z: -325, box: { x: 497, y: 327, w: 275, h: 146 }, clues: ['arrivals_log_entry'] },
                { id: 'passport', section: 'Passport on counter', z: -325, box: { x: 357, y: 356, w: 123, h: 94 }, clues: ['passport_verification'] },
                { id: 'dispenser', section: 'Keycard dispenser', z: -325, thick: 10, box: { x: 736, y: 416, w: 168, h: 118 }, clues: ['keycard_dispenser_ready'] },
                { id: 'placard', section: 'Guest service placard', z: -325, box: { x: 997, y: 427, w: 146, h: 76 } }
            ]
        },

        visuals: {
            // Shared central conflict (ALL roles): PMS shows the VIP's sea-view room UNASSIGNED.
            // Reticle scans the neutralised monitor; danger tag supplies the alert the SVG no longer paints.
            pms_room_conflict: {
                anim: 'mark', anchor: { x: 280, y: 270 }, status: 'danger', order: 1,
                // tag BELOW the monitor (not above): the top-left corner is where the fault's own
                // callout lands during its beat, so an above-tag would be transiently obscured.
                mark: { w: 118, h: 98, text: { en: 'ROOM: ??? — UNASSIGNED', el: 'ΔΩΜ.: ??? — ΧΩΡΙΣ ΑΝΑΘΕΣΗ' }, dy: 154 }, ringOff: { x: -110, y: -85 },
                reading: { en: 'ROOM: ???', el: 'ROOM: ???' },
                observed: { en: 'no room assigned', el: 'χωρίς δωμάτιο' },
                expected: { en: 'sea-view room #', el: 'δωμάτιο με θέα' },
                judge: {
                    q: { en: 'Is a VIP room allocated?', el: 'Έχει εκχωρηθεί δωμάτιο VIP;' },
                    opts: [
                        { label: { en: 'No room assigned', el: 'Χωρίς δωμάτιο' }, ok: true },
                        { label: { en: 'Room assigned', el: 'Εκχωρήθηκε' }, ok: false, why: { en: '“Room assigned” would mean a room number on the PMS screen — but the room field still shows ???.', el: 'το «Εκχωρήθηκε» θα σήμαινε αριθμό δωματίου στην οθόνη του PMS — όμως το πεδίο δωματίου δείχνει ακόμη ???.' } }
                    ]
                },
                note: {
                    term: { en: 'unallocated', el: 'αδιάθετο' },
                    gloss: { en: 'not yet assigned to anyone', el: 'δεν έχει ακόμη εκχωρηθεί σε κανέναν' },
                    pre: { en: "The PMS shows the VIP's sea-view room still ", el: 'Το PMS δείχνει το δωμάτιο με θέα του VIP ακόμη ' },
                    post: { en: '.', el: '.' },
                    hint: { en: 'No room has been assigned yet — it remains ___.', el: 'Κανένα δωμάτιο δεν έχει εκχωρηθεί ακόμη — παραμένει ___.' },
                    options: [
                        { word: { en: 'unallocated', el: 'αδιάθετο' }, ok: true },
                        { word: { en: 'confirmed', el: 'επιβεβαιωμένο' }, ok: false, why: { en: 'confirmed means checked and settled for the guest — but the PMS shows no room number against the VIP yet.', el: 'το «επιβεβαιωμένο» σημαίνει ελεγμένο και κλεισμένο για τον πελάτη — όμως το PMS δεν δείχνει ακόμη αριθμό δωματίου για τον VIP.' } },
                        { word: { en: 'reserved', el: 'κρατημένο' }, ok: false, why: { en: 'reserved means held for a particular guest — but no room has been put in the VIP’s name; the room field is still empty.', el: 'το «κρατημένο» σημαίνει φυλαγμένο για συγκεκριμένο πελάτη — όμως κανένα δωμάτιο δεν έχει μπει ακόμη στο όνομα του VIP· το πεδίο δωματίου είναι κενό.' } }
                    ]
                }
            },
            // 23:15 Harrington entry in the daily arrivals log (navigator, recorder) — booking is legit.
            // Reticle frames the WHOLE open book (polygon 500..760 × 330..470),
            // not just the left page — the half-book bracket was the field
            // complaint (brackets cutting through the spine).
            arrivals_log_entry: {
                anim: 'mark', anchor: { x: 630, y: 400 }, status: 'info', order: 2,
                mark: { w: 134, h: 74, text: { en: '23:15 HARRINGTON', el: '23:15 HARRINGTON' }, dy: 92 }, ringOff: { x: -65, y: -115 },
                reading: { en: '23:15 · room —', el: '23:15 · δωμ. —' },
                observed: { en: 'logged, no room', el: 'χωρίς δωμάτιο' },
                expected: { en: 'room # in entry', el: 'αριθμός δίπλα' },
                judge: {
                    q: { en: 'Room recorded for the 23:15 arrival?', el: 'Καταγράφηκε δωμάτιο για την άφιξη 23:15;' },
                    opts: [
                        { label: { en: 'Not recorded', el: 'Δεν καταγράφηκε' }, ok: true },
                        { label: { en: 'Recorded', el: 'Καταγράφηκε' }, ok: false, why: { en: '“Recorded” would mean a room number beside the 23:15 entry — but the space next to Harrington’s name is empty.', el: 'το «Καταγράφηκε» θα σήμαινε αριθμό δωματίου δίπλα στην καταχώριση των 23:15 — όμως η θέση δίπλα στο όνομα του Harrington είναι κενή.' } }
                    ]
                },
                note: {
                    term: { en: 'lists', el: 'αναγράφει' },
                    gloss: { en: 'shows as an entry in a record', el: 'εμφανίζει ως καταχώριση σε αρχείο' },
                    pre: { en: 'The arrivals log ', el: 'Το βιβλίο αφίξεων ' },
                    post: { en: ' Harrington at 23:15 with no room beside the name.', el: ' τον Harrington στις 23:15 χωρίς δωμάτιο δίπλα στο όνομα.' },
                    hint: { en: 'It shows the arrival as an entry — the log ___ Harrington.', el: 'Εμφανίζει την άφιξη ως καταχώριση — το βιβλίο ___ τον Harrington.' },
                    options: [
                        { word: { en: 'lists', el: 'αναγράφει' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'omits means leaves out — but Harrington’s name is there in the log at 23:15; only the room is missing.', el: 'το «παραλείπει» σημαίνει αφήνει έξω — όμως το όνομα του Harrington υπάρχει στο βιβλίο στις 23:15· λείπει μόνο το δωμάτιο.' } },
                        { word: { en: 'confirms', el: 'επιβεβαιώνει' }, ok: false, why: { en: 'confirms means checks and makes certain — but the log simply shows the arrival as an entry; it does not check anything.', el: 'το «επιβεβαιώνει» σημαίνει ελέγχει και βεβαιώνει — όμως το βιβλίο απλώς δείχνει την άφιξη ως καταχώριση, δεν ελέγχει τίποτα.' } }
                    ]
                }
            },
            // Guest passport ready for identity verification (recorder, critic).
            passport_verification: {
                anim: 'mark', anchor: { x: 419, y: 403 }, status: 'info', order: 3,
                mark: { w: 63, h: 49, text: { en: 'VERIFY IDENTITY', el: 'ΕΛΕΓΧΟΣ ΤΑΥΤΟΤΗΤΑΣ' }, dy: 86, rotate: -6 }, ringOff: { x: 11, y: -81 },
                reading: { en: 'ID: passport', el: 'ΤΑΥΤ.: διαβατήριο' },
                observed: { en: 'not yet verified', el: 'χωρίς επαλήθευση' },
                expected: { en: 'verify before key', el: 'επαλήθευση πριν το κλειδί' },
                judge: {
                    q: { en: 'Identity verification done?', el: 'Έγινε επαλήθευση ταυτότητας;' },
                    opts: [
                        { label: { en: 'Not verified', el: 'Όχι ακόμη' }, ok: true },
                        { label: { en: 'Verified', el: 'Επαληθεύτηκε' }, ok: false, why: { en: '“Verified” would mean the passport has already been checked — but the check has not been done, and it must come before a key is issued.', el: 'το «Επαληθεύτηκε» θα σήμαινε ότι το διαβατήριο έχει ήδη ελεγχθεί — όμως ο έλεγχος δεν έχει γίνει, και πρέπει να γίνει πριν δοθεί κλειδί.' } }
                    ]
                },
                note: {
                    term: { en: 'pending', el: 'εκκρεμεί' },
                    gloss: { en: 'still to be done, awaiting action', el: 'εκκρεμεί, αναμένει ενέργεια' },
                    pre: { en: "The guest's identity verification is still ", el: 'Η επαλήθευση ταυτότητας του επισκέπτη ' },
                    post: { en: ', required before a key is issued.', el: ', απαιτείται πριν δοθεί κλειδί.' },
                    hint: { en: 'Still to be done before issuing a key — verification is ___.', el: 'Πρέπει να γίνει πριν δοθεί κλειδί — η επαλήθευση ___.' },
                    options: [
                        { word: { en: 'pending', el: 'εκκρεμεί' }, ok: true },
                        { word: { en: 'complete', el: 'ολοκληρωμένη' }, ok: false, why: { en: 'complete means already done — but no check has been made yet, and it must happen before a key is issued.', el: 'το «ολοκληρωμένη» σημαίνει ότι έχει ήδη γίνει — όμως δεν έχει γίνει ακόμη κανένας έλεγχος, και πρέπει να γίνει πριν δοθεί κλειδί.' } },
                        { word: { en: 'waived', el: 'παρακαμφθεί' }, ok: false, why: { en: 'waived means officially dropped as not needed — but verification is still required before a key is issued.', el: 'το «παρακαμφθεί» σημαίνει ότι παραλείφθηκε επίσημα ως περιττή — όμως η επαλήθευση εξακολουθεί να απαιτείται πριν δοθεί κλειδί.' } }
                    ]
                }
            },
            // Key-card dispenser active and ready (recorder) — green-LED confirmation.
            keycard_dispenser_ready: {
                anim: 'mark', anchor: { x: 820, y: 475 }, status: 'success', order: 4,
                mark: { w: 84, h: 59, text: { en: 'DISPENSER READY', el: 'ΔΙΑΝΟΜΕΑΣ ΕΤΟΙΜΟΣ' }, dy: 112 }, ringOff: { x: 0, y: -133 },
                reading: { en: 'READY · 0 keys', el: 'READY · 0 κάρτες' },
                observed: { en: '0 keys encoded', el: '0 κάρτες' },
                expected: { en: '1 key for arrival', el: '1 κάρτα για άφιξη' },
                judge: {
                    q: { en: 'Key card ready for the guest?', el: 'Έτοιμη κάρτα για τον επισκέπτη;' },
                    opts: [
                        { label: { en: 'No key encoded', el: 'Καμία κάρτα' }, ok: true },
                        { label: { en: 'Key ready', el: 'Έτοιμη κάρτα' }, ok: false, why: { en: '“Key ready” would mean a card encoded for the guest — but the dispenser shows 0 keys encoded.', el: 'το «Έτοιμη κάρτα» θα σήμαινε κάρτα κωδικοποιημένη για τον πελάτη — όμως ο διανομέας δείχνει 0 κάρτες.' } }
                    ]
                },
                note: {
                    term: { en: 'issued', el: 'εκδοθεί' },
                    gloss: { en: 'given out or produced for use', el: 'δοθεί ή παραχθεί για χρήση' },
                    pre: { en: 'The dispenser is online, but no key card has been ', el: 'Ο διανομέας είναι ενεργός, αλλά καμία κάρτα δεν έχει ' },
                    post: { en: ' for the guest yet.', el: ' για τον επισκέπτη ακόμη.' },
                    hint: { en: 'No card has been produced for use yet — none has been ___.', el: 'Καμία κάρτα δεν έχει παραχθεί ακόμη — καμία δεν έχει ___.' },
                    options: [
                        { word: { en: 'issued', el: 'εκδοθεί' }, ok: true },
                        { word: { en: 'returned', el: 'επιστραφεί' }, ok: false, why: { en: 'returned means handed back at the desk — but the guest has not had a card yet, so there is nothing to hand back.', el: 'το «επιστραφεί» σημαίνει ότι παραδόθηκε πίσω στη ρεσεψιόν — όμως ο πελάτης δεν έχει πάρει ακόμη κάρτα, άρα δεν υπάρχει τίποτα να δώσει πίσω.' } },
                        { word: { en: 'duplicated', el: 'αντιγραφεί' }, ok: false, why: { en: 'duplicated means copied from a card that already exists — but no first card has been produced for the guest.', el: 'το «αντιγραφεί» σημαίνει ότι φτιάχτηκε αντίγραφο από κάρτα που ήδη υπάρχει — όμως δεν έχει φτιαχτεί ούτε η πρώτη κάρτα για τον πελάτη.' } }
                    ]
                }
            },
            // Night-manager call bell (navigator, critic) — the escalation decision point.
            call_bell_unused: {
                anim: 'mark', anchor: { x: 940, y: 349 }, status: 'beacon', order: 5,
                mark: { w: 72, h: 54, text: { en: 'CALL NIGHT MGR?', el: 'ΚΛΗΣΗ ΥΠΕΥΘ. ΝΥΧΤΑΣ;' }, dx: -90, dy: -100 }, ringOff: { x: 95, y: -14 },
                reading: { en: 'BELL: idle', el: 'ΚΟΥΔΟΥΝΙ: αδρανές' },
                observed: { en: 'not yet used', el: 'αχρησιμοποίητο' },
                expected: { en: 'ring to escalate', el: 'χτύπα για κλιμάκωση' },
                judge: {
                    q: { en: 'Night manager escalation?', el: 'Κλιμάκωση στον υπεύθυνο;' },
                    opts: [
                        { label: { en: 'Not escalated', el: 'Καμία κλιμάκωση' }, ok: true },
                        { label: { en: 'Escalated', el: 'Έγινε' }, ok: false, why: { en: '“Escalated” would mean the night manager has been called — but the call bell sits unused on the desk.', el: 'το «Έγινε» θα σήμαινε ότι ειδοποιήθηκε ο υπεύθυνος νύχτας — όμως το κουδούνι στη ρεσεψιόν δεν έχει χρησιμοποιηθεί.' } }
                    ]
                },
                note: {
                    term: { en: 'raised', el: 'τεθεί' },
                    gloss: { en: 'brought up or reported to someone in charge', el: 'τεθεί υπόψη κάποιου υπεύθυνου' },
                    pre: { en: 'The matter has not yet been ', el: 'Το ζήτημα δεν έχει ακόμη ' },
                    post: { en: ' with the night manager — the call bell sits idle.', el: ' υπόψη του υπεύθυνου νύχτας — το κουδούνι παραμένει αδρανές.' },
                    hint: { en: "Not yet brought to the manager's attention — the matter has not been ___.", el: 'Δεν τέθηκε υπόψη του υπεύθυνου — το ζήτημα δεν έχει ___.' },
                    options: [
                        { word: { en: 'raised', el: 'τεθεί' }, ok: true },
                        { word: { en: 'resolved', el: 'επιλυθεί' }, ok: false, why: { en: 'resolved means sorted out for good — but the VIP still has no room; the problem is open and nobody senior knows yet.', el: 'το «επιλυθεί» σημαίνει ότι λύθηκε οριστικά — όμως ο VIP δεν έχει ακόμη δωμάτιο· το θέμα είναι ανοιχτό και κανένας υπεύθυνος δεν το ξέρει ακόμη.' } },
                        { word: { en: 'dismissed', el: 'απορριφθεί' }, ok: false, why: { en: 'dismissed means considered and turned down — but the night manager has not heard about the matter at all.', el: 'το «απορριφθεί» σημαίνει ότι εξετάστηκε και δεν έγινε δεκτό — όμως ο υπεύθυνος νύχτας δεν έχει ακούσει καθόλου για το θέμα.' } }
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
