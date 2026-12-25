/**
 * MARS-VET NPC Dialogue System
 * Complete dialogues for HVAC Week 1 - 2 stations, and the guide character
 * for every scenario: trigger-keyed hints, role prompts and mood lines from
 * js/guide-lines.js (see the "guide character" section below).
 */

class DialogueSystem {
    constructor() {
        this.language = 'en';
        this.currentDialogue = null;
        this.dialogueHistory = [];
        this.isVisible = false;
        this.isTyping = false;
        this.typewriterSpeed = 25; // ms per character
        this.shownGreetings = {};  // Track which greetings have been shown

        // Avatar ID -> emoji mapping for the Characters panel cards and the
        // dialogue header portrait. The only definition of the mapping
        // (window.arAgentSystem.avatarEmojis is gone); without it, character portraits fall back to the raw
        // internal avatar ID string (e.g. "technician_female_senior").
        // Covers every avatar ID used in scenarios-data.js.
        this.avatarEmojis = {
            'technician_female_senior': '\u{1F469}\u{200D}\u{1F527}',
            'technician_male_senior':   '\u{1F468}\u{200D}\u{1F527}',
            'technician_male':          '\u{1F468}\u{200D}\u{1F527}',
            'technician_female':        '\u{1F469}\u{200D}\u{1F527}',
            'technician_female_junior':  '\u{1F469}\u{200D}\u{1F527}',
            'technician-senior-male':   '\u{1F468}\u{200D}\u{1F527}',
            'manager_male':             '\u{1F468}\u{200D}\u{1F4BC}',
            'manager_female':           '\u{1F469}\u{200D}\u{1F4BC}',
            'manager-construction-male': '\u{1F477}',
            'owner_female':             '\u{1F469}\u{200D}\u{1F4BC}',
            'professional_male':        '\u{1F468}\u{200D}\u{1F4BC}',
            'professional_female':      '\u{1F469}\u{200D}\u{1F4BC}',
            'worker_male':              '\u{1F477}\u{200D}\u{2642}\u{FE0F}',
            'worker_female':            '\u{1F477}\u{200D}\u{2640}\u{FE0F}',
            'customer_female':          '\u{1F469}',
            'customer-female-owner':    '\u{1F469}\u{200D}\u{1F4BC}',
            'dispatcher-male':          '\u{1F468}\u{200D}\u{1F4BB}',
            'inspector-female':         '\u{1F575}\u{FE0F}\u{200D}\u{2640}\u{FE0F}',
            'engineer-hvac-male':       '\u{1F468}\u{200D}\u{1F527}',
            'engineer-electrical-female': '\u{1F469}\u{200D}\u{1F527}',
            'director-technical-female': '\u{1F469}\u{200D}\u{1F4BC}',
            'hotel_manager_female':     '\u{1F469}\u{200D}\u{1F4BC}',
            'front_desk_male':          '\u{1F468}\u{200D}\u{1F4BB}',
            'guest_male_vip':           '\u{1F935}'
        };

        // Complete NPC data for HVAC Week 1
        this.npcs = {
            'maria': {
                id: 'maria',
                name: { en: 'Maria Papadopoulos', el: 'Μαρία Παπαδοπούλου' },
                role: { en: 'Senior HVAC Technician', el: 'Ανώτερη Τεχνικός HVAC' },
                avatar: 'technician_female_senior',
                personality: 'Patient mentor who guides through questions',
                dialogues: {
                    // ========== LOCATION 1: WALK-IN COOLER ==========
                    'walk_in_cooler': {
                        greeting: {
                            en: "Good morning! I'm Maria, the senior technician on today's check. We're at Athena's Kitchen restaurant - the manager reported the walk-in cooler isn't maintaining temperature properly. Before we open that door, tell me: what's the first thing you should always check when approaching any refrigeration unit?\n\nTap the Decide button below to answer!",
                            el: "Καλημέρα! Είμαι η Μαρία, η ανώτερη τεχνικός στον σημερινό έλεγχο. Είμαστε στο εστιατόριο Athena's Kitchen - ο διευθυντής ανέφερε ότι ο θάλαμος ψύξης δεν διατηρεί σωστά τη θερμοκρασία. Πριν ανοίξουμε την πόρτα, πείτε μου: ποιο είναι το πρώτο πράγμα που πρέπει πάντα να ελέγχετε όταν πλησιάζετε οποιαδήποτε μονάδα ψύξης;\n\nΠατήστε το κουμπί «Απόφαση» παρακάτω για να απαντήσετε!"
                        },
                        hints: [
                            {
                                trigger: 'inspection_start',
                                text: {
                                    en: "Look at the temperature display first. What does it show? Is it within the target range of 2-4°C?",
                                    el: "Κοιτάξτε πρώτα την ένδειξη θερμοκρασίας. Τι δείχνει; Είναι εντός του στόχου 2-4°C;"
                                }
                            },
                            {
                                trigger: 'temperature_high',
                                text: {
                                    en: "6°C is definitely too high - that's a food safety concern. Now look at the evaporator coils up there. What do you notice about their surface?",
                                    el: "6°C είναι σίγουρα πολύ υψηλό - αυτό είναι ανησυχία για την ασφάλεια τροφίμων. Τώρα κοιτάξτε τα πηνία του εξατμιστή εκεί πάνω. Τι παρατηρείτε στην επιφάνειά τους;"
                                }
                            },
                            {
                                trigger: 'ice_observed',
                                text: {
                                    en: "Good observation - that ice buildup is significant. Here's a puzzle for you: why would we have BOTH ice on the coils AND high temperature? What process would cause that combination?",
                                    el: "Καλή παρατήρηση - αυτή η συσσώρευση πάγου είναι σημαντική. Ιδού ένα παζλ για εσάς: γιατί θα είχαμε ΚΑΙ πάγο στα πηνία ΚΑΙ υψηλή θερμοκρασία; Ποια διαδικασία θα προκαλούσε αυτόν τον συνδυασμό;"
                                }
                            },
                            {
                                trigger: 'gasket_check',
                                text: {
                                    en: "Excellent thinking! Check the door seal carefully - run your hand along the edges. Feel any cold air escaping? Look at the bottom gasket especially...",
                                    el: "Εξαιρετική σκέψη! Ελέγξτε προσεκτικά το λάστιχο της πόρτας - περάστε το χέρι σας κατά μήκος των άκρων. Νιώθετε κρύο αέρα να διαφεύγει; Κοιτάξτε ιδιαίτερα το κάτω λάστιχο..."
                                }
                            },
                            {
                                trigger: 'diagnosis_ready',
                                text: {
                                    en: "Now you're thinking like a technician! The worn gasket allows warm, humid outside air to enter. That humidity freezes on the cold coils, and the ice blocks airflow, reducing cooling efficiency. Classic warm air infiltration symptoms.",
                                    el: "Τώρα σκέφτεστε σαν τεχνικός! Το φθαρμένο λάστιχο επιτρέπει στον θερμό, υγρό εξωτερικό αέρα να εισέρχεται. Αυτή η υγρασία παγώνει στα κρύα πηνία, και ο πάγος μπλοκάρει τη ροή αέρα, μειώνοντας την απόδοση ψύξης."
                                }
                            }
                        ],
                        feedback: {
                            correct_observation: {
                                en: "Good eye! That's exactly what we need to document. Always note specific measurements and observations - they tell the story of what's happening with the equipment.",
                                el: "Καλό μάτι! Αυτό ακριβώς πρέπει να τεκμηριώσουμε. Πάντα σημειώστε συγκεκριμένες μετρήσεις και παρατηρήσεις - λένε την ιστορία του τι συμβαίνει με τον εξοπλισμό."
                            },
                            needs_more_detail: {
                                en: "You're on the right track, but let's be more specific. In our service reports, we need exact numbers and clear descriptions. What exactly do you observe?",
                                el: "Είστε στο σωστό δρόμο, αλλά ας είμαστε πιο συγκεκριμένοι. Στις αναφορές μας χρειαζόμαστε ακριβείς αριθμούς και σαφείς περιγραφές. Τι ακριβώς παρατηρείτε;"
                            },
                            transition: {
                                en: "We've completed the interior inspection. Now let's check the outdoor condenser unit - it's the other half of the refrigeration cycle. Problems there could also be contributing to what we're seeing inside.",
                                el: "Ολοκληρώσαμε την εσωτερική επιθεώρηση. Τώρα ας ελέγξουμε την εξωτερική μονάδα συμπυκνωτή - είναι το άλλο μισό του κύκλου ψύξης. Προβλήματα εκεί θα μπορούσαν επίσης να συμβάλλουν σε αυτό που βλέπουμε μέσα."
                            }
                        }
                    },

                    // ========== LOCATION 2: CONDENSER UNIT ==========
                    'condenser_unit': {
                        greeting: {
                            en: "Here's the condenser unit - the outdoor component where the system releases the heat it collected from inside. This unit is 3 years old but should still be performing well. What's the first thing you notice about its condition?\n\nTap the Decide button below to answer!",
                            el: "Ιδού η μονάδα συμπυκνωτή - το εξωτερικό εξάρτημα όπου το σύστημα απελευθερώνει τη θερμότητα που συγκέντρωσε από μέσα. Αυτή η μονάδα είναι 3 ετών αλλά θα έπρεπε να αποδίδει καλά. Τι είναι το πρώτο που παρατηρείτε για την κατάστασή της;\n\nΠατήστε το κουμπί «Απόφαση» παρακάτω για να απαντήσετε!"
                        },
                        hints: [
                            {
                                trigger: 'condenser_inspection',
                                text: {
                                    en: "Look at the condenser coils through the grille. What colour should they be? And what colour are they now? That layer you see is reducing heat transfer efficiency.",
                                    el: "Κοιτάξτε τα πηνία συμπυκνωτή μέσα από τη σχάρα. Τι χρώμα θα έπρεπε να είναι; Και τι χρώμα είναι τώρα; Αυτό το στρώμα που βλέπετε μειώνει την απόδοση μεταφοράς θερμότητας."
                                }
                            },
                            {
                                trigger: 'coils_dirty',
                                text: {
                                    en: "Exactly - those coils are covered with dust, dirt, and debris. Now check the bottom of the unit. See those leaves? They're blocking airflow. What effect would reduced airflow have on the system?",
                                    el: "Ακριβώς - αυτά τα πηνία είναι καλυμμένα με σκόνη, βρωμιά και υπολείμματα. Τώρα ελέγξτε το κάτω μέρος της μονάδας. Βλέπετε αυτά τα φύλλα; Μπλοκάρουν τη ροή αέρα. Τι επίδραση θα είχε η μειωμένη ροή αέρα στο σύστημα;"
                                }
                            },
                            {
                                trigger: 'pressure_check',
                                text: {
                                    en: "Good question to ask! Let's check the pressure readings. The high-side shows 22 bar - normal is 16-18 bar. What does elevated high pressure tell us about the condenser's ability to reject heat?",
                                    el: "Καλή ερώτηση! Ας ελέγξουμε τις ενδείξεις πίεσης. Η υψηλή πλευρά δείχνει 22 bar - το κανονικό είναι 16-18 bar. Τι μας λέει η αυξημένη υψηλή πίεση για την ικανότητα του συμπυκνωτή να απορρίπτει θερμότητα;"
                                }
                            },
                            {
                                trigger: 'compressor_sound',
                                text: {
                                    en: "Listen to that compressor - hear how it's working harder than normal? That labored sound is because it's fighting against the high head pressure. Long-term, this stress could lead to compressor failure.",
                                    el: "Ακούστε αυτόν τον συμπιεστή - ακούτε πώς δουλεύει σκληρότερα από το κανονικό; Αυτός ο βεβαρημένος ήχος είναι επειδή παλεύει ενάντια στην υψηλή πίεση. Μακροπρόθεσμα, αυτή η καταπόνηση θα μπορούσε να οδηγήσει σε βλάβη συμπιεστή."
                                }
                            },
                            {
                                trigger: 'cleaning_needed',
                                text: {
                                    en: "The diagnosis is clear: dirty condenser coils are causing reduced heat rejection, leading to high head pressure and making the compressor work overtime. Combined with the gasket issue inside, we have a double problem. Time to clean these coils!",
                                    el: "Η διάγνωση είναι σαφής: βρώμικα πηνία συμπυκνωτή προκαλούν μειωμένη απόρριψη θερμότητας, οδηγώντας σε υψηλή πίεση και κάνοντας τον συμπιεστή να δουλεύει υπερωρίες. Σε συνδυασμό με το πρόβλημα λάστιχου μέσα, έχουμε διπλό πρόβλημα."
                                }
                            }
                        ],
                        feedback: {
                            correct_observation: {
                                en: "Excellent observation! You're connecting the symptoms to their causes. This is what separates a good technician from a great one.",
                                el: "Εξαιρετική παρατήρηση! Συνδέετε τα συμπτώματα με τις αιτίες τους. Αυτό είναι που ξεχωρίζει έναν καλό τεχνικό από έναν εξαιρετικό."
                            },
                            transition: {
                                en: "I've cleaned the condenser coils and cleared the debris. The pressure is already coming down. Let's head to the office to complete our service documentation and discuss a maintenance plan with the owner.",
                                el: "Καθάρισα τα πηνία συμπυκνωτή και απομάκρυνα τα υπολείμματα. Η πίεση ήδη πέφτει. Ας πάμε στο γραφείο για να ολοκληρώσουμε την τεκμηρίωση και να συζητήσουμε ένα πρόγραμμα συντήρησης με την ιδιοκτήτρια."
                            }
                        }
                    },

                    // (Removed) authored per-role perspective prompts and
                    // timeline reactions. Nothing ever called the three methods
                    // that read them, and they were held back while a cohort
                    // was mid-study. The role prompts the manuscript describes
                    // now ship for every scenario from js/guide-lines.js
                    // (showRolePrompt below), with the hints and the mood
                    // lines; the per-NPC copies here stay deleted.


                },
                // ========== MOOD-MODIFIED DIALOGUE (Living Story) ==========
                // The fallback voice when the page has given no guide
                // context; a scenario's own character speaks from
                // js/guide-lines.js (showCollaborationFeedback).
                moodDialogue: {
                    encouraging: {
                        prefix: {
                            en: "Maria smiles warmly. ",
                            el: "Η Μαρία χαμογελά ζεστά. "
                        },
                        hints: [
                            {
                                en: "Excellent teamwork! Each of you is contributing important details.",
                                el: "Εξαιρετική ομαδική εργασία! Κάθε ένας από εσάς συνεισφέρει σημαντικές λεπτομέρειες."
                            },
                            {
                                en: "I can see you're really listening to each other. That's how professionals work.",
                                el: "Βλέπω ότι πραγματικά ακούτε ο ένας τον άλλον. Έτσι δουλεύουν οι επαγγελματίες."
                            },
                            {
                                en: "Great progress — keep sharing your observations with the team.",
                                el: "Εξαιρετική πρόοδος — συνεχίστε να μοιράζεστε τις παρατηρήσεις σας με την ομάδα."
                            }
                        ]
                    },
                    neutral: {
                        prefix: {
                            en: "Maria says, ",
                            el: "Η Μαρία λέει, "
                        },
                        hints: [
                            {
                                en: "Remember, each of you has seen a different part of this situation. Sharing helps everyone.",
                                el: "Θυμηθείτε, κάθε ένας από εσάς έχει δει ένα διαφορετικό μέρος αυτής της κατάστασης. Η ανταλλαγή βοηθά όλους."
                            },
                            {
                                en: "Take a moment to discuss what you've each observed so far.",
                                el: "Αφιερώστε λίγο χρόνο για να συζητήσετε τι έχει παρατηρήσει ο καθένας μέχρι στιγμής."
                            }
                        ]
                    },
                    concerned: {
                        prefix: {
                            en: "Maria looks around the group with a hint of concern. ",
                            el: "Η Μαρία κοιτάζει γύρω στην ομάδα με μια νότα ανησυχίας. "
                        },
                        hints: [
                            {
                                en: "I notice some of you haven't had a chance to share yet. Every perspective matters in a real service call.",
                                el: "Παρατηρώ ότι κάποιοι από εσάς δεν είχαν ευκαιρία να μοιραστούν ακόμα. Κάθε οπτική γωνία μετράει σε μια πραγματική κλήση σέρβις."
                            },
                            {
                                en: "In the field, a missed detail can mean the difference between a correct diagnosis and a return visit. Make sure everyone contributes.",
                                el: "Στο πεδίο, μια χαμένη λεπτομέρεια μπορεί να σημαίνει τη διαφορά μεταξύ σωστής διάγνωσης και επιστροφής. Βεβαιωθείτε ότι συνεισφέρουν όλοι."
                            }
                        ]
                    },
                    worried: {
                        prefix: {
                            en: "Maria steps forward, looking serious. ",
                            el: "Η Μαρία κάνει ένα βήμα μπροστά, φαίνεται σοβαρή. "
                        },
                        hints: [
                            {
                                en: "Team, we need to work together here. On a real job site, poor communication leads to misdiagnosis and wasted time. Let's hear from everyone — now.",
                                el: "Ομάδα, πρέπει να συνεργαστούμε εδώ. Σε πραγματικό χώρο εργασίας, η κακή επικοινωνία οδηγεί σε λάθος διάγνωση και χαμένο χρόνο. Ας ακούσουμε από όλους — τώρα."
                            },
                            {
                                en: "I'm concerned that not everyone is participating. In a professional setting, every team member's input is critical for safety and quality.",
                                el: "Ανησυχώ ότι δεν συμμετέχουν όλοι. Σε επαγγελματικό πλαίσιο, η συμβολή κάθε μέλους της ομάδας είναι κρίσιμη για την ασφάλεια και την ποιότητα."
                            }
                        ]
                    }
                }
            },
            // Additional NPCs for Week 1
            'nikos': {
                id: 'nikos',
                name: { en: 'Nikos Stavros', el: 'Νίκος Σταύρου' },
                role: { en: 'Restaurant Manager', el: 'Διευθυντής Εστιατορίου' },
                avatar: 'manager_male',
                dialogues: {
                    'walk_in_cooler': {
                        greeting: {
                            en: "Thanks for coming so quickly! We noticed the cooler running constantly and some food getting warmer than it should. How long will this take? We have lunch service starting at noon.",
                            el: "Ευχαριστώ που ήρθατε τόσο γρήγορα! Παρατηρήσαμε το ψυγείο να λειτουργεί συνεχώς και κάποια τρόφιμα να ζεσταίνονται. Πόσο θα διαρκέσει; Έχουμε μεσημεριανό γεύμα να αρχίσει στις 12."
                        }
                    },
                    // (Removed) authored per-role perspective prompts and
                    // timeline reactions; see the note in Maria's block.

                },
                // ========== MOOD-MODIFIED DIALOGUE (Living Story) ==========
                moodDialogue: {
                    encouraging: {
                        prefix: {
                            en: "Nikos nods approvingly. ",
                            el: "Ο Νίκος κουνά εγκριτικά το κεφάλι. "
                        },
                        hints: [
                            {
                                en: "This is great — your team is working well together. I wish my staff communicated this clearly!",
                                el: "Αυτό είναι υπέροχο — η ομάδα σας δουλεύει καλά μαζί. Μακάρι το προσωπικό μου να επικοινωνούσε τόσο καθαρά!"
                            },
                            {
                                en: "I can see you're all contributing. That gives me confidence you'll sort this out.",
                                el: "Βλέπω ότι συνεισφέρετε όλοι. Αυτό μου δίνει εμπιστοσύνη ότι θα τα καταφέρετε."
                            }
                        ]
                    },
                    neutral: {
                        prefix: {
                            en: "Nikos says, ",
                            el: "Ο Νίκος λέει, "
                        },
                        hints: [
                            {
                                en: "Make sure everyone shares what they know. I'm counting on your team to figure this out.",
                                el: "Βεβαιωθείτε ότι όλοι μοιράζονται αυτό που ξέρουν. Βασίζομαι στην ομάδα σας να το λύσει."
                            },
                            {
                                en: "Take your time, but remember — lunch service is approaching.",
                                el: "Πάρτε τον χρόνο σας, αλλά θυμηθείτε — το μεσημεριανό γεύμα πλησιάζει."
                            }
                        ]
                    },
                    concerned: {
                        prefix: {
                            en: "Nikos crosses his arms impatiently. ",
                            el: "Ο Νίκος σταυρώνει τα χέρια ανυπόμονα. "
                        },
                        hints: [
                            {
                                en: "Not everyone seems to be participating equally. In my restaurant, we can't afford to miss anyone's observations.",
                                el: "Δεν φαίνεται ότι συμμετέχουν όλοι εξίσου. Στο εστιατόριό μου, δεν μπορούμε να αγνοήσουμε τις παρατηρήσεις κανενός."
                            },
                            {
                                en: "I need your whole team involved. A partial diagnosis could cost me another emergency call.",
                                el: "Χρειάζομαι ολόκληρη την ομάδα σας εμπλεκόμενη. Μια μερική διάγνωση μπορεί να μου κοστίσει μια ακόμα έκτακτη κλήση."
                            }
                        ]
                    },
                    worried: {
                        prefix: {
                            en: "Nikos steps in, visibly frustrated. ",
                            el: "Ο Νίκος παρεμβαίνει, ορατά απογοητευμένος. "
                        },
                        hints: [
                            {
                                en: "Folks, I'm losing confidence here. If your team can't communicate effectively, how can I trust the diagnosis? Everyone needs to speak up — now.",
                                el: "Παιδιά, χάνω την εμπιστοσύνη μου εδώ. Αν η ομάδα σας δεν μπορεί να επικοινωνήσει αποτελεσματικά, πώς μπορώ να εμπιστευτώ τη διάγνωση; Όλοι πρέπει να μιλήσουν — τώρα."
                            },
                            {
                                en: "This isn't working. I've got food safety at risk and your team isn't coordinating. Let's stop and regroup.",
                                el: "Αυτό δεν λειτουργεί. Έχω την ασφάλεια τροφίμων σε κίνδυνο και η ομάδα σας δεν συντονίζεται. Ας σταματήσουμε και ας ανασυνταχθούμε."
                            }
                        ]
                    }
                }
            },
            'elena': {
                id: 'elena',
                name: { en: 'Elena Dimitriou', el: 'Έλενα Δημητρίου' },
                role: { en: 'Restaurant Owner', el: 'Ιδιοκτήτρια Εστιατορίου' },
                avatar: 'owner_female',
                dialogues: {
                    'condenser_unit': {
                        greeting: {
                            en: "I want to understand what you found and what it means for my business. Also, how can we prevent these problems from happening again? I can't afford emergency repairs during summer tourist season.",
                            el: "Θέλω να καταλάβω τι βρήκατε και τι σημαίνει για την επιχείρησή μου. Επίσης, πώς μπορούμε να αποτρέψουμε αυτά τα προβλήματα από το να συμβούν ξανά; Δεν έχω την οικονομική δυνατότητα για έκτακτες επισκευές κατά τη θερινή τουριστική σεζόν."
                        }
                    }
                }
            }
        };

        // Default NPC
        this.currentNPC = this.npcs['maria'];
        this.currentLocation = null;

        // DOM elements
        this.container = null;
        this.textElement = null;
        this.optionsElement = null;
        this.avatarElement = null;
        this.nameElement = null;
        this.roleElement = null;

        // Typewriter state (full message + options, so a tap can skip
        // the animation and show the complete text immediately)
        this._typingTimeoutId = null;
        this._optionsTimeoutId = null;
        this._fullText = null;
        this._pendingOptions = null;

        // The guide character (js/guide-lines.js): where the student is
        // (setGuideContext), the lines already shown, the mood level last
        // voiced, and the one bubble on screen.
        this._guide = null;
        this._guideShown = {};
        this._guideLevel = null;
        this._guideMoodIdx = {};
        this._guideBubble = null;
        this._guideHideTimer = null;
        this._guideRoleTimer = null;
        this._guideHeader = null;     // the speaker an intervention put in the panel header

        // Bind methods
        this.show = this.show.bind(this);
        this.hide = this.hide.bind(this);
        // Stable closers for GuideVoice: it releases a holder by identity.
        this._guideCloseBound = () => this._guideClose();
        this._guideSettleBound = () => this._guideSettle();
        this._panelVoiceClose = () => this.hide();
    }

