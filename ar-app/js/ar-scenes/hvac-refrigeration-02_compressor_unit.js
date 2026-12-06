/**
 * AR scene config — HVAC & Refrigeration · Scenario 02 · Location 1 · Compressor / Machinery Room.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Location 1 is the ROOT-CAUSE location for Scenario 02: the freezer (Location 0) failed
 * because the compressor here seized. The causal chain the learner assembles:
 * skipped maintenance → low oil → compressor runs hot & pulls overcurrent → burnt
 * contactor + E07 overload trip at 00:23 → compressor stops (0 A).
 *
 * `low_oil_sight_glass` is flagged `root` (the underlying cause) and shown to the
 * recorder + critic. Role jigsaw is taken from each hotspot's roleVisibility.
 *
 * Anchors derived from the neutral target art (1200×800), not the data's sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-02',
        locationId: 'compressor_unit',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-02_compressor_unit_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The labelled compressor tank is the inspected equipment, not a prop.
        keepClear: [
            { x: 168, y: 318, w: 148, h: 158 },  // gauge + display instrument cluster (left)
            { x: 548, y: 262, w: 202, h: 150 },  // motor with oil sight glass
            { x: 808, y: 320, w: 206, h: 222 },  // ELECTRICAL PANEL (breakers/contactors)
            { x: 993, y: 333, w: 170, h: 160 },  // MAINTENANCE LOG card
            { x: 720, y: 540, w: 52, h: 66 }     // DO NOT OPERATE lockout tag (signage)
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the control panel's display
        // shows its fault code, an OVERDUE stamp lands on the log. The
        // stopped compressor stays still: its ammeter is printed at 0.
        lively: {
            students: true,
            visuals: {
                // The control panel's display (180, 330, 120 x 50), dark on the print.
                error_code_e07: {
                    kind: 'screen', base: 'hide', x: 180, y: 330, w: 120, h: 50, rx: 1,
                    lines: [{ text: { en: 'E07', el: 'E07' }, size: 20 }, { text: { en: '00:23', el: '00:23' }, size: 13 }]
                },
                // On the log's ruled body (996-1156 x 360-480), under its header; the text is the clue's tag.
                maintenance_log_overdue: { kind: 'stamp', base: 'hide', x: 1076, y: 424, w: 140, h: 46, rotate: -8 }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others
        // are plausible ESP confusions. Observation-level only — NEVER the
        // cause/diagnosis (each finding reports what is seen at ITS OWN clue, not the
        // chain that links them).
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the plant room's wall deep in
        // the card with its panels and log standing proud of it, the lines
        // coming forward to the oil separator, the compressor on the floor.
        depth: {
            students: true,
            wall: { y: 680, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor' }],
            parts: [
                { id: 'conduit', section: 'Conduit / pipes', z: -396, thick: 12, shadow: true, box: { x: 0, y: 158, w: 1200, h: 54 } },
                { id: 'electrical', section: 'Electrical panel', z: -394, thick: 24, shadow: true, box: { x: 806, y: 316, w: 208, h: 228 }, clues: ['burnt_contactor'] },
                { id: 'control', section: 'Control panel', z: -390, thick: 22, shadow: true, box: { x: 166, y: 316, w: 148, h: 168 }, clues: ['error_code_e07'] },
                { id: 'log', section: 'Maintenance log', z: -386, shadow: true, box: { x: 992, y: 336, w: 168, h: 148 }, clues: ['maintenance_log_overdue'] },
                { id: 'lines', section: 'Refrigerant lines dropping', z: -330, thick: 10, shadow: true, box: { x: 523, y: 151, w: 163, h: 168 } },
                { id: 'separator', section: 'Oil-separator / motor assembly', z: -300, thick: 40, shadow: true, box: { x: 531, y: 278, w: 246, h: 160 }, clues: ['low_oil_sight_glass'] },
                { id: 'compressor', section: 'Main compressor', base: 702, thick: 56, shadow: true, box: { x: 375, y: 506, w: 420, h: 198 }, clues: ['silent_compressor'] },
                { id: 'tag', section: 'Lockout tag', base: 702, box: { x: 717, y: 518, w: 56, h: 95 } }
            ]
        },

        visuals: {
            // Compressor silent / 0 A — the headline symptom everyone records.
            silent_compressor: {
                anim: 'mark', anchor: { x: 585, y: 606 }, status: 'danger', order: 1,
                mark: { w: 212, h: 100, text: { en: '0 A · STOPPED', el: '0 A · ΣΕ ΣΤΑΣΗ' }, dy: 150 }, ringOff: { x: 0, y: -130 },
                reading: { en: '0 A · stopped', el: '0 A · σταματημένος' },
                observed: { en: 'drawing 0 A', el: 'τραβά 0 A' },
                expected: { en: 'running under load', el: 'σε λειτουργία υπό φορτίο' },
                judge: {
                    q: { en: 'Compressor running?', el: 'Λειτουργεί ο συμπιεστής;' },
                    opts: [
                        { label: { en: 'Stopped', el: 'Σταματημένος' }, ok: true },
                        { label: { en: 'Running', el: 'Λειτουργεί' }, ok: false, why: { en: '“Running” would mean the compressor draws current under load — but it is drawing 0 A.', el: 'το «Λειτουργεί» θα σήμαινε ότι ο συμπιεστής τραβά ρεύμα υπό φορτίο — όμως τραβά 0 A.' } }
                    ]
                },
                note: {
                    term: { en: 'inert', el: 'αδρανής' },
                    gloss: { en: 'not active, doing nothing', el: 'ανενεργός, δεν κάνει τίποτα' },
                    pre: { en: 'The compressor is drawing 0 A and sits completely ', el: 'Ο συμπιεστής τραβά 0 A και είναι εντελώς ' },
                    post: { en: '.', el: '.' },
                    hint: { en: 'Drawing no current, doing nothing — the compressor is ___.', el: 'Δεν τραβά ρεύμα, δεν κάνει τίποτα — ο συμπιεστής είναι ___.' },
                    options: [
                        { word: { en: 'inert', el: 'αδρανής' }, ok: true },
                        { word: { en: 'energised', el: 'υπό τάση' }, ok: false, why: { en: 'energised means live and powered up — but the compressor is drawing 0 A and sits completely still.', el: 'το «υπό τάση» σημαίνει ζωντανός και τροφοδοτημένος — όμως αυτός ο συμπιεστής τραβά 0 A και είναι εντελώς ακίνητος.' } },
                        { word: { en: 'loaded', el: 'υπό φορτίο' }, ok: false, why: { en: 'loaded means working under load — but the compressor is drawing no current and doing nothing.', el: 'το «υπό φορτίο» σημαίνει δουλεύει υπό φορτίο — όμως αυτός ο συμπιεστής δεν τραβά ρεύμα και δεν κάνει τίποτα.' } }
                    ]
                }
            },
            // Control-panel overload error E07 at 00:23.
            error_code_e07: {
                anim: 'mark', anchor: { x: 240, y: 355 }, status: 'danger', order: 2,
                mark: { w: 64, h: 29, text: { en: 'E07 · 00:23', el: 'E07 · 00:23' }, dy: 0 }, ringOff: { x: 110, y: 0 },
                reading: { en: 'E07 · 00:23', el: 'E07 · 00:23' },
                observed: { en: 'overload trip logged', el: 'καταγρ. πτώση υπερφόρτισης' },
                expected: { en: 'no fault code', el: 'χωρίς κωδικό βλάβης' },
                judge: {
                    q: { en: 'Control panel status?', el: 'Κατάσταση πίνακα ελέγχου;' },
                    opts: [
                        { label: { en: 'Fault E07', el: 'Σφάλμα E07' }, ok: true },
                        { label: { en: 'Clear', el: 'Καθαρό' }, ok: false, why: { en: '“Clear” would mean no fault code on the display — but the panel shows E07, logged at 00:23.', el: 'το «Καθαρό» θα σήμαινε οθόνη χωρίς κωδικό βλάβης — όμως ο πίνακας δείχνει E07 από τις 00:23.' } }
                    ]
                },
                note: {
                    term: { en: 'registered', el: 'κατέγραψε' },
                    gloss: { en: 'recorded and showed on the display', el: 'κατέγραψε κι εμφάνισε στην οθόνη' },
                    pre: { en: 'The control panel ', el: 'Ο πίνακας ελέγχου ' },
                    post: { en: ' fault code E07 at 00:23.', el: ' τον κωδικό βλάβης E07 στις 00:23.' },
                    hint: { en: 'The panel recorded the code on its display — it ___ E07.', el: 'Ο πίνακας κατέγραψε τον κωδικό στην οθόνη — ___ τον E07.' },
                    options: [
                        { word: { en: 'registered', el: 'κατέγραψε' }, ok: true },
                        { word: { en: 'cleared', el: 'εκκαθάρισε' }, ok: false, why: { en: 'to clear a code is to remove it from the display — but the panel is still showing E07 at 00:23.', el: 'το «εκκαθάρισε» σημαίνει αφαίρεσε τον κωδικό από την οθόνη — όμως ο πίνακας εξακολουθεί να δείχνει τον E07 στις 00:23.' } },
                        { word: { en: 'ignored', el: 'αγνόησε' }, ok: false, why: { en: 'to ignore is to take no notice — but the panel did record the fault and put E07 on its display.', el: 'το «αγνόησε» σημαίνει δεν έδωσε σημασία — όμως ο πίνακας όντως σημείωσε τη βλάβη κι εμφάνισε τον E07 στην οθόνη.' } }
                    ]
                }
            },
            // Burnt contactor K2 — arcing / overcurrent damage → electrical (flickering arcs).
            burnt_contactor: {
                // Tight on contactor K2 (64x94 component) - the old square spilled onto K1.
                anim: 'electrical', anchor: { x: 938, y: 417 }, status: 'danger', order: 3,
                mark: { w: 36, h: 51, text: { en: 'K2 BURNT', el: 'K2 ΚΑΜΕΝΟ' }, dy: -104 }, ringOff: { x: -82, y: -123 },
                reading: { en: 'K2 burnt', el: 'K2 καμένο' },
                observed: { en: 'contacts charred', el: 'απανθρακωμένες επαφές' },
                expected: { en: 'clean contacts', el: 'καθαρές επαφές' },
                judge: {
                    q: { en: 'Contactor K2?', el: 'Ρελέ ισχύος K2;' },
                    opts: [
                        { label: { en: 'Burnt', el: 'Καμένο' }, ok: true },
                        { label: { en: 'Intact', el: 'Ακέραιο' }, ok: false, why: { en: '“Intact” would mean clean, undamaged contacts — but the K2 contacts are charred black.', el: 'το «Ακέραιο» θα σήμαινε καθαρές επαφές χωρίς ζημιά — όμως οι επαφές του K2 είναι απανθρακωμένες.' } }
                    ]
                },
                note: {
                    term: { en: 'scorched', el: 'καψαλισμένες' },
                    gloss: { en: 'surface-burnt and blackened by heat', el: 'καμένες επιφανειακά και μαυρισμένες από τη θερμότητα' },
                    pre: { en: "The K2 contactor's contacts are badly ", el: 'Οι επαφές του ρελέ K2 είναι σοβαρά ' },
                    post: { en: ' and blackened.', el: ' και μαυρισμένες.' },
                    hint: { en: 'Burnt and blackened by heat — the contacts are ___.', el: 'Καμένες και μαυρισμένες από τη θερμότητα — οι επαφές είναι ___.' },
                    options: [
                        { word: { en: 'scorched', el: 'καψαλισμένες' }, ok: true },
                        { word: { en: 'polished', el: 'γυαλισμένες' }, ok: false, why: { en: 'polished means cleaned to a bright shine — but the contacts are burnt and blackened by heat.', el: 'το «γυαλισμένες» σημαίνει καθαρισμένες ώσπου να λάμπουν — όμως αυτές οι επαφές είναι καμένες και μαυρισμένες από τη θερμότητα.' } },
                        { word: { en: 'intact', el: 'ακέραιες' }, ok: false, why: { en: 'intact means whole and undamaged — but the contacts are badly burnt and blackened.', el: 'το «ακέραιες» σημαίνει ολόκληρες κι άθικτες — όμως αυτές οι επαφές είναι σοβαρά καμένες και μαυρισμένες.' } }
                    ]
                }
            },
            // Low oil in the sight glass — the ROOT cause → leak (oil dripping into a pool).
            low_oil_sight_glass: {
                anim: 'leak', anchor: { x: 660, y: 304 }, status: 'beacon', order: 4, root: true,
                mark: { r: 40, text: { en: 'OIL LOW', el: 'ΛΑΔΙ ΧΑΜΗΛΟ' }, dy: -58, fall: 72, dir: 1 }, ringOff: { x: -86, y: -70 },
                reading: { en: 'OIL low', el: 'ΛΑΔΙ χαμηλό' },
                observed: { en: 'below sight glass', el: 'κάτω από το δείκτη' },
                expected: { en: 'oil at the mark', el: 'λάδι στη στάθμη' },
                judge: {
                    q: { en: 'Compressor oil level?', el: 'Στάθμη λαδιού συμπιεστή;' },
                    opts: [
                        { label: { en: 'Low', el: 'Χαμηλή' }, ok: true },
                        { label: { en: 'Normal', el: 'Κανονική' }, ok: false, why: { en: '“Normal” would mean oil up to the mark on the sight glass — but the level sits below it.', el: 'το «Κανονική» θα σήμαινε λάδι μέχρι τη γραμμή στον δείκτη στάθμης — όμως η στάθμη είναι κάτω από αυτήν.' } }
                    ]
                },
                note: {
                    term: { en: 'depleted', el: 'εξαντλημένο' },
                    gloss: { en: 'run down to a low level', el: 'έχει μειωθεί σε χαμηλό επίπεδο' },
                    pre: { en: 'The compressor oil is ', el: 'Το λάδι του συμπιεστή είναι ' },
                    post: { en: ', sitting below the sight-glass mark.', el: ', κάτω από τον δείκτη στάθμης.' },
                    hint: { en: 'Run down to a low level — the oil is ___.', el: 'Έχει μειωθεί σε χαμηλό επίπεδο — το λάδι είναι ___.' },
                    options: [
                        { word: { en: 'depleted', el: 'εξαντλημένο' }, ok: true },
                        { word: { en: 'replenished', el: 'αναπληρωμένο' }, ok: false, why: { en: 'replenished means topped back up to full — but the oil is sitting below the sight-glass mark.', el: 'το «αναπληρωμένο» σημαίνει ξαναγέμισε ως πάνω — όμως το λάδι βρίσκεται κάτω από τον δείκτη στάθμης.' } },
                        { word: { en: 'overfilled', el: 'υπερπλήρες' }, ok: false, why: { en: 'overfilled means above the maximum level — but the oil is below the mark, not above it.', el: 'το «υπερπλήρες» σημαίνει πάνω από τη μέγιστη στάθμη — όμως το λάδι είναι κάτω από τον δείκτη, όχι πάνω.' } }
                    ]
                }
            },
            // Maintenance log — last service 14 months ago, oil change never done.
            maintenance_log_overdue: {
                anim: 'mark', anchor: { x: 1076, y: 410 }, status: 'info', order: 5,
                mark: { w: 84, h: 74, text: { en: 'OVERDUE · 14 MO', el: 'ΕΚΠΡΟΘΕΣΜΟ · 14 Μ.' }, dx: 20, dy: 96 }, ringOff: { x: 0, y: -118 },
                reading: { en: 'OVERDUE 14 mo', el: 'ΕΚΠΡΟΘΕΣΜΟ 14 μ.' },
                observed: { en: 'last service +14 mo', el: 'τελ. σέρβις +14 μ.' },
                expected: { en: 'on schedule', el: 'στην ώρα του' },
                judge: {
                    q: { en: 'Maintenance log?', el: 'Αρχείο συντήρησης;' },
                    opts: [
                        { label: { en: 'Overdue', el: 'Εκπρόθεσμο' }, ok: true },
                        { label: { en: 'Current', el: 'Ενημερωμένο' }, ok: false, why: { en: '“Current” would mean maintenance on schedule — but the last service was 14 months ago.', el: 'το «Ενημερωμένο» θα σήμαινε συντήρηση στην ώρα της — όμως το τελευταίο σέρβις έγινε πριν από 14 μήνες.' } }
                    ]
                },
                note: {
                    term: { en: 'neglected', el: 'παραμεληθεί' },
                    gloss: { en: 'left undone, not attended to', el: 'έμεινε αναξιοποίητη, χωρίς φροντίδα' },
                    pre: { en: 'Scheduled maintenance has been ', el: 'Η προγραμματισμένη συντήρηση έχει ' },
                    post: { en: ', last carried out 14 months ago.', el: ', με τελευταίο σέρβις πριν 14 μήνες.' },
                    hint: { en: 'Left undone and not attended to — maintenance has been ___.', el: 'Έμεινε αναξιοποίητη, χωρίς φροντίδα — η συντήρηση έχει ___.' },
                    options: [
                        { word: { en: 'neglected', el: 'παραμεληθεί' }, ok: true },
                        { word: { en: 'performed', el: 'εκτελεστεί' }, ok: false, why: { en: 'performed means carried out as scheduled — but maintenance was last done 14 months ago, left undone since.', el: 'το «εκτελεστεί» σημαίνει έγινε όπως προγραμματίστηκε — όμως η συντήρηση έγινε τελευταία πριν 14 μήνες, έκτοτε παραμελημένη.' } },
                        { word: { en: 'logged', el: 'καταγραφεί' }, ok: false, why: { en: 'logged means recorded in the book — but the issue here is the work was left undone, not whether it was written down.', el: 'το «καταγραφεί» σημαίνει σημειώθηκε στο αρχείο — όμως το θέμα εδώ είναι ότι η δουλειά έμεινε αναξιοποίητη, όχι αν γράφτηκε.' } }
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
