/**
 * AR scene config — HVAC & Refrigeration · Scenario 06 · Location 0 · Data Center Server Room.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * The first MULTI-TEAM-CONVERGENCE scene: a coordination conflict, not an equipment fault.
 * Every role sees the shared central conflict (a cable tray crossing the CRAC cold-aisle airflow)
 * plus exactly ONE exclusive data point — the navigator's CFD thermal readout, the narrator's
 * reroute cost sheet, the recorder's structural load certificate, or the critic's PUE penalty
 * clause. No single fault is `root`, so every role gets the "share with your team" nudge — the
 * collaboration here is assembling the split evidence into one decision.
 *
 * Anim mapping (physics-matched, per playbook §5b):
 *   • cable_tray_crossing → airflow  (NEW primitive: cold-aisle supply air rises and breaks up
 *                                     against the overhead tray)
 *   • cfd_thermal_data    → thermal  (live IR heat-map on the neutralised CFD monitor)
 *   • cost_sheet / load_rating / pue_clause → mark (genuine documents → AR scan-reticle)
 *
 * Anchors derived from the neutral target art (1200×800), NOT the data's stale sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-06',
        locationId: 'server-room',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-06_server-room_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The cold-aisle floor is the open canvas; placards/screens/racks are protected.
        keepClear: [
            { x: 90, y: 78, w: 240, h: 88 },     // PUE PENALTY CLAUSE card
            { x: 850, y: 80, w: 235, h: 80 },    // STRUCTURAL LOAD 500 kg/m² placard
            { x: 518, y: 170, w: 164, h: 30 },   // CABLE TRAY 2.4m label
            { x: 105, y: 558, w: 250, h: 170 },  // CFD THERMAL MAP screen
            { x: 825, y: 548, w: 290, h: 180 },  // REROUTE COST ESTIMATE sheet
            { x: 178, y: 400, w: 74, h: 165 }    // CRAC air handler + 18°C readout
            // The two flanking server racks are the inspected equipment, not props —
            // the card may rest on them (like the compressor tank in hvac-02).
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the racks' status lights
        // blink, and a marker runs over the penalty clause's monthly figure
        // and the reroute estimate's total, and a pink one over the ceiling's
        // load rating.
        lively: {
            students: true,
            // The racks' green lights (rack A's at x 160, the right-hand rack's at x 1040; rows 22 apart).
            glows: [
                { x: 160, y: 339, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.1 },
                { x: 160, y: 383, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 0.8 },
                { x: 160, y: 427, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.6 },
                { x: 160, y: 471, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.3 },
                { x: 1040, y: 361, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 0.9 },
                { x: 1040, y: 405, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.4 },
                { x: 1040, y: 449, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.0 },
                { x: 1040, y: 493, rx: 7, color: '#8dff9a', min: 0.05, max: 0.9, blink: true, period: 1.7 }
            ],
            visuals: {
                // The clause's monthly figure (the placard at 100, 80).
                hvac06_pue_penalty_clause: { kind: 'highlight', base: 'hide', items: [{ x: 210, y: 121, w: 116, h: 15 }] },
                // The estimate's TOTAL row (x 850-1090, y 672-696).
                hvac06_electrical_cost_sheet: { kind: 'highlight', base: 'hide', items: [{ x: 970, y: 684, w: 244, h: 26 }] },
                // The placard's rating (pink on the yellow).
                hvac06_ceiling_load_rating: {
                    kind: 'highlight', base: 'hide', color: '#ff9ad5', items: [{ x: 970, y: 124.5, w: 106, h: 20 }, { x: 970.5, y: 146.5, w: 79, h: 10 }]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others are
        // plausible ESP confusions. Observation/document-level only — each finding
        // reports what is measured or what a document says; NEVER the team's decision.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the data hall's wall deep in the
        // card with its two placards, the racks and the CRAC unit standing in
        // the aisle, the cable tray crossing it overhead, the monitor and the
        // cost sheet in front, the aisle markings on the floor.
        depth: {
            students: true,
            wall: { y: 660, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Raised floor' }, { section: 'Cold aisle floor markings' }, { section: 'Ambient text' }],
            parts: [
                { id: 'load', section: 'Ceiling structural load plate', z: -414, shadow: true, box: { x: 856, y: 76, w: 228, h: 88 }, clues: ['hvac06_ceiling_load_rating'] },
                { id: 'penalty', section: 'PUE penalty clause placard', z: -414, shadow: true, box: { x: 96, y: 76, w: 228, h: 88 }, clues: ['hvac06_pue_penalty_clause'] },
                { id: 'tray', section: 'Cable tray crossing the cold aisle', z: -300, thick: 30, shadow: true, box: { x: 97, y: 165, w: 1006, h: 68 }, clues: ['hvac06_cable_tray_crossing'] },
                { id: 'rackA', section: 'Server racks (left side', z: -250, thick: 60, shadow: true, box: { x: 56, y: 316, w: 128, h: 348 } },
                { id: 'rackB', section: 'Server racks (right side', z: -250, thick: 60, shadow: true, box: { x: 1016, y: 316, w: 128, h: 348 } },
                { id: 'airflow', section: 'CRAC supply airflow', z: -240, box: { x: 238, y: 416, w: 169, h: 108 } },
                { id: 'crac', section: 'CRAC unit', z: -240, thick: 40, shadow: true, box: { x: 177, y: 397, w: 76, h: 246 } },
                { id: 'cfd', section: 'CFD thermal monitor', base: 722, thick: 14, shadow: true, box: { x: 96, y: 556, w: 268, h: 168 }, clues: ['hvac06_cfd_thermal_data'] },
                { id: 'cost', section: 'Electrical cost estimate sheet', base: 722, thick: 6, shadow: true, box: { x: 836, y: 556, w: 268, h: 168 }, clues: ['hvac06_electrical_cost_sheet'] }
            ]
        },

        visuals: {
            // Cable tray crossing the cold aisle — the shared central conflict (ALL roles).
            // NEW airflow primitive: cold-aisle supply air rises and breaks up against the tray.
            hvac06_cable_tray_crossing: {
                anim: 'airflow', anchor: { x: 600, y: 232 }, status: 'beacon', order: 1,
                mark: { r: 96, dir: 'up', text: { en: 'AIRFLOW BLOCKED', el: 'ΡΟΗ ΦΡΑΓΜΕΝΗ' } }, ringOff: { x: 150, y: 10 },
                reading: { en: 'AIRFLOW blocked', el: 'ΡΟΗ φραγμένη' },
                observed: { en: 'tray crosses cold aisle', el: 'σχάρα κόβει τον διάδρομο' },
                expected: { en: 'clear supply path', el: 'ελεύθερη διαδρομή αέρα' },
                judge: {
                    q: { en: 'Cold-aisle airflow path?', el: 'Διαδρομή ροής ψυχρού διαδρόμου;' },
                    opts: [
                        { label: { en: 'Obstructed', el: 'Φραγμένη' }, ok: true },
                        { label: { en: 'Clear', el: 'Ελεύθερη' }, ok: false, why: { en: '“Clear” would mean nothing crosses the cold-aisle supply path — but the cable tray runs right across it.', el: 'το «Ελεύθερη» θα σήμαινε ότι τίποτα δεν κόβει τη διαδρομή του ψυχρού αέρα — όμως η σχάρα καλωδίων κόβει τον ψυχρό διάδρομο.' } }
                    ]
                },
                note: {
                    term: { en: 'impedes', el: 'παρεμποδίζει' },
                    gloss: { en: 'gets in the way of and slows', el: 'μπαίνει εμπόδιο και επιβραδύνει' },
                    pre: { en: 'The overhead cable tray ', el: 'Η εναέρια σχάρα καλωδίων ' },
                    post: { en: ' the cold-aisle supply airflow.', el: ' τη ροή ψυχρού αέρα του διαδρόμου.' },
                    hint: { en: 'It gets in the way of the airflow and slows it — the tray ___ it.', el: 'Μπαίνει εμπόδιο στη ροή και την επιβραδύνει — η σχάρα την ___.' },
                    options: [
                        { word: { en: 'impedes', el: 'παρεμποδίζει' }, ok: true },
                        { word: { en: 'aids', el: 'βοηθά' }, ok: false, why: { en: 'to aid the airflow is to help it along — but the tray sits in its way and breaks it up, it does not help it.', el: 'το «βοηθά» σημαίνει διευκολύνει τη ροή — όμως η σχάρα μπαίνει εμπόδιο και τη διασπά, δεν τη διευκολύνει.' } },
                        { word: { en: 'channels', el: 'διοχετεύει' }, ok: false, why: { en: 'to channel air is to guide it cleanly along a path — but the tray disrupts the supply, it does not guide it.', el: 'το «διοχετεύει» σημαίνει οδηγεί τον αέρα καθαρά κατά μήκος μιας διαδρομής — όμως η σχάρα διαταράσσει τη ροή, δεν την οδηγεί.' } }
                    ]
                }
            },
            // CFD thermal readout (navigator) — live heat-map on the neutralised monitor.
            hvac06_cfd_thermal_data: {
                anim: 'thermal', anchor: { x: 230, y: 647 }, status: 'danger', order: 2,
                mark: { r: 62, text: { en: '38°C · LIMIT 35°C', el: '38°C · ΟΡΙΟ 35°C' }, dy: 90 }, ringOff: { x: 175, y: 0 },
                reading: { en: '38°C', el: '38°C' },
                observed: { en: '38°C at the racks', el: '38°C στα racks' },
                expected: { en: 'limit 35°C', el: 'όριο 35°C' },
                judge: {
                    q: { en: 'Rack inlet temperature?', el: 'Θερμοκρασία εισόδου rack;' },
                    opts: [
                        { label: { en: 'Over limit', el: 'Πάνω από το όριο' }, ok: true },
                        { label: { en: 'Within limit', el: 'Εντός ορίου' }, ok: false, why: { en: '“Within limit” would mean rack inlets at 35 °C or below — but the CFD map shows 38 °C.', el: 'το «Εντός ορίου» θα σήμαινε είσοδο rack στους 35 °C ή χαμηλότερα — όμως ο χάρτης CFD δείχνει 38 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'surpasses', el: 'ξεπερνά' },
                    gloss: { en: 'goes beyond, higher than', el: 'πάει πιο πάνω, ξεπερνά' },
                    pre: { en: 'The CFD map shows the rack inlet ', el: 'Ο χάρτης CFD δείχνει την είσοδο rack να ' },
                    post: { en: ' the 35 °C limit, at 38 °C.', el: ' το όριο των 35 °C, στους 38 °C.' },
                    hint: { en: '38 is above the 35 limit — the inlet temperature ___ it.', el: 'Οι 38 είναι πάνω από το όριο των 35 — η είσοδος το ___.' },
                    options: [
                        { word: { en: 'surpasses', el: 'ξεπερνά' }, ok: true },
                        { word: { en: 'meets', el: 'πιάνει' }, ok: false, why: { en: 'to meet a limit is to reach it exactly — but 38 °C is above the 35 °C limit, not on it.', el: 'το «πιάνει» σημαίνει φτάνει ακριβώς το όριο — όμως οι 38 °C είναι πάνω από το όριο των 35 °C, όχι πάνω σε αυτό.' } },
                        { word: { en: 'respects', el: 'τηρεί' }, ok: false, why: { en: 'to respect a limit is to stay within it — but the inlet reads 38 °C, over the 35 °C limit, not within it.', el: 'το «τηρεί» σημαίνει μένει εντός του ορίου — όμως η είσοδος δείχνει 38 °C, πάνω από τους 35 °C, όχι εντός.' } }
                    ]
                }
            },
            // Electrical reroute cost sheet (narrator) — a real €21,600 expense; reticle scans it.
            hvac06_electrical_cost_sheet: {
                anim: 'mark', anchor: { x: 970, y: 640 }, status: 'info', order: 3,
                mark: { w: 136, h: 86 }, ringOff: { x: 0, y: -120 },
                reading: { en: 'REROUTE €21,600', el: 'ΑΝΑΔΡΟΜΟΛ. €21.600' },
                observed: { en: 'reroute quote €21,600', el: 'προσφορά €21.600' },
                expected: { en: 'cost on file', el: 'κόστος στο αρχείο' },
                judge: {
                    q: { en: 'Reroute cost estimate?', el: 'Εκτίμηση κόστους αναδρομολόγησης;' },
                    opts: [
                        { label: { en: 'Not provided', el: 'Δεν δόθηκε' }, ok: false, why: { en: '“Not provided” would mean no figure for the reroute — but the cost sheet gives €21,600.', el: 'το «Δεν δόθηκε» θα σήμαινε ότι δεν υπάρχει ποσό για την αναδρομολόγηση — όμως το φύλλο κόστους αναφέρει €21.600.' } },
                        { label: { en: 'On file', el: 'Στο αρχείο' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'estimates', el: 'εκτιμά' },
                    gloss: { en: 'gives an approximate calculated cost', el: 'δίνει προσεγγιστικό υπολογισμένο κόστος' },
                    pre: { en: 'The cost sheet ', el: 'Το φύλλο κόστους ' },
                    post: { en: ' the electrical reroute at €21,600.', el: ' την ηλεκτρική αναδρομολόγηση στα €21.600.' },
                    hint: { en: 'It gives the calculated cost of the reroute — the sheet ___ it.', el: 'Δίνει το υπολογισμένο κόστος της αναδρομολόγησης — το φύλλο το ___.' },
                    options: [
                        { word: { en: 'estimates', el: 'εκτιμά' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'to omit is to leave the figure out — but the sheet states the €21,600 reroute cost, it does not leave it out.', el: 'το «παραλείπει» σημαίνει αφήνει έξω το ποσό — όμως το φύλλο δίνει το κόστος αναδρομολόγησης €21.600, δεν το παραλείπει.' } },
                        { word: { en: 'halves', el: 'υποδιπλασιάζει' }, ok: false, why: { en: 'to halve is to cut the figure in two — but the sheet simply states the €21,600 cost, it does not reduce it.', el: 'το «υποδιπλασιάζει» σημαίνει κόβει το ποσό στο μισό — όμως το φύλλο απλώς δίνει το κόστος €21.600, δεν το μειώνει.' } }
                    ]
                }
            },
            // Structural load certificate (recorder) — unlocks the unseen "raise the tray" solution.
            hvac06_ceiling_load_rating: {
                anim: 'mark', anchor: { x: 970, y: 120 }, status: 'info', order: 4,
                mark: { w: 114, h: 44, text: { en: 'RAISE 3.0m', el: 'ΑΝΥΨΩΣΗ 3.0m' }, dx: -170, dy: 0 }, ringOff: { x: 148, y: 0 },
                reading: { en: 'RAISE to 3.0 m', el: 'ΑΝΥΨΩΣΗ στα 3.0 m' },
                observed: { en: 'ceiling rated for the raise', el: 'οροφή αντέχει την ανύψωση' },
                expected: { en: 'load within rating', el: 'φορτίο εντός αντοχής' },
                judge: {
                    q: { en: 'Can the tray be raised?', el: 'Μπορεί να ανυψωθεί η σχάρα;' },
                    opts: [
                        { label: { en: 'Not rated', el: 'Χωρίς αντοχή' }, ok: false, why: { en: '“Not rated” would mean the ceiling cannot take the raised tray — but the load certificate rates it for the raise to 3.0 m.', el: 'το «Χωρίς αντοχή» θα σήμαινε ότι η οροφή δεν σηκώνει την ανυψωμένη σχάρα — όμως το πιστοποιητικό φορτίου δίνει αντοχή για ανύψωση στα 3.0 m.' } },
                        { label: { en: 'Rated OK', el: 'Επαρκής αντοχή' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'confirms', el: 'επιβεβαιώνει' },
                    gloss: { en: 'states firmly that something is true', el: 'δηλώνει με βεβαιότητα ότι ισχύει' },
                    pre: { en: 'The structural load certificate ', el: 'Το πιστοποιητικό φορτίου ' },
                    post: { en: ' the ceiling can carry the tray raised to 3.0 m.', el: ' ότι η οροφή αντέχει τη σχάρα ανυψωμένη στα 3.0 m.' },
                    hint: { en: 'It states firmly that the ceiling can take it — the certificate ___ it.', el: 'Δηλώνει με βεβαιότητα ότι η οροφή αντέχει — το πιστοποιητικό το ___.' },
                    options: [
                        { word: { en: 'confirms', el: 'επιβεβαιώνει' }, ok: true },
                        { word: { en: 'denies', el: 'αρνείται' }, ok: false, why: { en: 'to deny is to state firmly that it cannot — but the certificate states the ceiling can carry the raised tray, not that it cannot.', el: 'το «αρνείται» σημαίνει δηλώνει με βεβαιότητα ότι δεν αντέχει — όμως το πιστοποιητικό δηλώνει ότι η οροφή αντέχει την ανυψωμένη σχάρα, όχι ότι δεν αντέχει.' } },
                        { word: { en: 'doubts', el: 'αμφιβάλλει' }, ok: false, why: { en: 'to doubt is to be unsure it holds — but the certificate states the load firmly, it does not express uncertainty.', el: 'το «αμφιβάλλει» σημαίνει δεν είναι σίγουρο ότι αντέχει — όμως το πιστοποιητικό δηλώνει το φορτίο με βεβαιότητα, δεν εκφράζει αμφιβολία.' } }
                    ]
                }
            },
            // PUE penalty clause (critic) — the cost of inaction, annualised.
            hvac06_pue_penalty_clause: {
                anim: 'mark', anchor: { x: 210, y: 120 }, status: 'danger', order: 5,
                mark: { w: 114, h: 44, text: { en: '€168k/yr', el: '€168k/έτος' }, dx: 160, dy: 0 }, ringOff: { x: -148, y: 0 },
                reading: { en: '€168k/yr', el: '€168k/έτος' },
                observed: { en: 'penalty €168k/yr', el: 'ποινή €168k/έτος' },
                expected: { en: 'no penalty if resolved', el: 'καμία ποινή αν λυθεί' },
                judge: {
                    q: { en: 'Cost of inaction (PUE penalty)?', el: 'Κόστος αδράνειας (ποινή PUE);' },
                    opts: [
                        { label: { en: 'Significant · €168k/yr', el: 'Σημαντικό · €168k/έτ.' }, ok: true },
                        { label: { en: 'Negligible', el: 'Αμελητέο' }, ok: false, why: { en: '“Negligible” would mean a cost too small to matter — but the clause charges €168,000 a year while the problem stays unresolved.', el: 'το «Αμελητέο» θα σήμαινε κόστος τόσο μικρό που δεν μετρά — όμως η ρήτρα χρεώνει €168.000 τον χρόνο όσο το πρόβλημα μένει άλυτο.' } }
                    ]
                },
                note: {
                    term: { en: 'imposes', el: 'επιβάλλει' },
                    gloss: { en: 'officially applies a charge or penalty', el: 'επιβάλλει επίσημα μια χρέωση ή ποινή' },
                    pre: { en: 'The PUE penalty clause ', el: 'Η ρήτρα ποινής PUE ' },
                    post: { en: ' a €168,000-per-year charge while the issue is unresolved.', el: ' χρέωση €168.000 ετησίως όσο το θέμα παραμένει άλυτο.' },
                    hint: { en: 'It officially applies the yearly charge — the clause ___ it.', el: 'Επιβάλλει επίσημα την ετήσια χρέωση — η ρήτρα την ___.' },
                    options: [
                        { word: { en: 'imposes', el: 'επιβάλλει' }, ok: true },
                        { word: { en: 'waives', el: 'παραιτείται' }, ok: false, why: { en: 'to waive a charge is to drop it so none is owed — but the clause applies the €168k/yr charge, it does not drop it.', el: 'το «παραιτείται» σημαίνει αίρει τη χρέωση ώστε να μην οφείλεται — όμως η ρήτρα εφαρμόζει τη χρέωση €168k/έτος, δεν την αίρει.' } },
                        { word: { en: 'refunds', el: 'επιστρέφει' }, ok: false, why: { en: 'to refund is to pay money back — but the clause levies the €168k/yr charge, it does not return money.', el: 'το «επιστρέφει» σημαίνει δίνει πίσω χρήματα — όμως η ρήτρα χρεώνει τα €168k/έτος, δεν επιστρέφει χρήματα.' } }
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