    /**
     * Initialize the dialogue system
     */
    init() {

        this.container = document.getElementById('dialogue-container');
        this.textElement = document.getElementById('dialogue-text');
        this.optionsElement = document.getElementById('dialogue-options');
        this.avatarElement = document.getElementById('npc-avatar');
        this.nameElement = document.getElementById('npc-name');
        this.roleElement = document.getElementById('npc-role');

        if (!this.container) {
            console.error('[Dialogue] Container not found');
            return false;
        }

        // Tap on the dialogue text skips the typewriter animation and shows
        // the full message at once, so long intros never look cut mid-word.
        // Attached to the text element only, so option buttons keep working.
        if (this.textElement && !this._skipTapWired) {
            this.textElement.addEventListener('click', () => this.skipTyping());
            this.skipButton = document.getElementById('dialogue-skip');
            if (this.skipButton) this.skipButton.addEventListener('click', () => this.skipTyping());
            this._skipTapWired = true;
        }

        this.updateNPCDisplay();

        // The page-global listeners are wired ONCE, the same shape as
        // the _skipTapWired guard above. init() runs two or three times per
        // scene-viewer load (the module's own DOMContentLoaded, then
        // initSubsystems() at boot and again when the custom-scenario overlay
        // replaces the scenario) and nothing here ever unbinds, so a second
        // pass stacked a second copy of every handler below: one
        // 'living-story-intervention' ran showCollaborationFeedback twice —
        // each call picks a different random hint and restarts the typewriter
        // over the first — and dialogueHistory recorded the duplicates.
        if (!this._globalListenersWired) {
            window.addEventListener('marker-detected', (e) => {
                this.onMarkerDetected(e.detail);
            });

            // Set up Living Story + Rashomon Narrative event listeners
            this._setupLivingStoryListeners();

            this._globalListenersWired = true;
        }

        return true;
    }

