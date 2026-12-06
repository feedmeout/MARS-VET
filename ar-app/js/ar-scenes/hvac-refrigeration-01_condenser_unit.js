/**
 * AR scene config — HVAC & Refrigeration · Week 1 · Location 2 · Condenser Unit (Exterior).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Role jigsaw (from the location's hotspot.roleVisibility): every role sees the dirty
 * coils + elevated pressure (the shared core); the recorder/critic also see the blocked
 * intake, navigator/narrator get the laboured compressor, and only the critic checks
 * the overdue service record. No single fault is flagged `root`, so every role gets the
 * "share with your team" nudge — the collaboration here is assembling the split details.
 *
 * Anchors are read from the neutral target art (NOT the data's stale sceneX/Y).
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-01',
        locationId: 'condenser_unit',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-01_condenser_unit_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800):
        // discrete devices/memos a role that doesn't own the fault can't otherwise
        // see. The condenser grille itself is the inspected equipment, not a prop.
        keepClear: [
            { x: 805, y: 512, w: 116, h: 142 },  // high-pressure gauge dial
            { x: 125, y: 600, w: 212, h: 138 },  // compressor unit (lower-left)
            { x: 933, y: 672, w: 186, h: 88 }    // SERVICE RECORD card
        ],

        // Lively clues (js/ar-lively.js): the camera demo's prototype, opened
        // to students with every station on the owner's go-ahead of 28
        // November 2026 (seam LIVELY-ALL). Moving parts drawn over the card
        // art, lined up with it (scene coords, read from the _target.svg): the
        // fan spins, the dial's needle swings to 22 bar, dust settles on the
        // coil fins, leaves and dirt cling to the intake grille, the
        // compressor judders and an OVERDUE stamp lands on the service
        // record. Each shows its own clue's label, nothing more.
        lively: {
            students: true,
            fans: [{ x: 600, y: 292, r: 88 }],
            visuals: {
                // The dial's face patch covers the printed needle and the two
                // numerals inside the scale band ("15", "bar"); 0-30 bar over
                // 270 degrees from bottom left, as printed.
                elevated_high_pressure: {
                    kind: 'dial', x: 860, y: 565, cover: 28, needle: 26,
                    min: 0, max: 30, start: 135, sweep: 270, from: 16, value: 22,
                    labels: [{ text: '15', x: 860, y: 551 }, { text: 'bar', x: 860, y: 581, fill: '#555', bold: true }]
                },
                // The fins (x 486-799, y 494-690).
                dirty_condenser_coils: { kind: 'dust', x: 486, y: 494, w: 313, h: 196, n: 56, seed: 7, base: 'hide' },
                // The intake grille (260-480 x 680-728); air comes up from the ground.
                blocked_air_intake: { kind: 'debris', x: 260, y: 680, w: 220, h: 48, leaves: 9, seed: 3, base: 'hide', extent: { w: 125, h: 60 } },
                // The compressor drum (158-306 x 646-710).
                laboured_compressor: { kind: 'strain', x: 158, y: 646, w: 148, h: 64, rx: 20, base: 'hide' },
                // On the record's body, under its header; the text is the clue's tag.
                service_history_gap: { kind: 'stamp', x: 1030, y: 720, w: 150, h: 44, rotate: -8, base: 'hide' }
            }
        },

        // `reading` / `observed` / `expected` feed the Inspection Findings band
        // (the value seen + the observed-vs-expected contrast); `judge` is the
        // observation-level question the student answers (two plausible calls,
        // ANOMALY option first with ok:true; correctness is never shown — the
        // non-anomaly call only triggers a gentle "compare it to the expected
        // value" nudge). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed
        // on the marker; `ok:true` makes the finding true + professional, the
        // others are plausible ESP confusions. Observation-level only; NEVER the
        // cause/diagnosis.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the sky and the far buildings
        // deep in the card, the pad coming forward, the condenser standing
        // on it with the compressor, the intake and the placard just in front.
        depth: {
            students: true,
            wall: { y: 500, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Ground / pad' }, { section: 'Pad seams' }],
            parts: [
                { id: 'unit', section: 'Large condenser unit', base: 750, thick: 60, box: { x: 116, y: 376, w: 968, h: 376 } },
                { id: 'fan', section: 'Top-discharge condenser fan', base: 750, box: { x: 466, y: 191, w: 268, h: 202 } },
                { id: 'coil', section: 'Coil face', base: 750, box: { x: 436, y: 446, w: 432, h: 276 }, clues: ['dirty_condenser_coils'] },
                { id: 'gauge', section: 'High-pressure gauge cluster', base: 750, box: { x: 797, y: 507, w: 126, h: 136 }, clues: ['elevated_high_pressure'] },
                { id: 'valves', section: 'Refrigerant service valves', base: 750, box: { x: 1007, y: 489, w: 66, h: 86 } },
                { id: 'placard', section: 'Service history placard', base: 762, box: { x: 937, y: 667, w: 186, h: 86 }, clues: ['service_history_gap'] },
                { id: 'compressor', section: 'Compressor hump on left', base: 776, thick: 30, box: { x: 144, y: 617, w: 179, h: 112 }, clues: ['laboured_compressor'] },
                { id: 'intake', section: 'Bottom air intake', base: 776, box: { x: 257, y: 677, w: 226, h: 54 }, clues: ['blocked_air_intake'] }
            ]
        },

        visuals: {
            // Elevated high-pressure gauge — readout on the cluster's lower panel so the
            // analog dial face and needle stay visible (it used to cover the dial).
            elevated_high_pressure: {
                anim: 'gauge', anchor: { x: 860, y: 622 }, status: 'danger', order: 1,
                // The readout climbs from 21, not from the normal band: a frame caught
                // at the start read "16 bar" beside "NORMAL 16–18 bar", and the report's
                // pressure blank (22 ±1) marked that wrong (re-test 3 Dec, R11). Every
                // frame now shows 21 or 22. The dial's needle still swings up from 16.
                readout: { from: 21, to: 22, unit: ' bar', decimals: 0, chip: 'NORMAL<br>16–18 bar' },
                // Ring above-right of the gauge cluster: the old below-the-readout spot
                // sat in the report-CTA band, so fit()-time deconfliction lifted it onto
                // the dial. A ring is a FIXED 40px box (±58/±64 scene units on Pixel-7/
                // iPhone-SE), so the spot must ALSO clear the dial keep-clear and the
                // phone-scale '22 bar' readout row, or the cascade returns on phones.
                ringOff: { x: 140, y: -167 },
                reading: { en: '22 bar', el: '22 bar' },
                observed: { en: '22 bar now', el: '22 bar τώρα' },
                expected: { en: '16–18 bar normal', el: 'φυσιολ. 16–18 bar' },
                judge: {
                    q: { en: 'High-pressure reading?', el: 'Ένδειξη υψηλής πίεσης;' },
                    opts: [
                        { label: { en: 'Above normal', el: 'Πάνω από το όριο' }, ok: true },
                        { label: { en: 'Normal', el: 'Φυσιολογική' }, ok: false, why: { en: '“Normal” would mean a reading inside 16–18 bar — but the high-side gauge shows 22 bar.', el: 'το «Φυσιολογική» θα σήμαινε ένδειξη μέσα στα 16–18 bar — όμως το μανόμετρο υψηλής δείχνει 22 bar.' } }
                    ]
                },
                note: {
                    term: { en: 'climbed', el: 'ανέβει' },
                    gloss: { en: 'risen to a higher level', el: 'έχει ανέβει σε υψηλότερο επίπεδο' },
                    pre: { en: 'The high-side pressure has ', el: 'Η πίεση υψηλής έχει ' },
                    post: { en: ' to 22 bar, above the 16–18 bar normal range.', el: ' στα 22 bar, πάνω από τα φυσιολογικά 16–18 bar.' },
                    hint: { en: '22 bar is higher than 16–18 — the pressure has ___.', el: 'Τα 22 bar είναι πάνω από τα 16–18 — η πίεση έχει ___.' },
                    options: [
                        { word: { en: 'climbed', el: 'ανέβει' }, ok: true },
                        { word: { en: 'dropped', el: 'πέσει' }, ok: false, why: { en: 'to drop is to fall to a lower level — but 22 bar is above the 16–18 bar range, not below it.', el: 'το «πέσει» σημαίνει κατεβαίνει σε χαμηλότερο επίπεδο — όμως τα 22 bar είναι πάνω από τα 16–18 bar, όχι κάτω.' } },
                        { word: { en: 'settled', el: 'σταθεροποιηθεί' }, ok: false, why: { en: 'to settle is to come to rest within range — but the reading has gone past the normal limit.', el: 'το «σταθεροποιηθεί» σημαίνει ηρεμεί εντός ορίων — όμως η ένδειξη έχει ξεπεράσει το φυσιολογικό όριο.' } }
                    ]
                }
            },
            // Dirty condenser coils — region mark on the central fin field (the full face
            // would bracket the gauge cluster too; a region read is intentional here).
            dirty_condenser_coils: {
                anim: 'mark', anchor: { x: 650, y: 580 }, status: 'beacon', order: 2,
                mark: { w: 214, h: 134 }, ringOff: { x: 0, y: -158 },
                reading: { en: 'FINS fouled', el: 'ΠΤΕΡΥΓΙΑ βρώμικα' },
                observed: { en: 'coil fins dirty', el: 'βρώμικα πτερύγια' },
                expected: { en: 'clean fins', el: 'καθαρά πτερύγια' },
                judge: {
                    q: { en: 'Condition of the condenser coils?', el: 'Κατάσταση πτερυγίων συμπυκνωτή;' },
                    opts: [
                        { label: { en: 'Fouled', el: 'Βρώμικα' }, ok: true },
                        { label: { en: 'Clean', el: 'Καθαρά' }, ok: false, why: { en: '“Clean” would mean open fins that air passes through freely — but the fins are coated with dirt and debris.', el: 'το «Καθαρά» θα σήμαινε ανοιχτά πτερύγια όπου ο αέρας περνά ελεύθερα — όμως τα πτερύγια είναι γεμάτα σκόνη και ακαθαρσίες.' } }
                    ]
                },
                note: {
                    term: { en: 'clogged', el: 'βουλωμένα' },
                    gloss: { en: 'blocked up with built-up dirt', el: 'φραγμένα από συσσωρευμένη βρωμιά' },
                    pre: { en: 'The condenser fins are ', el: 'Τα πτερύγια του συμπυκνωτή είναι ' },
                    post: { en: ' with dirt and debris.', el: ' με σκόνη και ακαθαρσίες.' },
                    hint: { en: 'Dirt has built up until the fins are blocked — they are ___.', el: 'Η σκόνη μαζεύτηκε ώσπου τα πτερύγια φράχτηκαν — είναι ___.' },
                    options: [
                        { word: { en: 'clogged', el: 'βουλωμένα' }, ok: true },
                        { word: { en: 'polished', el: 'γυαλισμένα' }, ok: false, why: { en: 'polished means cleaned to a shine — but the fins are covered in dirt and debris, not clean.', el: 'το «γυαλισμένα» σημαίνει καθαρισμένα ώσπου να λάμπουν — όμως αυτά τα πτερύγια είναι γεμάτα σκόνη και ακαθαρσίες, όχι καθαρά.' } },
                        { word: { en: 'ventilated', el: 'αεριζόμενα' }, ok: false, why: { en: 'ventilated means air passes through freely — but dirt has built up and blocked the fins.', el: 'το «αεριζόμενα» σημαίνει ότι ο αέρας περνά ελεύθερα — όμως η σκόνη μαζεύτηκε και φράζει αυτά τα πτερύγια.' } }
                    ]
                }
            },
            // Blocked bottom air intake — reuse the airflow shimmer.
            blocked_air_intake: {
                anim: 'infil', anchor: { x: 370, y: 704 }, status: 'info', order: 3,
                ringOff: { x: 0, y: -52 },
                reading: { en: 'INTAKE blocked', el: 'ΕΙΣΑΓΩΓΗ φραγμένη' },
                observed: { en: 'airflow restricted', el: 'περιορισμένη ροή' },
                expected: { en: 'clear intake', el: 'ελεύθερη εισαγωγή' },
                judge: {
                    q: { en: 'Bottom air intake?', el: 'Κάτω εισαγωγή αέρα;' },
                    opts: [
                        { label: { en: 'Blocked', el: 'Φραγμένη' }, ok: true },
                        { label: { en: 'Clear', el: 'Ελεύθερη' }, ok: false, why: { en: '“Clear” would mean nothing in front of the intake — but debris at the bottom intake holds the airflow back.', el: 'το «Ελεύθερη» θα σήμαινε ότι τίποτα δεν βρίσκεται μπροστά στην εισαγωγή — όμως ακαθαρσίες στην κάτω εισαγωγή κρατούν πίσω τη ροή αέρα.' } }
                    ]
                },
                note: {
                    term: { en: 'obstructed', el: 'εμποδίσει' },
                    gloss: { en: 'got in the way of and held back', el: 'μπήκε εμπόδιο και περιόρισε' },
                    pre: { en: 'Debris at the bottom intake has ', el: 'Ακαθαρσίες στην κάτω εισαγωγή έχουν ' },
                    post: { en: ' the airflow into the unit.', el: ' τη ροή αέρα στη μονάδα.' },
                    hint: { en: 'Something in the way is holding the airflow back — it has been ___.', el: 'Κάτι μπαίνει εμπόδιο και κρατά πίσω τη ροή — έχει ___.' },
                    options: [
                        { word: { en: 'obstructed', el: 'εμποδίσει' }, ok: true },
                        { word: { en: 'boosted', el: 'ενισχύσει' }, ok: false, why: { en: 'to boost is to increase or strengthen — but the debris is holding the airflow back, not raising it.', el: 'το «ενισχύσει» σημαίνει αυξάνει ή δυναμώνει — όμως οι ακαθαρσίες κρατούν πίσω τη ροή, δεν την ανεβάζουν.' } },
                        { word: { en: 'filtered', el: 'φιλτράρει' }, ok: false, why: { en: 'to filter is to clean air as it passes through — but here the debris is restricting the flow, not cleaning it.', el: 'το «φιλτράρει» σημαίνει καθαρίζει τον αέρα καθώς περνά — όμως εδώ οι ακαθαρσίες περιορίζουν τη ροή, δεν την καθαρίζουν.' } }
                    ]
                }
            },
            // Laboured compressor — reticle hugs the full hump; ring clear on its left.
            laboured_compressor: {
                anim: 'mark', anchor: { x: 232, y: 673 }, status: 'danger', order: 4,
                mark: { w: 90, h: 56 }, ringOff: { x: -136, y: -12 },
                reading: { en: 'LOAD high', el: 'ΦΟΡΤΙΟ υψηλό' },
                observed: { en: 'running laboured', el: 'δουλεύει με κόπο' },
                expected: { en: 'steady load', el: 'σταθερό φορτίο' },
                judge: {
                    q: { en: 'Compressor load?', el: 'Φορτίο συμπιεστή;' },
                    opts: [
                        { label: { en: 'Labouring', el: 'Καταπονημένος' }, ok: true },
                        { label: { en: 'Normal', el: 'Κανονικό' }, ok: false, why: { en: '“Normal” would mean a steady, even load — but the compressor is running laboured under a heavy load.', el: 'το «Κανονικό» θα σήμαινε σταθερό, ομαλό φορτίο — όμως ο συμπιεστής δουλεύει με κόπο κάτω από βαρύ φορτίο.' } }
                    ]
                },
                note: {
                    term: { en: 'straining', el: 'καταπονείται' },
                    gloss: { en: 'working too hard, under stress', el: 'δουλεύει υπερβολικά, υπό πίεση' },
                    pre: { en: 'The compressor is ', el: 'Ο συμπιεστής ' },
                    post: { en: ' under a heavy load.', el: ' κάτω από βαρύ φορτίο.' },
                    hint: { en: 'Working too hard under load — the compressor is ___.', el: 'Δουλεύει υπερβολικά υπό φορτίο — ο συμπιεστής ___.' },
                    options: [
                        { word: { en: 'straining', el: 'καταπονείται' }, ok: true },
                        { word: { en: 'idling', el: 'ρελαντάρει' }, ok: false, why: { en: 'to idle is to run gently with no load — but the compressor is working hard under a heavy load.', el: 'το «ρελαντάρει» σημαίνει δουλεύει ήπια χωρίς φορτίο — όμως αυτός ο συμπιεστής δουλεύει σκληρά κάτω από βαρύ φορτίο.' } },
                        { word: { en: 'coasting', el: 'κυλά ελεύθερα' }, ok: false, why: { en: 'to coast is to move along effortlessly — but the compressor is under stress, not running easy.', el: 'το «κυλά ελεύθερα» σημαίνει κινείται άκοπα — όμως αυτός ο συμπιεστής είναι υπό πίεση, δεν δουλεύει άνετα.' } }
                    ]
                }
            },
            // Overdue service record — reticle hugs the placard; chip below it on the pad
            // (it used to sit on the placard's own text).
            service_history_gap: {
                anim: 'mark', anchor: { x: 1030, y: 710 }, status: 'info', order: 5,
                // Ring at the placard's top-right corner: above it (y −72) a phone-scale
                // ring (±58/±64 scene units) still grazed the SERVICE RECORD keep-clear
                // and the '22 bar' readout row, and the displaced ring collided with
                // the coil ring (the Pixel-7 RING-RING finding).
                mark: { w: 96, h: 46, text: { en: 'OVERDUE · 8 MO', el: 'ΕΚΠΡΟΘΕΣΜΟ · 8 Μ.' }, dy: 64 }, ringOff: { x: 100, y: -120 },
                reading: { en: 'OVERDUE 8 mo', el: 'ΕΚΠΡΟΘΕΣΜΟ 8 μ.' },
                observed: { en: 'service +8 mo', el: 'σέρβις +8 μήνες' },
                expected: { en: 'on schedule', el: 'στην ώρα του' },
                judge: {
                    q: { en: 'Service record status?', el: 'Κατάσταση μητρώου σέρβις;' },
                    opts: [
                        { label: { en: 'Overdue', el: 'Εκπρόθεσμο' }, ok: true },
                        { label: { en: 'Up to date', el: 'Ενημερωμένο' }, ok: false, why: { en: '“Up to date” would mean the service was done on schedule — but the record shows it is 8 months overdue.', el: 'το «Ενημερωμένο» θα σήμαινε ότι το σέρβις έγινε στην ώρα του — όμως το μητρώο δείχνει καθυστέρηση 8 μηνών.' } }
                    ]
                },
                note: {
                    term: { en: 'lapsed', el: 'λήξει' },
                    gloss: { en: 'fell due and went past without being done', el: 'έληξε η προθεσμία και πέρασε χωρίς να γίνει' },
                    pre: { en: 'The scheduled service has ', el: 'Το προγραμματισμένο σέρβις έχει ' },
                    post: { en: ', now 8 months overdue.', el: ', εδώ και 8 μήνες εκπρόθεσμο.' },
                    hint: { en: 'The due date passed with no service done — it has ___.', el: 'Η προθεσμία πέρασε χωρίς να γίνει σέρβις — έχει ___.' },
                    options: [
                        { word: { en: 'lapsed', el: 'λήξει' }, ok: true },
                        { word: { en: 'completed', el: 'ολοκληρωθεί' }, ok: false, why: { en: 'completed means carried out and finished — but the service is 8 months overdue, never done.', el: 'το «ολοκληρωθεί» σημαίνει έγινε και τελείωσε — όμως αυτό το σέρβις είναι 8 μήνες εκπρόθεσμο, δεν έγινε ποτέ.' } },
                        { word: { en: 'renewed', el: 'ανανεωθεί' }, ok: false, why: { en: 'renewed means refreshed and brought back up to date — but the due date passed with no service done.', el: 'το «ανανεωθεί» σημαίνει ανανεώθηκε κι ήρθε στην ώρα του — όμως η προθεσμία πέρασε χωρίς να γίνει σέρβις.' } }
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
