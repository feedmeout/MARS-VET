/**
 * AR scene config — HVAC & Refrigeration · Scenario 05 · Location 1 · Repair-in-Progress (ethics).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * A consequences/ethics scene during an emergency repair as an inspector arrives:
 * product temperature has hit +12°C, the compressor is running hot (92°C) under strain,
 * a prior inspection flagged the kitchen, the F-GAS service report is still blank, and
 * a €8,000 wedding-catering contract is on the line. No single equipment "root" — it's a
 * decision scenario — so every role gets the collaboration nudge.
 *
 * Physics-matched anims:
 *  - product temperature → `gauge` (numeric +12°C reading)
 *  - the overheating compressor → `thermal` (92°C, heat) + reads as the strain fault
 *  - the prior-inspection flag, the blank report and the catering contract are documents
 *    → scan-reticle `mark`.
 *
 * Anchors derived from the neutral target art (1200×800).
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-05',
        locationId: 'repair-in-progress',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-05_repair-in-progress_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The compressor tank is the inspected equipment; its AMPS gauge is protected.
        keepClear: [
            { x: 245, y: 185, w: 220, h: 248 },  // INSPECTION — PRIOR clipboard
            { x: 783, y: 210, w: 212, h: 108 },  // product-temperature display
            { x: 878, y: 452, w: 64, h: 52 },    // compressor AMPS gauge
            { x: 415, y: 585, w: 370, h: 175 },  // SERVICE REPORT — F-GAS form
            { x: 75, y: 500, w: 270, h: 185 }    // CATERING CONTRACT
        ],

        // Lively clues (js/ar-lively.js; every station, seam LIVELY-ALL): the display shows the product
        // temperature, a marker runs over the prior inspection's outcome and
        // the order's day, and the empty service report's fields light up.
        lively: {
            students: true,
            visuals: {
                // The prior inspection's outcome line.
                hvac05_inspector_prior_flag: { kind: 'highlight', base: 'hide', items: [{ x: 317, y: 278.5, w: 98, h: 12 }] },
                // The display's value window (794, 240, 192 x 52), blank on the print.
                hvac05_product_temp_12c: {
                    kind: 'screen', x: 794, y: 240, w: 192, h: 52, rx: 2,
                    lines: [{ text: { en: '+12°C', el: '+12°C' }, size: 30 }]
                },
                // The report's five empty fields (the form at 420, 600).
                hvac05_service_report_blank: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 504.5, y: 636, w: 145, h: 12 }, { x: 501.5, y: 652, w: 139, h: 12 }, { x: 502.5, y: 668, w: 141, h: 12 },
                        { x: 600, y: 702, w: 332, h: 20 }, { x: 600, y: 742, w: 332, h: 20 }
                    ]
                },
                // The contract's event line.
                hvac05_catering_contract: { kind: 'highlight', base: 'hide', items: [{ x: 144, y: 560.5, w: 104, h: 12 }] }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational English NOT printed on
        // the marker; `ok:true` makes the finding true + professional, the others
        // are plausible ESP confusions. Observation/document-level only — it reports
        // what is read or measured; NEVER the cause, the fix, or the ethical call.
        // The 3D room (js/ar-depth.js; every station, seam DEPTH-ALL): the kitchen's tiled wall deep
        // in the card with the papers on it, the monitor out on its arm, the
        // compressor before the wall, the blank report on the floor in front.
        depth: {
            students: true,
            wall: { y: 680, z: -430 },
            floorNear: 200,
            floor: [{ section: '', exact: true, pick: [3, 4] }],
            parts: [
                { id: 'toolroll', section: 'Tool roll', z: -416, thick: 8, shadow: true, box: { x: 537, y: 127, w: 146, h: 46 } },
                { id: 'clipboard', section: 'Inspector clipboard', z: -410, shadow: true, box: { x: 256, y: 181, w: 198, h: 243 }, clues: ['hvac05_inspector_prior_flag'] },
                { id: 'contract', section: 'Catering contract on counter', z: -382, shadow: true, box: { x: 38, y: 497, w: 344, h: 186 }, clues: ['hvac05_catering_contract'] },
                { id: 'monitor', section: 'Product-temperature monitor', z: -360, thick: 20, shadow: true, box: { x: 776, y: 196, w: 298, h: 148 }, clues: ['hvac05_product_temp_12c'] },
                { id: 'compressor', section: 'Compressor', z: -300, thick: 60, shadow: true, box: { x: 869, y: 420, w: 331, h: 262 }, clues: ['hvac05_compressor_strain'] },
                { id: 'report', section: 'Blank service report clipboard', base: 762, thick: 6, shadow: true, box: { x: 416, y: 579, w: 368, h: 185 }, clues: ['hvac05_service_report_blank'] },
                { id: 'pen', section: 'Pen on report', base: 762, box: { x: 704, y: 658, w: 81, h: 45 } }
            ]
        },

        visuals: {
            // Prior-inspection warning flag on the clipboard — document evidence.
            // Reticle hugs the full 190×220 sheet; chip above it, ring on clear wall right.
            hvac05_inspector_prior_flag: {
                anim: 'mark', anchor: { x: 355, y: 310 }, status: 'danger', order: 1,
                mark: { w: 101, h: 116, text: { en: 'PRIOR FLAG · WARNING', el: 'ΠΡΟΗΓ. ΣΗΜ. · ΠΡΟΣΟΧΗ' }, dy: -205 }, ringOff: { x: 182, y: -76 },
                dataAt: { x: 347, y: 114 },
                reading: { en: 'PRIOR FLAG', el: 'ΠΡΟΗΓ. ΣΗΜΑΝΣΗ' },
                observed: { en: 'prior inspection warning', el: 'προηγ. προειδοποίηση' },
                expected: { en: 'no prior flags', el: 'καμία προηγ. σήμανση' },
                judge: {
                    q: { en: 'Prior inspection record?', el: 'Προηγούμενος έλεγχος;' },
                    opts: [
                        { label: { en: 'Flagged before', el: 'Είχε επισημανθεί' }, ok: true },
                        { label: { en: 'Clear', el: 'Καθαρό' }, ok: false, why: { en: '“Clear” would mean no earlier warnings — but the record shows a previous warning.', el: 'το «Καθαρό» θα σήμαινε καμία προειδοποίηση σε προηγούμενους ελέγχους — όμως το αρχείο δείχνει προειδοποίηση από προηγούμενη επίσκεψη.' } }
                    ]
                },
                note: {
                    term: { en: 'highlighted', el: 'επισημάνει' },
                    gloss: { en: 'drew attention to as a concern', el: 'τράβηξε την προσοχή ως πρόβλημα' },
                    pre: { en: 'A previous inspection had already ', el: 'Προηγούμενος έλεγχος είχε ήδη ' },
                    post: { en: ' the kitchen with a warning.', el: ' αυτή την κουζίνα με προειδοποίηση.' },
                    hint: { en: 'It drew attention to the kitchen as a concern — the inspection ___ it.', el: 'Η κουζίνα είχε πρόβλημα — ο έλεγχος την είχε ___.' },
                    options: [
                        { word: { en: 'highlighted', el: 'επισημάνει' }, ok: true },
                        { word: { en: 'cleared', el: 'απαλλάξει' }, ok: false, why: { en: 'to clear a kitchen is to pass it — but the kitchen got a warning.', el: 'το «απαλλάξει» σημαίνει την περνά χωρίς παρατηρήσεις — όμως αυτή πήρε προειδοποίηση, δεν πέρασε.' } },
                        { word: { en: 'approved', el: 'εγκρίνει' }, ok: false, why: { en: 'to approve is to accept as compliant — but the prior visit gave a warning.', el: 'το «εγκρίνει» σημαίνει την αποδέχεται επίσημα ως συμμορφούμενη — όμως ο προηγούμενος έλεγχος έβγαλε προειδοποίηση, όχι έγκριση.' } }
                    ]
                }
            },
            // Product temperature now +12°C — readout above the alarm panel.
            hvac05_product_temp_12c: {
                anim: 'gauge', anchor: { x: 890, y: 270 }, status: 'danger', order: 2,
                readout: { from: 4, to: 12, unit: '°C', decimals: 0, chip: { en: 'SAFE<br>< 4°C', el: 'ΑΣΦΑΛΕΣ<br>< 4°C' } },
                ringOff: { x: -193, y: 0 },
                dataAt: { x: 742, y: 99 },
                reading: { en: '+12°C', el: '+12°C' },
                observed: { en: '+12°C', el: '+12°C' },
                expected: { en: 'below 4°C safe', el: 'ασφαλές < 4°C' },
                judge: {
                    q: { en: 'Product temperature?', el: 'Θερμοκρασία προϊόντος;' },
                    opts: [
                        { label: { en: 'Above safe limit', el: 'Πάνω από το ασφαλές' }, ok: true },
                        { label: { en: 'Safe', el: 'Ασφαλής' }, ok: false, why: { en: '“Safe” would mean product held below 4 °C — but it reads +12 °C.', el: 'το «Ασφαλής» θα σήμαινε προϊόν κάτω από τους 4 °C — όμως η ένδειξη είναι +12 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'overshot', el: 'ξεπεράσει' },
                    gloss: { en: 'gone past the safe limit', el: 'ξεπέρασε το ασφαλές όριο' },
                    pre: { en: 'The product temperature has ', el: 'Η θερμοκρασία του προϊόντος έχει ' },
                    post: { en: ' the 4 °C safe limit, now at +12 °C.', el: ' το ασφαλές όριο των 4 °C, τώρα στους +12 °C.' },
                    hint: { en: '+12 is well past the 4 °C limit — the temperature has ___ it.', el: 'Στους +12 °C η θερμοκρασία έχει ___ το όριο των 4 °C.' },
                    options: [
                        { word: { en: 'overshot', el: 'ξεπεράσει' }, ok: true },
                        { word: { en: 'met', el: 'πιάσει' }, ok: false, why: { en: 'to meet a limit is to reach it exactly — but +12 °C is far beyond.', el: 'το «πιάσει» σημαίνει φτάνει ακριβώς στο όριο — όμως οι +12 °C είναι πολύ πιο πάνω.' } },
                        { word: { en: 'held', el: 'κρατήσει' }, ok: false, why: { en: 'to hold is to keep steady in range — but the reading climbed past the limit.', el: 'το «κρατήσει» σημαίνει μένει σταθερή εντός ορίων — όμως η ένδειξη ανέβηκε πολύ πάνω από το όριο.' } }
                    ]
                }
            },
            // Compressor running hot at 92°C under strain — heat → thermal. Chip shifted
            // right so it clears ring ② and only kisses the panel's bottom edge.
            hvac05_compressor_strain: {
                anim: 'thermal', anchor: { x: 1031, y: 536 }, status: 'danger', order: 3,
                mark: { r: 100, text: { en: 'COMPRESSOR HOT · 92°C', el: 'ΣΥΜΠΙΕΣΤΗΣ ΚΑΥΤΟΣ · 92°C' }, dx: -97, dy: -142 }, ringOff: { x: -228, y: -15 },
                dataAt: { x: 869, y: 399 },
                reading: { en: '92°C', el: '92°C' },
                observed: { en: 'compressor 92°C', el: 'συμπιεστής 92°C' },
                expected: { en: 'cooler running temp', el: 'πιο δροσερή λειτουργία' },
                judge: {
                    q: { en: 'Compressor temperature?', el: 'Θερμοκρασία συμπιεστή;' },
                    opts: [
                        { label: { en: 'Running hot', el: 'Υπερθερμασμένος' }, ok: true },
                        { label: { en: 'Normal', el: 'Κανονική' }, ok: false, why: { en: '“Normal” would mean a compressor at its usual running temperature — but it reads 92 °C.', el: 'το «Κανονική» θα σήμαινε συμπιεστή στη συνηθισμένη θερμοκρασία λειτουργίας — όμως η ένδειξη είναι 92 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'overheating', el: 'υπερθερμαίνεται' },
                    gloss: { en: 'getting dangerously too hot', el: 'ζεσταίνεται επικίνδυνα πολύ' },
                    pre: { en: 'The compressor is ', el: 'Ο συμπιεστής ' },
                    post: { en: ' at 92 °C, far hotter than normal running.', el: ' στους 92 °C, πολύ πιο ζεστός από το κανονικό.' },
                    hint: { en: 'Getting dangerously too hot at 92 °C — the compressor is ___.', el: 'Ζεσταίνεται επικίνδυνα στους 92 °C — ο συμπιεστής ___.' },
                    options: [
                        { word: { en: 'overheating', el: 'υπερθερμαίνεται' }, ok: true },
                        { word: { en: 'cooling', el: 'ψύχεται' }, ok: false, why: { en: 'cooling means dropping in temperature — but the compressor reads 92 °C, far above normal.', el: 'το «ψύχεται» σημαίνει πέφτει η θερμοκρασία — όμως ο συμπιεστής δείχνει 92 °C, πολύ πάνω από το κανονικό.' } },
                        { word: { en: 'stabilising', el: 'σταθεροποιείται' }, ok: false, why: { en: 'to stabilise is to settle at a safe level — but 92 °C is too hot.', el: 'το «σταθεροποιείται» σημαίνει μένει σε ασφαλές επίπεδο — όμως οι 92 °C είναι πολύ πάνω από το κανονικό.' } }
                    ]
                }
            },
            // Blank F-GAS service report — the compliance gap. Ring on the floor beside the
            // sheet (not on the sheet's right edge).
            hvac05_service_report_blank: {
                anim: 'mark', anchor: { x: 600, y: 671 }, status: 'info', order: 4,
                mark: { w: 184, h: 93, text: { en: 'SERVICE REPORT BLANK', el: 'ΚΕΝΗ ΑΝΑΦΟΡΑ ΣΕΡΒΙΣ' }, dx: -35, dy: -303 }, ringOff: { x: -20, y: -174 },
                dataAt: { x: 511, y: 352 },
                reading: { en: 'REPORT blank', el: 'ΑΝΑΦΟΡΑ κενή' },
                observed: { en: 'F-GAS report empty', el: 'κενή αναφορά F-GAS' },
                expected: { en: 'completed report', el: 'συμπληρωμένη αναφορά' },
                judge: {
                    q: { en: 'F-GAS service report?', el: 'Αναφορά σέρβις F-GAS;' },
                    opts: [
                        { label: { en: 'Blank', el: 'Κενή' }, ok: true },
                        { label: { en: 'Completed', el: 'Συμπληρωμένη' }, ok: false, why: { en: '“Completed” would mean entries in the F-GAS service report — but the form is blank.', el: 'το «Συμπληρωμένη» θα σήμαινε καταχωρίσεις στην αναφορά σέρβις F-GAS — όμως το έντυπο είναι κενό.' } }
                    ]
                },
                note: {
                    term: { en: 'outstanding', el: 'εκκρεμεί' },
                    gloss: { en: 'still to be done, not yet completed', el: 'εκκρεμεί, δεν έχει γίνει ακόμη' },
                    pre: { en: 'The mandatory F-GAS service report remains ', el: 'Η υποχρεωτική αναφορά σέρβις F-GAS ' },
                    post: { en: ', with no entries made.', el: ', χωρίς καμία καταχώριση.' },
                    hint: { en: 'Still not done, with nothing filled in — the report remains ___.', el: 'Δεν έχει γίνει ακόμη, τίποτα συμπληρωμένο — η αναφορά ___.' },
                    options: [
                        { word: { en: 'outstanding', el: 'εκκρεμεί' }, ok: true },
                        { word: { en: 'completed', el: 'ολοκληρωθεί' }, ok: false, why: { en: 'completed means fully done and filled in — but the report is blank.', el: 'το «ολοκληρωθεί» σημαίνει έχει γίνει πλήρως και συμπληρωθεί — όμως η αναφορά είναι κενή, χωρίς καμία καταχώριση.' } },
                        { word: { en: 'filed', el: 'αρχειοθετηθεί' }, ok: false, why: { en: 'filed means finished and stored on record — but the form is still empty.', el: 'το «αρχειοθετηθεί» σημαίνει ολοκληρώθηκε και φυλάχθηκε στο αρχείο — όμως το έντυπο είναι ακόμη κενό, δεν καταχωρήθηκε.' } }
                    ]
                }
            },
            // €8,000 wedding-catering contract on the counter — the pressure/stakes.
            hvac05_catering_contract: {
                anim: 'mark', anchor: { x: 210, y: 590 }, status: 'info', order: 5,
                mark: { w: 174, h: 94, text: { en: '€8,000 SUNDAY', el: '€8.000 ΚΥΡΙΑΚΗ' }, dx: 20, dy: 146 }, ringOff: { x: -55, y: -166 },
                dataAt: { x: 316, y: 746 },
                reading: { en: '€8,000 · Sunday', el: '€8.000 · Κυριακή' },
                observed: { en: 'order due Sunday', el: 'παραγγελία για Κυριακή' },
                expected: { en: 'no open commitment', el: 'καμία εκκρεμότητα' },
                judge: {
                    q: { en: 'Catering contract status?', el: 'Κατάσταση συμβολαίου;' },
                    opts: [
                        { label: { en: 'Open · €8k Sunday', el: 'Ανοιχτό · €8k Κυρ.' }, ok: true },
                        { label: { en: 'Fulfilled', el: 'Εκπληρωμένο' }, ok: false, why: { en: '“Fulfilled” would mean the order is delivered — but the €8,000 order is due Sunday.', el: 'το «Εκπληρωμένο» θα σήμαινε ότι η παράδοση έγινε — όμως η παραγγελία των €8.000 είναι για την Κυριακή.' } }
                    ]
                },
                note: {
                    term: { en: 'commits', el: 'δεσμεύει' },
                    gloss: { en: 'binds by a firm obligation', el: 'δεσμεύει με σταθερή υποχρέωση' },
                    pre: { en: 'The signed contract ', el: 'Το υπογεγραμμένο συμβόλαιο ' },
                    post: { en: ' the business to an €8,000 order due on Sunday.', el: ' την επιχείρηση σε παραγγελία €8.000 για την Κυριακή.' },
                    hint: { en: 'It binds the business by a firm obligation — the contract ___ them.', el: 'Δεσμεύει την επιχείρηση με σταθερή υποχρέωση — το συμβόλαιο την ___.' },
                    options: [
                        { word: { en: 'commits', el: 'δεσμεύει' }, ok: true },
                        { word: { en: 'releases', el: 'απαλλάσσει' }, ok: false, why: { en: 'to release is to free from an obligation — but the signed contract binds the business.', el: 'το «απαλλάσσει» σημαίνει ελευθερώνει από υποχρέωση — όμως το υπογεγραμμένο συμβόλαιο υποχρεώνει την επιχείρηση.' } },
                        { word: { en: 'exempts', el: 'εξαιρεί' }, ok: false, why: { en: 'to exempt is to excuse from a duty — but the business owes the €8,000 order.', el: 'το «εξαιρεί» σημαίνει απαλλάσσει από καθήκον — όμως η επιχείρηση οφείλει την παραγγελία των €8.000.' } }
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
