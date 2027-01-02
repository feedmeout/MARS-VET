/**
 * Student-tier i18n catalogue (login, landing and student app)
 * ------------------------------------------------------------
 * Drives EN/EL string switching for every page that loads it:
 * `student-login.html`, `teacher-login.html`, `index.html` (the student
 * app) and `student-progress.html`. A flat key→{en, el} map plus a
 * single `applyLoginLanguage(lang)` that walks `[data-i18n]` /
 * `[data-i18n-html]` / `[data-i18n-placeholder]` / `[data-i18n-title]` /
 * `[data-i18n-aria-label]` attributes and substitutes the resolved
 * string.
 *
 * The walker only reaches static markup. JS modules on those pages
 * (app.js's `window.i18nT`, ms-states.js, session-resume.js,
 * offline-manager.js, leaderboard-ui.js, tour-steps.js, …) resolve
 * their keys from the same table through `window.LoginI18n.map`, so
 * most keys below (app.*, writing.*, submit-review.*, leaderboard.*,
 * progress.*, tour.*, consent.*, …) belong to the student app and
 * progress page, not to the two login screens — editing login-i18n.js
 * changes the whole student tier.
 *
 * Persists choice to `marsvet_language` localStorage so it survives
 * navigation between login → consent → hub.
 *
 * Greek translations are rewriteable without code changes — just edit
 * the map below.
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'marsvet_language';
    const DEFAULT_LANG = 'en';

    const i18n = {
        // ====== Common (shared by student + teacher login) ======
        marsvet:                { en: 'MARS-VET',                              el: 'MARS-VET' },
        loading:                { en: 'Loading…',                              el: 'Φόρτωση…' },
        // Shared "Please wait…" used by both login forms' setLoading
        // helper when a submit button is mid-flight. Without an EL
        // translation, an EL-language student/teacher submitting the
        // login form sees an English "Please wait..." flash before the
        // result, which broke the otherwise-Greek surface.
        'common.pleaseWait':    { en: 'Please wait…',                          el: 'Παρακαλώ περιμένετε…' },
        // Vocab popup close button (legacy modal that fires when the
        // term isn't in the MarsVocab dictionary). The button itself
        // is the unicode "×"; the key below is the aria-label so screen
        // readers announce "Close" in the active language.
        'vocab.close':          { en: 'Close',                                 el: 'Κλείσιμο' },
        emailLabel:             { en: 'Email Address',                         el: 'Διεύθυνση Email' },
        emailPlaceholder:       { en: 'your@email.com',                        el: 'your@email.com' },
        passwordLabel:          { en: 'Password',                              el: 'Κωδικός Πρόσβασης' },
        passwordPlaceholder:    { en: 'Your password',                         el: 'Ο κωδικός σας' },
        signInBtn:              { en: 'Sign In',                               el: 'Σύνδεση' },
        continueWithGoogle:     { en: 'Continue with Google',                  el: 'Συνέχεια με Google' },
        orDivider:              { en: 'or',                                    el: 'ή' },
        moreOptions:            { en: 'Other ways to get in',                  el: 'Άλλοι τρόποι εισόδου' },
        anonNameHeader:         { en: 'No account?',                       el: 'Δεν έχεις λογαριασμό;' },
        anonNameHelper:         { en: 'Enter your name to start. Your teacher can link your account later.', el: 'Γράψε το όνομά σου για να ξεκινήσεις. Ο/Η εκπαιδευτικός σου μπορεί να συνδέσει τον λογαριασμό σου αργότερα.' },
        anonNamePlaceholder:    { en: 'Your name',                             el: 'Το όνομά σου' },
        anonNameBtn:            { en: 'Start',                                 el: 'Έναρξη' },
        forgotPassword:         { en: 'Forgot password?',                      el: 'Ξεχάσατε τον κωδικό;' },
        rememberPassword:       { en: 'Remember your password?',               el: 'Θυμάστε τον κωδικό σας;' },
        signInLink:             { en: 'Sign in',                               el: 'Σύνδεση' },
        sendResetLink:          { en: 'Send Reset Link',                       el: 'Αποστολή Συνδέσμου Επαναφοράς' },
        fullNameLabel:          { en: 'Full Name',                             el: 'Ονοματεπώνυμο' },
        fullNamePlaceholder:    { en: 'Your name',                             el: 'Το όνομά σας' },
        passwordMin:            { en: 'Min. 6 characters',                     el: 'Τουλάχιστον 6 χαρακτήρες' },
        createAccountBtn:       { en: 'Create Account',                        el: 'Δημιουργία Λογαριασμού' },
        alreadyHaveAccount:     { en: 'Already have an account?',              el: 'Έχετε ήδη λογαριασμό;' },
        signOut:                { en: 'Sign out',                              el: 'Αποσύνδεση' },
        // The same labels on the STUDENT sign-in page (student-login.html),
        // which speaks to a student in the singular, as the whole student app
        // does; the keys above stay polite for teacher-login.html.
        'student.passwordPlaceholder':  { en: 'Your password',                 el: 'Ο κωδικός σου' },
        'student.forgotPassword':       { en: 'Forgot password?',              el: 'Ξέχασες τον κωδικό;' },
        'student.rememberPassword':     { en: 'Remember your password?',       el: 'Θυμάσαι τον κωδικό σου;' },
        'student.alreadyHaveAccount':   { en: 'Already have an account?',      el: 'Έχεις ήδη λογαριασμό;' },
        'student.fullNamePlaceholder':  { en: 'Your name',                     el: 'Το όνομά σου' },
        'student.resetWelcome':         { en: 'Enter your email and we will send you a reset link.',
                                          el: 'Γράψε το email σου και θα σου στείλουμε σύνδεσμο για νέο κωδικό.' },
        'student.pleaseWait':           { en: 'Please wait…',                  el: 'Περίμενε λίγο…' },
        'student.auth.err.tooManyRequests': { en: 'Too many attempts. Try again later.', el: 'Πάρα πολλές προσπάθειες. Δοκίμασε ξανά αργότερα.' },
        'student.auth.err.userDisabled': { en: 'Your account is switched off. Ask your teacher.', el: 'Ο λογαριασμός σου είναι απενεργοποιημένος. Ρώτησε τον/την εκπαιδευτικό σου.' },
        'student.auth.err.network':     { en: 'Network error. Check your connection.', el: 'Πρόβλημα δικτύου. Έλεγξε τη σύνδεσή σου.' },
        'student.auth.err.generic':     { en: 'Sign in failed. Please try again.', el: 'Η σύνδεση απέτυχε. Δοκίμασε ξανά.' },

        'student.auth.err.guest':                  { en: 'Sign-in has not been set up here. You can still use the app as a guest.', el: 'Η σύνδεση δεν έχει ρυθμιστεί εδώ. Μπορείς να χρησιμοποιήσεις την εφαρμογή ως επισκέπτης.' },

        // ====== Student-specific ======
        studentTitle:           { en: 'Student Portal',                                                el: 'Πύλη Μαθητή' },
        studentTitleTab:        { en: 'MARS-VET — Student Login',                                      el: 'MARS-VET — Σύνδεση Μαθητή' },
        newStudent:             { en: 'New student?',                                                  el: 'Νέος μαθητής;' },
        createAccountLink:      { en: 'Create account',                                                el: 'Δημιουργία λογαριασμού' },
        tryTheApp:              { en: 'Just want to try the app?',                                     el: 'Θέλεις απλώς να δοκιμάσεις την εφαρμογή;' },
        continueAsGuest:        { en: 'Continue as Guest',                                             el: 'Συνέχεια ως Επισκέπτης' },
        guestNote:              { en: 'As a guest you practise outside your class team, and nothing is collected for research.',
                                  el: 'Ως επισκέπτης κάνεις εξάσκηση εκτός της ομάδας της τάξης σου και δεν συλλέγεται τίποτα για ερευνητικούς σκοπούς.' },
        areYouTeacher:          { en: 'Are you a teacher?',                                            el: 'Είστε εκπαιδευτικός;' },
        teacherLoginLink:       { en: 'Teacher Login',                                                 el: 'Σύνδεση Εκπαιδευτικού' },
        startLearning:          { en: 'Start Learning',                                                el: 'Έναρξη Μάθησης' },
        welcomeBack:            { en: 'Welcome back!',                                                 el: 'Καλώς ήρθες ξανά!' },
        welcome:                { en: 'Welcome!',                                                      el: 'Καλώς ήρθες!' },

        // Session join (student joins a teacher's live classSessions doc)
        sessionJoinHeader:      { en: 'Joining a class session?',                                      el: 'Μπαίνεις σε μάθημα της τάξης;' },
        sessionJoinHelper:      { en: 'Enter the class code your teacher is showing.',                  el: 'Γράψε τον κωδικό τάξης που δείχνει ο/η εκπαιδευτικός σου.' },
        sessionJoinPlaceholder: { en: 'MARS-XXXX',                                                     el: 'MARS-XXXX' },
        sessionJoinBtn:         { en: 'Join Class',                                                    el: 'Σύνδεση στην Τάξη' },
        sessionJoinSuccess:     { en: 'Joined class:',                                                 el: 'Μπήκες στην τάξη:' },
        sessionJoinErrInvalidFormat: { en: 'Class code looks like MARS-ABCD (4 letters or numbers after the dash).', el: 'Ο κωδικός τάξης έχει τη μορφή MARS-ABCD (4 γράμματα ή αριθμοί μετά την παύλα).' },
        sessionJoinErrNotFound: { en: 'No active session with that code. Check the code with your teacher.',           el: 'Δεν υπάρχει ενεργό μάθημα με αυτόν τον κωδικό. Έλεγξε τον κωδικό με τον/την εκπαιδευτικό σου.' },
        sessionJoinErrInactive: { en: 'That session is no longer active.',                              el: 'Αυτό το μάθημα δεν είναι πλέον ενεργό.' },
        sessionJoinErrFirebase: { en: 'Could not reach the server. Check your connection and try again.', el: 'Δεν ήταν δυνατή η σύνδεση με τον διακομιστή. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.' },
        sessionJoinErrAuth:     { en: 'Sign-in failed. Try again or continue without joining.',          el: 'Η σύνδεση απέτυχε. Δοκίμασε ξανά ή συνέχισε χωρίς να μπεις στην τάξη.' },

        // ====== Teacher-specific ======
        teacherTitle:           { en: 'Teacher Portal',                                                el: 'Πύλη εκπαιδευτικού' },
        teacherTitleTab:        { en: 'MARS-VET — Teacher Login',                                     el: 'MARS-VET — Σύνδεση εκπαιδευτικού' },
        newTeacher:             { en: 'New teacher?',                                                  el: 'Νέος εκπαιδευτικός;' },
        areYouStudent:          { en: 'Are you a student?',                                            el: 'Είσαι μαθητής;' },
        studentLoginLink:       { en: 'Student Login',                                                 el: 'Σύνδεση μαθητή' },
        teacherPinLabel:        { en: 'Teacher PIN',                                                   el: 'PIN εκπαιδευτικού' },
        activateAccount:        { en: 'Activate Account',                                              el: 'Ενεργοποίηση λογαριασμού' },
        noPinHelp:              { en: "No PIN? Contact your administrator.",                  el: 'Δεν έχετε PIN; Επικοινωνήστε με τον διαχειριστή σας.' },
        useDifferentAccount:    { en: 'Use different account',                                          el: 'Χρήση διαφορετικού λογαριασμού' },
        pinWelcome:             { en: 'Welcome! Enter the Teacher PIN provided by your administrator. If you are applying for a teacher account, the administrator will need to approve your request.', el: 'Καλωσορίσατε! Πληκτρολογήστε το PIN εκπαιδευτικών που σας έδωσε ο διαχειριστής. Αν ζητάτε λογαριασμό εκπαιδευτικού, θα χρειαστεί να εγκρίνει το αίτημά σας ο διαχειριστής.' },
        // Pending-approval screen: a non-admin teacher who entered the correct
        // PIN waits here until the administrator approves their account.
        pendingTitle:           { en: 'Waiting for approval',                                           el: 'Αναμονή έγκρισης' },
        pendingBody:            { en: "Your PIN was accepted. Your teacher account now needs to be approved by the administrator before you can sign in. You'll be able to log in as soon as they approve it — no need to register again.", el: 'Το PIN έγινε δεκτό. Ο λογαριασμός σας πρέπει τώρα να εγκριθεί από τον διαχειριστή πριν μπορέσετε να συνδεθείτε. Θα μπορείτε να συνδεθείτε μόλις τον εγκρίνει — δεν χρειάζεται να εγγραφείτε ξανά.' },
        pendingSignOut:         { en: 'Sign out',                                                        el: 'Αποσύνδεση' },
        // Confirm-your-e-mail screen: an e-mail/password account confirms its
        // address before it asks for access (the text itself is the page's).
        teacherVerifyCheck:     { en: "I've confirmed my e-mail",                                        el: 'Επιβεβαίωσα το e-mail μου' },
        teacherVerifyResend:    { en: 'Send the link again',                                             el: 'Αποστολή του συνδέσμου ξανά' },
        resetWelcome:           { en: 'Enter your email and we will send you a reset link.',            el: 'Εισάγετε το email σας και θα σας στείλουμε σύνδεσμο επαναφοράς.' },

        // Session resume banner (sticky banner showing current class link)
        sessionResumeActive:    { en: 'In class:',                                                     el: 'Στην τάξη:' },
        sessionResumeEnded:     { en: 'Your class session has ended.',                                 el: 'Το μάθημα της τάξης σου τελείωσε.' },
        sessionResumePaused:    { en: 'Your teacher has paused the class.',                            el: 'Ο/Η εκπαιδευτικός σου σταμάτησε προσωρινά το μάθημα.' },
        sessionResumeLeave:     { en: 'Leave',                                                         el: 'Έξοδος' },
        sessionResumeContinue:  { en: 'Continue independently',                                        el: 'Συνέχισε μόνος/η σου' },

        // ====== Designed moments & states ======
        // §1  .ms-state-not-found  (class code not recognised)
        'state-not-found.eyebrow':    { en: 'Code not recognised',                                     el: 'Ο κωδικός δεν αναγνωρίστηκε' },
        'state-not-found.title':      { en: "That class code does not match",                           el: 'Αυτός ο κωδικός δεν αντιστοιχεί' },
        'state-not-found.body':       { en: 'Class codes always start with MARS- followed by 4 characters — for example, MARS-A4F2. Double-check the code on your teacher\'s board.', el: 'Οι κωδικοί αρχίζουν πάντα με MARS- και ακολουθούν 4 χαρακτήρες — π.χ. MARS-A4F2. Έλεγξε ξανά τον κωδικό στον πίνακα.' },
        'state-not-found.cta':        { en: 'Try again',                                               el: 'Δοκίμασε ξανά' },

        // §1  .ms-state-empty  (no scenarios unlocked yet)
        'state-empty.eyebrow':        { en: 'Nothing here',                                        el: 'Δεν υπάρχει τίποτα ακόμη' },
        'state-empty.title':          { en: 'No scenarios unlocked',                               el: 'Κανένα σενάριο δεν έχει ξεκλειδωθεί' },
        'state-empty.body':           { en: "Your teacher will unlock scenarios in class. They will appear here when they are available for your subject.", el: 'Ο/Η εκπαιδευτικός σου ξεκλειδώνει σενάρια στην τάξη. Θα τα δεις εδώ μόλις γίνουν διαθέσιμα για το μάθημά σου.' },

        // §1  .ms-state-permission  (a browser permission was refused).
        // Nothing renders the permission card today. The AR view is a 2D scene and
        // opens no camera, so the copy names no camera, and no host name:
        // the same build is served from more than one domain.
        'state-permission.eyebrow':   { en: 'Permission blocked',                                      el: 'Η άδεια απορρίφθηκε' },
        'state-permission.title':     { en: 'The browser blocked a permission MARS-VET asked for',     el: 'Ο περιηγητής απέρριψε μια άδεια που ζήτησε το MARS-VET' },
        'state-permission.body':      { en: "Open your browser's site settings, allow the site, then refresh the page.", el: 'Άνοιξε τις ρυθμίσεις ιστότοπου του περιηγητή σου, επίτρεψε αυτόν τον ιστότοπο και μετά ανανέωσε τη σελίδα.' },
        'state-permission.cta':       { en: 'Back to scenarios',                                       el: 'Επιστροφή στα σενάρια' },

        // §1  .ms-state-offline
        'state-offline.eyebrow':      { en: 'Offline · saved locally',                                 el: 'Εκτός σύνδεσης · αποθηκευμένο τοπικά' },
        'state-offline.title':        { en: "Your work is safe — it will sync when you are back online", el: 'Η εργασία σου είναι ασφαλής — θα συγχρονιστεί μόλις επανέλθει η σύνδεση' },
        'state-offline.body':         { en: "You can keep writing. Your team's response is held on the device, and it will upload automatically the moment the connection returns.", el: 'Μπορείς να συνεχίσεις να γράφεις. Η απάντηση της ομάδας μένει στη συσκευή και θα σταλεί αυτόματα μόλις επανέλθει η σύνδεση.' },

        // §1  .ms-state-completed  (scenario already complete)
        'state-completed.eyebrow':    { en: 'Already complete',                                        el: 'Έχει ήδη ολοκληρωθεί' },
        'state-completed.title':      { en: 'Your team finished the scenario',                        el: 'Η ομάδα σου ολοκλήρωσε αυτό το σενάριο' },
        'state-completed.body':       { en: 'You can re-read your submissions and revisit the vocabulary, but the responses are locked.', el: 'Μπορείς να ξαναδιαβάσεις τις απαντήσεις και το λεξιλόγιο, αλλά οι απαντήσεις είναι κλειδωμένες.' },
        'state-completed.cta':        { en: 'Review submissions',                                     el: 'Δες τις απαντήσεις' },
        // A visible Close control: clicking the backdrop is announced to
        // nobody and a keyboard user cannot reach it.
        'state-completed.close':      { en: 'Close',                                                  el: 'Κλείσιμο' },

        // §2  .ms-submit-review  (pre-submit checklist + 30s undo)
        // The eyebrow names no role, because the student who wrote the report
        // is not always the Recorder.
        'submit-review.eyebrow':      { en: 'Review before sending',                                  el: 'Έλεγχος πριν την αποστολή' },
        'submit-review.title':        { en: "Submit your team's response?",                            el: 'Να σταλεί η αναφορά της ομάδας;' },
        'submit-review.vocab-used':   { en: 'Used {count} vocabulary words',                          el: 'Μπήκαν {count} λέξεις από το λεξιλόγιο' },
        'submit-review.vocab-used.none': { en: 'Used 0 vocabulary words',                             el: 'Δεν μπήκε καμία λέξη από το λεξιλόγιο' },
        'submit-review.vocab-used.one': { en: 'Used 1 vocabulary word',                               el: 'Μπήκε 1 λέξη από το λεξιλόγιο' },
        // Roles taken in the team, in plain words: "role seats filled" read
        // as the form's role lines being filled (p4).
        'submit-review.roles-contrib': { en: 'All {count} roles are taken in your team',               el: 'Και οι {count} ρόλοι είναι πιασμένοι στην ομάδα σου' },
        'submit-review.roles-partial': { en: 'Roles taken in your team: {contributed} of {total}', el: 'Ρόλοι που έχει καλύψει η ομάδα σου: {contributed} από {total}' },
        'submit-review.length-ok':    { en: 'Length: {count} words',                                  el: 'Μήκος: {count} λέξεις' },
        'submit-review.length-short': { en: 'Length below recommended ({count} / {target} words)',    el: 'Πιο σύντομη από όσο προτείνεται ({count} / {target} λέξεις)' },
        'submit-review.optional':     { en: 'optional',                                                el: 'προαιρετικό' },
        // A fill-in slip: its blanks instead of a word target, and a question
        // when some are still empty.
        'submit-review.blanks-all':   { en: 'All blanks filled: {total}',                              el: 'Συμπληρώθηκαν όλα τα κενά: {total}' },
        'submit-review.blanks-some':  { en: 'Blanks filled: {filled} of {total}',                      el: 'Συμπληρωμένα κενά: {filled} από {total}' },
        'submit-review.empty-one':    { en: '1 blank is still empty. Send anyway?',                   el: '1 κενό είναι ακόμα άδειο. Τη στέλνεις έτσι;' },
        'submit-review.empty-some':   { en: '{n} blanks are still empty. Send anyway?',               el: '{n} κενά είναι ακόμα άδεια. Τη στέλνεις έτσι;' },
        'submit-review.send-anyway':  { en: 'Send anyway',                                            el: 'Στείλε την έτσι' },
        'writing.teamResponse.placeholder': { en: 'Work together as a team to complete the writing task. Use the checklist above to guide your response.',
                                              el: 'Δούλεψε με την ομάδα σου πάνω στην εργασία γραφής. Η λίστα πιο πάνω σε βοηθά να γράψεις την απάντηση.' },
        'writing.teamResponse.noList': { en: 'Write your team’s response here.',
                                         el: 'Γράψε εδώ την απάντηση της ομάδας σου.' },
        'writing.plainTask':           { en: 'Write your team’s report for the station: what you found, what you decided and why.',
                                         el: 'Γράψε την αναφορά της ομάδας σου για τον σταθμό: τι βρήκε, τι αποφάσισε και γιατί.' },
        'writing.open.received':      { en: 'Response submitted', el: 'Η απάντηση υποβλήθηκε' },
        'writing.open.scope':         { en: 'Your teacher will assess how well your writing meets the task.',
                                        el: 'Ο/Η εκπαιδευτικός σου θα αξιολογήσει πόσο καλά ανταποκρίνεται το κείμενό σου στο ζητούμενο.' },
        // The same box, seen by someone who cannot type in it.
        'writing.teamResponse.watching': { en: 'Your Recorder writes here. Their answer appears as they type — share what you found so it goes in.',
                                           el: 'Εδώ γράφει ο Καταγραφέας σου. Η απάντησή του εμφανίζεται καθώς γράφει — μοιράσου ό,τι βρήκες για να μπει μέσα.' },
        'writing.whatToInclude':      { en: 'What to Include:',                                       el: 'Τι να βάλεις:' },
        'writing.sentenceStarters':   { en: 'Sentence starters',                                      el: 'Για να ξεκινήσεις' },
        // The report form, every class (app.js): the count beside Submit,
        // «Γράψε στα αγγλικά» over an English form in the Greek app, and the
        // one section the writing supports fold into.
        'writing.fillCount':          { en: '{filled} of {total} blanks filled',                      el: '{filled} από {total} κενά συμπληρωμένα' },
        'writing.fillCount.one':      { en: '{filled} of {total} blank filled',                       el: '{filled} από {total} κενό συμπληρωμένο' },
        'writing.wordCount':          { en: '{n} words',                                              el: '{n} λέξεις' },
        'writing.wordCount.one':      { en: '{n} word',                                               el: '{n} λέξη' },
        'writing.writeInEnglish':     { en: 'Write in English',                                       el: 'Γράψε στα αγγλικά' },
        'writing.help.title':         { en: 'Help me write',                                          el: 'Βοήθεια για το γράψιμο' },
        // Writing supports: the toggles the week's scaffolding level allows,
        // each starting as the class's CEFR level says (app.js
        // _renderWritingSupports). The worked example itself stays English,
        // the target language; only its label and note are translated.
        'writing.supports.label':     { en: 'Writing supports',                                       el: 'Βοηθήματα γραφής' },
        'writing.supports.wordBank':  { en: 'Word bank',                                              el: 'Τράπεζα λέξεων' },
        'writing.supports.words':     { en: 'Words',                                                  el: 'Λέξεις' },
        'writing.supports.starters':  { en: 'Sentence starters',                                      el: 'Για να ξεκινήσεις' },
        'writing.supports.tapBlank':  { en: 'Tap a blank first',                                        el: 'Πάτα πρώτα ένα κενό' },
        'writing.supports.example':   { en: 'Worked example',                                         el: 'Υπόδειγμα' },
        'writing.supports.hints':     { en: 'Hints',                                                  el: 'Υποδείξεις' },
        'writing.supports.wordBankHelp': { en: 'Tap a word to add it where you are writing.',        el: 'Πάτησε μια λέξη για να την προσθέσεις εκεί που γράφεις.' },
        'writing.supports.exampleNote': { en: "A model text for a similar case, in the same format. Use it as a guide, then write your team's own text.",
                                          el: 'Ένα πρότυπο κείμενο για μια παρόμοια περίπτωση, στην ίδια μορφή. Χρησιμοποίησέ το ως οδηγό· μετά η ομάδα σου γράφει το δικό της κείμενο.' },
        'writing.teamResponseLabel':  { en: 'Team Response:',                                         el: 'Απάντηση ομάδας:' },
        'narrative.castVoteFirst':    { en: 'Please cast your vote first!',                            el: 'Ψήφισε πρώτα!' },
        'submit-review.cancel':       { en: 'Keep editing',                                            el: 'Συνέχισε να γράφεις' },
        'submit-review.submit':       { en: 'Submit response',                                         el: 'Στείλε την αναφορά' },
        'submit-review.sent-label':   { en: 'Response sent · your team can still undo',               el: 'Η αναφορά στάλθηκε · η ομάδα μπορεί ακόμα να κάνει αναίρεση' },
        'submit-review.unconfirmed':  { en: 'Delivery unconfirmed · you can still undo',                el: 'Η αποστολή δεν έχει επιβεβαιωθεί · μπορείς ακόμα να κάνεις αναίρεση' },
        // Role-aware strip labels. The .ms-review-undo strip
        // appears on all four teammates' devices while a submission is
        // in its 30s pending window; the Recorder sees `sent`, the other
        // three see `sent-team`.
        'submit-review.sent':         { en: 'Response sent · your team can still undo',               el: 'Η αναφορά στάλθηκε · η ομάδα μπορεί ακόμα να κάνει αναίρεση' },
        'submit-review.sent-team':    { en: 'Recorder submitted · your team has 30 s to undo',        el: 'Την έστειλε ο Καταγραφέας · η ομάδα έχει 30 δευτ. για αναίρεση' },
        // The two cases the strip could not say before. `sent-by` is
        // the no-Recorder fallback, where a teammate submits and naming the
        // Recorder would name someone who is not there; `sent-teammate` is a
        // pending doc written before submittedByRole existed. {role} is
        // substituted after translation so Greek can place it.
        'submit-review.sent-by':      { en: '{role} submitted · your team has 30 s to undo',          el: 'Την έστειλε ο {role} · η ομάδα έχει 30 δευτ. για αναίρεση' },
        'submit-review.sent-teammate': { en: 'A teammate submitted · your team has 30 s to undo',     el: 'Την έστειλε ένας συμπαίκτης · η ομάδα έχει 30 δευτ. για αναίρεση' },
        'submit-review.undo':         { en: 'Undo',                                                    el: 'Αναίρεση' },
        'submit-review.countdown-suffix': { en: 's',                                                   el: '\u00a0δ.' },
        'submit-review.announce-time': { en: '{seconds} seconds remaining to undo',                    el: 'απομένουν {seconds} δευτερόλεπτα για αναίρεση' },
        'submit-review.announce-final': { en: 'Seconds until submission is final: {seconds}',         el: 'Δευτερόλεπτα μέχρι την οριστική αποστολή: {seconds}' },

        // Submit-gate alerts: refuse a structured-template
        // submission with zero filled fields, and the plain-textarea
        // counterpart. Both are surfaced via window.alert from
        // submitWritingTask, so they need to be ready before that call.
        'submit-gate.empty-template':  { en: 'Your team has not filled in any part of the template. Discuss the answer together and fill at least the key blanks before submitting.',
                                          el: 'Η ομάδα σου δεν έχει συμπληρώσει τίποτα στη φόρμα ακόμα. Συζήτησε την απάντηση με την ομάδα σου και συμπλήρωσε τουλάχιστον τα βασικά κενά πριν τη στείλεις.' },
        'submit-gate.empty-textarea':  { en: "Type your team's answer before submitting.",
                                          el: 'Γράψε την απάντηση της ομάδας πριν τη στείλεις.' },

        // Writing-report grading feedback (collaboration-ui.js
        // createIntegrationFeedback). Header tiers are honest: strong only
        // when checked answers match the scene, a neutral tier when nothing
        // could be validated — never a celebratory header for junk input.
        // The "Next steps" block was removed, so the feedback panel is now purely a
        // SUMMARY of a submission that is already final. Every tier therefore
        // states what was found and stops: no "revise", no "before the report
        // is complete", nothing the team is expected to act on here.
        // Mirrored in hub-i18n.js and by the inline fallbacks in
        // collaboration-ui.js — all three must be changed together.
        // Each header says what it measures, a report check, because the
        // count under it is of matching answers, not of collaboration.
        'grading.header-strong':      { en: 'Report check: most answers match',
                                        el: 'Έλεγχος αναφοράς: οι περισσότερες απαντήσεις ταιριάζουν' },
        'grading.sub-strong':         { en: "Most checked answers match the scene evidence, and the report uses the team's shared information.",
                                        el: 'Οι περισσότερες ελεγμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής και η αναφορά αξιοποιεί τις κοινές πληροφορίες της ομάδας.' },
        'grading.header-mixed':       { en: 'Report check: some answers match',
                                        el: 'Έλεγχος αναφοράς: μερικές απαντήσεις ταιριάζουν' },
        'grading.sub-mixed':          { en: 'Some answers match the scene evidence; several others could not be confirmed.',
                                        el: 'Ορισμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής· αρκετές άλλες δεν επιβεβαιώθηκαν.' },
        // Honest header when every checked (factual) blank matched and the
        // whole deduction comes from role-integration: never blame "answers"
        // that were all correct — name the real gap (teammates' info).
        'grading.header-allmatch':    { en: 'Report check: all checked answers match',
                                        el: 'Έλεγχος αναφοράς: όλες οι ελεγμένες απαντήσεις ταιριάζουν' },
        'grading.sub-allmatch':       { en: "Every checked answer matches the scene evidence — the report just uses little of your teammates' information.",
                                        el: 'Κάθε ελεγμένη απάντηση ταιριάζει με τα στοιχεία της σκηνής — η αναφορά όμως αξιοποιεί λίγες από τις πληροφορίες των συμπαικτών σου.' },
        'grading.header-low':         { en: 'Report check: few answers match',
                                        el: 'Έλεγχος αναφοράς: λίγες απαντήσεις ταιριάζουν' },
        'grading.sub-low':            { en: 'Few answers could be confirmed against the scene evidence.',
                                        el: 'Λίγες απαντήσεις επιβεβαιώθηκαν από τα στοιχεία της σκηνής.' },
        'grading.header-unvalidated': { en: 'Report sent: not checked automatically',
                                        el: 'Η αναφορά στάλθηκε: δεν ελέγχθηκε αυτόματα' },
        'grading.sub-unvalidated':    { en: 'The response could not be checked automatically. Your teacher will review it.',
                                        el: 'Αυτή η απάντηση δεν ήταν δυνατό να ελεγχθεί αυτόματα. Ο εκπαιδευτικός σου θα την αξιολογήσει.' },
        // A report graded against its answer key: the count in so many words,
        // the blanks with no fixed answer that go to the teacher, and each
        // checked blank, matching, not matching or empty; beside a wrong or
        // empty blank one answer that matches, in English, and one line on
        // what else the percentage mixes in.
        'grading.check-count':        { en: 'Report check: {matched} of {total} checked answers match',
                                        el: 'Έλεγχος αναφοράς: {matched} από {total} ελεγμένες απαντήσεις ταιριάζουν' },
        'grading.check-open':         { en: '{n} more answers go to your teacher.',
                                        el: 'Άλλες {n} απαντήσεις πηγαίνουν στον εκπαιδευτικό σου.' },
        'grading.check-open-one':     { en: '1 more answer goes to your teacher.',
                                        el: 'Άλλη 1 απάντηση πηγαίνει στον εκπαιδευτικό σου.' },
        'grading.blanks-title':       { en: 'Checked answers',                                         el: 'Ελεγμένες απαντήσεις' },
        'grading.blank-right':        { en: 'matches',                                                 el: 'ταιριάζει' },
        'grading.blank-wrong':        { en: 'does not match the scene',                                el: 'δεν ταιριάζει με τη σκηνή' },
        'grading.blank-empty':        { en: 'left empty',                                              el: 'έμεινε κενό' },
        'result.blank-expected':      { en: 'A matching answer: “{answer}”',                           el: 'Μια απάντηση που ταιριάζει: «{answer}»' },
        'result.score-how':           { en: "The {score}% mixes the checked answers (most of it) with how full your other answers are and how much of your teammates' information the report uses.",
                                        el: 'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσο πλήρεις είναι οι άλλες απαντήσεις σου και πόσες πληροφορίες των συμπαικτών σου χρησιμοποιεί η αναφορά.' },
        'result.score-how-open':      { en: 'The {score}% mixes the checked answers (most of it) with how full your other answers are.',
                                        el: 'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσο πλήρεις είναι οι άλλες απαντήσεις σου.' },
        'result.score-how-team':      { en: "The {score}% mixes the checked answers (most of it) with how much of your teammates' information the report uses.",
                                        el: 'Το {score}% συνδυάζει τις ελεγμένες απαντήσεις (το μεγαλύτερο μέρος) με το πόσες πληροφορίες των συμπαικτών σου χρησιμοποιεί η αναφορά.' },

        // §3  .ms-completion  (scenario completion stamp)
        'completion.eyebrow':         { en: 'Scenario complete',                                       el: 'Το σενάριο ολοκληρώθηκε' },
        // The three totals arrive pre-formatted (value + pluralised unit via
        // the completion.n.* keys below) so "1 minutes" can never render.
        'completion.summary':         { en: '{locations} · {minutes} · {vocab}',                       el: '{locations} · {minutes} · {vocab}' },
        // "Stations", the station page's word (the Greek already said so).
        // The vocabulary total is the scenario's word lists, the words the
        // stations taught: "8 vocabulary words" beside "Used 0 vocabulary
        // words" in the review would read as a contradiction.
        'completion.n.location.one':  { en: '{n} station',                                             el: '{n} σταθμός' },
        'completion.n.location.other':{ en: '{n} stations',                                            el: '{n} σταθμοί' },
        'completion.n.minute.one':    { en: '{n} minute',                                              el: '{n} λεπτό' },
        'completion.n.minute.other':  { en: '{n} minutes',                                             el: '{n} λεπτά' },
        'completion.n.vocab.one':     { en: '{n} new word',                                            el: '{n} νέα λέξη' },
        'completion.n.vocab.other':   { en: '{n} new words',                                           el: '{n} νέες λέξεις' },
        // With the reports read: how many of them the reports used, so that
        // "8 new words" is never shown beside none used.
        'completion.n.vocabUsed.one': { en: '{used} of {n} new word in your reports',                  el: '{used} από {n} νέα λέξη στις αναφορές της ομάδας σου' },
        'completion.n.vocabUsed.other': { en: '{used} of {n} new words in your reports',               el: '{used} από {n} νέες λέξεις στις αναφορές της ομάδας σου' },
        'completion.route-label':     { en: 'Your route',                                              el: 'Η διαδρομή σου' },
        'completion.review':          { en: 'Review submissions',                                     el: 'Δες τις απαντήσεις' },
        'completion.continue':        { en: 'Continue',                                                el: 'Συνέχεια' },
        'completion.role.navigator':  { en: 'Navigator',                                               el: 'Πλοηγός' },
        'completion.role.narrator':   { en: 'Narrator',                                                el: 'Αφηγητής' },
        'completion.role.recorder':   { en: 'Recorder',                                                el: 'Καταγραφέας' },
        'completion.role.critic':     { en: 'Critic',                                                  el: 'Κριτικός' },
        // The role's mark on the completion card: its initial in the page's
        // language (two letters where two roles share one).
        'completion.mark.navigator':  { en: 'N',  el: 'Π' },
        'completion.mark.narrator':   { en: 'Na', el: 'Α' },
        'completion.mark.recorder':   { en: 'R',  el: 'Κ' },
        'completion.mark.critic':     { en: 'C',  el: 'Κρ' },
        // The completion seal's symbol in assets/illustrations.svg: the
        // stamp's words are drawn in it, so each language has its own.
        'completion.sealSymbol':      { en: 'seal-completion', el: 'seal-completion-el' },

        // §4  .ms-vocab-ribbon  (word-mastered ribbon)
        'vocab-ribbon.label':         { en: 'added to your glossary',                                  el: 'μπήκε στο γλωσσάρι σου' },
        'vocab-ribbon.see':           { en: 'See',                                                     el: 'Δες' },

        // §5  .ms-tracking-strip. Nothing shows it: the AR view is a 2D
        // scene and tracks no marker, so the copy names no marker either.
        'tracking-strip.msg':         { en: 'View interrupted · open AR View again',                  el: 'Η προβολή διακόπηκε · άνοιξε ξανά την Προβολή AR' },

        // §6  .ms-unlock-seal
        'unlock-seal.label':          { en: 'Unlocked',                                                el: 'Ξεκλειδώθηκε' },

        // ====== Scene illustrations ======
        // 6 scenes × (title + caption + 4 hotspot labels) = 36 keys.
        // Source of truth: assets/scenes-spec.json.

        // hvac-walk-in-cooler
        'scene.hvac-walk-in-cooler.title':            { en: 'Walk-in Cooler · Interior',                             el: 'Ψυκτικός Θάλαμος · Εσωτερικό' },
        'scene.hvac-walk-in-cooler.caption':          { en: 'Inspect the door seal, evaporator unit, thermometer, and floor drain.', el: 'Έλεγξε το λάστιχο πόρτας, τον εξατμιστή, το θερμόμετρο και το σιφόνι δαπέδου.' },
        'scene.hvac-walk-in-cooler.hotspot.1.label':  { en: 'Door gasket',                                            el: 'Λάστιχο πόρτας' },
        'scene.hvac-walk-in-cooler.hotspot.2.label':  { en: 'Evaporator unit',                                        el: 'Εξατμιστής' },
        'scene.hvac-walk-in-cooler.hotspot.3.label':  { en: 'Thermometer dial',                                       el: 'Θερμόμετρο' },
        'scene.hvac-walk-in-cooler.hotspot.4.label':  { en: 'Floor drain',                                            el: 'Σιφόνι δαπέδου' },

        // hvac-condenser-rooftop
        'scene.hvac-condenser-rooftop.title':            { en: 'Condenser Unit · Rooftop',                            el: 'Μονάδα Συμπυκνωτή · Οροφή' },
        'scene.hvac-condenser-rooftop.caption':          { en: 'Identify the fan, the service nameplate, the refrigerant lines, and the electrical disconnect.', el: 'Εντόπισε τον ανεμιστήρα, την πινακίδα τύπου, τις γραμμές ψυκτικού και τον διακόπτη απομόνωσης.' },
        'scene.hvac-condenser-rooftop.hotspot.1.label':  { en: 'Fan & grille',                                        el: 'Ανεμιστήρας & γρίλια' },
        'scene.hvac-condenser-rooftop.hotspot.2.label':  { en: 'Service nameplate',                                   el: 'Πινακίδα τύπου' },
        'scene.hvac-condenser-rooftop.hotspot.3.label':  { en: 'Refrigerant lines',                                   el: 'Γραμμές ψυκτικού' },
        'scene.hvac-condenser-rooftop.hotspot.4.label':  { en: 'Electrical disconnect',                               el: 'Διακόπτης απομόνωσης' },

        // hvac-service-panel
        'scene.hvac-service-panel.title':            { en: 'Service Panel · Interior',                                el: 'Πίνακας Σέρβις · Εσωτερικό' },
        'scene.hvac-service-panel.caption':          { en: 'Locate the main breaker, the contactor, the run capacitor, and the terminal strip.', el: 'Εντόπισε τον γενικό αυτόματο, τον ηλεκτρονόμο ισχύος, τον πυκνωτή λειτουργίας και την κλεμοσειρά.' },
        'scene.hvac-service-panel.hotspot.1.label':  { en: 'Main breaker (40 A)',                                     el: 'Γενικός αυτόματος (40 A)' },
        'scene.hvac-service-panel.hotspot.2.label':  { en: 'Contactor',                                                el: 'Ηλεκτρονόμος ισχύος' },
        'scene.hvac-service-panel.hotspot.3.label':  { en: 'Run capacitor',                                            el: 'Πυκνωτής λειτουργίας' },
        'scene.hvac-service-panel.hotspot.4.label':  { en: 'Terminal strip',                                           el: 'Κλεμοσειρά' },

        // tourism-hotel-reception
        'scene.tourism-hotel-reception.title':            { en: 'Hotel Reception · Front Desk',                       el: 'Υποδοχή Ξενοδοχείου · Ρεσεψιόν' },
        'scene.tourism-hotel-reception.caption':          { en: 'Welcome a guest at check-in. Practise greeting, key collection, and tourist-info exchange.', el: 'Καλωσόρισε έναν επισκέπτη στην άφιξη. Εξάσκησε χαιρετισμό, παραλαβή κλειδιού και πληροφορίες τουρισμού.' },
        'scene.tourism-hotel-reception.hotspot.1.label':  { en: 'Key cubbies',                                         el: 'Θυρίδες κλειδιών' },
        'scene.tourism-hotel-reception.hotspot.2.label':  { en: 'Reception computer',                                  el: 'Υπολογιστής υποδοχής' },
        'scene.tourism-hotel-reception.hotspot.3.label':  { en: 'Service bell',                                        el: 'Καμπανάκι' },
        'scene.tourism-hotel-reception.hotspot.4.label':  { en: 'Brochure rack',                                       el: 'Θήκη φυλλαδίων' },

        // tourism-restaurant-dining
        'scene.tourism-restaurant-dining.title':            { en: 'Restaurant · Dining Table',                         el: 'Εστιατόριο · Τραπέζι φαγητού' },
        'scene.tourism-restaurant-dining.caption':          { en: 'Set a table for two. Identify the place setting, glassware, centrepiece, and table number.', el: 'Στρώσε τραπέζι για δύο. Εντόπισε το σερβίτσιο, τα ποτήρια, το διακοσμητικό και τον αριθμό τραπεζιού.' },
        'scene.tourism-restaurant-dining.hotspot.1.label':  { en: 'Place setting',                                     el: 'Σερβίτσιο' },
        'scene.tourism-restaurant-dining.hotspot.2.label':  { en: 'Wine & water glasses',                              el: 'Ποτήρια κρασιού & νερού' },
        'scene.tourism-restaurant-dining.hotspot.3.label':  { en: 'Centrepiece',                                       el: 'Διακοσμητικό' },
        'scene.tourism-restaurant-dining.hotspot.4.label':  { en: 'Table number',                                      el: 'Αριθμός τραπεζιού' },

        // tourism-kitchen-pass
        'scene.tourism-kitchen-pass.title':            { en: 'Kitchen Pass · Service Window',                          el: 'Πάγκος Σερβιρίσματος · Κουζίνα' },
        'scene.tourism-kitchen-pass.caption':          { en: 'Read an order ticket, plate the dish, and call it for service.', el: 'Διάβασε το δελτίο παραγγελίας, στήσε το πιάτο και ειδοποίησε ότι είναι έτοιμο για σερβίρισμα.' },
        'scene.tourism-kitchen-pass.hotspot.1.label':  { en: 'Active ticket',                                          el: 'Ενεργό δελτίο' },
        'scene.tourism-kitchen-pass.hotspot.2.label':  { en: 'Heat lamp',                                              el: 'Θερμικός λαμπτήρας' },
        'scene.tourism-kitchen-pass.hotspot.3.label':  { en: 'Main dish',                                              el: 'Κυρίως πιάτο' },
        'scene.tourism-kitchen-pass.hotspot.4.label':  { en: 'Sauce bottle',                                           el: 'Σάλτσα' },

        // ====== First-time student tour ======
        // Pulled verbatim from preview.html's STRINGS constant. The
        // tour.js controller resolves the tour.* keys via window.i18nT.
        'tour.eyebrow':               { en: 'Quick tour',                                                  el: 'Σύντομη ξενάγηση' },
        'tour.back':                  { en: 'Back',                                                        el: 'Πίσω' },
        'tour.next':                  { en: 'Next',                                                        el: 'Επόμενο' },
        'tour.done':                  { en: 'Done',                                                        el: 'Τέλος' },
        'tour.skip-all':              { en: 'Skip tour',                                                   el: 'Παράλειψη ξενάγησης' },

        'tour.s1.title':              { en: 'Welcome to MARS-VET',                                         el: 'Καλώς ήρθες στο MARS-VET' },
        'tour.s1.body':               { en: 'A 90-second tour of four things you can do here. You can skip it any time.',
                                        el: 'Σύντομη ξενάγηση 90 δευτερολέπτων για τέσσερα πράγματα. Μπορείς να την παραλείψεις όποτε θέλεις.' },

        'tour.s2.title':              { en: 'Switch language any time',                                    el: 'Άλλαξε γλώσσα όποτε θέλεις' },
        'tour.s2.body':               { en: 'Tap the language button to switch between English and Greek. Your team can use either.',
                                        el: 'Πάτα ΕΛ για ελληνικά ή EN για αγγλικά. Η ομάδα σου μπορεί να χρησιμοποιεί όποια γλώσσα θέλει.' },

        'tour.s3.title':              { en: 'Make text bigger if you need',                                el: 'Μεγάλωσε το κείμενο αν το χρειάζεσαι' },
        'tour.s3.body':               { en: 'Three sizes — pick the most comfortable. It applies to the whole app.',
                                        el: 'Τρία μεγέθη — διάλεξε ό,τι σου ταιριάζει. Εφαρμόζεται σε όλη την εφαρμογή.' },

        'tour.s4.title':              { en: 'Pick your role',                                              el: 'Διάλεξε τον ρόλο σου' },
        'tour.s4.body':               { en: 'Your team has four roles — Navigator, Narrator, Recorder, Critic. Each of you takes one. If the page asks for a subject too, your teacher will tell you which.',
                                        el: 'Η ομάδα σου έχει τέσσερις ρόλους — Πλοηγός, Αφηγητής, Καταγραφέας, Κριτικός. Ο καθένας παίρνει έναν. Αν η σελίδα ζητήσει και μάθημα, ο/η εκπαιδευτικός θα σου πει ποιο.' },

        // Exit from the in-scenario (ar-screen) banner back to the list
        'ar.exitToScenarios':         { en: 'Scenarios',                                                   el: 'Σενάρια' },

        // Back from the scenario list to the team-setup landing screen.
        // Named after its destination: a bare "Back" made students think
        // they were being logged out when they landed on team setup.
        'scenarios.backToSetup':      { en: 'Team Setup',                                                  el: 'Η ομάδα σου' },
        'scenarios.backToSetup.aria': { en: 'Back to team setup',                                          el: 'Πίσω στην οθόνη «Η ομάδα σου»' },
        'scenarios.progress.aria':    { en: 'Progress and leaderboard',                                    el: 'Πρόοδος και κατάταξη' },
        'scenarios.week0':            { en: 'Training',                                                    el: 'Εκπαίδευση' },
        'scenarios.loadError':        { en: 'The scenarios could not be loaded. Check your connection and reload the page.', el: 'Δεν ήταν δυνατή η φόρτωση των σεναρίων. Έλεγξε τη σύνδεσή σου και φόρτωσε ξανά τη σελίδα.' },
        // Four roles operate in every team. A team of two pairs the Critic
        // with the Recorder, so its Critic option greys out; an open paired
        // option (teams of two and three) names the role that comes with it.
        'onboard.role.criticWithRecorder':      { en: '— held with the Recorder in a team of 2',      el: '— μαζί με τον Καταγραφέα σε ομάδα 2 ατόμων' },
        'onboard.role.criticWithRecorderToast': { en: 'In a team of 2 the Critic goes with the Recorder — pick the Recorder to hold both.', el: 'Σε ομάδα 2 ατόμων ο Κριτικός πάει μαζί με τον Καταγραφέα — διάλεξε τον Καταγραφέα για να έχεις και τους δύο.' },
        'onboard.role.pairWith':      { en: '— together with the {role} role',                             el: '— μαζί με τον ρόλο: {role}' },

        // Week 0 training guide (the "how the session works" strip shown on
        // practice scenarios above the role briefing).
        'train.title':                { en: 'Training mission — how the session works',                    el: 'Εκπαιδευτική αποστολή — πώς λειτουργεί' },
        'train.s1':                   { en: 'Read your card below. It is different for every role, on purpose', el: 'Διάβασε την κάρτα σου πιο κάτω. Είναι σκόπιμα διαφορετική για κάθε ρόλο' },
        // Symmetric-condition variants: that card has no “Your job” tab and
        // no share button, so the steps must not name them.
        'train.s1.sym':               { en: 'Everyone sees all four report pieces below; read yours aloud when it is your turn', el: 'Όλοι βλέπουν και τα τέσσερα κομμάτια της αναφοράς πιο κάτω· διάβασε το δικό σου δυνατά όταν έρθει η σειρά σου' },
        'train.s2':                   { en: 'Open AR View and tap each numbered circle. Make the call, choose a word in the Finding Builder, then record the finding.',    el: 'Άνοιξε την Προβολή AR και πάτα κάθε αριθμημένο κύκλο. Πάρε απόφαση. Στο «Συμπλήρωσε το εύρημα» διάλεξε τη λέξη και πάτα «Κατάγραψε το εύρημα».' },
        'train.s3':                   { en: 'Tell the team what your report piece says, then press “Mark shared with my team”', el: 'Πες στην ομάδα τι γράφει το κομμάτι σου και μετά πάτα «Το είπα στην ομάδα»' },
        'train.s3.sym':               { en: 'Talk through what you observed with your team before writing',       el: 'Συζήτησε με την ομάδα σου όσα είδες, πριν αρχίσει το γράψιμο' },
        'train.s4':                   { en: 'The Recorder types the form — everyone else watches it fill in live', el: 'Ο Καταγραφέας γράφει στη φόρμα — οι άλλοι τη βλέπουν να γεμίζει την ίδια ώρα' },
        'train.s5':                   { en: 'The Critic checks every field, then the Recorder submits',      el: 'Ο Κριτικός ελέγχει κάθε κενό και μετά ο Καταγραφέας στέλνει τη φόρμα' },

        'tour.s5.title':              { en: 'Tap Start when you\'re ready',                                el: 'Πάτα «Ξεκίνα» όταν είσαι έτοιμος/η' },
        // Roster auto-placement replaced the old code-entry flow: the teacher
        // adds each student to a team and the app joins it automatically —
        // there is no team code for the student to type any more.
        'tour.s5.body':               { en: 'Your teacher adds you to your team automatically. Once your role is set, tap Start to begin. Tap Done to close the tour.',
                                        el: 'Ο/Η εκπαιδευτικός σε βάζει αυτόματα στην ομάδα σου. Μόλις οριστεί ο ρόλος σου, πάτα «Ξεκίνα». Πάτα «Τέλος» για να κλείσεις την ξενάγηση.' },
        // Guest (declined consent) variant — guests are never rostered, so
        // the "teacher adds you" promise above would be false for them.
        'tour.s5.body.guest':         { en: 'As a guest you need no team — pick a subject and a role, then tap Start to practise solo. Tap Done to close the tour.',
                                        el: 'Ως επισκέπτης δεν χρειάζεσαι ομάδα — διάλεξε μάθημα και ρόλο και πάτα «Ξεκίνα» για να εξασκηθείς μόνος/η σου. Πάτα «Τέλος» για να κλείσεις την ξενάγηση.' },

        // "Show tutorial again" replay button in the consent-management area
        'tour.replay':                { en: 'Show tutorial again',                                         el: 'Δες ξανά την ξενάγηση' },

        // ====== Research consent screen (index.html) ======
        'consent.caption':            { en: 'Research consent',                                             el: 'Συναίνεση για την έρευνα' },
        // First screen a student sees — legal text plus three consent
        // checkboxes. Until the block below was added, the screen was English
        // only, even after the EL toggle on student-login was used.
        'consent.heading':            { en: 'Research Study Consent',                                       el: 'Συναίνεση Ερευνητικής Μελέτης' },
        'consent.subtitle':           { en: 'MARS-VET Learning Analytics Study',                            el: 'Μελέτη Ανάλυσης Μάθησης MARS-VET' },

        'consent.about.heading':      { en: 'About the Study',                                              el: 'Σχετικά με τη Μελέτη' },
        'consent.about.body':         { en: 'You are invited to participate in a research study examining collaborative learning in vocational education using mobile augmented reality technology.',
                                        el: 'Προσκαλείσαι να συμμετέχεις σε μια ερευνητική μελέτη που εξετάζει τη συνεργατική μάθηση στην επαγγελματική εκπαίδευση μέσω φορητής επαυξημένης πραγματικότητας.' },
        // The paper consent of a parent or guardian is the consent of record;
        // the choice on this screen is the student's own (js/consent-record.js).
        'consent.about.parent':       { en: 'If you are under 18, your parent or guardian also gives their consent on paper before you take part.',
                                        el: 'Αν είσαι κάτω των 18 ετών, πριν συμμετάσχεις δίνει γραπτή συναίνεση και ο γονέας ή κηδεμόνας σου.' },

        'consent.data.heading':       { en: 'What Data We Collect',                                         el: 'Ποια Δεδομένα Συλλέγουμε' },
        // The "data" sub-items use data-i18n-html so the <strong> labels
        // survive translation. The Greek text mirrors the EN structure
        // ("<strong>Label:</strong> description").
        'consent.data.interaction':   { en: '<strong>Interaction data:</strong> Button clicks, time spent on tasks, navigation patterns',
                                        el: '<strong>Δεδομένα αλληλεπίδρασης:</strong> Πατήματα κουμπιών, χρόνος στις εργασίες, μοτίβα πλοήγησης' },
        'consent.data.writing':       { en: '<strong>Writing samples:</strong> Your written responses during activities',
                                        el: '<strong>Δείγματα γραφής:</strong> Οι γραπτές απαντήσεις σου κατά τις δραστηριότητες' },
        'consent.data.collaboration': { en: '<strong>Collaboration metrics:</strong> Information sharing, turn-taking patterns',
                                        el: '<strong>Δείκτες συνεργασίας:</strong> Ανταλλαγή πληροφοριών, μοτίβα λήψης σειράς' },
        'consent.data.progress':      { en: '<strong>Learning progress:</strong> Scenario completion, vocabulary usage',
                                        el: '<strong>Πρόοδος μάθησης:</strong> Ολοκλήρωση σεναρίου, χρήση λεξιλογίου' },
        // What la-module.js getDeviceInfo() keeps on each session, and the
        // error report js/error-reporting.js sends for a consenting student.
        'consent.data.device':        { en: '<strong>Device details:</strong> Device type, screen size and language setting, and an error report if the app fails, so we can check that it works on your device',
                                        el: '<strong>Στοιχεία συσκευής:</strong> Τύπος συσκευής, μέγεθος οθόνης και ρύθμιση γλώσσας, καθώς και αναφορά σφάλματος αν η εφαρμογή παρουσιάσει πρόβλημα, ώστε να ελέγχουμε ότι λειτουργεί στη συσκευή σου' },

        'consent.use.heading':        { en: 'How Data Is Used',                                             el: 'Πώς Χρησιμοποιούνται τα Δεδομένα' },
        'consent.use.improve':        { en: 'To improve the learning experience',                           el: 'Για τη βελτίωση της εκπαιδευτικής εμπειρίας' },
        'consent.use.research':       { en: 'For academic research on collaborative learning',              el: 'Για ακαδημαϊκή έρευνα στη συνεργατική μάθηση' },
        // Pseudonymised, not anonymised: studentIdClaims links an account to
        // its S### code.
        'consent.use.pseudonymised':  { en: 'Your data is stored under a code, not your name',              el: 'Τα δεδομένα σου αποθηκεύονται με έναν κωδικό και όχι με το όνομά σου' },
        'consent.use.publish':        { en: 'Results may be published in academic papers',                  el: 'Τα αποτελέσματα μπορεί να δημοσιευτούν σε ακαδημαϊκές εργασίες' },

        'consent.rights.heading':     { en: 'Your Rights',                                                  el: 'Τα Δικαιώματά σου' },
        'consent.rights.voluntary':   { en: 'Participation is voluntary',                                   el: 'Η συμμετοχή είναι εθελοντική' },
        'consent.rights.withdraw':    { en: 'You can withdraw at any time without penalty',                 el: 'Μπορείς να αποσυρθείς οποτεδήποτε χωρίς συνέπειες' },
        'consent.rights.delete':      { en: 'You can request deletion of your data',                        el: 'Μπορείς να ζητήσεις τη διαγραφή των δεδομένων σου' },
        'consent.rights.grades':      { en: 'Your grades are not affected by participation',                el: 'Η βαθμολογία σου δεν επηρεάζεται από τη συμμετοχή' },

        'consent.checkbox.data':      { en: 'I consent to data collection for research purposes',           el: 'Συναινώ στη συλλογή δεδομένων για ερευνητικούς σκοπούς' },
        'consent.checkbox.publication': { en: 'I agree that results from my data may be published without my name',
                                        el: 'Συμφωνώ να δημοσιευτούν αποτελέσματα από τα δεδομένα μου χωρίς το όνομά μου' },

        // The information sheet carries the contacts and the retention
        // period; the notice points to it so the two cannot disagree.
        'consent.contact':            { en: '<strong>Questions?</strong> The study\'s information sheet, given to you at school, says whom to contact in the research team and how long the data is kept.',
                                        el: '<strong>Ερωτήσεις;</strong> Το ενημερωτικό έντυπο της μελέτης, που σου δόθηκε στο σχολείο, αναφέρει με ποιον από την ερευνητική ομάδα μπορείς να επικοινωνήσεις και για πόσο διάστημα φυλάσσονται τα δεδομένα.' },

        // The consent screen is reached signed in, so declining keeps the
        // student in class: it is no guest entry (the login page has that).
        'consent.btn.decline':        { en: 'Continue without the research',                                el: 'Συνέχεια χωρίς την έρευνα' },
        'consent.btn.accept':         { en: 'I Agree & Continue',                                           el: 'Συμφωνώ & Συνέχεια' },
        'consent.required.alert':     { en: 'Please check the required consent boxes to continue.',         el: 'Τσέκαρε τα απαιτούμενα κουτάκια συναίνεσης για να συνεχίσεις.' },

        'consent.footer':             { en: 'By clicking "I Agree & Continue", you confirm that you have read and understood the information above and voluntarily agree to participate.',
                                        el: 'Πατώντας «Συμφωνώ & Συνέχεια», επιβεβαιώνεις ότι έχεις διαβάσει και κατανοήσει αυτές τις πληροφορίες και συμφωνείς εθελοντικά να συμμετέχεις.' },

        // Access role badges shown under the student/teacher portal
        // titles. Previously hardcoded EN even on EL toggle.
        'studentAccessBadge':         { en: 'Student Access',                                              el: 'Πρόσβαση Μαθητή' },
        'teacherAccessBadge':         { en: 'Teacher Access',                                              el: 'Πρόσβαση Εκπαιδευτικού' },

        // Firebase auth error codes surfaced as inline alerts on the
        // student-login / teacher-login forms. Each entry mirrors the
        // hardcoded message in the JS auth-error map. Strings that the
        // user-visible flow needs every time (invalid email, wrong
        // password, account-not-found) are translated; transient /
        // edge-case codes (network, too-many-requests) too.
        'auth.err.userNotFound':      { en: 'No account found with the email you entered.',               el: 'Δεν βρέθηκε λογαριασμός με αυτό το email.' },
        'auth.err.wrongPassword':     { en: 'Incorrect password.',                                         el: 'Λανθασμένος κωδικός πρόσβασης.' },
        'auth.err.invalidEmail':      { en: 'Invalid email address.',                                      el: 'Μη έγκυρη διεύθυνση email.' },
        'auth.err.tooManyRequests':   { en: 'Too many attempts. Try again later.',                         el: 'Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά αργότερα.' },
        'auth.err.userDisabled':      { en: 'Your account is switched off. Contact the administrator.', el: 'Ο λογαριασμός σας είναι απενεργοποιημένος. Επικοινωνήστε με τον διαχειριστή.' },
        'auth.err.emailExists':       { en: 'An account with the email you entered already exists.',       el: 'Υπάρχει ήδη λογαριασμός με αυτό το email.' },
        'auth.err.emailExistsHint':   { en: 'The email you entered is already registered. Sign in below — or tap “Forgot password?” if you don’t remember it.', el: 'Αυτό το email έχει ήδη λογαριασμό. Συνδέσου παρακάτω — ή πάτα «Ξέχασες τον κωδικό;» αν δεν τον θυμάσαι.' },
        'auth.err.weakPassword':      { en: 'Password should be at least 6 characters.',                   el: 'Ο κωδικός πρέπει να είναι τουλάχιστον 6 χαρακτήρες.' },
        'auth.err.invalidCredential': { en: 'Invalid email or password.',                                  el: 'Μη έγκυρο email ή κωδικός πρόσβασης.' },
        'auth.err.network':           { en: 'Network error. Check your connection.',                       el: 'Σφάλμα δικτύου. Ελέγξτε τη σύνδεσή σας.' },
        'auth.err.generic':           { en: 'Sign in failed. Please try again.',                           el: 'Η σύνδεση απέτυχε. Δοκιμάστε ξανά.' },
        'auth.err.resetGeneric':      { en: 'Failed to send reset email.',                                 el: 'Δεν ήταν δυνατή η αποστολή του email επαναφοράς.' },
        'auth.err.registerGeneric':   { en: 'Failed to create account.',                                   el: 'Δεν ήταν δυνατή η δημιουργία λογαριασμού.' },
        'auth.err.nameTooShort':      { en: 'Please enter your real full name (at least 3 letters) — your teacher uses it to find you.', el: 'Γράψε το πραγματικό σου ονοματεπώνυμο (τουλάχιστον 3 γράμματα) — ο/η εκπαιδευτικός σε βρίσκει με αυτό.' },
        'auth.err.emailShape':        { en: 'That email address does not look complete. Use a real address like name@school.gr.', el: 'Η διεύθυνση email δεν φαίνεται πλήρης. Χρησιμοποίησε μια πραγματική διεύθυνση, π.χ. onoma@school.gr.' },
        'auth.err.passwordShort':     { en: 'The password needs at least 6 characters.',                   el: 'Ο κωδικός χρειάζεται τουλάχιστον 6 χαρακτήρες.' },
        'auth.err.connectionUnavailable': { en: 'Cannot reach the sign-in service', el: 'Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή' },
        'auth.err.firebaseUnavailable': { en: 'Cloud sign-in is unavailable. Continue as guest instead.',   el: 'Η σύνδεση δεν είναι διαθέσιμη τώρα. Συνέχισε ως επισκέπτης.' },
        // Google-specific guard: a student account tried to sign in as a
        // teacher (or vice versa). The two login flows want the message
        // to read like "the account is the other role"; the EN strings
        // already read correctly — both have to flip in EL too.
        'auth.err.studentForTeacher': { en: 'Your Google account is registered as a student. Use the Student Login instead.',
                                        el: 'Αυτός ο λογαριασμός Google είναι καταχωρημένος ως μαθητής. Χρησιμοποιήστε τη Σύνδεση Μαθητή.' },
        'auth.err.teacherForStudent': { en: 'Your Google account is registered as a teacher. Use the Teacher Login instead.',
                                        el: 'Αυτός ο λογαριασμός Google είναι καταχωρημένος ως εκπαιδευτικός. Χρησιμοποιήστε τη Σύνδεση Εκπαιδευτικού.' },
        // A teacher removed the student's account from the hub's Students tab (a
        // deletedStudents/{uid} tombstone exists) — sign-in is blocked
        // until the teacher restores it.
        'auth.err.accountRemoved':    { en: 'Your account has been removed by your teacher. If the removal was a mistake, ask your teacher to restore it.',
                                        el: 'Αυτός ο λογαριασμός έχει αφαιρεθεί από τον εκπαιδευτικό σου. Αν έγινε κατά λάθος, ζήτησέ του να τον επαναφέρει.' },
        // E-mail verification (student-login.html). Team access needs a
        // confirmed address, so an e-mail/password student is asked once.
        'verify.note':        { en: 'Confirm your e-mail to see your team. We sent a link to\n{email}\nOpen it, then come back here.',
                                el: 'Επιβεβαίωσε το e-mail σου για να δεις την ομάδα σου. Στείλαμε σύνδεσμο στο\n{email}\nΆνοιξέ τον και μετά γύρισε εδώ.' },
        'verify.check':       { en: 'I\'ve confirmed my e-mail',
                                el: 'Επιβεβαίωσα το e-mail μου' },
        'verify.resend':      { en: 'Send the link again',
                                el: 'Στείλε ξανά τον σύνδεσμο' },
        'verify.done':        { en: 'E-mail confirmed. Your team can find you now.',
                                el: 'Το e-mail επιβεβαιώθηκε. Η ομάδα σου μπορεί πλέον να σε βρει.' },
        'verify.notYet':      { en: 'Not confirmed yet. Open the link in the e-mail we sent, then try again.',
                                el: 'Δεν έχει επιβεβαιωθεί ακόμη. Άνοιξε τον σύνδεσμο στο e-mail που σου στείλαμε και δοκίμασε ξανά.' },
        'verify.checkFailed': { en: 'Could not check right now. Check your connection and try again.',
                                el: 'Δεν ήταν δυνατός ο έλεγχος αυτή τη στιγμή. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.' },
        'verify.sent':        { en: 'We sent the link again. Check your inbox and spam folder.',
                                el: 'Στείλαμε ξανά τον σύνδεσμο. Κοίτα τα εισερχόμενα και τα ανεπιθύμητα.' },
        'verify.sendFailed':  { en: 'The link could not be sent just now. Wait a minute and try again.',
                                el: 'Ο σύνδεσμος δεν στάλθηκε αυτή τη στιγμή. Περίμενε ένα λεπτό και δοκίμασε ξανά.' },
        // ====== student-progress.html ======
        // Returning students land here after a scenario. Previously the
        // whole page (header / stats / competencies / achievements /
        // footer) was hardcoded EN regardless of the toggle.
        'progress.title':             { en: 'Your Learning Journey',                                       el: 'Το ταξίδι μάθησής σου' },
        'progress.updateAvailable':   { en: 'Update available',                                            el: 'Διαθέσιμη ενημέρωση' },
        'progress.refresh':           { en: 'Refresh',                                                     el: 'Ανανέωση' },
        'progress.defaultSpecialization': { en: 'VET Professional',                                       el: 'Επαγγελματίας ΕΕΚ' },
        // The team-card header's fallback when no team name is stored
        // yet (a guest, or a paper student who reaches the dashboard before
        // roster placement lands). It was a hardcoded English literal.
        'progress.yourTeam':          { en: 'Your Team',                                                     el: 'Η ομάδα σου' },

        // Stat KPIs under the team card
        'progress.stat.scenarios':    { en: 'Scenarios',                                                   el: 'Σενάρια' },
        'progress.stat.words':        { en: 'Words Written',                                               el: 'Λέξεις' },
        'progress.stat.impact':       { en: 'Impact Score',                                                el: 'Βαθμός επίδρασης' },

        // Shown to PAPER-arm students IN PLACE of the three KPIs. They
        // measure app activity only, so a paper student read 0 / 0 / 0 for the
        // whole six-week study however much they had written by hand.
        'progress.paper.kpiNote':     { en: 'Your team works on paper — your teacher records that work, so it is not counted here. Your class standing and surveys are on the tabs below.', el: 'Η ομάδα σου δουλεύει με χαρτί — ο/η εκπαιδευτικός καταγράφει αυτή τη δουλειά, γι\' αυτό δεν μετριέται εδώ. Η κατάταξη της τάξης και τα ερωτηματολόγια είναι στις καρτέλες παρακάτω.' },

        // Tab labels — the tab controller localises the labels inline too, but the
        // data-i18n attributes need real keys so the key-parity audit passes.
        'progress.tab.growth':        { en: 'Growth',                                                      el: 'Πρόοδος' },
        'progress.tab.journey':       { en: 'Journey',                                                     el: 'Πορεία' },
        'progress.tab.standings':     { en: 'Leaderboard',                                                 el: 'Κατάταξη' },
        'progress.tab.feedback':      { en: 'Feedback',                                                    el: 'Σχόλια' },
        'progress.tab.research':      { en: 'Research',                                                    el: 'Έρευνα' },

        // Section titles (use data-i18n-html so the leading emoji stays)
        'progress.section.competencies': { en: 'Professional Competencies',                            el: 'Επαγγελματικές δεξιότητες' },
        'progress.section.journey':   { en: 'Your Story Journey',                                       el: 'Το ταξίδι των ιστοριών σου' },
        'progress.section.achievements': { en: 'Team Achievements',                                    el: 'Επιτεύγματα ομάδας' },
        'progress.section.leaderboard': { en: 'Team Performance',                                      el: 'Επίδοση ομάδας' },
        'progress.section.feedback':  { en: 'Teacher Feedback',                                         el: 'Σχόλια εκπαιδευτικού' },

        // Competency labels (emoji + name via data-i18n-html)
        'progress.comp.communication': { en: 'Words written',                                          el: 'Λέξεις που έγραψες' },
        'progress.comp.technical':    { en: 'Technical Skills',                                         el: 'Τεχνικές δεξιότητες' },
        'progress.comp.collaboration': { en: 'Collaboration',                                           el: 'Συνεργασία' },
        'progress.comp.professional': { en: 'Professionalism',                                          el: 'Επαγγελματισμός' },

        // Proficiency levels (set programmatically based on score)
        'progress.level.expert':      { en: 'Expert',                                                     el: 'Ειδικός' },
        'progress.level.proficient':  { en: 'Proficient',                                                 el: 'Έμπειρος' },
        'progress.level.competent':   { en: 'Competent',                                                  el: 'Ικανός' },
        'progress.level.developing':  { en: 'Developing',                                                 el: 'Σε εξέλιξη' },
        'progress.level.beginner':    { en: 'Beginner',                                                   el: 'Αρχάριος' },

        // Empty-state messages
        'progress.empty.journey':     { en: 'Start a scenario to begin your journey!',                    el: 'Ξεκίνα ένα σενάριο για να αρχίσει το ταξίδι σου!' },
        'progress.empty.journey.cta': { en: 'Pick a scenario →',                                          el: 'Διάλεξε σενάριο →' },
        'progress.empty.leaderboard': { en: "Complete sessions to see your team's performance!",          el: 'Ολοκλήρωσε συνεδρίες για να δεις την επίδοση της ομάδας σου!' },
        'progress.empty.leaderboard.untracked': { en: 'Your completed scenarios have no recorded performance data — sessions played as a guest are not tracked. Complete a new session with data collection enabled to see your standing.',
                                                  el: 'Τα ολοκληρωμένα σενάριά σου δεν έχουν καταγεγραμμένα δεδομένα επίδοσης — οι συνεδρίες ως επισκέπτης δεν καταγράφονται. Ολοκλήρωσε μια νέα συνεδρία με ενεργή συλλογή δεδομένων για να δεις την κατάταξή σου.' },
        'progress.empty.leaderboard.cta': { en: 'Pick a scenario →',                                      el: 'Διάλεξε σενάριο →' },
        // gradingDecisions is readable by the team it belongs to and
        // student-progress.html renders it, so the grade appears on this page
        // and the text must not send students to a gradebook. It means:
        // nothing here YET, because the report has not been marked.
        'progress.feedbackFailed':    { en: 'Could not load your grades. Please try again.', el: 'Δεν ήταν δυνατή η φόρτωση των βαθμών σου. Δοκίμασε ξανά.' },
        'progress.empty.feedback':    { en: 'Your grade and your teacher’s comments appear here once they have marked your team’s report.', el: 'Ο βαθμός σου και τα σχόλια του/της εκπαιδευτικού εμφανίζονται εδώ μόλις βαθμολογηθεί η αναφορά της ομάδας σου.' },

        // Leaderboard widget states (rendered by leaderboard-ui.js, shown on
        // the student progress page where only LoginI18n is loaded).
        'leaderboard.empty.joinTeam': { en: 'Join a team to see your dashboard',                          el: 'Μπες σε μια ομάδα για να δεις τον πίνακά σου' },
        'leaderboard.empty.noData':   { en: 'No team data available',                                     el: 'Δεν υπάρχουν διαθέσιμα δεδομένα ομάδας' },
        'leaderboard.empty.noDataYet': { en: 'No team data available',                                el: 'Δεν υπάρχουν ακόμη διαθέσιμα δεδομένα ομάδας' },
        'leaderboard.error.dashboard': { en: 'Failed to load dashboard',                                  el: 'Αποτυχία φόρτωσης πίνακα' },
        'leaderboard.error.leaderboard': { en: 'Failed to load leaderboard',                              el: 'Αποτυχία φόρτωσης κατάταξης' },
        'leaderboard.loading':        { en: 'Loading...',                                                 el: 'Φόρτωση...' },
        // Leaderboard internals — Performance Breakdown, standings, summary, highlights
        // (kept in sync with the same keys in hub-i18n.js so both pages translate).
        'leaderboard.empty.teacher':    { en: 'No session data. Students need to complete sessions, or try Demo mode.', el: 'Δεν υπάρχουν ακόμη δεδομένα συνεδρίας. Περιμένετε να ολοκληρώσουν οι μαθητές μια συνεδρία ή δοκιμάστε τη λειτουργία επίδειξης.' },
        'leaderboard.stat.avgScore':    { en: 'Avg Score', el: 'Μέσος βαθμός' },
        'leaderboard.stat.topScore':    { en: 'Top Score', el: 'Καλύτερος βαθμός' },
        'leaderboard.stat.healthy':     { en: 'Healthy', el: 'Καλά' },
        'leaderboard.stat.warning':     { en: 'Warning', el: 'Προσοχή' },
        'leaderboard.notScored': { en: 'Not scored', el: 'Δεν βαθμολογείται' },
        'leaderboard.scoring.shared': { en: 'For teams with a shared brief, the points for sharing go to word count and turn balance in proportion to their weights.',
            el: 'Όταν όλα τα μέλη της ομάδας παίρνουν τις ίδιες πληροφορίες, οι μονάδες για το μοίρασμα κατανέμονται αναλογικά στον αριθμό λέξεων και στην ισορροπία συμμετοχής.' },
        'leaderboard.writing': { en: 'Writing', el: 'Γραπτό' },
        'leaderboard.participation': { en: 'Participation', el: 'Συμμετοχή' },
        'leaderboard.paperScoring': { en: 'The average and top score include only teams with writing grades. Participation counts attendance and stations completed.',
            el: 'Ο μέσος και ο καλύτερος βαθμός αφορούν μόνο τις ομάδες με βαθμολογημένα γραπτά. Η συμμετοχή υπολογίζεται από τις παρουσίες και τους σταθμούς που ολοκληρώθηκαν.' },
        'leaderboard.pending': { en: 'Pending', el: 'Σε αναμονή' },
        'leaderboard.pending.rec': { en: 'No result yet: the team is scored once it sends its first report or finishes the scenario.', el: 'Δεν υπάρχει ακόμα αποτέλεσμα: η ομάδα βαθμολογείται όταν στείλει την πρώτη της αναφορά ή ολοκληρώσει το σενάριο.' },
        'leaderboard.stat.critical':    { en: 'Critical', el: 'Σοβαρό' },
        // An example class, not the student's run: the student widget
        // shows the note only over sample data (js/leaderboard-ui.js).
        'leaderboard.demo.note':        { en: 'Example of a class leaderboard: the numbers are sample data, not from your run.', el: 'Παράδειγμα κατάταξης τάξης: οι αριθμοί είναι δείγμα, όχι από τη δική σου δοκιμή.' },
        'leaderboard.demo.modeLabel':   { en: 'Demo Mode', el: 'Λειτουργία επίδειξης' },
        'leaderboard.demo.refresh':     { en: 'Refresh', el: 'Ανανέωση' },
        'leaderboard.demo.exit':        { en: 'Exit Demo', el: 'Έξοδος' },
        'leaderboard.demo.oneTeam':  { en: '{n} team', el: '{n} ομάδα' },
        'leaderboard.demo.teamsCount':  { en: '{n} teams', el: '{n} ομάδες' },
        'leaderboard.demo.noData':      { en: 'No data to show', el: 'Δεν υπάρχουν δεδομένα ακόμη' },
        'leaderboard.demo.enable':      { en: 'Demo', el: 'Επίδειξη' },
        'leaderboard.demo.exportExcel': { en: 'Export to Excel', el: 'Εξαγωγή σε Excel' },
        'leaderboard.demo.sheet':       { en: 'Leaderboard', el: 'Κατάταξη' },
        'leaderboard.demo.exitConfirm': { en: 'Exit demo mode? The mock data will be cleared.', el: 'Έξοδος από τη λειτουργία επίδειξης; Θα διαγραφούν τα δοκιμαστικά δεδομένα.' },
        'leaderboard.demo.exitTitle':   { en: 'Exit demo mode', el: 'Έξοδος από επίδειξη' },
        // ---- The student demo tells one story ----
        // Demo only (js/demo-mode.js sets the flag the screens check): the
        // writing page's button to the form and the simulated teammates'
        // pieces, the simulated Recorder at a decision, the Scenario Complete
        // card and the progress page's sample numbers. Kept together, apart
        // from the older demo block at the end of the table.
        'writing.demoTeamShared':     { en: 'What your teammates told you', el: 'Τι σου είπαν οι συμπαίκτες σου' },
        // Who has told, as role marks under the task (app.js _renderToldTicks):
        // read by a screen reader only.
        'writing.toldTicks':          { en: 'Told: {told}. Not yet: {waiting}.', el: 'Ειπώθηκαν: {told}. Όχι ακόμα: {waiting}.' },
        'decision.demoRecorderConfirmed': { en: 'Your Recorder (simulated in the demo) confirmed your suggestion: {opt}.',
                                        el: 'Ο Καταγραφέας σου (εικονικός στη δοκιμή) επιβεβαίωσε την πρότασή σου: {opt}.' },
        'completion.demoSimulated':   { en: 'simulated', el: 'εικονικός' },
        'progress.demo.sampleNote':   { en: 'Example page: the numbers show a sample student after two lessons, not your run.',
                                        el: 'Παράδειγμα σελίδας: οι αριθμοί δείχνουν έναν μαθητή-δείγμα μετά από δύο μαθήματα, όχι τη δική σου δοκιμή.' },
        'leaderboard.th.team':          { en: 'Team', el: 'Ομάδα' },
        'leaderboard.th.score':         { en: 'Score', el: 'Βαθμός' },
        'leaderboard.th.done':          { en: 'Done', el: 'Ολοκλ.' },
        'leaderboard.th.words':         { en: 'Words', el: 'Λέξεις' },
        'leaderboard.th.balance':       { en: 'Balance', el: 'Ισορροπία' },
        'leaderboard.th.sharing':       { en: 'Sharing', el: 'Μοίρασμα' },
        'leaderboard.th.trend':         { en: 'Trend', el: 'Τάση' },
        'leaderboard.th.health':        { en: 'Health', el: 'Κατάσταση' },
        // The scoring line above the teacher's leaderboard table: the class's
        // preset and its weights (LeaderboardSystem.WEIGHT_PRESETS).
        // ⚠ THE GREEK AWAITS A NATIVE SPEAKER'S REVIEW.
        'leaderboard.scoring.line':     { en: 'Scoring: {preset} (word count {w} · turn balance {t} · info sharing {s} · consensus +{b})',
                                          el: 'Βαθμολόγηση: {preset} (αριθμός λέξεων {w} · ισορροπία συμμετοχής {t} · μοίρασμα πληροφοριών {s} · συναίνεση +{b})' },
        // The leaderboard's sample teams (Demo Mode) come scored with the standard weights.
        'leaderboard.scoring.demoNote': { en: '— the sample teams always use the weights shown; your class’s choice applies to its real teams.', el: '— οι ομάδες-δείγματα βαθμολογούνται πάντα έτσι· η επιλογή της τάξης ισχύει για τις πραγματικές της ομάδες.' },
        'leaderboard.scoring.default':  { en: 'Standard', el: 'Τυπική' },
        'leaderboard.scoring.writing':  { en: 'Writing first', el: 'Πρώτα το γράψιμο' },
        'leaderboard.scoring.collaboration': { en: 'Collaboration first', el: 'Πρώτα η συνεργασία' },
        'leaderboard.scoring.mixed':    { en: "Teams with a research condition always score with Standard; the Excel file lists each team's weights.",
                                          el: 'Οι ομάδες με ερευνητική συνθήκη βαθμολογούνται πάντα με την Τυπική· το αρχείο Excel δείχνει τα βάρη κάθε ομάδας.' },
        'leaderboard.scoring.published': { en: 'Standings last published with {published}; the next publish uses {preset}.',
                                          el: 'Η κατάταξη δημοσιεύτηκε τελευταία με τη ρύθμιση «{published}»· η επόμενη δημοσίευση θα χρησιμοποιήσει τη ρύθμιση «{preset}».' },
        // Above the teacher's table while runs are still loading on the local
        // device (the read bound in analytics/firebase-service.js).
        // The Greek has been checked by a native speaker.
        'leaderboard.loading.runs':     { en: 'Earlier team sessions still to load: {n}. Scores and the Done column exclude them for now. Each time you open the hub, a few more lessons load on your device.',
                                          el: 'Παλαιότερες συνεδρίες ομάδων σε αναμονή: {n}. Δεν υπολογίζονται ακόμη στους βαθμούς ή στη στήλη «Ολοκλ.». Κάθε φορά που ανοίγετε τον χώρο εκπαιδευτικού φορτώνονται λίγα ακόμη μαθήματα στη συσκευή σας.' },
        'leaderboard.health.okRec':     { en: 'The team is performing well. No action needed.', el: 'Αυτή η ομάδα τα πάει καλά. Δεν χρειάζεται ενέργεια.' },
        'leaderboard.trend.fromLast':   { en: 'from last session', el: 'από την προηγούμενη συνεδρία' },
        'leaderboard.enc.up':           { en: 'Great improvement! Keep it up!', el: 'Μεγάλη βελτίωση! Συνεχίστε έτσι!' },
        'leaderboard.enc.down':         { en: 'Every team has challenges. Focus on collaboration!', el: 'Κάθε ομάδα έχει προκλήσεις. Εστιάστε στη συνεργασία!' },
        'leaderboard.enc.flat':         { en: 'Consistent performance! Push even higher!', el: 'Σταθερή απόδοση! Ανεβάστε τον πήχη ακόμη πιο ψηλά!' },
        'leaderboard.done.title':       { en: 'Inspection experiences your team has completed', el: 'Εμπειρίες επιθεώρησης που ολοκλήρωσε η ομάδα σου' },
        // Shown only when the LOCAL device has completed more than the
        // teacher's last published snapshot knows about. It stands in for a silent
        // freeze, where the card would show old numbers with nothing saying
        // why, or the student's own live score ranked against everyone
        // else's published one.
        'leaderboard.notYetCounted':    { en: 'Your newest work is not in the standings yet — your teacher publishes them after the lesson.',
                                          el: 'Η πιο πρόσφατη δουλειά σου δεν έχει καταχωρηθεί ακόμη σε αυτή την κατάταξη — ο/η εκπαιδευτικός τη δημοσιεύει μετά το μάθημα.' },
        'leaderboard.done.one':         { en: '✓ {n} experience completed', el: '✓ {n} εμπειρία ολοκληρώθηκε' },
        'leaderboard.done.other':       { en: '✓ {n} experiences completed', el: '✓ {n} εμπειρίες ολοκληρώθηκαν' },
        'leaderboard.rankings.hide':    { en: 'Hide Rankings', el: 'Απόκρυψη κατάταξης' },
        'leaderboard.rankings.show':    { en: 'Show Rankings', el: 'Εμφάνιση κατάταξης' },
        'leaderboard.table.aria':       { en: 'Team rankings', el: 'Κατάταξη ομάδων' },
        'leaderboard.breakdown.title':  { en: 'Performance Breakdown', el: 'Ανάλυση απόδοσης' },
        'leaderboard.metric.wordCount': { en: 'Word Count', el: 'Αριθμός λέξεων' },
        'leaderboard.metric.turnBalance':{ en: 'Turn Balance', el: 'Ισορροπία συμμετοχής' },
        'leaderboard.metric.infoSharing':{ en: 'Info Sharing', el: 'Μοίρασμα πληροφοριών' },
        'leaderboard.metric.consensus': { en: 'Consensus', el: 'Συναίνεση' },
        'leaderboard.extra.heading':    { en: 'Additional signals (not scored)', el: 'Πρόσθετα σήματα (χωρίς βαθμολογία)' },
        'leaderboard.extra.ttfi':       { en: 'Time to first input', el: 'Χρόνος μέχρι την πρώτη καταχώριση κειμένου' },
        'leaderboard.extra.ttfiNote':   { en: 'Faster = ready to engage sooner', el: 'Πιο γρήγορα = έτοιμοι να συμμετάσχουν νωρίτερα' },
        'leaderboard.extra.hints':      { en: 'Hints used', el: 'Υποδείξεις που χρησιμοποιήθηκαν' },
        'leaderboard.extra.hintsNote':  { en: 'Using hints is a learning behaviour, not a penalty', el: 'Η χρήση υποδείξεων είναι μαθησιακή συμπεριφορά, όχι ποινή' },
        'leaderboard.standing.title':   { en: 'Your Standing', el: 'Η θέση σου' },
        'leaderboard.standing.range':   { en: '(Teams {start}-{end} of {total})', el: '(Ομάδες {start}-{end} από {total})' },
        'leaderboard.you':              { en: ' (You)', el: ' (Εσύ)' },
        'leaderboard.achievements.title':{ en: 'Team Achievements', el: 'Επιτεύγματα ομάδας' },
        // Achievement badges, health-alert reasons and intervention
        // recommendations were the last English-only fragments inside fully
        // localized leaderboard views.
        'leaderboard.ach.balanced_team.name':        { en: 'Balanced Team', el: 'Ισορροπημένη Ομάδα' },
        'leaderboard.ach.vocabulary_champions.name': { en: 'Vocabulary Champions', el: 'Πρωταθλητές Λεξιλογίου' },
        'leaderboard.ach.consensus_builders.name':   { en: 'Consensus Builders', el: 'Οικοδόμοι Συναίνεσης' },
        'leaderboard.ach.improvement_stars.name':    { en: 'Improvement Stars', el: 'Αστέρια Βελτίωσης' },
        'leaderboard.ach.sharing_champions.name':    { en: 'Sharing Champions', el: 'Πρωταθλητές Διαμοιρασμού' },
        'leaderboard.ach.prolific_writers.name':     { en: 'Prolific Writers', el: 'Παραγωγικοί Συγγραφείς' },
        'leaderboard.ach.first_session.name':        { en: 'First Steps', el: 'Πρώτα Βήματα' },
        'leaderboard.ach.three_sessions.name':       { en: 'Consistent Learners', el: 'Σταθεροί Μαθητές' },
        'leaderboard.alert.turnBalance.critical': { en: 'Critical: Very low turn balance', el: 'Σοβαρό: Πολύ χαμηλή ισορροπία συμμετοχής' },
        'leaderboard.alert.turnBalance.warning':  { en: 'Low turn balance', el: 'Χαμηλή ισορροπία συμμετοχής' },
        'leaderboard.alert.infoSharing.critical': { en: 'Critical: Almost no information sharing', el: 'Σοβαρό: Σχεδόν καθόλου ανταλλαγή πληροφοριών' },
        'leaderboard.alert.infoSharing.warning':  { en: 'Low information sharing', el: 'Χαμηλή ανταλλαγή πληροφοριών' },
        'leaderboard.alert.decline.critical':     { en: 'Critical: Significant performance decline', el: 'Σοβαρό: Σημαντική πτώση επίδοσης' },
        'leaderboard.alert.decline.warning':      { en: 'Performance declining', el: 'Πτωτική επίδοση' },
        'leaderboard.alert.stagnant':             { en: 'Progress stagnant for 2+ sessions', el: 'Στάσιμη πρόοδος για 2+ συνεδρίες' },
        // A score in the red band is never "Healthy" (LeaderboardSystem._lowScore).
        'leaderboard.alert.lowScore':             { en: 'Low score (below 50%)', el: 'Χαμηλή βαθμολογία (κάτω από 50%)' },
        'leaderboard.rec.rotation':  { en: 'Consider role rotation or discuss workload distribution with the team. Ensure all members have opportunities to contribute.', el: 'Σκεφτείτε εναλλαγή ρόλων ή συζητήστε την κατανομή της δουλειάς με την ομάδα. Φροντίστε όλα τα μέλη να έχουν ευκαιρίες συμμετοχής.' },
        'leaderboard.rec.sharing':   { en: 'Review how the team shares findings aloud. Encourage every role to contribute what they found before the team writes.', el: 'Δείτε πώς μοιράζεται η ομάδα τα ευρήματά της φωναχτά. Ενθαρρύνετε κάθε ρόλο να πει τι βρήκε πριν γράψει η ομάδα.' },
        'leaderboard.rec.consensus': { en: 'Facilitate structured decision-making practice. Consider reviewing consensus-building strategies.', el: 'Υποστηρίξτε δομημένη εξάσκηση στη λήψη αποφάσεων. Εξετάστε στρατηγικές οικοδόμησης συναίνεσης.' },
        'leaderboard.rec.checkin':   { en: 'One-on-one check-in recommended to identify underlying issues affecting team performance.', el: 'Συνιστάται προσωπική συζήτηση για να εντοπιστούν τα αίτια που επηρεάζουν την επίδοση της ομάδας.' },
        'leaderboard.rec.plateau':   { en: 'Team progress has plateaued. Consider introducing new challenges or changing team dynamics.', el: 'Η πρόοδος της ομάδας έχει σταθεροποιηθεί. Σκεφτείτε νέες προκλήσεις ή αλλαγή στη δυναμική της ομάδας.' },
        'leaderboard.rec.lowScore':  { en: 'The score is low. Read the team’s last report with them, and ask each role to add what it found.', el: 'Η βαθμολογία είναι χαμηλή. Διαβάστε μαζί τους την τελευταία αναφορά της ομάδας και ζητήστε από κάθε ρόλο να προσθέσει ό,τι βρήκε.' },
        'leaderboard.rec.monitor':   { en: 'Monitor team closely and provide encouragement.', el: 'Παρακολουθήστε την ομάδα από κοντά και δώστε ενθάρρυνση.' },
        'leaderboard.snapshot.note':    { en: 'Class leaderboard · weekly snapshot, last updated {date}', el: 'Κατάταξη τάξης · εβδομαδιαίο στιγμιότυπο, τελευταία ενημέρωση {date}' },
        'leaderboard.cmp.noData':       { en: 'Could not load team data.', el: 'Δεν ήταν δυνατή η φόρτωση δεδομένων ομάδας.' },
        'leaderboard.cmp.overall':      { en: 'Overall', el: 'Συνολικά' },
        'leaderboard.summary.title':    { en: 'Session Complete!', el: 'Η συνεδρία ολοκληρώθηκε!' },
        'leaderboard.summary.teamScore':{ en: 'Team Score', el: 'Βαθμός ομάδας' },
        'leaderboard.summary.breakdown':{ en: 'Score Breakdown', el: 'Ανάλυση βαθμού' },
        'leaderboard.summary.yes':      { en: 'Yes', el: 'Ναι' },
        'leaderboard.summary.no':       { en: 'No', el: 'Όχι' },
        'leaderboard.summary.newAchievements':{ en: 'New Achievements!', el: 'Νέα επιτεύγματα!' },
        'leaderboard.summary.highlights':{ en: 'Team Highlights', el: 'Τι ξεχώρισε στην ομάδα' },
        'leaderboard.summary.continue': { en: 'Continue', el: 'Συνέχεια' },
        'leaderboard.hl.teamwork':      { en: 'Great teamwork! You shared the work well.', el: 'Μπράβο! Μοιραστήκατε καλά τη δουλειά.' },
        'leaderboard.hl.sharing':       { en: 'Great information sharing between team members!', el: 'Εξαιρετικό μοίρασμα πληροφοριών μεταξύ των μελών!' },
        'leaderboard.hl.decision':      { en: 'Strong decision-making as a team!', el: 'Δυνατή λήψη αποφάσεων ως ομάδα!' },
        'leaderboard.hl.tipRoles':      { en: 'Tip: Try rotating roles next time for more balanced participation.', el: 'Συμβουλή: Δοκιμάστε να εναλλάσσετε ρόλους την επόμενη φορά για πιο ισορροπημένη συμμετοχή.' },
        'leaderboard.hl.tipShare':      { en: 'Tip: Tell your teammates what you found!', el: 'Συμβουλή: Πείτε στην ομάδα τι βρήκατε!' },
        'leaderboard.hl.default':       { en: 'Good session! Keep practising together.', el: 'Καλή συνεδρία! Συνεχίστε να εξασκείστε μαζί.' },
        // AR experience screen (index.html) — panel headers, nav, week label,
        // camera controls. The labels were static English until now; wiring them via
        // data-i18n / i18nT makes the in-scenario UI follow the language switch.
        'scenarios.currentWeek':        { en: 'Current Week:', el: 'Τρέχουσα εβδομάδα:' },
        'ar.panel.scenario':            { en: 'Your Scenario', el: 'Το σενάριό σου' },
        'ar.panel.keyInfo':             { en: 'Key Information', el: 'Βασικές πληροφορίες' },
        'ar.panel.keyInfoIntro':        { en: 'Review the information below before entering AR view:', el: 'Διάβασε αυτές τις πληροφορίες πριν μπεις στην προβολή AR:' },
        'ar.panel.observe':             { en: 'What to Observe', el: 'Τι να παρατηρήσεις' },
        'ar.panel.vocabulary':          { en: 'Vocabulary', el: 'Λεξιλόγιο' },
        'ar.nav.previous':              { en: '← Previous', el: '← Προηγούμενο' },
        'ar.nav.arView':                { en: 'AR View', el: 'Προβολή AR' },
        'ar.nav.writingTask':           { en: 'Writing Task', el: 'Εργασία γραφής' },
        'ar.nav.finishScenario':      { en: 'Finish scenario →',                                          el: 'Ολοκλήρωση σεναρίου →' },
        'a11y.finishScenario':        { en: 'Finish scenario and see your summary',                      el: 'Ολοκλήρωση σεναρίου και προβολή της σύνοψης' },
        'ar.nav.next':                  { en: 'Next →', el: 'Επόμενο →' },
        'ar.nav.finishWritingFirst':    { en: 'Finish the current station’s writing task to move on.', el: 'Τελείωσε την εργασία γραφής αυτού του σταθμού για να συνεχίσεις.' },
        'ar.locationBadge':             { en: 'Station {n}/{total}', el: 'Σταθμός {n}/{total}' },
        // arcam.* and the ar.camControls / ar.scanBtn / ar.closeCam labels
        // below belong to the hidden #ar-camera-screen, which nothing shows.
        // Its two openers navigate to the 2D scene viewer, so none of them
        // describes a camera or a marker.
        'arcam.guideDefault':           { en: 'Explore the scene to see augmented information...', el: 'Εξερεύνησε τη σκηνή για να δεις επαυξημένες πληροφορίες...' },
        'arcam.markers':                { en: 'Scene', el: 'Σκηνή' },
        'arcam.info':                   { en: 'Info', el: 'Πληροφορίες' },
        'arcam.vocab':                  { en: 'Vocab', el: 'Λεξιλόγιο' },
        'arcam.close':                  { en: 'Close', el: 'Κλείσιμο' },
        'arcam.keyVocabulary':          { en: 'Key Vocabulary', el: 'Βασικό λεξιλόγιο' },
        // Consent-withdrawal dialog (app.js handleRevokeConsent).
        'consent.withdraw.body':        { en: 'You are withdrawing your consent for data collection.\n\nYour data collection will stop immediately.\n\nDo you also want to DELETE all previously collected data?\n\n“Delete my data”: data on your device is deleted now, and a deletion request is filed for the research copy — the server data is erased when the research team processes the request.\n“Keep my data”: keep existing data but stop new collection.', el: 'Ανακαλείς τη συγκατάθεσή σου για τη συλλογή δεδομένων.\n\nΗ συλλογή δεδομένων θα σταματήσει αμέσως.\n\nΘέλεις επίσης να ΔΙΑΓΡΑΨΕΙΣ όλα τα δεδομένα που έχουν συλλεχθεί;\n\n«Διαγραφή των δεδομένων μου»: τα δεδομένα σε αυτή τη συσκευή διαγράφονται τώρα και υποβάλλεται αίτημα διαγραφής για το ερευνητικό αντίγραφο — τα δεδομένα στον διακομιστή διαγράφονται όταν η ερευνητική ομάδα επεξεργαστεί το αίτημα.\n«Διατήρηση των δεδομένων μου»: διατήρησε τα υπάρχοντα δεδομένα αλλά σταμάτησε τη νέα συλλογή.' },
        'consent.withdraw.title':       { en: 'Withdraw consent', el: 'Ανάκληση συγκατάθεσης' },
        'consent.withdraw.delete':      { en: 'Delete my data', el: 'Διαγραφή των δεδομένων μου' },
        'consent.withdraw.keep':        { en: 'Keep my data', el: 'Διατήρηση των δεδομένων μου' },
        // Observation submit-gate alert (app.js submitWritingTask).
        'app.obsRemainingAR':           { en: 'Observations left to mark: {n}. Open AR View and tap each remaining item before you send the report.', el: 'Παρατηρήσεις που απομένουν: {n}. Άνοιξε την Προβολή AR και πάτησε κάθε σημείο που απομένει πριν στείλεις την αναφορά.' },
        'app.obsRemainingPaper':        { en: 'Observations left to confirm on the sheet: {n}. Confirm them before you send the report.', el: 'Παρατηρήσεις προς επιβεβαίωση στο φύλλο παρατήρησης: {n}. Επιβεβαίωσέ τες πριν στείλεις την αναφορά.' },
        // The duration suffixes, so a formatter does not have to inline
        // a Latin letter into a Greek row. 'δ' is already the project's
        // student-tier seconds abbreviation (see decision.discussTimer just
        // below); 'λεπ.' matches the AR overlay's minute abbreviation. Used by
        // leaderboard-ui.js's _formatSeconds on the Standings tab.
        'duration.secondsSuffix':       { en: 's', el: '\u00a0δ.' },
        'duration.minutesSuffix':       { en: 'm', el: '\u00a0λ.' },
        // Decision/voting timer (decision-system.js).
        'decision.discussTimer':        { en: '⏱️ Discuss: {n}s', el: '⏱️ Συζήτηση: {n}\u00a0δ.' },
        'decision.timeToDecide':        { en: '⏱️ Time to decide!', el: '⏱️ Ώρα να αποφασίσεις!' },
        // Decision recorder gate (decision-system.js): only the Recorder logs
        // the official team answer after the discussion; teammates suggest an
        // option and watch the Recorder's answer land live. Mirrors the
        // collaborative-writing gate copy. scene-viewer.html carries a local
        // shim of the decision.* keys (it does not load login-i18n.js).
        'decision.gateNote': { en: 'Suggest an answer. The {role} sends it.', el: 'Πρότεινε μια απάντηση. Τη στέλνει ο {role}.' },
        'decision.tellSender': { en: 'Show the {role} your choice. Your phone does not send it because you are not taking part in the research.', el: 'Δείξε την απάντησή σου στον {role}. Το κινητό σου δεν στέλνει την πρότασή σου γιατί δεν συμμετέχεις στην έρευνα.' },
        'decision.you': { en: 'You', el: 'Εσύ' },
        'decision.discussHold': { en: 'Discuss first. You can send when all have suggested.', el: 'Πρώτα συζήτησε με την ομάδα. Μπορείς να στείλεις όταν προτείνουν όλοι.' },
        'decision.answeredByRecorder':  { en: 'Answered by your Recorder.', el: 'Απάντησε ο Καταγραφέας της ομάδας σου.' },
        'decision.answeredByTeam':      { en: 'Answered by your team.', el: 'Απάντησε η ομάδα σου.' },
        'decision.notInResearchSender': { en: "You are not taking part in the research, so your device does not send the team's answer. It passes to a teammate who takes part. If nobody in your team takes part, tell your teacher.", el: 'Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει την απάντηση της ομάδας. Περνά σε ένα μέλος της ομάδας σου που συμμετέχει. Αν κανείς στην ομάδα σου δεν συμμετέχει, πες το στον εκπαιδευτικό σου.' },
        'decision.seatTaken': { en: "You send the team's answer here, in place of the Recorder.", el: 'Στέλνεις εσύ την απάντηση της ομάδας εδώ, στη θέση του Καταγραφέα.' },
        // Feedback-impact lines (student-progress.html renderFeedback).
        'progress.feedbackImpact.excellent': { en: 'Outstanding impact — your work met a professional standard.', el: 'Εξαιρετική επίδραση — η δουλειά σου έφτασε σε επαγγελματικό επίπεδο.' },
        'progress.feedbackImpact.good':      { en: 'Positive impact — solid professional conduct.', el: 'Θετική επίδραση — σταθερή επαγγελματική συμπεριφορά.' },
        'progress.feedbackImpact.adequate':  { en: 'Partial impact — some areas to develop.', el: 'Μερική επίδραση — υπάρχουν περιθώρια βελτίωσης.' },
        'progress.feedbackImpact.needs_work':{ en: 'Limited impact — keep developing your skills.', el: 'Περιορισμένη επίδραση — συνέχισε να αναπτύσσεις τις δεξιότητές σου.' },
        // Student-login notices / errors (student-login.html).
        'auth.resetEmailSent':          { en: 'Password reset email sent! Check your inbox.', el: 'Στάλθηκε email επαναφοράς κωδικού! Έλεγξε τα εισερχόμενά σου.' },
        'auth.err.popupBlocked':        { en: 'Popup blocked by browser. Please allow popups and retry.', el: 'Το αναδυόμενο παράθυρο αποκλείστηκε από το πρόγραμμα περιήγησης. Επίτρεψε τα αναδυόμενα και προσπάθησε ξανά.' },
        'auth.err.accountExistsDiffCred': { en: 'An account with the same email already exists with a different sign-in method.', el: 'Υπάρχει ήδη λογαριασμός με αυτό το email μέσω διαφορετικής μεθόδου σύνδεσης.' },
        'auth.err.googleGeneric':       { en: 'Google login failed.', el: 'Η σύνδεση με Google απέτυχε.' },
        // The label while the Google popup is opening.
        'auth.googleBusy':              { en: 'Opening Google…', el: 'Άνοιγμα Google…' },
        'studentLogin.teacherNotice':   { en: "You're signed in as a teacher", el: 'Έχετε συνδεθεί ως εκπαιδευτικός' },
        'studentLogin.goToHub':         { en: 'Go to your hub', el: 'Μετάβαση στον πίνακά σας' },
        'studentLogin.signOutToStudent':{ en: 'Sign out to use the student app', el: 'Αποσυνδεθείτε για να χρησιμοποιήσετε την εφαρμογή μαθητή' },
        'studentLogin.unsent':          { en: 'Your latest work has not been sent yet. If you log out now, it is lost. Check your connection first.', el: 'Η τελευταία δουλειά σου δεν έχει σταλεί ακόμα. Αν αποσυνδεθείς τώρα, θα χαθεί. Έλεγξε πρώτα τη σύνδεσή σου.' },
        'studentLogin.unsentLimit':     { en: 'Your latest work has not been sent yet. If you log out now, it is lost. Do not log out: open the app here in the morning, after 10:00.', el: 'Η τελευταία δουλειά σου δεν έχει σταλεί ακόμα. Αν αποσυνδεθείς τώρα, θα χαθεί. Μην αποσυνδεθείς και άνοιξε εδώ την εφαρμογή το πρωί, μετά τις 10:00.' },
        'studentLogin.unsentTitle':     { en: 'Log out now?', el: 'Αποσύνδεση τώρα;' },
        'studentLogin.unsentOk':        { en: 'Log out anyway', el: 'Αποσύνδεση παρ’ όλα αυτά' },
        'studentLogin.unsentCancel':    { en: 'Cancel', el: 'Ακύρωση' },
        'studentLogin.storage':         { en: 'Allow MARS-VET to save data and check that you have free space. Then try again.', el: 'Επίτρεψε στη σελίδα να αποθηκεύει δεδομένα και έλεγξε αν έχεις ελεύθερο χώρο. Μετά ξαναδοκίμασε.' },

        // Misc student-facing strings rendered from JS (app.js, decision-system.js,
        // team-manager-ui.js — all loaded alongside window.i18nT on index.html).
        // Said before the choice, on the consent screen, which only a
        // signed-in student reaches: the roster places them on their team
        // whatever they choose (app.js _isGuestSolo).
        'consent.guest.confirm':      { en: 'You will not take part in the research. You can still work with your class team, and nothing you do is collected for research.\n\nYou can change your decision later.\n\nDo you want to continue without the research?',
                                        el: 'Δεν θα συμμετέχεις στην έρευνα. Μπορείς να δουλεύεις κανονικά με την ομάδα της τάξης σου και τίποτα από όσα κάνεις δεν συλλέγεται για ερευνητικούς σκοπούς.\n\nΜπορείς να αλλάξεις αυτή την απόφαση αργότερα.\n\nΘέλεις να συνεχίσεις χωρίς την έρευνα;' },
        'decision.noPoints':          { en: 'No points earned',                                            el: 'Χωρίς πόντους' },
        'decision.points':            { en: 'points',                                                     el: 'πόντοι' },
        'progress.stat.groupLabel':   { en: 'Your progress stats',                                        el: 'Τα στατιστικά προόδου σου' },
        'team.leaveConfirm':          { en: 'Are you sure you want to leave your team?',                    el: 'Σίγουρα θέλεις να αποχωρήσεις από αυτή την ομάδα;' },
        'team.copied':                { en: 'Copied!',                                                     el: 'Αντιγράφηκε!' },

        // Achievement names + descriptions (6 badges in the grid)
        'progress.achv.earned': { en: 'Earned', el: 'Το κέρδισες' },
        'progress.achv.locked': { en: 'Not yet earned', el: 'Δεν το έχεις κερδίσει ακόμα' },
        'progress.achv.firstSteps.name': { en: 'First Steps',                                             el: 'Πρώτα Βήματα' },
        'progress.achv.firstSteps.desc': { en: 'Complete your first scenario',                            el: 'Ολοκλήρωσε το πρώτο σου σενάριο' },
        'progress.achv.teamPlayer.name': { en: 'Team Player',                                             el: 'Παίκτης Ομάδας' },
        'progress.achv.teamPlayer.desc': { en: 'Share info with all roles',                               el: 'Μοιράσου πληροφορίες με όλους τους ρόλους' },
        'progress.achv.wordSmith.name': { en: 'Wordsmith',                                               el: 'Δεξιοτέχνης των Λέξεων' },
        'progress.achv.wordSmith.desc': { en: 'Write 500+ words total',                                   el: 'Γράψε 500+ λέξεις συνολικά' },
        'progress.achv.onTarget.name': { en: 'On Target',                                                 el: 'Στον Στόχο' },
        'progress.achv.onTarget.desc': { en: 'Get an A on an assessment',                                  el: 'Πάρε άριστα σε μια αξιολόγηση' },
        'progress.achv.vocabMaster.name': { en: 'Vocabulary Master',                                      el: 'Δάσκαλος του Λεξιλογίου' },
        'progress.achv.vocabMaster.desc': { en: 'Use 10 professional terms',                              el: 'Χρησιμοποίησε 10 επαγγελματικούς όρους' },
        'progress.achv.risingStar.name': { en: 'Rising Star',                                             el: 'Ανερχόμενο Αστέρι' },
        'progress.achv.risingStar.desc': { en: 'Complete 5 scenarios',                                    el: 'Ολοκλήρωσε 5 σενάρια' },

        // Chapter list (story journey)
        'progress.chapter.prefix':    { en: 'Chapter',                                                    el: 'Κεφάλαιο' },
        'progress.chapter.unnamed':   { en: 'Story Scenario',                                             el: 'Σενάριο Ιστορίας' },
        'progress.chapter.completed': { en: 'Completed',                                                  el: 'Ολοκληρώθηκε' },
        'progress.chapter.inProgress': { en: 'In Progress',                                               el: 'Σε εξέλιξη' },
        // "Review submissions" shows them, per station.
        'progress.chapter.readReports': { en: 'Read your reports',                                        el: 'Διάβασε τις αναφορές σου' },
        'progress.chapter.station':   { en: 'Station',                                                    el: 'Σταθμός' },

        // Story-impact quotes — flavor copy that students see at the
        // bottom of a chapter card. Keep the leading emoji + quotation
        // marks; the Greek text matches the EN tone.
        'progress.impact.excellent':  { en: '"Your exceptional work made a real difference. The team leader noted your professionalism."',
                                        el: '«Η εξαιρετική σου δουλειά έκανε πραγματικά τη διαφορά. Ο υπεύθυνος ομάδας σχολίασε τον επαγγελματισμό σου.»' },
        'progress.impact.good':       { en: '"Good work! The situation was handled well and trust was maintained."',
                                        el: '«Μπράβο! Η κατάσταση αντιμετωπίστηκε σωστά και διατηρήθηκε η εμπιστοσύνη.»' },
        'progress.impact.adequate':   { en: '"Task completed. Some areas noted for follow-up."',
                                        el: '«Η εργασία ολοκληρώθηκε. Κάποια σημεία θέλουν ακόμη δουλειά.»' },
        'progress.impact.needs_work': { en: '"Your mentor provided guidance: Every challenge is a learning opportunity."',
                                        el: '«Ο μέντοράς σου σου έδωσε καθοδήγηση: κάθε πρόκληση είναι ευκαιρία μάθησης.»' },
        // Team-code verify flow (app.js verifyTeamCode). Errors render
        // through showTeamError, which routes to a visible .team-error
        // banner — not a window.alert — but they were hardcoded EN.
        'team-code.err.empty':        { en: 'Please enter a team code.',                                   el: 'Γράψε έναν κωδικό ομάδας.' },
        'team-code.err.systemUnavailable': { en: 'Team system not available. Please refresh the page.',    el: 'Το σύστημα ομάδων δεν είναι διαθέσιμο. Ανανέωσε τη σελίδα.' },
        'team-code.err.invalid':      { en: 'Invalid team code. Please check and try again.',              el: 'Αυτός ο κωδικός ομάδας δεν ισχύει. Έλεγξέ τον και δοκίμασε ξανά.' },
        'team-code.err.inactive':     { en: 'The team is no longer active.',                               el: 'Αυτή η ομάδα δεν είναι πλέον ενεργή.' },
        'team-code.err.full':         { en: 'The team is already full.',                                   el: 'Αυτή η ομάδα είναι ήδη πλήρης.' },
        'team-code.err.busy':         { en: 'Could not join just now — please try again.',                 el: 'Δεν ήταν δυνατή η συμμετοχή αυτή τη στιγμή — δοκίμασε ξανά.' },
        'team-code.err.gone':         { en: 'The team no longer exists — ask your teacher for a new code.', el: 'Αυτή η ομάδα δεν υπάρχει πια — ζήτησε νέο κωδικό από τον εκπαιδευτικό σου.' },
        'team-code.err.sessionCodeGiven': { en: 'That is the class session code, not a team code. Ask your teacher to open "Manage teams" and share the team code with you.',
                                            el: 'Αυτός είναι ο κωδικός του μαθήματος της τάξης, όχι ομάδας. Ζήτησε από τον/την εκπαιδευτικό να ανοίξει τη «Διαχείριση ομάδων» και να σου δώσει τον κωδικό ομάδας.' },

        // Onboarding form (index.html): subject + role pickers and team-code
        // label. Every student lands here first, so the labels must localise.
        'onboard.subject.label':      { en: 'Select Your Subject:',                                       el: 'Επίλεξε το μάθημά σου:' },
        'onboard.subject.lockedByClass': { en: 'Set by your class — your teacher chose the subject.',      el: 'Ορίζεται από την τάξη σου — το μάθημα το επέλεξε ο/η εκπαιδευτικός.' },
        'onboard.subject.placeholder': { en: '-- Choose Subject --',                                      el: '-- Επίλεξε μάθημα --' },
        'onboard.subject.hvac':       { en: 'HVAC & Refrigeration',                                    el: 'Θέρμανση, Ψύξη & Κλιματισμός' },
        'onboard.subject.tourism':    { en: 'Tourism & Hospitality',                                   el: 'Τουρισμός & Φιλοξενία' },
        'onboard.role.label':         { en: 'Select Your Role:',                                          el: 'Επίλεξε τον ρόλο σου:' },
        'onboard.role.placeholder':   { en: '-- Choose Role --',                                          el: '-- Επίλεξε ρόλο --' },
        'onboard.role.navigator':     { en: 'Navigator - Guides the team through stations',           el: 'Πλοηγός - Οδηγεί την ομάδα στους σταθμούς' },
        'onboard.role.narrator':      { en: 'Narrator - Reads aloud to the team',                  el: 'Αφηγητής - Διαβάζει το περιεχόμενο φωναχτά στην ομάδα' },
        'onboard.role.recorder':      { en: 'Recorder - Documents team responses',                     el: 'Καταγραφέας - Γράφει τις απαντήσεις της ομάδας' },
        'onboard.role.critic':        { en: 'Critic - Questions and improves ideas',                   el: 'Κριτικός - Ελέγχει τις ιδέες και τις κάνει καλύτερες' },
        // Role-picker rotation states (app.js _applyRoleAvailability /
        // _claimRole): a role a teammate holds in the CURRENT week is disabled as
        // taken; a role the student already held in an earlier week of the
        // 6-week cycle is disabled until they have tried every role.
        'onboard.role.taken':         { en: '— taken by a teammate',                                   el: '— τον έχει πάρει συμπαίκτης' },
        'onboard.role.played':        { en: '— already played, pick a new one',                        el: '— τον έχεις ήδη κάνει, διάλεξε άλλον' },
        'onboard.role.takenToast':    { en: 'A teammate just took that role — pick another.',          el: 'Αυτός ο ρόλος μόλις επιλέχθηκε από συμπαίκτη — διάλεξε άλλον.' },
        // The week not verified yet (app.js _waitForRoleWeek): the picker
        // offers no role, a pick is held, and Start waits for the record.
        'onboard.role.waitingWeek':   { en: '— waiting for your class',                                el: '— περιμένει την τάξη σου' },
        'onboard.role.waitingWeekToast': { en: 'Your class cannot be reached yet, so the role is not saved. It is saved when the connection is back, if it is still free.',
                                        el: 'Η τάξη σου δεν είναι ακόμη διαθέσιμη, οπότε ο ρόλος δεν αποθηκεύτηκε. Θα αποθηκευτεί μόλις επανέλθει η σύνδεση, αν είναι ακόμη ελεύθερος.' },
        'onboard.role.waitingWeekStart': { en: 'Your class cannot be reached yet, so your role cannot be checked. Press Start again when the connection is back.',
                                        el: 'Η τάξη σου δεν είναι ακόμη διαθέσιμη, οπότε ο ρόλος σου δεν μπορεί να ελεγχθεί. Πάτησε ξανά «Ξεκίνα» μόλις επανέλθει η σύνδεση.' },
        'onboard.role.playedToast':   { en: 'You already had the role in an earlier week — choose one you have not tried.',
                                        el: 'Είχες ήδη αυτόν τον ρόλο σε προηγούμενη εβδομάδα — διάλεξε έναν που δεν έχεις δοκιμάσει.' },
        // The constrained picker refused a claim that would leave a teammate
        // with no role they have not played (RoleRotation.checkClaim).
        'onboard.role.reservedToast': { en: 'A teammate still needs that role to try every role once — pick another one you have not had yet.',
                                        el: 'Ένας συμπαίκτης χρειάζεται ακόμα αυτόν τον ρόλο για να δοκιμάσει όλους τους ρόλους — διάλεξε άλλον που δεν έχεις κάνει ακόμα.' },
        'onboard.role.rotationHint':  { en: 'Roles rotate weekly: each week pick a role you have not tried until you have done them all.',
                                        el: 'Κάθε εβδομάδα αλλάζεις ρόλο: διάλεξε έναν που δεν έχεις κάνει ακόμα, μέχρι να κάνεις και τους τέσσερις.' },
        'onboard.teamCode.label':     { en: 'Team Code:',                                                 el: 'Κωδικός ομάδας:' },
        'onboard.assign.title':       { en: 'Your teacher will add you to a team.',                        el: 'Ο/Η εκπαιδευτικός σου θα σε βάλει σε μια ομάδα.' },
        // Guest (declined consent) solo path: guests are untracked solo users
        // and are never rostered, so the "teacher will add you" promise is
        // false for them — honest copy + a working Start instead.
        'onboard.assign.guest':       { en: 'You are exploring as a guest — no team needed. Pick a subject and a role, then press Start to practise solo. Your work is not saved to a class.',
                                        el: 'Εξερευνάς ως επισκέπτης — δεν χρειάζεσαι ομάδα. Διάλεξε μάθημα και ρόλο και πάτα «Ξεκίνα» για να εξασκηθείς μόνος/η σου. Η δουλειά σου δεν αποθηκεύεται σε τάξη.' },
        // Landing-screen resume banner (mid-scene reload): make the existing
        // one-tap resume explicit instead of looking like a fresh start.
        'landing.resume.title':       { en: 'Continue where you left off: {scenario}',                     el: 'Συνέχισε από εκεί που έμεινες: {scenario}' },
        'landing.resume.cta':         { en: 'Continue',                                                    el: 'Συνέχεια' },
        'onboard.assign.haveCode':    { en: 'Have a team code? Enter it',                                  el: 'Έχεις κωδικό ομάδας; Γράψε τον εδώ' },
        'team-code.checking':         { en: 'Checking…',                                                   el: 'Έλεγχος…' },
        'team-code.verifyBtn':        { en: 'Verify Code',                                                 el: 'Έλεγχος κωδικού' },
        'app.consentStatus.guest':    { en: 'Guest mode — no data is being collected.',                    el: 'Λειτουργία επισκέπτη — δεν συλλέγονται δεδομένα.' },
        // A signed-in student who declined or withdrew, in their class team
        // (updateConsentManagementUI).
        'app.consentStatus.notInStudy': { en: 'You are not taking part in the research. You can keep working with your team, and nothing is saved from you for the research.',
                                        el: 'Δεν συμμετέχεις στην έρευνα. Μπορείς να συνεχίσεις να δουλεύεις με την ομάδα σου και δεν αποθηκεύεται τίποτα από εσένα για την έρευνα.' },
        'app.consentStatus.active':   { en: 'Data collection is active.',                                  el: 'Η συλλογή δεδομένων είναι ενεργή.' },

        // ====== Student app shell — landing / scenario list / writing /
        // scanner / completion. The strings were hardcoded English (inline HTML and
        // JS template literals) and ignored the EN/EL toggle. ======
        'onboard.subtitle':           { en: 'Mobile Augmented Reality for Storytelling in Vocational Education', el: 'Φορητή Επαυξημένη Πραγματικότητα για Αφήγηση στην Επαγγελματική Εκπαίδευση' },
        'onboard.teamSetup':          { en: 'Team Setup',                                                  el: 'Η ομάδα σου' },
        'onboard.captainSelectSize':  { en: 'You are the team captain! Select team size:',                el: 'Είσαι αρχηγός της ομάδας! Διάλεξε μέγεθος ομάδας:' },
        'onboard.captainMsg':         { en: 'You will be the team captain!',                              el: 'Θα είσαι αρχηγός της ομάδας!' },
        // Team-code verification panel (shown after a valid code is entered).
        'onboard.teamMembers':        { en: 'Members:',                                                   el: 'Μέλη:' },
        'onboard.teamVerified':       { en: 'Verified',                                                   el: 'Είσαι στην ομάδα' },
        // Captain team-size selector (first rostered member sets the size).
        'onboard.size.pickFirst':     { en: 'Choose a team size above to continue.',                    el: 'Διάλεξε μέγεθος ομάδας παραπάνω για να συνεχίσεις.' },
        'onboard.captainCreateBtn':   { en: 'Create Team & Join as Captain',                              el: 'Φτιάξε ομάδα και μπες ως αρχηγός' },
        'onboard.size.4.label':       { en: '4 Students (Standard)',                                      el: '4 Μαθητές (Κανονικό)' },
        'onboard.size.4.desc':        { en: 'Each student assumes one distinct role: Navigator, Narrator, Recorder, Critic',
                                        el: 'Κάθε μαθητής αναλαμβάνει έναν ξεχωριστό ρόλο: Πλοηγός, Αφηγητής, Καταγραφέας, Κριτικός' },
        'onboard.size.3.label':       { en: '3 Students',                                                 el: '3 Μαθητές' },
        'onboard.size.3.desc':        { en: 'One student is Navigator + Narrator, the others Recorder and Critic. The pair moves to another student each week.',
                                        el: 'Ένας μαθητής είναι Πλοηγός + Αφηγητής, οι άλλοι Καταγραφέας και Κριτικός. Το ζεύγος περνά σε άλλον μαθητή κάθε εβδομάδα.' },
        'onboard.size.2.label':       { en: '2 Students (Dyad)',                                          el: '2 Μαθητές (Δυάδα)' },
        'onboard.size.2.desc':        { en: 'One student is Navigator + Narrator, the other Recorder + Critic', el: 'Ο ένας μαθητής είναι Πλοηγός + Αφηγητής, ο άλλος Καταγραφέας + Κριτικός' },
        'onboard.startBtn':           { en: 'Start',                                                      el: 'Ξεκίνα' },
        'onboard.returning':          { en: 'Returning student? <a href="student-login.html" style="color: #11657D; font-weight: 500;">Sign in to track progress</a>',
                                        el: 'Επιστρέφεις; <a href="student-login.html" style="color: #11657D; font-weight: 500;">Συνδέσου για να βλέπεις την πρόοδό σου</a>' },
        'consent.withdraw':           { en: 'Withdraw Consent',                                           el: 'Ανάκληση Συγκατάθεσης' },
        'consent.give':               { en: 'Give Consent',                                               el: 'Παροχή Συγκατάθεσης' },
        'scenarios.title':            { en: 'Select Scenario',                                            el: 'Διάλεξε σενάριο' },
        'scenarios.weekNote':         { en: '(Scenarios for future weeks are locked)',                    el: '(Τα σενάρια μελλοντικών εβδομάδων είναι κλειδωμένα)' },
        'scenarios.week':             { en: 'Week',                                                       el: 'Εβδομάδα' },
        'scenarios.library':          { en: 'Library',                                                    el: 'Βιβλιοθήκη' },
        'scenarios.a11y.locked':      { en: 'locked',                                                     el: 'κλειδωμένο' },
        'scenarios.a11y.completed':   { en: 'completed',                                                  el: 'ολοκληρωμένο' },
        'scenarios.completed':        { en: 'Completed',                                                  el: 'Ολοκληρώθηκε' },
        'scenarios.minutes':          { en: 'min',                                                        el: 'λεπτά' },
        'scenarios.students':         { en: 'students',                                                   el: 'μαθητές' },
        // R7: the open demo's list (app.js _demoCardHTML): the hotel complaint
        // first, short cards with Play, the training mission last.
        'scenarios.startHere':        { en: 'Start here: a hotel complaint',                              el: 'Ξεκίνα εδώ: ένα παράπονο σε ξενοδοχείο' },
        'scenarios.play':             { en: 'Play',                                                       el: 'Παίξε' },
        'scenarios.trainingLine':     { en: 'A practice round: learn how the app works.',                 el: 'Γύρος εξάσκησης: μάθε πώς δουλεύει η εφαρμογή.' },
        'writing.backToLocation':     { en: 'Back to Station',                                            el: 'Πίσω στον σταθμό' },
        'writing.backToLocation.aria':{ en: 'Back to station screen',                                     el: 'Πίσω στον σταθμό' },
        'writing.title':              { en: 'Writing Task',                                               el: 'Εργασία γραφής' },
        'writing.autosaving':         { en: 'Auto-saving as you type',                                    el: 'Αποθηκεύεται μόνο του όσο γράφεις' },
        'writing.submitBtn':          { en: 'Submit Response',                                            el: 'Στείλε την αναφορά' },
        // Shown when a submit rejects. Without it the button stayed
        // disabled and nothing said why, so the team assumed it had worked.
        'writing.submitFailed':       { en: 'Your response could not be submitted. Check your connection and try again — nothing has been lost.',
                                          el: 'Η αναφορά δεν στάλθηκε. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά — δεν χάθηκε τίποτα.' },
        'writing.feedbackTitle':      { en: 'Feedback',                                                   el: 'Σχόλια' },
        'writing.continueBtn':        { en: 'Continue →',                                                 el: 'Συνέχεια →' },
        'writing.fullSupport':        { en: 'Full Support',                                               el: 'Πλήρης υποστήριξη' },
        'writing.minimalSupport':     { en: 'Minimal Support',                                            el: 'Ελάχιστη υποστήριξη' },
        'writing.noScaffolding':      { en: 'No scaffolding available for the current level',             el: 'Δεν υπάρχει διαθέσιμη υποστήριξη για αυτό το επίπεδο' },
        'writing.noTemplate':         { en: 'The response template is not available for the current scenario.', el: 'Το πρότυπο απάντησης δεν είναι διαθέσιμο για αυτό το σενάριο.' },
        // LOW-scaffolding checklist fallbacks (no HIGH template / no headings).
        'writing.checklistFollowTask':{ en: 'Follow the task instruction to complete your response.',      el: 'Ακολούθησε την οδηγία της εργασίας για να ολοκληρώσεις την απάντησή σου.' },
        'writing.checklistIncludeAll':{ en: 'Include all required information from the task.',            el: 'Βάλε όλες τις πληροφορίες που ζητά η εργασία.' },
        'writing.autosaveError':      { en: 'Could not save — storage full',                              el: 'Αδυναμία αποθήκευσης — ο χώρος είναι πλήρης' },
        // Shown above the writing surface when a non-Recorder takes over via
        // the manual fallback, so the Recorder's broadcast text is never lost
        // behind the handover. app.js#_seedFallbackFromRecorder had the Greek
        // inline as a `lang === 'el' ? …` ternary, which is correct at render
        // time but invisible to a retranslate pass — the heading froze in
        // whatever language the takeover happened in.
        'writing.carriedFromRecorder':{ en: 'Carried over from your Recorder',                            el: 'Από τον Καταγραφέα (αντιγράφηκε)' },

        // ── Writing-task TYPE BADGE (#task-type) ───────────────────────────
        // The badge above the task instruction. It shows an authored label,
        // never the raw machine key from scenarios-data.js, so a Greek
        // student reads it in Greek. Below are the authored labels for every writingTask.type the scenario data can
        // produce; look them up by prefixing the writingTask.type with the
        // taskType namespace below and passing that to i18nT with a fallback.
        // (Written out in prose rather than as a code sample on purpose: the
        // i18n coverage test scans for i18nT calls, and a literal example here
        // was picked up as a real key with no translation, failing the gate.)
        //
        // Values are written in Title Case, NOT uppercase, on purpose:
        // `.task-badge` already sets `text-transform: uppercase`, and CSS
        // uppercasing honours the Greek rule that all-caps drops the tonos
        // (ΔΙΑΓΝΩΣΤΙΚΕΣ ΣΗΜΕΙΩΣΕΙΣ). JavaScript's `.toUpperCase()` does NOT —
        // it yields the misspelt ΔΙΑΓΝΩΣΤΙΚΈΣ — so never re-add a JS uppercase
        // step here or at the call site.
        //
        // Keys 1–19 are the `type` values authored directly on writingTask.
        'taskType.complaint_investigation_report':
                                      { en: 'Complaint Investigation Report',                            el: 'Έκθεση Διερεύνησης Παραπόνου' },
        'taskType.coordination_brief':{ en: 'Coordination Brief',                                        el: 'Ενημερωτικό Σημείωμα Συντονισμού' },
        'taskType.customer_communication':
                                      { en: 'Customer Communication',                                    el: 'Επικοινωνία με τον Πελάτη' },
        'taskType.decision_report':   { en: 'Decision Report',                                           el: 'Έκθεση Απόφασης' },
        'taskType.detailed_status':   { en: 'Detailed Status Report',                                    el: 'Αναλυτική Αναφορά Κατάστασης' },
        'taskType.diagnostic_notes':  { en: 'Diagnostic Notes',                                          el: 'Διαγνωστικές Σημειώσεις' },
        'taskType.event_action_plan': { en: 'Event Action Plan',                                         el: 'Σχέδιο Δράσης Εκδήλωσης' },
        'taskType.guest_arrival_record':
                                      { en: 'Guest Arrival Record',                                      el: 'Δελτίο Άφιξης Πελάτη' },
        'taskType.guest_incident_report':
                                      { en: 'Guest Incident Report',                                     el: 'Αναφορά Συμβάντος Πελάτη' },
        // Tourism week 4: notes handed from one hotel department to the next
        // at shift change — the Greek workplace term is παράδοση βάρδιας.
        'taskType.handover_notes':    { en: 'Handover Notes',                                            el: 'Σημειώσεις Παράδοσης Βάρδιας' },
        'taskType.incident_resolution_report':
                                      { en: 'Incident Resolution Report',                                el: 'Έκθεση Επίλυσης Συμβάντος' },
        'taskType.initial_findings':  { en: 'Initial Findings',                                          el: 'Αρχικά Ευρήματα' },
        // Each such report summarises ONE person's account (the technician's, the
        // customer's) in reported speech — singular οπτικής, not plural.
        'taskType.perspective_summary':
                                      { en: 'Perspective Summary',                                       el: 'Σύνοψη Οπτικής Γωνίας' },
        'taskType.professional_document':
                                      { en: 'Professional Document',                                     el: 'Επαγγελματικό Έγγραφο' },
        'taskType.service_failure_analysis':
                                      { en: 'Service Failure Analysis',                                  el: 'Ανάλυση Αστοχίας Εξυπηρέτησης' },
        'taskType.service_recovery_report':
                                      { en: 'Service Recovery Report',                                   el: 'Έκθεση Αποκατάστασης Εξυπηρέτησης' },
        'taskType.situation_assessment':
                                      { en: 'Situation Assessment',                                      el: 'Εκτίμηση Κατάστασης' },
        'taskType.status_report':     { en: 'Status Report',                                             el: 'Αναφορά Κατάστασης' },
        'taskType.technical_analysis':{ en: 'Technical Analysis',                                         el: 'Τεχνική Ανάλυση' },
        // Keys 20–23 are types _normalizeScenarioShape() SYNTHESISES from a
        // legacy `writingTask.genre` string (slugified: lowercased, non
        // alphanumerics → '_'). They reach #task-type exactly like an authored
        // type, so they need labels too — omit them and weeks 5–6 fall back to
        // the raw slug.
        'taskType.decision_justification_email':
                                      { en: 'Decision Justification Email',                              el: 'Email Αιτιολόγησης Απόφασης' },
        'taskType.incident_report_entry':
                                      { en: 'Incident Report Entry',                                     el: 'Καταχώριση Αναφοράς Συμβάντος' },
        'taskType.joint_technical_recommendation_and_meeting_summary':
                                      { en: 'Joint Technical Recommendation & Meeting Summary',          el: 'Κοινή Τεχνική Εισήγηση & Σύνοψη Σύσκεψης' },
        'taskType.technical_coordination_email':
                                      { en: 'Technical Coordination Email',                              el: 'Email Τεχνικού Συντονισμού' },
        // Key 24 is _normalizeScenarioShape()'s last-resort default when a
        // location's writingTask carries neither `type` nor `genre`. No
        // deployed scenario hits it today, but the code path is live, so the
        // badge must still read as copy rather than as "WRITING TASK" by luck.
        'taskType.writing_task':      { en: 'Writing Task',                                              el: 'Εργασία γραφής' },

        // Live-session timer warnings (blocking modals at the 5' and 1' marks).
        'sessionTimer.warn5.title':   { en: '5 minutes remaining',                                        el: '5 λεπτά ακόμη' },
        'sessionTimer.warn5.body':    { en: 'Finish your current station and prepare to wrap up.',        el: 'Ολοκλήρωσε τον σταθμό σου και ετοιμάσου για το κλείσιμο.' },
        'sessionTimer.warn1.title':   { en: '1 minute remaining!',                                        el: '1 λεπτό ακόμη!' },
        'sessionTimer.warn1.body':    { en: 'Complete your writing now. Responses will be auto-saved.',   el: 'Ολοκλήρωσε τώρα το κείμενό σου. Οι απαντήσεις αποθηκεύονται αυτόματα.' },
        'sessionTimer.gotIt':         { en: 'Got it',                                                     el: 'Εντάξει' },
        // Passive phase notices (app.js _phaseNoticeText): a dismissable
        // status line, never a modal. {phase}/{next} are the scenario's own
        // bilingual phase names; {n} is seconds (warning) or minutes (enter).
        'phaseTimer.warning':         { en: 'About {n} seconds left in {phase}. Next: {next}. Move on when your team is ready.',
                                          el: 'Απομένουν περίπου {n} δευτερόλεπτα για τη φάση «{phase}». Ακολουθεί: «{next}». Προχώρα όταν είναι έτοιμη η ομάδα σου.' },
        'phaseTimer.enter':           { en: 'Now: {phase}, about {n} min. The timing is a guide, not a lock.',
                                          el: 'Τώρα: «{phase}», περίπου {n} λεπ. Ο χρόνος είναι ενδεικτικός, τίποτα δεν κλειδώνει.' },
        'phaseTimer.dismiss':         { en: 'Dismiss the timing notice',                                  el: 'Απόκρυψη της ειδοποίησης χρόνου' },
        // Teacher-lock modal (submissions blocked after the session ends).
        'sessionLock.title':          { en: 'Submissions unavailable',                                              el: 'Δεν γίνονται δεκτές υποβολές' },
        'sessionLock.lockedBy':       { en: 'Your teacher has locked the session or the session has ended.',               el: 'Ο/Η εκπαιδευτικός σου κλείδωσε το μάθημα ή το μάθημα έχει λήξει.' },
        'sessionLock.noSubmissions':  { en: 'You cannot send a report right now.',                        el: 'Δεν μπορείς να στείλεις αναφορά τώρα.' },
        'sessionLock.lockedAt':       { en: 'Locked at:',                                                 el: 'Κλειδώθηκε στις:' },
        'sessionLock.contactTeacher': { en: 'If you need to submit, please contact your teacher.',        el: 'Αν χρειάζεται να υποβάλεις κάτι, μίλησε με τον/την εκπαιδευτικό σου.' },
        'sessionLock.understood':     { en: 'Understood',                                                 el: 'Κατανοητό' },
        'writing.reportSingle':       { en: 'Report (1 of 1)',                                            el: 'Αναφορά (1 από 1)' },
        'writing.reportFmt':          { en: 'Report {current} of {total}',                                el: 'Αναφορά {current} από {total}' },
        'completion.title':           { en: 'Scenario Complete!',                                         el: 'Το σενάριο ολοκληρώθηκε!' },
        'completion.teamWork':        { en: "Your Team's Work",                                           el: 'Η δουλειά της ομάδας σου' },
        'completion.viewStandings':   { en: "View the weekly leaderboard",                                el: 'Δες την κατάταξη της εβδομάδας' },
        'completion.startNew':        { en: 'Start New Scenario',                                         el: 'Ξεκίνα νέο σενάριο' },
        'qr.roleRequired.title':      { en: 'Role Selection Required',                                    el: 'Διάλεξε πρώτα ρόλο' },
        'qr.roleRequired.intro':      { en: 'Before you can open a scenario, you need to:',               el: 'Πριν ανοίξεις ένα σενάριο, πρέπει να:' },
        'qr.roleRequired.step1':      { en: 'Select your <strong>subject area</strong>',                  el: 'διαλέξεις το <strong>μάθημά σου</strong>' },
        'qr.roleRequired.step2':      { en: 'Choose your <strong>team role</strong>',                     el: 'διαλέξεις τον <strong>ρόλο σου στην ομάδα</strong>' },
        'qr.roleRequired.step3':      { en: 'Wait for your teacher to <strong>add you to a team</strong>', el: 'περιμένεις να σε <strong>βάλει ο/η εκπαιδευτικός σε ομάδα</strong>' },
        'qr.roleRequired.goToSetup':  { en: 'Go to Team Setup',                                           el: 'Πήγαινε στην ομάδα σου' },

        // Common student-app alerts (app.js)
        'team-code.err.noId':         { en: 'Could not assign your student ID. Please check your connection and try again.',
                                          el: 'Δεν ήταν δυνατή η αντιστοίχιση του κωδικού μαθητή σου. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.' },
        // A captain's create-team that throws says so.
        'team-code.err.captainFailed': { en: 'Could not create your team. Check your connection and try again.',
                                          el: 'Δεν ήταν δυνατή η δημιουργία της ομάδας σου. Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.' },
        'writing.submittedBtn':       { en: '✓ Submitted',                                                 el: '✓ Στάλθηκε' },
        'writing.sendingBtn':         { en: 'Sending…',                                                     el: 'Γίνεται αποστολή…' },
        'writing.autosaved':          { en: '✓ Saved',                                                     el: '✓ Αποθηκεύτηκε' },
        // An Undo can land after the Recorder already reached the
        // completion screen; the retraction reopens the scenario and says so.
        'writing.undoReopenedScenario': { en: 'Your team withdrew the last report — the scenario is open again so you can resubmit.',
                                          el: 'Η ομάδα σου πήρε πίσω την τελευταία αναφορά — το σενάριο άνοιξε ξανά για να τη στείλει ξανά.' },
        'writing.undoReopenedTitle':    { en: 'Report withdrawn',                                           el: 'Η αναφορά αποσύρθηκε' },
        // The live device now notices a mid-lesson removal / team change.
        'team.membershipLost':          { en: 'Your teacher changed your team. If you were placed on another team you will join it automatically — otherwise wait to be assigned.',
                                          el: 'Ο/Η εκπαιδευτικός σου άλλαξε την ομάδα σου. Αν σε έβαλε σε άλλη ομάδα, θα μπεις σε αυτήν αυτόματα — αλλιώς περίμενε να σου οριστεί ομάδα.' },
        'team.membershipLostTitle':     { en: 'Team changed',                                               el: 'Αλλαγή ομάδας' },
        // A page inside the lesson whose role moved to another window or device.
        'team.roleMovedElsewhere':      { en: 'Your role changed in another window or on another device, so the lesson closed here. Team Setup shows the role you hold now.',
                                          el: 'Ο ρόλος σου άλλαξε σε άλλο παράθυρο ή σε άλλη συσκευή, γι\' αυτό το μάθημα έκλεισε εδώ. Η οθόνη «Η ομάδα σου» δείχνει τον ρόλο που έχεις τώρα.' },
        'team.roleMovedElsewhereTitle': { en: 'Role changed',                                               el: 'Αλλαγή ρόλου' },
        'writing.templateAria':       { en: 'Fill in the team response template',                          el: 'Συμπλήρωσε το πρότυπο απάντησης της ομάδας' },
        'panel.sharedDone':           { en: '✓ Shared!',                                                   el: '✓ Το είπες!' },
        'scenarios.noneForSubject':   { en: 'No scenarios available for the chosen subject. Please select a different subject.',
                                          el: 'Δεν υπάρχουν σενάρια για αυτό το μάθημα. Διάλεξε άλλο μάθημα.' },
        'a11y.skipToMain':            { en: 'Skip to main content',                                        el: 'Μετάβαση στο κύριο περιεχόμενο' },
        // Offline/online + in-app SW update toasts (js/offline-manager.js)
        'offline.banner':             { en: "You're offline. Changes will sync when connection is restored.",
                                          el: 'Είσαι εκτός σύνδεσης. Οι αλλαγές θα συγχρονιστούν όταν επανέλθει η σύνδεση.' },
        'offline.limit':              { en: 'The app has reached its limit for today. Your work is safe on the device. To send it, open the app on the same device tomorrow after 10:00.',
                                          el: 'Η εφαρμογή έφτασε το όριό της για σήμερα. Η δουλειά σου είναι ασφαλής σε αυτή τη συσκευή. Για να σταλεί, άνοιξε εδώ την εφαρμογή αύριο μετά τις 10:00.' },
        'offline.limitMorning':       { en: 'The app has reached its limit for now. Your work is safe on the device. To send it, open the app on the same device after 10:00.',
                                          el: 'Η εφαρμογή έφτασε το όριό της για την ώρα. Η δουλειά σου είναι ασφαλής σε αυτή τη συσκευή. Για να σταλεί, άνοιξε εδώ την εφαρμογή μετά τις 10:00.' },
        'offline.reconnected':        { en: 'Back online! Your work is being synced.',                     el: 'Επανασύνδεση! Η εργασία σου συγχρονίζεται.' },
        'offline.unsaved':            { en: "You're offline. Keep the report open.",                       el: 'Είσαι εκτός σύνδεσης. Κράτησε ανοιχτή την αναφορά.' },
        'offline.retrySave':          { en: 'Back online. Save your draft again.',                         el: 'Η σύνδεση επανήλθε. Αποθήκευσε ξανά το πρόχειρό σου.' },
        'update.available':           { en: 'A new version is available!',                                 el: 'Υπάρχει νέα έκδοση!' },
        'update.now':                 { en: 'Update Now',                                                  el: 'Ενημέρωση τώρα' },
        // The worker auto-activates, so by the time the prompt appears
        // the update is already applied and only the PAGE is stale. The strings
        // below say so, instead of offering a choice that was never on the table.
        'update.applied':             { en: 'Updated in the background. Reload to finish.',                el: 'Ενημερώθηκε στο παρασκήνιο. Κάνε επαναφόρτωση για να ολοκληρωθεί.' },
        'update.reload':              { en: 'Reload',                                                      el: 'Επαναφόρτωση' },
        'update.dismiss':             { en: 'Not now',                                                     el: 'Όχι τώρα' },
        // Writing-task countdown (js/writing-task-timer.js)
        // The report's clock, labelled for what it counts down, beside Submit;
        // the lesson's clock in the header is "Lesson" (sessionTimer.label).
        'writing.timer.remaining':    { en: 'Report time',                                                 el: 'Χρόνος αναφοράς' },
        'sessionTimer.label':         { en: 'Lesson',                                                      el: 'Μάθημα' },
        // The countdown warnings, announced through the timer's live
        // region, so the wording reaches students who cannot see the pulse
        // or hear the beep.
        'writing.timer.warn60':       { en: 'One minute remaining. Please wrap up your writing.',
                                          el: 'Απομένει ένα λεπτό. Ολοκλήρωσε το κείμενό σου.' },
        'writing.timer.warn30':       { en: 'Thirty seconds remaining. Your work will be sent automatically when the time is up.',
                                          el: 'Απομένουν τριάντα δευτερόλεπτα. Η εργασία σου θα σταλεί αυτόματα μόλις τελειώσει ο χρόνος.' },
        'writing.timer.expired':      { en: "Time's Up!",                                                  el: 'Ο χρόνος τελείωσε!' },
        // The deadline overlay now reports what actually happened
        // instead of asserting a save before the submit had even started.
        'writing.timer.submitting':   { en: 'Sending your team\u2019s response…',
                                          el: 'Αποστολή της απάντησης της ομάδας σου…' },
        'writing.timer.submitted':    { en: 'Your team\u2019s response was sent.',
                                          el: 'Η απάντηση της ομάδας σου εστάλη.' },
        'writing.timer.inflight':     { en: 'Your team\u2019s response is being sent.',
                                          el: 'Η απάντηση της ομάδας σου αποστέλλεται.' },
        'writing.timer.draftOnly':    { en: 'Your work is saved on the device, but it was not sent as your team response.',
                                          el: 'Η εργασία σου αποθηκεύτηκε σε αυτή τη συσκευή, αλλά δεν εστάλη ως απάντηση της ομάδας.' },
        'writing.timer.failed':       { en: 'Your response could NOT be sent. Tell your teacher before you continue.',
                                          el: 'Η απάντησή σου ΔΕΝ εστάλη. Ενημέρωσε τον εκπαιδευτικό σου πριν συνεχίσεις.' },
        'writing.timer.unknown':      { en: 'We could not confirm your response was sent. Tell your teacher before you continue.',
                                          el: 'Δεν μπορέσαμε να επιβεβαιώσουμε ότι στάλθηκε η απάντησή σου. Ενημέρωσε τον εκπαιδευτικό σου πριν συνεχίσεις.' },
        'writing.timer.dismiss':      { en: 'OK',                                                              el: 'Εντάξει' },
        'writing.timer.autosaved':    { en: 'Your work has been saved automatically.',                     el: 'Η δουλειά σου αποθηκεύτηκε αυτόματα.' },
        // Team-join result messages (js/team-manager.js TM_T)
        'team.join.already':          { en: 'You are already in the team.',                                el: 'Είσαι ήδη σε αυτή την ομάδα.' },
        'team.join.pickSize':         { en: 'As the first member, please select your team size.',          el: 'Ως πρώτο μέλος, επίλεξε το μέγεθος της ομάδας.' },
        'team.join.createdCaptain':   { en: 'Team created! You are the captain.',                          el: 'Η ομάδα δημιουργήθηκε! Είσαι αρχηγός της.' },
        'team.join.joined':           { en: 'Successfully joined the team!',                               el: 'Μπήκες στην ομάδα με επιτυχία!' },
        // Shared dialog chrome (js/ui-dialogs.js defaults)
        'dialog.confirmTitle':        { en: 'Please confirm',                                              el: 'Επιβεβαίωση' },
        'dialog.cancel':              { en: 'Cancel',                                                      el: 'Άκυρο' },
        // Browser-tab titles
        'app.docTitle':               { en: 'MARS-VET AR Learning Experience',                             el: 'MARS-VET Εμπειρία Μάθησης AR' },
        'progress.titleTab':          { en: 'MARS-VET - Your Learning Journey',                            el: 'MARS-VET - Το ταξίδι μάθησής σου' },
        // Screen-reader labels (data-i18n-aria-label)
        // The text-size control's heading, one language at a time (it read
        // "Text size / Μέγεθος κειμένου" in both).
        'a11y.textSize':              { en: 'Text size',                                                   el: 'Μέγεθος κειμένου' },
        'a11y.textSizeOptions':       { en: 'Text size options',                                           el: 'Επιλογές μεγέθους κειμένου' },
        'a11y.sizeNormal':            { en: 'Normal text size (100%)',                                     el: 'Κανονικό μέγεθος κειμένου (100%)' },
        'a11y.sizeLarge':             { en: 'Large text size (125%)',                                      el: 'Μεγάλο μέγεθος κειμένου (125%)' },
        'a11y.sizeXL':                { en: 'Extra large text size (150%)',                                el: 'Πολύ μεγάλο μέγεθος κειμένου (150%)' },
        'a11y.prevLocation':          { en: 'Previous station',                                            el: 'Προηγούμενος σταθμός' },
        'a11y.nextLocation':          { en: 'Next station',                                                el: 'Επόμενος σταθμός' },
        // The same nav mixed both conventions: prev/next carried
        // data-i18n-aria-label, the two buttons that drive every lesson did
        // not. aria-label wins over content, so a Greek student heard "Open
        // augmented reality camera view" between two Greek labels. The label
        // now reuses the visible "AR View" / "Προβολή AR" (see the writing-task
        // note below), and names no camera: the view is a 2D scene.
        'a11y.arView':                { en: 'Open AR View',                                                el: 'Άνοιγμα Προβολής AR' },
        // Voice control needs the words as displayed.
        'a11y.writingTask':           { en: 'Open writing task',                                           el: 'Εργασία γραφής' },
        'a11y.needHelp':              { en: 'Need help?',                                                  el: 'Χρειάζεσαι βοήθεια;' },
        'a11y.profile':               { en: 'Your profile',                                                el: 'Το προφίλ σου' },
        'a11y.progressSections':      { en: 'Progress sections',                                           el: 'Ενότητες προόδου' },
        'ar.nav.region':              { en: 'Station navigation',                                          el: 'Πλοήγηση σταθμών' },
        'ar.storyGuide.region':       { en: 'Story guide narration',                                       el: 'Αφήγηση οδηγού ιστορίας' },
        'ar.camControls.region':      { en: 'AR view controls',                                            el: 'Χειριστήρια προβολής AR' },
        'ar.scanBtn':                 { en: 'Open the AR scene',                                           el: 'Άνοιγμα της σκηνής AR' },
        'ar.infoToggle':              { en: 'Toggle AR information overlay',                               el: 'Εναλλαγή επικάλυψης πληροφοριών AR' },
        'ar.vocabToggle':             { en: 'Toggle AR vocabulary overlay',                                el: 'Εναλλαγή επικάλυψης λεξιλογίου AR' },
        'ar.closeCam':                { en: 'Close AR view',                                               el: 'Κλείσιμο προβολής AR' },
        'ar.vocabList.region':        { en: 'AR vocabulary list',                                          el: 'Λίστα λεξιλογίου AR' },
        'ar.vocabClose':              { en: 'Close vocabulary overlay',                                    el: 'Κλείσιμο επικάλυψης λεξιλογίου' },
        'ar.image.region':            { en: 'AR reference image',                                          el: 'Εικόνα αναφοράς AR' },
        'ar.imageClose':              { en: 'Close image overlay',                                         el: 'Κλείσιμο επικάλυψης εικόνας' },
        // Paper-arm notice: paper classes work from the printed kits and
        // never use the app (app.js maybeShowPaperNotice).
        'paper.notice.title':         { en: 'Your class works on paper',                                   el: 'Αυτή η τάξη εργάζεται σε έντυπο υλικό' },
        'paper.notice.body':          { en: "Your class works on paper. Use the printed station sheets from your teacher. You do not need the app for lessons.",
                                          el: 'Η τάξη σου δουλεύει με έντυπο υλικό. Δεν χρειάζεσαι την εφαρμογή στο μάθημα. Χρησιμοποίησε τα φύλλα σταθμών που σου δίνει ο/η εκπαιδευτικός.' },
        'paper.notice.survey':        { en: 'Open the research questionnaire',                              el: 'Άνοιξε το ερωτηματολόγιο έρευνας' },
        'paper.notice.surveyHint':    { en: 'Only when your teacher asks.',
                                          el: 'Μόνο όταν το ζητήσει ο/η εκπαιδευτικός.' },
        // The two buttons on the paper-entry screen. Their English
        // fallbacks rendered on a Greek page, so half the screen was
        // translated and half was not.
        'paper.notice.profile':       { en: 'Open my profile',                                              el: 'Άνοιξε το προφίλ μου' },
        'paper.notice.rankings':      { en: 'Rankings',                                                     el: 'Κατάταξη' },
        // Found by the coverage scan, on the SAME paper
        // entry screen: the hint under the questionnaire button.
        'paper.notice.surveyHint2':   { en: 'Fill the research questionnaire from your profile when your teacher asks — your answers link to your research code automatically.',
                                          el: 'Συμπλήρωσε το ερωτηματολόγιο έρευνας από το προφίλ σου όταν το ζητήσει ο/η εκπαιδευτικός — οι απαντήσεις σου συνδέονται αυτόματα με τον ερευνητικό σου κωδικό.' },
        // The standings card a paper-condition student reaches from the
        // button above. Same problem, one screen further on.
        'paper.standings.title':      { en: 'Class standings',                                              el: 'Κατάταξη τάξης' },
        'paper.standings.empty':      { en: 'Class standings will appear here once your teacher publishes them.',
                                          el: 'Η κατάταξη της τάξης θα εμφανιστεί εδώ μόλις τη δημοσιεύσει ο/η εκπαιδευτικός.' },
        // The paper view shows the student's own team and the one on either
        // side (as the AR view does); a team missing from the published
        // list sees no other team, and is told why.
        'paper.standings.notListed':  { en: "Your team's standing will appear here once your teacher publishes it.",
                                          el: 'Η θέση της ομάδας σου θα εμφανιστεί εδώ μόλις τη δημοσιεύσει ο/η εκπαιδευτικός.' },
        // Spoken to a NON-Recorder watching the form fill in. Their
        // "watch it live" screen was silent: the mirror sets values from
        // script, and a scripted value change fires nothing a screen reader
        // reports. Debounced by ~1.5s so a typing Recorder does not produce a
        // running commentary.
        'watch.live.form':            { en: 'The {role} updated the form.',
                                          el: 'Ο {role} ενημέρωσε τη φόρμα.' },
        'watch.live.text':            { en: 'The {role} updated the response.',
                                          el: 'Ο {role} ενημέρωσε την απάντηση.' },
        // Shown while a student waits for a place on a full team.
        'roster.teamFullWait':        { en: 'Your team is currently full. Stay on the page — you will join automatically as soon as your teacher frees a spot.',
                                          el: 'Η ομάδα σου είναι αυτή τη στιγμή πλήρης. Μείνε σε αυτή την οθόνη — θα μπεις αυτόματα μόλις ο/η εκπαιδευτικός ελευθερώσει μια θέση.' },
        // The student is on rosters in two classes and the device has no
        // live session to tell them apart. Says what to DO, and names the
        // person who can fix it: the alternative was being placed in whichever
        // class Firestore listed first, with no message at all.
        'roster.multiClass':          { en: 'You are on the roster for more than one class, so we cannot tell which team to put you in. Ask your teacher to remove you from the class you are not in — you will join automatically once they do.',
                                          el: 'Είσαι στη λίστα μαθητών σε περισσότερες από μία τάξεις, οπότε δεν μπορούμε να καταλάβουμε σε ποια ομάδα να σε βάλουμε. Ζήτησε από τον/την εκπαιδευτικό σου να σε αφαιρέσει από την τάξη στην οποία δεν ανήκεις — θα μπεις αυτόματα μόλις το κάνει.' },
        // The teacher asked for N teams and got fewer, because the
        // T### range is full. Creating a team the research export cannot see
        // is the alternative, so the message has to be sayable in both languages.
        'team.createdPartial':        { en: 'Teams created: {n} of {requested}. There are no team IDs left. Please delete unused teams and try again.',
                                          el: 'Νέες ομάδες: {n} από {requested}. Δεν υπάρχουν διαθέσιμοι κωδικοί ομάδας. Διαγράψτε ομάδες που δεν χρησιμοποιούνται και δοκιμάστε ξανά.' },
        // Research questionnaire tab on the student progress page
        'progress.research.title':    { en: 'Research Questionnaires',                                      el: 'Ερωτηματολόγια Έρευνας' },
        'progress.research.body':     { en: 'Fill each one in when your teacher asks.',
                                          el: 'Συμπλήρωσε το καθένα όταν το ζητήσει ο/η εκπαιδευτικός.' },
        'progress.research.t1':       { en: 'T1 — before the programme',                                    el: 'T1 — πριν από το πρόγραμμα' },
        'progress.research.t2':       { en: 'T2 — after the programme',                                     el: 'T2 — μετά το πρόγραμμα' },
        'progress.research.t3':       { en: 'T3 — follow-up',                                               el: 'T3 — επαναμέτρηση' },
        // Under the consent button of a paper student's page.
        'progress.paper.withdrawNote': { en: '“Delete my data” also deletes your answers at the shared computer, if you wrote the same name and class in the questionnaire here. If you did not, tell your teacher.',
                                          el: 'Η «Διαγραφή των δεδομένων μου» διαγράφει και τις απαντήσεις σου στον κοινόχρηστο υπολογιστή, αν έγραψες το ίδιο όνομα και την ίδια τάξη στο ερωτηματολόγιο εδώ. Αν δεν τα έγραψες, πες το στον εκπαιδευτικό σου.' },
        'progress.research.done':     { en: 'Completed',                                                    el: 'Ολοκληρώθηκε' },
        'app.draftSaved':             { en: 'Draft saved!',                                                el: 'Το πρόχειρο αποθηκεύτηκε!' },
        // The revision phase. Shown when a student who has finished
        // every week of their track revisits one and tries to submit. Not an
        // error: they have completed the course and are reading it back, so
        // the wording states what IS true (answers visible, nothing recorded)
        // rather than apologising for a refusal.
        'app.revision.readOnly':      { en: 'You have finished the course — you are in review mode. Your answers are shown, but nothing you type here is submitted or marked.', el: 'Έχεις ολοκληρώσει το πρόγραμμα — εδώ κάνεις επανάληψη. Οι απαντήσεις εμφανίζονται, αλλά ό,τι γράφεις δεν υποβάλλεται ούτε βαθμολογείται.' },
        'app.revision.answersTitle': { en: 'Model answers',                                              el: 'Ενδεικτικές απαντήσεις' },
        'app.revision.banner':        { en: 'Review mode — the course is complete. Nothing here is recorded.', el: 'Λειτουργία επανάληψης — το πρόγραμμα ολοκληρώθηκε. Τίποτα εδώ δεν καταγράφεται.' },
        'app.scenarioAlreadyComplete': { en: 'The scenario is already complete. Returning to the scenarios list so you don\'t overwrite your team\'s work.',
                                          el: 'Αυτό το σενάριο έχει ήδη ολοκληρωθεί. Επιστροφή στη λίστα σεναρίων για να μην αντικαταστήσεις τη δουλειά της ομάδας σου.' },
        // Shown when the last station is finished but an earlier
        // location's report was skipped. The student is routed back rather
        // than allowed to lock the scenario with an unwritable gap.
        'app.reportStillMissingTitle': { en: 'One report left',
                                          el: 'Μία αναφορά ακόμη' },
        'app.reportStillMissing':     { en: 'One station still needs its report. You have been taken back to it — finish it and the scenario will complete.',
                                          el: 'Ένας σταθμός θέλει ακόμα την αναφορά του. Σε φέραμε πίσω σε αυτόν — τελείωσέ τον και το σενάριο θα ολοκληρωθεί.' },
        // More than one report missing, and the message for a teammate who
        // does not write the report (proceedAfterWriting).
        'app.reportsStillMissingTitle': { en: '{n} reports left',
                                          el: '{n} αναφορές ακόμη' },
        'app.reportsStillMissing':    { en: '{n} stations still need their reports. You are back at the first one: write and send it, then the next.',
                                          el: '{n} σταθμοί θέλουν ακόμα την αναφορά τους. Επέστρεψες στον πρώτο: γράψε και στείλε την αναφορά του και μετά την επόμενη.' },
        'writing.notInResearchWriter': { en: 'You are not taking part in the research, so your device does not send the team\'s report. It passes to a teammate who takes part, and they write and send it. If nobody in your team takes part, tell your teacher.', el: 'Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει την αναφορά της ομάδας. Περνά σε ένα μέλος της ομάδας σου που συμμετέχει, και αυτό τη γράφει και τη στέλνει. Αν κανείς στην ομάδα σου δεν συμμετέχει, πες το στον εκπαιδευτικό σου.' },
        'writing.notInResearchWatcher': { en: 'You are not taking part in the research, so your device does not send the report.', el: 'Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει την αναφορά.' },
        'writing.reportNotSent': { en: 'Your report is not sent.', el: 'Η αναφορά σου δεν στάλθηκε.' },
        // On the report's page, once the team has sent it (_applyWritingRoleGate).
        'writing.reportSent': { en: 'Your team has sent the report.', el: 'Η ομάδα σου έστειλε την αναφορά.' },
        // A Recorder who was offline while the seat passed to a teammate (_showOwnAnswers, _tellSeatPassed).
        'writing.ownAnswersUndo': { en: 'The Recorder had already sent the report. It does not have the lines below, which you wrote. To add them, press Undo.', el: 'Ο Καταγραφέας είχε ήδη στείλει την αναφορά. Δεν έχει τις γραμμές που βλέπεις εδώ και έγραψες εσύ. Για να μπουν, πάτησε «Αναίρεση».' },
        'writing.ownAnswers': { en: 'You wrote the lines below, but the report does not have them. Read them to your team.', el: 'Αυτά τα έγραψες εσύ, αλλά η αναφορά δεν τα έχει. Διάβασέ τα στην ομάδα σου.' },
        'writing.seatPassedTitle': { en: 'The {role} now writes the report', el: 'Την αναφορά τη γράφει τώρα ο {role}' },
        'writing.seatPassed': { en: "Your device was offline, so your report did not reach your team. The report's page still shows what you wrote. Read it to your team.",
                                          el: 'Η συσκευή σου ήταν εκτός σύνδεσης, οπότε η αναφορά σου δεν έφτασε στην ομάδα σου. Στη σελίδα της αναφοράς βλέπεις ακόμα όσα έγραψες. Διάβασέ τα στην ομάδα σου.' },
        'app.reportStillMissingTeam': { en: 'Your team still has to send the station\'s report, so you are back at the station. The {role} writes it: tell them what your role found.',
                                          el: 'Η ομάδα σου πρέπει ακόμα να στείλει την αναφορά του σταθμού, γι\' αυτό επέστρεψες στον σταθμό. Τη γράφει ο {role}: πες του τι βρήκε ο ρόλος σου.' },
        'app.reportsStillMissingTeam': { en: 'Your team still has {n} reports to send. You are back at the first station without one. The {role} writes them: tell them what your role found.',
                                          el: 'Η ομάδα σου έχει ακόμα {n} αναφορές να στείλει. Επέστρεψες στον πρώτο σταθμό που δεν έχει αναφορά. Τις γράφει ο {role}: πες του τι βρήκε ο ρόλος σου.' },
        // Another week tapped during a lesson (loadScenarioList).
        'app.scenarioNotThisLesson':  { en: 'Your class is working on "{scenario}" in the lesson now. You can look back at other weeks when the course is finished.',
                                          el: 'Η τάξη σου δουλεύει τώρα στο μάθημα στο «{scenario}». Μπορείς να ξαναδείς τις άλλες εβδομάδες όταν ολοκληρωθεί το πρόγραμμα.' },
        'scenarios.a11y.notThisLesson': { en: 'not in the lesson now',                                     el: 'όχι στο τωρινό μάθημα' },
        'app.scenarioLockedUntilWeek': { en: 'The scenario is locked until Week {week}. Your teacher will unlock it when ready.',
                                          el: 'Αυτό το σενάριο είναι κλειδωμένο μέχρι την Εβδομάδα {week}. Ο/Η εκπαιδευτικός σου θα το ξεκλειδώσει όταν έρθει η ώρα.' },
        'app.draftSaveQuotaFull':     { en: 'Could not save your draft — your device storage may be full. Free up some space or copy your response somewhere safe.',
                                          el: 'Δεν ήταν δυνατή η αποθήκευση του προχείρου — ο αποθηκευτικός χώρος της συσκευής σου ίσως είναι γεμάτος. Ελευθέρωσε χώρο ή αντίγραψε την απάντησή σου κάπου ασφαλές.' },
        'app.consentWithdrawn':       { en: 'Your consent has been withdrawn. You can keep using the app and working with your team, and nothing more is saved from you for the research.',
                                          el: 'Η συγκατάθεσή σου ανακλήθηκε. Μπορείς να συνεχίσεις να χρησιμοποιείς την εφαρμογή και να δουλεύεις με την ομάδα σου, και δεν αποθηκεύεται τίποτα άλλο από εσένα για την έρευνα.' },
        'app.erasureSaveFailed':      { en: 'Your deletion request could not be saved. Please try again with an internet connection.',
                                          el: 'Το αίτημα διαγραφής σου δεν αποθηκεύτηκε. Δοκίμασε ξανά με σύνδεση στο διαδίκτυο.' },
        'app.noWritingTask':          { en: 'No writing task for the current station',                       el: 'Δεν υπάρχει εργασία γραφής για αυτόν τον σταθμό.' },
        'app.scenarioNotFound':       { en: 'Scenario not found',                                             el: 'Το σενάριο δεν βρέθηκε.' },
        'app.arMomentCaptured':       { en: 'AR moment captured! (Screenshot saved to your device)',          el: 'Η στιγμή AR αποτυπώθηκε! (Το στιγμιότυπο αποθηκεύτηκε στη συσκευή σου)' },

        // ── Role names (student-facing) ────────────────────────────────
        'role.navigator':             { en: 'Navigator',                                                      el: 'Πλοηγός' },
        'role.narrator':              { en: 'Narrator',                                                       el: 'Αφηγητής' },
        'role.recorder':              { en: 'Recorder',                                                       el: 'Καταγραφέας' },
        'role.critic':                { en: 'Critic',                                                         el: 'Κριτικός' },

        // ── Per-location role-content panel ────────────────────────────
        'panel.yourTask':             { en: 'Your Task',                                                   el: 'Η εργασία σου' },
        'panel.yourTasksCombined':    { en: 'Your Tasks (Combined Role)',                                  el: 'Οι εργασίες σου (συνδυασμένος ρόλος)' },
        'panel.keyDetail':            { en: 'Your Key Detail',                                             el: 'Η βασική σου λεπτομέρεια' },
        'panel.secretInfo':           { en: 'Secret Info',                                                 el: 'Μυστική πληροφορία' },
        'panel.secretInfoCombined':   { en: 'Secret Info (Combined Role)',                                 el: 'Μυστική πληροφορία (συνδυασμένος ρόλος)' },
        'panel.asRole':               { en: 'As {role}:',                                                     el: 'Ως {role}:' },
        'panel.sharedBtn':            { en: 'I Shared the Information With My Team',                       el: 'Το είπα στην ομάδα μου' },
        'panel.reviewAll':            { en: 'Review all the information below and work with your team to complete the task.',
                                        el: 'Δες όλες τις πληροφορίες πιο κάτω και δούλεψε με την ομάδα σου για να ολοκληρωθεί η εργασία.' },
        'panel.navInfo':              { en: 'Navigator info',                                                 el: 'Πληροφορίες Πλοηγού' },
        'panel.contextInfo':          { en: 'Narrator info',                                                  el: 'Πληροφορίες Αφηγητή' },
        'panel.docInfo':              { en: 'Recorder info',                                                  el: 'Πληροφορίες Καταγραφέα' },
        'panel.qualityInfo':          { en: 'Critic info',                                                    el: 'Πληροφορίες Κριτικού' },
        'panel.allTeamInfo':          { en: 'All Team Information:',                                        el: 'Όλες οι πληροφορίες της ομάδας:' },
        // The shared brief's every-role perspective section.
        'panel.allPerspectives':      { en: 'All Perspectives:',                                            el: 'Όλα τα κομμάτια:' },
        'panel.keyDetailShort':       { en: 'Key Detail:',                                                  el: 'Βασική λεπτομέρεια:' },
        'panel.teamTasks':            { en: 'Team Tasks:',                                                 el: 'Εργασίες ομάδας:' },

        // ── Required observations header ───────────────────────────────
        'obs.requiredAR':             { en: 'Required Observations ({m}/{t}) — tap each one in AR to mark it',
                                        el: 'Απαιτούμενες παρατηρήσεις ({m}/{t}) — πάτα την καθεμία στο AR για να τη σημειώσεις' },
        'obs.requiredPaper':          { en: 'Required Observations ({m}/{t}) — check each one after reviewing the printed scene',
                                        el: 'Απαιτούμενες παρατηρήσεις ({m}/{t}) — τσέκαρε την καθεμία αφού δεις την εκτυπωμένη σκηνή' },
        // The status word beside that header, and the panel's own
        // aria-label. Both were hardcoded English literals in
        // app.js#buildHotspotPanelHTML / #renderHotspotChecklist, so the
        // required-observations panel on the writing screen read
        // "Απαιτούμενες Παρατηρήσεις (0/3) … · Still pending" — a Greek
        // header with an English verdict hanging off it, in EVERY language,
        // not just after a toggle. The panel gates submission, so the word
        // that says whether the gate is open has to be readable.
        'obs.statusComplete':         { en: 'All required observations marked',                            el: 'Όλες οι απαιτούμενες παρατηρήσεις σημειώθηκαν' },
        'obs.statusPending':          { en: 'Still pending',                                               el: 'Εκκρεμούν ακόμη' },
        'obs.panelAria':              { en: 'Required observations',                                       el: 'Απαιτούμενες παρατηρήσεις' },

        // ── End-of-scenario completion screen ──────────────────────────
        // The closing line, in every class (app.js _renderClosingLine): what
        // was done and each station's report score. "Great work, {team}!"
        // must not stand under a low score; the
        // praise comes only with reports that scored well, and a run whose
        // scores cannot be read (alone, offline) gets the plain line.
        'comp.closing':               { en: 'You completed "{scenario}". Report scores: {scores}.',
                                        el: 'Ολοκλήρωσες το σενάριο «{scenario}». Βαθμοί αναφορών: {scores}.' },
        'comp.closing.strong':        { en: 'Great work! You completed "{scenario}". Report scores: {scores}.',
                                        el: 'Πολύ καλή δουλειά! Ολοκλήρωσες το σενάριο «{scenario}». Βαθμοί αναφορών: {scores}.' },
        'comp.closing.plain':         { en: 'You completed "{scenario}".',
                                        el: 'Ολοκλήρωσες το σενάριο «{scenario}».' },
        // The four labels below were the RESEARCHER's names for their own
        // measures, shown verbatim to a 15-year-old on the screen that tells
        // them how their lesson went: "Research Collaboration Score", "Team
        // Interdependence", "Info Integration", "Info Sharing Events". The
        // Greek was a faithful translation of the same jargon, so it read no
        // better. The numbers, the fields they come from and the export
        // columns are all unchanged — only what the student is called them.
        'comp.researchScore':         { en: 'How well your team worked together',                            el: 'Πόσο καλά δούλεψε η ομάδα σου' },
        'comp.soloRun':               { en: 'You worked on the scenario on your own, so there is no teamwork score — those measures need at least two people.', el: 'Αυτό το σενάριο το έκανες χωρίς ομάδα, οπότε δεν υπάρχει βαθμός ομαδικότητας — αυτές οι μετρήσεις χρειάζονται τουλάχιστον δύο άτομα.' },
        'comp.interdependence':       { en: 'Relying on each other',                                          el: 'Στήριξη ο ένας στον άλλο' },
        'comp.integration':           { en: 'Bringing information together',                                  el: 'Συνδυασμός πληροφοριών' },
        'comp.sharingEvents':         { en: 'Times you shared something',                                     el: 'Φορές που μοιράστηκες κάτι' },
        'comp.contributions':         { en: 'Contributions',                                                  el: 'Συνεισφορές' },
        // What the two percentages measure, under them, so neither number
        // stands unexplained.
        'comp.tilesHow':              { en: "Relying on each other mixes sharing, taking turns and using each other's information. Bringing information together is how much of your teammates' information your reports used.",
                                        el: 'Η «Στήριξη ο ένας στον άλλο» συνδυάζει το μοίρασμα, τη σειρά στις ενέργειες και τη χρήση των πληροφοριών των άλλων. Ο «Συνδυασμός πληροφοριών» δείχνει πόσες πληροφορίες των συμπαικτών σου χρησιμοποίησαν οι αναφορές της ομάδας σου.' },
        'comp.storyOutcome':          { en: 'Story Outcome',                                               el: 'Έκβαση της ιστορίας' },
        // Outcome text is driven by the team's ACTUAL integration score,
        // so a team that wrote nothing never reads "the customer is
        // satisfied". Honest but encouraging, and bilingual. The reports'
        // own result comes first (app.js _reportOutcomeTier).
        // Submission is FINAL — there is no resubmit path — so the outcomes read as
        // closing summaries. Never ask the team to revise, rebuild, go back
        // or resubmit here: the screen they are on cannot be returned from.
        'comp.outcome.exceptional':   { en: 'Excellent teamwork — your report captured the scene accurately and pulled together what every role found.',
                                          el: 'Εξαιρετική ομαδική δουλειά — η αναφορά της ομάδας σου αποτύπωσε σωστά τη σκηνή και συνδύασε όσα βρήκε κάθε ρόλος.' },
        'comp.outcome.satisfactory':  { en: 'Solid work. Your report uses the scene evidence well; a few details could still be stronger.',
                                          el: 'Καλή δουλειά. Η αναφορά της ομάδας σου αξιοποιεί καλά τα στοιχεία της σκηνής· λίγες λεπτομέρειες μπορούν ακόμη να βελτιωθούν.' },
        'comp.outcome.needsImprovement': { en: 'A start, but the report is missing a lot of the scene evidence — much of what each role found didn’t make it in. Your teacher will review it.',
                                          el: 'Μια αρχή, αλλά λείπουν πολλά στοιχεία της σκηνής από την αναφορά — αρκετά από όσα βρήκε κάθε ρόλος δεν μπήκαν. Ο/Η εκπαιδευτικός σου θα την ελέγξει.' },
        'comp.outcome.challenging':   { en: 'Most of the report doesn’t match the scene evidence. Your teacher will review it.',
                                          el: 'Το μεγαλύτερο μέρος της αναφοράς δεν ταιριάζει με τα στοιχεία της σκηνής. Ο/Η εκπαιδευτικός σου θα την ελέγξει.' },
        // No score (no answer could be checked): app.js asked for no key and
        // got its English fallback on a Greek screen.
        'comp.outcome.teacherReview': { en: 'Your teacher will review the report your team submitted.',
                                          el: 'Ο/Η εκπαιδευτικός σου θα ελέγξει την αναφορά που έστειλε η ομάδα σου.' },
        'comp.decisionsFmt':          { en: 'Decisions: {a}/{b} optimal',                                     el: 'Αποφάσεις: {a}/{b} βέλτιστες' },
        // Shown instead of the ratio when the scenario's decisions were all
        // open-ended deliberations — there is no "optimal" to score against,
        // so "0/6 optimal" would be a false failure.
        'comp.decisionsMadeFmt':      { en: 'Decisions made: {a} (open-ended — not scored)',                  el: 'Αποφάσεις: {a} (ανοιχτού τύπου — χωρίς βαθμολόγηση)' },
        'comp.writtenWork':           { en: 'Your Written Work',                                           el: 'Η γραπτή σου εργασία' },
        'comp.notCompleted':          { en: 'Not completed',                                                  el: 'Δεν ολοκληρώθηκε' },
        // Why a watcher who finished early sees a column of those.
        'comp.watcherEmptyNote':      { en: "Your Recorder writes and submits your team's response. Any station they had not submitted yet shows as not completed here — it is not a mark against you.",
                                        el: 'Ο Καταγραφέας γράφει και στέλνει την απάντηση της ομάδας σου. Όποιον σταθμό δεν είχε στείλει ακόμα, τον βλέπεις εδώ ως μη ολοκληρωμένο — δεν μετράει εναντίον σου.' },
        'comp.locationFmt':           { en: 'Station {n}',                                                    el: 'Σταθμός {n}' },
        // Team-truth completion summary (app.js showCompletion): the shared
        // submitted work is fetched so every teammate sees the same summary.
        'comp.syncingTeam':           { en: 'Loading your team\'s submitted work…',
                                        el: 'Φορτώνει η δουλειά που έστειλε η ομάδα σου…' },
        'comp.teamSubmitted':         { en: 'Submitted by your team',
                                        el: 'Την έστειλε η ομάδα σου' },
        'comp.teamSyncFailed':        { en: 'Some of your team\'s submitted work couldn\'t be loaded — check your connection.',
                                        el: 'Δεν φόρτωσε όλη η δουλειά της ομάδας σου — έλεγξε τη σύνδεσή σου.' },
        'app.alreadyCompletedScenario':{ en: 'You\'ve already completed "{scenario}". Your teacher will unlock the next week when ready.',
                                        el: 'Έχεις ήδη ολοκληρώσει το «{scenario}». Ο/Η εκπαιδευτικός σου θα ξεκλειδώσει την επόμενη εβδομάδα όταν έρθει η ώρα.' },
        'app.arImageAltFallback':     { en: 'Scenario image',                                                el: 'Εικόνα του σεναρίου' },
        'app.noVocabForLocation':     { en: 'No vocabulary for the current station.',                        el: 'Δεν υπάρχει λεξιλόγιο για αυτόν τον σταθμό.' },

        // ---- Demo fix for partners ----
        // Kept in one block so these keys stay together.
        'scenarios.demoAllOpen':      { en: 'Demo: every week is open',                                     el: 'Δοκιμή: όλες οι εβδομάδες είναι ανοιχτές' },
        'app.consentStatus.demo':     { en: 'Demo: in a real class, students first agree to the research consent form. Nothing here is saved.',
                                        el: 'Δοκιμή: σε πραγματική τάξη οι μαθητές δίνουν πρώτα τη συγκατάθεσή τους για την έρευνα. Εδώ δεν αποθηκεύεται τίποτα.' },
        'panel.teamBrief':            { en: 'Team brief',                                                   el: 'Ενημέρωση ομάδας' },
        'panel.yourRole':             { en: 'Your role: {role}',                                            el: 'Ο ρόλος σου: {role}' },
        'panel.vocabCount':           { en: '· {n} words',                                                  el: '· {n} λέξεις' },
        'panel.vocabCountOne':        { en: '· 1 word',                                                     el: '· 1 λέξη' },
        // The open demo's simulated teammates (js/demo-mode.js): Team Setup,
        // and the writing task for every role but the Recorder.
        'onboard.demoSimulated':      { en: '3 more are simulated in the demo',                            el: 'οι άλλοι 3 είναι εικονικοί συμπαίκτες σε αυτή τη δοκιμή' },
        'writing.demoNote':           { en: 'Demo: you write for the team.',                              el: 'Δοκιμή: γράφεις εσύ για την ομάδα.' },
    };

    let pageLanguage;
    function getLanguage() {
        if (pageLanguage) return pageLanguage;
        let stored;
        try { stored = localStorage.getItem(STORAGE_KEY); } catch (e) { /* site data blocked */ }
        if (stored === 'el' || stored === 'en') return stored;
        // The teacher sign-in page marks <html data-mv-teacher-page> and loads
        // the teacher layer (js/i18n-core.js): with nothing stored it follows
        // the browser's language, like every teacher page. The student pages
        // carry no mark and keep English until the student switches
        // (docs/AR_SCENE_PLAYBOOK.md section 8).
        if (typeof window !== 'undefined' && window.MarsI18n && typeof window.MarsI18n.lang === 'function'
            && typeof document !== 'undefined' && document.documentElement
            && typeof document.documentElement.hasAttribute === 'function'
            && document.documentElement.hasAttribute('data-mv-teacher-page')) {
            return window.MarsI18n.lang();
        }
        return DEFAULT_LANG;
    }

    function setLanguage(lang) {
        if (lang !== 'en' && lang !== 'el') return;
        try {
            localStorage.setItem(STORAGE_KEY, lang);
            pageLanguage = null;
        } catch (e) { pageLanguage = lang; }
        applyLoginLanguage(lang);
        document.documentElement.lang = lang;
        document.dispatchEvent(new CustomEvent('marsvet-language-changed', { detail: { lang } }));
    }

    function toggle() {
        const next = getLanguage() === 'en' ? 'el' : 'en';
        setLanguage(next);
    }

    // The «ΕΛ | EN» switch's options (student-login.html, teacher-login.html):
    // the language picked; the one already in use changes nothing.
    function choose(lang) {
        if (lang !== 'en' && lang !== 'el') return;
        if (lang === getLanguage()) return;
        setLanguage(lang);
    }

    function applyLoginLanguage(lang) {
        const target = lang || getLanguage();
        // Reflect the active language on the <html> element so screen
        // readers / CSS hyphenation pick it up. setLanguage() already
        // does the same for explicit toggles, but the auto-apply path
        // (DOMContentLoaded) was missing it — a returning student with
        // the EL persisted choice saw EL text on a `<html lang="en">`
        // tree, so assistive tech still read everything as English.
        document.documentElement.lang = target;
        // Text content
        document.querySelectorAll('[data-i18n]').forEach((el) => {
            const key = el.getAttribute('data-i18n');
            const entry = i18n[key];
            if (!entry) return;
            // Plain textContent swap: any child markup is replaced. Elements
            // that must keep a child (an icon, a link) wrap only their text
            // in a `<span data-i18n>`; translations that need inline markup
            // use data-i18n-html below.
            el.textContent = entry[target] ?? entry.en;
        });
        // Inline-HTML content. Same as data-i18n but the resolved value is
        // assigned via innerHTML so the translation can carry <strong> /
        // <em> markup (e.g. the consent-screen "<strong>Interaction
        // data:</strong> …" list items). Keys are kept in the same i18n
        // map. Used sparingly — anything that doesn't need markup
        // should stay on data-i18n.
        document.querySelectorAll('[data-i18n-html]').forEach((el) => {
            const key = el.getAttribute('data-i18n-html');
            const entry = i18n[key];
            if (!entry) return;
            el.innerHTML = entry[target] ?? entry.en;
        });
        // Placeholder
        document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
            const key = el.getAttribute('data-i18n-placeholder');
            const entry = i18n[key];
            if (entry) el.placeholder = entry[target] ?? entry.en;
        });
        // Title attribute (for tooltips)
        document.querySelectorAll('[data-i18n-title]').forEach((el) => {
            const key = el.getAttribute('data-i18n-title');
            const entry = i18n[key];
            if (entry) el.title = entry[target] ?? entry.en;
        });
        // aria-label attribute — used by scene hotspots and any
        // accessible widgets where the visible text differs from the
        // screen-reader label.
        document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
            const key = el.getAttribute('data-i18n-aria-label');
            const entry = i18n[key];
            if (entry) el.setAttribute('aria-label', entry[target] ?? entry.en);
        });
        // Document title
        const titleEl = document.querySelector('title[data-i18n]');
        if (titleEl) {
            const key = titleEl.getAttribute('data-i18n');
            const entry = i18n[key];
            if (entry) document.title = entry[target] ?? entry.en;
        }
        // A single toggle button that shows the OTHER language (no page has
        // one since the teacher sign-in page took the «ΕΛ | EN» switch).
        document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
            btn.textContent = target === 'en' ? 'Ελληνικά' : 'English';
            btn.setAttribute('aria-label', target === 'en' ? 'Αλλαγή σε Ελληνικά' : 'Switch to English');
        });
        // The student pages' «ΕΛ | EN» switch (js/lang-switch.js): mark the
        // option in use.
        if (window.MarsvetLangSwitch && typeof window.MarsvetLangSwitch.paint === 'function') {
            window.MarsvetLangSwitch.paint(target);
        }
    }

    // Auto-apply on DOM ready so static markup picks up the persisted choice.
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => applyLoginLanguage());
    } else {
        applyLoginLanguage();
    }

    window.LoginI18n = { getLanguage, setLanguage, toggle, choose, apply: applyLoginLanguage, map: i18n };
})();