    /**
     * Resolve an avatar ID to a displayable glyph. Never returns a raw
     * internal identifier: known IDs map to their emoji, a literal glyph
     * (e.g. an emoji stored directly in the avatar field) passes through,
     * and anything identifier-shaped falls back to the generic 🧑.
     * @param {string} avatarId - Avatar ID from scenarios-data.js or an emoji
     * @returns {string} An emoji glyph safe to render
     */
    resolveAvatarGlyph(avatarId) {
        if (avatarId && this.avatarEmojis[avatarId]) return this.avatarEmojis[avatarId];
        if (avatarId && !/^[a-z0-9_-]+$/i.test(avatarId)) return avatarId;
        return '\u{1F9D1}';
    }

    updateNPCDisplay() {
        if (this.avatarElement) {
            // Resolve the avatar ID through this.avatarEmojis so the popup
            // circle always shows a face — never the raw internal ID string.
            this.avatarElement.textContent = this.resolveAvatarGlyph(this.currentNPC.avatar);
        }
        if (this.nameElement) this.nameElement.textContent = this.getText(this.currentNPC.name);
        if (this.roleElement) this.roleElement.textContent = this.getText(this.currentNPC.role);
    }

    onMarkerDetected(detail) {
        const locationMap = {
            'marker-cooler': 'walk_in_cooler',
            'marker-condenser': 'condenser_unit'
        };

        const locationId = locationMap[detail.markerId];
        if (locationId && locationId !== this.currentLocation) {
            this.currentLocation = locationId;
            // Don't auto-show greeting - students click Talk button when ready
        }
    }

    show() {
        if (this.container) {
            this.container.classList.add('active');
            this.isVisible = true;
            // An open dialogue holds the stage (js/guide-lines.js
            // GuideVoice): the guide's bubble and the collaboration nudge
            // give way and wait until it closes.
            const V = window.GuideVoice;
            if (V && typeof V.claim === 'function') {
                try { V.claim('panel', DialogueSystem.PANEL_HOLD_MS, this._panelVoiceClose); } catch (e) { /* never blocks the panel */ }
            }
        }
    }

    hide() {
        if (this.container) {
            this.container.classList.remove('active');
            this.isVisible = false;
        }
        const V = window.GuideVoice;
        if (V && typeof V.release === 'function') V.release(this._panelVoiceClose);
    }

    showGreeting(locationId) {
        const dialogues = this.currentNPC.dialogues[locationId];
        if (!dialogues || !dialogues.greeting) {
            console.warn('[Dialogue] No greeting for location:', locationId);
            return;
        }

        this.currentLocation = locationId;
        this.show();

        // Check if greeting was already shown for the current location
        const greetingKey = `${this.currentNPC.id}_${locationId}`;
        if (this.shownGreetings[greetingKey]) {
            // Show shorter follow-up message instantly (no typing animation).
            // Bilingual like the greetings — follow-ups render on every revisit.
            const followUpMessages = {
                'walk_in_cooler': {
                    en: "Ready to continue our inspection? Use the Decide button to answer diagnostic questions, or open Station Info for equipment details.",
                    el: "Έτοιμοι να συνεχίσουμε την επιθεώρηση; Χρησιμοποιήστε το κουμπί «Απόφαση» για τις διαγνωστικές ερωτήσεις ή ανοίξτε τις «Πληροφορίες σταθμού» για στοιχεία του εξοπλισμού."
                },
                'condenser_unit': {
                    en: "Let's continue examining the condenser. Use the Decide button for diagnostic questions about what you observe.",
                    el: "Ας συνεχίσουμε την εξέταση του συμπυκνωτή. Χρησιμοποιήστε το κουμπί «Απόφαση» για διαγνωστικές ερωτήσεις σχετικά με όσα παρατηρείτε."
                }
            };
            const followUp = followUpMessages[locationId] || {
                en: "Use the Decide button to answer questions, or Station Info for equipment details.",
                el: "Χρησιμοποιήστε το κουμπί «Απόφαση» για τις ερωτήσεις ή τις «Πληροφορίες σταθμού» για στοιχεία του εξοπλισμού."
            };
            this.showInstantMessage(this.getText(followUp));
        } else {
            // First time showing greeting - use typing animation
            this.shownGreetings[greetingKey] = true;
            this.displayDialogue(this.getText(dialogues.greeting));

            this.dialogueHistory.push({
                type: 'greeting',
                locationId,
                npcId: this.currentNPC.id,
                timestamp: Date.now()
            });
        }
    }

