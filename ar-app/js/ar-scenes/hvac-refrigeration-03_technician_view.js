/**
 * AR scene config — HVAC & Refrigeration · Scenario 03 · Location 0 · Technician View.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * A documentation-dispute scenario: a customer complains the new split AC unit
 * "doesn't cool", but the commissioning records say it passed. The evidence shows
 * the unit itself is fine (thermal scan normal-ish) — the real problem is a wall
 * extension built too close, choking airflow, and limitation fields the technician
 * left blank. `wall_extension_blockage` is the root (the physical cause).
 *
 * All faults are documentary/physical evidence → the generic `mark` primitive.
 * Anchors derived from the neutral target art (1200×800), not the data's sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-03',
        locationId: 'technician_view',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-03_technician_view_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The outdoor condenser unit (centre) is the inspected equipment, not a prop.
        keepClear: [
            { x: 48, y: 118, w: 186, h: 272 },   // LIMITATIONS CHECKLIST clipboard
            { x: 50, y: 543, w: 284, h: 200 },   // COMMISSIONING FORM laptop
            { x: 1078, y: 548, w: 114, h: 200 }  // RECORDING phone
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the running unit's fan turns, a
        // marker runs over the form's sign-off, the gap to the new pier is
        // measured, the checklist's empty fields light up, the phone records.
        lively: {
            students: true,
            // The fan behind the grille (centre 630, 430; r 100), its guard as printed.
            fans: [{ x: 630, y: 430, r: 100, disc: '#1a1d20', guardStroke: '#4a5058', guard: [81, 73.9, 59.8, 45.8, 31.7, 17.6] }],
            visuals: {
                // The form's sign-off line.
                tech_install_records: { kind: 'highlight', base: 'hide', items: [{ x: 127, y: 668.5, w: 106, h: 12 }] },
                // From the unit's side (x 820) to the new pier's face (x 850).
                wall_extension_blockage: { kind: 'measure', x1: 820, y1: 540, x2: 850, y2: 540 },
                // The checklist's three empty fields (x 62-218; y 220, 278, 322; 18 high).
                blank_limitation_fields: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 140, y: 229, w: 156, h: 18 }, { x: 140, y: 287, w: 156, h: 18 }, { x: 140, y: 331, w: 156, h: 18 }
                    ]
                },
                // Sound to the phone's left; a red dot on its RECORDING header.
                phone_recording_excerpt: { kind: 'waves', base: 'hide', x: 1075, y: 640, dir: 180, spread: 70, r0: 8, r: 46, rec: { x: 1092, y: 571 } }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational/professional English
        // NOT printed on the marker; `ok:true` makes the finding true + professional,
        // the others are plausible ESP confusions. Observation/document-level only;
        // it reports what a record SAYS or what is measured — NEVER the cause or fix.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the building's wall and the sky
        // deep in the card, the condenser on its brackets and the new brick
        // pier standing out from the wall, the tablet and the phone on the
        // pavement in front.
        depth: {
            students: true,
            wall: { y: 720, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Ground pavement' }],
            parts: [
                { id: 'vent', section: 'Louvred service vent', z: -416, thick: 8, shadow: true, box: { x: 477, y: 209, w: 92, h: 58 } },
                { id: 'clipboard', section: 'Clipboard hanging on the wall', z: -410, shadow: true, box: { x: 46, y: 120, w: 188, h: 252 }, clues: ['blank_limitation_fields'] },
                { id: 'pier', section: '── Wall extension built AFTER', z: -360, thick: 60, shadow: true, box: { x: 820, y: 243, w: 248, h: 481 }, clues: ['wall_extension_blockage'] },
                { id: 'unit', section: '── Outdoor split AC condenser', z: -340, thick: 50, shadow: true, box: { x: 436, y: 296, w: 388, h: 337 }, clues: ['thermal_camera_scan'] },
                { id: 'lines', section: 'Refrigerant line pair', z: -338, thick: 6, shadow: true, box: { x: 309, y: 249, w: 139, h: 131 } },
                { id: 'tablet', section: 'Tablet with the commissioning form', base: 754, thick: 10, shadow: true, box: { x: 56, y: 556, w: 268, h: 200 }, clues: ['tech_install_records'] },
                { id: 'phone', section: 'Phone with the recorded complaint', base: 762, thick: 8, shadow: true, box: { x: 1071, y: 547, w: 128, h: 217 }, clues: ['phone_recording_excerpt'] }
            ]
        },

        visuals: {
            // Signed commissioning records — the shared starting point everyone reviews.
            tech_install_records: {
                anim: 'mark', anchor: { x: 190, y: 657 }, status: 'info', order: 1,
                mark: { w: 134, h: 101, text: { en: 'SIGNED ✓', el: 'ΥΠΟΓΕΓΡ. ✓' }, dy: 120 }, ringOff: { x: 0, y: -144 },
                reading: { en: 'SIGNED ✓', el: 'ΥΠΟΓΕΓΡ. ✓' },
                observed: { en: 'records signed off', el: 'υπογεγραμμένα αρχεία' },
                expected: { en: 'signed when complete', el: 'υπογραφή με την ολοκλήρωση' },
                judge: {
                    q: { en: 'Commissioning records?', el: 'Αρχεία παράδοσης;' },
                    opts: [
                        { label: { en: 'Incomplete', el: 'Ελλιπή' }, ok: false, why: { en: '“Incomplete” would mean blank boxes or a missing signature — but every box on the records is filled in and signed.', el: 'το «Ελλιπή» θα σήμαινε κενά κουτάκια ή υπογραφή που λείπει — όμως όλα τα κουτάκια στα αρχεία είναι συμπληρωμένα και υπογεγραμμένα.' } },
                        { label: { en: 'Signed off', el: 'Υπογεγραμμένα' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'certify', el: 'πιστοποιούν' },
                    gloss: { en: 'officially confirm in writing', el: 'επιβεβαιώνουν επίσημα και γραπτά' },
                    pre: { en: 'The commissioning records are signed and ', el: 'Τα αρχεία παράδοσης είναι υπογεγραμμένα και ' },
                    post: { en: ' the install as complete.', el: ' την εγκατάσταση ως ολοκληρωμένη.' },
                    hint: { en: 'Signed papers officially confirm something in writing — they ___ it.', el: 'Υπογεγραμμένα έγγραφα επιβεβαιώνουν επίσημα και γραπτά — το ___.' },
                    options: [
                        { word: { en: 'certify', el: 'πιστοποιούν' }, ok: true },
                        { word: { en: 'dispute', el: 'αμφισβητούν' }, ok: false, why: { en: 'to dispute is to argue against something — but signed records confirm the install, they do not contest it.', el: 'το «αμφισβητούν» σημαίνει αντιτίθενται σε κάτι — όμως τα υπογεγραμμένα αρχεία επιβεβαιώνουν την εγκατάσταση, δεν την αμφισβητούν.' } },
                        { word: { en: 'omit', el: 'παραλείπουν' }, ok: false, why: { en: 'to omit is to leave something out — but the records are signed and state the install as complete, they do not skip it.', el: 'το «παραλείπουν» σημαίνει αφήνουν κάτι έξω — όμως τα αρχεία είναι υπογεγραμμένα και δηλώνουν ολοκληρωμένη εγκατάσταση, δεν την παραλείπουν.' } }
                    ]
                }
            },
            // Wall extension built after commissioning, 20 cm from the unit — chokes the
            // exhaust. The ROOT cause, drawn as the physics it is: airflow streaming out of
            // the unit and breaking against the new brick pier in the gap.
            wall_extension_blockage: {
                anim: 'airflow', anchor: { x: 835, y: 430 }, status: 'beacon', order: 2, root: true,
                mark: { r: 60, dir: 'right', text: { en: 'CLEARANCE 20cm · spec 60', el: 'ΑΠΟΣΤΑΣΗ 20cm · προδ. 60' }, dx: 0, dy: -215 },
                ringOff: { x: -15, y: -158 },
                reading: { en: 'CLEARANCE 20 cm', el: 'ΑΠΟΣΤΑΣΗ 20 cm' },
                observed: { en: '20 cm to the wall', el: '20 cm από τον τοίχο' },
                expected: { en: 'spec 60 cm', el: 'προδιαγρ. 60 cm' },
                judge: {
                    q: { en: 'Clearance to the wall?', el: 'Απόσταση από τον τοίχο;' },
                    opts: [
                        { label: { en: 'Below spec', el: 'Κάτω από προδιαγραφή' }, ok: true },
                        { label: { en: 'Within spec', el: 'Εντός προδιαγραφής' }, ok: false, why: { en: '“Within spec” would mean at least 60 cm from the wall — but the unit sits only 20 cm away.', el: 'το «Εντός προδιαγραφής» θα σήμαινε τουλάχιστον 60 cm από τον τοίχο — όμως η μονάδα απέχει μόνο 20 cm.' } }
                    ]
                },
                note: {
                    term: { en: 'breaches', el: 'παραβιάζει' },
                    gloss: { en: 'fails to meet, goes against a rule or limit', el: 'δεν τηρεί, παραβαίνει έναν κανόνα ή όριο' },
                    pre: { en: 'At just 20 cm, the wall clearance ', el: 'Με μόλις 20 cm, η απόσταση από τον τοίχο ' },
                    post: { en: ' the 60 cm minimum specification.', el: ' την ελάχιστη προδιαγραφή των 60 cm.' },
                    hint: { en: '20 cm is well under the 60 cm minimum — the clearance ___ it.', el: 'Τα 20 cm είναι πολύ κάτω από τα 60 cm — η απόσταση ___ το όριο.' },
                    options: [
                        { word: { en: 'breaches', el: 'παραβιάζει' }, ok: true },
                        { word: { en: 'satisfies', el: 'ικανοποιεί' }, ok: false, why: { en: 'to satisfy a spec is to meet it — but 20 cm falls well short of the 60 cm minimum, it does not meet it.', el: 'το «ικανοποιεί» μια προδιαγραφή σημαίνει την τηρεί — όμως τα 20 cm υπολείπονται κατά πολύ από τα 60 cm, δεν την τηρούν.' } },
                        { word: { en: 'doubles', el: 'διπλασιάζει' }, ok: false, why: { en: 'to double is to make twice as large — but 20 cm is a third of the 60 cm minimum, not twice it.', el: 'το «διπλασιάζει» σημαίνει κάνει κάτι διπλάσιο — όμως τα 20 cm είναι το ένα τρίτο των 60 cm, όχι το διπλάσιο.' } }
                    ]
                }
            },
            // Thermal camera scan of the exhaust → thermal heat-map, centred on the condenser
            // fan grille so it aligns to the unit instead of floating beside it.
            thermal_camera_scan: {
                anim: 'thermal', anchor: { x: 630, y: 430 }, status: 'danger', order: 3,
                mark: { r: 100, text: { en: 'EXHAUST 52°C', el: 'ΕΞΑΓΩΓΗ 52°C' }, dy: 148 }, ringOff: { x: 0, y: -156 },
                reading: { en: '52°C', el: '52°C' },
                observed: { en: 'exhaust 52°C', el: 'εξαγωγή 52°C' },
                expected: { en: 'cooler exhaust', el: 'πιο δροσερή εξαγωγή' },
                judge: {
                    q: { en: 'Exhaust air temperature?', el: 'Θερμοκρασία αέρα εξαγωγής;' },
                    opts: [
                        { label: { en: 'Running hot', el: 'Υψηλή' }, ok: true },
                        { label: { en: 'Normal', el: 'Κανονική' }, ok: false, why: { en: '“Normal” would mean exhaust air at a cooler, everyday temperature — but the thermal scan shows 52 °C.', el: 'το «Κανονική» θα σήμαινε αέρα εξαγωγής σε χαμηλότερη, συνηθισμένη θερμοκρασία — όμως η θερμική σάρωση δείχνει 52 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'reveals', el: 'αποκαλύπτει' },
                    gloss: { en: 'shows something that was not obvious', el: 'δείχνει κάτι που δεν ήταν εμφανές' },
                    pre: { en: 'The thermal scan ', el: 'Η θερμική σάρωση ' },
                    post: { en: ' an exhaust temperature of 52 °C, hotter than normal.', el: ' θερμοκρασία εξαγωγής 52 °C, πιο ζεστή από το κανονικό.' },
                    hint: { en: 'The scan shows a hot reading that was not obvious — it ___ 52 °C.', el: 'Η σάρωση δείχνει μια ζεστή ένδειξη που δεν φαινόταν — ___ τους 52 °C.' },
                    options: [
                        { word: { en: 'reveals', el: 'αποκαλύπτει' }, ok: true },
                        { word: { en: 'conceals', el: 'κρύβει' }, ok: false, why: { en: 'to conceal is to hide something — but the scan shows the 52 °C reading, it does not hide it.', el: 'το «κρύβει» σημαίνει αποκρύπτει κάτι — όμως η σάρωση δείχνει την ένδειξη των 52 °C, δεν την κρύβει.' } },
                        { word: { en: 'lowers', el: 'μειώνει' }, ok: false, why: { en: 'to lower is to bring a value down — but the scan only measures the 52 °C, it does not change it.', el: 'το «μειώνει» σημαίνει ρίχνει μια τιμή — όμως η σάρωση απλώς μετρά τους 52 °C, δεν τους αλλάζει.' } }
                    ]
                }
            },
            // Blank limitation fields on the wall-hung checklist — the missing customer briefing.
            blank_limitation_fields: {
                anim: 'mark', anchor: { x: 140, y: 245 }, status: 'info', order: 4,
                mark: { w: 94, h: 127, text: { en: 'FIELDS BLANK', el: 'ΚΕΝΑ ΠΕΔΙΑ' }, dy: 146 }, ringOff: { x: 120, y: 0 },
                reading: { en: 'FIELDS blank', el: 'ΠΕΔΙΑ κενά' },
                observed: { en: 'limitation fields empty', el: 'κενά πεδία περιορισμών' },
                expected: { en: 'filled in', el: 'συμπληρωμένα' },
                judge: {
                    q: { en: 'Limitation fields on the checklist?', el: 'Πεδία περιορισμών στη λίστα;' },
                    opts: [
                        { label: { en: 'Blank', el: 'Κενά' }, ok: true },
                        { label: { en: 'Completed', el: 'Συμπληρωμένα' }, ok: false, why: { en: '“Completed” would mean an entry in each limitation field — but the fields on the checklist are empty.', el: 'το «Συμπληρωμένα» θα σήμαινε καταχώριση σε κάθε πεδίο περιορισμών — όμως τα πεδία στη λίστα είναι κενά.' } }
                    ]
                },
                note: {
                    term: { en: 'omitted', el: 'παραλείφθηκαν' },
                    gloss: { en: 'left out, not filled in', el: 'παραλείφθηκαν, δεν συμπληρώθηκαν' },
                    pre: { en: 'The limitation fields on the checklist were ', el: 'Τα πεδία περιορισμών στη λίστα ' },
                    post: { en: ', left with no entries.', el: ', χωρίς καμία καταχώριση.' },
                    hint: { en: 'Left out and not filled in — the fields were ___.', el: 'Έμειναν έξω, ασυμπλήρωτα — τα πεδία ___.' },
                    options: [
                        { word: { en: 'omitted', el: 'παραλείφθηκαν' }, ok: true },
                        { word: { en: 'completed', el: 'συμπληρώθηκαν' }, ok: false, why: { en: 'completed means filled in fully — but the fields were left blank, with no entries.', el: 'το «συμπληρώθηκαν» σημαίνει γέμισαν πλήρως — όμως αυτά τα πεδία έμειναν κενά, χωρίς καμία καταχώριση.' } },
                        { word: { en: 'initialled', el: 'μονογραφήθηκαν' }, ok: false, why: { en: 'initialled means marked with initials to confirm an entry — but the fields carry no entries at all.', el: 'το «μονογραφήθηκαν» σημαίνει σημειώθηκαν με μονογραφή για επιβεβαίωση καταχώρισης — όμως αυτά τα πεδία δεν έχουν καμία καταχώριση.' } }
                    ]
                }
            },
            // Customer phone recording — disputed verbal claims.
            phone_recording_excerpt: {
                anim: 'mark', anchor: { x: 1135, y: 656 }, status: 'info', order: 5,
                mark: { w: 66, h: 110, text: { en: 'RECORDING', el: 'ΗΧΟΓΡΑΦΗΣΗ' }, dy: -128 }, ringOff: { x: -100, y: 4 },
                reading: { en: 'RECORDING', el: 'ΗΧΟΓΡΑΦΗΣΗ' },
                observed: { en: 'verbal claims, off-record', el: 'προφορικά, εκτός αρχείου' },
                expected: { en: 'in the written record', el: 'στο γραπτό αρχείο' },
                judge: {
                    q: { en: "Customer's claims vs the file?", el: 'Ισχυρισμοί πελάτη ως προς το αρχείο;' },
                    opts: [
                        { label: { en: 'Not in the record', el: 'Εκτός αρχείου' }, ok: true },
                        { label: { en: 'On file', el: 'Στο αρχείο' }, ok: false, why: { en: '“On file” would mean the claims appear in the written record — but they exist only as spoken statements on the recording.', el: 'το «Στο αρχείο» θα σήμαινε ότι οι ισχυρισμοί υπάρχουν στον γραπτό φάκελο — όμως υπάρχουν μόνο ως προφορικές δηλώσεις στην ηχογράφηση.' } }
                    ]
                },
                note: {
                    term: { en: 'undocumented', el: 'μη καταγεγραμμένοι' },
                    gloss: { en: 'not written down in any record', el: 'δεν έχουν καταγραφεί σε κανένα αρχείο' },
                    pre: { en: "The customer's verbal claims are ", el: 'Οι προφορικοί ισχυρισμοί του πελάτη είναι ' },
                    post: { en: ', appearing nowhere in the written file.', el: ', δεν εμφανίζονται πουθενά στο γραπτό αρχείο.' },
                    hint: { en: 'Spoken but never written into any record — the claims are ___.', el: 'Ειπώθηκαν αλλά δεν γράφτηκαν πουθενά — οι ισχυρισμοί είναι ___.' },
                    options: [
                        { word: { en: 'undocumented', el: 'μη καταγεγραμμένοι' }, ok: true },
                        { word: { en: 'recorded', el: 'καταγεγραμμένοι' }, ok: false, why: { en: 'recorded means written down in a record — but the verbal claims appear nowhere in the written file.', el: 'το «καταγεγραμμένοι» σημαίνει γραμμένοι σε αρχείο — όμως αυτοί οι προφορικοί ισχυρισμοί δεν εμφανίζονται πουθενά στο γραπτό αρχείο.' } },
                        { word: { en: 'filed', el: 'αρχειοθετημένοι' }, ok: false, why: { en: 'filed means placed and stored in the records — but the claims are not in the file at all.', el: 'το «αρχειοθετημένοι» σημαίνει τοποθετημένοι και φυλαγμένοι στα αρχεία — όμως αυτοί οι ισχυρισμοί δεν βρίσκονται καθόλου στο αρχείο.' } }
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
