/**
 * AR scene config — HVAC & Refrigeration · Scenario 03 · Location 1 · Customer View.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * The customer's side of the documentation dispute (companion to technician_view):
 * the apartment overheats because the undersized / airflow-choked AC can't cope, and
 * the customer has built a consumer-protection case. The single physical heat element
 * is the apartment getting hot (window: 36°C outside, the flat won't cool) → `thermal`.
 * The rest are DOCUMENTS (diary, salesperson email, consumer-law printout, call log) —
 * genuine paper evidence, so the AR scan-reticle `mark` is the correct treatment
 * (animating an email/printout as heat/leak/etc. would be wrong, not "more effort").
 *
 * `salesperson_email_promise` is the root — the binding written promise the legal
 * claim turns on. Anchors derived from the neutral target art (1200×800).
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-03',
        locationId: 'customer_view',
        locationIndex: 1,
        targetImg: 'images/scenes/hvac-refrigeration-03_customer_view_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // Living-room evidence: documents, devices and the NEIGHBOUR STATEMENT note
        // (a non-fault prop) — exactly the "card covers the memo" case keepClear fixes.
        keepClear: [
            { x: 33, y: 358, w: 120, h: 184 },   // CALL LOG phone (left stool)
            { x: 280, y: 573, w: 184, h: 92 },   // TEMP DIARY note (coffee table)
            { x: 563, y: 258, w: 194, h: 196 },  // GR CONSUMER LAW printout
            { x: 793, y: 163, w: 152, h: 92 },   // NEIGHBOUR STATEMENT sticky note
            { x: 963, y: 175, w: 230, h: 282 },  // window + OUTDOOR 36°C readout
            { x: 883, y: 593, w: 238, h: 100 }   // EMAIL — SALESPERSON laptop
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): a marker runs over the diary's
        // days, the email's promise and the two articles, the call log's five
        // unanswered calls light up one by one, and the sun outside burns.
        lively: {
            students: true,
            glows: [{ x: 1029, y: 198, rx: 48, color: '#ffe060', min: 0.12, max: 0.38, period: 3.4 }],
            visuals: {
                // The diary's four days, Jul 8 to Jul 11.
                customer_temp_diary: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 386, y: 604, w: 86, h: 10 }, { x: 380.5, y: 614, w: 75, h: 10 },
                        { x: 383, y: 624, w: 80, h: 10 }, { x: 383, y: 634, w: 80, h: 10 }
                    ]
                },
                // The email's three lines of promise, on the laptop.
                salesperson_email_promise: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 990, y: 631, w: 92, h: 11 }, { x: 986.5, y: 643, w: 85, h: 11 }, { x: 984, y: 655, w: 82, h: 11 }
                    ]
                },
                // The two articles' headings (the printout is turned -2 degrees).
                consumer_law_printout: {
                    kind: 'highlight', base: 'hide', items: [
                        { x: 614, y: 310, w: 54, h: 12, rotate: -2 }, { x: 616.5, y: 388, w: 53, h: 12, rotate: -2 }
                    ]
                },
                // The call log's five "no reply" lines (the phone at 38, 358; lines 13 apart).
                service_call_history: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 81, y: 419, w: 64, h: 7 }, { x: 81, y: 432, w: 64, h: 7 }, { x: 81, y: 445, w: 64, h: 7 },
                        { x: 81, y: 458, w: 64, h: 7 }, { x: 81, y: 471, w: 64, h: 7 }
                    ]
                }
            }
        },

        // `reading`/`observed`/`expected` feed the Inspection Findings band; `judge`
        // is the observation-level question (flag-it option first; `ok:true` marks
        // the ACCURATE call). `note` is the Finding Builder (ESP language task): a
        // vocab term + gloss, then a professional finding sentence with ONE blank
        // (pre + [option] + post) targeting useful vocational/professional English
        // NOT printed on the marker; `ok:true` makes the finding true + professional,
        // the others are plausible ESP confusions. Observation/document-level only —
        // it reports what a record SAYS or what is observed; NEVER the cause or fix.
        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the living room's wall deep in
        // the card, its window opening onto the hot street far behind, the
        // AC and the papers standing proud of the wall, the furniture on the
        // floor in front.
        depth: {
            students: true,
            wall: { y: 640, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Wall + skirting + wood floor', pick: [2, 3] }, { section: 'Rug under the seating corner' }],
            hole: { x: 995, y: 160, w: 190, h: 292, r: 0 },
            parts: [
                { id: 'outside', section: '── Right window', children: [2, 3, 4, 5, 6], z: -900, behind: true, pad: 170, box: { x: 997, y: 162, w: 186, h: 288 } },
                { id: 'glass', section: '── Right window', children: [7, 8], z: -430, box: { x: 993, y: 158, w: 201, h: 298 }, clues: ['neighbor_heat_testimony'] },
                { id: 'picture', section: 'Framed picture', z: -416, thick: 8, shadow: true, box: { x: 297, y: 203, w: 129, h: 102 } },
                { id: 'testimony', section: 'Neighbour written testimony', z: -414, shadow: true, box: { x: 786, y: 156, w: 162, h: 81 } },
                { id: 'printout', section: 'Consumer law printout', z: -412, shadow: true, box: { x: 576, y: 262, w: 173, h: 174 }, clues: ['consumer_law_printout'] },
                { id: 'ac', section: 'Indoor split AC on wall', z: -388, thick: 40, shadow: true, box: { x: 536, y: 176, w: 248, h: 68 } },
                { id: 'sofa', section: '── Sofa + coffee table', base: 682, thick: 70, shadow: true, box: { x: 139, y: 475, w: 417, h: 209 } },
                { id: 'plant', section: 'Potted plant between sofa and desk', base: 690, thick: 20, shadow: true, box: { x: 533, y: 490, w: 136, h: 193 } },
                { id: 'side', section: '── Side table with the customer', base: 700, thick: 16, shadow: true, box: { x: 19, y: 355, w: 164, h: 347 }, clues: ['service_call_history'] },
                { id: 'table', section: 'Coffee table with the temperature diary', base: 720, thick: 24, shadow: true, box: { x: 293, y: 577, w: 206, h: 145 }, clues: ['customer_temp_diary'] },
                { id: 'desk', section: '── Desk with the laptop', base: 782, thick: 20, shadow: true, box: { x: 885, y: 581, w: 234, h: 203 }, clues: ['salesperson_email_promise'] }
            ]
        },

        visuals: {
            // Daily temperature diary propped on the coffee table — the customer's own record.
            customer_temp_diary: {
                anim: 'mark', anchor: { x: 396, y: 650 }, status: 'info', order: 1,
                mark: { w: 104, h: 74, text: { en: 'TEMP DIARY', el: 'ΗΜΕΡΟΛ. ΘΕΡΜΟΚΡ.' }, dy: -96 }, ringOff: { x: 180, y: -4 },
                reading: { en: 'TEMP DIARY', el: 'ΗΜΕΡΟΛ. ΘΕΡΜΟΚΡ.' },
                observed: { en: 'daily highs logged', el: 'καταγρ. καθημ. μέγιστα' },
                expected: { en: 'within comfort range', el: 'εντός άνεσης' },
                judge: {
                    q: { en: 'Logged room temperatures?', el: 'Καταγεγρ. θερμοκρασίες;' },
                    opts: [
                        { label: { en: 'Above comfort', el: 'Πάνω από την άνεση' }, ok: true },
                        { label: { en: 'Within comfort', el: 'Εντός άνεσης' }, ok: false, why: { en: '“Within comfort” would mean daily highs inside the comfort range — but the diary shows highs above it every day.', el: 'το «Εντός άνεσης» θα σήμαινε ημερήσια μέγιστα μέσα στο όριο άνεσης — όμως το ημερολόγιο δείχνει μέγιστα πάνω από αυτό κάθε μέρα.' } }
                    ]
                },
                note: {
                    term: { en: 'documents', el: 'καταγράφει' },
                    gloss: { en: 'records in writing as evidence', el: 'καταγράφει γραπτά ως αποδεικτικό' },
                    pre: { en: "The customer's temperature diary ", el: 'Το ημερολόγιο θερμοκρασίας του πελάτη ' },
                    post: { en: ' daily highs above the comfort range.', el: ' καθημερινά μέγιστα πάνω από το όριο άνεσης.' },
                    hint: { en: 'The diary records the highs in writing as evidence — it ___ them.', el: 'Το ημερολόγιο καταγράφει τα μέγιστα γραπτά ως απόδειξη — τα ___.' },
                    options: [
                        { word: { en: 'documents', el: 'καταγράφει' }, ok: true },
                        { word: { en: 'omits', el: 'παραλείπει' }, ok: false, why: { en: 'to omit is to leave something out — but the diary writes the highs down, it does not skip them.', el: 'το «παραλείπει» σημαίνει αφήνει κάτι έξω — όμως το ημερολόγιο γράφει τα μέγιστα, δεν τα παραλείπει.' } },
                        { word: { en: 'disputes', el: 'αμφισβητεί' }, ok: false, why: { en: 'to dispute is to argue against something — but the diary simply records the highs, it does not challenge them.', el: 'το «αμφισβητεί» σημαίνει αντιτίθεται σε κάτι — όμως το ημερολόγιο απλώς σημειώνει τα μέγιστα, δεν τα αμφισβητεί.' } }
                    ]
                }
            },
            // Salesperson's written "will perfectly cool your 45 m²" email — the ROOT (binding promise).
            salesperson_email_promise: {
                anim: 'mark', anchor: { x: 1002, y: 683 }, status: 'beacon', order: 2, root: true,
                mark: { w: 118, h: 103, text: { en: 'BINDING PROMISE', el: 'ΓΡΑΠΤΗ ΔΕΣΜΕΥΣΗ' }, dy: -122 }, ringOff: { x: -152, y: -24 },
                reading: { en: 'PROMISE in writing', el: 'ΥΠΟΣΧΕΣΗ γραπτή' },
                observed: { en: 'written cooling promise', el: 'γραπτή υπόσχεση ψύξης' },
                expected: { en: 'matches what was sold', el: 'συμφωνεί με την πώληση' },
                judge: {
                    q: { en: "Salesperson's cooling claim?", el: 'Ισχυρισμός πωλητή για ψύξη;' },
                    opts: [
                        { label: { en: 'In writing (binding)', el: 'Γραπτή (δεσμευτική)' }, ok: true },
                        { label: { en: 'Verbal only', el: 'Μόνο προφορική' }, ok: false, why: { en: '“Verbal only” would mean a spoken promise with nothing on paper — but the salesperson made the cooling promise in an email.', el: 'το «Μόνο προφορική» θα σήμαινε υπόσχεση μόνο με λόγια, χωρίς τίποτα γραπτό — όμως ο πωλητής έδωσε την υπόσχεση ψύξης σε email.' } }
                    ]
                },
                note: {
                    term: { en: 'guarantees', el: 'εγγυάται' },
                    gloss: { en: 'promises firmly, as a binding commitment', el: 'υπόσχεται σταθερά, ως δεσμευτική δέσμευση' },
                    pre: { en: "The salesperson's email ", el: 'Το email του πωλητή ' },
                    post: { en: ' in writing to fully cool the apartment.', el: ' γραπτώς πλήρη ψύξη του διαμερίσματος.' },
                    hint: { en: 'A firm, binding written promise — the email ___ it.', el: 'Μια σταθερή, δεσμευτική γραπτή υπόσχεση — το email ___.' },
                    options: [
                        { word: { en: 'guarantees', el: 'εγγυάται' }, ok: true },
                        { word: { en: 'denies', el: 'αρνείται' }, ok: false, why: { en: 'to deny is to refuse or reject something — but the email makes the cooling promise, it does not refuse it.', el: 'το «αρνείται» σημαίνει απορρίπτει ή αποποιείται κάτι — όμως το email δίνει την υπόσχεση ψύξης, δεν την αρνείται.' } },
                        { word: { en: 'questions', el: 'αμφισβητεί' }, ok: false, why: { en: 'to question is to express doubt about something — but the email states the cooling promise firmly, it does not doubt it.', el: 'το «αμφισβητεί» σημαίνει εκφράζει αμφιβολία για κάτι — όμως το email δηλώνει σταθερά την υπόσχεση ψύξης, δεν την αμφισβητεί.' } }
                    ]
                }
            },
            // Apartment heat — the summer city pours through the window glass → thermal heat-map
            // centred on the window; readout chip rests on the sill, clear of the OUT module.
            neighbor_heat_testimony: {
                anim: 'thermal', anchor: { x: 1090, y: 306 }, status: 'danger', order: 3,
                mark: { r: 120, text: { en: 'OUTDOOR 36°C · FLAT HOT', el: 'ΕΞΩ 36°C · ΜΕΣΑ ΖΕΣΤΗ' }, dy: 172 }, ringOff: { x: -156, y: 0 },
                reading: { en: '36°C outside', el: '36°C έξω' },
                observed: { en: 'flat stays hot', el: 'το διαμέρισμα ζεσταίνεται' },
                expected: { en: 'cools to setpoint', el: 'ψύξη στο setpoint' },
                judge: {
                    q: { en: 'Does the apartment cool?', el: 'Ψύχεται το διαμέρισμα;' },
                    opts: [
                        { label: { en: "Won't cool", el: 'Δεν ψύχεται' }, ok: true },
                        { label: { en: 'Cools fine', el: 'Ψύχεται κανονικά' }, ok: false, why: { en: '“Cools fine” would mean the flat reaches its setpoint — but with 36 °C outside it stays hot and never gets there.', el: 'το «Ψύχεται κανονικά» θα σήμαινε ότι το διαμέρισμα φτάνει το setpoint — όμως με 36 °C έξω μένει ζεστό και δεν το φτάνει ποτέ.' } }
                    ]
                },
                note: {
                    term: { en: 'remains', el: 'παραμένει' },
                    gloss: { en: 'continues to stay in the same state', el: 'συνεχίζει να μένει στην ίδια κατάσταση' },
                    pre: { en: 'With 36 °C outside, the apartment ', el: 'Με 36 °C έξω, το διαμέρισμα ' },
                    post: { en: ' hot and never reaches the setpoint.', el: ' ζεστό και δεν φτάνει ποτέ το setpoint.' },
                    hint: { en: 'It keeps staying hot — the apartment ___ hot.', el: 'Συνεχίζει να μένει ζεστό — το διαμέρισμα ___ ζεστό.' },
                    options: [
                        { word: { en: 'remains', el: 'παραμένει' }, ok: true },
                        { word: { en: 'cools', el: 'ψύχεται' }, ok: false, why: { en: 'to cool is to drop in temperature — but the apartment stays hot and never reaches the setpoint.', el: 'το «ψύχεται» σημαίνει πέφτει η θερμοκρασία — όμως το διαμέρισμα μένει ζεστό και δεν φτάνει ποτέ το setpoint.' } },
                        { word: { en: 'chills', el: 'κρυώνει' }, ok: false, why: { en: 'to chill is to become cold — but the apartment is staying hot, not turning cold.', el: 'το «κρυώνει» σημαίνει γίνεται κρύο — όμως το διαμέρισμα μένει ζεστό, δεν κρυώνει.' } }
                    ]
                }
            },
            // Greek consumer-law printout pinned below the AC — the legal basis. Chip below
            // the sheet (never on its text), ring on the clear wall to its right.
            consumer_law_printout: {
                anim: 'mark', anchor: { x: 660, y: 352 }, status: 'info', order: 4,
                mark: { w: 86, h: 86, text: { en: 'ART. 534 / 540', el: 'ΑΡΘ. 534 / 540' }, dy: 112, rotate: -2 }, ringOff: { x: -160, y: 0 },
                reading: { en: 'ART. 534 / 540', el: 'ΑΡΘ. 534 / 540' },
                observed: { en: 'consumer-law articles cited', el: 'άρθρα προστ. καταναλωτή' },
                expected: { en: 'legal basis on file', el: 'νομική βάση στο αρχείο' },
                judge: {
                    q: { en: 'Consumer-law basis?', el: 'Νομική βάση καταναλωτή;' },
                    opts: [
                        { label: { en: 'Missing', el: 'Απουσιάζει' }, ok: false, why: { en: '“Missing” would mean no legal basis in the file — but the printout names consumer-law articles 534 and 540.', el: 'το «Απουσιάζει» θα σήμαινε ότι δεν υπάρχει νομική βάση στον φάκελο — όμως το έντυπο αναφέρει τα άρθρα 534 και 540 περί καταναλωτή.' } },
                        { label: { en: 'Documented', el: 'Τεκμηριωμένη' }, ok: true }
                    ]
                },
                note: {
                    term: { en: 'cites', el: 'επικαλείται' },
                    gloss: { en: 'refers to officially, in support', el: 'παραθέτει επίσημα, ως στήριγμα' },
                    pre: { en: 'The printout ', el: 'Το έντυπο ' },
                    post: { en: ' consumer-law articles 534 and 540 as the legal basis.', el: ' τα άρθρα 534 και 540 περί καταναλωτή ως νομική βάση.' },
                    hint: { en: 'It refers to the law articles officially in support — it ___ them.', el: 'Παραθέτει επίσημα τα άρθρα προς στήριξη — τα ___.' },
                    options: [
                        { word: { en: 'cites', el: 'επικαλείται' }, ok: true },
                        { word: { en: 'ignores', el: 'αγνοεί' }, ok: false, why: { en: 'to ignore is to pay no attention to something — but the printout names articles 534 and 540, it does not overlook them.', el: 'το «αγνοεί» σημαίνει δεν δίνει σημασία σε κάτι — όμως το έντυπο αναφέρει τα άρθρα 534 και 540, δεν τα παραβλέπει.' } },
                        { word: { en: 'repeals', el: 'καταργεί' }, ok: false, why: { en: 'to repeal is to cancel a law — but a printout only quotes the articles, it has no power to abolish them.', el: 'το «καταργεί» σημαίνει ακυρώνει έναν νόμο — όμως ένα έντυπο απλώς παραθέτει τα άρθρα, δεν έχει τη δύναμη να τα καταργήσει.' } }
                    ]
                }
            },
            // Five unanswered service calls on the phone propped on the side table.
            service_call_history: {
                anim: 'mark', anchor: { x: 101, y: 529 }, status: 'info', order: 5,
                mark: { w: 83, h: 175, text: { en: '5 UNANSWERED', el: '5 ΑΝΑΠΑΝΤΗΤΕΣ' }, dy: -194 }, ringOff: { x: 98, y: -42 },
                reading: { en: '5 UNANSWERED', el: '5 ΑΝΑΠΑΝΤΗΤΕΣ' },
                observed: { en: '5 calls, no reply', el: '5 κλήσεις, καμία απάντ.' },
                expected: { en: 'calls answered', el: 'απαντημένες κλήσεις' },
                judge: {
                    q: { en: 'Service calls?', el: 'Κλήσεις σέρβις;' },
                    opts: [
                        { label: { en: 'Unanswered', el: 'Αναπάντητες' }, ok: true },
                        { label: { en: 'Answered', el: 'Απαντημένες' }, ok: false, why: { en: '“Answered” would mean each call got a reply — but the log shows five calls with no reply at all.', el: 'το «Απαντημένες» θα σήμαινε ότι κάθε κλήση πήρε απάντηση — όμως το αρχείο δείχνει πέντε κλήσεις χωρίς καμία απάντηση.' } }
                    ]
                },
                note: {
                    term: { en: 'unacknowledged', el: 'χωρίς ανταπόκριση' },
                    gloss: { en: 'received no reply or confirmation', el: 'δεν έλαβαν καμία απάντηση ή επιβεβαίωση' },
                    pre: { en: 'Five logged service calls remain ', el: 'Πέντε καταγεγραμμένες κλήσεις σέρβις παραμένουν ' },
                    post: { en: ', with no reply at all.', el: ', χωρίς καμία απάντηση.' },
                    hint: { en: 'Five calls got no reply or confirmation — they remain ___.', el: 'Πέντε κλήσεις δεν έλαβαν απάντηση — παραμένουν ___.' },
                    options: [
                        { word: { en: 'unacknowledged', el: 'χωρίς ανταπόκριση' }, ok: true },
                        { word: { en: 'answered', el: 'απαντημένες' }, ok: false, why: { en: 'answered means a reply was received — but the five calls got no reply at all.', el: 'το «απαντημένες» σημαίνει ότι ελήφθη απάντηση — όμως αυτές οι πέντε κλήσεις δεν έλαβαν καμία απάντηση.' } },
                        { word: { en: 'resolved', el: 'επιλυμένες' }, ok: false, why: { en: 'resolved means the matter was settled — but with no reply at all, nothing has been settled.', el: 'το «επιλυμένες» σημαίνει ότι το ζήτημα διευθετήθηκε — όμως χωρίς καμία απάντηση, τίποτα δεν διευθετήθηκε.' } }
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