    /**
     * Show message instantly without typing animation
     */
    showInstantMessage(text) {
        if (!this.textElement) return;
        // Same cancel as displayDialogue, for the same reason. Without
        // it, the previous NPC's typewriter kept writing into the text element:
        // the instant message appeared and was overwritten ~25ms later, which
        // reads as the follow-up greeting simply not working.
        this._cancelTyping();
        this._guideHeader = null;
        // textContent, not innerHTML: dialogue text can include
        // teacher-authored strings from customScenarios (description,
        // keyInfo), which must never parse as markup on a student device.
        this.textElement.textContent = text;
        this.clearOptions();
        // Instant messages carry no reply options either — same clear way out.
        this._showContinueAffordance();
    }

    /**
     * A trigger-keyed hint. The scene viewer fires 'hotspot:<id>' when a
     * student opens a clue, and a decision point opening fires
     * 'decision:<id>' (the 'decision-triggered' listener below). The line
     * comes from js/guide-lines.js for the scenario and station in the
     * guide context, once per student per tab, as a non-blocking bubble in
     * the scenario character's voice. Works in every AR arm.
     * @returns {boolean} whether a hint was shown
     */
    showHint(triggerId) {
        if (!triggerId) return false;
        const GL = window.GuideLines;
        const c = this._guide;
        if (GL && c && c.scenarioId) {
            const h = GL.hint(c.scenarioId, c.locationId, String(triggerId),
                (k) => this._guideSeen(this._guideKey(k)));
            if (!h) return false;
            const shown = this._guideSpeak({ kind: 'hint', trigger: String(triggerId), text: h.text, generic: h.generic });
            if (shown) this._guideMark(this._guideKey(h.key));
            return shown;
        }

        // No guide context (a page that never set one): HVAC Week 1's
        // authored per-NPC hints, as before.
        if (!this.currentLocation) return false;

        const dialogues = this.currentNPC.dialogues[this.currentLocation];
        if (!dialogues || !dialogues.hints) return false;

        const hint = dialogues.hints.find(h => h.trigger === triggerId);
        if (hint) {
            this.show();
            this.displayDialogue(this.getText(hint.text));

            this.dialogueHistory.push({
                type: 'hint',
                triggerId,
                locationId: this.currentLocation,
                timestamp: Date.now()
            });
            return true;
        }
        return false;
    }

    showFeedback(feedbackType) {
        if (!this.currentLocation) return;

        const dialogues = this.currentNPC.dialogues[this.currentLocation];
        if (!dialogues || !dialogues.feedback || !dialogues.feedback[feedbackType]) return;

        this.show();
        this.displayDialogue(this.getText(dialogues.feedback[feedbackType]));

        this.dialogueHistory.push({
            type: 'feedback',
            feedbackType,
            locationId: this.currentLocation,
            timestamp: Date.now()
        });
    }

    displayDialogue(text, options = null) {
        if (!this.textElement) return;

        // Cancel any in-flight typewriter before starting a new one.
        // Without the cancel, a rapid click-through (chat icon → NPC icon, or
        // two taps on the same NPC) stacks two recursive setTimeout chains
        // writing to the same element on alternating frames — visible as
        // a shaking/flickering dialogue box.
        this._cancelTyping();
        // New content: the header is whoever the caller sets next.
        this._guideHeader = null;

        this.textElement.innerHTML = '';
        this.clearOptions();

        // Remember the full text and options so skipTyping() (tap on the
        // text) can complete a long message instantly instead of leaving
        // it looking cut off mid-word.
        this._fullText = text;
        this._pendingOptions = options || null;

        if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
            this._finishTyping();
            return;
        }
        if (this.skipButton) {
            this.skipButton.textContent = this.language === 'el' ? 'Δείξε όλο το μήνυμα' : 'Show the full message';
            this.skipButton.hidden = false;
            this.textElement.setAttribute('aria-busy', 'true');
        }
        const cursorSpan = document.createElement('span');
        cursorSpan.className = 'typing-cursor';

        this.isTyping = true;
        let charIndex = 0;

        const typeNextChar = () => {
            if (charIndex < text.length) {
                // textContent — the typewriter must never parse
                // teacher-authored text as markup (see showInstantMessage).
                this.textElement.textContent = text.substring(0, charIndex + 1);
                this.textElement.appendChild(cursorSpan);
                charIndex++;
                this._typingTimeoutId = setTimeout(typeNextChar, this.typewriterSpeed);
            } else {
                this._finishTyping();
            }
        };

