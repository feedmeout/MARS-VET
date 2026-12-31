/**
 * MARS-VET guide character: the lines it speaks, and the one-voice rule.
 *
 * The manuscript: "Additional guidance is delivered by a Non-Player Character
 * through trigger-keyed hints, role-specific perspective prompts, and a
 * four-level mood-adaptive dialogue driven by the collaboration-health score.
 * The character reacts to a single team at the moment its collaboration
 * falters, as a teacher dividing attention across teams cannot."
 *
 * GuideLines holds, for every built-in scenario (the twelve curricular ones
 * and the Week-0 training scenario) and every station:
 *
 *   hints   2-3 lines keyed by a trigger id the scene viewer fires:
 *           'hotspot:<hotspot id>' when a student opens a clue, and
 *           'decision:<decision id>' when a decision point opens
 *           (dialogue-system.js showHint). A hint never names a detail that
 *           only another role can see.
 *   roles   one prompt per role (navigator, narrator, recorder, critic),
 *           drafted from the role's own perspective (its key detail), shown
 *           only to the student who holds the role, under the asymmetric
 *           arm. It points at the detail and asks the student to share it.
 *   team    under shared information (the symmetric arm, a class on Shared
 *           information, the training scenario) the station's prompt
 *           invites the whole team instead.
 *
 * and, per scenario, `mood`: two lines or more at each of the four levels
 * LivingStory.getNPCMood names (encouraging, neutral, concerned, worried),
 * spoken by the scenario's own character (`speaker`, an id from the
 * scenario's characters list; a station may name its own). The training
 * scenario's lines teach the tool and the collaboration protocol, not
 * content.
 *
 * GENERIC is the fallback for a teacher-made scenario: the same kinds of
 * line with no character name in them (the bubble is titled with the
 * scenario's own character, or "Your guide").
 *
 * English is authoritative; Greek is a full translation. Every English line
 * is 25 words or fewer (tests/unit/guide-lines-coverage.test.mjs).
 *
 * GuideVoice is the one-voice rule shared by the guide (js/dialogue-system.js)
 * and the collaboration nudge (js/collab-scene.js): one line on screen at a
 * time, and the coaching voices (a mood line, a nudge, an intervention)
 * share one cooldown. A hint or a role prompt answers the student, so it
 * takes over a bubble or a nudge, but never an open dialogue.
 *
 * Pure data and pure lookups, no DOM; loaded by scene-viewer.html before
 * dialogue-system.js and collab-scene.js, precached by sw.js.
 */
