/**
 * AR scene config — Week 0 (training) · Location 1 · The Calibration Office.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Training jigsaw (from the location's hotspot.roleVisibility): everyone sees
 * the clipboard (the shared core), navigator+critic get the jammed Bureau-Tron,
 * the narrator reads the licence wall, the recorder finds the watering log.
 * The "faults" here are Ministry whimsy on purpose — the machinery being
 * taught is the observe → judge → build-the-finding loop itself, with
 * app/teamwork vocabulary (signatures, jammed, reserved, turns) instead of
 * vocational terms.
 */
(function () {
    var entry = {
        scenarioId: 'week0-ministry-01',
        locationId: 'calibration_office',
        locationIndex: 0,
        targetImg: 'images/scenes/week0-ministry-01_calibration_office_target.svg',

        // Props the CTA/ring/chip placement passes must not bury
        // (scene coords, 1200×800):
        keepClear: [
            { x: 518, y: 400, w: 135, h: 95 },   // Inspector Pixel's clipboard
            { x: 886, y: 346, w: 158, h: 62 },   // Bureau-Tron error display
            { x: 52,  y: 128, w: 286, h: 240 },  // wall of licence plaques
            { x: 200, y: 622, w: 92,  h: 78 }    // watering log card
        ],

        // Lively clues (js/ar-lively.js): moving parts over the card art, in
        // the camera view, lined up with it (scene coords, read from the
        // _target.svg). students: true opens them to students as well as the
        // camera demo (owner's go-ahead of 27 November 2026; Week 0 is the
        // training scenario). Each shows its own clue's label, nothing more:
        // the checklist's four empty signature boxes light up in turn, the
        // BUREAU-TRON's screen blinks its error, dashes run round the empty
        // plaque frame, and the watering log's four signed lines light up one
        // by one. The ceiling lamps glow softly.
        lively: {
            students: true,
            glows: [
                { x: 300, y: 104, rx: 66, ry: 23, color: '#ffe9a8', min: 0.12, max: 0.34, period: 3.2 },
                { x: 900, y: 104, rx: 66, ry: 23, color: '#ffe9a8', min: 0.12, max: 0.34, period: 3.2, phase: 1.6 }
            ],
            visuals: {
                // The clipboard: translate(526,418) rotate(-5); boxes 16 x 12 at x 13, 39, 65, 91, y 24.
                inspectors_clipboard: {
                    kind: 'count', base: 'hide', badges: false, items: [
                        { x: 549.5, y: 446.1, w: 16, h: 12, rotate: -5 }, { x: 575.4, y: 443.8, w: 16, h: 12, rotate: -5 },
                        { x: 601.3, y: 441.5, w: 16, h: 12, rotate: -5 }, { x: 627.2, y: 439.3, w: 16, h: 12, rotate: -5 }
                    ]
                },
                // The error display's inner screen (891, 351, 148 x 52); the machine keeps its sparks.
                bureau_tron_jam: {
                    kind: 'screen', x: 891, y: 351, w: 148, h: 52, rx: 5, lines: [
                        { text: { en: 'ERROR 4.4', el: 'ΣΦΑΛΜΑ 4.4' }, size: 18 },
                        { text: { en: 'TEAMWORK-REQUIRED', el: 'ΑΠΑΙΤΕΙΤΑΙ-ΟΜΑΔΙΚΟΤΗΤΑ' }, size: 10 }
                    ]
                },
                // The empty frame (158, 238, 74 x 56).
                licence_wall: { kind: 'slot', base: 'hide', x: 158, y: 238, w: 74, h: 56, rx: 5 },
                // The watering log: translate(206,630) rotate(7); lines at y 27, 38, 49, 60.
                ministry_plant: {
                    kind: 'count', base: 'hide', badgeSide: 'left', items: [
                        { x: 240.8, y: 658.5, w: 66, h: 10, rotate: 7 }, { x: 239.5, y: 669.4, w: 66, h: 10, rotate: 7 },
                        { x: 238.1, y: 680.3, w: 66, h: 10, rotate: 7 }, { x: 236.8, y: 691.2, w: 66, h: 10, rotate: 7 }
                    ]
                }
            }
        },

        // The 3D room (js/ar-depth.js; docs/AR_SCENE_PLAYBOOK.md section 5f):
        // the card's own art, its parts set at depth, in the camera view.
        // students: true opens it to students as well as the camera demo
        // (owner's request of 27 November 2026, Week 0 first). Parts are named
        // by the art's section comments (`section`; `pick`: which of the
        // section's elements; `children`: which of one element's children).
        // `base` is where a part stands on the floor, `z` a depth of its own
        // (scene units; the card is 0, into the card negative), `box` its
        // extent in the art (tests/e2e/camera-depth.spec.mjs checks that it
        // holds the part). The back wall stands 430 units deep; the floor
        // comes forward to 200 units in front of the card (`floorNear`), so
        // what stands at its front stands out of the card; the window's glass
        // opens onto the sky behind the wall, where Inspector Pixel hovers.
        depth: {
            students: true,
            wall: { y: 560, z: -430 },
            floorNear: 200,
            floor: [{ section: 'floor with perspective boards' }],
            front: [{ section: 'soft vignette' }],
            hole: { x: 620, y: 162, w: 172, h: 226, r: 4 },
            wallClues: ['licence_wall'],
            parts: [
                // The sky: its box just inside the glass's rounded corners, so
                // its edges stretch out solid round it (`pad`).
                { id: 'sky', section: 'WINDOW', children: [1, 2, 3, 4], z: -900, behind: true, pad: 170,
                    box: { x: 622, y: 164, w: 168, h: 222 } },
                // The window's glazing bars lie over the glass: at the wall's
                // depth, drawn over what is seen through it.
                { id: 'glazing', section: 'WINDOW', children: [5, 6], z: -430, box: { x: 616, y: 158, w: 180, h: 234 } },
                { id: 'pixel', section: 'WINDOW', children: [7], z: -800, behind: true,
                    box: { x: 628, y: 208, w: 68, h: 58 }, hover: { amp: 6, period: 2.8 },
                    spin: [{ x: 638, y: 212, rx: 7, ry: 2.5 }, { x: 686, y: 212, rx: 7, ry: 2.5 }] },
                { id: 'lamps', section: 'pendant lamps', z: -360, box: { x: 252, y: 0, w: 696, h: 118 } },
                { id: 'machine', section: 'HOTSPOT FOCUS: BUREAU-TRON', pick: [1], base: 602, thick: 50, shadow: true,
                    box: { x: 842, y: 238, w: 246, h: 376 }, clues: ['bureau_tron_jam'] },
                { id: 'desk', section: 'DESK + HOTSPOT FOCUS', pick: [1], base: 660, thick: 34, shadow: true,
                    box: { x: 388, y: 398, w: 404, h: 290 }, clues: ['inspectors_clipboard'] },
                { id: 'plant', section: 'HOTSPOT FOCUS: PLANT', pick: [1], base: 706, thick: 26, shadow: true,
                    box: { x: 88, y: 508, w: 206, h: 206 }, clues: ['ministry_plant'] },
                // The cabinet with its edge; its label, standing over it, without.
                { id: 'cabinet', section: 'filing cabinet', children: [0, 1, 2, 3], base: 746, thick: 44,
                    box: { x: 716, y: 596, w: 168, h: 160 } },
                { id: 'cabinet-label', section: 'filing cabinet', children: [4], base: 746,
                    box: { x: 756, y: 578, w: 88, h: 20 } }
            ]
        },

        visuals: {
            // Everyone: the calibration checklist — count the signature boxes.
            inspectors_clipboard: {
                anim: 'mark', anchor: { x: 585, y: 452 }, status: 'info', order: 1,
                mark: { w: 132, h: 92 }, ringOff: { x: -105, y: -122 },
                reading: { en: '4 boxes', el: '4 κουτάκια' },
                observed: { en: 'four signature boxes', el: 'τέσσερα κουτάκια υπογραφής' },
                expected: { en: 'one per role', el: 'ένα ανά ρόλο' },
                judge: {
                    q: { en: 'How many signatures does calibration need?', el: 'Πόσες υπογραφές χρειάζεται η βαθμονόμηση;' },
                    opts: [
                        { label: { en: 'One from every role', el: 'Μία από κάθε ρόλο' }, ok: true },
                        { label: { en: 'Just the captain’s', el: 'Μόνο του αρχηγού' }, ok: false, why: { en: '“Just the captain’s” would mean one box on the clipboard — but it has four boxes, one for every role.', el: 'το «Μόνο του αρχηγού» θα σήμαινε ένα κουτάκι στο σημειωματάριο — όμως έχει τέσσερα κουτάκια, ένα για κάθε ρόλο.' } }
                    ]
                },
                note: {
                    term: { en: 'signatures', el: 'υπογραφές' },
                    gloss: { en: 'names written by hand to show agreement', el: 'ονόματα γραμμένα με το χέρι ως ένδειξη συμφωνίας' },
                    pre: { en: 'The checklist requires four ', el: 'Η λίστα ελέγχου απαιτεί τέσσερις ' },
                    post: { en: ' — one from every role on the team.', el: ' — μία από κάθε ρόλο της ομάδας.' },
                    hint: { en: 'Each role writes their name in one box — four ___.', el: 'Κάθε ρόλος γράφει το όνομά του σε ένα κουτάκι — τέσσερις ___.' },
                    options: [
                        { word: { en: 'signatures', el: 'υπογραφές' }, ok: true },
                        { word: { en: 'stamps', el: 'σφραγίδες' }, ok: false, why: { en: 'a stamp is the Ministry’s official mark — the boxes want each teammate’s own written name.', el: 'η σφραγίδα είναι το επίσημο σήμα του Υπουργείου — αυτά τα κουτάκια θέλουν το γραμμένο όνομα κάθε μέλους.' } },
                        { word: { en: 'photographs', el: 'φωτογραφίες' }, ok: false, why: { en: 'a photograph is a picture — a checklist box is signed with a name, not an image.', el: 'η φωτογραφία είναι εικόνα — ένα κουτάκι λίστας υπογράφεται με όνομα, όχι με εικόνα.' } }
                    ]
                }
            },
            // Navigator + Critic: the jammed stamping machine.
            bureau_tron_jam: {
                anim: 'electrical', anchor: { x: 965, y: 440 }, status: 'danger', order: 2,
                mark: { r: 86 }, ringOff: { x: 155, y: -180 },
                reading: { en: 'ERROR 4.4', el: 'ΣΦΑΛΜΑ 4.4' },
                observed: { en: 'error: TEAMWORK-REQUIRED', el: 'σφάλμα: ΑΠΑΙΤΕΙΤΑΙ-ΟΜΑΔΙΚΟΤΗΤΑ' },
                expected: { en: 'READY', el: 'ΕΤΟΙΜΗ' },
                judge: {
                    q: { en: 'State of the Bureau-Tron 3000?', el: 'Κατάσταση της Bureau-Tron 3000;' },
                    opts: [
                        { label: { en: 'Jammed with an error', el: 'Μπλοκαρισμένη με σφάλμα' }, ok: true },
                        { label: { en: 'Working normally', el: 'Λειτουργεί κανονικά' }, ok: false, why: { en: '“Working normally” would mean a screen that reads READY — but the Bureau-Tron 3000 shows ERROR 4.4: TEAMWORK-REQUIRED.', el: 'το «Λειτουργεί κανονικά» θα σήμαινε οθόνη που γράφει ΕΤΟΙΜΗ — όμως η Bureau-Tron 3000 δείχνει ΣΦΑΛΜΑ 4.4: ΑΠΑΙΤΕΙΤΑΙ-ΟΜΑΔΙΚΟΤΗΤΑ.' } }
                    ]
                },
                note: {
                    term: { en: 'jammed', el: 'μπλοκαρισμένη' },
                    gloss: { en: 'stuck so that it cannot move or continue', el: 'κολλημένη ώστε να μην μπορεί να κινηθεί ή να συνεχίσει' },
                    pre: { en: 'The stamping machine is ', el: 'Η μηχανή σφραγίδων είναι ' },
                    post: { en: ' and will not restart until all perspectives are shared.', el: ' και δεν θα επανεκκινήσει μέχρι να μοιραστούν όλες οι οπτικές.' },
                    hint: { en: 'The report is stuck halfway out — the machine is ___.', el: 'Η αναφορά κόλλησε στη μέση — η μηχανή είναι ___.' },
                    options: [
                        { word: { en: 'jammed', el: 'μπλοκαρισμένη' }, ok: true },
                        { word: { en: 'polished', el: 'γυαλισμένη' }, ok: false, why: { en: 'polished means cleaned until shiny — the problem is that it is stuck, not dirty.', el: 'το «γυαλισμένη» σημαίνει καθαρισμένη ώσπου να λάμπει — το πρόβλημα είναι ότι κόλλησε, όχι ότι είναι βρώμικη.' } },
                        { word: { en: 'upgraded', el: 'αναβαθμισμένη' }, ok: false, why: { en: 'upgraded means improved to a newer version — the machine has stopped, not improved.', el: 'το «αναβαθμισμένη» σημαίνει βελτιωμένη σε νεότερη έκδοση — αυτή η μηχανή σταμάτησε, δεν βελτιώθηκε.' } }
                    ]
                }
            },
            // Narrator: the wall of plaques with one empty frame.
            licence_wall: {
                anim: 'mark', anchor: { x: 195, y: 266 }, status: 'beacon', order: 3,
                mark: { w: 90, h: 68 }, ringOff: { x: 0, y: 158 },
                reading: { en: '1 empty frame', el: '1 άδεια κορνίζα' },
                observed: { en: 'one frame is empty', el: 'μία κορνίζα είναι άδεια' },
                expected: { en: 'all frames filled', el: 'όλες οι κορνίζες γεμάτες' },
                judge: {
                    q: { en: 'The empty frame is kept for…', el: 'Η άδεια κορνίζα φυλάσσεται για…' },
                    opts: [
                        { label: { en: 'The next certified team', el: 'Την επόμενη πιστοποιημένη ομάδα' }, ok: true },
                        { label: { en: 'The Ministry director', el: 'Τον διευθυντή του Υπουργείου' }, ok: false, why: { en: '“The Ministry director” would mean a frame for one official — but the wall holds team licences, one frame for each certified team.', el: 'το «Τον διευθυντή του Υπουργείου» θα σήμαινε κορνίζα για έναν υπάλληλο — όμως ο τοίχος έχει άδειες ομάδων, μία κορνίζα για κάθε πιστοποιημένη ομάδα.' } }
                    ]
                },
                note: {
                    term: { en: 'reserved', el: 'δεσμευμένη' },
                    gloss: { en: 'kept back for a particular person or use', el: 'κρατημένη για συγκεκριμένο πρόσωπο ή σκοπό' },
                    pre: { en: 'The empty frame is ', el: 'Η άδεια κορνίζα είναι ' },
                    post: { en: ' for the next certified team.', el: ' για την επόμενη πιστοποιημένη ομάδα.' },
                    hint: { en: 'Nobody may take that spot — it is ___ for a team.', el: 'Κανείς δεν μπορεί να πάρει αυτή τη θέση — είναι ___ για μια ομάδα.' },
                    options: [
                        { word: { en: 'reserved', el: 'δεσμευμένη' }, ok: true },
                        { word: { en: 'forgotten', el: 'ξεχασμένη' }, ok: false, why: { en: 'forgotten means nobody remembers it — but the engraving shows the Ministry is keeping it on purpose.', el: 'το «ξεχασμένη» σημαίνει ότι κανείς δεν τη θυμάται — όμως η χάραξη δείχνει ότι το Υπουργείο τη φυλά σκόπιμα.' } },
                        { word: { en: 'sold', el: 'πουλημένη' }, ok: false, why: { en: 'sold means exchanged for money — licence plaques are earned by teams, never bought.', el: 'το «πουλημένη» σημαίνει ανταλλαγμένη με χρήματα — οι πλακέτες αδειών κερδίζονται από ομάδες, δεν αγοράζονται.' } }
                    ]
                }
            },
            // Recorder: the suspiciously healthy plant and its log.
            ministry_plant: {
                anim: 'mark', anchor: { x: 150, y: 650 }, status: 'info', order: 4,
                mark: { w: 120, h: 100 }, ringOff: { x: 150, y: -105 },
                reading: { en: '4 caretakers', el: '4 φροντιστές' },
                observed: { en: 'four different signatures', el: 'τέσσερις διαφορετικές υπογραφές' },
                expected: { en: 'one caretaker', el: 'ένας φροντιστής' },
                judge: {
                    q: { en: 'Who waters the Ministry plant?', el: 'Ποιος ποτίζει το φυτό του Υπουργείου;' },
                    opts: [
                        { label: { en: 'The roles take turns', el: 'Οι ρόλοι εναλλάσσονται' }, ok: true },
                        { label: { en: 'One volunteer, always', el: 'Πάντα ένας εθελοντής' }, ok: false, why: { en: '“One volunteer, always” would mean the same name every time — but the watering log carries four different signatures.', el: 'το «Πάντα ένας εθελοντής» θα σήμαινε το ίδιο όνομα κάθε φορά — όμως το ημερολόγιο ποτίσματος έχει τέσσερις διαφορετικές υπογραφές.' } }
                    ]
                },
                note: {
                    term: { en: 'turns', el: 'σειρές' },
                    gloss: { en: 'one after another, each person’s time to act', el: 'ο ένας μετά τον άλλον, η ώρα του καθενός να ενεργήσει' },
                    pre: { en: 'The team members take ', el: 'Τα μέλη της ομάδας παίρνουν ' },
                    post: { en: ' watering the plant — a different role each day.', el: ' ποτίζοντας το φυτό — διαφορετικός ρόλος κάθε μέρα.' },
                    hint: { en: 'Monday Navigator, Tuesday Narrator… they take ___.', el: 'Δευτέρα Πλοηγός, Τρίτη Αφηγητής… παίρνουν ___.' },
                    options: [
                        { word: { en: 'turns', el: 'σειρές' }, ok: true },
                        { word: { en: 'breaks', el: 'διαλείμματα' }, ok: false, why: { en: 'a break is time OFF from a task — the log shows each role doing the task, not resting.', el: 'το διάλειμμα είναι παύση ΑΠΟ μια εργασία — το ημερολόγιο δείχνει κάθε ρόλο να την κάνει, όχι να ξεκουράζεται.' } },
                        { word: { en: 'notes', el: 'σημειώσεις' }, ok: false, why: { en: 'notes are written reminders — the log shows the watering itself rotating between roles.', el: 'οι σημειώσεις είναι γραπτές υπενθυμίσεις — το ημερολόγιο δείχνει το ίδιο το πότισμα να εναλλάσσεται στους ρόλους.' } }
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