        typeNextChar();
    }

    /**
     * Complete the current typewriter animation: show the full text and
     * schedule any pending options. Safe to call when nothing is typing.
     */
    _finishTyping() {
        this.isTyping = false;
        if (this._typingTimeoutId) {
            clearTimeout(this._typingTimeoutId);
            this._typingTimeoutId = null;
        }
        if (this.textElement && this._fullText != null) {
            this.textElement.textContent = this._fullText;
        }
        if (this.skipButton) {
            this.textElement.setAttribute('aria-busy', 'false');
            if (document.activeElement === this.skipButton) this.textElement.focus();
            this.skipButton.hidden = true;
        }
        const options = this._pendingOptions;
        this._pendingOptions = null;
        if (options) {
            this._optionsTimeoutId = setTimeout(() => {
                this._optionsTimeoutId = null;
                this.showOptions(options);
            }, 300);
        } else {
            // No reply options authored (greetings, hints, feedback). Some of
            // the messages END ON A QUESTION (Maria's greeting), so a bare
            // stop read as "waiting for an answer" with no visible way to respond.
            // Always land on one clear affordance to move on.
            this._showContinueAffordance();
        }
    }

    /**
     * Cancel an in-flight typewriter WITHOUT completing it.
     *
     * Shared by displayDialogue and showInstantMessage. Both replace
     * the whole text element, and a surviving setTimeout chain overwrites the
     * new message on its next 25ms tick: showInstantMessage had no cancel, so
     * a follow-up greeting appeared and was silently overwritten by the tail
     * of the previous NPC's animation about a frame later.
     * @private
     */
    _cancelTyping() {
        this.refreshCharacter = null;
        if (this.skipButton && !this.skipButton.hidden) {
            this.skipButton.hidden = true;
            this.textElement.setAttribute('aria-busy', 'false');
        }
        if (this._typingTimeoutId) {
            clearTimeout(this._typingTimeoutId);
            this._typingTimeoutId = null;
        }
        if (this._optionsTimeoutId) {
            clearTimeout(this._optionsTimeoutId);
            this._optionsTimeoutId = null;
        }
        // Cancel the STATE too, not just the timers. An earlier fix stopped the
        // old typewriter from overwriting an instant message a frame later,
        // but left isTyping true with _fullText and _pendingOptions still
        // holding the abandoned message. skipTyping() is wired to a tap on
        // the text element, and it only checks isTyping — so one tap called
        // _finishTyping(), which wrote the PREVIOUS NPC's line back over the
        // instant message and then rendered that message's reply options
        // under it. The student is looking at a line nobody said, answering
        // a question that is no longer on screen.
        //
        // Safe for displayDialogue, which is the other caller: it sets all
        // three immediately after cancelling.
        this.isTyping = false;
        this._fullText = null;
        this._pendingOptions = null;
    }

    /**
     * Terminal affordance for a dialogue with no reply options: one localized
     * "Continue" button that closes the panel (same as the header ×), so the
     * end state is always explicit instead of a dead stop.
     */
    _showContinueAffordance() {
        if (!this.optionsElement) return;
        this.clearOptions();
        const btn = document.createElement('button');
        btn.className = 'dialogue-option dialogue-continue';
        btn.textContent = this.language === 'el' ? 'Συνέχεια ✓' : 'Continue ✓';
        btn.onclick = () => this.hide();
        this.optionsElement.appendChild(btn);
    }

    showOptions(options) {
        if (!this.optionsElement) return;
        this.clearOptions();

        options.forEach((option) => {
            const btn = document.createElement('button');
            btn.className = 'dialogue-option';
            btn.textContent = this.getText(option.text);
            btn.onclick = () => this.selectOption(option);
            this.optionsElement.appendChild(btn);
        });
    }

    clearOptions() {
        if (this.optionsElement) {
            this.optionsElement.innerHTML = '';
        }
    }

    selectOption(option) {
        const buttons = this.optionsElement.querySelectorAll('.dialogue-option');
        buttons.forEach(btn => {
            btn.classList.remove('selected');
            if (btn.textContent === this.getText(option.text)) {
                btn.classList.add('selected');
            }
        });

        this.dialogueHistory.push({
            type: 'option_selected',
            optionId: option.id,
            locationId: this.currentLocation,
            timestamp: Date.now()
        });

        if (option.response) {
            setTimeout(() => {
                this.displayDialogue(this.getText(option.response));
            }, 500);
        }

        if (option.callback) option.callback(option);

        window.dispatchEvent(new CustomEvent('dialogue-option-selected', {
            detail: { option }
        }));
    }

    showDialogueWithOptions(text, options) {
        this.show();
        this.displayDialogue(text, options);
    }

    getHistory() {
        return this.dialogueHistory;
    }

    setLanguage(lang) {
        this.language = lang;
        if (this.refreshCharacter && this.isVisible) this.refreshCharacter(true);
        else this.updateNPCDisplay();
        // A guide line on screen follows the toggle, and so does an
        // intervention's header, which updateNPCDisplay just overwrote.
        if (this._guideBubble) this._guidePaint(this._guideBubble);
        if (this._guideHeader && this.isVisible) this._guidePaintHeader();
    }

    getText(obj) {
        if (typeof obj === 'string') return obj;
        if (obj && typeof obj === 'object') {
            return obj[this.language] || obj['en'] || '';
        }
        return '';
    }

    setNPC(npcId) {
        if (this.npcs[npcId]) {
            this.currentNPC = this.npcs[npcId];
            this.updateNPCDisplay();
        }
    }

    skipTyping() {
        if (!this.isTyping) return;
        this._finishTyping();
    }

    // ================================================================
    // The guide character — js/guide-lines.js holds the lines
    // ================================================================
    //
    // Three kinds of line, each in the scenario's own character's voice,
    // each a small non-blocking bubble (role="status") in the AR view, or
    // at the top of the decision card while a decision is open:
    //   hint         showHint(trigger): a clue opened, a decision opened;
    //   role_prompt  showRolePrompt(): on entering a station, the prompt
    //                for each role the student holds (asymmetric arm) or the
    //                invitation to the whole team (shared information);
    //   mood         onGuideHealth(detail): a change of LivingStory's mood
    //                level, only where LivingStory runs, never in the
    //                writing phase, never over an open panel, and through
    //                GuideVoice, so it and collab-scene's nudge share one
    //                voice and one cooldown.
    // The intervention below 20 (showCollaborationFeedback) speaks the same
    // character's worried lines in the dialogue panel, as it always has.
    // Every line shown is logged as the LA event `guide_line`, and every
    // opening of a docked line (it arrives folded) as `guide_line_opened`.

    /**
     * Tell the guide where the student is. scene-viewer.html calls it on
     * every loadLocation (a language redraw included).
     * @param {Object|null} ctx - { scenarioId, locationId, locationIndex,
     *   locationCharacterId, characters, role, roles (held in the current week),
     *   shared (every role sees the whole scene), bare (the held roles the
     *   station gives nothing of their own), phases, who (a per-student
     *   prefix for the shown-once memory), host (returns the bubble's
     *   container) }
     */
    setGuideContext(ctx) {
        const prev = this._guide;
        const next = ctx || null;
        if (!next || !prev || prev.scenarioId !== next.scenarioId) {
            this._guideLevel = null;
            this._guideMoodIdx = {};
        }
        if (prev && (!next || prev.scenarioId !== next.scenarioId || prev.locationId !== next.locationId)) {
            // A line about the station the student left is stale.
            this._guideClose();
            if (this._guideRoleTimer) { clearTimeout(this._guideRoleTimer); this._guideRoleTimer = null; }
        }
        this._guide = next;
    }

    /**
     * Show the station's prompt for the roles the student holds, or the
     * team invitation under shared information. Once per station per tab.
     * @returns {boolean|'busy'} 'busy' while an open panel holds the stage
     */
    showRolePrompt() {
        const GL = window.GuideLines;
        const c = this._guide;
        if (!GL || !c || !c.scenarioId) return false;
        let lines;
        let role;
        if (c.shared) {
            lines = [GL.teamPrompt(c.scenarioId, c.locationId)];
            role = 'team';
        } else {
            const held = (Array.isArray(c.roles) && c.roles.length ? c.roles : [c.role]).filter(Boolean);
            // A teacher may leave a role's own information empty. Its generic
            // line ("you hold a detail of your own") would not be true.
            const told = held.filter((r) => !((c.bare || []).includes(r)
                && GL.rolePrompt(c.scenarioId, c.locationId, r) === GL.GENERIC.roles[r]));
            lines = told.map((r) => GL.rolePrompt(c.scenarioId, c.locationId, r)).filter(Boolean);
            role = told.join('+');
        }
        if (!lines.length || !lines[0]) return false;
        const key = this._guideKey(c.scenarioId + '|' + c.locationId + '|prompt:' + role);
        if (this._guideSeen(key)) return false;
        const V = window.GuideVoice;
        if (V && !V.may('role_prompt')) return 'busy';
        const shown = this._guideSpeak({ kind: 'role_prompt', trigger: 'location_entry', role, text: lines });
        if (shown) this._guideMark(key);
        return shown;
    }

    /**
     * Show the role prompt shortly after a station is entered, retrying a
     * few times while an open panel holds the stage, and giving up once the
     * student has moved to another station.
     */
    scheduleRolePrompt(delayMs) {
        const c = this._guide;
        if (!c) return;
        const at = c.scenarioId + '|' + c.locationId;
        if (this._guideRoleTimer) clearTimeout(this._guideRoleTimer);
        let tries = 0;
        const attempt = () => {
            this._guideRoleTimer = null;
            const now = this._guide;
            if (!now || (now.scenarioId + '|' + now.locationId) !== at) return;
            if (this.showRolePrompt() === 'busy' && ++tries < DialogueSystem.ROLE_PROMPT_TRIES) {
                this._guideRoleTimer = setTimeout(attempt, DialogueSystem.ROLE_PROMPT_RETRY_MS);
            }
        };
        this._guideRoleTimer = setTimeout(attempt, (typeof delayMs === 'number') ? delayMs : DialogueSystem.ROLE_PROMPT_DELAY_MS);
    }

    /**
     * A collaboration-health recompute ('living-story-health'). Speaks the
     * scenario character's line for the new mood level when the level has
     * changed since the last one voiced (the session starts at LivingStory's
     * own 50, neutral). A line held back (writing phase, open panel, the
     * shared cooldown) is not lost: the next recompute at the new level
     * tries again.
     * @returns {boolean} whether a line was shown
     */
    onGuideHealth(detail) {
        const c = this._guide;
        if (!c || !c.scenarioId || !detail || typeof detail.health !== 'number' || !isFinite(detail.health)) return false;
        // Only where LivingStory runs: the asymmetric arm, never the
        // training scenario; the paper arms never reach the AR page.
        const LS = window.LivingStory;
        if (!LS || typeof LS.isEnabled !== 'function' || !LS.isEnabled()
            || typeof LS.isActive !== 'function' || !LS.isActive()) return false;
        const level = this._guideMoodFor(detail.health);
        if (this._guideLevel === null) this._guideLevel = this._guideMoodFor(50);
        if (level === this._guideLevel) return false;
        // The same tick is about to deliver an intervention, which speaks
        // for the worried band in the dialogue panel. One voice.
        if (typeof LS.interventionDue === 'function' && LS.interventionDue(detail.health)) return false;
        if (this._guideWritingPhase()) return false;
        if (this._guideDecisionOpen()) return false;
        const GL = window.GuideLines;
        const lines = GL ? GL.moodLines(c.scenarioId, level) : [];
        if (!lines.length) return false;
        const i = (this._guideMoodIdx[level] || 0) % lines.length;
        const shown = this._guideSpeak({ kind: 'mood', level, trigger: 'health', text: lines[i], health: detail.health });
        if (shown) {
            this._guideMoodIdx[level] = i + 1;
            this._guideLevel = level;
        }
        return shown;
    }

    /** LivingStory's mood band for a score (its own bands as the fallback). */
    _guideMoodFor(score) {
        const LS = window.LivingStory;
        try {
            if (LS && typeof LS.getNPCMood === 'function') {
                const m = LS.getNPCMood(score);
                if (m && m.mood) return m.mood;
            }
        } catch (e) { /* fall through to the bands */ }
        return score >= 80 ? 'encouraging' : (score >= 50 ? 'neutral' : (score >= 20 ? 'concerned' : 'worried'));
    }

    /**
     * Whether the station is in its writing phase (Integrated Output). The
     * student shell asks PhaseTimer; the scene viewer, which does not run
     * it, reads the tab's station snapshot (sessionStorage
     * 'marsvet-phase-timer', written by js/phase-timer.js) and applies
     * PhaseTimer's own wall-clock rule to the scenario's phases.
     */
    _guideWritingPhase() {
        try {
            const PT = window.PhaseTimer;
            if (PT && typeof PT.isActive === 'function' && PT.isActive() && typeof PT.getCurrentPhase === 'function') {
                const cur = PT.getCurrentPhase();
                return !!(cur && cur.phaseId === 'output');
            }
        } catch (e) { /* fall through to the snapshot */ }
        const c = this._guide;
        if (!c) return false;
        try {
            const raw = (typeof sessionStorage !== 'undefined') && sessionStorage.getItem('marsvet-phase-timer');
            const snap = raw ? JSON.parse(raw) : null;
            if (!snap || snap.scenarioId !== c.scenarioId || Number(snap.locationIndex) !== Number(c.locationIndex)) return false;
            const phases = (Array.isArray(c.phases) ? c.phases : [])
                .filter((p) => p && (p.id || p.phaseId))
                .map((p) => ({ id: p.id || p.phaseId, sec: Number(p.duration || p.durationMinutes || 0) * 60 }))
                .filter((p) => p.sec > 0);
            if (!phases.length) return false;
            if (Array.isArray(snap.phaseIds) && snap.phaseIds.join('|') !== phases.map((p) => p.id).join('|')) return false;
            const elapsed = Date.now() / 1000 - Number(snap.startedAtSec || 0) - (Number(snap.pauseOffsetSec) || 0);
            let at = phases.length - 1;
            let sum = 0;
            for (let i = 0; i < phases.length; i++) {
                sum += phases[i].sec;
                if (elapsed < sum) { at = i; break; }
            }
            return phases[at].id === 'output';
        } catch (e) {
            return false;
        }
    }

    /** Whether a decision card is open (the team is deliberating). */
    _guideDecisionOpen() {
        const dc = (typeof document !== 'undefined' && document.getElementById)
            ? document.getElementById('decision-container') : null;
        return !!(dc && dc.classList && typeof dc.classList.contains === 'function' && dc.classList.contains('active'));
    }

    /** The per-student key for the shown-once memory. */
    _guideKey(k) {
        const who = this._guide && this._guide.who;
        return (who ? who + '|' : '') + k;
    }

    _guideSeen(key) {
        if (this._guideShown[key]) return true;
        try {
            const raw = (typeof sessionStorage !== 'undefined') && sessionStorage.getItem(DialogueSystem.GUIDE_SHOWN_KEY);
            const list = raw ? JSON.parse(raw) : [];
            return Array.isArray(list) && list.indexOf(key) !== -1;
        } catch (e) {
            return false;
        }
    }

    /** Remember a line for the tab, so the AR round trip does not repeat it. */
    _guideMark(key) {
        this._guideShown[key] = true;
        try {
            if (typeof sessionStorage === 'undefined') return;
            const raw = sessionStorage.getItem(DialogueSystem.GUIDE_SHOWN_KEY);
            const list = raw ? JSON.parse(raw) : [];
            const next = (Array.isArray(list) ? list : []).filter((k) => k !== key).concat([key]).slice(-400);
            sessionStorage.setItem(DialogueSystem.GUIDE_SHOWN_KEY, JSON.stringify(next));
        } catch (e) { /* storage blocked: the in-memory set still holds */ }
    }

    /**
     * Who speaks at the station: the character js/guide-lines.js names,
     * else the station's character, the scenario's mentor or its first
     * character (a teacher-made scenario), else the generic "Your guide".
     */
    _guideSpeaker() {
        const c = this._guide || {};
        const chars = Array.isArray(c.characters) ? c.characters : [];
        const GL = window.GuideLines;
        const find = (id) => (id ? (chars.find((ch) => ch && ch.id === id) || null) : null);
        const named = (GL && typeof GL.speakerFor === 'function') ? GL.speakerFor(c.scenarioId, c.locationId) : null;
        const ch = find(named) || find(c.locationCharacterId)
            || chars.find((x) => x && x.type === 'mentor') || chars[0] || null;
        const title = (GL && GL.GUIDE_TITLE) || { en: 'Your guide', el: 'Ο οδηγός σου' };
        return {
            id: ch ? (ch.id || null) : null,
            // A character with a Greek name (nameEl) shows it on a Greek
            // screen, the form its story uses.
            name: (ch && ch.name) ? (ch.nameEl ? { en: ch.name, el: ch.nameEl } : ch.name) : title,
            role: ch ? (ch.role || '') : '',
            glyph: this.resolveAvatarGlyph(ch && ch.avatar)
        };
    }

    /**
     * Where the bubble goes: the open decision card, else the AR view. The
     * context's host() returns the AR view's element, or a dock: an object
     * { el, dock: true, open } for a slot of its own beside the view (the
     * camera view, scene-viewer.html), where a line stays as a one-line chip
     * after its time instead of going, and opens in full when `open`.
     */
    _guideHost() {
        const doc = (typeof document !== 'undefined') ? document : null;
        if (!doc || typeof doc.getElementById !== 'function') return null;
        if (this._guideDecisionOpen()) {
            const dc = doc.getElementById('decision-container');
            const body = (dc && typeof dc.querySelector === 'function') ? dc.querySelector('.decision-body') : null;
            if (body) return { el: body, inline: true };
        }
        let el = null;
        try { el = (this._guide && typeof this._guide.host === 'function') ? this._guide.host() : null; } catch (e) { el = null; }
        if (el && el.dock && el.el) return { el: el.el, inline: false, dock: true, open: el.open !== false };
        if (!el) el = doc.getElementById('scene-container');
        return el ? { el, inline: false } : null;
    }

    /**
     * Put one guide line on screen. Returns false (and logs nothing) when
     * the voice is taken or there is nowhere to show it.
     */
    _guideSpeak(o) {
        const V = window.GuideVoice;
        const t = Date.now();
        if (V && typeof V.may === 'function' && !V.may(o.kind, t)) return false;
        const host = this._guideHost();
        if (!host) return false;
        const who = this._guideSpeaker();
        this._guideClose();
        // A line in the decision card arrives folded too, as on the AR view
        // a tap opens it, and the opening is logged (guide_line_opened).
        const fold = !!(host.dock || host.inline);
        const n = this._guideBuild(o, who, host.inline, fold);
        if (!n) return false;
        if (host.inline && host.el.firstChild && typeof host.el.insertBefore === 'function') {
            host.el.insertBefore(n, host.el.firstChild);
        } else {
            host.el.appendChild(n);
        }
        if (fold) {
            this._guideOpen(n, !!host.open);
            // A line that arrives folded flashes its chip once, so it is seen.
            if (!host.open && n.classList) n.classList.add('gd-new');
        }
        this._guideBubble = n;
        n.__shownAt = t;
        const chars = (n.__plain || '').length;
        const ms = Math.max(DialogueSystem.GUIDE_SHOW_MIN_MS, Math.min(DialogueSystem.GUIDE_SHOW_MAX_MS, 4000 + 55 * chars));
        // A docked line folds to its chip when its time is up (or another
        // voice takes over); elsewhere the bubble goes. A line in the open
        // decision card stays until the card closes: taking it away at its
        // time pulled the options up under the student's finger just as the
        // timer said "Time to decide!" (N3).
        const end = (host.dock || host.inline) ? this._guideSettleBound : this._guideCloseBound;
        if (V && typeof V.claim === 'function') V.claim(o.kind, ms, end, t);
        this._guideHideTimer = setTimeout(end, ms);
        this._guideLog(o, who, host.dock ? 'dock' : (host.inline ? 'inline' : 'bubble'));
        this.dialogueHistory.push({
            type: 'guide_line', kind: o.kind, level: o.level || null,
            trigger: o.trigger || null, npcId: who.id, timestamp: t
        });
        return true;
    }

    /** Build the bubble. textContent only: no line is parsed as markup. */
    _guideBuild(o, who, inline, dock) {
        const doc = (typeof document !== 'undefined') ? document : null;
        if (!doc || typeof doc.createElement !== 'function') return null;
        this._guideStyles();
        const el = (tag, cls) => { const n = doc.createElement(tag); n.className = cls; return n; };
        const n = el('div', 'gd-bubble gd-' + o.kind + (o.level ? ' gd-' + o.level : '') + (inline ? ' gd-inline' : '') + (dock ? ' gd-dock' : ''));
        n.setAttribute('role', 'status');
        n.setAttribute('aria-live', 'polite');
        const avatar = el('span', 'gd-avatar');
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = who.glyph;
        const body = el('div', 'gd-body');
        const head = el('div', 'gd-head');
        const name = el('span', 'gd-name');
        const tag = el('span', 'gd-tag');
        const text = el('div', 'gd-text');
        const x = el('button', 'gd-x');
        x.setAttribute('type', 'button');
        // Docked, the button opens and folds the line (the chip stays);
        // anywhere else it dismisses the bubble.
        x.textContent = dock ? '' : '×';
        if (dock) x.setAttribute('aria-expanded', 'false');
        x.addEventListener('click', (e) => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            if (n.__dock) this._guideTap(n);
            else this._guideClose();
        });
        // A docked chip opens and folds from anywhere on it.
        if (dock) n.addEventListener('click', () => this._guideTap(n));
        head.appendChild(name);
        head.appendChild(tag);
        body.appendChild(head);
        body.appendChild(text);
        n.appendChild(avatar);
        n.appendChild(body);
        n.appendChild(x);
        n.__parts = { name, tag, text, x };
        n.__line = o;
        n.__who = who;
        n.__dock = !!dock;
        n.__inline = !!inline;
        n.__open = false;
        this._guidePaint(n);
        return n;
    }

    /** Paint (or repaint, on a language toggle) the bubble's words. */
    _guidePaint(n) {
        if (!n || !n.__parts) return;
        const p = n.__parts;
        const o = n.__line;
        const texts = Array.isArray(o.text) ? o.text : [o.text];
        n.__plain = texts.map((t) => this.getText(t)).join('\n\n');
        p.text.textContent = n.__plain;
        p.name.textContent = this.getText(n.__who.name);
        const tagKey = (o.kind === 'role_prompt' && o.role === 'team') ? 'team' : o.kind;
        const tag = DialogueSystem.GUIDE_TAGS[tagKey];
        p.tag.textContent = tag ? this.getText(tag) : this.getText(n.__who.role);
        const label = n.__dock ? (n.__open ? DialogueSystem.GUIDE_TAGS.fold : DialogueSystem.GUIDE_TAGS.unfold) : DialogueSystem.GUIDE_TAGS.dismiss;
        p.x.setAttribute('aria-label', this.getText(label));
    }

    /** A docked line: open it in full, or fold it to its one-line chip. */
    _guideOpen(n, open) {
        if (!n || !n.__dock) return;
        n.__open = !!open;
        if (n.classList) { if (n.__open) n.classList.add('gd-open'); else n.classList.remove('gd-open'); }
        if (n.__parts && n.__parts.x) n.__parts.x.setAttribute('aria-expanded', n.__open ? 'true' : 'false');
        this._guidePaint(n);
    }

    /**
     * The student's tap on a docked line: it opens, or folds again. Each
     * opening is logged (guide_line_opened): a line arrives folded on the
     * AR view and is read in full only when opened.
     */
    _guideTap(n) {
        if (!n || !n.__dock) return;
        const open = !n.__open;
        this._guideOpen(n, open);
        if (open) this._guideLogOpened(n);
    }

    /** Fold an open docked line (scene-viewer.html, when a clue's card opens under it). */
    guideFold() {
        const n = this._guideBubble;
        if (n && n.__dock && n.__open) this._guideOpen(n, false);
    }

    /**
     * A docked line's time is up, or another voice took over: give the voice
     * back and fold the line to its chip, which stays until the next line.
     * A line in the decision card gives the voice back and stays as it is
     * until the card closes (N3). Anything else goes, as before.
     */
    _guideSettle() {
        const n = this._guideBubble;
        if (!n || !(n.__dock || n.__inline)) { this._guideClose(); return; }
        if (this._guideHideTimer) {
            clearTimeout(this._guideHideTimer);
            this._guideHideTimer = null;
        }
        if (n.__dock) this._guideOpen(n, false);
        const V = window.GuideVoice;
        if (V && typeof V.release === 'function') V.release(this._guideSettleBound);
    }

    /** Remove the bubble and give the voice back. Safe to call any time. */
    _guideClose() {
        if (this._guideHideTimer) {
            clearTimeout(this._guideHideTimer);
            this._guideHideTimer = null;
        }
        const n = this._guideBubble;
        this._guideBubble = null;
        if (n && n.parentNode) n.parentNode.removeChild(n);
        const V = window.GuideVoice;
        if (V && typeof V.release === 'function') {
            V.release(this._guideCloseBound);
            V.release(this._guideSettleBound);
        }
    }

    /** N3: the decision card closed (or the next one opens): its kept line goes. */
    _guideDropInline() {
        const n = this._guideBubble;
        if (n && n.__inline) this._guideClose();
    }

    /** The bubble's styles, injected once (the AR view's dark notice look). */
    _guideStyles() {
        const doc = (typeof document !== 'undefined') ? document : null;
        if (!doc || !doc.head || typeof doc.getElementById !== 'function') return;
        if (doc.getElementById('gd-styles')) return;
        const s = doc.createElement('style');
        s.id = 'gd-styles';
        s.textContent = DialogueSystem.GUIDE_CSS;
        doc.head.appendChild(s);
    }

    /** One LA event per line shown. */
    _guideLog(o, who, delivery) {
        const LA = window.LA;
        if (!LA || typeof LA.logEvent !== 'function') return;
        const c = this._guide || {};
        try {
            LA.logEvent('guide_line', {
                kind: o.kind,
                level: o.level || null,
                trigger: o.trigger || null,
                scenario_id: c.scenarioId || null,
                location_id: c.locationId || null,
                location_index: (typeof c.locationIndex === 'number') ? c.locationIndex : null,
                speaker: (who && who.id) || null,
                role: o.role || null,
                delivery: delivery,
                health: (typeof o.health === 'number') ? o.health : null,
                generic: !!o.generic
            });
        } catch (e) { /* telemetry never blocks the guide */ }
    }

    /**
     * One LA event each time the student opens a docked line: the line's
     * own fields as guide_line logged them, which opening of the line it is
     * (1 for the first), and the seconds since the line arrived.
     */
    _guideLogOpened(n) {
        n.__opens = (n.__opens || 0) + 1;
        const LA = window.LA;
        if (!LA || typeof LA.logEvent !== 'function') return;
        const o = n.__line || {};
        const who = n.__who || {};
        const c = this._guide || {};
        try {
            LA.logEvent('guide_line_opened', {
                kind: o.kind || null,
                level: o.level || null,
                trigger: o.trigger || null,
                scenario_id: c.scenarioId || null,
                location_id: c.locationId || null,
                location_index: (typeof c.locationIndex === 'number') ? c.locationIndex : null,
                speaker: who.id || null,
                role: o.role || null,
                opening: n.__opens,
                seconds_after_shown: (typeof n.__shownAt === 'number') ? Math.max(0, Math.round((Date.now() - n.__shownAt) / 1000)) : null
            });
        } catch (e) { /* telemetry never blocks the guide */ }
    }

    // ================================================================
    // Rashomon AR + Living Story — New Methods (Phase 4)
    // ================================================================

    // (Removed) showPerspectivePrompt / showTimelineProgress /
    // getModifiedDialogue — none had a caller in any file, and the authored
    // `perspectives` data they read went with them (see the notes in the NPC
    // blocks above). showCollaborationFeedback below stays: LivingStory's
    // intervention handler calls it. It speaks the scenario character's
    // line from js/guide-lines.js, and only without a guide context falls
    // back to moodDialogue, applying the mood prefix inline (the only
    // shipped use of moodDialogue[mood].prefix).


    /**
     * Show collaboration feedback — NPC reacts to team collaboration health.
     * Picks from moodDialogue[mood].hints and applies mood prefix.
     * If shouldIntervene is true, shows automatically without user action.
     * @param {number} healthScore - Collaboration health score (0-100)
     * @param {string} mood - One of: encouraging, neutral, concerned, worried
     */
    showCollaborationFeedback(healthScore, mood) {
        // The scenario's own character, from js/guide-lines.js, whenever the
        // page has said which scenario the student is in. The lines rotate,
        // so a mood bubble and the intervention after it never repeat.
        const GL = window.GuideLines;
        const c = this._guide;
        const lines = (GL && c && c.scenarioId) ? GL.moodLines(c.scenarioId, mood) : [];
        if (lines.length) {
            const i = (this._guideMoodIdx[mood] || 0) % lines.length;
            this._guideMoodIdx[mood] = i + 1;
            const who = this._guideSpeaker();
            this._guideClose();
            this.show();
            this.displayDialogue(this.getText(lines[i]));
            this._guideHeader = who;
            this._guidePaintHeader();
            // The intervention counts as the coaching voice: the shared
            // cooldown starts, and the worried level has been voiced.
            const V = window.GuideVoice;
            if (V && typeof V.noteCoach === 'function') V.noteCoach();
            this._guideLevel = mood;
            this._guideLog({ kind: 'mood', level: mood, trigger: 'intervention', health: healthScore }, who, 'dialogue');
            this.dialogueHistory.push({
                type: 'collaboration_feedback',
                healthScore: healthScore,
                mood: mood,
                npcId: who.id || this.currentNPC.id,
                timestamp: Date.now()
            });
            return;
        }

        const moodData = this.currentNPC.moodDialogue && this.currentNPC.moodDialogue[mood];
        if (!moodData) {
            console.warn('[Dialogue] No moodDialogue for NPC:', this.currentNPC.id, 'mood:', mood);
            return;
        }

        // Pick a random hint from the mood's hint array
        const hints = moodData.hints;
        if (!hints || hints.length === 0) return;

        const hint = hints[Math.floor(Math.random() * hints.length)];
        const prefix = this.getText(moodData.prefix);
        const hintText = this.getText(hint);
        const fullText = prefix + hintText;

        this.show();
        this.displayDialogue(fullText);

        this.dialogueHistory.push({
            type: 'collaboration_feedback',
            healthScore: healthScore,
            mood: mood,
            npcId: this.currentNPC.id,
            timestamp: Date.now()
        });
    }

    /**
     * The panel's header in the station guide's name, for a line the guide
     * speaks (a teammate's share). Only where the page has told the guide
     * where the student is (scene-viewer.html setGuideContext); a page that
     * has not keeps its NPC.
     */
    _presentAsGuide() {
        const c = this._guide;
        if (!c || !c.scenarioId) return;
        this._guideHeader = this._guideSpeaker();
        this._guidePaintHeader();
    }

    /** The dialogue header in the guide character's name (an intervention). */
    _guidePaintHeader() {
        const who = this._guideHeader;
        if (!who) return;
        if (this.avatarElement) this.avatarElement.textContent = who.glyph;
        if (this.nameElement) this.nameElement.textContent = this.getText(who.name);
        if (this.roleElement) this.roleElement.textContent = this.getText(who.role);
    }

    /**
     * Set up event listeners for Living Story and Rashomon Narrative integration.
     * Called from init(). The listeners handle events fired by the
     * LivingStory and RashomonNarrative modules (Phases 2-3).
     * @private
     */
    _setupLivingStoryListeners() {
        // The guide's mood line: LivingStory dispatches 'living-story-health'
        // on every recompute; onGuideHealth speaks only on a change of level.
        document.addEventListener('living-story-health', (e) => {
            this.onGuideHealth(e && e.detail);
        });
        // A new LivingStory session starts again from its own baseline.
        document.addEventListener('living-story-started', () => {
            this._guideLevel = null;
        });
        // A decision point opening fires its trigger-keyed hint.
        window.addEventListener('decision-triggered', (e) => {
            const d = e && e.detail && e.detail.decision;
            this._guideDropInline();
            if (d && d.id) this.showHint('decision:' + d.id);
        });
        // N3: a line kept in the decision card goes with the card.
        window.addEventListener('decision-complete', () => this._guideDropInline());

        // Living Story nudges render in CollaborationUI's toast — not duplicated
        // here as NPC dialogue (the previous handler also mis-read the event
        // payload, passing the nudge object into getText() expecting a string).

        // Living Story intervention — force-show concerned NPC dialogue
        // ONLY active for AR_ASYMMETRIC condition
        document.addEventListener('living-story-intervention', (e) => {
            if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) return;

            const detail = e.detail || {};
            // Read the keys the event actually sends. living-story
            // dispatches { health, npcMood }, and npcMood is the whole
            // getNPCMood() object, not a mood string. Reading .healthScore /
            // .mood got undefined and fell through to 0 / 'worried' — right
            // only by coincidence, because interventions fire below 20 and
            // getNPCMood returns 'worried' for exactly that band. Reading the
            // real keys removes a silent coupling between two thresholds in
            // different files.
            const healthScore = (typeof detail.health === 'number') ? detail.health : 0;
            const mood = (detail.npcMood && detail.npcMood.mood) || 'worried';

            // Force-show concerned/worried NPC dialogue regardless of user action
            this.showCollaborationFeedback(healthScore, mood);
            // Acknowledge it. LivingStory records an intervention in its
            // history and in Firestore only for a dispatch a renderer took, so
            // a page that does not load the dialogue system can no longer
            // record an interruption that never happened.
            detail.delivered = true;
        });

        // Per-option NPC feedback after a decision is decision-system's job:
        // its normalizer folds the scenario's feedbackByOptionId into each
        // option's npcResponse and showFeedback() renders it in the decision
        // panel. No 'decision-made' listener here.

        // Perspective shared — brief NPC acknowledgment (ONLY for AR_ASYMMETRIC)
        document.addEventListener('perspective-shared', (e) => {
            if (!window.ConditionSystem || !window.ConditionSystem.isAsymmetric()) {
                return;
            }

            const detail = e.detail || {};
            const role = detail.role;
            const timeframe = detail.timeframe;

            if (!role) return;

            // A page may present the share itself (scene-viewer.html: a chip
            // that takes no taps, and nothing for the student's own share).
            // The panel below blocked the scene four times in one visit,
            // swallowed a tap on a ring and hid behind the Decision dialog
            const ctx = this._guide;
            if (ctx && typeof ctx.onShare === 'function') {
                let taken = false;
                try { taken = ctx.onShare(detail) === true; } catch (err) { taken = false; }
                if (taken) return;
            }

            const timeframeText = timeframe ? this.getText(timeframe) : '';
            const ackText = DialogueSystem.perspectiveAck(role, timeframeText, this.language);

            // Show as brief instant message (no typing animation for quick acknowledgments)
            this.show();
            this.showInstantMessage(ackText);
            // Presented by the scenario's own guide: the panel said the line came from "Maria
            // Papadopoulos, Senior HVAC Technician", HVAC Week 1's NPC, in
            // every scenario, the training mission included, where nobody
            // has met her. The guide is
            // the character js/guide-lines.js names for the station
            // (Inspector Pixel in training), as for the guide's other lines.
            // Every class: it changes who presents a share, not what is
            // shared; nothing more is logged.
            this._presentAsGuide();

            this.dialogueHistory.push({
                type: 'perspective_acknowledged',
                role: role,
                npcId: this.currentNPC.id,
                timestamp: Date.now()
            });
        });
    }
}