(function (global) {
    'use strict';

    var LEVELS = ['encouraging', 'neutral', 'concerned', 'worried'];
    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

    // ── One voice at a time ────────────────────────────────────────────────

    // Coaching voices share the cooldown; a modal one (an open dialogue
    // panel, an intervention) holds the stage until it closes.
    var COACH = { mood: true, nudge: true, intervention: true };
    var MODAL = { panel: true, intervention: true };
    var COOLDOWN_MS = 90 * 1000;

    function stamp(t) { return (typeof t === 'number' && isFinite(t)) ? t : Date.now(); }

    function createVoice() {
        var holder = null;       // { kind, until, close }
        var lastCoachAt = null;
        var voice = {
            COOLDOWN_MS: COOLDOWN_MS,
            /** Whether a line is on screen at time t. */
            busy: function (t) { return !!(holder && stamp(t) < holder.until); },
            /** The kind holding the stage, or null. */
            holder: function (t) { return voice.busy(t) ? holder.kind : null; },
            /** May a line of `kind` speak at time t? */
            may: function (kind, t) {
                var now = stamp(t);
                if (MODAL[kind]) return true;
                var isBusy = voice.busy(now);
                if (COACH[kind]) {
                    if (isBusy) return false;
                    return lastCoachAt === null || (now - lastCoachAt) >= COOLDOWN_MS;
                }
                return !isBusy || !MODAL[holder.kind];
            },
            /**
             * Take the stage for `ms`. The previous holder is closed through
             * its own close function (one voice); a coaching kind starts
             * the shared cooldown.
             */
            claim: function (kind, ms, close, t) {
                var now = stamp(t);
                var prev = holder;
                holder = { kind: kind, until: now + (Number(ms) > 0 ? Number(ms) : 0), close: close || null };
                if (COACH[kind]) lastCoachAt = now;
                if (prev && prev.close && prev.close !== close) {
                    try { prev.close(); } catch (e) { /* a closer never blocks the next voice */ }
                }
            },
            /** Give the stage back, if `close` still holds it. */
            release: function (close) {
                if (holder && holder.close === close) holder = null;
            },
            /** Start the shared cooldown without taking the stage. */
            noteCoach: function (t) { lastCoachAt = stamp(t); },
            reset: function () { holder = null; lastCoachAt = null; }
        };
        return voice;
    }

    // ── The lines ──────────────────────────────────────────────────────────

    function L(en, el) { return { en: en, el: el }; }
    function H(trigger, en, el) { return { trigger: trigger, text: L(en, el) }; }

    var SCENARIOS = {

        // ── Week 0: training. The lines teach the tool and the protocol. ──
        'week0-ministry-01': {
            speaker: 'inspector_pixel',
            mood: {
                encouraging: [
                    L("Beep beep! Every voice heard, per Regulation 4.4. The Ministry is delighted.",
                      "Μπιπ μπιπ! Ακούστηκαν όλες οι φωνές, σύμφωνα με τον Κανονισμό 4.4. Το Υπουργείο είναι ενθουσιασμένο."),
                    L("Excellent procedure. Four roles, one story. Approval is getting closer.",
                      "Άψογη διαδικασία. Τέσσερις ρόλοι, μία ιστορία. Η έγκριση πλησιάζει.")
                ],
                neutral: [
                    L("Regulation 2.3: every role shares at least one detail per station. Please proceed.",
                      "Κανονισμός 2.3: κάθε ρόλος μοιράζεται τουλάχιστον μία λεπτομέρεια σε κάθε σταθμό. Παρακαλώ συνεχίστε."),
                    L("Satisfactory. Now check that each torn piece of the report has been read aloud.",
                      "Ικανοποιητικό. Ελέγξτε τώρα ότι κάθε σκισμένο κομμάτι της αναφοράς διαβάστηκε δυνατά.")
                ],
                concerned: [
                    L("Beep? Some report pieces are still unread. The machine requires all four.",
                      "Μπιπ; Κάποια κομμάτια της αναφοράς δεν έχουν διαβαστεί ακόμη. Το μηχάνημα τα θέλει και τα τέσσερα."),
                    L("Form 4-4 records a silence. Who has not spoken yet?",
                      "Το Έντυπο 4-4 καταγράφει μια σιωπή. Ποιος δεν έχει μιλήσει ακόμη;")
                ],
                worried: [
                    L("BEEP. Certification paused. Each role must speak, and the others must listen. Start now.",
                      "ΜΠΙΠ. Η πιστοποίηση διακόπηκε προσωρινά. Κάθε ρόλος πρέπει να μιλήσει και οι άλλοι να ακούσουν. Ξεκινήστε τώρα."),
                    L("Regulation 4.4 is being ignored. Put the four pieces together before anything else.",
                      "Ο Κανονισμός 4.4 αγνοείται. Ενώστε τα τέσσερα κομμάτια πριν από οτιδήποτε άλλο.")
                ]
            },
            locations: {
                calibration_office: {
                    hints: [
                        H('hotspot:inspectors_clipboard',
                          "Regulation 1.1: tap a numbered ring, make the call on the card, then choose the word that completes the finding.",
                          "Κανονισμός 1.1: πατήστε έναν αριθμημένο κύκλο, πάρτε απόφαση στην κάρτα και μετά διαλέξτε τη λέξη που συμπληρώνει το εύρημα."),
                        H('hotspot:bureau_tron_jam',
                          "A wrong call is allowed in training. Read the feedback, look again, and try the other option. Beep.",
                          "Στην εκπαίδευση επιτρέπεται το λάθος. Διαβάστε το σχόλιο, κοιτάξτε ξανά και δοκιμάστε την άλλη επιλογή. Μπιπ."),
                        H('decision:dp1_jammed_machine',
                          "Regulation 4.4: voting opens after a short pause. Each teammate suggests an answer, then the Recorder confirms the team's choice.",
                          "Κανονισμός 4.4: η ψηφοφορία ανοίγει μετά από μια μικρή παύση. Κάθε μέλος προτείνει μια απάντηση και ο Καταγραφέας επιβεβαιώνει την επιλογή της ομάδας.")
                    ],
                    roles: {
                        navigator: L("Navigator, your torn report piece holds a number. Read it to the team, then lead everyone to the next ring.",
                                     "Ως Πλοηγός, το κομμάτι της αναφοράς σου έχει έναν αριθμό. Διάβασέ τον στην ομάδα και οδήγησε όλους στον επόμενο κύκλο."),
                        narrator: L("Narrator, your torn piece tells what the machine did. Tell it in your own words; nobody else has it.",
                                    "Ως Αφηγητής, το κομμάτι σου λέει τι έκανε το μηχάνημα. Πες το με δικά σου λόγια· κανείς άλλος δεν το έχει."),
                        recorder: L("Recorder, your piece quotes the manual. Share it aloud, then note the team's findings as they come in.",
                                    "Ως Καταγραφέας, το κομμάτι σου παραθέτει το εγχειρίδιο. Μοιράσου το δυνατά και σημείωνε τα ευρήματα της ομάδας καθώς έρχονται."),
                        critic: L("Critic, your piece names a form and its rule. Read it out, then check that every role has spoken.",
                                  "Ως Κριτικός, το κομμάτι σου αναφέρει ένα έντυπο και τον κανόνα του. Διάβασέ το και έλεγξε ότι μίλησαν όλοι οι ρόλοι.")
                    },
                    team: L("Training rule: everyone sees every clue here. Take turns, one ring each, then say your finding aloud.",
                            "Κανόνας εκπαίδευσης: εδώ όλοι βλέπουν όλα τα στοιχεία. Με τη σειρά, ένας κύκλος ο καθένας, και μετά πείτε το εύρημα δυνατά.")
                },
                licensing_counter: {
                    speaker: 'clerk_stavroula',
                    hints: [
                        H('hotspot:licence_form',
                          "The form needs every section. Log each finding here first; the report button unlocks once all are logged.",
                          "Το έντυπο θέλει όλες τις ενότητες. Καταγράψτε πρώτα κάθε εύρημα εδώ· το κουμπί της αναφοράς ξεκλειδώνει όταν καταγραφούν όλα."),
                        // No hint at the complaints bell: it
                        // asked for a tap on a highlighted word, and the AR view
                        // marks none (its Vocabulary panel went the same day).
                        H('decision:dp2_shortcut_stamp',
                          "A shortcut? Before you vote, ask the Critic what the checklist still needs, then decide as a team.",
                          "Παράκαμψη; Πριν ψηφίσετε, ρωτήστε τον Κριτικό τι λείπει ακόμη από τη λίστα ελέγχου και αποφασίστε ως ομάδα.")
                    ],
                    roles: {
                        navigator: L("Navigator, the form asks for the route code only you hold. Read it out; the Ministry does not guess.",
                                     "Ως Πλοηγός, το έντυπο ζητά τον κωδικό διαδρομής που έχεις μόνο εσύ. Διάβασέ τον δυνατά· το Υπουργείο δεν μαντεύει."),
                        narrator: L("Narrator, the motto must be copied exactly. Say it slowly, word by word, so the Recorder gets it right.",
                                    "Ως Αφηγητής, το σύνθημα πρέπει να αντιγραφεί ακριβώς. Πες το αργά, λέξη προς λέξη, για να το γράψει σωστά ο Καταγραφέας."),
                        recorder: L("Recorder, you hold my formatting rules. Tell the team the order before anyone fills a section.",
                                    "Ως Καταγραφέας, εσύ έχεις τους κανόνες μορφοποίησης. Πες στην ομάδα τη σειρά πριν συμπληρωθεί οποιαδήποτε ενότητα."),
                        critic: L("Critic, you know why I reject forms. Share the reasons now, not after the stamp.",
                                  "Ως Κριτικός, ξέρεις γιατί απορρίπτω αιτήσεις. Πες τους λόγους τώρα, όχι μετά τη σφραγίδα.")
                    },
                    team: L("In training, every role sees the whole counter. Agree who reads the form aloud, then fill it in together.",
                            "Στην εκπαίδευση κάθε ρόλος βλέπει όλο τον γκισέ. Συμφωνήστε ποιος διαβάζει το έντυπο δυνατά και συμπληρώστε το μαζί.")
                }
            }
        },

        // ── HVAC Week 1: The Routine Check ──
        'hvac-refrigeration-01': {
            speaker: 'tech_maria',
            mood: {
                encouraging: [
                    L("Excellent teamwork! Each of you is adding an important detail.",
                      "Εξαιρετική ομαδική δουλειά! Ο καθένας σας προσθέτει μια σημαντική λεπτομέρεια."),
                    L("You are really listening to each other. That is how professionals work.",
                      "Ακούτε πραγματικά ο ένας τον άλλον. Έτσι δουλεύουν οι επαγγελματίες.")
                ],
                neutral: [
                    L("Each of you has seen a different part of the job. Compare notes before you move on.",
                      "Ο καθένας σας είδε διαφορετικό κομμάτι της δουλειάς. Συγκρίνετε σημειώσεις πριν προχωρήσετε."),
                    L("Take a moment: what has each of you observed so far?",
                      "Σταθείτε λίγο: τι έχει παρατηρήσει ο καθένας σας μέχρι τώρα;")
                ],
                concerned: [
                    L("Some of you have not shared yet. On a real service call, every observation counts.",
                      "Κάποιοι από εσάς δεν έχετε πει ακόμη τι ξέρετε. Σε πραγματική κλήση σέρβις μετράει κάθε παρατήρηση."),
                    L("A missed detail can mean a return visit. Make sure everyone contributes.",
                      "Μια χαμένη λεπτομέρεια μπορεί να σημαίνει δεύτερη επίσκεψη. Φροντίστε να συνεισφέρουν όλοι.")
                ],
                worried: [
                    L("Team, stop for a moment. Poor communication leads to misdiagnosis. Let's hear from everyone, now.",
                      "Ομάδα, σταματήστε λίγο. Η κακή επικοινωνία οδηγεί σε λάθος διάγνωση. Ας ακούσουμε όλους, τώρα."),
                    L("Not everyone is taking part. On site, every member's input matters for safety and quality.",
                      "Δεν συμμετέχουν όλοι. Στο έργο, η συμβολή κάθε μέλους μετράει για την ασφάλεια και την ποιότητα.")
                ]
            },
            locations: {
                walk_in_cooler: {
                    hints: [
                        H('hotspot:temp_display_warning',
                          "Read the display first, then compare it with the 2–4 °C target. Always write the unit.",
                          "Διαβάστε πρώτα την ένδειξη και συγκρίνετέ τη με τον στόχο 2–4 °C. Γράφετε πάντα τη μονάδα."),
                        H('hotspot:frost_on_evaporator',
                          "Ice on the coils and a warm room at the same time. Ask yourselves what keeps letting moisture in.",
                          "Πάγος στα πηνία και ζεστός θάλαμος ταυτόχρονα. Αναρωτηθείτε τι αφήνει συνεχώς υγρασία να μπαίνει."),
                        H('decision:dp1_diagnosis_priority',
                          "Before you vote, separate symptoms from causes. Which problem is stopping the cooling right now?",
                          "Πριν ψηφίσετε, ξεχωρίστε τα συμπτώματα από τις αιτίες. Ποιο πρόβλημα σταματά την ψύξη αυτή τη στιγμή;")
                    ],
                    roles: {
                        navigator: L("You checked the defrost timer. Tell the team how long last night's cycle ran, and how long it should.",
                                     "Έλεγξες τον χρονοδιακόπτη απόψυξης. Πες στην ομάδα πόσο κράτησε ο χθεσινός κύκλος και πόσο θα έπρεπε."),
                        narrator: L("You know how the door is handled during deliveries. Tell the team; it matters more than it seems.",
                                    "Ξέρεις τι γίνεται με την πόρτα στις παραδόσεις. Πες το στην ομάδα· μετράει περισσότερο απ' όσο φαίνεται."),
                        recorder: L("Your service record mentions the door gasket eight months ago. Read the note to the team before you write.",
                                    "Το αρχείο σέρβις σου αναφέρει το λάστιχο της πόρτας πριν από οκτώ μήνες. Διάβασε τη σημείωση στην ομάδα πριν γράψεις."),
                        critic: L("Your energy data shows a trend over two billing cycles. Share the figure: it shows when the fault began.",
                                  "Τα στοιχεία ενέργειας που έχεις δείχνουν μια τάση σε δύο λογαριασμούς. Πες τον αριθμό: δείχνει πότε άρχισε η βλάβη.")
                    },
                    team: L("Today everyone sees every clue. Split the cooler between you, then compare what each of you found.",
                            "Σήμερα όλοι βλέπετε όλα τα στοιχεία. Μοιράστε τον θάλαμο μεταξύ σας και μετά συγκρίνετε τι βρήκε ο καθένας.")
                },
                condenser_unit: {
                    hints: [
                        H('hotspot:elevated_high_pressure',
                          "Read the high side and compare it with the 16–18 bar normal range. What does extra pressure cost the owner?",
                          "Διαβάστε την πίεση υψηλής και συγκρίνετέ τη με το κανονικό εύρος 16–18 bar. Τι κοστίζει στην ιδιοκτήτρια η επιπλέον πίεση;"),
                        H('hotspot:dirty_condenser_coils',
                          "Look through the grille. Clean coils show bare metal fins. What happens to heat transfer under a layer of dirt?",
                          "Κοιτάξτε μέσα από τη σχάρα. Τα καθαρά πηνία δείχνουν γυμνά μεταλλικά πτερύγια. Τι παθαίνει η μεταφορά θερμότητας κάτω από ένα στρώμα βρωμιάς;"),
                        H('decision:dp2_customer_recommendation',
                          "Think like the owner: cost, risk and her own staff's part. Which schedule could she really keep?",
                          "Σκεφτείτε σαν την ιδιοκτήτρια: κόστος, κίνδυνος και ο ρόλος του προσωπικού της. Ποιο πρόγραμμα θα μπορούσε πραγματικά να τηρήσει;")
                    ],
                    roles: {
                        navigator: L("You walked the rear wall. Tell the team what changed around the unit's base in the last two weeks.",
                                     "Περπάτησες κατά μήκος του πίσω τοίχου. Πες στην ομάδα τι άλλαξε γύρω από τη βάση της μονάδας τις τελευταίες δύο εβδομάδες."),
                        narrator: L("You heard about a neighbour's complaint. Share it: the noise may be a symptom, not just a nuisance.",
                                    "Έμαθες για το παράπονο ενός γείτονα. Πες το: ο θόρυβος μπορεί να είναι σύμπτωμα, όχι απλή ενόχληση."),
                        recorder: L("Your maintenance tag gives the service interval and a warranty warning. Read both to the team.",
                                    "Η ετικέτα συντήρησης που έχεις γράφει το διάστημα σέρβις και μια προειδοποίηση για την εγγύηση. Διάβασε και τα δύο στην ομάδα."),
                        critic: L("Your record shows what the higher pressure costs the owner. Share the figure before the team picks a plan.",
                                  "Το αρχείο σου δείχνει τι κοστίζει στην ιδιοκτήτρια η υψηλότερη πίεση. Πες τον αριθμό πριν η ομάδα διαλέξει πρόγραμμα.")
                    },
                    team: L("Everyone sees the whole unit. Agree who reads the gauges and who checks the base, then report back.",
                            "Όλοι βλέπετε ολόκληρη τη μονάδα. Συμφωνήστε ποιος διαβάζει τα μανόμετρα και ποιος ελέγχει τη βάση, και μετά ενημερώστε την ομάδα.")
                }
            }
        },

        // ── HVAC Week 2: The Frozen Evidence ──
        'hvac-refrigeration-02': {
            speaker: 'tech_dimitris',
            mood: {
                encouraging: [
                    L("Good reasoning. You are testing each clue against the others, the way investigators work.",
                      "Καλή συλλογιστική. Ελέγχετε κάθε στοιχείο με τα υπόλοιπα, όπως δουλεύουν οι ερευνητές."),
                    L("Every role has added evidence. Now the timeline is starting to hold together.",
                      "Κάθε ρόλος πρόσθεσε στοιχεία. Τώρα το χρονολόγιο αρχίζει να στέκει.")
                ],
                neutral: [
                    L("What do you know for certain, and what are you assuming? Compare your evidence.",
                      "Τι ξέρετε με βεβαιότητα και τι υποθέτετε; Συγκρίνετε τα στοιχεία σας."),
                    L("Each of you holds part of the night. Have you placed every piece on the timeline?",
                      "Ο καθένας σας κρατά ένα κομμάτι της νύχτας. Βάλατε κάθε κομμάτι στο χρονολόγιο;")
                ],
                concerned: [
                    L("An investigation with missing evidence reaches the wrong conclusion. Who has not shared yet?",
                      "Μια έρευνα με ελλιπή στοιχεία καταλήγει σε λάθος συμπέρασμα. Ποιος δεν έχει πει ακόμη τι ξέρει;"),
                    L("I hear one or two voices. The insurer will ask about every clue, so share them all.",
                      "Ακούω μία ή δύο φωνές. Ο ασφαλιστής θα ρωτήσει για κάθε στοιχείο, οπότε μοιραστείτε τα όλα.")
                ],
                worried: [
                    L("Stop and regroup. Fifteen thousand euros of stock depends on your report. Every role, share your evidence now.",
                      "Σταματήστε και ανασυνταχθείτε. Εμπόρευμα δεκαπέντε χιλιάδων ευρώ εξαρτάται από την αναφορά σας. Όλοι οι ρόλοι, μοιραστείτε τα στοιχεία σας τώρα."),
                    L("You are guessing, not investigating. Go round the team and lay out every piece of evidence.",
                      "Μαντεύετε, δεν ερευνάτε. Κάντε έναν γύρο στην ομάδα και παρουσιάστε κάθε στοιχείο.")
                ]
            },
            locations: {
                freezer_interior: {
                    hints: [
                        H('hotspot:freezer_temp_critical',
                          "Note the reading and the setpoint. How far has it drifted, and how long would that take?",
                          "Σημειώστε την ένδειξη και τον στόχο. Πόσο έχει αποκλίνει και πόσο χρόνο θα χρειαζόταν η απόκλιση;"),
                        H('hotspot:dry_evaporator_coils',
                          "No frost at all on a freezer coil. What does that tell you about the refrigerant flow?",
                          "Καθόλου πάγος σε πηνίο θαλάμου κατάψυξης. Τι σας λέει για τη ροή του ψυκτικού;"),
                        H('decision:dp_hypothesis_selection',
                          "Test each hypothesis against every role's evidence. Which one explains all of it, not just one clue?",
                          "Ελέγξτε κάθε υπόθεση με τα στοιχεία όλων των ρόλων. Ποια τα εξηγεί όλα, όχι μόνο ένα στοιχείο;")
                    ],
                    roles: {
                        navigator: L("You know what you heard around midnight. Share it, and when, so the team can place it on the timeline.",
                                     "Ξέρεις τι άκουσες γύρω στα μεσάνυχτα. Πες το, και πότε, για να το τοποθετήσει η ομάδα στο χρονολόγιο."),
                        narrator: L("You know how the freezer door was found in the morning. Tell the team; it may not be the cause, but it matters.",
                                    "Ξέρεις σε τι κατάσταση βρέθηκε η πόρτα του θαλάμου το πρωί. Πες το στην ομάδα· ίσως δεν είναι η αιτία, αλλά μετράει."),
                        recorder: L("Your logger printout has the times. Read them in order so the team can rebuild the night.",
                                    "Η εκτύπωση του καταγραφικού σου έχει τις ώρες. Διάβασέ τες με τη σειρά για να ανασυνθέσει η ομάδα τη νύχτα."),
                        critic: L("You checked the maintenance contract and the policy. Share what the gap means for the insurance claim.",
                                  "Έλεγξες το συμβόλαιο συντήρησης και το ασφαλιστήριο. Πες τι σημαίνει το κενό για την αποζημίωση.")
                    },
                    team: L("All of the evidence is visible to everyone. Work backwards together: what happened first, and what came after?",
                            "Όλα τα στοιχεία είναι ορατά σε όλους. Δουλέψτε προς τα πίσω μαζί: τι έγινε πρώτα και τι ακολούθησε;")
                },
                compressor_unit: {
                    hints: [
                        H('hotspot:silent_compressor',
                          "A stopped compressor is the end of the story. Look for what made it stop.",
                          "Ένας σταματημένος συμπιεστής είναι το τέλος της ιστορίας. Ψάξτε τι τον έκανε να σταματήσει."),
                        H('hotspot:low_oil_sight_glass',
                          "Compare the oil level with the middle of the sight glass. Then ask when oil was last added.",
                          "Συγκρίνετε τη στάθμη του λαδιού με τη μέση του δείκτη στάθμης. Μετά ρωτήστε πότε προστέθηκε λάδι τελευταία φορά."),
                        H('decision:dp_negligence_assessment',
                          "Separate what failed from what was missed. Your report must stand up in front of the insurer.",
                          "Ξεχωρίστε τι χάλασε από τι παραλείφθηκε. Η αναφορά σας πρέπει να σταθεί μπροστά στον ασφαλιστή.")
                    ],
                    roles: {
                        navigator: L("You saw the conditions in the machinery room last night. Tell the team about the door and the room temperature.",
                                     "Είδες τις συνθήκες στο μηχανοστάσιο χθες βράδυ. Πες στην ομάδα για την πόρτα και τη θερμοκρασία του χώρου."),
                        narrator: L("You examined the contactor and the surge protector. Explain what you found; the team cannot see inside the panel.",
                                    "Εξέτασες το ρελέ ισχύος και την προστασία υπέρτασης. Εξήγησε τι βρήκες· η ομάδα δεν βλέπει μέσα στον πίνακα."),
                        recorder: L("Your oil log shows when the level was last checked. Share the date so the team can set it against the manufacturer's schedule.",
                                    "Το ημερολόγιο λαδιού σου δείχνει πότε ελέγχθηκε τελευταία φορά η στάθμη. Πες την ημερομηνία, για να τη συγκρίνει η ομάδα με το πρόγραμμα του κατασκευαστή."),
                        critic: L("You hold the manufacturer's requirements and the policy clause. Share which checks were skipped and what that costs.",
                                  "Έχεις τις απαιτήσεις του κατασκευαστή και τον όρο του ασφαλιστηρίου. Πες ποιοι έλεγχοι παραλείφθηκαν και τι κοστίζει η παράλειψη.")
                    },
                    team: L("Every clue in the machinery room is open to all. Take one each, then explain the chain together.",
                            "Κάθε στοιχείο στο μηχανοστάσιο είναι ανοιχτό σε όλους. Πάρτε από ένα ο καθένας και εξηγήστε μαζί την αλυσίδα.")
                }
            }
        },

        // ── HVAC Week 3: Three Sides of the Story ──
        'hvac-refrigeration-03': {
            speaker: 'mediator_eirini',
            mood: {
                encouraging: [
                    L("Well done. You are hearing every side before judging, and that is how disputes get resolved.",
                      "Μπράβο. Ακούτε κάθε πλευρά πριν κρίνετε, και έτσι λύνονται οι διαφορές."),
                    L("I can hear all four viewpoints in your discussion. That is real mediation.",
                      "Ακούω και τις τέσσερις οπτικές στη συζήτησή σας. Αυτό είναι πραγματική διαμεσολάβηση.")
                ],
                neutral: [
                    L("Each of you holds one side of the story. Have all of them been heard yet?",
                      "Ο καθένας σας κρατά μια πλευρά της ιστορίας. Ακούστηκαν όλες;"),
                    L("Try restating a teammate's point before you answer it. It keeps the discussion fair.",
                      "Δοκιμάστε να επαναλάβετε το σημείο ενός μέλους της ομάδας πριν απαντήσετε. Έτσι η συζήτηση μένει δίκαιη.")
                ],
                concerned: [
                    L("One side is missing from the conversation. Who has not shared their account yet?",
                      "Από τη συζήτηση λείπει μια πλευρά. Ποιος δεν έχει μοιραστεί ακόμη τη δική του εκδοχή;"),
                    L("A complaint resolved on half the facts comes back. Make room for every voice.",
                      "Ένα παράπονο που λύνεται με τα μισά στοιχεία επιστρέφει. Αφήστε χώρο για κάθε φωνή.")
                ],
                worried: [
                    L("Let's pause. Right now the team sounds like the dispute itself. Each role, share your side calmly.",
                      "Ας κάνουμε μια παύση. Αυτή τη στιγμή η ομάδα μοιάζει με την ίδια τη διαφορά. Όλοι οι ρόλοι, πείτε ήρεμα τη δική σας πλευρά."),
                    L("Nobody can mediate what they have not heard. Go round the team, one account each.",
                      "Κανείς δεν μπορεί να μεσολαβήσει για κάτι που δεν άκουσε. Ακούστε όλους με τη σειρά, μία εκδοχή ο καθένας.")
                ]
            },
            locations: {
                technician_view: {
                    hints: [
                        H('hotspot:tech_install_records',
                          "Read the signed records as evidence, not as a verdict. What do they prove, and what do they leave out?",
                          "Διαβάστε τα υπογεγραμμένα αρχεία ως στοιχεία, όχι ως ετυμηγορία. Τι αποδεικνύουν και τι αφήνουν έξω;"),
                        H('hotspot:wall_extension_blockage',
                          "Compare the installation photo with the unit today. When did the change happen, and who made it?",
                          "Συγκρίνετε τη φωτογραφία της εγκατάστασης με τη μονάδα σήμερα. Πότε έγινε η αλλαγή και ποιος την έκανε;"),
                        H('hotspot:thermal_camera_scan',
                          "Look at where the heat gathers. Describe the pattern in neutral words before deciding whose fault it is.",
                          "Δείτε πού συγκεντρώνεται η θερμότητα. Περιγράψτε το μοτίβο με ουδέτερα λόγια πριν αποφασίσετε τίνος είναι το λάθος.")
                    ],
                    roles: {
                        navigator: L("You hold Andreas's site notes and photos. Share what they show about the outdoor unit, with the dates.",
                                     "Έχεις τις σημειώσεις και τις φωτογραφίες του Ανδρέα. Πες τι δείχνουν για την εξωτερική μονάδα, με τις ημερομηνίες."),
                        narrator: L("You speak for Sofia. Tell the team about her calls to the company, in her words, without blaming anyone yet.",
                                    "Μιλάς για λογαριασμό της Σοφίας. Πες στην ομάδα για τα τηλεφωνήματά της στην εταιρεία, με τα λόγια της, χωρίς να κατηγορήσεις ακόμη κανέναν."),
                        recorder: L("Your readings show the set and actual temperatures, and the filter's state. Report the numbers exactly.",
                                    "Οι μετρήσεις σου δείχνουν τη ρυθμισμένη και την πραγματική θερμοκρασία και την κατάσταση του φίλτρου. Δώσε τους αριθμούς με ακρίβεια."),
                        critic: L("You reviewed the installation paperwork. Tell the team which mandatory step is missing from the report.",
                                  "Εξέτασες τα έγγραφα της εγκατάστασης. Πες στην ομάδα ποιο υποχρεωτικό βήμα λείπει από την αναφορά.")
                    },
                    team: L("Everyone sees the technician's side in full. Listen to it fairly first; Sofia's side comes next.",
                            "Όλοι βλέπετε ολόκληρη την πλευρά του τεχνικού. Ακούστε την πρώτα δίκαια· η πλευρά της Σοφίας ακολουθεί.")
                },
                customer_view: {
                    hints: [
                        H('hotspot:customer_temp_diary',
                          "Sofia's diary is careful work. Find the pattern on hot days and report it in her terms.",
                          "Το ημερολόγιο της Σοφίας είναι προσεκτική δουλειά. Βρείτε το μοτίβο στις ζεστές μέρες και αναφέρετέ το με τους δικούς της όρους."),
                        H('decision:dp_blame_assignment',
                          "Responsibility is rarely one person's. Before voting, list what each side could have done differently.",
                          "Η ευθύνη σπάνια ανήκει σε ένα μόνο πρόσωπο. Πριν ψηφίσετε, γράψτε τι θα μπορούσε να κάνει διαφορετικά κάθε πλευρά."),
                        H('decision:dp_resolution_choice',
                          "A good resolution meets interests, not positions. What does Sofia need, and what can CoolTech fairly offer?",
                          "Μια καλή λύση καλύπτει συμφέροντα, όχι θέσεις. Τι χρειάζεται η Σοφία και τι μπορεί να προσφέρει δίκαια η CoolTech;")
                    ],
                    roles: {
                        navigator: L("Andreas's field notes record which unit size was recommended and which was chosen. Share both with the team.",
                                     "Οι σημειώσεις του Ανδρέα καταγράφουν ποιο μέγεθος μονάδας προτάθηκε και ποιο επιλέχθηκε. Πες και τα δύο στην ομάδα."),
                        narrator: L("Sofia overheard a remark that shaped her view. Tell the team what she heard, and how it made her feel.",
                                    "Η Σοφία άκουσε κατά τύχη ένα σχόλιο που διαμόρφωσε την άποψή της. Πες στην ομάδα τι άκουσε και πώς ένιωσε."),
                        recorder: L("Your assessment measured the refrigerant charge. Report the figure and the two possible causes.",
                                    "Η αξιολόγησή σου μέτρησε την πλήρωση ψυκτικού. Δώσε τον αριθμό και τις δύο πιθανές αιτίες."),
                        critic: L("You found something in the complaint history. Share it: it decides whether the problem is one person or a process.",
                                  "Βρήκες κάτι στο ιστορικό παραπόνων. Πες το: κρίνει αν το πρόβλημα είναι ένα πρόσωπο ή μια διαδικασία.")
                    },
                    team: L("Everyone sees Sofia's evidence. Put it beside the technician's account and look for where they agree.",
                            "Όλοι βλέπετε τα στοιχεία της Σοφίας. Βάλτε τα δίπλα στην εκδοχή του τεχνικού και βρείτε πού συμφωνούν.")
                }
            }
        },

        // ── HVAC Week 4: The Handover ──
        'hvac-refrigeration-04': {
            speaker: 'incoming_lead_stavros',
            mood: {
                encouraging: [
                    L("That is a handover I can work from. Every role has told me what I need tonight.",
                      "Με τέτοια παράδοση μπορώ να δουλέψω. Κάθε ρόλος μου είπε ό,τι χρειάζομαι απόψε."),
                    L("Clear and complete. I know the status, the reasons and the risks. Keep going like that.",
                      "Σαφές και πλήρες. Ξέρω την κατάσταση, τους λόγους και τους κινδύνους. Συνεχίστε έτσι.")
                ],
                neutral: [
                    L("I take over in a few hours. What else should I know that is not written down yet?",
                      "Αναλαμβάνω σε λίγες ώρες. Τι άλλο πρέπει να ξέρω που δεν έχει γραφτεί ακόμη;"),
                    L("Tell me the why, not just the what. Has every role added their part?",
                      "Πείτε μου το γιατί, όχι μόνο το τι. Έχει προσθέσει κάθε ρόλος το κομμάτι του;")
                ],
                concerned: [
                    L("I am hearing gaps. If one of you knows something, my crew needs it before tonight.",
                      "Ακούω κενά. Αν κάποιος από εσάς ξέρει κάτι, το συνεργείο μου το χρειάζεται πριν από το βράδυ."),
                    L("Half a handover is how accidents happen. Who still has information to share?",
                      "Από μισή παράδοση γίνονται τα ατυχήματα. Ποιος έχει ακόμη πληροφορίες να μοιραστεί;")
                ],
                worried: [
                    L("Stop. I cannot send my crew up there on what I have heard so far. Every role, talk to me now.",
                      "Σταματήστε. Δεν μπορώ να στείλω το συνεργείο μου πάνω με όσα έχω ακούσει. Όλοι οι ρόλοι, μιλήστε μου τώρα."),
                    L("Unsafe handover. Nobody leaves until each of you has told the team what you know.",
                      "Μη ασφαλής παράδοση. Κανείς δεν φεύγει μέχρι να πει ο καθένας στην ομάδα ό,τι ξέρει.")
                ]
            },
            locations: {
                outdoor_unit_area: {
                    hints: [
                        H('hotspot:hvac04_odu1_ready',
                          "Ready for a pressure test, says the note. What exactly must the night shift check before they start?",
                          "Έτοιμη για δοκιμή πίεσης, γράφει το σημείωμα. Τι ακριβώς πρέπει να ελέγξει η νυχτερινή βάρδια πριν ξεκινήσει;"),
                        H('hotspot:hvac04_odu3_bend_hazard',
                          "A safety concern must be written in the handover, not just spoken. How will the next shift find it?",
                          "Ένα θέμα ασφάλειας πρέπει να γραφτεί στην παράδοση, όχι μόνο να ειπωθεί. Πώς θα το βρει η επόμενη βάρδια;"),
                        H('decision:prioritization_decision',
                          "Rank by safety first, then by what is ready. Ask each role what could go wrong tonight.",
                          "Ιεραρχήστε πρώτα με βάση την ασφάλεια και μετά με βάση ό,τι είναι έτοιμο. Ρωτήστε κάθε ρόλο τι μπορεί να πάει στραβά απόψε.")
                    ],
                    roles: {
                        navigator: L("You know about a problem on ODU-3 that never reached the written handover. Tell the team before tonight's work starts.",
                                     "Ξέρεις για ένα πρόβλημα στην ODU-3 που δεν γράφτηκε ποτέ στην παράδοση. Πες το στην ομάδα πριν ξεκινήσει η αποψινή δουλειά."),
                        narrator: L("You have been dealing with the ODU-2 breaker all day. Share how often it tripped and what you suspect.",
                                    "Ασχολείσαι όλη μέρα με τον αυτόματο της ODU-2. Πες πόσο συχνά έπεφτε και τι υποψιάζεσαι."),
                        recorder: L("You compared the handover form with the rooftop. Tell the team where the paperwork and the units disagree.",
                                    "Σύγκρινες το έντυπο παράδοσης με την ταράτσα. Πες στην ομάδα πού διαφωνούν τα χαρτιά με τις μονάδες."),
                        critic: L("Your inspection found a labelling problem on ODU-1's piping. Explain it before anyone pressurises the system.",
                                  "Ο έλεγχός σου βρήκε πρόβλημα στη σήμανση των σωληνώσεων της ODU-1. Εξήγησέ το πριν βάλει κανείς πίεση στο σύστημα.")
                    },
                    team: L("Both shifts see the whole rooftop here. Walk the units in order and agree on one status for each.",
                            "Και οι δύο βάρδιες βλέπουν όλη την ταράτσα εδώ. Ελέγξτε τις μονάδες μία μία και συμφωνήστε μία κατάσταση για την καθεμία.")
                },
                indoor_units_area: {
                    hints: [
                        H('hotspot:hvac04_room105_drain',
                          "A drain problem can flood a guest room once the cooling runs. Note the room, the problem and who follows it up.",
                          "Ένα πρόβλημα αποχέτευσης μπορεί να πλημμυρίσει ένα δωμάτιο μόλις δουλέψει η ψύξη. Σημειώστε το δωμάτιο, το πρόβλημα και ποιος το παρακολουθεί."),
                        H('hotspot:hvac04_floor3_available',
                          "Check the access plan against the work plan. Where can the night shift actually start?",
                          "Ελέγξτε το πρόγραμμα πρόσβασης σε σχέση με το πλάνο εργασιών. Από πού μπορεί πραγματικά να ξεκινήσει η νυχτερινή βάρδια;"),
                        H('decision:safety_communication_decision',
                          "Picture a tired technician at 3 a.m. reading your handover. Where must the safety points sit to be seen?",
                          "Φανταστείτε έναν κουρασμένο τεχνικό στις 3 τα ξημερώματα να διαβάζει την παράδοσή σας. Πού πρέπει να είναι τα θέματα ασφάλειας για να φαίνονται;")
                    ],
                    roles: {
                        navigator: L("You agreed a change to the floor sequence that is not on paper. Tell the team, or the night plan will fail.",
                                     "Συμφώνησες μια αλλαγή στη σειρά των ορόφων που δεν υπάρχει γραπτώς. Πες το στην ομάδα, αλλιώς το νυχτερινό πλάνο θα αποτύχει."),
                        narrator: L("You improvised a drain fix on floor 2 and meant to mention it. Mention it now, with the room number.",
                                    "Αυτοσχεδίασες μια λύση στην αποχέτευση στον 2ο όροφο και ήθελες να το αναφέρεις. Ανάφερέ το τώρα, με τον αριθμό του δωματίου."),
                        recorder: L("Your room check found a cable size problem on floor 1. Share the size you found and the size specified.",
                                    "Ο έλεγχος δωματίων σου βρήκε πρόβλημα στη διατομή καλωδίου στον 1ο όροφο. Πες ποια διατομή βρήκες και ποια προβλέπεται."),
                        critic: L("Your controller test showed how rooms 201 to 204 are wired. Explain why the wiring fails under full load.",
                                  "Η δοκιμή του χειριστηρίου (controller) που έκανες έδειξε πώς είναι καλωδιωμένα τα δωμάτια 201 έως 204. Εξήγησε γιατί η καλωδίωση θα αποτύχει σε πλήρες φορτίο.")
                    },
                    team: L("Everyone sees every room here. Go floor by floor and agree what is finished, blocked or unsafe.",
                            "Όλοι βλέπετε κάθε δωμάτιο εδώ. Πηγαίνετε όροφο προς όροφο και συμφωνήστε τι έχει τελειώσει, τι έχει κολλήσει και τι δεν είναι ασφαλές.")
                }
            }
        },

        // ── HVAC Week 5: The Ripple ──
        'hvac-refrigeration-05': {
            speaker: 'michalis',
            mood: {
                encouraging: [
                    L("Good. Under pressure you are still checking with each other. That keeps people and equipment safe.",
                      "Ωραία. Υπό πίεση εξακολουθείτε να συνεννοείστε. Αυτό κρατά ασφαλείς ανθρώπους και εξοπλισμό."),
                    L("Calm and clear. Every role has put their facts on the table. Now we can decide well.",
                      "Ήρεμα και καθαρά. Κάθε ρόλος έβαλε τα στοιχεία του στο τραπέζι. Τώρα μπορούμε να αποφασίσουμε σωστά.")
                ],
                neutral: [
                    L("Pressure makes people rush. Take one minute: has every role said what they know?",
                      "Η πίεση κάνει τους ανθρώπους να βιάζονται. Ένα λεπτό: έχει πει κάθε ρόλος ό,τι ξέρει;"),
                    L("Each choice tonight has a knock-on effect. Check your facts with each other first.",
                      "Κάθε απόφαση απόψε έχει αλυσιδωτές συνέπειες. Ελέγξτε πρώτα τα στοιχεία σας μεταξύ σας.")
                ],
                concerned: [
                    L("Someone is holding back a fact we need. In an emergency, silence is expensive.",
                      "Κάποιος κρατά για τον εαυτό του ένα στοιχείο που χρειαζόμαστε. Σε έκτακτη ανάγκη, η σιωπή κοστίζει."),
                    L("I hear decisions but not reasons. Who has not shared their side yet?",
                      "Ακούω αποφάσεις αλλά όχι λόγους. Ποιος δεν έχει πει ακόμη τη δική του πλευρά;")
                ],
                worried: [
                    L("Stop. We are about to decide blind. Each of you, one fact, right now.",
                      "Σταματήστε. Πάμε να αποφασίσουμε στα τυφλά. Ο καθένας σας, ένα στοιχείο, τώρα."),
                    L("The seafood, the compressor and the owner's trust are all at risk. Talk to each other before acting.",
                      "Τα θαλασσινά, ο συμπιεστής και η εμπιστοσύνη της ιδιοκτήτριας κινδυνεύουν. Μιλήστε μεταξύ σας πριν δράσετε.")
                ]
            },
            locations: {
                'walk-in-cooler': {
                    hints: [
                        H('hotspot:hvac05_suction_pressure_low',
                          "Compare the suction reading with the normal range. Low suction with a warm box points somewhere specific.",
                          "Συγκρίνετε την πίεση αναρρόφησης με το κανονικό εύρος. Χαμηλή αναρρόφηση με ζεστό θάλαμο δείχνει κάπου συγκεκριμένα."),
                        H('hotspot:hvac05_temp_climbing',
                          "Every degree costs time. Work out how long the seafood has before the limit in the restaurant's plan.",
                          "Κάθε βαθμός κοστίζει χρόνο. Υπολογίστε πόσο χρόνο έχουν τα θαλασσινά μέχρι το όριο στο σχέδιο του εστιατορίου."),
                        H('decision:dp-1-repair-strategy',
                          "Fast or right? Before you vote, ask each role what the risk is on their side.",
                          "Γρήγορα ή σωστά; Πριν ψηφίσετε, ρωτήστε κάθε ρόλο ποιος είναι ο κίνδυνος από τη δική του πλευρά.")
                    ],
                    roles: {
                        navigator: L("You have seen the same failure before, and you kept the data. Tell the team how that repair ended.",
                                     "Έχεις ξαναδεί τέτοια βλάβη και κράτησες τα στοιχεία. Πες στην ομάδα πώς τελείωσε εκείνη η επισκευή."),
                        narrator: L("You know what you want the service report to say about the valve. Tell the team; the technician is the one who writes it.",
                                    "Ξέρεις τι θέλεις να γράφει η αναφορά σέρβις για τη βαλβίδα. Πες το στην ομάδα· τη γράφει ο τεχνικός."),
                        recorder: L("You know where the correct valve is and how long the courier window stays open. Say it now; the clock is running.",
                                    "Ξέρεις πού βρίσκεται η σωστή βαλβίδα και πόσο μένει ανοιχτό το περιθώριο για την ταχυμεταφορά. Πες το τώρα· ο χρόνος τρέχει."),
                        critic: L("You know the limit in the restaurant's plan and how fast the temperature is rising. Tell the team how much time is left.",
                                  "Ξέρεις το όριο στο σχέδιο του εστιατορίου και πόσο γρήγορα ανεβαίνει η θερμοκρασία. Πες στην ομάδα πόσος χρόνος απομένει.")
                    },
                    team: L("Everyone sees the whole cooler. Split the readings, then build one picture of the risk in the next few minutes.",
                            "Όλοι βλέπετε ολόκληρο τον θάλαμο. Μοιράστε τις μετρήσεις και φτιάξτε σε λίγα λεπτά μία εικόνα του κινδύνου.")
                },
                'repair-in-progress': {
                    hints: [
                        H('hotspot:hvac05_inspector_prior_flag',
                          "The inspector already knows something. Decide together what you tell her, and say it plainly.",
                          "Η επιθεωρήτρια ήδη γνωρίζει κάτι. Αποφασίστε μαζί τι θα της πείτε και πείτε το απλά."),
                        H('decision:dp-2-inspector-handling',
                          "An inspector works with businesses that show good faith. What would good faith look like tonight?",
                          "Μια επιθεωρήτρια συνεργάζεται με επιχειρήσεις που δείχνουν καλή πίστη. Πώς θα έμοιαζε η καλή πίστη απόψε;"),
                        H('decision:dp-3-outcome-response',
                          "Whatever happened, the report outlives the night. Agree on what you own and what you will change.",
                          "Ό,τι κι αν έγινε, η αναφορά θα μείνει και μετά τη νύχτα. Συμφωνήστε για ποια πράγματα αναλαμβάνετε την ευθύνη και τι θα αλλάξετε.")
                    ],
                    roles: {
                        navigator: L("The valve's behaviour matches a case on your phone. Share what you know, and decide with the team who else should hear it.",
                                     "Η συμπεριφορά της βαλβίδας ταιριάζει με ένα περιστατικό στο κινητό σου. Πες τι ξέρεις και αποφάσισε με την ομάδα ποιος άλλος πρέπει να το ακούσει."),
                        narrator: L("You know a condition in the insurance policy that tonight's repair may break. Tell the team before anyone signs.",
                                    "Ξέρεις έναν όρο του ασφαλιστηρίου που η αποψινή επισκευή ίσως παραβιάζει. Πες το στην ομάδα πριν υπογράψει κανείς."),
                        recorder: L("Your timeline shows why the correct valve was not ordered in time. Read it to the team, with the times.",
                                    "Το χρονολόγιό σου δείχνει γιατί η σωστή βαλβίδα δεν παραγγέλθηκε εγκαίρως. Διάβασέ το στην ομάδα, με τις ώρες."),
                        critic: L("You know what makes tonight a managed incident, not a violation. Share it; the team's answer to the inspector depends on it.",
                                  "Ξέρεις τι κάνει το αποψινό διαχειρισμένο περιστατικό και όχι παράβαση. Πες το· από αυτό κρέμεται η απάντηση της ομάδας στην επιθεωρήτρια.")
                    },
                    team: L("Everyone sees the repair as it unfolds. Agree who watches the readings and who speaks for the team.",
                            "Όλοι βλέπετε την επισκευή όπως εξελίσσεται. Συμφωνήστε ποιος παρακολουθεί τις μετρήσεις και ποιος μιλά για την ομάδα.")
                }
            }
        },

        // ── HVAC Week 6: The Confluence ──
        'hvac-refrigeration-06': {
            speaker: 'christos',
            mood: {
                encouraging: [
                    L("Look at that: HVAC and electrical agreeing. Write it down before anyone changes their mind.",
                      "Για δείτε: HVAC και ηλεκτρολόγοι συμφωνούν. Γράψτε το πριν αλλάξει κανείς γνώμη."),
                    L("Every trade has been heard. That is how a project finishes on time.",
                      "Ακούστηκε κάθε ειδικότητα. Έτσι τελειώνει ένα έργο στην ώρα του.")
                ],
                neutral: [
                    L("Good start. Has each trade put its numbers on the table, or only its opinions?",
                      "Καλή αρχή. Έβαλε κάθε ειδικότητα τους αριθμούς της στο τραπέζι ή μόνο τις απόψεις της;"),
                    L("We are on schedule, just. Check that every role has shared before we decide.",
                      "Είμαστε στο χρονοδιάγραμμα, οριακά. Ελέγξτε ότι μίλησε κάθε ρόλος πριν αποφασίσουμε.")
                ],
                concerned: [
                    L("I am hearing two monologues, not a meeting. Who has data we have not seen?",
                      "Ακούω δύο μονολόγους, όχι σύσκεψη. Ποιος έχει στοιχεία που δεν έχουμε δει;"),
                    L("Missing information now becomes a change order later. Share what you hold.",
                      "Η πληροφορία που λείπει τώρα γίνεται τροποποίηση έργου αργότερα. Μοιραστείτε ό,τι έχετε.")
                ],
                worried: [
                    L("Time out. On a deadline like ours, silence is the most expensive item. Everyone, share now.",
                      "Στοπ, μια στιγμή. Με τέτοια προθεσμία, η σιωπή είναι το ακριβότερο κονδύλι. Όλοι, πείτε τώρα τι ξέρετε."),
                    L("We will not solve a coordination problem by working alone. Each role, put your facts on the table.",
                      "Ένα πρόβλημα συντονισμού δεν λύνεται αν δουλεύει ο καθένας μόνος του. Όλοι οι ρόλοι, βάλτε τα στοιχεία σας στο τραπέζι.")
                ]
            },
            locations: {
                'server-room': {
                    hints: [
                        H('hotspot:hvac06_cable_tray_crossing',
                          "Two approved designs, one physical space. Describe the clash in facts first; blame can wait.",
                          "Δύο εγκεκριμένα σχέδια, ένας χώρος. Περιγράψτε πρώτα τη σύγκρουση με γεγονότα· οι ευθύνες μπορούν να περιμένουν."),
                        H('hotspot:hvac06_pue_penalty_clause',
                          "Put a number on doing nothing. A clear cost helps both trades agree to move.",
                          "Βάλτε έναν αριθμό στο κόστος της αδράνειας. Ένα σαφές κόστος βοηθά και τις δύο ειδικότητες να συμφωνήσουν να κινηθούν."),
                        H('decision:cable-tray-resolution',
                          "Before you vote, check that both trades can live with the option. A winner and a loser means delays.",
                          "Πριν ψηφίσετε, ελέγξτε ότι και οι δύο ειδικότητες μπορούν να δεχτούν την επιλογή. Νικητής και ηττημένος σημαίνει καθυστερήσεις.")
                    ],
                    roles: {
                        navigator: L("You hold the signed HVAC approval. Share what it shows, calmly; facts settle more than arguments.",
                                     "Έχεις την υπογεγραμμένη έγκριση του HVAC. Πες τι δείχνει, ήρεμα· τα γεγονότα πείθουν περισσότερο από τα επιχειρήματα."),
                        narrator: L("You know how the cable tray got approved and which meeting never happened. Tell the team; it explains the clash.",
                                    "Ξέρεις πώς εγκρίθηκε η καλωδιοσκάλα και ποια σύσκεψη δεν έγινε ποτέ. Πες το στην ομάδα· εξηγεί τη σύγκρουση."),
                        recorder: L("You hold the deadline and the penalty figures. Share them early; they set how fast we must agree.",
                                    "Έχεις την προθεσμία και τα ποσά των ποινικών ρητρών. Πες τα νωρίς· καθορίζουν πόσο γρήγορα πρέπει να συμφωνήσουμε."),
                        critic: L("You have seen a clash like ours on earlier projects. Tell the team which approach finished on time.",
                                  "Έχεις δει τέτοια σύγκρουση σε προηγούμενα έργα. Πες στην ομάδα ποια προσέγγιση τελείωσε στην ώρα της.")
                    },
                    team: L("Everyone sees both trades' data here. Lay the HVAC and electrical facts side by side before proposing anything.",
                            "Όλοι βλέπετε εδώ τα στοιχεία και των δύο ειδικοτήτων. Βάλτε δίπλα δίπλα τα δεδομένα του HVAC και τα ηλεκτρολογικά πριν προτείνετε κάτι.")
                },
                'electrical-room': {
                    hints: [
                        H('hotspot:hvac06_pipe_route_conflict',
                          "Water and switchgear in one room. Name the safety risk first, then look for routes that avoid it.",
                          "Νερό και ηλεκτρικοί πίνακες στον ίδιο χώρο. Ονομάστε πρώτα τον κίνδυνο και μετά ψάξτε διαδρομές που τον αποφεύγουν."),
                        H('decision:pipe-routing-decision',
                          "Weigh safety, cost and schedule together. Ask each role which of the three their evidence protects.",
                          "Ζυγίστε μαζί ασφάλεια, κόστος και χρονοδιάγραμμα. Ρωτήστε κάθε ρόλο ποιο από τα τρία προστατεύουν τα δικά του στοιχεία."),
                        H('decision:contingency-fund-request',
                          "A fund request needs one story from both teams. Can every role defend the figure you ask for?",
                          "Ένα αίτημα χρηματοδότησης θέλει μία κοινή ιστορία από τις δύο ομάδες. Μπορεί κάθε ρόλος να υπερασπιστεί το ποσό που ζητάτε;")
                    ],
                    roles: {
                        navigator: L("Your duct modelling gives an option, its airflow and its cost. Share all three so the team can compare.",
                                     "Η μοντελοποίηση των αεραγωγών σου δίνει μια επιλογή, τη ροή αέρα της και το κόστος της. Πες και τα τρία για να συγκρίνει η ομάδα."),
                        narrator: L("You know how much cabling can move under the floor, and at what cost. Tell the team; it changes the overhead problem.",
                                    "Ξέρεις πόση καλωδίωση μπορεί να περάσει κάτω από το δάπεδο και με τι κόστος. Πες το στην ομάδα· αλλάζει το πρόβλημα στην οροφή."),
                        recorder: L("You have the cost of both changes and of an HVAC redesign alone. Share both figures before the vote.",
                                    "Έχεις το κόστος των δύο αλλαγών και ενός ανασχεδιασμού HVAC μόνου του. Πες και τα δύο ποσά πριν από την ψηφοφορία."),
                        critic: L("You checked the combined solution against the efficiency target. Tell the team whether it meets the contract, and by how much.",
                                  "Έλεγξες τη συνδυασμένη λύση σε σχέση με τον στόχο απόδοσης. Πες στην ομάδα αν καλύπτει τη σύμβαση και με πόση διαφορά.")
                    },
                    team: L("Everyone sees both modifications. Combine them on paper and check cost, schedule and safety together.",
                            "Όλοι βλέπετε και τις δύο τροποποιήσεις. Συνδυάστε τες στο χαρτί και ελέγξτε μαζί κόστος, χρονοδιάγραμμα και ασφάλεια.")
                }
            }
        },

        // ── HVAC library extension: The Commissioning ──
        'hvac-refrigeration-x1': {
            speaker: 'eng_kostas',
            mood: {
                encouraging: [
                    L("Good. Every reading has a time and a unit. That is how a commissioning sheet earns its signature.",
                      "Ωραία. Κάθε ένδειξη έχει ώρα και μονάδα. Έτσι ένα φύλλο θέσης σε λειτουργία κερδίζει την υπογραφή του."),
                    L("You are checking the work against the paperwork before anyone signs. Keep going like that.",
                      "Ελέγχετε τη δουλειά με βάση τα έγγραφα πριν υπογράψει κανείς. Συνεχίστε έτσι.")
                ],
                neutral: [
                    L("Each of you holds one record of the installation. Has every role shared what its record shows?",
                      "Ο καθένας σας κρατά ένα αρχείο της εγκατάστασης. Έχει μοιραστεί κάθε ρόλος τι δείχνει το αρχείο του;"),
                    L("Write every reading with its unit and its time. A number without a unit tells the next engineer nothing.",
                      "Γράψτε κάθε ένδειξη με τη μονάδα και την ώρα της. Ένας αριθμός χωρίς μονάδα δεν λέει τίποτα στον επόμενο μηχανικό.")
                ],
                concerned: [
                    L("I hear guesses about the leak. A test record cannot rest on guesses. Who has not shared yet?",
                      "Ακούω εικασίες για τη διαρροή. Ένα δελτίο δοκιμής δεν στηρίζεται σε εικασίες. Ποιος δεν έχει πει ακόμη τι ξέρει;"),
                    L("One missing reading, and the system is handed over on a guess. Check that every role has spoken.",
                      "Μία ένδειξη που λείπει, και το σύστημα παραδίδεται με βάση μια εικασία. Βεβαιωθείτε ότι μίλησε κάθε ρόλος.")
                ],
                worried: [
                    L("Stop. Nobody signs a test that has not been explained. Every role, share your record now, one at a time.",
                      "Σταματήστε. Κανείς δεν υπογράφει μια δοκιμή που δεν έχει εξηγηθεί. Όλοι οι ρόλοι, μοιραστείτε τώρα το αρχείο σας, ένας ένας."),
                    L("A cold room that fails costs more than a late one. Go round the team before anyone decides.",
                      "Ένας ψυκτικός θάλαμος που αποτυγχάνει κοστίζει περισσότερο από έναν που αργεί. Κάντε έναν γύρο στην ομάδα πριν αποφασίσει κανείς.")
                ]
            },
            locations: {
                pipe_run: {
                    hints: [
                        H('hotspot:x1_test_pressure_fall',
                          "Compare the reading now with the reading at the start, and ask whether a change in temperature could explain the fall.",
                          "Συγκρίνετε την τωρινή ένδειξη με την ένδειξη στην αρχή και αναρωτηθείτε αν μια αλλαγή θερμοκρασίας θα μπορούσε να εξηγήσει την πτώση."),
                        H('hotspot:x1_leaking_tee_j4',
                          "Note which joint is leaking and which line it is on. The team needs both before anyone plans a repair.",
                          "Σημειώστε ποια σύνδεση έχει διαρροή και σε ποια γραμμή βρίσκεται. Η ομάδα χρειάζεται και τα δύο πριν σχεδιάσει κανείς επισκευή."),
                        H('decision:dp1_failed_pressure_test',
                          "Before you vote, ask which choice would let the team sign the test record honestly.",
                          "Πριν ψηφίσετε, αναρωτηθείτε ποια επιλογή θα επέτρεπε στην ομάδα να υπογράψει με ειλικρίνεια το δελτίο δοκιμής.")
                    ],
                    roles: {
                        navigator: L("Your test record says what the gauge should show and how much fall is allowed. Share both, and what the corridor temperature rules out.",
                                     "Το δελτίο δοκιμής σου λέει τι πρέπει να δείχνει το μανόμετρο και πόση πτώση επιτρέπεται. Πες και τα δύο, και τι αποκλείει η θερμοκρασία του διαδρόμου."),
                        narrator: L("You know what your depot needs and by when. Tell the team what arrives, and what happens if the room is not ready.",
                                    "Ξέρεις τι χρειάζεται η αποθήκη σου και ως πότε. Πες στην ομάδα τι φτάνει και τι γίνεται αν ο θάλαμος δεν είναι έτοιμος."),
                        recorder: L("Your drawing gives the spacing of the pipe clips. Compare it with the run and tell the team what you find.",
                                    "Το σχέδιό σου δίνει την απόσταση ανάμεσα στα στηρίγματα. Σύγκρινέ τη με το δίκτυο και πες στην ομάδα τι βρίσκεις."),
                        critic: L("The brazing log shows that not every joint was made the same way. Tell the team which ones differ, and why it matters.",
                                  "Το ημερολόγιο συγκολλήσεων δείχνει ότι δεν έγιναν όλες οι συνδέσεις με τον ίδιο τρόπο. Πες στην ομάδα ποιες διαφέρουν και γιατί έχει σημασία.")
                    },
                    team: L("Everyone sees the falling gauge. Put each role's finding along the pipe run, joint by joint, before you decide on the test.",
                            "Όλοι βλέπετε το μανόμετρο που πέφτει. Τοποθετήστε το εύρημα κάθε ρόλου πάνω στο δίκτυο, σύνδεση με σύνδεση, πριν αποφασίσετε για τη δοκιμή.")
                },
                condensing_unit: {
                    hints: [
                        H('hotspot:x1_vacuum_not_holding',
                          "A reading that keeps rising after isolation means a leak; one that rises, then stops, means moisture. What was touched after the pressure test?",
                          "Μια ένδειξη που συνεχίζει να ανεβαίνει μετά την απομόνωση σημαίνει διαρροή· αν ανεβαίνει και μετά σταματά, σημαίνει υγρασία. Σε ποια σημεία έγινε επέμβαση μετά τη δοκιμή πίεσης;"),
                        H('hotspot:x1_vapour_charging',
                          "Check which refrigerant the cylinder holds before anyone opens the valve. A blend has its own rule for how it is charged.",
                          "Ελέγξτε ποιο ψυκτικό περιέχει η φιάλη πριν ανοίξει κανείς τη βάνα. Ένα μείγμα έχει δικό του κανόνα για το πώς γίνεται η πλήρωση."),
                        H('decision:dp2_client_deadline',
                          "Before you vote, compare each answer with the deadline the client gave. Which promise can the team actually keep?",
                          "Πριν ψηφίσετε, συγκρίνετε κάθε απάντηση με την προθεσμία που έδωσε ο πελάτης. Ποια υπόσχεση μπορεί πραγματικά να κρατήσει η ομάδα;")
                    ],
                    roles: {
                        navigator: L("You know what was remade after the re-test passed. Tell the team, and what it means for the vacuum.",
                                     "Ξέρεις τι ξαναφτιάχτηκε αφού πέρασε η επαναληπτική δοκιμή. Πες το στην ομάδα, και τι σημαίνει για το κενό."),
                        narrator: L("You took a call about a visit later in the week. Tell the team who is coming, and what they will ask to see.",
                                    "Δέχτηκες ένα τηλεφώνημα για μια επίσκεψη αργότερα μέσα στην εβδομάδα. Πες στην ομάδα ποιος έρχεται και τι θα ζητήσει να δει."),
                        recorder: L("Your record gives the total charge for the run. Tell the team how much goes in, and how a blend is charged.",
                                    "Το αρχείο σου δίνει τη συνολική πλήρωση για το δίκτυο. Πες στην ομάδα πόσο ψυκτικό μπαίνει και πώς γίνεται η πλήρωση ενός μείγματος."),
                        critic: L("You know where a part on your checklist is right now. Tell the team, and what it means for the start-up.",
                                  "Ξέρεις πού βρίσκεται αυτή τη στιγμή ένα εξάρτημα από τη λίστα ελέγχου σου. Πες το στην ομάδα, και τι σημαίνει για την εκκίνηση.")
                    },
                    team: L("Everyone sees the vacuum reading. Line up what changed since the pressure test, then agree on what to tell Andreas.",
                            "Όλοι βλέπετε την ένδειξη του κενού. Βάλτε σε σειρά τι άλλαξε από τη δοκιμή πίεσης και μετά συμφωνήστε τι θα πείτε στον Ανδρέα.")
                }
            }
        },

        // ── Tourism Week 1: The VIP Check-In ──
        'tourism-01': {
            speaker: 'hotel_manager',
            mood: {
                encouraging: [
                    L("Excellent. You are sharing before you act, and the guest will feel the difference.",
                      "Εξαιρετικά. Μοιράζεστε πριν δράσετε, και ο πελάτης θα νιώσει τη διαφορά."),
                    L("That is front-desk teamwork: every role informed, one calm voice for the guest.",
                      "Αυτή είναι ομαδική δουλειά ρεσεψιόν: κάθε ρόλος ενημερωμένος, μία ήρεμη φωνή για τον πελάτη.")
                ],
                neutral: [
                    L("Mr Harrington is waiting. Has each role told the team what they know about his stay?",
                      "Ο κ. Harrington περιμένει. Έχει πει κάθε ρόλος στην ομάδα τι ξέρει για τη διαμονή του;"),
                    L("Before anyone speaks to the guest, check that the whole team has the same facts.",
                      "Πριν μιλήσει κανείς στον πελάτη, ελέγξτε ότι όλη η ομάδα έχει τα ίδια στοιχεία.")
                ],
                concerned: [
                    L("A VIP notices when staff are not aligned. Who still has information to share?",
                      "Ένας πελάτης VIP καταλαβαίνει όταν το προσωπικό δεν είναι συντονισμένο. Ποιος έχει ακόμη πληροφορίες να μοιραστεί;"),
                    L("I see people working alone. At the desk, one missing detail becomes a complaint.",
                      "Βλέπω ανθρώπους να δουλεύουν μόνοι τους. Στη ρεσεψιόν, μια λεπτομέρεια που λείπει γίνεται παράπονο.")
                ],
                worried: [
                    L("Let's regroup before the guest notices. Each role, share your information now.",
                      "Ας ανασυνταχθούμε πριν το καταλάβει ο πελάτης. Όλοι οι ρόλοι, μοιραστείτε τις πληροφορίες σας τώρα."),
                    L("Nobody should face a VIP guest with half the facts. Go round the team, one detail each.",
                      "Κανείς δεν πρέπει να βρεθεί μπροστά σε πελάτη VIP με τα μισά στοιχεία. Ακούστε όλους με τη σειρά, μία λεπτομέρεια ο καθένας.")
                ]
            },
            locations: {
                tourism_01_loc1: {
                    hints: [
                        H('hotspot:pms_room_conflict',
                          "The system shows no sea-view room assigned. Before you promise anything, check every option the team can see.",
                          "Το σύστημα δεν δείχνει να έχει δοθεί δωμάτιο με θέα στη θάλασσα. Πριν υποσχεθείτε οτιδήποτε, ελέγξτε κάθε επιλογή που βλέπει η ομάδα."),
                        H('hotspot:passport_verification',
                          "Identity checks are routine, not suspicion. Explain the step to the guest in one friendly sentence.",
                          "Ο έλεγχος ταυτότητας είναι ρουτίνα, όχι καχυποψία. Εξηγήστε το βήμα στον πελάτη με μία φιλική πρόταση."),
                        H('decision:dp1_room_assignment',
                          "List the guest's requirements first, then test each room against all of them before you vote.",
                          "Γράψτε πρώτα τις απαιτήσεις του πελάτη και ελέγξτε κάθε δωμάτιο με όλες πριν ψηφίσετε.")
                    ],
                    roles: {
                        navigator: L("The booking confirmation you hold carries an alert that other departments need before breakfast. Share it with the team.",
                                     "Η επιβεβαίωση κράτησης που έχεις περιέχει μια ειδοποίηση που χρειάζονται άλλα τμήματα πριν από το πρωινό. Μοιράσου τη με την ομάδα."),
                        narrator: L("Your late-arrival protocol includes a number the guest must receive tonight. Tell the team what it is and why.",
                                    "Το πρωτόκολλο καθυστερημένης άφιξης που έχεις περιλαμβάνει έναν αριθμό που πρέπει να πάρει ο πελάτης απόψε. Πες στην ομάδα ποιος είναι και γιατί."),
                        recorder: L("Your room chart shows one room that fits every request, with a catch. Explain the catch to the team.",
                                    "Ο πίνακας δωματίων που έχεις δείχνει ένα δωμάτιο που καλύπτει κάθε αίτημα, αλλά με μια δυσκολία. Εξήγησε τη δυσκολία στην ομάδα."),
                        critic: L("Your pre-arrival checklist has one item that failed. Tell the team which room and why, before the key card is issued.",
                                  "Η λίστα ελέγχου άφιξης που κρατάς έχει ένα σημείο που απέτυχε. Πες στην ομάδα ποιο δωμάτιο και γιατί, πριν εκδοθεί η κάρτα-κλειδί.")
                    },
                    team: L("Everyone sees the whole front desk tonight. Divide the check-in steps, then walk through them together.",
                            "Απόψε όλοι βλέπετε ολόκληρη τη ρεσεψιόν. Μοιράστε τα βήματα της άφιξης και μετά κάντε τα μαζί βήμα βήμα.")
                },
                tourism_01_loc2: {
                    hints: [
                        H('hotspot:vip_room_blocked',
                          "When the room the guest wants is unavailable, find an equal or better option before you speak to him.",
                          "Όταν το δωμάτιο που θέλει ο πελάτης δεν είναι διαθέσιμο, βρείτε μια ισάξια ή καλύτερη λύση πριν του μιλήσετε."),
                        H('hotspot:lower_floor_tradeoff',
                          "Every alternative has a trade-off. Name it honestly to the guest, together with what you offer in return.",
                          "Κάθε εναλλακτική έχει ένα μειονέκτημα. Πείτε το ειλικρινά στον πελάτη, μαζί με ό,τι προσφέρετε σε αντιστάθμισμα."),
                        H('decision:dp2_compensation_package',
                          "Before you vote, check the hotel's recovery rules. Ask who on the team holds them.",
                          "Πριν ψηφίσετε, ελέγξτε τους κανόνες αποκατάστασης του ξενοδοχείου. Ρωτήστε ποιος στην ομάδα τους έχει.")
                    ],
                    roles: {
                        navigator: L("The maintenance log you hold says how long the repair will take. Share it: it decides whether 507 is a backup at all.",
                                     "Το μητρώο συντήρησης που έχεις λέει πόσο θα κρατήσει η επισκευή. Πες το: κρίνει αν το 507 είναι καν εφεδρική λύση."),
                        narrator: L("Your recovery protocol says what to offer and how to say it. Share the exact wording with the team.",
                                    "Το πρωτόκολλο αποκατάστασης που έχεις λέει τι να προσφέρεις και πώς να το πεις. Μοιράσου με την ομάδα την ακριβή διατύπωση."),
                        recorder: L("Your room inventory shows the upgrade suite and what the hotel covers. Share both so the team agrees before you write.",
                                    "Ο κατάλογος δωματίων που έχεις δείχνει τη σουίτα της αναβάθμισης και τι καλύπτει το ξενοδοχείο. Πες τα στην ομάδα, για να συμφωνήσει πριν γράψεις."),
                        critic: L("Your quality audit adds a follow-up step after a late room change. Tell the team what it is and when.",
                                  "Ο ποιοτικός έλεγχος που έχεις προσθέτει ένα βήμα παρακολούθησης μετά από αλλαγή δωματίου αργά το βράδυ. Πες στην ομάδα ποιο είναι και πότε.")
                    },
                    team: L("Everyone sees the room options. Agree on one offer and one way to say it, then rehearse it once.",
                            "Όλοι βλέπετε τις επιλογές δωματίων. Συμφωνήστε σε μία πρόταση και στον τρόπο που θα την πείτε, και κάντε μία πρόβα.")
                }
            }
        },

        // ── Tourism Week 2: The Conference Disaster ──
        'tourism-02': {
            speaker: 'gm_sofia',
            mood: {
                encouraging: [
                    L("Very good. You are connecting the departments' stories into one chain, the analysis we need.",
                      "Πολύ καλά. Ενώνετε τις ιστορίες των τμημάτων σε μία αλυσίδα, την ανάλυση που χρειαζόμαστε."),
                    L("Every role has added evidence. The root cause is coming into view.",
                      "Κάθε ρόλος πρόσθεσε στοιχεία. Η βασική αιτία αρχίζει να φαίνεται.")
                ],
                neutral: [
                    L("What do the documents say, and what do people say? Compare both before you conclude.",
                      "Τι λένε τα έγγραφα και τι λένε οι άνθρωποι; Συγκρίνετε και τα δύο πριν καταλήξετε."),
                    L("Has every role placed its evidence on the Day 1 timeline yet?",
                      "Έχει βάλει κάθε ρόλος τα στοιχεία του στο χρονολόγιο της 1ης ημέρας;")
                ],
                concerned: [
                    L("The failure happened because departments did not share information. Please do not repeat it here.",
                      "Η αποτυχία συνέβη επειδή τα τμήματα δεν μοιράστηκαν πληροφορίες. Μην το επαναλάβετε εδώ."),
                    L("I am missing some of the evidence. Who has a document the team has not heard about?",
                      "Μου λείπουν κάποια στοιχεία. Ποιος έχει ένα έγγραφο που δεν έχει ακούσει η ομάδα;")
                ],
                worried: [
                    L("Stop for a moment. A client lost trust in an €18,500 contract. Each role, bring your evidence now.",
                      "Σταματήστε λίγο. Ένας πελάτης έχασε την εμπιστοσύνη του σε ένα συμβόλαιο €18.500. Όλοι οι ρόλοι, φέρτε τα στοιχεία σας τώρα."),
                    L("You are each holding one piece of the failure. Put them together before writing anything.",
                      "Ο καθένας σας κρατά ένα κομμάτι της αποτυχίας. Ενώστε τα πριν γράψετε οτιδήποτε.")
                ]
            },
            locations: {
                tourism_02_loc1: {
                    hints: [
                        H('hotspot:contract_premium_package',
                          "Start from the contract: list what was promised. Every complaint is measured against that list.",
                          "Ξεκινήστε από το συμβόλαιο: γράψτε τι υποσχεθήκαμε. Κάθε παράπονο μετριέται με βάση αυτή τη λίστα."),
                        H('hotspot:feedback_satisfaction_score',
                          "A score is a symptom. Read the top complaints and ask which department each one leads back to.",
                          "Μια βαθμολογία είναι σύμπτωμα. Διαβάστε τα κύρια παράπονα και αναρωτηθείτε σε ποιο τμήμα οδηγεί το καθένα."),
                        H('decision:dp_primary_failure',
                          "Before you vote, ask whether each failure stood alone or was caused by another. Look for the link.",
                          "Πριν ψηφίσετε, αναρωτηθείτε αν κάθε αποτυχία ήταν μεμονωμένη ή την προκάλεσε μια άλλη. Ψάξτε τη σύνδεση.")
                    ],
                    roles: {
                        navigator: L("Your booking records and the staffing schedule disagree on one service. Tell the team which one, and for which days.",
                                     "Τα αρχεία κράτησης και το πρόγραμμα προσωπικού που έχεις διαφωνούν σε μία υπηρεσία. Πες στην ομάδα ποια και για ποιες μέρες."),
                        narrator: L("Your shift report explains why the coffee break was late. Share the cause; it is not the kitchen's speed.",
                                    "Η αναφορά βάρδιας που έχεις εξηγεί γιατί άργησε το διάλειμμα για καφέ. Πες την αιτία· δεν είναι η ταχύτητα της κουζίνας."),
                        recorder: L("Your equipment log shows where the backup projector was. Tell the team where it went, and when.",
                                    "Το ημερολόγιο εξοπλισμού που έχεις δείχνει πού ήταν ο εφεδρικός προβολέας. Πες στην ομάδα πού πήγε και πότε."),
                        critic: L("Many feedback forms also name a problem beyond the top three complaints. Share it, and what the contract actually promised.",
                                  "Πολλά έντυπα αξιολόγησης αναφέρουν κι ένα πρόβλημα πέρα από τα τρία κύρια παράπονα. Πες ποιο είναι και τι υποσχόταν πραγματικά το συμβόλαιο.")
                    },
                    team: L("Everyone sees the full complaint file. Divide the documents, then build one timeline of Day 1 together.",
                            "Όλοι βλέπετε ολόκληρο τον φάκελο του παραπόνου. Μοιράστε τα έγγραφα και φτιάξτε μαζί ένα χρονολόγιο της 1ης ημέρας.")
                },
                tourism_02_loc2: {
                    hints: [
                        H('hotspot:contract_vs_delivery_comparison',
                          "Go item by item: promised, delivered, gap. Gaps that share a cause point to the root.",
                          "Περάστε ένα ένα τα σημεία: τι υποσχεθήκαμε, τι δώσαμε, ποιο το κενό. Κενά με κοινή αιτία δείχνουν τη ρίζα."),
                        H('hotspot:elena_personal_timeline',
                          "Elena's notes are a witness account. Check her times against the other records before you rely on them.",
                          "Οι σημειώσεις της Έλενας είναι μαρτυρία. Ελέγξτε τις ώρες της με τα άλλα αρχεία πριν βασιστείτε σε αυτές."),
                        H('decision:dp_responsibility_assessment',
                          "People made mistakes, but ask what made the mistakes likely. Your report should help prevent the next one.",
                          "Άνθρωποι έκαναν λάθη, αλλά αναρωτηθείτε τι έκανε τα λάθη πιθανά. Η αναφορά σας πρέπει να βοηθήσει να μην ξανασυμβεί.")
                    ],
                    roles: {
                        navigator: L("Elena's timeline shows when her urgent email was read, and by whom. Share the times with the team.",
                                     "Το χρονολόγιο της Έλενας δείχνει πότε διαβάστηκε το επείγον email της και από ποιον. Πες τις ώρες στην ομάδα."),
                        narrator: L("The kitchen records show a menu change nobody announced. Tell the team what changed and who decided.",
                                    "Τα αρχεία της κουζίνας δείχνουν μια αλλαγή στο μενού που δεν ανακοινώθηκε. Πες στην ομάδα τι άλλαξε και ποιος το αποφάσισε."),
                        recorder: L("Your facilities notes explain why the hall stayed hot all morning. Share how the request was classified.",
                                    "Οι σημειώσεις εγκαταστάσεων που έχεις εξηγούν γιατί η αίθουσα έμεινε ζεστή όλο το πρωί. Πες πώς χαρακτηρίστηκε το αίτημα."),
                        critic: L("The front desk logs show where the guests' complaints went. Tell the team why the events team never saw them.",
                                  "Τα αρχεία της ρεσεψιόν δείχνουν πού κατέληξαν τα παράπονα των συμμετεχόντων. Πες στην ομάδα γιατί δεν τα είδε ποτέ το τμήμα εκδηλώσεων.")
                    },
                    team: L("Everyone sees the staff accounts. Read them side by side and mark where one department's gap became another's problem.",
                            "Όλοι βλέπετε τις καταθέσεις του προσωπικού. Διαβάστε τες δίπλα δίπλα και σημειώστε πού το κενό ενός τμήματος έγινε πρόβλημα άλλου.")
                }
            }
        },

        // ── Tourism Week 3: The Missing Valuables ──
        'tourism-03': {
            speaker: 'duty_manager',
            mood: {
                encouraging: [
                    L("Good work. You test each idea against the timeline instead of guessing. That protects guests and staff.",
                      "Καλή δουλειά. Ελέγχετε κάθε ιδέα με το χρονολόγιο αντί να μαντεύετε. Έτσι προστατεύονται πελάτες και προσωπικό."),
                    L("Four accounts, one timeline. You are getting close to what really happened.",
                      "Τέσσερις καταθέσεις, ένα χρονολόγιο. Πλησιάζετε σε αυτό που πραγματικά συνέβη.")
                ],
                neutral: [
                    L("Every account so far is partial. Has each role added their times to the timeline?",
                      "Κάθε κατάθεση μέχρι τώρα είναι μερική. Έχει προσθέσει κάθε ρόλος τις ώρες του στο χρονολόγιο;"),
                    L("Keep facts and assumptions apart. What do you know, and who told you?",
                      "Κρατήστε χωριστά τα γεγονότα από τις υποθέσεις. Τι ξέρετε και ποιος σας το είπε;")
                ],
                concerned: [
                    L("A colleague could be blamed for nothing if a fact stays hidden. Who has not shared yet?",
                      "Ένας συνάδελφος μπορεί να κατηγορηθεί άδικα αν ένα στοιχείο μείνει κρυφό. Ποιος δεν έχει πει ακόμη τι ξέρει;"),
                    L("I hear conclusions before evidence. Go back and hear every role's account first.",
                      "Ακούω συμπεράσματα πριν από τα στοιχεία. Γυρίστε πίσω και ακούστε πρώτα την κατάθεση κάθε ρόλου.")
                ],
                worried: [
                    L("Stop. Right now we would accuse someone on half the facts. Each role, give your account now.",
                      "Σταματήστε. Αυτή τη στιγμή θα κατηγορούσαμε κάποιον με τα μισά στοιχεία. Όλοι οι ρόλοι, πείτε την κατάθεσή σας τώρα."),
                    L("An investigation is teamwork or it is guesswork. Share every time and every detail you hold.",
                      "Μια έρευνα είναι είτε ομαδική δουλειά είτε εικασία. Μοιραστείτε κάθε ώρα και κάθε λεπτομέρεια που έχετε.")
                ]
            },
            locations: {
                tourism_03_loc1: {
                    hints: [
                        H('hotspot:nightstand_items_missing',
                          "An empty nightstand is a fact, not a theft. Write what you see, and nothing more.",
                          "Ένα άδειο κομοδίνο είναι γεγονός, όχι κλοπή. Γράψτε ό,τι βλέπετε και τίποτε παραπάνω."),
                        H('hotspot:keycard_audit_trail',
                          "Card logs record every entry with a time. List them in order before you draw any conclusion.",
                          "Τα αρχεία καρτών καταγράφουν κάθε είσοδο με την ώρα της. Γράψτε τες με τη σειρά πριν βγάλετε οποιοδήποτε συμπέρασμα."),
                        H('decision:dp_initial_assessment',
                          "Test each hypothesis against the timeline. Which one fits every fact you have, not just the guest's report?",
                          "Ελέγξτε κάθε υπόθεση με το χρονολόγιο. Ποια ταιριάζει με όλα τα γεγονότα που έχετε, όχι μόνο με την αναφορά της πελάτισσας;")
                    ],
                    roles: {
                        navigator: L("Your 07:00 check from the corridor recorded Room 318's status. Tell the team what you saw, and what you could not see.",
                                     "Ο έλεγχος των 07:00 από τον διάδρομο κατέγραψε την κατάσταση του δωματίου 318. Πες στην ομάδα τι είδες και τι δεν μπορούσες να δεις."),
                        narrator: L("You cleaned Room 318 and moved some items. Tell the team exactly where you put them, and what you did not touch.",
                                    "Καθάρισες το δωμάτιο 318 και μετακίνησες κάποια αντικείμενα. Πες στην ομάδα πού ακριβώς τα έβαλες και τι δεν άγγιξες."),
                        recorder: L("You took Mrs Baxter's report. Share what she said about her husband's day, word for word.",
                                    "Κατέγραψες την αναφορά της κας Baxter. Πες τι είπε για τη μέρα του συζύγου της, λέξη προς λέξη."),
                        critic: L("The access log shows an entry that does not fit the guest's account. Share the card and the time.",
                                  "Το αρχείο πρόσβασης δείχνει μια είσοδο που δεν ταιριάζει με όσα είπε η πελάτισσα. Πες ποια κάρτα και ποια ώρα.")
                    },
                    team: L("Everyone sees Room 318 and its records. Build one timeline from the 07:00 inspection to the 14:00 report, entry by entry.",
                            "Όλοι βλέπετε το δωμάτιο 318 και τα αρχεία του. Φτιάξτε μαζί ένα χρονολόγιο από τον έλεγχο των 07:00 έως την αναφορά των 14:00, εγγραφή προς εγγραφή.")
                },
                tourism_03_loc2: {
                    hints: [
                        H('hotspot:cctv_maintenance_tag',
                          "Note who scheduled the maintenance work and when. A gap in the footage proves nothing on its own.",
                          "Σημειώστε ποιος προγραμμάτισε τις εργασίες συντήρησης και πότε. Ένα κενό στο βίντεο δεν αποδεικνύει τίποτα από μόνο του."),
                        H('hotspot:excursion_departure_record',
                          "Put the planned departure next to the real one. Which statement still holds, and which needs checking again?",
                          "Βάλτε την προγραμματισμένη αναχώρηση δίπλα στην πραγματική. Ποια δήλωση ισχύει ακόμη και ποια πρέπει να ελεγχθεί ξανά;"),
                        H('decision:dp_key_evidence',
                          "Before you vote, put the key card entry next to every other time you know. Which explanation fits all of them?",
                          "Πριν ψηφίσετε, βάλτε την είσοδο με την κάρτα δίπλα σε κάθε άλλη ώρα που ξέρετε. Ποια εξήγηση ταιριάζει με όλες;")
                    ],
                    roles: {
                        navigator: L("Your logbook explains why the third-floor footage shows nothing for two hours. Share the reason and the times.",
                                     "Το ημερολόγιό σου εξηγεί γιατί το βίντεο του τρίτου ορόφου δεν δείχνει τίποτα για δύο ώρες. Πες τον λόγο και τις ώρες."),
                        narrator: L("You remember exactly how you left the desk at 10:45. Describe it to the team, item by item.",
                                    "Θυμάσαι ακριβώς πώς άφησες το γραφείο στις 10:45. Περίγραψέ το στην ομάδα, αντικείμενο προς αντικείμενο."),
                        recorder: L("The front desk records hold a call nobody linked to Room 318. Share who called, when, and why.",
                                    "Τα αρχεία της ρεσεψιόν έχουν ένα τηλεφώνημα που κανείς δεν συνέδεσε με το δωμάτιο 318. Πες ποιος κάλεσε, πότε και γιατί."),
                        critic: L("The lobby footage shows Mr Baxter's movements in the morning. Share the times you saw, in order.",
                                  "Το βίντεο του λόμπι δείχνει τις κινήσεις του κ. Baxter το πρωί. Πες τις ώρες που είδες, με τη σειρά.")
                    },
                    team: L("Everyone sees the new evidence. Add each piece to your timeline and check which first explanation still holds.",
                            "Όλοι βλέπετε τα νέα στοιχεία. Προσθέστε κάθε κομμάτι στο χρονολόγιο και ελέγξτε ποια αρχική εξήγηση ισχύει ακόμη.")
                }
            }
        },

        // ── Tourism Week 4: The Season Handover ──
        'tourism-04': {
            speaker: 'general_manager',
            mood: {
                encouraging: [
                    L("Excellent. Everything is on paper, with an owner. The winter crew can rely on the handover.",
                      "Εξαιρετικά. Όλα είναι γραμμένα, με υπεύθυνο. Το χειμερινό προσωπικό μπορεί να βασιστεί στην παράδοση."),
                    L("Every department has reported. That is a handover I would sign.",
                      "Κάθε τμήμα ανέφερε τα δικά του. Μια τέτοια παράδοση θα την υπέγραφα.")
                ],
                neutral: [
                    L("What still lives only in someone's head? Get it into the handover.",
                      "Τι υπάρχει ακόμη μόνο στο μυαλό κάποιου; Βάλτε το στην παράδοση."),
                    L("Check the list again: has every role added their open items and deadlines?",
                      "Ελέγξτε ξανά τη λίστα: έχει προσθέσει κάθε ρόλος τις εκκρεμότητες και τις προθεσμίες του;")
                ],
                concerned: [
                    L("A verbal agreement leaves with the person who made it. Who still has something unwritten?",
                      "Μια προφορική συμφωνία φεύγει μαζί με αυτόν που την έκανε. Ποιος έχει ακόμη κάτι άγραφο;"),
                    L("Some departments are silent. In October, nobody will be here to ask.",
                      "Κάποια τμήματα σωπαίνουν. Τον Οκτώβριο δεν θα υπάρχει κανείς εδώ για να ρωτήσουμε.")
                ],
                worried: [
                    L("Stop. The summer team leaves in days and half the risks are unshared. Every role, report now.",
                      "Σταματήστε. Η θερινή ομάδα φεύγει σε λίγες μέρες και οι μισοί κίνδυνοι δεν έχουν ειπωθεί. Όλοι οι ρόλοι, ενημερώστε μας τώρα."),
                    L("A missed deadline here costs far more than a meeting. Go round the team and put every item in writing.",
                      "Μια χαμένη προθεσμία εδώ κοστίζει πολύ περισσότερο από μια σύσκεψη. Ακούστε όλους με τη σειρά και γράψτε κάθε εκκρεμότητα.")
                ]
            },
            locations: {
                tourism_04_loc1: {
                    hints: [
                        H('hotspot:tour04_booking_system',
                          "Write the system's status the way the winter crew will need it: what is open, what is closed, who checks it.",
                          "Γράψτε την κατάσταση του συστήματος όπως θα τη χρειαστεί το χειμερινό προσωπικό: τι είναι ανοιχτό, τι κλειστό, ποιος το ελέγχει."),
                        H('hotspot:tour04_wedding_oct',
                          "A group arrival needs more than a date. Check what was promised to the group, and where it is written.",
                          "Μια ομαδική άφιξη χρειάζεται κάτι παραπάνω από ημερομηνία. Ελέγξτε τι υποσχεθήκαμε στο γκρουπ και πού είναι γραμμένο."),
                        H('decision:dp_verbal_agreement_risk',
                          "A promise nobody wrote down is still a promise to the guest. Before you vote, ask who knows of one.",
                          "Μια υπόσχεση που δεν γράφτηκε παραμένει υπόσχεση προς τον πελάτη. Πριν ψηφίσετε, ρωτήστε ποιος ξέρει για κάποια.")
                    ],
                    roles: {
                        navigator: L("You know about a promise to the wedding party that is not in the reservation system. Tell the team now.",
                                     "Ξέρεις για μια υπόσχεση προς το ζευγάρι του γάμου που δεν καταχωρήθηκε στο σύστημα κρατήσεων. Πες το στην ομάδα τώρα."),
                        narrator: L("Your facilities report has a deadline for the lift repair part. Share the date and what happens if it is missed.",
                                    "Η αναφορά εγκαταστάσεων που έχεις ορίζει προθεσμία για το ανταλλακτικό του ανελκυστήρα. Πες την ημερομηνία και τι γίνεται αν χαθεί."),
                        recorder: L("Your staffing file shows one winter contract still unsigned. Share whose it is and the deadline.",
                                    "Ο φάκελος προσωπικού που έχεις δείχνει μια χειμερινή σύμβαση που δεν έχει υπογραφεί. Πες ποιανού είναι και την προθεσμία."),
                        critic: L("One supplier invoice is disputed. Tell the team who can check it, and when that person leaves.",
                                  "Ένα τιμολόγιο προμηθευτή αμφισβητείται. Πες στην ομάδα ποιος μπορεί να το ελέγξει και πότε φεύγει.")
                    },
                    team: L("Everyone sees the front-desk handover. Turn every open item into a written line with an owner and a date.",
                            "Όλοι βλέπετε την παράδοση της ρεσεψιόν. Γράψτε κάθε εκκρεμότητα σε μία γραμμή, με υπεύθυνο και ημερομηνία.")
                },
                tourism_04_loc2: {
                    hints: [
                        H('hotspot:tour04_flagged_rooms',
                          "Eighteen rooms is a list, not a plan. Sort them by risk so the skeleton crew knows where to start.",
                          "Δεκαοκτώ δωμάτια είναι λίστα, όχι σχέδιο. Ταξινομήστε τα κατά κίνδυνο για να ξέρει το ολιγάριθμο προσωπικό από πού να ξεκινήσει."),
                        H('decision:dp_critical_deadline_prioritization',
                          "Before you vote, line up every deadline the team knows. Which one cannot be recovered if it is missed?",
                          "Πριν ψηφίσετε, βάλτε στη σειρά κάθε προθεσμία που ξέρει η ομάδα. Ποια δεν διορθώνεται αν χαθεί;"),
                        H('decision:dp_undisclosed_information',
                          "Ask what the parent company would expect to know. Transparency now usually costs less than discovery later.",
                          "Αναρωτηθείτε τι θα περίμενε να ξέρει η μητρική εταιρεία. Η διαφάνεια τώρα συνήθως κοστίζει λιγότερο από την αποκάλυψη αργότερα.")
                    ],
                    roles: {
                        navigator: L("Your room report links one water-damaged room to a bigger risk. Tell the team which room and why it cannot wait.",
                                     "Η αναφορά δωματίων που έχεις συνδέει με μεγαλύτερο κίνδυνο ένα δωμάτιο με ζημιά από νερό. Πες στην ομάδα ποιο δωμάτιο και γιατί δεν περιμένει."),
                        narrator: L("One item in lost and found needs special handling. Share who may collect it, and by when.",
                                    "Ένα αντικείμενο στα απολεσθέντα χρειάζεται ειδικό χειρισμό. Πες ποιος μπορεί να το παραλάβει και μέχρι πότε."),
                        recorder: L("Your maintenance schedule has one appointment the fire safety certificate depends on. Tell the team which one and the date.",
                                    "Το πρόγραμμα συντήρησης που έχεις περιλαμβάνει ένα ραντεβού από το οποίο εξαρτάται το πιστοποιητικό πυρασφάλειας. Πες στην ομάδα ποιο και πότε."),
                        critic: L("An insurance claim needs a statement from someone who is leaving soon. Tell the team who, and the last day.",
                                  "Μια ασφαλιστική απαίτηση χρειάζεται κατάθεση από κάποια που φεύγει σύντομα. Πες στην ομάδα ποια είναι και ποια η τελευταία μέρα.")
                    },
                    team: L("Everyone sees the full handover file. Put every deadline on one calendar and give each a named owner.",
                            "Όλοι βλέπετε ολόκληρο τον φάκελο παράδοσης. Βάλτε κάθε προθεσμία σε ένα ημερολόγιο και δώστε σε καθεμία υπεύθυνο με όνομα.")
                }
            }
        },

        // ── Tourism Week 5: The Double-Booking Crisis ──
        'tourism-05': {
            speaker: 'duty_manager',
            mood: {
                encouraging: [
                    L("Good. You are tailoring the solution guest by guest, with every analysis on the table.",
                      "Ωραία. Προσαρμόζετε τη λύση επισκέπτη προς επισκέπτη, με κάθε ανάλυση στο τραπέζι."),
                    L("Calm under pressure, and every role heard. Tomorrow's arrivals are in good hands.",
                      "Ψυχραιμία υπό πίεση και ακούστηκε κάθε ρόλος. Οι αυριανές αφίξεις είναι σε καλά χέρια.")
                ],
                neutral: [
                    L("We have hours, not days. Has every analysis been shared before we narrow the options?",
                      "Έχουμε ώρες, όχι μέρες. Μοιράστηκε κάθε ανάλυση πριν περιορίσουμε τις επιλογές;"),
                    L("Quick fixes tempt everyone. Check each option against all four views first.",
                      "Οι γρήγορες λύσεις δελεάζουν όλους. Ελέγξτε πρώτα κάθε επιλογή σε σχέση και με τις τέσσερις οπτικές.")
                ],
                concerned: [
                    L("One analysis is missing from the discussion. Guests will feel what we overlook.",
                      "Από τη συζήτηση λείπει μια ανάλυση. Οι επισκέπτες θα νιώσουν ό,τι παραβλέψουμε."),
                    L("I hear costs but not guests, or guests but not law. Who has not shared?",
                      "Ακούω κόστη αλλά όχι επισκέπτες, ή επισκέπτες αλλά όχι νόμο. Ποιος δεν έχει πει τι ξέρει;")
                ],
                worried: [
                    L("Stop. We are about to decide for six guests on partial information. Every role, report now.",
                      "Σταματήστε. Πάμε να αποφασίσουμε για έξι επισκέπτες με ελλιπή στοιχεία. Όλοι οι ρόλοι, ενημερώστε μας τώρα."),
                    L("The clock is running and the team is split. One voice at a time: each analysis, now.",
                      "Ο χρόνος τρέχει και η ομάδα είναι διασπασμένη. Ένας ένας: κάθε ανάλυση, τώρα.")
                ]
            },
            locations: {
                tourism_05_loc1: {
                    hints: [
                        H('hotspot:tour05_pms_error_screen',
                          "Count the affected rooms and the arrival times. Every option you weigh starts from those two numbers.",
                          "Μετρήστε τα δωμάτια που επηρεάζονται και τις ώρες άφιξης. Κάθε επιλογή ξεκινά από αυτούς τους δύο αριθμούς."),
                        H('hotspot:tour05_occupancy_board',
                          "Full occupancy closes the easy doors. Note which options it rules out before you compare costs.",
                          "Η πληρότητα 100% κλείνει τις εύκολες λύσεις. Σημειώστε ποιες επιλογές αποκλείει πριν συγκρίνετε κόστη."),
                        H('decision:dp_initial_crisis_response',
                          "Each option has a guest side, a cost side, a reputation side and a legal side. Has every role spoken for theirs?",
                          "Κάθε επιλογή έχει πλευρά επισκέπτη, κόστους, φήμης και νομική. Μίλησε κάθε ρόλος για τη δική του;")
                    ],
                    roles: {
                        navigator: L("Your guest impact notes show what one couple would lose under Option A. Share it before the team compares costs.",
                                     "Οι σημειώσεις σου για τις επιπτώσεις στους επισκέπτες δείχνουν τι θα έχανε ένα ζευγάρι με την Επιλογή Α. Πες το πριν συγκρίνει η ομάδα τα κόστη."),
                        narrator: L("Your financial analysis found a hidden cost in Option B. Explain it, with the figure, before anyone votes.",
                                    "Η οικονομική σου ανάλυση βρήκε ένα κρυφό κόστος στην Επιλογή Β. Εξήγησέ το, με το ποσό, πριν ψηφίσει κανείς."),
                        recorder: L("Your reputation notes include a request from the journalist. Tell the team; it raises the stakes of every option.",
                                    "Οι σημειώσεις σου για τη φήμη περιλαμβάνουν ένα αίτημα της δημοσιογράφου. Πες το στην ομάδα· ανεβάζει το διακύβευμα κάθε επιλογής."),
                        critic: L("You know what the law asks when a hotel cannot give the booked room. Tell the team what the hotel must offer and pay.",
                                  "Ξέρεις τι ζητά ο νόμος όταν ένα ξενοδοχείο δεν μπορεί να δώσει το δωμάτιο της κράτησης. Πες στην ομάδα τι πρέπει να προσφέρει και να πληρώσει το ξενοδοχείο.")
                    },
                    team: L("Everyone sees the four analyses. Score each option on guests, cost, reputation and law together.",
                            "Όλοι βλέπετε τις τέσσερις αναλύσεις. Βαθμολογήστε μαζί κάθε επιλογή για επισκέπτες, κόστος, φήμη και νομικά.")
                },
                tourism_05_loc2: {
                    hints: [
                        H('hotspot:tour05_partner_capacity_update',
                          "The partner hotel changed its offer. Recheck every plan that depended on it before you go further.",
                          "Το συνεργαζόμενο ξενοδοχείο άλλαξε την προσφορά του. Ελέγξτε ξανά κάθε σχέδιο που βασιζόταν σε αυτή πριν προχωρήσετε."),
                        H('decision:dp_complication_adaptation',
                          "One option rarely fits every guest. Ask each role which guest their new information affects most.",
                          "Μία επιλογή σπάνια ταιριάζει σε όλους. Ρωτήστε κάθε ρόλο ποιον επισκέπτη επηρεάζει περισσότερο η νέα του πληροφορία."),
                        H('decision:dp_final_strategy',
                          "Before the final vote, check the plan against every constraint the team has raised, one by one.",
                          "Πριν την τελική ψηφοφορία, ελέγξτε το σχέδιο σε σχέση με κάθε περιορισμό που έθεσε η ομάδα, έναν έναν.")
                    ],
                    roles: {
                        navigator: L("You learned something about Mr Katsaros that limits where he can stay. Tell the team before rooms are assigned.",
                                     "Έμαθες κάτι για τον κ. Κατσαρό που περιορίζει πού μπορεί να μείνει. Πες το στην ομάδα πριν μοιραστούν τα δωμάτια."),
                        narrator: L("You found how Mr Katsaros's booking was paid. Share what it changes in the refund figure.",
                                    "Βρήκες πώς πληρώθηκε η κράτηση του κ. Κατσαρού. Πες τι αλλάζει στο ποσό της επιστροφής χρημάτων."),
                        recorder: L("You found the journalist's recent article. Tell the team what it was about and what it did to the other hotel.",
                                    "Βρήκες το πρόσφατο άρθρο της δημοσιογράφου. Πες στην ομάδα για τι ήταν και τι έπαθε το άλλο ξενοδοχείο."),
                        critic: L("You read the insurance conditions for Option A. Share them, and check whether the current plan still meets them.",
                                  "Διάβασες τους όρους του ασφαλιστηρίου για την Επιλογή Α. Πες ποιοι είναι και ελέγξτε αν το τωρινό σχέδιο τους καλύπτει ακόμη.")
                    },
                    team: L("Everyone sees the new complications. Match each guest to the option that suits them, then check the total cost.",
                            "Όλοι βλέπετε τις νέες επιπλοκές. Αντιστοιχίστε κάθε επισκέπτη με την επιλογή που του ταιριάζει και μετά ελέγξτε το συνολικό κόστος.")
                }
            }
        },

        // ── Tourism Week 6: The Aegean Flavours Festival ──
        'tourism-06': {
            speaker: 'gm_sofia',
            mood: {
                encouraging: [
                    L("Excellent. You are treating the conflicts as one system, and every department has a voice.",
                      "Εξαιρετικά. Αντιμετωπίζετε τις συγκρούσεις ως ένα σύστημα, και κάθε τμήμα έχει φωνή."),
                    L("Every constraint is on the table. That is how a five-hundred-guest festival comes together.",
                      "Κάθε περιορισμός είναι στο τραπέζι. Έτσι στήνεται ένα φεστιβάλ πεντακοσίων καλεσμένων.")
                ],
                neutral: [
                    L("Each department sees part of the festival. Has every role shared its constraints yet?",
                      "Κάθε τμήμα βλέπει ένα μέρος του φεστιβάλ. Έχει μοιραστεί κάθε ρόλος τους περιορισμούς του;"),
                    L("Before solving anything, check how your problems connect to each other's.",
                      "Πριν λύσετε οτιδήποτε, ελέγξτε πώς συνδέονται τα προβλήματά σας με των άλλων.")
                ],
                concerned: [
                    L("I see departments solving problems alone. The festival fails at the joins. Who has not shared?",
                      "Βλέπω τμήματα να λύνουν προβλήματα μόνα τους. Το φεστιβάλ αποτυγχάνει στις ενώσεις. Ποιος δεν έχει πει τι ξέρει;"),
                    L("A plan that hides one constraint will not survive the day. Bring everything into the room.",
                      "Ένα σχέδιο που κρύβει έναν περιορισμό δεν θα αντέξει τη μέρα. Φέρτε τα όλα στο τραπέζι.")
                ],
                worried: [
                    L("Stop. We are a week out and planning in four separate rooms. Every role, share your constraints now.",
                      "Σταματήστε. Μένει μία εβδομάδα και σχεδιάζουμε σε τέσσερα χωριστά δωμάτια. Όλοι οι ρόλοι, μοιραστείτε τους περιορισμούς σας τώρα."),
                    L("Nobody can coordinate what they cannot see. Go round the team, one constraint each.",
                      "Κανείς δεν μπορεί να συντονίσει κάτι που δεν βλέπει. Ακούστε όλους με τη σειρά, ένας περιορισμός ο καθένας.")
                ]
            },
            locations: {
                tourism_06_loc1: {
                    hints: [
                        H('hotspot:tour06_festival_master_schedule',
                          "Mark every point where two events need the same space, staff or time. Those clashes are your agenda.",
                          "Σημειώστε κάθε σημείο όπου δύο εκδηλώσεις χρειάζονται τον ίδιο χώρο, προσωπικό ή χρόνο. Οι συγκρούσεις αυτές είναι η ατζέντα σας."),
                        H('hotspot:tour06_insurance_liability_gap',
                          "An uninsured risk is a hard constraint. Name it plainly so the team plans around it.",
                          "Ένας ανασφάλιστος κίνδυνος είναι αυστηρός περιορισμός. Ονομάστε τον καθαρά για να σχεδιάσει η ομάδα γύρω του."),
                        H('decision:dp_initial_capacity_plan',
                          "Before you vote, list the hard limits each department has raised. A plan that ignores one will fail.",
                          "Πριν ψηφίσετε, γράψτε τα αυστηρά όρια που έθεσε κάθε τμήμα. Ένα σχέδιο που αγνοεί ένα από αυτά θα αποτύχει.")
                    ],
                    roles: {
                        navigator: L("Ms Fontaine told you a condition about the number of chefs. Share it; it sets a floor for every plan.",
                                     "Η κα Fontaine σού είπε έναν όρο για τον αριθμό των σεφ. Πες τον· ορίζει ένα κατώτατο όριο για κάθε σχέδιο."),
                        narrator: L("Chef Stavros told you something about staffing that he will not compromise on. Tell the team the numbers.",
                                    "Ο σεφ Σταύρος σού είπε κάτι για το προσωπικό στο οποίο δεν θα υποχωρήσει. Πες στην ομάδα τους αριθμούς."),
                        recorder: L("You checked the sound permit process with the municipality. Share how long it takes and what that means for the festival.",
                                    "Έλεγξες με τον δήμο τη διαδικασία για την άδεια ήχου. Πες πόσο διαρκεί και τι σημαίνει για το φεστιβάλ."),
                        critic: L("You hold a written condition from Chef Dupont. Share it; other chefs may follow his lead.",
                                  "Έχεις έναν γραπτό όρο του σεφ Dupont. Πες τον· άλλοι σεφ μπορεί να ακολουθήσουν.")
                    },
                    team: L("Everyone sees all four briefings. Map the constraints onto one schedule before anyone proposes a plan.",
                            "Όλοι βλέπετε και τις τέσσερις ενημερώσεις. Βάλτε τους περιορισμούς σε ένα πρόγραμμα πριν προτείνει κανείς σχέδιο.")
                },
                tourism_06_loc2: {
                    hints: [
                        H('hotspot:tour06_rooftop_exclusivity_demand',
                          "List everyone the rooftop demand affects. A conflict with many parties needs one shared solution.",
                          "Γράψτε όλους όσους επηρεάζει το αίτημα για την ταράτσα. Μια σύγκρουση με πολλά μέρη θέλει μία κοινή λύση."),
                        H('decision:dp_conflict_response',
                          "The conflicts are linked. Before you vote, ask how solving one changes the others.",
                          "Οι συγκρούσεις συνδέονται. Πριν ψηφίσετε, αναρωτηθείτε πώς η λύση της μίας αλλάζει τις άλλες."),
                        H('decision:dp_final_coordination_plan',
                          "Check the final plan against every hard constraint the team named. If one is broken, the plan is not final.",
                          "Ελέγξτε το τελικό σχέδιο σε σχέση με κάθε αυστηρό περιορισμό που ονόμασε η ομάδα. Αν παραβιάζεται έστω ένας, το σχέδιο δεν είναι τελικό.")
                    ],
                    roles: {
                        navigator: L("Ms Fontaine passed you an insurance rule about the pool terrace. Share the distance it requires and the planned distance.",
                                     "Η κα Fontaine σού μετέφερε έναν ασφαλιστικό όρο για τη βεράντα της πισίνας. Πες την απόσταση που απαιτεί και την απόσταση στο σχέδιο."),
                        narrator: L("Chef Stavros explained what a private prep area would cost in kitchen space. Tell the team the station numbers.",
                                    "Ο σεφ Σταύρος εξήγησε τι θα κόστιζε σε χώρο κουζίνας ένας ιδιωτικός χώρος προετοιμασίας. Πες στην ομάδα τους αριθμούς των σταθμών."),
                        recorder: L("Operations found a problem with the hotel's own insurance dates. Share it; it affects the whole event.",
                                    "Το τμήμα λειτουργιών βρήκε πρόβλημα με τις ημερομηνίες του ασφαλιστηρίου του ίδιου του ξενοδοχείου. Πες το· επηρεάζει ολόκληρη την εκδήλωση."),
                        critic: L("Marketing learned something about one sponsor and a key guest. Tell the team why exclusive rights could backfire.",
                                  "Το μάρκετινγκ έμαθε κάτι για έναν χορηγό και έναν σημαντικό καλεσμένο. Πες στην ομάδα γιατί τα αποκλειστικά δικαιώματα μπορεί να γυρίσουν μπούμερανγκ.")
                    },
                    team: L("Everyone sees the new conflicts. Draw the links between them, then agree one plan that respects every hard limit.",
                            "Όλοι βλέπετε τις νέες συγκρούσεις. Σχεδιάστε τις συνδέσεις μεταξύ τους και συμφωνήστε ένα σχέδιο που σέβεται κάθε αυστηρό όριο.")
                }
            }
        },

        // ── Tourism library extension: Four Out of Ten ──
        'tourism-x1': {
            speaker: 'grm_daphne',
            mood: {
                encouraging: [
                    L("Good. Every record is on the table, and the reply will answer what really happened.",
                      "Ωραία. Κάθε αρχείο είναι στο τραπέζι, και η απάντηση θα ανταποκρίνεται σε ό,τι πραγματικά συνέβη."),
                    L("You are checking each complaint against a record before you write. That is how a reply earns trust.",
                      "Ελέγχετε κάθε παράπονο με ένα αρχείο πριν γράψετε. Έτσι κερδίζει εμπιστοσύνη μια απάντηση.")
                ],
                neutral: [
                    L("Each of you holds part of the guest's stay. Has every role shared what its record shows?",
                      "Ο καθένας σας κρατά ένα κομμάτι της διαμονής. Έχει μοιραστεί κάθε ρόλος τι δείχνει το αρχείο του;"),
                    L("Match each complaint in the review to the record that confirms it before you draft a word.",
                      "Αντιστοιχίστε κάθε παράπονο της κριτικής με το αρχείο που το επιβεβαιώνει πριν γράψετε λέξη.")
                ],
                concerned: [
                    L("I hear guesses about what happened. A public reply cannot rest on guesses. Who has not shared yet?",
                      "Ακούω εικασίες για το τι συνέβη. Μια δημόσια απάντηση δεν στηρίζεται σε εικασίες. Ποιος δεν έχει πει ακόμη τι ξέρει;"),
                    L("Four complaints, four records. If one stays with one person, the reply will miss it.",
                      "Τέσσερα παράπονα, τέσσερα αρχεία. Αν ένα μείνει σε ένα άτομο, η απάντηση θα το χάσει.")
                ],
                worried: [
                    L("Stop. Anyone can read the reply online. Every role, share your record now, one at a time.",
                      "Σταματήστε. Την απάντηση μπορεί να τη διαβάσει οποιοσδήποτε στο διαδίκτυο. Όλοι οι ρόλοι, μοιραστείτε τώρα το αρχείο σας, ένας ένας."),
                    L("Nobody can answer a complaint they have not heard. Go round the team before anyone writes.",
                      "Κανείς δεν μπορεί να απαντήσει σε παράπονο που δεν έχει ακούσει. Ακούστε όλη την ομάδα, έναν έναν, πριν γράψει κανείς.")
                ]
            },
            locations: {
                tourism_x1_loc1: {
                    hints: [
                        H('hotspot:review_on_screen',
                          "List the four complaints in the review. Each one needs a record that confirms or corrects it.",
                          "Γράψτε τα τέσσερα παράπονα της κριτικής. Το καθένα χρειάζεται ένα αρχείο που το επιβεβαιώνει ή το διορθώνει."),
                        H('hotspot:arrival_pms_record',
                          "Compare the time the room was released with the check-in time the guest was promised.",
                          "Συγκρίνετε την ώρα που παραδόθηκε το δωμάτιο με την ώρα check-in που υποσχέθηκαν στην επισκέπτρια."),
                        H('decision:dpx1_wait_in_reply',
                          "Before you vote, agree on what the hotel can honestly say about the wait, and what it cannot.",
                          "Πριν ψηφίσετε, συμφωνήστε τι μπορεί να πει με ειλικρίνεια το ξενοδοχείο για την αναμονή και τι όχι.")
                    ],
                    roles: {
                        navigator: L("You know why the desk could not offer another room, and what nobody offered while she waited. Share both.",
                                     "Ξέρεις γιατί η ρεσεψιόν δεν μπορούσε να προσφέρει άλλο δωμάτιο και τι δεν της πρόσφερε κανείς όσο περίμενε. Πες και τα δύο."),
                        narrator: L("Your record shows Room 305 was not the only room released that day. Tell the team how many, and why it matters.",
                                    "Το αρχείο σου δείχνει ότι το 305 δεν ήταν το μόνο δωμάτιο που παραδόθηκε εκείνη τη μέρα. Πες στην ομάδα πόσα, και γιατί έχει σημασία."),
                        recorder: L("Your log covers the breakfast the guest complained about. Share how long the buffet ran without a refill.",
                                    "Το αρχείο σου καλύπτει το πρωινό για το οποίο παραπονέθηκε η επισκέπτρια. Πες πόση ώρα έμεινε ο μπουφές χωρίς αναπλήρωση."),
                        critic: L("You found whose dinner the charge really was. Tell the team what the hotel must do about the €46 now.",
                                  "Βρήκες ποιανού ήταν πραγματικά το δείπνο της χρέωσης. Πες στην ομάδα τι πρέπει να κάνει τώρα το ξενοδοχείο για τα €46.")
                    },
                    team: L("Everyone sees all four records. Check each complaint against them before anyone drafts the reply.",
                            "Όλοι βλέπετε και τα τέσσερα αρχεία. Διασταυρώστε κάθε παράπονο με αυτά πριν γράψει κανείς την απάντηση.")
                },
                tourism_x1_loc2: {
                    hints: [
                        H('hotspot:recovery_policy_card',
                          "Check who may approve each part of the recovery offer before the team promises anything.",
                          "Ελέγξτε ποιος μπορεί να εγκρίνει κάθε μέρος της προσφοράς αποκατάστασης πριν υποσχεθεί η ομάδα οτιδήποτε."),
                        H('decision:dpx1_recovery_offer',
                          "Before you vote, ask what each part of the offer is for, and who has to sign it.",
                          "Πριν ψηφίσετε, αναρωτηθείτε σε τι χρησιμεύει κάθε μέρος της προσφοράς και ποιος πρέπει να το υπογράψει."),
                        H('decision:dpx1_root_cause',
                          "A root cause explains several failures, not just one. Check how many of the four complaints your answer explains.",
                          "Μια βασική αιτία εξηγεί πολλές αστοχίες, όχι μόνο μία. Ελέγξτε πόσα από τα τέσσερα παράπονα εξηγεί η απάντησή σας.")
                    ],
                    roles: {
                        navigator: L("You know which part of the offer is a correction and which is a gesture, and who must sign. Share it.",
                                     "Ξέρεις ποιο μέρος της προσφοράς είναι διόρθωση και ποιο χειρονομία, και ποιος πρέπει να υπογράψει. Πες το."),
                        narrator: L("You found why no extra staff came in on the day. Tell the team what had lapsed.",
                                    "Βρήκες γιατί δεν ήρθε επιπλέον προσωπικό εκείνη τη μέρα. Πες στην ομάδα τι είχε λήξει."),
                        recorder: L("You know why the breakfast attendant was away from the buffet. Share what was booked, how early, and what nobody planned.",
                                    "Ξέρεις γιατί ο υπάλληλος του πρωινού έλειπε από τον μπουφέ. Πες τι είχε κλειστεί, πόσο νωρίτερα, και τι δεν προβλέφθηκε."),
                        critic: L("The duty log shows how often the guest complained in person. Tell the team, and where those complaints went.",
                                  "Το ημερολόγιο βάρδιας δείχνει πόσες φορές παραπονέθηκε η επισκέπτρια αυτοπροσώπως. Πες το στην ομάδα, και πού κατέληξαν τα παράπονα.")
                    },
                    team: L("Everyone sees all four reports. Agree on the root cause first, then the offer, then the actions.",
                            "Όλοι βλέπετε και τις τέσσερις αναφορές. Συμφωνήστε πρώτα στη βασική αιτία, μετά στην προσφορά, μετά στις ενέργειες.")
                }
            }
        }
    };

    // ── Teacher-made scenarios: no character name in the lines ──
    var GENERIC = {
        hints: {
            hotspot: [
                // A teacher's point holds a text to read: no call to make, no word to fill in.
                L("Read the card, then tell your team what you notice there.",
                  "Διαβάστε την κάρτα και μετά πείτε στην ομάδα τι παρατηρείτε εκεί."),
                L("Good. Say your finding aloud so the team can check it against what they saw.",
                  "Ωραία. Πείτε το εύρημά σας δυνατά, για να το ελέγξει η ομάδα με όσα είδε.")
            ],
            decision: [
                L("Before anyone votes, hear one reason from every role. The window stays open so you can talk.",
                  "Πριν ψηφίσει κανείς, ακούστε έναν λόγο από κάθε ρόλο. Το παράθυρο μένει ανοιχτό για να συζητήσετε.")
            ]
        },
        roles: {
            navigator: L("As Navigator, you hold a detail of your own. Share it, then guide the team to the next clue.",
                         "Ως Πλοηγός, έχεις μια δική σου λεπτομέρεια. Μοιράσου τη και οδήγησε την ομάδα στο επόμενο στοιχείο."),
            narrator: L("As Narrator, put your part of the story into words. Tell the team what you saw before anyone writes.",
                        "Ως Αφηγητής, περίγραψε με δικά σου λόγια το κομμάτι σου της ιστορίας. Πες στην ομάδα τι είδες πριν γράψει κανείς."),
            recorder: L("As Recorder, you also hold a detail of your own. Share it, then ask each teammate for theirs.",
                        "Ως Καταγραφέας, έχεις κι εσύ μια δική σου λεπτομέρεια. Μοιράσου τη και ζήτησε από κάθε μέλος της ομάδας τη δική του."),
            critic: L("As Critic, share the detail only you have, then ask the team how it fits their account.",
                      "Ως Κριτικός, μοιράσου τη λεπτομέρεια που έχεις μόνο εσύ και ρώτησε την ομάδα πώς ταιριάζει με τη δική της εκδοχή.")
        },
        team: L("Everyone sees the full scene here. Split the clues between you, then each person reports one finding aloud.",
                "Εδώ όλοι βλέπετε ολόκληρη τη σκηνή. Μοιράστε τα στοιχεία μεταξύ σας και μετά ο καθένας αναφέρει δυνατά ένα εύρημα."),
        mood: {
            encouraging: [
                L("Every role has spoken, and it shows. Keep checking each other's findings.",
                  "Μίλησε κάθε ρόλος, και φαίνεται. Συνεχίστε να ελέγχετε ο ένας τα ευρήματα του άλλου."),
                L("Good teamwork. You are building one account from four views.",
                  "Καλή ομαδική δουλειά. Φτιάχνετε μία εκδοχή από τέσσερις οπτικές.")
            ],
            neutral: [
                L("Steady progress. Make sure each role has shared at least one detail.",
                  "Σταθερή πρόοδος. Φροντίστε να έχει μοιραστεί κάθε ρόλος τουλάχιστον μία λεπτομέρεια."),
                L("Pause for a moment and ask who has not spoken yet.",
                  "Σταθείτε για λίγο και ρωτήστε ποιος δεν έχει μιλήσει ακόμη.")
            ],
            concerned: [
                L("Some details are still with one person. Who has not shared yet?",
                  "Κάποιες λεπτομέρειες τις ξέρει ακόμη μόνο ένα άτομο. Ποιος δεν έχει πει τι ξέρει;"),
                L("Slow down and compare notes. A missing detail now means a weak report later.",
                  "Πιο αργά, και συγκρίνετε σημειώσεις. Μια λεπτομέρεια που λείπει τώρα σημαίνει αδύναμη αναφορά αργότερα.")
            ],
            worried: [
                L("Stop for a moment. Each of you holds a piece the others need. Share it now.",
                  "Σταματήστε λίγο. Ο καθένας σας κρατά ένα κομμάτι που χρειάζονται οι άλλοι. Μοιραστείτε το τώρα."),
                L("The team is working alone. Go round the group: one detail from every role.",
                  "Η ομάδα δουλεύει χωριστά. Ακούστε όλους με τη σειρά: μία λεπτομέρεια από κάθε ρόλο.")
            ]
        }
    };

    // The bubble's title when a teacher-made scenario has no character.
    var GUIDE_TITLE = L("Your guide", "Ο οδηγός σου");

    // ── Lookups ────────────────────────────────────────────────────────────

    function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
    function scenario(id) { return (id != null && has(SCENARIOS, String(id))) ? SCENARIOS[String(id)] : null; }
    function station(id, locationId) {
        var s = scenario(id);
        return (s && has(s.locations, String(locationId))) ? s.locations[String(locationId)] : null;
    }
    function always() { return false; }

    var GuideLines = {
        LEVELS: LEVELS,
        ROLES: ROLES,
        SCENARIOS: SCENARIOS,
        GENERIC: GENERIC,
        GUIDE_TITLE: GUIDE_TITLE,

        /** Whether the scenario has authored lines (else GENERIC applies). */
        isBuiltIn: function (scenarioId) { return !!scenario(scenarioId); },

        /**
         * The character id who speaks at a station: the station's own, else
         * the scenario's. null for a teacher-made scenario.
         */
        speakerFor: function (scenarioId, locationId) {
            var st = station(scenarioId, locationId);
            if (st && st.speaker) return st.speaker;
            var s = scenario(scenarioId);
            return s ? s.speaker : null;
        },

        /**
         * The hint for a trigger, or null. `seen(key)` says whether a line
         * was already shown, so a teacher-made scenario's generic lines run
         * in order. A built-in decision hint is found at any station of the
         * scenario: the Decide button opens the next unanswered decision,
         * wherever the team is standing.
         * @returns {{text:{en:string,el:string}, trigger:string, key:string, generic:boolean}|null}
         */
        hint: function (scenarioId, locationId, trigger, seen) {
            if (!trigger) return null;
            var isSeen = (typeof seen === 'function') ? seen : always;
            var s = scenario(scenarioId);
            var st = station(scenarioId, locationId);
            if (s && st) {
                var order = [String(locationId)].concat(Object.keys(s.locations).filter(function (k) { return k !== String(locationId); }));
                for (var i = 0; i < order.length; i++) {
                    var list = s.locations[order[i]].hints || [];
                    for (var j = 0; j < list.length; j++) {
                        if (list[j].trigger === trigger) {
                            var key = scenarioId + '|' + trigger;
                            return isSeen(key) ? null : { text: list[j].text, trigger: trigger, key: key, generic: false };
                        }
                    }
                }
                return null;
            }
            // A teacher-made scenario, or a station a teacher added to a
            // built-in one: the generic lines for the trigger's kind.
            var kind = String(trigger).split(':')[0];
            var generic = has(GENERIC.hints, kind) ? GENERIC.hints[kind] : [];
            for (var n = 0; n < generic.length; n++) {
                var gkey = scenarioId + '|' + locationId + '|generic:' + kind + ':' + n;
                if (!isSeen(gkey)) return { text: generic[n], trigger: trigger, key: gkey, generic: true };
            }
            return null;
        },

        /** The role's prompt at a station ({en, el}), or null. */
        rolePrompt: function (scenarioId, locationId, role) {
            var st = station(scenarioId, locationId);
            var roles = st ? st.roles : GENERIC.roles;
            return has(roles, role) ? roles[role] : null;
        },

        /**
         * Does a teacher's own station give the role something only it
         * knows: its own information, a key detail, or a clue the others do
         * not see? The generic role prompts say that it does.
         */
        holdsDetail: function (loc, role) {
            var c = (loc && loc.content) || {};
            var own = (c.roleExclusiveInfo || {})[role];
            if (own && String(own.en || own.el || (typeof own === 'string' ? own : '')).trim()) return true;
            if (Object.keys((c.narrativePerspectives || {})[role] || {}).length) return true;
            return (Array.isArray(c.hotspots) ? c.hotspots : []).some(function (h) {
                var seen = (h && Array.isArray(h.roleVisibility)) ? h.roleVisibility : [];
                return seen.length > 0 && seen.length < ROLES.length && seen.indexOf(role) !== -1;
            });
        },

        /** The station's invitation to the whole team ({en, el}). */
        teamPrompt: function (scenarioId, locationId) {
            var st = station(scenarioId, locationId);
            return (st && st.team) || GENERIC.team;
        },

        /** The scenario character's lines at a mood level ([{en, el}]). */
        moodLines: function (scenarioId, level) {
            var s = scenario(scenarioId);
            var mood = s ? s.mood : GENERIC.mood;
            return (mood && has(mood, level)) ? mood[level] : [];
        }
    };

    var GuideVoice = createVoice();
    GuideVoice.create = createVoice;

    global.GuideLines = GuideLines;
    global.GuideVoice = GuideVoice;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { GuideLines: GuideLines, GuideVoice: GuideVoice };
    }
})(typeof window !== 'undefined' ? window : globalThis);
