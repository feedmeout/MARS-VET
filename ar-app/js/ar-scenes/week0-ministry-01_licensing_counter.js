/**
 * AR scene config — Week 0 (training) · Location 2 · The Licensing Counter.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Training jigsaw (from the location's hotspot.roleVisibility): everyone sees
 * the application form (the shared core), the navigator takes the queue
 * ticket, the critic examines the stamp, narrator+recorder read the
 * complaints-bell sign. Vocabulary targets the formal-application register
 * students need for the writing task (complete, served, approval, listened).
 */
(function () {
    var entry = {
        scenarioId: 'week0-ministry-01',
        locationId: 'licensing_counter',
        locationIndex: 1,
        targetImg: 'images/scenes/week0-ministry-01_licensing_counter_target.svg',

        // Props the CTA/ring/chip placement passes must not bury
        // (scene coords, 1200×800):
        keepClear: [
            { x: 520, y: 462, w: 160, h: 118 },  // the application form
            { x: 80,  y: 204, w: 140, h: 84 },   // complaints-bell sign
            { x: 856, y: 140, w: 256, h: 104 },  // NOW SERVING board
            { x: 250, y: 404, w: 124, h: 78 }    // stamp on its cushion
        ],

        // Lively clues (js/ar-lively.js): moving parts over the card art, in
        // the camera view, lined up with it (scene coords, read from the
        // _target.svg). students: true opens them to students as well as the
        // camera demo (owner's go-ahead of 27 November 2026; Week 0 is the
        // training scenario). Each shows its own clue's label, nothing more:
        // the form's five empty sections light up in turn, a ticket Nº 4
        // slides out of the dispenser, a magnifier shows what is engraved on
        // the stamp's handle, and the never-rung bell glints. The ceiling
        // lamps glow, and the NOW SERVING board's light blinks.
        lively: {
            students: true,
            glows: [
                { x: 240, y: 92, rx: 64, ry: 22, color: '#ffe9a8', min: 0.12, max: 0.34, period: 3.2 },
                { x: 960, y: 92, rx: 64, ry: 22, color: '#ffe9a8', min: 0.12, max: 0.34, period: 3.2, phase: 1.6 },
                { x: 878, y: 162, rx: 9, color: '#ff8a76', min: 0.15, max: 0.95, period: 1.3, blink: true }
            ],
            visuals: {
                // The form: translate(600,516) rotate(-3); sections at y -6, 7, 20, 33, 46 (numbered on the form).
                licence_form: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 599.5, y: 507.0, w: 140, h: 10, rotate: -3 }, { x: 600.2, y: 520.0, w: 140, h: 10, rotate: -3 },
                        { x: 600.9, y: 533.0, w: 140, h: 10, rotate: -3 }, { x: 601.6, y: 546.0, w: 140, h: 10, rotate: -3 },
                        { x: 602.3, y: 558.9, w: 140, h: 10, rotate: -3 }
                    ]
                },
                // The dangling ticket: translate(1008,396) translate(0,42) rotate(5), 44 x 30; the slot's lower edge y 425.
                queue_dispenser: { kind: 'ticket', base: 'hide', x: 1008, y: 438, w: 44, h: 30, rotate: 5, slotY: 425, text: 'Nº 4' },
                // The lens off the stamp's left, over the counter (its ring sits above the stamp); the line to the handle.
                stavroulas_stamp: { kind: 'loupe', base: 'hide', x: 228, y: 474, r: 34, to: { x: 305, y: 398 } },
                // The bell: translate(150,316), its dome from y 322 to 350.
                complaints_bell: {
                    kind: 'glint', base: 'hide', points: [
                        { x: 137, y: 334, s: 8 }, { x: 163, y: 341, s: 6 }, { x: 150, y: 317, s: 5 }, { x: 171, y: 330, s: 4 }
                    ]
                }
            }
        },

        // The 3D room (js/ar-depth.js; docs/AR_SCENE_PLAYBOOK.md section 5f;
        // the calibration office's config explains the fields). The back
        // wall stands 430 units deep and the floor comes forward to 200 units
        // in front of the card; the clerk stands behind the counter
        // (her figure goes on down behind it, `extend`); the bell's shelf
        // stands off the wall under its sign; the rope is in front; and
        // Inspector Pixel hovers out in front of the card itself (z > 0),
        // its shadow left on the wall.
        depth: {
            students: true,
            wall: { y: 520, z: -430 },
            floorNear: 200,
            floor: [{ section: 'ROOM SHELL', pick: [2] }, { section: 'marble floor tiles' }],
            front: [{ section: 'soft vignette' }],
            parts: [
                { id: 'lamps', section: 'pendant lamps', z: -360, box: { x: 192, y: 0, w: 816, h: 106 } },
                { id: 'bell', section: 'HOTSPOT FOCUS: COMPLAINTS BELL', pick: [1], children: [1, 2, 3, 4, 5], z: -380,
                    thick: 14, shadow: true, box: { x: 62, y: 300, w: 176, h: 100 }, clues: ['complaints_bell'] },
                { id: 'clerk', section: 'CLERK STAVROULA', base: 586, thick: 18, shadow: true, extend: { bottom: 80 },
                    box: { x: 400, y: 296, w: 104, h: 127 } },
                { id: 'counter', section: 'THE COUNTER', base: 650, thick: 44, shadow: true,
                    box: { x: 164, y: 424, w: 912, h: 256 } },
                { id: 'stamp', section: 'HOTSPOT FOCUS: STAVROULA', base: 650,
                    box: { x: 190, y: 354, w: 244, h: 196 }, clues: ['stavroulas_stamp'] },
                { id: 'form', section: 'HOTSPOT FOCUS: APPLICATION FORM', base: 652,
                    box: { x: 448, y: 438, w: 304, h: 204 }, clues: ['licence_form'] },
                // The ticket stand stands just in front of the counter (the art
                // draws it over the counter's end): its light, the stand with
                // its edge, its label over it without.
                { id: 'dispenser-glow', section: 'HOTSPOT FOCUS: QUEUE TICKET DISPENSER', pick: [0], base: 660,
                    box: { x: 886, y: 308, w: 244, h: 244 } },
                { id: 'dispenser', section: 'HOTSPOT FOCUS: QUEUE TICKET DISPENSER', pick: [1], children: [0, 1, 2, 3, 4, 5, 6, 7],
                    base: 660, thick: 24, shadow: true, box: { x: 958, y: 352, w: 100, h: 212 }, clues: ['queue_dispenser'] },
                { id: 'dispenser-label', section: 'HOTSPOT FOCUS: QUEUE TICKET DISPENSER', pick: [1], children: [8], base: 660,
                    box: { x: 940, y: 322, w: 136, h: 22 } },
                { id: 'rope', section: 'queue rope', base: 720, box: { x: 246, y: 628, w: 668, h: 104 } },
                { id: 'pixel', section: 'Inspector Pixel', children: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], z: 160,
                    box: { x: 704, y: 243, w: 76, h: 58 }, hover: { amp: 7, period: 2.6 },
                    spin: [{ x: 716, y: 250, rx: 8, ry: 2.8 }, { x: 768, y: 250, rx: 8, ry: 2.8 }] }
            ]
        },

        visuals: {
            // Everyone: the application form — all five sections must be filled.
            licence_form: {
                anim: 'mark', anchor: { x: 600, y: 516 }, status: 'info', order: 1,
                mark: { w: 170, h: 122 }, ringOff: { x: 62, y: -178 },
                reading: { en: '5 sections', el: '5 ενότητες' },
                observed: { en: 'five empty sections', el: 'πέντε κενές ενότητες' },
                expected: { en: 'all filled before stamping', el: 'όλες γεμάτες πριν τη σφράγιση' },
                judge: {
                    q: { en: 'For approval, the application needs…', el: 'Για έγκριση, η αίτηση χρειάζεται…' },
                    opts: [
                        { label: { en: 'Every section complete', el: 'Κάθε ενότητα πλήρη' }, ok: true },
                        { label: { en: 'Only the team name', el: 'Μόνο το όνομα ομάδας' }, ok: false, why: { en: '“Only the team name” would leave four of the five sections empty — and the clerk stamps a form only when every section is filled in.', el: 'το «Μόνο το όνομα ομάδας» θα άφηνε κενές τέσσερις από τις πέντε ενότητες — και η υπάλληλος σφραγίζει μόνο όταν κάθε ενότητα είναι συμπληρωμένη.' } }
                    ]
                },
                note: {
                    term: { en: 'complete', el: 'πλήρεις' },
                    gloss: { en: 'with nothing missing; fully filled in', el: 'χωρίς τίποτα να λείπει· πλήρως συμπληρωμένες' },
                    pre: { en: 'Clerk Stavroula approves only ', el: 'Η Υπάλληλος Σταυρούλα εγκρίνει μόνο ' },
                    post: { en: ' applications — every section filled in.', el: ' αιτήσεις — με κάθε ενότητα συμπληρωμένη.' },
                    hint: { en: 'No empty fields allowed — the form must be ___.', el: 'Δεν επιτρέπονται κενά πεδία — η αίτηση πρέπει να είναι ___.' },
                    options: [
                        { word: { en: 'complete', el: 'πλήρεις' }, ok: true },
                        { word: { en: 'colourful', el: 'πολύχρωμες' }, ok: false, why: { en: 'colourful describes how it looks — the stamp cares about missing fields, not decoration.', el: 'το «πολύχρωμες» περιγράφει την εμφάνιση — τη σφραγίδα την ενδιαφέρουν τα κενά πεδία, όχι η διακόσμηση.' } },
                        { word: { en: 'folded', el: 'διπλωμένες' }, ok: false, why: { en: 'folded means bent over on itself — how the paper is folded says nothing about the sections being filled.', el: 'το «διπλωμένες» σημαίνει λυγισμένες στη μέση — το δίπλωμα δεν λέει τίποτα για το αν οι ενότητες είναι συμπληρωμένες.' } }
                    ]
                }
            },
            // Navigator: the queue ticket dispenser.
            queue_dispenser: {
                anim: 'mark', anchor: { x: 1008, y: 400 }, status: 'info', order: 2,
                mark: { w: 110, h: 130 }, ringOff: { x: -108, y: -72 },
                reading: { en: 'ticket Nº 4', el: 'εισιτήριο Νº 4' },
                observed: { en: 'ticket number 4', el: 'εισιτήριο νούμερο 4' },
                expected: { en: 'the queue is empty', el: 'η ουρά είναι άδεια' },
                judge: {
                    q: { en: 'Ticket Nº 4 stands for…', el: 'Το εισιτήριο Νº 4 σημαίνει…' },
                    opts: [
                        { label: { en: 'Four voices to be heard', el: 'Τέσσερις φωνές να ακουστούν' }, ok: true },
                        { label: { en: 'Four hours of waiting', el: 'Τέσσερις ώρες αναμονής' }, ok: false, why: { en: '“Four hours of waiting” would mean the number counts time — but the counter counts voices, not hours: one for each role.', el: 'το «Τέσσερις ώρες αναμονής» θα σήμαινε ότι ο αριθμός μετρά χρόνο — όμως το γκισέ μετρά φωνές, όχι ώρες: μία για κάθε ρόλο.' } }
                    ]
                },
                note: {
                    term: { en: 'served', el: 'εξυπηρετούνται' },
                    gloss: { en: 'attended to; given the service you came for', el: 'δέχονται εξυπηρέτηση· λαμβάνουν αυτό για το οποίο ήρθαν' },
                    pre: { en: 'Teams are ', el: 'Οι ομάδες ' },
                    post: { en: ' when all four perspectives have been heard.', el: ' όταν έχουν ακουστεί και οι τέσσερις οπτικές.' },
                    hint: { en: 'The counter calls you forward — you are being ___.', el: 'Το γκισέ σε φωνάζει μπροστά — ___.' },
                    options: [
                        { word: { en: 'served', el: 'εξυπηρετούνται' }, ok: true },
                        { word: { en: 'seated', el: 'κάθονται' }, ok: false, why: { en: 'seated means given a chair — the counter serves standing teams; the ticket is about whose turn it is.', el: 'το «κάθονται» σημαίνει παίρνουν καρέκλα — το γκισέ εξυπηρετεί όρθιες ομάδες· το εισιτήριο αφορά τη σειρά.' } },
                        { word: { en: 'scanned', el: 'σαρώνονται' }, ok: false, why: { en: 'scanned means read by a machine — Stavroula reads applications herself, with great ceremony.', el: 'το «σαρώνονται» σημαίνει διαβάζονται από μηχάνημα — η Σταυρούλα διαβάζει τις αιτήσεις μόνη της, με μεγάλη επισημότητα.' } }
                    ]
                }
            },
            // Critic: the stamp on its velvet cushion.
            stavroulas_stamp: {
                anim: 'mark', anchor: { x: 312, y: 428 }, status: 'beacon', order: 3,
                mark: { w: 130, h: 90 }, ringOff: { x: 0, y: -128 },
                reading: { en: 'engraved handle', el: 'χαραγμένη λαβή' },
                observed: { en: '“APPROVED — pending checklist”', el: '«ΕΓΚΡΙΝΕΤΑΙ — εκκρεμεί λίστα ελέγχου»' },
                expected: { en: 'stamps on request', el: 'σφραγίζει όποτε ζητηθεί' },
                judge: {
                    q: { en: 'When does the stamp come down?', el: 'Πότε κατεβαίνει η σφραγίδα;' },
                    opts: [
                        { label: { en: 'After the final checklist is done', el: 'Αφού ολοκληρωθεί η τελική λίστα ελέγχου' }, ok: true },
                        { label: { en: 'Immediately, to save time', el: 'Αμέσως, για εξοικονόμηση χρόνου' }, ok: false, why: { en: '“Immediately, to save time” would skip the checks — but the engraving on the handle says the stamp waits for the final checklist.', el: 'το «Αμέσως, για εξοικονόμηση χρόνου» θα παρέλειπε τους ελέγχους — όμως η χάραξη στη λαβή λέει ότι η σφραγίδα περιμένει την τελική λίστα ελέγχου.' } }
                    ]
                },
                note: {
                    term: { en: 'approval', el: 'έγκρισης' },
                    gloss: { en: 'official agreement that something is acceptable', el: 'επίσημη συμφωνία ότι κάτι είναι αποδεκτό' },
                    pre: { en: 'The stamp of ', el: 'Η σφραγίδα της ' },
                    post: { en: ' lands only on complete, checked applications.', el: ' πέφτει μόνο σε πλήρεις, ελεγμένες αιτήσεις.' },
                    hint: { en: 'The official yes — the stamp of ___.', el: 'Το επίσημο «ναι» — η σφραγίδα της ___.' },
                    options: [
                        { word: { en: 'approval', el: 'έγκρισης' }, ok: true },
                        { word: { en: 'apology', el: 'συγγνώμης' }, ok: false, why: { en: 'an apology says sorry for a mistake — the stamp says an application has passed.', el: 'η συγγνώμη ζητά συγχώρεση για λάθος — αυτή η σφραγίδα λέει ότι μια αίτηση πέρασε.' } },
                        { word: { en: 'applause', el: 'χειροκροτήματος' }, ok: false, why: { en: 'applause is clapping to show praise — the Ministry shows its yes with ink, not clapping.', el: 'το χειροκρότημα δείχνει επιδοκιμασία με παλαμάκια — το Υπουργείο λέει το «ναι» του με μελάνι.' } }
                    ]
                }
            },
            // Narrator + Recorder: the complaints bell and its sign.
            complaints_bell: {
                anim: 'mark', anchor: { x: 150, y: 330 }, status: 'info', order: 4,
                mark: { w: 100, h: 80 }, ringOff: { x: -40, y: 140 },
                reading: { en: 'never rung', el: 'δεν έχει χτυπήσει ποτέ' },
                observed: { en: 'ring only if someone was not heard', el: 'χτυπά μόνο αν κάποιος δεν ακούστηκε' },
                expected: { en: 'silence — every voice heard', el: 'σιωπή — κάθε φωνή ακούστηκε' },
                judge: {
                    q: { en: 'When may the bell be rung?', el: 'Πότε επιτρέπεται να χτυπήσει το κουδούνι;' },
                    opts: [
                        { label: { en: 'If a teammate did not get to speak', el: 'Αν κάποιο μέλος δεν πρόλαβε να μιλήσει' }, ok: true },
                        { label: { en: 'Whenever the queue feels slow', el: 'Όποτε η ουρά πηγαίνει αργά' }, ok: false, why: { en: '“Whenever the queue feels slow” would mean the bell is about waiting time — but it is rung only when a teammate was not heard.', el: 'το «Όποτε η ουρά πηγαίνει αργά» θα σήμαινε ότι το κουδούνι αφορά την αναμονή — όμως χτυπά μόνο όταν κάποιο μέλος δεν ακούστηκε.' } }
                    ]
                },
                note: {
                    term: { en: 'listened', el: 'άκουσαν' },
                    gloss: { en: 'paid attention to what someone said', el: 'έδωσαν προσοχή σε αυτά που είπε κάποιος' },
                    pre: { en: 'Certified teams never ring it — everyone has ', el: 'Οι πιστοποιημένες ομάδες δεν το χτυπούν ποτέ — όλοι ' },
                    post: { en: ' to every voice.', el: ' κάθε φωνή.' },
                    hint: { en: 'Hearing is not enough — good teams have ___ to each other.', el: 'Το να ακούς δεν αρκεί — οι καλές ομάδες έχουν ___ ο ένας τον άλλον.' },
                    options: [
                        { word: { en: 'listened', el: 'άκουσαν' }, ok: true },
                        { word: { en: 'whistled', el: 'σφύριξαν' }, ok: false, why: { en: 'whistling is making a sound yourself — the sign is about giving attention to a teammate’s words.', el: 'το σφύριγμα είναι δικός σου ήχος — η ταμπέλα μιλά για προσοχή στα λόγια του συμμαθητή.' } },
                        { word: { en: 'pointed', el: 'έδειξαν' }, ok: false, why: { en: 'pointing shows a direction with your finger — it does not mean taking in what someone said.', el: 'το να δείχνεις είναι κατεύθυνση με το δάχτυλο — δεν σημαίνει ότι κατανοείς αυτά που ειπώθηκαν.' } }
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
