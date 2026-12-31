/**
 * MARS-VET Decision Point System
 * Complete decision points for HVAC Week 1 - 2 stations
 * 6 decision points total (3 per station)
 */

// The default discuss window, in seconds. A class may set its own (hub
// Settings, "Deliberation time before group decisions"), which
// resolveDiscussionWindowSeconds() reads at each fresh decision; the default is the
// value whenever there is none or it is unusable, and always on a device that
// carries a research arm. The window resolved for a decision is the one source
// for that decision: the countdown seeds from it, the resume path counts down
// from what is left of it and never past it, and the analytics "time spent
// discussing" is measured against it.
const DISCUSSION_WINDOW_SECONDS = 30;
// The range a class setting may take: the hub's select offers exactly the
// two bounds below and firestore.rules refuses anything outside them.
const DISCUSSION_WINDOW_MIN_SECONDS = 10;
const DISCUSSION_WINDOW_MAX_SECONDS = 60;

class DecisionSystem {
    constructor() {
        this.language = 'en';
        this.currentDecision = null;
        this.decisionHistory = [];
        this.isActive = false;
        this.discussionTimer = null;
        this.discussionTime = DISCUSSION_WINDOW_SECONDS;
        // The window in force for the current decision (see
        // resolveDiscussionWindowSeconds); set again by each fresh trigger.
        this.discussionWindowSeconds = DISCUSSION_WINDOW_SECONDS;
        this.teamSize = 3;
        this.locationIndex = null; // set by the viewer so per-location analytics can attribute votes

        // RECORDER GATE: only the Recorder submits the official team answer
        // (mirrors the collaborative-writing gate in app.js). The host page
        // supplies the student's role + team context; without them the gate
        // stays open so solo/guest/legacy flows are never blocked.
        this.currentRole = null;        // the student's fixed team role
        this.teamId = null;             // shared team-answer context (setTeamContext)
        this.scenarioId = null;
        // DISCUSS HOLD (Minor 6): in team mode the SUBMITTER (the Recorder,
        // or the teammate the Recorder's seat passed to) is held to the same
        // discussion window as everyone else — the official submit stays
        // disabled until the timer reaches 0 or every teammate's suggestion
        // is in.
        this._discussHold = false;
        this._teamDecisionUnsub = null; // live subscription to the shared team answer
        this._remoteSuggestions = {};   // teammates' advisory picks {role: optionId}
        this._suggestionSelection = null; // the student's advisory pick (optionId)
        this._dismissActiveConfirm = null; // cancels an OPEN confirm dialog (remote-answer race)

        // RESEARCH ENHANCEMENT: Voting and consensus tracking
        this.votingEnabled = true;
        this.currentVotes = {}; // {role: optionId}
        this.votingStartTime = null;
        this.discussionStartTime = null;

        // Complete decision points for HVAC Week 1 - 2 stations
        this.decisionPoints = {
            // ========== LOCATION 1: WALK-IN COOLER (2 decisions) ==========

            'dp1': {
                id: 'dp1',
                locationId: 'walk_in_cooler',
                trigger: 'after_initial_inspection',
                type: 'diagnostic',
                question: {
                    en: "You've noticed ice on the evaporator coils and the temperature is 6°C (target: 2-4°C). What do you check first?",
                    el: "Παρατηρήσατε πάγο στα πηνία εξατμιστή και η θερμοκρασία είναι 6°C (στόχος: 2-4°C). Τι ελέγχετε πρώτα;"
                },
                discussionPrompt: {
                    en: "Discuss: What could cause BOTH ice buildup AND high temperature? Think about the refrigeration cycle.",
                    el: "Συζητήστε: Τι θα μπορούσε να προκαλέσει ΚΑΙ συσσώρευση πάγου ΚΑΙ υψηλή θερμοκρασία;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Check the door gasket for wear or gaps",
                            el: "Ελέγξτε το λάστιχο πόρτας για φθορά ή κενά"
                        },
                        consequence: 'reveals_gasket_first',
                        npcResponse: {
                            en: "Excellent thinking! A worn door gasket is the most likely culprit here. Warm, humid air entering through gaps causes moisture to freeze on the cold coils, while also raising the overall temperature. Let's inspect it - look at the bottom edge especially.",
                            el: "Εξαιρετική σκέψη! Ένα φθαρμένο λάστιχο πόρτας είναι πιθανότατα ο ένοχος εδώ. Ο θερμός, υγρός αέρας που εισέρχεται μέσω κενών προκαλεί την υγρασία να παγώσει στα κρύα πηνία, ενώ επίσης αυξάνει τη συνολική θερμοκρασία."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "Check the thermostat settings",
                            el: "Ελέγξτε τις ρυθμίσεις του θερμοστάτη"
                        },
                        consequence: 'reveals_thermostat_first',
                        npcResponse: {
                            en: "That's a reasonable place to start. The thermostat shows it's set correctly to 3°C. Since the setting is fine but temperature is high, we need to look elsewhere. Think about what else could let warm air enter the system.",
                            el: "Αυτό είναι λογικό σημείο για να ξεκινήσετε. Ο θερμοστάτης δείχνει ότι είναι ρυθμισμένος σωστά στους 3°C. Αφού η ρύθμιση είναι σωστή αλλά η θερμοκρασία είναι υψηλή, πρέπει να κοιτάξουμε αλλού."
                        },
                        points: 5,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "Check if the defrost cycle is working",
                            el: "Ελέγξτε αν ο κύκλος απόψυξης λειτουργεί"
                        },
                        consequence: 'reveals_defrost_first',
                        npcResponse: {
                            en: "Interesting thought, but here's the puzzle: if the defrost cycle was the ONLY problem, we'd expect low temperature with ice - not high temperature. The ice combined with high temp suggests warm air infiltration from somewhere. Where might that warm air be entering?",
                            el: "Ενδιαφέρουσα σκέψη, αλλά ιδού το παζλ: αν ο κύκλος απόψυξης ήταν το ΜΟΝΟ πρόβλημα, θα περιμέναμε χαμηλή θερμοκρασία με πάγο - όχι υψηλή. Ο πάγος σε συνδυασμό με υψηλή θερμοκρασία υποδηλώνει διείσδυση θερμού αέρα."
                        },
                        points: 5,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "Call for backup - this looks serious",
                            el: "Καλέστε για ενίσχυση - αυτό φαίνεται σοβαρό"
                        },
                        consequence: 'premature_escalation',
                        npcResponse: {
                            en: "Hold on - let's not escalate yet. These are common symptoms with a straightforward diagnosis. A professional technician should be able to identify the cause before calling for help. What basic inspection can we do right now?",
                            el: "Περιμένετε - ας μην κλιμακώσουμε ακόμα. Αυτά είναι κοινά συμπτώματα με απλή διάγνωση. Ένας επαγγελματίας τεχνικός πρέπει να μπορεί να εντοπίσει την αιτία πριν καλέσει βοήθεια."
                        },
                        points: 0,
                        isOptimal: false
                    }
                ]
            },

            'dp2': {
                id: 'dp2',
                locationId: 'walk_in_cooler',
                trigger: 'customer_communication',
                type: 'communication',
                question: {
                    en: "Restaurant manager Nikos asks: 'How serious is this? Can we keep using the cooler during lunch service?' How do you respond?",
                    el: "Ο διευθυντής Νίκος ρωτά: 'Πόσο σοβαρό είναι αυτό; Μπορούμε να συνεχίσουμε να χρησιμοποιούμε το ψυγείο κατά τη διάρκεια του γεύματος;' Πώς απαντάτε;"
                },
                discussionPrompt: {
                    en: "Consider: How do you balance honesty about the issue with not causing unnecessary alarm? What does the manager need to know?",
                    el: "Σκεφτείτε: Πώς εξισορροπείτε την ειλικρίνεια με το να μην προκαλέσετε περιττό συναγερμό; Τι πρέπει να γνωρίζει ο διευθυντής;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Explain clearly: 'Temperature is above safe range but manageable short-term. We'll fix the gasket issue today.'",
                            el: "Εξηγήστε καθαρά: 'Η θερμοκρασία είναι πάνω από το ασφαλές εύρος αλλά διαχειρίσιμη βραχυπρόθεσμα. Θα διορθώσουμε το πρόβλημα σήμερα.'"
                        },
                        consequence: 'professional_communication',
                        npcResponse: {
                            en: "Perfect response! You acknowledged the concern honestly, provided context about the timeline, and gave a clear plan. That's professional communication that builds trust. The manager knows what to expect without panicking.",
                            el: "Τέλεια απάντηση! Αναγνωρίσατε την ανησυχία ειλικρινά, παρείχατε πλαίσιο για το χρονοδιάγραμμα, και δώσατε ένα σαφές σχέδιο. Αυτή είναι επαγγελματική επικοινωνία που χτίζει εμπιστοσύνη."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "Downplay it: 'It's nothing major, just keep using it normally.'",
                            el: "Υποβαθμίστε το: 'Δεν είναι τίποτα σοβαρό, συνεχίστε να το χρησιμοποιείτε κανονικά.'"
                        },
                        consequence: 'unprofessional_downplay',
                        npcResponse: {
                            en: "I understand wanting to avoid alarm, but this approach can backfire. If food spoils or an inspector visits, the customer loses trust in us. Always be honest while staying calm. Can you give a more accurate assessment?",
                            el: "Καταλαβαίνω ότι θέλετε να αποφύγετε τον συναγερμό, αλλά αυτή η προσέγγιση μπορεί να αντεπιστρέψει. Αν τα τρόφιμα χαλάσουν ή έρθει επιθεωρητής, ο πελάτης χάνει την εμπιστοσύνη. Να είστε πάντα ειλικρινείς."
                        },
                        points: 2,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "Use technical jargon: 'The evaporator is experiencing thermal load issues due to gasket degradation affecting the subcooling.'",
                            el: "Χρησιμοποιήστε τεχνική ορολογία: 'Ο εξατμιστής αντιμετωπίζει προβλήματα θερμικού φορτίου λόγω υποβάθμισης λάστιχου που επηρεάζει την υποψύξη.'"
                        },
                        consequence: 'poor_communication',
                        npcResponse: {
                            en: "While technically accurate, that went right over his head - did you see his expression? Effective communication means explaining technical issues in terms the customer can understand and act on. Try again in plain language.",
                            el: "Αν και τεχνικά ακριβές, αυτό πέρασε ακριβώς πάνω από το κεφάλι του - είδατε την έκφρασή του; Αποτελεσματική επικοινωνία σημαίνει να εξηγείτε τεχνικά ζητήματα με όρους που ο πελάτης μπορεί να καταλάβει."
                        },
                        points: 3,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "Alarm them: 'You need to throw out all the food immediately! This is a major health hazard!'",
                            el: "Τρομάξτε τους: 'Πρέπει να πετάξετε όλα τα τρόφιμα αμέσως! Αυτός είναι μεγάλος κίνδυνος για την υγεία!'"
                        },
                        consequence: 'unnecessary_alarm',
                        npcResponse: {
                            en: "That's an overreaction that will damage our relationship with the customer. While food safety is important, 6°C for a short period doesn't require throwing everything away. We need measured, professional responses that match the actual risk.",
                            el: "Αυτή είναι υπερβολική αντίδραση που θα βλάψει τη σχέση μας με τον πελάτη. Αν και η ασφάλεια τροφίμων είναι σημαντική, οι 6°C για μικρό διάστημα δεν απαιτούν να πετάξουμε τα πάντα."
                        },
                        points: 1,
                        isOptimal: false
                    }
                ]
            },

            // ========== LOCATION 2: CONDENSER UNIT (2 decisions) ==========

            'dp3': {
                id: 'dp3',
                locationId: 'condenser_unit',
                trigger: 'after_condenser_inspection',
                type: 'diagnostic',
                question: {
                    en: "The condenser coils are dirty and high-pressure reading is 22 bar (normal: 16-18 bar). What's the correct diagnosis?",
                    el: "Τα πηνία συμπυκνωτή είναι βρώμικα και η ένδειξη υψηλής πίεσης είναι 22 bar (κανονικό: 16-18 bar). Ποια είναι η σωστή διάγνωση;"
                },
                discussionPrompt: {
                    en: "Think about: How do dirty coils affect heat rejection? What happens to system pressure when heat can't escape?",
                    el: "Σκεφτείτε: Πώς επηρεάζουν τα βρώμικα πηνία την απόρριψη θερμότητας; Τι συμβαίνει στην πίεση όταν η θερμότητα δεν μπορεί να διαφύγει;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Dirty coils are reducing heat rejection, causing high head pressure and making the compressor work harder",
                            el: "Τα βρώμικα πηνία μειώνουν την απόρριψη θερμότητας, προκαλώντας υψηλή πίεση και κάνοντας τον συμπιεστή να δουλεύει σκληρότερα"
                        },
                        consequence: 'correct_diagnosis',
                        npcResponse: {
                            en: "Exactly right! You've connected the dots: dirt blocks airflow → heat can't escape → pressure rises → compressor struggles → less cooling capacity → higher temperatures inside. This is textbook refrigeration troubleshooting. Cleaning the coils is our immediate action.",
                            el: "Ακριβώς σωστό! Συνδέσατε τις τελείες: βρωμιά μπλοκάρει ροή αέρα → θερμότητα δεν διαφεύγει → πίεση αυξάνεται → συμπιεστής δυσκολεύεται → λιγότερη ψυκτική ικανότητα → υψηλότερες θερμοκρασίες μέσα."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "The compressor is failing and needs to be replaced",
                            el: "Ο συμπιεστής αποτυγχάνει και πρέπει να αντικατασταθεί"
                        },
                        consequence: 'misdiagnosis_compressor',
                        npcResponse: {
                            en: "Careful with that diagnosis - replacing a compressor is expensive! The compressor sounds labored because it's fighting against the high pressure, not because it's failing. Always rule out simpler causes first. What could we do to test if the compressor is actually the problem?",
                            el: "Προσοχή με αυτή τη διάγνωση - η αντικατάσταση συμπιεστή είναι ακριβή! Ο συμπιεστής ακούγεται βεβαρημένος επειδή παλεύει ενάντια στην υψηλή πίεση, όχι επειδή αποτυγχάνει. Πάντα αποκλείστε πρώτα απλούστερες αιτίες."
                        },
                        points: 3,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "The system is overcharged with refrigerant",
                            el: "Το σύστημα έχει υπερφορτωθεί με ψυκτικό"
                        },
                        consequence: 'misdiagnosis_overcharge',
                        npcResponse: {
                            en: "That's a possibility with high pressure, but look at the evidence: we have visible dirt on the coils and debris blocking airflow. Before suspecting refrigerant charge, we should address the obvious maintenance issue. Clean the coils first, then reassess.",
                            el: "Αυτή είναι μια πιθανότητα με υψηλή πίεση, αλλά κοιτάξτε τα στοιχεία: έχουμε ορατή βρωμιά στα πηνία και υπολείμματα που μπλοκάρουν τη ροή αέρα. Πριν υποπτευτούμε τη φόρτιση ψυκτικού, πρέπει να αντιμετωπίσουμε το προφανές πρόβλημα συντήρησης."
                        },
                        points: 4,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "The fan motor is broken",
                            el: "Ο κινητήρας ανεμιστήρα είναι χαλασμένος"
                        },
                        consequence: 'misdiagnosis_fan',
                        npcResponse: {
                            en: "Look again - the fan is actually running normally. The problem isn't the fan motor, it's what the fan is trying to cool: dirty coils can't reject heat efficiently even with normal airflow. What maintenance action would help?",
                            el: "Κοιτάξτε ξανά - ο ανεμιστήρας λειτουργεί κανονικά. Το πρόβλημα δεν είναι ο κινητήρας, είναι αυτό που ο ανεμιστήρας προσπαθεί να ψύξει: τα βρώμικα πηνία δεν μπορούν να απορρίψουν θερμότητα αποτελεσματικά."
                        },
                        points: 2,
                        isOptimal: false
                    }
                ]
            },

            'dp4': {
                id: 'dp4',
                locationId: 'condenser_unit',
                trigger: 'cleaning_decision',
                type: 'procedural',
                question: {
                    en: "You need to clean the condenser coils. What's the proper procedure?",
                    el: "Πρέπει να καθαρίσετε τα πηνία συμπυκνωτή. Ποια είναι η σωστή διαδικασία;"
                },
                discussionPrompt: {
                    en: "Consider safety and effectiveness: What order of steps makes sense? What could go wrong if you skip steps?",
                    el: "Σκεφτείτε ασφάλεια και αποτελεσματικότητα: Ποια σειρά βημάτων έχει νόημα; Τι θα μπορούσε να πάει στραβά αν παραλείψετε βήματα;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Turn off power, remove debris, apply coil cleaner, rinse with water, let dry, restore power",
                            el: "Κλείστε ρεύμα, αφαιρέστε υπολείμματα, εφαρμόστε καθαριστικό, ξεπλύνετε με νερό, αφήστε να στεγνώσει, επαναφέρετε ρεύμα"
                        },
                        consequence: 'correct_procedure',
                        npcResponse: {
                            en: "Perfect procedure! You've covered all the essential steps: safety first (power off), then mechanical removal, chemical cleaning, rinsing, drying, and safe restart. Following this order prevents damage and ensures thorough cleaning.",
                            el: "Τέλεια διαδικασία! Καλύψατε όλα τα βασικά βήματα: πρώτα ασφάλεια (κλείσιμο ρεύματος), μετά μηχανική αφαίρεση, χημικός καθαρισμός, ξέπλυμα, στέγνωμα, και ασφαλής επανεκκίνηση."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "Just spray water on the coils while the unit is running",
                            el: "Απλά ψεκάστε νερό στα πηνία ενώ η μονάδα λειτουργεί"
                        },
                        consequence: 'unsafe_procedure',
                        npcResponse: {
                            en: "That's dangerous! Water and running electrical equipment don't mix - you risk electrocution. Also, water alone won't remove oil and grease buildup. Always turn off power first, and use proper coil cleaner for effective cleaning.",
                            el: "Αυτό είναι επικίνδυνο! Το νερό και ο ηλεκτρικός εξοπλισμός σε λειτουργία δεν ταιριάζουν - κινδυνεύετε από ηλεκτροπληξία. Επίσης, το νερό μόνο του δεν αφαιρεί λάδι και γράσο. Πάντα κλείστε πρώτα το ρεύμα."
                        },
                        points: 0,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "Use high-pressure washer to blast the dirt off quickly",
                            el: "Χρησιμοποιήστε πιστόλι υψηλής πίεσης για να διώξετε τη βρωμιά γρήγορα"
                        },
                        consequence: 'damaging_procedure',
                        npcResponse: {
                            en: "High pressure can damage the delicate aluminium fins on the coils - they'll bend and block airflow even worse than the dirt! Use a garden hose with moderate pressure, not a pressure washer. What's the proper tool for this job?",
                            el: "Η υψηλή πίεση μπορεί να καταστρέψει τα λεπτά πτερύγια αλουμινίου στα πηνία - θα λυγίσουν και θα μπλοκάρουν τη ροή αέρα χειρότερα από τη βρωμιά! Χρησιμοποιήστε λάστιχο κήπου με μέτρια πίεση."
                        },
                        points: 2,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "Skip cleaning and just add more refrigerant",
                            el: "Παραλείψτε τον καθαρισμό και απλά προσθέστε περισσότερο ψυκτικό"
                        },
                        consequence: 'wrong_solution',
                        npcResponse: {
                            en: "That would make things worse! Adding refrigerant to a system with dirty coils just increases pressure further without fixing the root cause. Always address the actual problem - dirty coils need cleaning, not more refrigerant.",
                            el: "Αυτό θα έκανε τα πράγματα χειρότερα! Η προσθήκη ψυκτικού σε σύστημα με βρώμικα πηνία απλά αυξάνει την πίεση περαιτέρω χωρίς να διορθώνει τη βασική αιτία. Πάντα αντιμετωπίστε το πραγματικό πρόβλημα."
                        },
                        points: 0,
                        isOptimal: false
                    }
                ]
            },

            // ========== STATION 2 CONTINUED: CUSTOMER COMMUNICATION (2 decisions) ==========

            'dp5': {
                id: 'dp5',
                locationId: 'condenser_unit',
                trigger: 'customer_explanation',
                type: 'communication',
                question: {
                    en: "Owner Elena asks: 'I want to understand what caused this problem. Can you explain it to me?' How do you explain the technical issues to a non-technical customer?",
                    el: "Η ιδιοκτήτρια Έλενα ρωτά: 'Θέλω να καταλάβω τι προκάλεσε αυτό το πρόβλημα. Μπορείτε να μου το εξηγήσετε;' Πώς εξηγείτε τα τεχνικά ζητήματα σε μη τεχνικό πελάτη;"
                },
                discussionPrompt: {
                    en: "How do you translate technical concepts into everyday language while still being accurate?",
                    el: "Πώς μεταφράζετε τεχνικές έννοιες σε καθημερινή γλώσσα ενώ παραμένετε ακριβείς;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Use an analogy: 'Think of it like a car radiator - when it gets dusty, the engine runs hot. Same principle with your cooler.'",
                            el: "Χρησιμοποιήστε αναλογία: 'Σκεφτείτε το σαν ψυγείο αυτοκινήτου - όταν σκονίζεται, ο κινητήρας ζεσταίνεται. Ίδια αρχή με τον ψύκτη σας.'"
                        },
                        consequence: 'excellent_explanation',
                        npcResponse: {
                            en: "That's excellent customer communication! Using a familiar analogy helps the customer understand without overwhelming them with jargon. She's nodding - she gets it. Now she can make informed decisions about maintenance.",
                            el: "Αυτή είναι εξαιρετική επικοινωνία με πελάτη! Η χρήση οικείας αναλογίας βοηθά τον πελάτη να κατανοήσει χωρίς να τον κατακλύζετε με ορολογία. Κουνάει το κεφάλι - κατάλαβε. Τώρα μπορεί να πάρει ενημερωμένες αποφάσεις."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "Use full technical terms: 'The subcooling was insufficient due to condenser fouling affecting the heat rejection coefficient.'",
                            el: "Χρησιμοποιήστε πλήρεις τεχνικούς όρους: 'Η υποψύξη ήταν ανεπαρκής λόγω ρύπανσης συμπυκνωτή που επηρέασε τον συντελεστή απόρριψης θερμότητας.'"
                        },
                        consequence: 'confusing_explanation',
                        npcResponse: {
                            en: "Look at her face - she's completely lost. Technical accuracy is important in reports, but with customers, clarity matters more. Can you try explaining the same thing in words she'd use at home?",
                            el: "Κοιτάξτε το πρόσωπό της - χάθηκε εντελώς. Η τεχνική ακρίβεια είναι σημαντική στις αναφορές, αλλά με τους πελάτες, η σαφήνεια μετράει περισσότερο. Μπορείτε να εξηγήσετε το ίδιο πράγμα με λέξεις που θα χρησιμοποιούσε στο σπίτι;"
                        },
                        points: 3,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "Oversimplify: 'It just needed cleaning, no big deal.'",
                            el: "Υπεραπλοποιήστε: 'Απλά χρειαζόταν καθάρισμα, τίποτα σοβαρό.'"
                        },
                        consequence: 'dismissive_explanation',
                        npcResponse: {
                            en: "That's too vague and dismissive. She needs to understand enough to value the maintenance work and make decisions about future service. Can you give her a bit more context about why the cleaning matters?",
                            el: "Αυτό είναι πολύ ασαφές και απορριπτικό. Χρειάζεται να καταλάβει αρκετά ώστε να εκτιμήσει τη συντήρηση και να πάρει αποφάσεις για μελλοντική υπηρεσία. Μπορείτε να της δώσετε λίγο περισσότερο πλαίσιο;"
                        },
                        points: 3,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "Blame the customer: 'Well, someone should have been cleaning the outdoor unit regularly.'",
                            el: "Κατηγορήστε τον πελάτη: 'Λοιπόν, κάποιος έπρεπε να καθάριζε την εξωτερική μονάδα τακτικά.'"
                        },
                        consequence: 'unprofessional_blame',
                        npcResponse: {
                            en: "Never blame the customer! Even if maintenance was neglected, our job is to help them understand what's needed going forward, not to make them feel guilty. How could you frame this constructively?",
                            el: "Ποτέ μην κατηγορείτε τον πελάτη! Ακόμα κι αν η συντήρηση παραμελήθηκε, η δουλειά μας είναι να τους βοηθήσουμε να κατανοήσουν τι χρειάζεται στο μέλλον, όχι να τους κάνουμε να νιώσουν ένοχοι."
                        },
                        points: 0,
                        isOptimal: false
                    }
                ]
            },

            'dp6': {
                id: 'dp6',
                locationId: 'condenser_unit',
                trigger: 'maintenance_recommendation',
                type: 'professional_judgment',
                question: {
                    en: "Elena asks: 'What maintenance schedule do you recommend to prevent these problems in the future?' What do you suggest?",
                    el: "Η Έλενα ρωτά: 'Τι πρόγραμμα συντήρησης προτείνετε για να αποφύγουμε αυτά τα προβλήματα στο μέλλον;' Τι προτείνετε;"
                },
                discussionPrompt: {
                    en: "Balance proper maintenance with practical costs. Consider: What's industry standard for a restaurant? What are the trade-offs?",
                    el: "Εξισορροπήστε τη σωστή συντήρηση με τα πρακτικά κόστη. Σκεφτείτε: Ποιο είναι το πρότυπο του κλάδου για εστιατόριο; Ποιοι είναι οι συμβιβασμοί;"
                },
                options: [
                    {
                        id: 'opt1',
                        text: {
                            en: "Quarterly maintenance with annual deep cleaning - industry standard for commercial kitchens",
                            el: "Τριμηνιαία συντήρηση με ετήσιο βαθύ καθαρισμό - πρότυπο κλάδου για εμπορικές κουζίνες"
                        },
                        consequence: 'appropriate_recommendation',
                        npcResponse: {
                            en: "That's the professional recommendation for a busy restaurant. Quarterly visits catch problems early, and annual deep cleaning maintains efficiency. You've balanced proper care with reasonable costs - that's what builds long-term customer relationships.",
                            el: "Αυτή είναι η επαγγελματική σύσταση για ένα πολυάσχολο εστιατόριο. Οι τριμηνιαίες επισκέψεις εντοπίζουν προβλήματα νωρίς, και ο ετήσιος βαθύς καθαρισμός διατηρεί την απόδοση. Εξισορροπήσατε τη σωστή φροντίδα με λογικά κόστη."
                        },
                        points: 10,
                        isOptimal: true
                    },
                    {
                        id: 'opt2',
                        text: {
                            en: "Monthly maintenance visits for maximum protection",
                            el: "Μηνιαίες επισκέψεις συντήρησης για μέγιστη προστασία"
                        },
                        consequence: 'overselling',
                        npcResponse: {
                            en: "Monthly visits would be excessive for this equipment and might look like overselling. For a typical commercial cooler, quarterly is industry standard and cost-effective. We want to build trust, not pad our service tickets.",
                            el: "Οι μηνιαίες επισκέψεις θα ήταν υπερβολικές για αυτόν τον εξοπλισμό και μπορεί να φαίνονται σαν υπερπώληση. Για τυπικό εμπορικό ψύκτη, το τρίμηνο είναι πρότυπο κλάδου και οικονομικά αποδοτικό."
                        },
                        points: 4,
                        isOptimal: false
                    },
                    {
                        id: 'opt3',
                        text: {
                            en: "Annual service only - call us if there's a problem",
                            el: "Μόνο ετήσια υπηρεσία - καλέστε μας αν υπάρχει πρόβλημα"
                        },
                        consequence: 'insufficient_maintenance',
                        npcResponse: {
                            en: "Annual-only is risky for commercial equipment used daily. Problems like today's would go unnoticed, potentially causing food safety issues or expensive emergency repairs. We want to prevent problems, not just react to them.",
                            el: "Η μόνο ετήσια υπηρεσία είναι επικίνδυνη για εμπορικό εξοπλισμό που χρησιμοποιείται καθημερινά. Προβλήματα όπως τα σημερινά θα περνούσαν απαρατήρητα, πιθανώς προκαλώντας ζητήματα ασφάλειας τροφίμων ή ακριβές επείγουσες επισκευές."
                        },
                        points: 3,
                        isOptimal: false
                    },
                    {
                        id: 'opt4',
                        text: {
                            en: "No scheduled maintenance needed - modern equipment takes care of itself",
                            el: "Δεν χρειάζεται προγραμματισμένη συντήρηση - ο σύγχρονος εξοπλισμός φροντίζει τον εαυτό του"
                        },
                        consequence: 'negligent_advice',
                        npcResponse: {
                            en: "That's not true and could be seen as negligent advice. All mechanical equipment needs maintenance. What we just fixed today is exactly what happens when maintenance is skipped. Professional technicians always recommend appropriate preventive care.",
                            el: "Αυτό δεν είναι αλήθεια και θα μπορούσε να θεωρηθεί αμελής συμβουλή. Όλος ο μηχανικός εξοπλισμός χρειάζεται συντήρηση. Αυτό που μόλις διορθώσαμε σήμερα είναι ακριβώς αυτό που συμβαίνει όταν παραλείπεται η συντήρηση."
                        },
                        points: 0,
                        isOptimal: false
                    }
                ]
            }
        };

        // DOM elements
        this.container = null;
        this.questionElement = null;
        this.optionsElement = null;
        this.timerElement = null;
        this.feedbackElement = null;
    }

    /**
     * Initialize the decision system.
     *
     * @param {Array} [scenarioDecisionPoints] - the active scenario's authored
     *   `decisionPoints` array. When provided (non-empty), it REPLACES the
     *   built-in HVAC fallback set so each scenario shows its own decisions
     *   instead of the generic walk-in-cooler/condenser questions. Callers that
     *   pass nothing (e.g. the legacy camera viewer) keep the built-in set.
     */
    init(scenarioDecisionPoints) {

        if (Array.isArray(scenarioDecisionPoints) && scenarioDecisionPoints.length) {
            const normalized = this.normalizeScenarioDecisionPoints(scenarioDecisionPoints);
            if (Object.keys(normalized).length) {
                this.decisionPoints = normalized;
                this.decisionHistory = [];
                this.currentDecision = null;
            }
        }

        this.container = document.getElementById('decision-container');
        this.questionElement = document.getElementById('decision-question');
        this.optionsElement = document.getElementById('decision-options');
        this.timerElement = document.getElementById('decision-timer');
        this.feedbackElement = document.getElementById('decision-feedback');

        if (!this.container) {
            // Expected on pages that don't host the decision UI (e.g. the
            // student-login or hub pages where decision-system.js loads but
            // its container is absent). Demoted from error to debug so it
            // doesn't pollute the `client_errors` triage stream.
            console.debug('[Decision] No #decision-container on this page; skipping init');
            return false;
        }

        return true;
    }

    show() {
        if (this.container) {
            this.container.classList.add('active');
            this.isActive = true;
        }
    }

    hide() {
        if (this.container) {
            this.container.classList.remove('active');
            this.isActive = false;
        }
        this.stopTimer();
    }

    /**
     * REOPEN a decision that is still open, from wherever.
     *
     * The re-arm lives here, and not only inside triggerDecision's resume
     * branch, so that every way back into an open decision goes through it
     * (the R12 comment inside triggerDecision describes what happens otherwise:
     * "onTimerEnd() never fires, _liftDiscussHold() is never reached, and the
     * submitter's options stay disabled for the rest of the session with no way
     * to answer the decision at all."). Minimise, open Vocab (closeAllPanels →
     * hide → stopTimer) and close it again: without the re-arm the countdown is
     * frozen and every option greyed out.
     *
     * The Decide button is the way back, and scene-viewer.html's
     * triggerDecisionPoint calls this for a decision that was left open, so it
     * reopens through the re-arm.
     *
     * The clock RESUMES rather than restarts — a team does not earn a fresh
     * thirty seconds by opening a panel — and the re-arm is gated on the hold
     * still being up, so an already-timed-out decision is not armed into a
     * second `decision-timeout`.
     */
    reopen() {
        if (this._discussHoldActive() && !this.discussionTimer && this.teamSize > 1) {
            this.startTimer(this.discussionTime);
        }
        this.show();
    }

    triggerDecision(decisionId) {
        const decision = this.decisionPoints[decisionId];
        if (!decision) {
            console.error('[Decision] Decision not found:', decisionId);
            return;
        }

        // Check if the decision is already currently active (just minimized)
        // If so, just show it again without restarting timer
        if (this.currentDecision && this.currentDecision.id === decisionId && !this.answerSelected) {
            // MINIMIZE keeps its interval running, so it never lands
            // here with a dead clock. closeAllPanels() does: opening Vocab,
            // Info or Characters — or walking to the next location — calls
            // hide(), which stopTimer()s. Without re-arming, onTimerEnd()
            // never fires, _liftDiscussHold() is never reached, and the
            // submitter's options stay disabled for the rest of the session
            // with no way to answer the decision at all.
            // Resume from where the clock stopped; the team does not get a
            // fresh 30 seconds for having opened a panel. Gated on the hold
            // still being up, so an already-timed-out decision is not re-armed
            // into a second `decision-timeout`.
            // One implementation, so no way back into a decision can
            // skip it (the Decide button calls reopen() directly). See reopen().
            this.reopen();
            return;
        }

        // Check if the decision was already answered
        const alreadyAnswered = this.decisionHistory.find(
            entry => entry.decisionId === decisionId && entry.selectedOption
        );
        if (alreadyAnswered) {
            // Try to trigger next unanswered decision
            const nextDecision = this.getNextUnansweredDecision();
            if (nextDecision) {
                this.triggerDecision(nextDecision.id);
            } else {
                // Don't show alert, handled by UI (button will be faded)
            }
            return;
        }

        this.currentDecision = decision;
        this._answerNote = null;
        this.answerSelected = false;  // Reset for new decision
        this._suggestionSelection = null;  // advisory pick is per-decision
        this._remoteSuggestions = {};
        // Re-resolve at the moment the decision opens. The team join is
        // async, so a size captured at init can predate the roster landing,
        // and a hold sized from a stale roster lifts before the team has
        // actually discussed.
        //
        // The re-resolve DOES override a value passed to setTeamSize earlier, and that
        // is deliberate: the only caller was scene-viewer.html reading the
        // same `marsvet-team` blob the resolver reads, just earlier and
        // without the capacity fallback. It no longer passes one.
        this.teamSize = this._resolveTeamSize();
        // DISCUSS HOLD: team mode only (a solo/guest session has no window to
        // hold for). Mirrors the timer condition below plus a real team.
        this._discussHold = !!(this.teamId && this.teamSize > 1);

        if (this.questionElement) {
            this.questionElement.textContent = this.getText(decision.question);
        }

        if (this.feedbackElement) {
            this.feedbackElement.classList.remove('active');
            // showFeedback force-shows with an inline display:block; clearing
            // only the class left the PREVIOUS decision's feedback text (and
            // its live Continue button) painted under the new question.
            this.feedbackElement.style.display = '';
        }

        this.renderOptions(decision.options);

        // The class's window, read once per fresh decision so a resume keeps
        // the window the decision opened with.
        this.discussionWindowSeconds = DecisionSystem.resolveDiscussionWindowSeconds();
        if (this.teamSize > 1) {
            this.startTimer();
        } else if (this.timerElement) {
            this.timerElement.style.display = 'none';
        }

        this.show();

        // RESEARCH ENHANCEMENT: Track discussion start time and clear votes
        this.discussionStartTime = Date.now();
        this.clearVotes();
        // P04 — the voting clock starts HERE, when the team can first see the
        // decision, not on the first vote.
        //
        // recordVote set it on the first vote, and selectOption calls
        // recordVote for the submitter immediately before reading
        // checkConsensus(). So in the ordinary case — the Recorder confirms
        // without anyone having voted separately — votingStartTime was set an
        // instant earlier and timeToConsensusSeconds came out 0. Wiring the
        // decision_made bridge without the open-time start would have filled the
        // research dataset's time-to-consensus column with zeros.
        //
        // clearVotes() nulls it (it also runs on reset), so the assignment must come
        // after.
        this.votingStartTime = Date.now();

        this.decisionHistory.push({
            decisionId,
            triggered: Date.now(),
            teamSize: this.teamSize,
            // RESEARCH ENHANCEMENT: Initialize voting pattern tracking
            votingPattern: null,
            consensusReached: null,
            timeToConsensusSeconds: null,
            discussionDurationSeconds: null,
            dissenterRoles: []
        });

        // Live team answer: follow the shared team doc so a teammate's official
        // submission (and their advisory suggestions) show up on the local device in
        // real time. No-ops without a team / connection.
        this._subscribeTeamDecision(decisionId);

        window.dispatchEvent(new CustomEvent('decision-triggered', {
            detail: { decision }
        }));
    }

    renderOptions(options) {
        if (!this.optionsElement) return;

        // A confirm step open under the old options goes with them: the
        // option it points at is about to be redrawn (a language switch, the
        // Recorder's seat changing hands), and the step would stay under a
        // list with every option hidden.
        if (this._dismissActiveConfirm) {
            try { this._dismissActiveConfirm({ keepFocus: true }); } catch (e) { /* the redraw goes on */ }
        }
        this.optionsElement.innerHTML = '';
        // The suggestion summary belongs to the previous render — the live
        // subscription re-adds it as teammate suggestions arrive.
        const priorSuggestions = document.getElementById('decision-suggestions');
        if (priorSuggestions) priorSuggestions.remove();

        const canSubmit = this._canSubmit();
        const held = canSubmit && this._discussHoldActive();
        this._renderGateNote(canSubmit);

        options.forEach((option, index) => {
            const btn = document.createElement('button');
            btn.className = 'decision-option';
            btn.dataset.optionId = option.id;
            // Options are teacher-entered free text in custom scenarios —
            // built via textContent (the question at renderQuestion already
            // does the same), never interpolated into markup.
            const letterSpan = document.createElement('span');
            letterSpan.className = 'option-letter';
            letterSpan.textContent = String.fromCharCode(65 + index);
            const textSpan = document.createElement('span');
            textSpan.className = 'option-text';
            textSpan.textContent = this.getText(option.text);
            btn.appendChild(letterSpan);
            btn.appendChild(textSpan);
            if (canSubmit && held) {
                // DISCUSS HOLD: same window as everyone else — the official
                // submit unlocks when the timer ends or all suggestions land
                // (_liftDiscussHold re-renders the options enabled).
                btn.disabled = true;
                btn.classList.add('decision-option-hold');
                btn.setAttribute('aria-describedby', 'decision-gate-note');
            } else if (canSubmit) {
                btn.onclick = () => this.selectOption(option, btn);
            } else {
                // RECORDER GATE: the student doesn't submit the official team
                // answer. The option stays tappable as an ADVISORY suggestion
                // shared with the Recorder — visually read-only for submission.
                // Not aria-disabled: the control still does something (suggest),
                // so assistive tech is pointed at the gate note instead.
                btn.classList.add('decision-option-readonly');
                btn.setAttribute('aria-describedby', 'decision-gate-note');
                if (this._suggestionSelection === option.id) btn.classList.add('suggested');
                btn.onclick = () => this.suggestOption(option, btn);
            }
            this.optionsElement.appendChild(btn);
        });
        // Suggestions already in (a resumed decision, a repaint).
        this._renderSuggestionBadges();
    }

    async selectOption(option, buttonElement) {
        // Prevent multiple selections with stronger guards
        if (this.answerSelected) {
            return;
        }

        // Not in the research, in a team: never the team's answer (_canSubmit).
        // Options bound before the student's status changed are refused here.
        if (this.teamId && this._researchWithdrawn()) {
            return;
        }

        // DISCUSS HOLD: defense in depth — held options carry no onclick,
        // but any stray path into here during the window is refused too.
        if (this._discussHoldActive()) {
            return;
        }

        // The confirm step, in the Decide page under the chosen option
        // (replaces the native confirm() dialog, which broke the immersive
        // design — it showed the raw "ar-vet.web.app says…" browser chrome).
        // Resolves true on confirm, false on "choose again". Localised EN/EL
        // inside _styledConfirm.
        const answerText = this.getText(option.text);
        const confirmChoice = await this._styledConfirm(answerText, buttonElement);
        if (!confirmChoice) {
            return;
        }

        // RACE GUARD: while the confirm dialog was open, the official team
        // answer may have mirrored in via _applyRemoteAnswer() — possible when
        // two devices can submit (Recorder + a fallback-unlocked teammate).
        // That path already locked the UI, recorded the answer and dispatched
        // decision-made(remote:true); completing a second official submission
        // here would overwrite the shared team doc and split the team.
        // (_applyRemoteAnswer also dismisses the open dialog, but re-checking
        // after the await keeps the submit safe regardless of resolution order.)
        if (this.answerSelected) {
            return;
        }

        // The page closed for work while the prompt was open (the lesson's
        // end, another week, or the student's role moved to another window
        // or a teammate; ar-session-guard): nothing is answered.
        if (window.MARSVET_SESSION_OVER === true) {
            return;
        }

        // Set flag immediately before any async operations
        this.answerSelected = true;
        this.stopTimer();
        // When the Recorder confirmed: the decision's time, however long the
        // record takes to answer. And the teacher's pauses the page had seen
        // by then: one it missed sends nothing.
        const confirmedAt = Date.now();
        const pausesSeen = DecisionSystem._lessonPausesSeen();

        const buttons = this.optionsElement.querySelectorAll('.decision-option');
        // Disable all buttons AND remove onclick handlers to truly prevent further clicks
        buttons.forEach(btn => {
            btn.disabled = true;
            btn.style.pointerEvents = 'none';
            btn.onclick = null;  // Remove onclick handler completely
            btn.classList.remove('selected');
            btn.removeAttribute('aria-current');
            btn.style.opacity = '0.6';  // Dim unselected buttons
        });
        // Then mark the selected one
        buttonElement.classList.add('selected');
        buttonElement.setAttribute('aria-current', 'true');
        buttonElement.style.opacity = '1';

        // ONE TEAM ANSWER. The team's record decides before this page shows
        // feedback or logs anything (_claimOfficialAnswer). Codex QA on
        // 9a5aa64 and cbcdaba: two tabs of one Recorder confirmed different
        // answers at once, online or during a short loss of the connection,
        // and each logged decision_made; an answer confirmed offline during a
        // Lock or after End was sent when the connection came back. Now the
        // answer waits for the record. An answer already there is the team's,
        // shown as on any teammate's page and not logged here; a paused or
        // ended lesson, or a role the student no longer holds, sends nothing.
        // Solo practice and a page without the record go on as before.
        // Kept on the device from the Confirm until the record answers, so a
        // reload before then does not lose it (_resumePendingAnswer). Saved
        // at the first failed try, it waited for the database's own retries,
        // about eight seconds offline, and a reload in that time lost it.
        let waiting;
        if (typeof this._claimOfficialAnswer === 'function') waiting = this._savePendingAnswer(option, confirmedAt, pausesSeen);
        const claim = (typeof this._claimOfficialAnswer === 'function')
            ? await this._claimOfficialAnswer(option, {
                pausesSeen,
                onWait: (atLimit) => this._finalizeGateNote(this._waitingWords(atLimit)),
                confirmedAt,
            }) : null;
        this._clearPendingAnswer(waiting);
        if (claim && claim.taken) {
            this.answerSelected = false;   // _applyRemoteAnswer takes it
            this._applyRemoteAnswer(claim.data);
            return;
        }
        // Another tab of this phone resumed this very Confirm while it waited
        // here, and has logged it (_resumePendingAnswer).
        let loggedAt = null;
        try { loggedAt = localStorage.getItem('marsvet-answer-logged'); } catch (e) { /* no other tab */ }
        if (claim && claim.written && loggedAt === String(confirmedAt)) {
            this.answerSelected = false;
            this._applyRemoteAnswer({ decisionId: this.currentDecision?.id, optionId: option.id, submittedByRole: this.currentRole });
            return;
        }
        if (claim && (claim.stopped || claim.roleMoved)) {
            this.answerSelected = false;
            if (claim.stopped === 'denied') {
                window.location.replace('index.html');
                return;
            }
            if (claim.roleMoved && typeof window.MARSVET_closeForMovedRole === 'function') {
                try { window.MARSVET_closeForMovedRole(); } catch (e) { /* the page's guard closes it */ }
            }
            try { if (this.currentDecision) this.renderOptions(this.currentDecision.options); } catch (e) { /* no card */ }
            if (claim.stopped === 'locked') {
                this._finalizeGateNote(this._t('decision.notSentPaused',
                    "The class is paused, so the team's answer was not sent. Answer again when the class goes on.",
                    'Το μάθημα σταμάτησε προσωρινά, οπότε η απάντηση της ομάδας δεν στάλθηκε. Απάντησε ξανά όταν συνεχιστεί το μάθημα.'));
            } else if (claim.stopped === 'paused-meanwhile') {
                // The pause is over by now: the class goes on, and the
                // Recorder chooses again (Codex QA on 44e6407).
                this._finalizeGateNote(this._t('decision.notSentPausedMeanwhile',
                    "The class was paused while your answer was waiting, so it was not sent. Choose the team's answer again.",
                    'Το μάθημα σταμάτησε προσωρινά όσο η απάντησή σου περίμενε, οπότε δεν στάλθηκε. Διάλεξε ξανά την απάντηση της ομάδας.'));
            } else if (claim.stopped === 'seat') {
                // The options are suggestions now, under a line that names the sender.
                const text = this._t('decision.notSentSeat',
                    'Your answer was not sent: a teammate answers for the team now.',
                    'Η απάντησή σου δεν στάλθηκε: για την ομάδα απαντά πλέον άλλο μέλος.');
                if (document.getElementById('decision-gate-status')) this._setGateStatus(text);
                else this._finalizeGateNote(text);
            }
            return;
        }

        // The fallback submitter's "You can submit the team answer from your
        // device" banner has served its purpose — the selected option and the
        // feedback below say the rest.
        this._finalizeGateNote(null);

        this.showFeedback(option);

        // Fold the submitter's own pick into the per-member vote telemetry —
        // teammates' advisory suggestions already streamed into currentVotes
        // via the shared team doc, so votingPattern/consensus carry real data.
        // Measured as of the Confirm (_clockAt), however long the record took.
        this._clockAt = confirmedAt;
        let votingPattern = null;
        let consensusResult = null;
        try {
            if (this.currentRole) {
                this.recordVote(this.currentRole, option.id);
            }

            // RESEARCH ENHANCEMENT: Get voting pattern and consensus data
            votingPattern = this.getVotingPattern(option.id);
            consensusResult = this.checkConsensus();
        } finally {
            this._clockAt = null;
        }

        const lastEntry = this.decisionHistory[this.decisionHistory.length - 1];
        if (lastEntry && lastEntry.decisionId === this.currentDecision.id) {
            lastEntry.selectedOption = option.id;
            lastEntry.points = option.points;
            lastEntry.isOptimal = option.isOptimal;
            lastEntry.decidedAt = confirmedAt;
            lastEntry.timeToDecide = lastEntry.decidedAt - lastEntry.triggered;

            // RESEARCH ENHANCEMENT: Store voting and consensus metadata
            lastEntry.votingPattern = votingPattern?.votes || {};
            lastEntry.consensusReached = consensusResult.consensusReached;
            lastEntry.isUnanimous = consensusResult.isUnanimous;
            lastEntry.isMajority = consensusResult.isMajority;
            lastEntry.timeToConsensusSeconds = consensusResult.timeToConsensusSeconds;
            lastEntry.discussionDurationSeconds = votingPattern?.discussionDurationSeconds || null;
            lastEntry.dissenterRoles = votingPattern?.dissenterRoles || [];
            lastEntry.totalVotes = consensusResult.totalVotes;
            lastEntry.voteCounts = consensusResult.voteCounts;
            // RECORDER GATE: who logged the official team answer on the local device
            lastEntry.submittedByRole = this.currentRole || null;
            lastEntry.remote = false;
        }

        // Broadcast the official team answer so every teammate's device shows
        // the same result in real time (no-op offline / without a team). The
        // transaction above wrote it already when it could.
        if (!claim || !claim.written) this._publishOfficialAnswer(option);

        // The consensus payload is logged through la-module's
        // trackDecisionWithConsensus, the SOLE emitter of the `decision_made` event.
        // Both consumers are wired for it: teacher-dashboard's activity feed lists
        // 'decision_made' with its own icon, and research-data-export filters on it
        // to build consensus_rate, avg_time_to_consensus_sec, optimal_decision_rate,
        // total_decisions and unanimous_decisions (the RQ2 decision-quality outcome).
        //
        // Logged on the SUBMITTING device only. The mirrored copies on
        // teammates' devices carry remote=true (see _publishOfficialAnswer);
        // logging there too would multiply every team's decision count by its
        // size. The selectOption() path is the submitter by construction, and the
        // guard states that rather than relying on it.
        //
        // window.LA exists on scene-viewer and its session is armed there; without
        // it the call is a silent no-op.
        if (window.LA && typeof window.LA.trackDecisionWithConsensus === 'function') {
            window.LA.trackDecisionWithConsensus({
                decisionId: this.currentDecision.id,
                // this.locationIndex — set by the viewer so per-location
                // analytics can attribute votes. `currentLocationIndex` is
                // app.js's field name and does not exist on the DecisionSystem object;
                // it would have written null into every row.
                locationIndex: this.locationIndex ?? null,
                selectedOption: option.id,
                points: option.points,
                isOptimal: option.isOptimal,
                // Open-ended deliberations have no "best" answer, so every
                // option carries isOptimal:false. Without the reflection flag the export
                // could not tell "the team missed it" from "there was nothing
                // to miss", and a scenario built entirely of reflections
                // exported optimal_decision_rate = 0%.
                reflection: !!this.currentDecision.reflection,
                discussionDurationSeconds: votingPattern?.discussionDurationSeconds ?? null,
                // The discuss window in force for the decision (30 unless
                // the class sets its own). With a team it bounds how long the
                // hold could keep the submit closed, so an analysis of the
                // timing and consensus fields can condition on it.
                discussionWindowSeconds: this.discussionWindowSeconds || DISCUSSION_WINDOW_SECONDS,
                timeToDecideSeconds: lastEntry?.timeToDecide != null
                    ? Math.round(lastEntry.timeToDecide / 1000) : null,
                consensusReached: consensusResult.consensusReached,
                isUnanimous: consensusResult.isUnanimous,
                isMajority: consensusResult.isMajority,
                timeToConsensusSeconds: consensusResult.timeToConsensusSeconds,
                votingPattern: votingPattern?.votes || {},
                voteCounts: consensusResult.voteCounts,
                totalVotes: consensusResult.totalVotes,
                // The quorum the consensus was judged against. It was
                // computed and then discarded, so an analyst could not tell a
                // 4-of-4 unanimity from a 2-of-4 one.
                expectedVotes: consensusResult.expectedVotes,
                dissenterRoles: votingPattern?.dissenterRoles || [],
                // Carried through so an analysis can exclude the decisions
                // whose "winner" was picked by a tiebreak rather than by the
                // team.
                isTie: consensusResult.isTie,
                tiedOptions: consensusResult.tiedOptions
            });
        }

        window.dispatchEvent(new CustomEvent('decision-made', {
            detail: {
                decision: this.currentDecision,
                option,
                points: option.points,
                isOptimal: option.isOptimal,
                // Unscored deliberation — see the note on the LA payload above.
                reflection: !!this.currentDecision.reflection,
                // RECORDER GATE: remote=false marks the submitting device — the
                // mirrored copies on teammates' devices carry remote=true, so
                // downstream analytics can de-duplicate to one answer per team.
                remote: false,
                submittedByRole: this.currentRole || null,
                // RESEARCH ENHANCEMENT: Include voting/consensus data in event
                votingPattern: votingPattern?.votes,
                consensusReached: consensusResult.consensusReached,
                isUnanimous: consensusResult.isUnanimous,
                isMajority: consensusResult.isMajority,
                timeToConsensusSeconds: consensusResult.timeToConsensusSeconds,
                discussionDurationSeconds: votingPattern?.discussionDurationSeconds,
                dissenterRoles: votingPattern?.dissenterRoles,
                totalVotes: consensusResult.totalVotes,
                voteCounts: consensusResult.voteCounts
            }
        }));
    }

    /**
     * The sender's confirm, a step in the Decide page itself (one layer at
     * a time): the other options step aside, the chosen one stays where it
     * was, and the question and its two buttons come under it; "Choose again"
     * brings the options back. It is not the native confirm(), which shows
     * the browser's "<site> says…" chrome.
     * Returns a Promise<boolean>: true = confirm, false = choose again.
     * chrome. Returns a Promise<boolean>: true = confirm, false = choose again.
     *
     * @param {string} answerText the chosen answer, said in the step only
     *   where there is no option list to point at
     * @param {Element} [chosen] the option button that was tapped
     */
    _styledConfirm(answerText, chosen) {
        return new Promise((resolve) => {
            const el = this.language === 'el';
            this._injectConfirmStyles();
            // Any previous step is stale (defensive — one confirm at a time).
            if (this._dismissActiveConfirm) this._dismissActiveConfirm();
            const list = this.optionsElement;
            const inList = !!(chosen && list && list.parentNode && chosen.parentNode === list);
            // The option that opened the confirm. Focus goes back to it
            // on "Choose again", so the student resumes where they were.
            // Passed in: a tap does not focus a button in Safari.
            const opener = chosen || document.activeElement;
            const step = document.createElement('div');
            step.className = 'decision-confirm';
            // An id, because MarsArDialogs' stack is keyed on one: the
            // step is pushed on top of the Decide page, so Tab stays in it
            // and Escape means "Choose again", not "close the page".
            step.id = 'decision-confirm';
            step.setAttribute('role', 'group');
            step.setAttribute('aria-labelledby', 'dc-q');
            step.innerHTML = `
                <p class="decision-confirm-q" id="dc-q">${el ? 'Θέλεις να διαλέξεις αυτή την απάντηση;' : 'Do you want to select this answer?'}</p>
                <div class="decision-confirm-answer" hidden></div>
                <div class="decision-confirm-actions">
                    <button type="button" class="decision-confirm-cancel">${el ? 'Διάλεξε ξανά' : 'Choose again'}</button>
                    <button type="button" class="decision-confirm-ok">${el ? 'Επιβεβαίωση' : 'Confirm'}</button>
                </div>`;
            if (!inList) {
                // No option list to point at: the step says the answer.
                // textContent (not innerHTML) — never inject markup.
                const said = step.querySelector('.decision-confirm-answer');
                said.textContent = answerText;
                said.hidden = false;
            }
            const done = (val, keepFocus) => {
                if (this._dismissActiveConfirm === dismiss) this._dismissActiveConfirm = null;
                const dialogs = window.MarsArDialogs;
                if (dialogs && dialogs.popTransient) dialogs.popTransient(step);
                try { step.remove(); } catch (e) {}
                if (list && list.classList) list.classList.remove('is-confirming');
                if (chosen && chosen.classList) chosen.classList.remove('is-chosen');
                if (!keepFocus && opener && opener.isConnected && typeof opener.focus === 'function') {
                    try { opener.focus(); } catch (e) { /* best effort */ }
                }
                resolve(val);
            };
            // Exposed so _applyRemoteAnswer can cancel an open step when the
            // official team answer lands mid-confirmation (see selectOption),
            // and renderOptions when the options it points at are redrawn
            // (keepFocus: the student is on the language switch, say).
            const dismiss = (opts) => done(false, !!(opts && opts.keepFocus));
            this._dismissActiveConfirm = dismiss;
            step.querySelector('.decision-confirm-ok').addEventListener('click', () => done(true));
            step.querySelector('.decision-confirm-cancel').addEventListener('click', () => done(false));
            if (inList) {
                list.classList.add('is-confirming');
                chosen.classList.add('is-chosen');
                list.parentNode.insertBefore(step, list.nextSibling);
            } else {
                (this.container || document.body).appendChild(step);
            }
            // Guarded: index.html loads decision-system.js with no #decision-container
            // and no MarsArDialogs at all.
            const dialogs = window.MarsArDialogs;
            if (dialogs && dialogs.pushTransient) dialogs.pushTransient(step, dismiss);
            // After the push, so the step's first focus is Confirm —
            // focusInto would otherwise land on "Choose again".
            const ok = step.querySelector('.decision-confirm-ok');
            if (ok && ok.focus) ok.focus();
            this._bringIntoView(step);
        });
    }

    _injectConfirmStyles() {
        if (document.getElementById('decision-confirm-styles')) return;
        const s = document.createElement('style');
        s.id = 'decision-confirm-styles';
        s.textContent = `
            .decision-options.is-confirming .decision-option:not(.is-chosen){display:none;}
            .decision-option.is-chosen{border-color:#0D5DC1;background:#E8F0FB;}
            .decision-option.is-chosen .option-letter{background:#0D5DC1;}
            .decision-confirm{margin:14px 0 0;}
            .decision-confirm-q{margin:0 0 10px;color:#121A24;font-size:1rem;font-weight:600;line-height:1.4;}
            .decision-confirm-answer{background:#EEF2F6;border-left:4px solid #0D5DC1;border-radius:8px;padding:12px 14px;color:#121A24;font-weight:600;font-size:1rem;line-height:1.4;margin-bottom:14px;}
            .decision-confirm-answer[hidden]{display:none;}
            .decision-confirm-actions{display:flex;gap:10px;}
            .decision-confirm-actions button{flex:1;min-height:44px;padding:12px;border-radius:8px;font-family:inherit;font-size:.95rem;font-weight:700;cursor:pointer;}
            .decision-confirm-cancel{background:#fff;color:#3E4A57;border:1.5px solid #D0D7DE;}
            .decision-confirm-ok{background:#0D5DC1;color:#fff;border:none;}
            .decision-confirm-ok:active,.decision-confirm-cancel:active{transform:scale(.98);}
        `;
        document.head.appendChild(s);
    }

    showFeedback(option, translateOnly = false) {
        // Defensively re-fetch feedbackElement if null (first-time initialization issue)
        if (!this.feedbackElement) {
            this.feedbackElement = document.getElementById('decision-feedback');
        }
        if (!this.feedbackElement) {
            console.error('[Decision] Feedback element not found');
            return;
        }

        const feedbackText = document.getElementById('feedback-text');
        const feedbackPoints = document.getElementById('feedback-points');

        if (feedbackText) {
            feedbackText.textContent = this.getText(option.npcResponse);
        }

        if (feedbackPoints) {
            // Open-ended (reflection) decisions have no single correct answer, so
            // they are not scored — hide the points chip rather than implying a
            // miss with "No points earned".
            const isReflection = this.currentDecision && this.currentDecision.reflection;
            if (isReflection || option.points === null) {
                feedbackPoints.textContent = '';
                feedbackPoints.style.display = 'none';
            } else if (option.points > 0) {
                feedbackPoints.style.display = '';
                const pointsLabel = (typeof window.i18nT === 'function')
                    ? window.i18nT('decision.points', 'points')
                    : 'points';
                feedbackPoints.textContent = `+${option.points} ${pointsLabel}`;
                feedbackPoints.style.color = option.isOptimal ? '#11657D' : '#0D5DC1';
            } else {
                feedbackPoints.style.display = '';
                feedbackPoints.textContent = (typeof window.i18nT === 'function')
                    ? window.i18nT('decision.noPoints', 'No points earned')
                    : 'No points earned';
                feedbackPoints.style.color = '#3E4A57';
            }
        }

        if (translateOnly) return;
        // Ensure the feedback panel becomes visible
        this.feedbackElement.style.display = 'block';
        this.feedbackElement.classList.add('active');
        this._revealContinue();
    }

    /**
     * N2: the feedback opens below the fold, so on a
     * phone (and on a 1280x800 laptop) Continue sat under the bottom edge,
     * a thin strip of it showing. The Decide page scrolls itself (it is the
     * scroller: under the header to the bottom of the screen, overflow auto),
     * never the body, until Continue is in full view.
     */
    _revealContinue() {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
        const next = document.getElementById('decision-continue-btn');
        // Disabling the chosen answer can leave focus on the page, or, in
        // Safari, on the answer that no longer takes a key.
        const at = document.activeElement;
        if (next && next.offsetWidth && (at === document.body || at?.disabled)) {
            next.focus({ preventScroll: true });
        }
        this._bringIntoView(next);
    }

    /**
     * Scroll the Decide page until `node` is in full view, 12 px clear of
     * the bottom edge: Continue after the feedback, and the confirm step
     * under the chosen option.
     */
    _bringIntoView(node) {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
        const page = document.getElementById('decision-container');
        if (!page || !node || typeof node.getBoundingClientRect !== 'function'
            || typeof page.getBoundingClientRect !== 'function') return;
        const go = () => {
            const c = page.getBoundingClientRect();
            const b = node.getBoundingClientRect();
            if (!b.height) return;   // hidden: nothing to bring into view
            const below = b.bottom + 12 - c.bottom;
            if (below > 0) page.scrollTop += below;
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
        else go();
    }

    /**
     * Arm the discuss countdown.
     *
     * @param {number} [seconds] Seconds to count down from. Omit for a fresh
     *   full window; the resume path passes the remaining seconds. Either way
     *   the count is capped at the window in force for the current decision
     *   (discussionWindowSeconds), so a 45 s remainder in a 60 s class
     *   resumes at 45 and no resume can exceed the class's window.
     *
     * startTimer() takes the seconds to arm, so the resume in
     * triggerDecision (`startTimer(this.discussionTime)`) continues the
     * remaining window instead of handing the team a brand-new 30 seconds:
     * opening Vocab, Info or Characters must not re-arm the full window each
     * time, or a team could hold the submitter's options disabled
     * indefinitely and never reach onTimerEnd().
     */
    startTimer(seconds) {
        // Never leave a previous interval running: triggerDecision arms a new
        // decision without hiding the old one, so two intervals would share
        // one counter and burn the window at double speed.
        this.stopTimer();

        const full = this.discussionWindowSeconds || DISCUSSION_WINDOW_SECONDS;
        const n = Number(seconds);
        this.discussionTime = (Number.isFinite(n) && n > 0)
            ? Math.min(full, Math.ceil(n))
            : full;

        // No countdown on the card ("Discuss: 10s" reads as ten seconds to
        // decide). The window still
        // runs, unseen: it is how long the sender's options wait for the
        // team, and the analytics measure against it.
        this.updateTimerDisplay();

        this.discussionTimer = setInterval(() => {
            this.discussionTime--;
            this.updateTimerDisplay();

            if (this.discussionTime <= 0) {
                this.onTimerEnd();
            }
        }, 1000);
    }

    stopTimer() {
        if (this.discussionTimer) {
            clearInterval(this.discussionTimer);
            this.discussionTimer = null;
        }
    }

    /**
     * The countdown is not shown:
     * a clock on the card read as a deadline, and there is none, only the
     * window the sender's options wait. The element stays in the page,
     * hidden and empty, so nothing that looks it up breaks.
     */
    updateTimerDisplay() {
        if (this.timerElement) {
            this.timerElement.hidden = true;
            this.timerElement.textContent = '';
        }
    }

    onTimerEnd() {
        this.stopTimer();
        // No "Time to decide!" and no pulsing options: the end of the window
        // only lets the sender send (no clock and no alarm on the card).
        this.updateTimerDisplay();

        // Log timeout event for analytics
        const lastEntry = this.decisionHistory[this.decisionHistory.length - 1];
        if (lastEntry && lastEntry.decisionId === this.currentDecision?.id && !lastEntry.timedOut) {
            lastEntry.timedOut = true;
            lastEntry.timedOutAt = Date.now();
        }

        // Dispatch timeout event for analytics tracking
        window.dispatchEvent(new CustomEvent('decision-timeout', {
            detail: {
                decision: this.currentDecision,
                discussionTime: (this.discussionWindowSeconds || DISCUSSION_WINDOW_SECONDS) - this.discussionTime, // Time spent discussing
                teamSize: this.teamSize
            }
        }));

        // DISCUSS HOLD: window over — the submitter's options unlock now.
        this._liftDiscussHold();

    }

    // Is the shared discussion window still holding the official submit?
    _discussHoldActive() {
        return !!this._discussHold && !this.answerSelected;
    }

    // Every teammate other than the local student has an advisory suggestion in.
    _allSuggestionsIn() {
        const need = Math.max(0, (Number(this.teamSize) || 1) - 1);
        if (!need) return true;
        const got = Object.keys(this._remoteSuggestions || {})
            .filter((r) => r !== this.currentRole).length;
        return got >= need;
    }

    // End the discuss hold (timer hit 0, or all suggestions arrived) and
    // re-render the open decision so the submitter's options become live.
    _liftDiscussHold() {
        if (!this._discussHold) return;
        this._discussHold = false;
        if (this.currentDecision && !this.answerSelected) {
            this.renderOptions(this.currentDecision.options);
            this._renderSuggestionSummary();
        }
    }

    continue() {
        this.hide();
        this._unsubscribeTeamDecision();
        this.currentDecision = null;
        window.dispatchEvent(new CustomEvent('decision-complete'));
        // Don't auto-show transition dialogue - decision feedback was already shown
        // Students can click Talk button if they want more from Maria
    }

    /**
     * The device-local team size was the whole bug.
     *
     * `this.teamSize` defaulted to 3 and was set only from scene-viewer.html's
     * inline read of `marsvet-team`. So a device with no blob, an empty
     * roster, or a stale one ran the discuss hold and CONSENSUS maths against
     * 3 regardless of the real team: a four-person team "reached majority" on
     * two votes, and the hold released before the team had discussed.
     *
     * Both are GATES, so they take presence — and presence that cannot be read
     * falls back to capacity rather than to a number nobody chose. A caller
     * passing an explicit size still wins, so the scene viewer's own read is
     * honoured when it has one.
     */
    setTeamSize(size) {
        const explicit = parseInt(size, 10);
        if (isFinite(explicit) && explicit > 0) { this.teamSize = explicit; return; }
        this.teamSize = this._resolveTeamSize();
    }

    /**
     * The gating size for the team: presence when knowable, capacity
     * otherwise, and only then the pre-existing default.
     * @private
     */
    _resolveTeamSize() {
        try {
            if (window.TeamSize) {
                return window.TeamSize.forGating(
                    Array.isArray(this.teamMembers) ? this.teamMembers : null, this.teamId);
            }
        } catch (e) { /* fall through */ }
        const roster = this._teamSizeForRoles();
        return roster || this.teamSize || 3;
    }

    setLanguage(lang) {
        this.language = lang;
        if (!this.currentDecision) return;
        if (this.questionElement) {
            this.questionElement.textContent = this.getText(this.currentDecision.question);
        }
        if (!this.answerSelected) {
            this.renderOptions(this.currentDecision.options);
            this._renderSuggestionSummary();
            return;
        }
        // Keep submitted options locked. A pending answer has no feedback yet.
        if (!this.optionsElement) return;
        this.optionsElement.querySelectorAll('.decision-option').forEach(btn => {
            const option = this.currentDecision.options.find(o => String(o.id) === btn.dataset.optionId);
            if (!option) return;
            btn.querySelector('.option-text').textContent = this.getText(option.text);
            if (btn.classList.contains('selected') && this.feedbackElement && this.feedbackElement.classList.contains('active')) {
                this.showFeedback(option, true);
            }
        });
        if (this._answerNote) this._finalizeGateNote(this._answerNote());
        this._renderSuggestionBadges();
    }

    getText(obj) {
        if (typeof obj === 'string') return obj;
        if (obj && typeof obj === 'object') {
            return obj[this.language] || obj['en'] || '';
        }
        return '';
    }

    getTotalPoints() {
        return this.decisionHistory.reduce((sum, entry) => sum + (entry.points || 0), 0);
    }

    getOptimalCount() {
        return this.decisionHistory.filter(entry => entry.isOptimal).length;
    }

    getHistory() {
        return this.decisionHistory;
    }

    reset() {
        if (this._dismissActiveConfirm) {
            try { this._dismissActiveConfirm(); } catch (e) {}
            this._dismissActiveConfirm = null;
        }
        this.decisionHistory = [];
        this.currentDecision = null;
        this.currentVotes = {};
        this.votingStartTime = null;
        this.discussionStartTime = null;
        this._unsubscribeTeamDecision();
        this._suggestionSelection = null;
        this._remoteSuggestions = {};
        this._discussHold = false;
        this.hide();
    }

    // ==========================================
    // RECORDER GATE + SHARED TEAM ANSWER
    // ==========================================
    // Mirrors the collaborative-writing Recorder gate (app.js): after the team
    // discussion, only the Recorder logs the official team answer. Teammates
    // see the options read-only-for-submission, tap one to SUGGEST it to the
    // Recorder (that suggestion is also the per-member vote telemetry the
    // research export consumes), and watch the official answer land in real
    // time via a shared team doc. A manual fallback lets another member submit
    // when the team has no Recorder present. Everything degrades gracefully:
    // no role / no team / offline → the local student can always answer.

    /** The host page tells the system which fixed team role the student holds. */
    setRole(role) {
        this.currentRole = role || null;
    }

    /** Team context for the shared team-answer doc ({teamId, scenarioId}). */
    setTeamContext(ctx) {
        ctx = ctx || {};
        this.teamId = ctx.teamId || null;
        this.scenarioId = ctx.scenarioId || null;
        this._followSeat();
        // An answer the Recorder confirmed before a reload, still waiting
        // for the team's record (_savePendingAnswer).
        if (this.teamId) this._resumePendingAnswer();
    }

    /**
     * A team answer waiting for the team's record is kept on the device
     * (marsvet-pending-team-answer) with what its record is built from: the
     * Confirm's time, when the decision opened, the teammates' suggestions and
     * their timing. Codex QA on ff5ef7b: a reload while the record could not
     * be reached lost the answer; before the answers waited for the record,
     * Firestore's own offline queue had sent it.
     * @private
     */
    _savePendingAnswer(option, confirmedAt, pausesSeen) {
        try {
            const live = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            const id = this.currentDecision && this.currentDecision.id;
            const entry = (this.decisionHistory || []).filter((e) => e && e.decisionId === id).pop();
            const lesson = (live && live.sessionId) || null;
            const kept = this._pendingAnswers().filter(r => r.lesson === lesson);
            const first = kept.find(r => r.teamId === this.teamId && r.scenarioId === this.scenarioId
                && r.role === this.currentRole && r.decisionId === id);
            if (first) return first;
            const answer = {
                v: 1,
                teamId: this.teamId,
                scenarioId: this.scenarioId,
                locationIndex: this.locationIndex || 0,
                decisionId: id,
                optionId: option.id,
                role: this.currentRole || null,
                confirmedAt,
                triggered: entry ? entry.triggered : null,
                votes: Object.assign({}, this.currentVotes || {}),
                votingStartTime: this.votingStartTime || null,
                discussionStartTime: this.discussionStartTime || null,
                lesson,
                pausesSeen: (typeof pausesSeen === 'number') ? pausesSeen : null,
            };
            this._keepPendingAnswers(kept.concat(answer));
            return answer;
        } catch (e) { /* the page still waits for it */ }
    }

    // Keep the first answer readable on its own, with any others in order.
    _pendingAnswers() {
        try {
            const data = JSON.parse(localStorage.getItem(DecisionSystem.PENDING_ANSWER_KEY) || 'null');
            if (data && data.v === 1) {
                const { more = [], ...first } = data;
                return [first, ...more];
            }
        } catch (e) { /* no record */ }
        return [];
    }

    _keepPendingAnswers([first, ...more]) {
        try {
            if (!first) localStorage.removeItem(DecisionSystem.PENDING_ANSWER_KEY);
            else localStorage.setItem(DecisionSystem.PENDING_ANSWER_KEY, JSON.stringify(more.length ? { ...first, more } : first));
        } catch (e) { /* the open page still waits */ }
    }

    _clearPendingAnswer(rec) {
        if (!rec) return;
        this._keepPendingAnswers(this._pendingAnswers().filter(r => r.lesson !== rec.lesson || r.teamId !== rec.teamId
            || r.scenarioId !== rec.scenarioId || r.decisionId !== rec.decisionId || r.role !== rec.role
            || r.confirmedAt !== rec.confirmedAt));
    }

    static get PENDING_ANSWER_KEY() { return 'marsvet-pending-team-answer'; }

    /**
     * After a reload: send the answer the Recorder confirmed and that was
     * still waiting, through the same transaction (the lesson still running,
     * the role still the student's, no team answer there yet), and log it as
     * the Confirm would have: decision_vote, then decision_made with the
     * measures as of the Confirm. Only in the same running lesson, team,
     * scenario and role; a waiting answer from another lesson is dropped. Any
     * other outcome (the team's answer there, a pause, the end, a moved role)
     * sends and logs nothing.
     * @private
     */
    async _resumePendingAnswer() {
        if (this._resumingPending) return;
        const waiting = this._pendingAnswers();
        if (!waiting.length) return;
        let lessonNow = null;
        try {
            const live = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (live && typeof live.endMs === 'number' && live.endMs > Date.now()) lessonNow = live.sessionId || null;
        } catch (e) { lessonNow = null; }
        this._resumingPending = true;
        try {
            for (const rec of waiting) {
                if (!lessonNow || rec.lesson !== lessonNow) { this._clearPendingAnswer(rec); continue; }
                if (rec.teamId !== this.teamId || rec.scenarioId !== this.scenarioId || rec.role !== this.currentRole) continue;
                const decision = this.decisionPoints && this.decisionPoints[rec.decisionId];
                const option = decision && (decision.options || []).find((o) => o.id === rec.optionId);
                if (!option) continue;   // one the teacher added: their story comes after the page's own start
                const claim = await this._claimOfficialAnswer(option, {
                    decision, locationIndex: rec.locationIndex, confirmedAt: rec.confirmedAt, resumed: true,
                    pausesSeen: (typeof rec.pausesSeen === 'number') ? rec.pausesSeen : undefined,
                });
                // Gone meanwhile: the page of the Confirm is still open, and logged it.
                const kept = this._pendingAnswers().some((r) => r.confirmedAt === rec.confirmedAt && r.decisionId === rec.decisionId);
                this._clearPendingAnswer(rec);
                if (!kept || !claim || !claim.written) continue;
                // For that page, should its own reply still be on its way.
                try { localStorage.setItem('marsvet-answer-logged', String(rec.confirmedAt)); } catch (e) { /* storage full */ }
                this._logResumedAnswer(rec, decision, option);
            }
        } finally {
            this._resumingPending = false;
        }
    }

    /**
     * The record of a resumed answer, as selectOption builds it after the
     * Confirm (decision-waits-for-the-record checks the fields match). The
     * card state it borrows is put back.
     * @private
     */
    _logResumedAnswer(rec, decision, option) {
        const kept = {
            currentDecision: this.currentDecision, currentVotes: this.currentVotes,
            votingStartTime: this.votingStartTime, discussionStartTime: this.discussionStartTime,
            locationIndex: this.locationIndex,
        };
        this.currentDecision = decision;
        this.currentVotes = Object.assign({}, rec.votes || {});
        this.votingStartTime = rec.votingStartTime || null;
        this.discussionStartTime = rec.discussionStartTime || null;
        this.locationIndex = rec.locationIndex;
        this._clockAt = rec.confirmedAt;
        try {
            if (this.currentRole) this.recordVote(this.currentRole, option.id);
            const votingPattern = this.getVotingPattern(option.id);
            const consensusResult = this.checkConsensus();
            const timeToDecide = (typeof rec.triggered === 'number') ? rec.confirmedAt - rec.triggered : null;
            this.decisionHistory.push({
                decisionId: decision.id,
                triggered: rec.triggered,
                teamSize: this.teamSize,
                selectedOption: option.id,
                points: option.points,
                isOptimal: option.isOptimal,
                decidedAt: rec.confirmedAt,
                timeToDecide,
                votingPattern: votingPattern?.votes || {},
                consensusReached: consensusResult.consensusReached,
                isUnanimous: consensusResult.isUnanimous,
                isMajority: consensusResult.isMajority,
                timeToConsensusSeconds: consensusResult.timeToConsensusSeconds,
                discussionDurationSeconds: votingPattern?.discussionDurationSeconds || null,
                dissenterRoles: votingPattern?.dissenterRoles || [],
                totalVotes: consensusResult.totalVotes,
                voteCounts: consensusResult.voteCounts,
                submittedByRole: this.currentRole || null,
                remote: false
            });
            if (window.LA && typeof window.LA.trackDecisionWithConsensus === 'function') {
                window.LA.trackDecisionWithConsensus({
                    decisionId: decision.id,
                    locationIndex: rec.locationIndex ?? null,
                    selectedOption: option.id,
                    points: option.points,
                    isOptimal: option.isOptimal,
                    reflection: !!decision.reflection,
                    discussionDurationSeconds: votingPattern?.discussionDurationSeconds ?? null,
                    discussionWindowSeconds: this.discussionWindowSeconds || DISCUSSION_WINDOW_SECONDS,
                    timeToDecideSeconds: timeToDecide != null ? Math.round(timeToDecide / 1000) : null,
                    consensusReached: consensusResult.consensusReached,
                    isUnanimous: consensusResult.isUnanimous,
                    isMajority: consensusResult.isMajority,
                    timeToConsensusSeconds: consensusResult.timeToConsensusSeconds,
                    votingPattern: votingPattern?.votes || {},
                    voteCounts: consensusResult.voteCounts,
                    totalVotes: consensusResult.totalVotes,
                    expectedVotes: consensusResult.expectedVotes,
                    dissenterRoles: votingPattern?.dissenterRoles || [],
                    isTie: consensusResult.isTie,
                    tiedOptions: consensusResult.tiedOptions
                });
            }
            window.dispatchEvent(new CustomEvent('decision-made', {
                detail: {
                    decision, option, points: option.points, isOptimal: option.isOptimal,
                    reflection: !!decision.reflection, remote: false, resumed: true, submittedByRole: this.currentRole || null,
                    votingPattern: votingPattern?.votes, consensusReached: consensusResult.consensusReached,
                    isUnanimous: consensusResult.isUnanimous
                }
            }));
        } finally {
            this._clockAt = null;
            Object.assign(this, kept);
        }
    }

    /**
     * Repaint an open decision when the Recorder's seat moves
     * (js/recorder-seat.js dispatches recorder-seat-changed): the heir's
     * options open, everyone else's cue names the heir. Registered once.
     * @private
     */
    _followSeat() {
        if (this._seatListening || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        this._seatListening = true;
        document.addEventListener('recorder-seat-changed', () => {
            if (this.currentDecision && !this.answerSelected && this.optionsElement) {
                this.renderOptions(this.currentDecision.options);
            }
        });
    }

    // Is the LOCAL student allowed to log the official team answer?
    _canSubmit() {
        // Session over (ar-session-guard on the AR surface): nothing submits
        // after the deadline, whatever the seat. Checked FIRST — the
        // Recorder's seat below must not reopen an expired session either.
        if (window.MARSVET_SESSION_OVER === true) return false;
        // No team context → solo/guest/cleared-storage/direct-link session.
        // There is no Recorder to wait for and no shared team doc to sync
        // through (_subscribeTeamDecision/_publishSuggestion no-op without a
        // teamId), so gating here would dead-end the student. The gate only
        // applies when a real team is known. NOTE: host pages coerce a missing
        // role to 'navigator', so checking currentRole alone is not enough.
        if (!this.teamId) return true;
        if (!this.currentRole) return true;     // no role assigned → don't block (degenerate)
        // Not in the research (js/guest-mode.js): the team's answer is a team
        // record the research reads (teamDecisions, decision_made), so it is
        // sent from a teammate in the research, as the report is. The device
        // keeps no Recorder's seat (js/recorder-seat.js, watchOnly), the seat
        // passes, and the student suggests aloud like any teammate. Before,
        // such a Recorder could send it in the seat's first 90 s, with no
        // decision_made, while the heir sent it with one after.
        if (this._researchWithdrawn()) return false;
        // The Recorder's seat (js/recorder-seat.js): once the station's record
        // hands it to a teammate
        // because the Recorder is not there, only that teammate sends, and a
        // Recorder whose phone comes back suggests like everyone else.
        const seat = this._seatHolder();
        if (seat && seat !== 'recorder') return this._heldRoles().indexOf(seat) !== -1;
        return this._holdsRecorderSeat();
    }

    /** Who holds the Recorder's seat at this station, as the seat module knows it ('recorder' or an heir), or null. */
    _seatHolder() {
        try {
            const S = (typeof window !== 'undefined') && window.MARSVET_RecorderSeat;
            const st = (S && typeof S.state === 'function') ? S.state() : null;
            return (st && typeof st.holder === 'string') ? st.holder : null;
        } catch (e) { return null; }
    }

    /** The roles this student holds, combined roles included (as _holdsRecorderSeat counts them). */
    _heldRoles() {
        const role = String(this.currentRole || '').toLowerCase();
        const TC = (typeof window !== 'undefined') && window.TeamComposition;
        try {
            if (TC && typeof TC.getCombinedRoles === 'function') {
                const combined = TC.getCombinedRoles(role, this._teamSizeForRoles());
                if (Array.isArray(combined) && combined.length) return combined.map((r) => String(r).toLowerCase());
            }
        } catch (e) { /* the literal role below */ }
        return [role];
    }

    /**
     * Does the student hold the Recorder seat, counting COMBINED roles?
     *
     * The check was `this.currentRole === 'recorder'`, a bare comparison, while the
     * writing gate (app.js _isDesignatedWriter) resolves the same question
     * through TeamComposition.getCombinedRoles(). In a 2-member symmetric
     * dyad getCombinedRoles('critic', 2) returns ['recorder', 'critic'], so
     * the two gates disagreed: the student could write and submit the team's
     * written response but was stuck on every Decision point behind
     * "Waiting for your Recorder…" — waiting for themselves, with no Recorder
     * to arrive. Broken for a normal team with no adversary involved.
     *
     * Team size is resolved the same way the writing gate resolves it, from
     * the persisted team blob, because getCombinedRoles only merges seats
     * below a full team of four and a wrong size silently re-splits them.
     */
    _holdsRecorderSeat() {
        const role = String(this.currentRole || '').toLowerCase();
        if (role === 'recorder') return true;
        const TC = (typeof window !== 'undefined') && window.TeamComposition;
        if (!TC || typeof TC.getCombinedRoles !== 'function') return false;
        try {
            const combined = TC.getCombinedRoles(role, this._teamSizeForRoles());
            return Array.isArray(combined) && combined.indexOf('recorder') !== -1;
        } catch (e) {
            // A composition failure must not hand the seat to everyone, nor
            // deadlock the team: fall back to the literal role, which is the
            // behaviour that shipped before the #43 fix.
            return role === 'recorder';
        }
    }

    /** #43 — team size for combined-role resolution; null lets TC decide. */
    _teamSizeForRoles() {
        // Seats match the role card even while teammates are joining.
        if (window.TeamSize?.seats) return window.TeamSize.seats(this.teamId);
        if (window.TeamSize?.capacity) return window.TeamSize.capacity(this.teamId);
        if (Array.isArray(this.teamMembers) && this.teamMembers.length > 0) {
            return this.teamMembers.length;
        }
        try {
            const saved = localStorage.getItem('marsvet-team');
            if (saved) {
                const members = (JSON.parse(saved) || {}).teamMembers || [];
                if (members.length > 0) return members.length;
            }
        } catch (e) { /* storage unavailable — let TeamComposition decide */ }
        return null;
    }

    // Localised gate copy: routed through window.i18nT ('decision.*' keys on
    // pages with an i18n table or shim), with inline EN/EL fallbacks so the
    // gate stays bilingual on pages without one.
    _t(key, en, el) {
        const fallback = (this.language === 'el' && el) ? el : en;
        if (typeof window.i18nT === 'function') {
            return window.i18nT(key, fallback) || fallback;
        }
        return fallback;
    }

    /** A role's name; `acc` gives the Greek accusative ("τον Καταγραφέα"). */
    _roleLabel(role, kase) {
        const map = (this.language === 'el')
            ? (kase === 'acc'
                ? { navigator: 'Πλοηγό', narrator: 'Αφηγητή', recorder: 'Καταγραφέα', critic: 'Κριτικό' }
                : { navigator: 'Πλοηγός', narrator: 'Αφηγητής', recorder: 'Καταγραφέας', critic: 'Κριτικός' })
            : { navigator: 'Navigator', narrator: 'Narrator', recorder: 'Recorder', critic: 'Critic' };
        return map[role] || (role ? role.charAt(0).toUpperCase() + role.slice(1) : '');
    }

    /** Display letter (A/B/C/D…) for an option of the current decision. */
    _optionLetter(optionId) {
        if (!this.currentDecision) return '';
        const idx = (this.currentDecision.options || []).findIndex(o => o.id === optionId);
        if (idx < 0) return '';
        // As the printed set and the teacher's answer key letter them.
        return String.fromCharCode(65 + idx);
    }

    // The cue above the options: one line.
    // Non-submitters read who sends and that a tap
    // suggests (the tap is the vote, and it lifts the discuss hold, so the
    // cue stays), with the live status beside it. Who sends is whoever holds
    // the Recorder's seat (js/recorder-seat.js): the Recorder, or the
    // teammate it passed to when the Recorder was not there; nothing on the
    // screen asks the team to hand it on (the "No Recorder in your team?"
    // link went the same day). The submitter, while the discuss hold runs,
    // reads why the options wait; the teammate the seat passed to reads that
    // they send; the Recorder after the hold reads nothing extra. Who
    // suggested what shows on the options themselves (_renderSuggestionBadges).
    _renderGateNote(canSubmit) {
        const prior = document.getElementById('decision-gate-note');
        if (prior) prior.remove();
        if (!this.optionsElement || !this.optionsElement.parentNode) return;
        const line = (text) => {
            this._injectGateStyles();
            const note = document.createElement('div');
            note.id = 'decision-gate-note';
            note.className = 'decision-gate-note';
            const lead = document.createElement('div');
            lead.className = 'decision-gate-lead';
            lead.textContent = text;
            note.appendChild(lead);
            return note;
        };
        const seat = this._seatHolder();
        const heir = (seat && seat !== 'recorder') ? seat : null;
        if (canSubmit) {
            // DISCUSS HOLD: while the shared window runs, the submitter sees
            // why their options are disabled instead of a silent lockout.
            if (this._discussHoldActive()) {
                this.optionsElement.parentNode.insertBefore(line(this._t('decision.discussHold',
                    'Discuss first. You can send when all have suggested.',
                    'Πρώτα συζήτησε με την ομάδα. Μπορείς να στείλεις όταν προτείνουν όλοι.')), this.optionsElement);
                return;
            }
            // Said without a reason: the seat also passes from a Recorder who
            // is there but not in the research, which is theirs to keep.
            if (heir && this._heldRoles().indexOf(heir) !== -1) {
                this.optionsElement.parentNode.insertBefore(line(this._t('decision.seatTaken',
                    "You send the team's answer here, in place of the Recorder.",
                    'Στέλνεις εσύ την απάντηση της ομάδας εδώ, στη θέση του Καταγραφέα.')), this.optionsElement);
            }
            return;
        }

        const who = heir || 'recorder';
        // The Recorder not in the research, before the seat has passed: "The
        // Recorder sends it" would name themselves. Their own device says
        // why it sends nothing, and where the answer comes from.
        const unsentRecorder = !heir && this._researchWithdrawn() && this._heldRoles().indexOf('recorder') !== -1;
        const note = line(unsentRecorder
            ? this._t('decision.notInResearchSender',
                "You are not taking part in the research, so your device does not send the team's answer. It passes to a teammate who takes part. If nobody in your team takes part, tell your teacher.",
                'Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει την απάντηση της ομάδας. Περνά σε ένα μέλος της ομάδας σου που συμμετέχει. Αν κανείς στην ομάδα σου δεν συμμετέχει, πες το στον εκπαιδευτικό σου.')
            : this._researchWithdrawn()
            ? this._t('decision.tellSender',
                'Show the {role} your choice. Your phone does not send it because you are not taking part in the research.',
                'Δείξε την απάντησή σου στον {role}. Το κινητό σου δεν στέλνει την πρότασή σου γιατί δεν συμμετέχεις στην έρευνα.').replace('{role}', this._roleLabel(who, 'acc'))
            : this._t('decision.gateNote',
                'Suggest an answer. The {role} sends it.',
                'Πρότεινε μια απάντηση. Τη στέλνει ο {role}.').replace('{role}', this._roleLabel(who)));

        // The status line starts empty: "Waiting for the Recorder…" would say the
        // lead line's "The Recorder sends it" a second time. It speaks when there
        // is news, such as the team's answer arriving.
        const status = document.createElement('div');
        status.id = 'decision-gate-status';
        status.className = 'decision-gate-status';
        status.setAttribute('role', 'status');
        note.appendChild(status);

        this.optionsElement.parentNode.insertBefore(note, this.optionsElement);
        this._renderSuggestionBadges();
    }

    _setGateStatus(text) {
        const status = document.getElementById('decision-gate-status');
        if (status) status.textContent = text;
    }

    // Once the official answer is in, every pre-answer affordance in the gate
    // note — "Tap an option to suggest it", "Waiting for your Recorder…", the
    // no-Recorder unlock link — invites an action that can no longer happen.
    // Collapse the note to just the answered status (or remove it when there
    // is nothing left to say) and stop any pending unlock reveal.
    _finalizeGateNote(statusText) {
        let note = document.getElementById('decision-gate-note');
        if (!note && !statusText) return;
        if (!note) {
            // The options were drawn again without a note (a Recorder's own
            // card has none): the status still shows (Codex QA on 44e6407,
            // an answer stopped by a missed pause read as nothing at all).
            if (!this.optionsElement || !this.optionsElement.parentNode) return;
            this._injectGateStyles();
            note = document.createElement('div');
            note.id = 'decision-gate-note';
            note.className = 'decision-gate-note';
            note.setAttribute('role', 'status');
            this.optionsElement.parentNode.insertBefore(note, this.optionsElement);
        }
        if (!statusText) { note.remove(); return; }
        note.textContent = '';
        const status = document.createElement('div');
        status.id = 'decision-gate-status';
        status.className = 'decision-gate-status';
        status.textContent = statusText;
        note.appendChild(status);
    }

    // The student's own suggestion shows as a "You" badge on its option
    // (_renderSuggestionBadges); the status line keeps saying who sends.
    _showSuggestionStatus(optionId) {
        this._renderSuggestionBadges();
    }

    // Advisory pick for non-submitters: highlights the choice, records it as
    // the member's vote (the research telemetry recordVote was built for) and
    // shares it with the Recorder. It is NOT the official team answer — no
    // confirm dialog, no feedback, no decisionHistory entry.
    suggestOption(option, buttonElement) {
        if (this.answerSelected) return;
        // Session over, or a page of another week during a live lesson
        // (ar-session-guard): a suggestion goes nowhere, like the official answer.
        if (window.MARSVET_SESSION_OVER === true) return;
        this._suggestionSelection = option.id;
        if (this.optionsElement) {
            this.optionsElement.querySelectorAll('.decision-option').forEach(btn => btn.classList.remove('suggested'));
        }
        if (buttonElement) buttonElement.classList.add('suggested');
        // A student who declined or withdrew keeps working with the team,
        // but the device sends nothing that records them: no vote and no suggestion
        // on the team's shared record, which the Recorder's device folds into
        // the team's research record (votingPattern, consensus). They say
        // their answer aloud; the page tells them so.
        const sent = !this._researchWithdrawn();
        if (sent) {
            if (this.currentRole) this.recordVote(this.currentRole, option.id);
            this._publishSuggestion(option.id);
        }
        this._showSuggestionStatus(option.id);
        // The suggestion is made: the page closes the card on it and says
        // what was suggested, and to whom (scene-viewer.html). The Decide
        // button reopens the card, where another tap changes the suggestion.
        const seat = this._seatHolder();
        window.dispatchEvent(new CustomEvent('decision-suggested', {
            detail: {
                decision: this.currentDecision,
                option,
                letter: this._optionLetter(option.id),
                toRole: seat || 'recorder',
                // The seat is still this student's own (a Recorder not in the
                // research, before it passes): there is nobody to tell.
                toSelf: !sent && this._heldRoles().indexOf(seat || 'recorder') !== -1,
                sent
            }
        }));
    }

    // Who suggested what, on the options themselves, for every member: each
    // option carries a small badge per role that suggested it, and "You" for
    // this device's own pick (replacing a "Team suggestions: Navigator — A ·
    // Critic — B" line for the Recorder and "Your suggestion for the
    // Recorder: B" for the others). The badges sit inside
    // the option, so a screen reader reads them with it.
    _renderSuggestionSummary() {
        this._renderSuggestionBadges();
    }

    _renderSuggestionBadges() {
        if (!this.optionsElement || typeof this.optionsElement.querySelectorAll !== 'function') return;
        const prior = document.getElementById('decision-suggestions');
        if (prior) prior.remove();
        const byOption = {};
        const add = (optionId, label) => {
            if (optionId == null) return;
            const k = String(optionId);
            (byOption[k] = byOption[k] || []).push(label);
        };
        const suggestions = this._remoteSuggestions || {};
        Object.keys(suggestions).forEach((role) => {
            if (role !== this.currentRole) add(suggestions[role], this._roleLabel(role));
        });
        if (this._suggestionSelection != null && !this.answerSelected) {
            add(this._suggestionSelection, this._t('decision.you', 'You', 'Εσύ'));
        }
        this._injectGateStyles();
        this.optionsElement.querySelectorAll('.decision-option').forEach((btn) => {
            const id = btn.dataset ? btn.dataset.optionId : null;
            let host = btn.querySelector('.decision-badges');
            const labels = (id != null && byOption[String(id)]) || [];
            if (!labels.length) { if (host) host.remove(); return; }
            if (!host) {
                host = document.createElement('span');
                host.className = 'decision-badges';
                btn.appendChild(host);
            }
            host.textContent = '';
            labels.forEach((l) => {
                const b = document.createElement('span');
                b.className = 'decision-badge';
                b.textContent = l;
                host.appendChild(b);
            });
        });
    }

    _injectGateStyles() {
        if (document.getElementById('decision-gate-styles')) return;
        const s = document.createElement('style');
        s.id = 'decision-gate-styles';
        s.textContent = `
            .decision-gate-note{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin:0 0 10px;color:#1F4A55;}
            .decision-gate-lead{font-size:0.9rem;line-height:1.4;font-weight:600;}
            .decision-gate-status{font-size:0.82rem;color:#3E4A57;}
            .decision-option .decision-badges{display:inline-flex;flex-wrap:wrap;gap:4px;margin-left:auto;align-self:center;}
            .decision-badge{font-size:0.75rem;line-height:1.3;font-weight:700;padding:2px 8px;border-radius:999px;background:#EEEDFE;color:#3C3489;white-space:nowrap;}
            .decision-suggestions{background:#F2F5F8;border-left:4px solid #0D5DC1;border-radius:8px;padding:10px 12px;margin-bottom:12px;color:#3E4A57;font-size:0.85rem;}
            .decision-option-readonly{opacity:0.8;border-style:dashed;}
            .decision-option-readonly.suggested{opacity:1;border-style:solid;border-color:#0D5DC1;background:#E4EEF3;}
            .decision-option-readonly.suggested .option-letter{background:#0D5DC1;}
            .decision-option-hold{opacity:0.55;cursor:not-allowed;}
        `;
        document.head.appendChild(s);
    }

    // ── Shared team-answer doc (Firestore) ──────────────────────────────────
    // Deterministic id per (team, scenario, location, decision) — mirrors the
    // collaborative-writing teamDrafts broadcast/subscribe pattern in app.js.
    // Every access no-ops silently when the team or the connection is absent,
    // so solo/guest/offline flows (and the legacy camera viewer) keep working.

    _getDb() {
        try {
            if (typeof firebase === 'undefined' || !firebase.firestore) return null;
            // Makes the app when there is none and the page is configured
            // (null otherwise); App Check is left to the page's other scripts.
            const fb = MV.fb.ensure({ appCheck: false, onMissingConfig: 'null' });
            return fb ? fb.db : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The shared doc id for a decision, keyed by the DECISION, not by
     * whoever is looking at it.
     *
     * The doc id does not embed `this.locationIndex` (which scene-viewer sets
     * to the viewing DEVICE's current location), because a decision is
     * selected globally: getNextUnansweredDecision() scans
     * Object.values(this.decisionPoints) with no location filter at all. Two
     * teammates paced differently would otherwise compute DIFFERENT doc ids for
     * the SAME decision (`team__scen__loc0__dp1` against `team__scen__loc1__dp1`)
     * and the one who had walked ahead would wait on "Waiting for your
     * Recorder…" forever. Non-writers advance faster precisely because they
     * have nothing to type, so the mismatch would be the common case.
     *
     * Dropping the segment is safe because decisionId is already unique within
     * a scenario: decisionPoints is one object per scenario and the
     * next-unanswered lookup matches dp.id across all of it, which only works
     * if ids do not repeat. Deriving loc from the decision's authored location
     * would also work, but adds a second thing to keep in sync for no gain.
     *
     * Transition note: a team with a suggestion in flight at the moment the change
     * ships sees that one suggestion reset and re-taps it. The research record
     * is unaffected — _fetchTeamCompletionTruth reads teamDecisions by
     * where('teamId', ...), not by doc id, so answers already written under
     * the old key are still counted.
     */
    _teamDecisionDocId(decisionId) {
        const team = this.teamId || 'noteam';
        const scen = this.scenarioId || 'noscen';
        return `${team}__${scen}__${decisionId}`;
    }

    /**
     * Has this device's student declined or withdrawn from the research
     * (js/guest-mode.js, which every page with a decision loads)?
     */
    _researchWithdrawn() {
        try {
            return !!(typeof window !== 'undefined' && typeof window.MARSVET_isGuestMode === 'function'
                && window.MARSVET_isGuestMode());
        } catch (e) {
            return false;
        }
    }

    _publishSuggestion(optionId) {
        const db = this._getDb();
        if (!db || !this.teamId || !this.currentDecision || !this.currentRole) return;
        const suggestions = {};
        suggestions[this.currentRole] = String(optionId);
        try {
            db.collection('teamDecisions').doc(this._teamDecisionDocId(this.currentDecision.id)).set({
                teamId: String(this.teamId),
                scenarioId: String(this.scenarioId || ''),
                locationIndex: this.locationIndex || 0,
                decisionId: String(this.currentDecision.id),
                suggestions: suggestions,
                updatedAt: Date.now()
            }, { merge: true }).catch(() => {});
        } catch (e) { /* offline / no db — non-fatal */ }
    }

    /**
     * Write the team's official answer unless one is there already, in one
     * transaction that also reads the lesson and the student's role:
     *   { written: true }        this device's answer is the team's;
     *   { taken: true, data }    the record holds an answer (another tab or device);
     *   { stopped: state }       the lesson is locked or ended, or the page closed:
     *                            nothing is sent;
     *   { roleMoved: true }      the role claim no longer gives the student the
     *                            page's role: nothing is sent;
     *   { local: true }          no record to use (solo practice, no database);
     *   { written: false }       the record refuses this device for another reason.
     * While the record cannot be reached (offline, contention) the answer
     * waits and is tried again, with `opts.onWait` told once (with `true` at
     * the database's daily limit, also after a lost connection): a refused or
     * failed commit is never taken for "no answer there" (Codex QA on cbcdaba).
     * @private
     */
    _claimOfficialAnswer(option, opts = {}) {
        const db = this._getDb();
        const decision = opts.decision || this.currentDecision;
        if (!db || !this.teamId || !decision || typeof db.runTransaction !== 'function') {
            return Promise.resolve({ local: true });
        }
        const decisionId = String(decision.id);
        const payload = {
            teamId: String(this.teamId),
            scenarioId: String(this.scenarioId || ''),
            locationIndex: (typeof opts.locationIndex === 'number') ? opts.locationIndex : (this.locationIndex || 0),
            decisionId,
            optionId: String(option.id),
            submittedByRole: String(this.currentRole || 'recorder'),
            // The Confirm's time: a page opened after it knows its own answer by it.
            updatedAt: opts.confirmedAt || Date.now()
        };
        let ref;
        try { ref = db.collection('teamDecisions').doc(this._teamDecisionDocId(decisionId)); } catch (e) { return Promise.resolve({ local: true }); }
        const lesson = DecisionSystem._liveLessonRef(db);
        const claimRec = DecisionSystem._roleClaimRef(db);
        const myRole = this.currentRole || null;
        // Sent, and the reply got lost: the next attempt finds this very
        // answer in the record, and it is this phone's, not another's. So it
        // is for a resumed answer: the page may have been left between the
        // two, and the team's answer then stood without its decision_made.
        let sent = opts.resumed === true;
        const own = (d) => sent && !!d && d.optionId === payload.optionId
            && d.submittedByRole === payload.submittedByRole && d.updatedAt === payload.updatedAt;
        const answerIn = (d) => (d && d.optionId && (!d.decisionId || d.decisionId === decisionId))
            ? (own(d) ? { written: true } : { taken: true, data: Object.assign({}, d, { decisionId }) }) : null;
        const attempt = () => db.runTransaction(async (t) => {
            if (sent) {
                const mine = await t.get(ref);
                if (mine && mine.exists && own(mine.data())) return { written: true };
            }
            if (lesson) {
                const ls = await t.get(lesson);
                const ld = (ls && ls.exists) ? (ls.data() || {}) : {};
                const state = ld.state || null;
                if (state === 'locked' || state === 'ended') return { stopped: state };
                // A pause the page had not seen when the Recorder confirmed
                // (offline through a Lock, or through a Lock and its Unlock):
                // the class was stopped, so nothing is sent; the Recorder
                // answers again (Codex QA on ff5ef7b).
                if (typeof opts.pausesSeen === 'number' && (Number(ld.pausedCount) || 0) > opts.pausesSeen) {
                    return { stopped: 'paused-meanwhile' };
                }
            }
            if (claimRec && myRole) {
                const rs = await t.get(claimRec.ref);
                const roles = ((rs && rs.exists && rs.data()) || {}).roles || {};
                if (DecisionSystem._roleMovedAway(roles, claimRec.studentId, myRole)) return { roleMoved: true };
            }
            const snap = await t.get(ref);
            const there = answerIn((snap && snap.exists) ? (snap.data() || {}) : null);
            if (there) return there;
            // A station can change writer without changing anyone's class role.
            if (lesson && myRole) {
                const seat = window.MARSVET_RecorderSeat;
                const seats = seat && await t.get(db.collection('teamSeats')
                    .doc(seat.docId(payload.teamId, payload.scenarioId, seat.lessonId())));
                const holder = seats && seats.exists && seats.data().seats?.[payload.locationIndex]?.role;
                if (holder && this._heldRoles().indexOf(holder) === -1) return { stopped: 'seat' };
            }
            sent = true;
            t.set(ref, payload, { merge: true });
            return { written: true };
        });
        const reread = () => ref.get()
            .then((snap) => answerIn((snap && snap.exists) ? (snap.data() || {}) : null))
            .catch(() => null);
        return (async () => {
            let denied = 0;
            let told = false;
            for (let tries = 0; ; tries++) {
                let atLimit = false;
                if (window.MARSVET_SESSION_OVER === true) return { stopped: 'closed' };
                try {
                    return await attempt();
                } catch (e) {
                    // The other tab's answer may have landed between this
                    // transaction's read and its commit: the rules then refuse
                    // the commit (keepsTeamAnswer), which a transaction does
                    // not retry. Ask the record again.
                    const seen = await reread();
                    if (seen) return seen;
                    if (e && e.code === 'permission-denied' && ++denied >= 3) {
                        return lesson ? { stopped: 'denied' } : { written: false };
                    }
                    // The database's daily limit for writes: every try reads
                    // about 65 documents, and one try after another used up
                    // the limit for reads too.
                    atLimit = !!(e && e.code === 'resource-exhausted');
                    if ((!told || (atLimit && told !== 'limit')) && typeof opts.onWait === 'function') {
                        told = atLimit ? 'limit' : 'wait';
                        try { opts.onWait(atLimit); } catch (_) { /* the wait goes on */ }
                    }
                }
                await new Promise((resolve) => setTimeout(resolve, atLimit ? 120000 : Math.min(3000, 250 * Math.pow(2, tries))));
            }
        })();
    }

    /** The line of a team answer that waits for the record: no connection, or the database's limit for the day. @private */
    _waitingWords(atLimit) {
        return atLimit ? this._t('decision.waitingForLimit',
            "The app has reached its limit for now. The team's answer is sent if it works again during the lesson. Tell your teacher.",
            'Η εφαρμογή έφτασε το όριό της για την ώρα. Η απάντηση της ομάδας θα σταλεί αν ξαναλειτουργήσει μέσα στο μάθημα. Πες το στον εκπαιδευτικό σου.')
            : this._t('decision.waitingForConnection',
                "No connection. The team's answer is sent when you are back online.",
                'Χωρίς σύνδεση. Η απάντηση της ομάδας θα σταλεί μόλις επανέλθει η σύνδεση.');
    }

    /**
     * The running lesson's classSessions document, while its clock runs (the
     * same reading as ar-session-guard): null outside a lesson (practice,
     * revision, a guest), so nothing waits on a lesson there is not.
     * @private
     */
    static _liveLessonRef(db) {
        try {
            const cache = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (!cache || typeof cache.endMs !== 'number' || !(cache.endMs > Date.now())) return null;
            const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            const id = (link && link.sessionId) || cache.sessionId || null;
            return id ? db.collection('classSessions').doc(String(id)) : null;
        } catch (e) { return null; }
    }

    /**
     * The teacher's pauses this device has seen in the running lesson: the
     * AR page's own follow of the lesson (ar-session-guard) or the app's
     * lesson cache, whichever saw more. Lock counts them (pausedCount).
     * @private
     */
    static _lessonPausesSeen() {
        let seen = 0;
        try { seen = Math.max(seen, Number(window.MARSVET_LESSON_PAUSES) || 0); } catch (e) { /* none seen here */ }
        try {
            const cache = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            seen = Math.max(seen, Number(cache && cache.pausedCount) || 0);
        } catch (e) { /* none cached */ }
        return seen;
    }

    /**
     * The weekly role claim record the app named (marsvet-role-claim), with
     * every id this device knows the student by (the id the app claims under,
     * and its final and provisional ids), or null. Only to stop a page whose
     * role has moved; who may submit is still the seat's (_canSubmit).
     * @private
     */
    static _roleClaimRef(db) {
        try {
            // A class lesson only, while its clock runs (as _liveLessonRef);
            // never the demo, whose pages open any role from the address.
            try { if (sessionStorage.getItem('marsvet-demo-mode') === '1') return null; } catch (e) { /* none */ }
            const cache = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (!cache || typeof cache.endMs !== 'number' || !(cache.endMs > Date.now())) return null;
            const c = JSON.parse(localStorage.getItem('marsvet-role-claim') || 'null');
            if (!c || !c.docId || !c.studentId) return null;
            const ids = [String(c.studentId)];
            try {
                const P = window.PseudonymisedIds;
                const prov = P && typeof P.ownProvisionalFor === 'function' ? P.ownProvisionalFor(ids[0]) : null;
                if (prov) ids.push(prov);
                const m = P && typeof P._getStoredMappings === 'function' ? P._getStoredMappings() : null;
                if (m && m.reservedStudentId && ids.indexOf(m.reservedStudentId) === -1) ids.push(String(m.reservedStudentId));
            } catch (e) { /* the id the app claims under */ }
            return { ref: db.collection('roleRotationHistory').doc(String(c.docId)), studentId: ids };
        } catch (e) { return null; }
    }

    /**
     * Does the claim record take `role` from the student (`me`: an id, or the
     * ids the device knows them by)? It does when it holds them in another
     * role, or gives the role to someone else. A record without the student's
     * claim does not (a re-read at a week's confirmation).
     * @private
     */
    static _roleMovedAway(roles, me, role) {
        const mine = Array.isArray(me) ? me.filter(Boolean) : (me ? [me] : []);
        if (!roles || !mine.length || !role) return false;
        let held = null;
        Object.keys(roles).forEach((r) => { if (mine.indexOf(roles[r]) !== -1) held = r; });
        if (held && held !== role) return true;
        return !!roles[role] && mine.indexOf(roles[role]) === -1;
    }

    _publishOfficialAnswer(option) {
        const db = this._getDb();
        if (!db || !this.teamId || !this.currentDecision) return;
        try {
            db.collection('teamDecisions').doc(this._teamDecisionDocId(this.currentDecision.id)).set({
                teamId: String(this.teamId),
                scenarioId: String(this.scenarioId || ''),
                locationIndex: this.locationIndex || 0,
                decisionId: String(this.currentDecision.id),
                optionId: String(option.id),
                submittedByRole: String(this.currentRole || 'recorder'),
                updatedAt: Date.now()
            }, { merge: true }).catch(() => {});
        } catch (e) { /* offline / no db — non-fatal */ }
    }

    _subscribeTeamDecision(decisionId) {
        this._unsubscribeTeamDecision();
        const db = this._getDb();
        if (!db || !this.teamId) return;
        try {
            this._teamDecisionUnsub = db.collection('teamDecisions').doc(this._teamDecisionDocId(decisionId))
                .onSnapshot(
                    (snap) => {
                        const data = (snap && snap.exists) ? (snap.data() || {}) : null;
                        if (!data || data.decisionId !== decisionId) return;
                        // Consensus uses the suggestions seen at Confirm.
                        if (!this.answerSelected && data.suggestions && typeof data.suggestions === 'object') {
                            this._remoteSuggestions = data.suggestions;
                            Object.keys(data.suggestions).forEach((role) => {
                                if (role !== this.currentRole) {
                                    this.currentVotes[role] = data.suggestions[role];
                                }
                            });
                            this._renderSuggestionSummary();
                            // DISCUSS HOLD: every teammate has weighed in —
                            // no reason to keep the submitter waiting out the
                            // clock. Stop the timer and unlock the options.
                            if (this._discussHoldActive() && this._allSuggestionsIn()) {
                                this.stopTimer();
                                // No "Time to decide!": the card shows no
                                // clock (updateTimerDisplay).
                                this.updateTimerDisplay();
                                this._liftDiscussHold();
                            }
                        }
                        if (data.optionId) this._applyRemoteAnswer(data);
                    },
                    () => { /* listener error — the local flow keeps working */ }
                );
        } catch (e) { /* no db — the quiz stays local-only */ }
    }

    _unsubscribeTeamDecision() {
        if (typeof this._teamDecisionUnsub === 'function') {
            try { this._teamDecisionUnsub(); } catch (e) {}
        }
        this._teamDecisionUnsub = null;
    }

    /**
     * How long the Recorder may stay away (no check-in at the
     * station) before the Recorder's seat passes to a teammate
     * (js/recorder-seat.js), instead of a link letting a teammate
     * submit the answer themselves.
     *
     * THE AUTHORITATIVE VALUE FOR BOTH SURFACES. It lives here rather than in
     * app.js because scene-viewer.html — the page decisions actually happen on
     * — loads decision-system.js and does NOT load app.js. app.js reads it back
     * off DecisionSystem, and a test asserts app.js carries no second literal, so
     * the writing gate and the decision gate cannot drift apart.
     *
     * TUNABLE ASSUMPTION, and pedagogical rather than technical: it trades "a
     * teammate submits while the Recorder is still reading" against "the team
     * loses the decision activity because a phone died".
     */
    static get RECORDER_QUIET_MS() { return 90 * 1000; }

    /**
     * The discuss window the next decision on the device should use.
     *
     * The class's teacher may set it in the hub (Settings, "Deliberation time
     * before group decisions", 10 to 60 seconds). It reaches the AR page through
     * localStorage because scene-viewer.html does not run app.js: app.js
     * caches the matched class's value as `marsvet-deliberation-seconds` when
     * the class record arrives (_applyClassSettings), the same way the week
     * reaches the AR page. Every teammate's device resolves the same
     * class record, so their clocks agree. Missing, unreadable, non-integer
     * or out-of-range is the 30-second default, so stale or hand-edited
     * storage can never produce a 0 s or 999 s hold.
     *
     * A device that carries a research arm always gets the 30 seconds: the
     * window is part of the study's timed manipulation, so the class setting
     * yields to the arm exactly as the class's Information setting does
     * (app.js _sharedInformation, scene-viewer.html visibilityCondition).
     * The resolver is the authority on every page, whatever the cache holds: a value
     * cached before the class was pinned, or before the team got its arm,
     * never reaches a research student.
     */
    static resolveDiscussionWindowSeconds() {
        if (DecisionSystem._deviceResearchArm()) return DISCUSSION_WINDOW_SECONDS;
        let raw = null;
        try { raw = localStorage.getItem('marsvet-deliberation-seconds'); } catch (e) { raw = null; }
        if (raw == null || !/^\d+$/.test(String(raw))) return DISCUSSION_WINDOW_SECONDS;
        const n = parseInt(raw, 10);
        return (n >= DISCUSSION_WINDOW_MIN_SECONDS && n <= DISCUSSION_WINDOW_MAX_SECONDS)
            ? n : DISCUSSION_WINDOW_SECONDS;
    }

    /**
     * The research arm the device carries (any AR_* or PAPER_* value), or
     * null. ConditionSystem's in-memory arm first, then the copy it persists
     * as marsvet-condition, which is what scene-viewer.html's stored-arm
     * reconcile reads too: ConditionSystem can still be uninitialised when a
     * page asks. Reads only; never sets or changes a condition.
     */
    static _deviceResearchArm() {
        const isArm = (c) => typeof c === 'string' && /^(AR|PAPER)_/.test(c);
        try {
            const cs = window.ConditionSystem;
            const live = (cs && typeof cs.getCondition === 'function') ? cs.getCondition() : null;
            if (isArm(live)) return live;
        } catch (e) { /* no ConditionSystem here — the stored copy decides */ }
        try {
            const stored = JSON.parse(localStorage.getItem('marsvet-condition') || 'null');
            if (stored && isArm(stored.condition)) return stored.condition;
        } catch (e) { /* unreadable or corrupt — no arm */ }
        return null;
    }

    // A teammate (normally the Recorder) logged the official team answer:
    // mirror it on the local device — stop the timer, lock + highlight the chosen
    // option, show the feedback, and record it in decisionHistory so the
    // Decide button state / areAllDecisionsComplete() agree on every device.
    _applyRemoteAnswer(data) {
        if (this.answerSelected) return;   // the local device answered (it is the submitter) or already mirrored
        if (!this.currentDecision || this.currentDecision.id !== data.decisionId) return;
        const option = (this.currentDecision.options || []).find(o => o.id === data.optionId);
        if (!option) return;

        this.answerSelected = true;
        this.stopTimer();

        // If the local device had a confirm dialog open (a would-be second
        // submitter — e.g. the fallback unlock), cancel it: the team's answer
        // is already decided, and selectOption re-checks answerSelected after
        // its await so it can never complete a second official submission.
        if (this._dismissActiveConfirm) {
            try { this._dismissActiveConfirm(); } catch (e) {}
            this._dismissActiveConfirm = null;
        }

        if (this.optionsElement) {
            this.optionsElement.querySelectorAll('.decision-option').forEach(btn => {
                btn.disabled = true;
                btn.style.pointerEvents = 'none';
                btn.onclick = null;
                btn.classList.remove('selected');
                btn.removeAttribute('aria-current');
                btn.style.opacity = '0.6';
                if (btn.dataset && btn.dataset.optionId === String(option.id)) {
                    btn.classList.add('selected');
                    btn.setAttribute('aria-current', 'true');
                    btn.style.opacity = '1';
                }
            });
        }

        const submittedByRole = data.submittedByRole || 'recorder';
        this._answerNote = () => submittedByRole === 'recorder'
            ? this._t('decision.answeredByRecorder', 'Answered by your Recorder.', 'Απάντησε ο Καταγραφέας της ομάδας σου.')
            : this._t('decision.answeredByTeam', 'Answered by your team.', 'Απάντησε η ομάδα σου.');
        this._finalizeGateNote(this._answerNote());

        this.showFeedback(option);
        this._noteDemoRecorderConfirmed(data, option);

        const lastEntry = this.decisionHistory[this.decisionHistory.length - 1];
        if (lastEntry && lastEntry.decisionId === this.currentDecision.id) {
            lastEntry.selectedOption = option.id;
            lastEntry.points = option.points;
            lastEntry.isOptimal = option.isOptimal;
            lastEntry.decidedAt = Date.now();
            lastEntry.timeToDecide = lastEntry.decidedAt - lastEntry.triggered;
            lastEntry.submittedByRole = submittedByRole;
            lastEntry.remote = true;
        }

        this._unsubscribeTeamDecision();

        // remote:true marks the mirrored copies so downstream listeners and the
        // research export can de-duplicate to ONE official answer per team.
        window.dispatchEvent(new CustomEvent('decision-made', {
            detail: {
                decision: this.currentDecision,
                option,
                points: option.points,
                isOptimal: option.isOptimal,
                remote: true,
                submittedByRole
            }
        }));
    }

    /**
     * The open demo's simulated Recorder (js/demo-mode.js) answered with the
     * visitor's own suggestion: the status says so in so many words, so the
     * visitor knows why the answer came in and that it was theirs, instead of
     * "Answered by your Recorder." Only when the record says the simulation
     * wrote it, the demo flag is set, and the option is the one the visitor
     * suggested. Real classes never get here past the first test.
     * @private
     */
    _noteDemoRecorderConfirmed(data, option) {
        if (!data || data.demoSimulated !== true || !option) return;
        if (typeof window === 'undefined' || window.MARSVET_DEMO_SIMULATED_TEAM !== true) return;
        if (this._suggestionSelection == null || String(this._suggestionSelection) !== String(option.id)) return;
        this._answerNote = () => this._t('decision.demoRecorderConfirmed',
            'Your Recorder (simulated in the demo) confirmed your suggestion: {opt}.',
            'Ο Καταγραφέας σου (εικονικός στη δοκιμή) επιβεβαίωσε την πρότασή σου: {opt}.')
            .replace('{opt}', this._optionLetter(option.id));
        this._finalizeGateNote(this._answerNote());
    }

    // ==========================================
    // RESEARCH ENHANCEMENT: Voting & Consensus Tracking
    // ==========================================

    /**
     * Record a vote from a team member
     * @param {string} role - The role casting the vote (navigator, narrator, recorder, critic)
     * @param {string} optionId - The option ID being voted for
     */
    recordVote(role, optionId) {
        if (!this.currentDecision) return false;

        // Start voting timer on first vote
        if (Object.keys(this.currentVotes).length === 0) {
            this.votingStartTime = Date.now();
        }

        const previousVote = this.currentVotes[role];
        this.currentVotes[role] = optionId;

        // Log vote event
        this.logVoteEvent(role, optionId, previousVote);

        // Check if consensus is reached
        const consensusResult = this.checkConsensus();

        // Emit vote event for UI updates
        window.dispatchEvent(new CustomEvent('decision-vote-recorded', {
            detail: {
                decision: this.currentDecision,
                role,
                optionId,
                previousVote,
                currentVotes: { ...this.currentVotes },
                consensusResult
            }
        }));

        return consensusResult;
    }

    /**
     * Check if consensus has been reached
     * @returns {Object} Consensus status with details
     */
    checkConsensus() {
        const votes = Object.values(this.currentVotes);
        const uniqueVotes = [...new Set(votes)];
        const totalVoters = Object.keys(this.currentVotes).length;

        const result = {
            isUnanimous: false,
            isMajority: false,
            consensusReached: false,
            winningOption: null,
            voteCounts: {},
            totalVotes: totalVoters,
            expectedVotes: this.teamSize,
            timeToConsensusMs: null,
            timeToConsensusSeconds: null,
            // P04 — surfaced rather than hidden: a tie has no honest winner.
            isTie: false,
            tiedOptions: []
        };

        // Count votes per option
        votes.forEach(vote => {
            result.voteCounts[vote] = (result.voteCounts[vote] || 0) + 1;
        });

        // Find winning option.
        //
        // P04 — `if (count > maxVotes)` let the FIRST option seen win a tie,
        // and object key order is insertion order, so a 2-2 split resolved on
        // whoever happened to vote first. dissenterRoles is then computed
        // against that arbitrary winner, so half the team was labelled
        // dissenters on the toss of a coin. Harmless while the bridge was
        // dead; a research variable the moment it is wired.
        //
        // Now: collect every option at the maximum, flag the tie so a
        // consumer can exclude it, and pick the winner deterministically by
        // sorting the tied ids — same input, same answer, regardless of the
        // order the votes arrived in.
        let maxVotes = 0;
        Object.values(result.voteCounts).forEach((count) => {
            if (count > maxVotes) maxVotes = count;
        });
        const topOptions = Object.entries(result.voteCounts)
            .filter(([, count]) => count === maxVotes)
            .map(([option]) => option)
            .sort();
        result.winningOption = topOptions.length > 0 ? topOptions[0] : null;
        result.isTie = maxVotes > 0 && topOptions.length > 1;
        result.tiedOptions = result.isTie ? topOptions : [];

        // Unanimity means EVERY expected voter voted, and all the same.
        //
        // The floor is not `Math.min(2, this.teamSize)`, a literal
        // 2 for every size the study uses: with teamSize 4, two agreeing votes
        // would set consensusReached HERE while the majority branch below
        // correctly refuses them (2 > 2 is false), so a 4-person team would record
        // consensus AND unanimity on a decision half of it never voted on.
        // 2-of-3 and 3-of-4 must not be labelled unanimous either.
        //
        // Math.max(2, …) rather than teamSize alone: _resolveTeamSize()'s last
        // fallback can hand back a 1-member roster, and a lone device must not
        // report unanimity on its own single vote.
        if (uniqueVotes.length === 1 && totalVoters >= Math.max(2, this.teamSize)) {
            result.isUnanimous = true;
            result.consensusReached = true;
        }

        // Majority = more than half of the EXPECTED voters agree, and at
        // least two people voted.
        //
        // The max(2, …) floor above exists because "a lone device must not
        // report unanimity on its own single vote"; the majority branch needs the
        // same floor. For every size from two up it is already correctly sized.
        // At teamSize 1 it would be `1 > 0.5`: the same lone device certifies
        // a majority on its own vote. teamSize 1 is not hypothetical.
        // TeamSize.forGating deliberately has
        // no lower clamp — a one-student roster must not become a gate that
        // waits for someone who is not on it — so presence of 1 reaches
        // _resolveTeamSize intact. The floor costs nothing at any real team size
        // (a dyad still needs both votes) and keeps team-size errors out of the
        // research record.
        if (totalVoters >= 2 && maxVotes > this.teamSize / 2) {
            result.isMajority = true;
            result.consensusReached = true;
        }

        // Calculate time to consensus (as of the Confirm, _clockAt)
        if (result.consensusReached && this.votingStartTime) {
            result.timeToConsensusMs = this._now() - this.votingStartTime;
            result.timeToConsensusSeconds = Math.round(result.timeToConsensusMs / 1000);
        }

        return result;
    }

    /**
     * Get the voting pattern for the current decision
     * @returns {Object} Detailed voting pattern
     */
    getVotingPattern(decidedOption = null) {
        if (!this.currentDecision) return null;

        const pattern = {
            decisionId: this.currentDecision.id,
            votes: { ...this.currentVotes },
            votingSequence: [], // Will be populated from event log
            consensusResult: this.checkConsensus(),
            dissenterRoles: [],
            discussionDurationSeconds: null
        };

        // Identify dissenters — against the answer the team actually
        // SUBMITTED, when the caller knows it.
        //
        // consensusResult.winningOption is only the vote PLURALITY, and
        // on the Recorder-gate path the two routinely differ: the Recorder
        // weighs the suggestions and decides, and their own pick is folded
        // into currentVotes by recordVote() an instant before getVotingPattern() runs.
        // So the Recorder can never truly dissent from the team's answer, and
        // comparing against the plurality would log them as its sole dissenter
        // (and on a tie invert the whole team). dissenterRoles is a
        // collaboration measure in the exported record; getting it backwards
        // is worse than not having it.
        const reference = decidedOption || pattern.consensusResult.winningOption;
        if (reference) {
            Object.entries(this.currentVotes).forEach(([role, vote]) => {
                if (vote !== reference) {
                    pattern.dissenterRoles.push(role);
                }
            });
        }

        // Calculate total discussion duration
        if (this.discussionStartTime) {
            pattern.discussionDurationSeconds = Math.round((this._now() - this.discussionStartTime) / 1000);
        }

        return pattern;
    }

    /**
     * The time the team's answer is measured at: the Recorder's Confirm
     * while the answer's own record is built (_clockAt), however long the
     * team's record took to take it (offline, a reload); now otherwise.
     * @private
     */
    _now() {
        return (typeof this._clockAt === 'number') ? this._clockAt : Date.now();
    }

    /**
     * Log vote event for analytics
     */
    logVoteEvent(role, optionId, previousVote) {
        if (window.LA && window.LA.logEvent) {
            window.LA.logEvent('decision_vote', {
                decisionId: this.currentDecision?.id,
                role,
                optionId,
                previousVote: previousVote ?? null,
                isVoteChange: previousVote !== undefined && previousVote !== optionId,
                currentVoteCount: Object.keys(this.currentVotes).length,
                teamSize: this.teamSize,
                locationIndex: this.locationIndex // so la-module's per-location filters include votes
            });
        }
    }

    /**
     * Clear votes for current decision
     */
    clearVotes() {
        this.currentVotes = {};
        this.votingStartTime = null;
    }

    /**
     * Enable/disable voting mode
     */
    setVotingMode(enabled) {
        this.votingEnabled = enabled;
    }

    /**
     * Get vote counts by option for display
     */
    getVoteCountsByOption() {
        const counts = {};
        if (this.currentDecision?.options) {
            this.currentDecision.options.forEach(opt => {
                counts[opt.id] = 0;
            });
        }

        Object.values(this.currentVotes).forEach(vote => {
            if (counts[vote] !== undefined) {
                counts[vote]++;
            }
        });

        return counts;
    }

    /**
     * Check if a role has voted
     */
    hasRoleVoted(role) {
        return this.currentVotes[role] !== undefined;
    }

    /**
     * Get all roles that haven't voted yet
     */
    getPendingVoters() {
        const allRoles = ['navigator', 'narrator', 'recorder', 'critic'];
        return allRoles.filter(role => !this.hasRoleVoted(role)).slice(0, this.teamSize);
    }

    // ==========================================
    // Scenario-data ingestion (normalisation)
    // ==========================================

    /**
     * Convert a scenario's authored `decisionPoints` into the internal shape the
     * renderer consumes. The authored data uses several historical schemas
     * across specialisations, so the normaliser folds them into one form:
     *   { id, locationId, question:{en,el}, reflection:bool,
     *     options:[ { id, text:{en,el}, npcResponse:{en,el}, points, isOptimal } ] }
     *
     * - Question text key varies: `question` | `prompt` | `title`(+`situation`/
     *   `description`). Option text key varies: `text` | `label`.
     * - Per-option feedback comes from the scenario's `feedbackByOptionId` map,
     *   falling back to the option's own `consequence`/`consequences`.
     * - A "best" answer is signalled by `correctAnswer` (point-level) OR
     *   `option.isOptimal`. When neither is present the decision is open-ended
     *   (`reflection: true`) — a deliberation, so no score is shown.
     */
    normalizeScenarioDecisionPoints(list) {
        const out = {};
        (list || []).forEach((dp, i) => {
            if (!dp || !Array.isArray(dp.options) || dp.options.length === 0) return;
            const id = dp.id || ('dp' + (i + 1));
            const hasCorrect = typeof dp.correctAnswer === 'string';
            const hasOptimalFlag = dp.options.some(o => o.isOptimal === true);
            const scored = hasCorrect || hasOptimalFlag;
            const fbMap = dp.feedbackByOptionId || {};

            const options = dp.options.map(opt => {
                const isOptimal = hasCorrect ? (opt.id === dp.correctAnswer)
                    : hasOptimalFlag ? (opt.isOptimal === true)
                    : false;
                const feedback = fbMap[opt.id] || opt.consequence || opt.consequences || { en: '', el: '' };
                return {
                    id: opt.id,
                    text: opt.text || opt.label || { en: '', el: '' },
                    npcResponse: feedback,
                    points: scored ? (isOptimal ? 10 : 0) : null,
                    isOptimal
                };
            });

            out[id] = {
                id,
                locationId: dp.location || null,
                question: this.buildQuestionText(dp),
                reflection: !scored,
                options
            };
        });
        return out;
    }

    /**
     * Resolve the prompt text for a decision across the authored schemas.
     *
     * The rule lives in js/decision-text.js because the printed classroom kit
     * (hub.html) has to reach the same sentence for the PAPER arm, and when it
     * kept its own copy it resolved only two of the four schemas — dropping
     * every decision point in weeks 3-6 from the paper materials. See that
     * file for the count and why a silent divergence here is a confound.
     */
    buildQuestionText(dp) {
        return window.MARSVET_DecisionText.build(dp);
    }

    /**
     * Get decisions for a specific location
     */
    getDecisionsForLocation(locationId) {
        return Object.values(this.decisionPoints).filter(dp => dp.locationId === locationId);
    }

    /**
     * Get the next unanswered decision point
     */
    getNextUnansweredDecision() {
        const answeredIds = this.decisionHistory
            .filter(entry => entry.selectedOption)
            .map(entry => entry.decisionId);

        const allDecisions = Object.values(this.decisionPoints);
        return allDecisions.find(dp => !answeredIds.includes(dp.id));
    }

    /**
     * Record that a decision was answered before this page loaded (by the
     * team on another device, or on this device before a reload), so that
     * station-by-station selection (scene-viewer.html) does not offer it as
     * still to make. Nothing is logged: the answer was logged when it was
     * made. Unknown ids and decisions already in the history are ignored.
     * @returns {boolean} whether an entry was added
     */
    markAnswered(decisionId, optionId) {
        const decision = this.decisionPoints[decisionId];
        if (!decision || this.isDecisionAnswered(decisionId)) return false;
        const option = (decision.options || []).find((o) => o && o.id === optionId) || null;
        this.decisionHistory.push({
            decisionId,
            selectedOption: option ? option.id : (optionId || 'answered'),
            points: option ? option.points : 0,
            isOptimal: option ? !!option.isOptimal : false,
            earlier: true,
        });
        return true;
    }

    /**
     * The team's answers already given in this scenario (the official answer
     * on each teamDecisions doc), marked answered here. Resolves to the number
     * marked; 0 without a team, a database or a readable record.
     */
    loadTeamAnswers() {
        const db = this._getDb();
        if (!db || !this.teamId || !this.scenarioId) return Promise.resolve(0);
        try {
            return db.collection('teamDecisions')
                .where('teamId', '==', String(this.teamId))
                .where('scenarioId', '==', String(this.scenarioId))
                .get()
                .then((snap) => {
                    let n = 0;
                    ((snap && snap.docs) || []).forEach((d) => {
                        const data = (d && typeof d.data === 'function' ? d.data() : null) || {};
                        if (data.decisionId && data.optionId && this.markAnswered(data.decisionId, data.optionId)) n += 1;
                    });
                    return n;
                })
                .catch(() => 0);
        } catch (e) {
            return Promise.resolve(0);
        }
    }

    /**
     * Check if a specific decision has been answered
     */
    isDecisionAnswered(decisionId) {
        return this.decisionHistory.some(
            entry => entry.decisionId === decisionId && entry.selectedOption
        );
    }

    /**
     * Check if ALL decisions have been answered
     */
    areAllDecisionsComplete() {
        const allDecisionIds = Object.keys(this.decisionPoints);
        const answeredIds = this.decisionHistory
            .filter(entry => entry.selectedOption)
            .map(entry => entry.decisionId);
        return allDecisionIds.every(id => answeredIds.includes(id));
    }
}

// A team answer waiting for the record from a lesson that is not running
// is never sent (_resumePendingAnswer): any page that loads drops it.
try {
    const waiting = JSON.parse(localStorage.getItem(DecisionSystem.PENDING_ANSWER_KEY) || 'null');
    if (waiting) {
        const live = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
        const running = live && typeof live.endMs === 'number' && live.endMs > Date.now() ? live.sessionId : null;
        if (!running || waiting.lesson !== running) localStorage.removeItem(DecisionSystem.PENDING_ANSWER_KEY);
    }
} catch (e) { /* nothing kept */ }

// Create global instance
window.decisionSystem = new DecisionSystem();

document.addEventListener('DOMContentLoaded', () => {
    window.decisionSystem.init();
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DecisionSystem;
}