/**
 * The guide's line when a role shares its piece (the 'perspective-shared'
 * listener above). Greek needs the role in two cases: the subject of
 * «μοιράστηκε» is nominative («Ο Καταγραφέας μοιράστηκε…»), the object of
 * «από» accusative («από τον Καταγραφέα»). One accusative label served both,
 * so the popup read «Ωραία, τον Καταγραφέα μοιράστηκε την οπτική του γωνία.»
 * The English is unchanged.
 */
DialogueSystem.PERSPECTIVE_ROLES = {
    navigator: { en: 'the Navigator', el: { nom: 'Ο Πλοηγός', acc: 'τον Πλοηγό' } },
    narrator:  { en: 'the Narrator', el: { nom: 'Ο Αφηγητής', acc: 'τον Αφηγητή' } },
    recorder:  { en: 'the Recorder', el: { nom: 'Ο Καταγραφέας', acc: 'τον Καταγραφέα' } },
    critic:    { en: 'the Critic', el: { nom: 'Ο Κριτικός', acc: 'τον Κριτικό' } }
};
DialogueSystem.perspectiveAck = function (role, timeframeText, lang) {
    const r = DialogueSystem.PERSPECTIVE_ROLES[role];
    if (lang === 'el') {
        const nom = r ? r.el.nom : String(role);
        const acc = r ? r.el.acc : String(role);
        return timeframeText
            ? 'Ωραία! Τώρα η ομάδα ξέρει για «' + timeframeText + '» από ' + acc + '.'
            : 'Ωραία! ' + nom + ' μοιράστηκε το κομμάτι του.';
    }
    const label = r ? r.en : String(role);
    return timeframeText
        ? 'Good, now the team knows about ' + timeframeText + ' from ' + label + '.'
        : 'Good, ' + label + ' has shared their perspective.';
};

