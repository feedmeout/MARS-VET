/**
 * AR scene config — HVAC & Refrigeration · Scenario 02 · Location 0 · Freezer Interior (failed).
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Forensic scene: a walk-in freezer found at +8°C after an overnight compressor
 * failure. The learner reconstructs what happened from the evidence. Role jigsaw
 * (from each hotspot's roleVisibility): everyone sees the critical +8°C reading;
 * navigator/narrator get the dry coils (the key "no refrigerant flowed" clue),
 * recorder/critic get the thawed inventory, narrator/recorder get the floor water,
 * and navigator/critic get the alarm-timeline placard. No single fault is flagged
 * `root` (the "root cause" is the compressor next door, Location 1), so every role
 * gets the "share with your team" nudge.
 *
 * Anchors derived from the neutral target art (1200×800), not the data's sceneX/Y.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-02',
        locationId: 'freezer_interior',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-02_freezer_interior_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        // The shelving + thawed stock is the inspected inventory, not a prop.
        keepClear: [
            { x: 172, y: 142, w: 282, h: 92 },   // evaporator unit
            { x: 702, y: 138, w: 182, h: 96 },   // digital freezer-temperature display
            { x: 68, y: 273, w: 224, h: 184 }    // ALARM TIMELINE placard
        ],

        // Lively clues (js/ar-lively.js; owner's go-ahead of 28 November 2026
        // for every station, seam LIVELY-ALL): the display shows its reading,
        // a drop runs down the printed drip into the pool, and the 5-hour gap
        // is stamped on the timeline; the thawed cartons and tubs drip.
        lively: {
            students: true,
            visuals: {
                // The display's screen (715, 148, 150 x 40), blank on the print.
                freezer_temp_critical: {
                    kind: 'screen', x: 715, y: 148, w: 150, h: 40, rx: 2,
                    lines: [{ text: { en: '+8°C', el: '+8°C' }, size: 22 }]
                },
                // The middle tray's drip (x 555-565, y 606-698) and where it lands.
                floor_water_evidence: { kind: 'ripple', base: 'hide', x: 560, y: 699, rx: 44, ry: 4, from: { x: 560, y: 612 } },
                // On the placard's empty ruled lines (y 404 and 420), under the times.
                alarm_timeline_placard: { kind: 'stamp', base: 'hide', x: 180, y: 418, w: 136, h: 38, rotate: -6 },
                // The thawed stock's drips, as printed: the three cartons' soaked bases and
                // the two tubs (the shelving at 380, 290).
                thawed_inventory_damage: {
                    kind: 'drips', base: 'hide', points: [
                        { x: 436, y: 396, len: 16, color: '#5a3a22' }, { x: 556, y: 396, len: 14, color: '#5a3a22' },
                        { x: 669, y: 396, len: 15, color: '#5a3a22' },
                        { x: 430, y: 506, len: 18, color: '#efe6d2' }, { x: 530, y: 506, len: 16, color: '#caa173' }
                    ]
                }
            }
        },

        // The 3D room (js/ar-depth.js; owner's go-ahead of 28 November 2026
        // for every station, seam DEPTH-ALL): the freezer's back wall deep in
        // the card, the evaporator and the display standing proud of it, the
        // shelving in front with its drips, the puddle at its foot.
        depth: {
            students: true,
            wall: { y: 690, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor', exact: true }],
            parts: [
                { id: 'placard', section: 'Alarm / timeline placard', z: -408, shadow: true, box: { x: 76, y: 276, w: 208, h: 168 }, clues: ['alarm_timeline_placard'] },
                { id: 'display', section: 'Temperature display', z: -396, thick: 14, shadow: true, box: { x: 701, y: 134, w: 178, h: 98 }, clues: ['freezer_temp_critical'] },
                { id: 'evaporator', section: 'Evaporator on ceiling', z: -372, thick: 36, shadow: true, box: { x: 176, y: 142, w: 268, h: 88 }, clues: ['dry_evaporator_coils'] },
                { id: 'puddle', section: 'Floor water puddle', z: -300, box: { x: 236, y: 661, w: 550, h: 45 } },
                { id: 'shelving', section: 'Shelving', z: -262, thick: 50, shadow: true, box: { x: 377, y: 283, w: 366, h: 352 }, clues: ['thawed_inventory_damage'] },
                { id: 'drips', section: 'Drips from meat shelf', z: -262, box: { x: 442, y: 600, w: 237, h: 105 }, clues: ['floor_water_evidence'] }
            ]
        },

        visuals: {
            // Critical temperature — thermal heat-map over the failed freezer zone (the space is
            // warm: +8°C vs −18°C target), reading carried in the tag. Re-mapped from a digital
            // gauge so the whole zone reads as "hot / failed", not just a number.
            freezer_temp_critical: {
                anim: 'thermal', anchor: { x: 790, y: 183 }, status: 'danger', order: 1,
                // Ring left of the thermal halo: below it (y +92) a phone-scale ring grazed
                // the alarm-panel keep-clear and the displaced ring landed on the fault's
                // own '+8°C' readout chip at its beat (the iPhone-SE RING-TAG find).
                mark: { r: 110, text: { en: '+8°C · TARGET −18°C', el: '+8°C · ΣΤΟΧΟΣ −18°C' }, dx: 56, dy: 132 }, ringOff: { x: -150, y: 0 },
                reading: { en: '+8°C', el: '+8°C' },
                observed: { en: '+8°C now', el: '+8°C τώρα' },
                expected: { en: '−18°C target', el: 'στόχος −18°C' },
                judge: {
                    q: { en: 'Freezer temperature?', el: 'Θερμοκρασία καταψύκτη;' },
                    opts: [
                        { label: { en: 'Out of spec', el: 'Εκτός ορίων' }, ok: true },
                        { label: { en: 'Within spec', el: 'Εντός ορίων' }, ok: false, why: { en: '“Within spec” would mean a freezer at or near −18 °C — but the reading is +8 °C.', el: 'το «Εντός ορίων» θα σήμαινε καταψύκτη στους −18 °C ή κοντά σε αυτούς — όμως η ένδειξη είναι +8 °C.' } }
                    ]
                },
                note: {
                    term: { en: 'soared', el: 'εκτιναχθεί' },
                    gloss: { en: 'risen sharply and far', el: 'ανέβηκε απότομα και πολύ' },
                    pre: { en: 'The freezer has ', el: 'Ο καταψύκτης έχει ' },
                    post: { en: ' to +8 °C, far above the −18 °C target.', el: ' στους +8 °C, πολύ πάνω από τον στόχο των −18 °C.' },
                    hint: { en: '+8 is far hotter than −18 — the temperature has ___.', el: 'Οι +8 είναι πολύ πιο ζεστά από τους −18 — η θερμοκρασία έχει ___.' },
                    options: [
                        { word: { en: 'soared', el: 'εκτιναχθεί' }, ok: true },
                        { word: { en: 'dropped', el: 'πέσει' }, ok: false, why: { en: 'to drop is to fall to a lower level — but +8 °C is far hotter than the −18 °C target, not colder.', el: 'το «πέσει» σημαίνει κατεβαίνει σε χαμηλότερο επίπεδο — όμως οι +8 °C είναι πολύ πιο ζεστά από τον στόχο των −18 °C, όχι πιο κρύα.' } },
                        { word: { en: 'stabilised', el: 'σταθεροποιηθεί' }, ok: false, why: { en: 'to stabilise is to hold steady at the right level — but the reading has gone far above target.', el: 'το «σταθεροποιηθεί» σημαίνει κρατιέται σταθερά στο σωστό επίπεδο — όμως αυτή η ένδειξη έχει ανέβει πολύ πάνω από τον στόχο.' } }
                    ]
                }
            },
            // Dry evaporator coils (ceiling unit) — the decisive "no refrigerant flowed" clue.
            dry_evaporator_coils: {
                anim: 'mark', anchor: { x: 310, y: 186 }, status: 'danger', order: 2,
                mark: { w: 134, h: 44, text: { en: 'NO FROST', el: 'ΧΩΡΙΣ ΠΑΓΟ' }, dy: -96 }, ringOff: { x: 172, y: 0 },
                reading: { en: 'NO FROST', el: 'ΧΩΡΙΣ ΠΑΓΟ' },
                observed: { en: 'coil bone dry', el: 'στεγνός εξατμιστής' },
                expected: { en: 'frosted in use', el: 'με πάγο σε λειτουργία' },
                judge: {
                    q: { en: 'Frost on the evaporator coil?', el: 'Πάγος στον εξατμιστή;' },
                    opts: [
                        { label: { en: 'None — coil dry', el: 'Καθόλου — στεγνός' }, ok: true },
                        { label: { en: 'Frosted', el: 'Με πάγο' }, ok: false, why: { en: '“Frosted” would mean a light layer of frost on a coil in use — but the coil is bone dry, with no frost at all.', el: 'το «Με πάγο» θα σήμαινε λεπτό στρώμα πάγου σε εξατμιστή που λειτουργεί — όμως ο εξατμιστής είναι κατάξερος, χωρίς καθόλου πάγο.' } }
                    ]
                },
                note: {
                    term: { en: 'bare', el: 'γυμνός' },
                    gloss: { en: 'uncovered, nothing on the surface', el: 'ακάλυπτος, χωρίς τίποτα στην επιφάνεια' },
                    pre: { en: 'The evaporator coil is completely ', el: 'Ο εξατμιστής είναι εντελώς ' },
                    post: { en: ', with no frost at all.', el: ', χωρίς καθόλου πάγο.' },
                    hint: { en: 'No frost anywhere — the coil surface is ___.', el: 'Πάγος πουθενά — η επιφάνεια του εξατμιστή είναι ___.' },
                    options: [
                        { word: { en: 'bare', el: 'γυμνός' }, ok: true },
                        { word: { en: 'frosted', el: 'παγωμένος' }, ok: false, why: { en: 'frosted means covered in a layer of frost — but the coil has no frost at all, it is bone dry.', el: 'το «παγωμένος» σημαίνει καλυμμένος με στρώμα πάγου — όμως αυτός ο εξατμιστής δεν έχει καθόλου πάγο, είναι εντελώς στεγνός.' } },
                        { word: { en: 'blocked', el: 'φραγμένος' }, ok: false, why: { en: 'blocked means clogged so nothing can pass — but the coil surface is simply uncovered and dry, not obstructed.', el: 'το «φραγμένος» σημαίνει βουλωμένος ώστε να μην περνά τίποτα — όμως η επιφάνεια του εξατμιστή είναι απλώς ακάλυπτη και στεγνή, όχι μπλοκαρισμένη.' } }
                    ]
                }
            },
            // Thawed inventory — reticle hugs the full shelving unit; ring above it.
            thawed_inventory_damage: {
                anim: 'mark', anchor: { x: 560, y: 460 }, status: 'info', order: 3,
                mark: { w: 186, h: 176 }, ringOff: { x: 0, y: -226 },
                reading: { en: 'STOCK thawed', el: 'ΕΜΠΟΡΕΥΜΑ ξεπαγωμένο' },
                observed: { en: 'product thawed', el: 'ξεπαγωμένο προϊόν' },
                expected: { en: 'frozen solid', el: 'πλήρως κατεψυγμένο' },
                judge: {
                    q: { en: 'Stored product condition?', el: 'Κατάσταση αποθηκευμένου προϊόντος;' },
                    opts: [
                        { label: { en: 'Thawed', el: 'Ξεπαγωμένο' }, ok: true },
                        { label: { en: 'Frozen', el: 'Κατεψυγμένο' }, ok: false, why: { en: '“Frozen” would mean product still frozen hard — but the stock has thawed and lost its frozen state.', el: 'το «Κατεψυγμένο» θα σήμαινε προϊόν ακόμη παγωμένο και σκληρό — όμως το εμπόρευμα έχει ξεπαγώσει.' } }
                    ]
                },
                note: {
                    term: { en: 'softened', el: 'μαλακώσει' },
                    gloss: { en: 'gone soft, no longer firm or solid', el: 'μαλάκωσε, δεν είναι πια σφιχτό/στερεό' },
                    pre: { en: 'The frozen product has ', el: 'Το κατεψυγμένο προϊόν έχει ' },
                    post: { en: ' and lost its solid frozen state.', el: ' και έχασε τη στερεή κατάστασή του.' },
                    hint: { en: 'No longer firm or solid — the product has ___.', el: 'Δεν είναι πια σφιχτό ή στερεό — το προϊόν έχει ___.' },
                    options: [
                        { word: { en: 'softened', el: 'μαλακώσει' }, ok: true },
                        { word: { en: 'hardened', el: 'σκληρύνει' }, ok: false, why: { en: 'to harden is to become firm and solid — but the product has gone soft and lost its frozen state.', el: 'το «σκληρύνει» σημαίνει γίνεται σφιχτό και στερεό — όμως αυτό το προϊόν μαλάκωσε κι έχασε τη στερεή του κατάσταση.' } },
                        { word: { en: 'set', el: 'πήξει' }, ok: false, why: { en: 'to set is to firm up into a solid state — but the product has gone the other way, softening and thawing.', el: 'το «πήξει» σημαίνει στερεοποιείται — όμως αυτό το προϊόν πήγε αντίθετα, μαλάκωσε και ξεπάγωσε.' } }
                    ]
                }
            },
            // Standing meltwater on the floor — ring beside the puddle, clear of the shelving.
            floor_water_evidence: {
                anim: 'mark', anchor: { x: 560, y: 652 }, status: 'info', order: 4,
                mark: { w: 120, h: 54 }, ringOff: { x: -110, y: 0 },
                reading: { en: 'WATER on floor', el: 'ΝΕΡΟ στο δάπεδο' },
                observed: { en: 'meltwater pooled', el: 'λιωμένος πάγος' },
                expected: { en: 'dry floor', el: 'στεγνό δάπεδο' },
                judge: {
                    q: { en: 'Freezer floor?', el: 'Δάπεδο καταψύκτη;' },
                    opts: [
                        { label: { en: 'Wet', el: 'Βρεγμένο' }, ok: true },
                        { label: { en: 'Dry', el: 'Στεγνό' }, ok: false, why: { en: '“Dry” would mean a floor with no water on it — but meltwater is standing on the floor beneath the unit.', el: 'το «Στεγνό» θα σήμαινε δάπεδο χωρίς νερά — όμως κάτω από τη μονάδα υπάρχει νερό από λιωμένο πάγο.' } }
                    ]
                },
                note: {
                    term: { en: 'collected', el: 'μαζευτεί' },
                    gloss: { en: 'gathered together into one place', el: 'συγκεντρώθηκε σε ένα σημείο' },
                    pre: { en: 'Meltwater has ', el: 'Λιωμένος πάγος έχει ' },
                    post: { en: ' on the floor beneath the unit.', el: ' στο δάπεδο κάτω από τη μονάδα.' },
                    hint: { en: 'The meltwater gathered into a standing puddle — it has ___.', el: 'Ο λιωμένος πάγος μαζεύτηκε σε στάσιμη λιμνούλα — έχει ___.' },
                    options: [
                        { word: { en: 'collected', el: 'μαζευτεί' }, ok: true },
                        { word: { en: 'evaporated', el: 'εξατμιστεί' }, ok: false, why: { en: 'to evaporate is to turn to vapour and disappear — but the meltwater is still here, pooled on the floor.', el: 'το «εξατμιστεί» σημαίνει γίνεται ατμός κι εξαφανίζεται — όμως ο λιωμένος πάγος είναι ακόμη εδώ, λιμνάζει στο δάπεδο.' } },
                        { word: { en: 'dispersed', el: 'διασκορπιστεί' }, ok: false, why: { en: 'to disperse is to spread out and scatter away — but the water has gathered into one standing puddle.', el: 'το «διασκορπιστεί» σημαίνει απλώνεται κι εξαπλώνεται μακριά — όμως το νερό μαζεύτηκε σε μία στάσιμη λιμνούλα.' } }
                    ]
                }
            },
            // Alarm-timeline placard — the 5-hour silent gap.
            alarm_timeline_placard: {
                anim: 'mark', anchor: { x: 180, y: 360 }, status: 'info', order: 5,
                mark: { w: 104, h: 84, text: { en: 'GAP · 5 H', el: 'ΚΕΝΟ · 5 Ω.' }, dy: 104 }, ringOff: { x: 140, y: 0 },
                reading: { en: 'GAP · 5 h', el: 'ΚΕΝΟ · 5 ω.' },
                observed: { en: '5 h with no alarm', el: '5 ώρες χωρίς συναγερμό' },
                expected: { en: 'continuous logging', el: 'συνεχής καταγραφή' },
                judge: {
                    q: { en: 'Alarm log continuity?', el: 'Συνέχεια αρχείου συναγερμών;' },
                    opts: [
                        { label: { en: '5-hour gap', el: 'Κενό 5 ωρών' }, ok: true },
                        { label: { en: 'Unbroken', el: 'Συνεχές' }, ok: false, why: { en: '“Unbroken” would mean entries all through the night — but the log shows 5 hours with no alarm recorded.', el: 'το «Συνεχές» θα σήμαινε καταχωρίσεις όλη τη νύχτα — όμως το αρχείο δείχνει 5 ώρες χωρίς καμία καταγραφή συναγερμού.' } }
                    ]
                },
                note: {
                    term: { en: 'interrupted', el: 'διακόπηκε' },
                    gloss: { en: 'broken off, stopped part-way', el: 'διακόπηκε, σταμάτησε στη μέση' },
                    pre: { en: 'The alarm log was ', el: 'Το αρχείο συναγερμών ' },
                    post: { en: ' for 5 hours overnight, recording nothing.', el: ' για 5 ώρες τη νύχτα, χωρίς καμία καταγραφή.' },
                    hint: { en: 'The log stopped part-way and recorded nothing — it was ___.', el: 'Το αρχείο σταμάτησε στη μέση και δεν κατέγραψε τίποτα — ___.' },
                    options: [
                        { word: { en: 'interrupted', el: 'διακόπηκε' }, ok: true },
                        { word: { en: 'continuous', el: 'συνεχίστηκε' }, ok: false, why: { en: 'continuous means running without a break — but the log has a 5-hour gap where it recorded nothing.', el: 'το «συνεχίστηκε» σημαίνει τρέχει χωρίς διακοπή — όμως το αρχείο έχει κενό 5 ωρών όπου δεν κατέγραψε τίποτα.' } },
                        { word: { en: 'updated', el: 'ενημερώθηκε' }, ok: false, why: { en: 'updated means kept current with new entries — but for 5 hours the log recorded nothing at all.', el: 'το «ενημερώθηκε» σημαίνει κρατήθηκε επίκαιρο με νέες καταχωρήσεις — όμως για 5 ώρες το αρχείο δεν κατέγραψε απολύτως τίποτα.' } }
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