// The guide character's timings and chrome.
DialogueSystem.GUIDE_SHOWN_KEY = 'marsvet-guide-shown';   // tab-scoped shown-once memory
DialogueSystem.PANEL_HOLD_MS = 30 * 60 * 1000;            // an open dialogue holds the voice until it closes
DialogueSystem.GUIDE_SHOW_MIN_MS = 7000;
DialogueSystem.GUIDE_SHOW_MAX_MS = 15000;
DialogueSystem.ROLE_PROMPT_DELAY_MS = 1200;
DialogueSystem.ROLE_PROMPT_RETRY_MS = 4000;
DialogueSystem.ROLE_PROMPT_TRIES = 5;
DialogueSystem.GUIDE_TAGS = {
    hint:        { en: 'Tip',       el: 'Συμβουλή' },
    role_prompt: { en: 'Your role', el: 'Ο ρόλος σου' },
    team:        { en: 'Your team', el: 'Η ομάδα σου' },
    dismiss:     { en: 'Dismiss',   el: 'Κλείσιμο' },
    // the docked line's button (the camera view's findings panel)
    unfold:      { en: 'Show more', el: 'Περισσότερα' },
    fold:        { en: 'Show less', el: 'Λιγότερα' }
};
// Sits where collab-scene's nudge sits (top-left of the AR view), above the
// scene layers and under the panels; only the dismiss button takes a tap.
DialogueSystem.GUIDE_CSS = [
    '.gd-bubble{position:absolute;top:8px;left:8px;z-index:45;display:flex;gap:8px;align-items:flex-start;max-width:min(340px,calc(100% - 16px));box-sizing:border-box;background:rgba(11,16,24,.94);border:1px solid rgba(247,249,251,.16);border-left:4px solid #8FB3D9;border-radius:8px;padding:8px 34px 8px 8px;color:#F7F9FB;font:500 13px/1.4 "Commissioner",system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.45);pointer-events:none;text-align:left}',
    '.gd-bubble.gd-inline{position:relative;top:auto;left:auto;max-width:none;margin:0 0 10px;box-shadow:none}',
    '.gd-avatar{flex:0 0 auto;width:30px;height:30px;border-radius:50%;background:#F7F9FB;display:flex;align-items:center;justify-content:center;font-size:18px;line-height:1;overflow:hidden}',
    '.gd-body{min-width:0}',
    '.gd-head{display:flex;flex-wrap:wrap;gap:0 6px;align-items:baseline;margin-bottom:2px}',
    '.gd-name{font-weight:700;color:#F3C77E}',
    '.gd-tag{font-size:12px;color:#C9D3DE}',
    // Justified, as all running text students read; a
    // folded chip is one line and keeps its ellipsis.
    '.gd-text{white-space:pre-line;overflow-wrap:anywhere;text-align:justify}',
    '.gd-text:lang(el){-webkit-hyphens:auto;hyphens:auto}',
    '.gd-x{position:absolute;top:5px;right:5px;width:24px;height:24px;padding:0;border:0;border-radius:50%;background:rgba(247,249,251,.14);color:#F7F9FB;font:700 15px/1 "Commissioner",sans-serif;cursor:pointer;pointer-events:auto}',
    // A 44 px target on a touch screen (it was 24 px); the round mark
    // keeps its size in the middle of it.
    '@media (pointer:coarse){.gd-bubble{padding-right:46px}.gd-bubble:not(.gd-dock) .gd-x{top:0;right:0;width:44px;height:44px;border-radius:8px;background:radial-gradient(circle,rgba(247,249,251,.14) 0 12px,transparent 12.5px)}}',
    '.gd-x:focus-visible{outline:2px solid #5FCB99;outline-offset:2px}',
    '.gd-role_prompt{border-left-color:#B39DDB}',
    '.gd-mood.gd-encouraging{border-left-color:#5FCB99}',
    '.gd-mood.gd-neutral{border-left-color:#8FB3D9}',
    '.gd-mood.gd-concerned{border-left-color:#D9A04E}',
    '.gd-mood.gd-worried{border-left-color:#E8857C}',
    // Docked (the camera view keeps the guide off the camera image): a
    // one-line chip in a slot of its own at the top of the findings panel.
    // A tap opens it in the page's flow, pushing the findings down: it
    // opened over them. The whole chip is the tap target; the button
    // gives 44 px and a chevron.
    '.gd-bubble.gd-dock{position:relative;top:auto;left:auto;right:auto;max-width:none;z-index:auto;align-items:center;min-height:44px;padding:5px 46px 5px 8px;box-shadow:none;pointer-events:auto;cursor:pointer}',
    '.gd-dock .gd-avatar{width:28px;height:28px;font-size:16px}',
    '.gd-dock .gd-body{flex:1 1 auto}',
    '.gd-dock:not(.gd-open) .gd-body{display:flex;align-items:baseline;gap:6px}',
    '.gd-dock:not(.gd-open) .gd-head{flex:0 0 auto;margin:0}',
    '.gd-dock:not(.gd-open) .gd-name{display:none}',
    '.gd-dock:not(.gd-open) .gd-text{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.gd-dock.gd-open{align-items:flex-start;padding-top:8px;padding-bottom:9px}',
    '.gd-dock .gd-x{top:0;right:0;width:44px;height:44px;border-radius:8px;background:transparent}',
    '.gd-dock .gd-x::before{content:"";position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-7px 0 0 -5px;border-right:2px solid #F7F9FB;border-bottom:2px solid #F7F9FB;transform:rotate(45deg)}',
    '.gd-dock.gd-open .gd-x::before{margin-top:-2px;transform:rotate(-135deg)}',
    '.gd-dock.gd-new{animation:gd-new 1.1s ease-out 2}',
    '.gd-bubble.gd-inline.gd-dock{position:relative;top:auto;left:auto;right:auto;margin:0 0 10px;box-shadow:none;z-index:auto}',
    // The arrival flash rings the chip from inside its edge: it never paints
    // over the findings under the slot, nor shows as a bar at the panel's
    // top once the slot has scrolled out of sight. It rang the outside, 10 px
    // round the chip, over the card's top.
    '@keyframes gd-new{0%{box-shadow:inset 0 0 0 0 rgba(143,179,217,.85)}100%{box-shadow:inset 0 0 0 10px rgba(143,179,217,0)}}',
    '@media (prefers-reduced-motion: reduce){.gd-dock.gd-new{animation:none}}'
].join('\n');

// Create global instance
window.dialogueSystem = new DialogueSystem();

document.addEventListener('DOMContentLoaded', () => {
    window.dialogueSystem.init();
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DialogueSystem;
}
